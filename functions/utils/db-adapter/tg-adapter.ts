import { BaseAdapter } from "./base-adapter";
import type { FileRecord } from ".";
import { createChunkStream } from "./chunk-stream";
import { byteWindow } from "./byte-window";
import { failResponse } from "@utils/response";
import { encodeContentDisposition } from "../common";
import { buildKeyId, getFileIdFromKey, getContentTypeByExt } from "../file";

import {
  FileMetadata,
  UploadedChunk,
  ApiResponse,
  Chunk,
  FileType,
  GeneralSettings,
  TelegramMessageRef,
} from "@shared/types";
import {
  parseRangeHeader,
  sortChunksAndCalculateSize,
  validateChunksForMerge,
} from "./shared-utils";
import {
  getTgFileId,
  getTgImageVariantIds,
  getTgFileSize,
  getVideoThumbId,
  resolveFileDescriptor,
  buildTgApiUrl,
  buildTgFileUrl,
  getTgFilePath,
  processGifFile,
  sendTelegramDeletionNotice,
} from "./tg-tools";

import { MAX_CHUNK_SIZE } from "@shared/types";
import { analyzeImageAndEnrich, isSupportedImage } from "../ai/image-analysis";
import { kvGetJSON } from "@utils/kv";
import { CF } from "types";
import { chunkReceiptKey, getStoredChunks } from "../chunk-upload";
import { extractKeyFromTrash } from "./shared-utils";
import { UploadRateLimitError } from "../upload-error";
import { ContentUploadError } from "../content-digests";

// Telegram存储适配器实现
export class TGAdapter extends BaseAdapter {
  protected readonly storage = "telegram" as const;

  constructor(env: any, kvName: string) {
    super(env, kvName);
  }

  private async getCachedTgFilePath(
    fileId: string,
    forceRefresh: boolean = false
  ): Promise<string | null> {
    return getTgFilePath(
      fileId,
      this.env.TG_BOT_TOKEN,
      forceRefresh,
      this.env.TG_API_BASE_URL
    );
  }

  async uploadFile(
    file: File | Blob | Uint8Array,
    metadata: FileMetadata,
    waitUntil?: (p: Promise<any>) => void
  ): Promise<{ key: string }> {
    if (this.contentIndex) {
      const blob =
        file instanceof Blob ? file : new Blob([Uint8Array.from(file)]);
      const result = await this.uploadIndexed(blob, metadata, blob.type);
      const image =
        metadata.fileType === FileType.Image &&
        isSupportedImage(blob.type, metadata.fileName);
      if (image && this.env.AI) {
        const task = this.enrichImage(result.key, blob);
        if (waitUntil) waitUntil(task);
        else await task;
      }
      return result;
    }
    if (metadata.fileSize > MAX_CHUNK_SIZE) {
      throw new Error(`File size exceeds ${MAX_CHUNK_SIZE}MB`);
    }

    const { fileName } = metadata;

    // 如果不是 File 实例，将其转换为 File
    let finalFile: File;
    if (file instanceof File) {
      finalFile = file;
    } else {
      const extension = fileName.split(".").pop()?.toLowerCase() || "";
      const contentType = getContentTypeByExt(extension);
      finalFile = new File([file as unknown as BlobPart], fileName, {
        type: contentType,
      });
    }

    const { file: processedFile, fileName: processedFileName } =
      await processGifFile(finalFile, fileName);

    const { apiEndpoint, field, fileType, ext } = resolveFileDescriptor(
      processedFile,
      processedFileName
    );

    const formData = new FormData();
    formData.append("chat_id", this.env.TG_CHAT_ID);
    formData.append(field, processedFile);

    const result = await this.sendToTelegram(formData, apiEndpoint);
    if (!result.success) {
      throw new Error(result.message);
    }

    const imageVariantIds =
      fileType === FileType.Image
        ? getTgImageVariantIds(result.data)
        : { fileId: null, previewFileId: null };

    const tgFileId = imageVariantIds.fileId ?? getTgFileId(result.data);
    if (!tgFileId) {
      throw new Error("Failed to extract Telegram file_id");
    }

    // 使用 Telegram 返回的实际文件大小（sendPhoto 会压缩图片）
    const actualFileSize = getTgFileSize(result.data);
    if (actualFileSize !== undefined) {
      metadata.fileSize = actualFileSize;
    }

    // 图片和视频都尽量复用 Telegram 返回的小图能力
    if (fileType === FileType.Image && imageVariantIds.previewFileId) {
      metadata.thumbUrl = `/file/${imageVariantIds.previewFileId}/thumb`;
    }
    if (fileType === FileType.Video) {
      const thumbFileId = getVideoThumbId(result.data);
      if (thumbFileId) {
        metadata.thumbUrl = `/file/${thumbFileId}/thumb`;
      }
    }

    const key = buildKeyId(fileType, tgFileId, ext);
    metadata.telegramMessages = [
      {
        chatId: result.data.result.chat?.id ?? this.env.TG_CHAT_ID,
        messageId: result.data.result.message_id,
      },
    ];

    const kv = this.env[this.kvName];
    if (kv) {
      const existing = await kv.getWithMetadata(key);
      metadata.telegramMessages = [
        ...(existing.metadata?.telegramMessages ?? []),
        ...metadata.telegramMessages,
      ];
      await kv.put(key, "", { metadata });
    }

    // 图片上传成功后根据全局设置决定是否异步触发 AI 分析，优先使用 Telegram 返回的小图
    if (
      kv &&
      this.env.AI &&
      fileType === FileType.Image &&
      isSupportedImage(processedFile.type, processedFileName)
    ) {
      let enableImageAnalysis = true;
      try {
        const settings = await kvGetJSON<Partial<GeneralSettings>>(
          kv,
          CF.SETTINGS_KEY,
          {
            enableImageAnalysis: true,
          }
        );
        enableImageAnalysis = settings.enableImageAnalysis !== false;
      } catch (err) {
        console.warn(
          "[AI] Failed to read image analysis setting, using default enabled:",
          err
        );
      }

      if (enableImageAnalysis) {
        const enrichTask = analyzeImageAndEnrich(
          this.env,
          kv,
          key,
          processedFile,
          {
            previewFileId: imageVariantIds.previewFileId,
            tgFileId: tgFileId,
          }
        );
        if (waitUntil) {
          waitUntil(enrichTask);
        } else {
          enrichTask.catch((err) =>
            console.warn("[AI] Background enrich failed:", err)
          );
        }
      }
    }

    return { key };
  }

  async uploadStream(
    stream: ReadableStream,
    metadata: FileMetadata,
    waitUntil?: (p: Promise<any>) => void,
    mimeType?: string
  ): Promise<{ key: string }> {
    if (this.contentIndex)
      return this.uploadIndexed(stream, metadata, mimeType);
    // Telegram 不支持流式上传，需要转为 Blob
    const response = new Response(stream);
    const blob = await response.blob();
    // 如果提供了 mimeType，创建带类型的 Blob
    const typedBlob = mimeType ? new Blob([blob], { type: mimeType }) : blob;
    return this.uploadFile(typedBlob, metadata, waitUntil);
  }

  /**
   * 上传分片到 Telegram 存储
   * 由基类的 consumeChunk 模板方法调用
   */
  protected async uploadToTarget(
    chunkFile: File | Blob | Uint8Array,
    parentKey: string,
    chunkIndex: number,
    fileName?: string
  ): Promise<{
    chunkId: string;
    thumbUrl?: string;
    telegramMessage: TelegramMessageRef;
  }> {
    const formData = new FormData();
    formData.append("chat_id", this.env.TG_CHAT_ID);

    // 确保是 File 实例以便带有文件名
    let fileToUpload: File;
    if (chunkIndex === 0 && fileName) {
      // 如果是第一个分片且有文件名，使用原文件名以帮助Telegram识别文件类型（如视频）
      const blob =
        chunkFile instanceof File
          ? chunkFile
          : new Blob([chunkFile as unknown as BlobPart]);
      const type = chunkFile instanceof File ? chunkFile.type : undefined;
      fileToUpload = new File([blob], fileName, { type });
    } else if (chunkFile instanceof File) {
      fileToUpload = chunkFile;
    } else {
      fileToUpload = new File(
        [chunkFile as unknown as BlobPart],
        `part-${chunkIndex}`
      );
    }

    formData.append("document", fileToUpload);

    const response = await this.sendToTelegram(formData, "sendDocument");
    if (!response.success) throw new Error(response.message);
    const result = response.data;
    const chunkId = result.result?.document?.file_id;
    if (!chunkId || !result.result.message_id)
      throw new Error("Telegram upload outcome is unknown");
    let thumbUrl: string | undefined;

    // 尝试获取缩略图
    if (chunkIndex === 0) {
      const thumbFileId = getVideoThumbId(result);
      if (thumbFileId) {
        thumbUrl = `/file/${thumbFileId}/thumb`;
      }
    }

    return {
      chunkId,
      thumbUrl,
      telegramMessage: {
        chatId: result.result.chat?.id ?? this.env.TG_CHAT_ID,
        messageId: result.result.message_id,
      },
    };
  }

  async get(key: string, req?: Request, item?: FileRecord): Promise<Response> {
    const { fileId, isChunk } = getFileIdFromKey(key);
    const kv = this.env[this.kvName];
    // 优先获取 Metadata 判断文件类型
    const { value, metadata } = item ?? (await kv.getWithMetadata(key));

    if (!metadata) {
      return failResponse(`Metadata not found for key: ${key}`, 404);
    }

    // 检查是否为分片合并文件（依据 metadata.chunkInfo）
    if (metadata.chunkInfo && (isChunk || metadata.contentStorage)) {
      return await this.getMergedFile(key, req, metadata, value);
    }

    let pointer = fileId;
    if (metadata.contentStorage) {
      try {
        pointer = (JSON.parse(value || "[]") as Chunk[])[0]?.file_id;
        if (!pointer)
          return failResponse("Stored file content is unavailable", 404);
      } catch {
        return failResponse("Invalid stored file manifest", 500);
      }
    }
    return await this.getSingleFile(key, req, metadata, pointer);
  }

  private async enrichImage(key: string, blob: Blob) {
    try {
      const kv = this.env[this.kvName];
      const settings = await kvGetJSON<Partial<GeneralSettings>>(
        kv,
        CF.SETTINGS_KEY,
        {}
      );
      if (settings.enableImageAnalysis !== false)
        await analyzeImageAndEnrich(this.env, kv, key, blob);
    } catch (error) {
      console.warn("[AI] Background enrich failed", error);
    }
  }

  protected async openContentPart(
    id: string
  ): Promise<ReadableStream<Uint8Array>> {
    const filePath = await this.getCachedTgFilePath(id);
    if (!filePath)
      throw new ContentUploadError("Stored file content is unavailable");
    const response = await fetch(
      buildTgFileUrl(this.env.TG_BOT_TOKEN, filePath, this.env.TG_API_BASE_URL),
      {
        signal: AbortSignal.timeout(60_000),
      }
    );
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel();
      throw new ContentUploadError("Stored file content is unavailable");
    }
    return response.body;
  }

  protected async verifyContentPart(part: UploadedChunk) {
    const path = await this.getCachedTgFilePath(part.file_id, true);
    if (!path)
      throw new ContentUploadError("Stored file content is unavailable");
    const response = await fetch(
      buildTgFileUrl(this.env.TG_BOT_TOKEN, path, this.env.TG_API_BASE_URL),
      {
        headers: part.size ? { Range: "bytes=0-0" } : undefined,
        signal: AbortSignal.timeout(15_000),
      }
    );
    await response.body?.cancel();
    if (!response.ok)
      throw new ContentUploadError("Stored file content is unavailable");
  }

  protected async removeContentParts(parts: Omit<UploadedChunk, "idx">[]) {
    const pending: TelegramMessageRef[] = [];
    const removed: string[] = [];
    const signal = AbortSignal.timeout(15_000);
    for (const { file_id, telegramMessage } of parts) {
      if (!telegramMessage) continue;
      if (
        !signal.aborted &&
        (await this.tryDeleteMessage(telegramMessage, signal))
      ) {
        removed.push(file_id);
      } else {
        pending.push(telegramMessage);
      }
    }
    if (pending.length)
      await this.sendDeletionNotices("content", "OtterHub", pending);
    return removed;
  }

  /**
   * 获取单个文件
   */
  private async getSingleFile(
    key: string,
    req: Request | undefined,
    metadata: FileMetadata,
    fileId: string
  ): Promise<Response> {
    try {
      const ext = key.substring(key.lastIndexOf(".") + 1);
      const contentType = getContentTypeByExt(ext);

      const requestedRange = req?.headers.get("If-Range")
        ? null
        : (req?.headers.get("Range") ?? null);
      const range = parseRangeHeader(requestedRange, metadata.fileSize);
      if (requestedRange && !range && metadata.fileSize > 0) {
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${metadata.fileSize}` },
        });
      }
      const upstreamRange = range
        ? `bytes=${range.start}-${range.end}`
        : requestedRange;
      let filePath = await this.getCachedTgFilePath(fileId);
      if (!filePath) {
        return failResponse(`File not found for key: ${key}`, 404);
      }

      const headers = new Headers();
      headers.set("Content-Type", contentType);
      headers.set(
        "Content-Disposition",
        encodeContentDisposition(metadata.fileName)
      );
      headers.set("Cache-Control", "public, max-age=3600");
      headers.set("Accept-Ranges", "bytes");

      const fetchFromTg = async (currentFilePath: string) => {
        const tgUrl = buildTgFileUrl(
          this.env.TG_BOT_TOKEN,
          currentFilePath,
          this.env.TG_API_BASE_URL
        );
        return fetch(tgUrl, {
          signal: req?.signal,
          headers: upstreamRange ? { Range: upstreamRange } : undefined,
        });
      };

      let tgResp = await fetchFromTg(filePath);

      // Telegram 链接有效期 1 小时，如遇 401/404 错误则强制刷新缓存并重试一次
      if (tgResp.status === 401 || tgResp.status === 404) {
        await tgResp.body?.cancel();
        console.log(
          `[TGAdapter] TG URL expired or invalid (Status: ${tgResp.status}). Retrying for key: ${key}`
        );
        filePath = await this.getCachedTgFilePath(fileId, true);
        if (!filePath) {
          return failResponse(
            `File not found for key: ${key} after retry`,
            404
          );
        }
        tgResp = await fetchFromTg(filePath);
      }
      if (metadata.contentStorage && !tgResp.ok && tgResp.status !== 416) {
        await tgResp.body?.cancel();
        return failResponse(
          "Stored file content is unavailable",
          tgResp.status === 404 ? 404 : 502
        );
      }

      if (range && tgResp.ok && tgResp.body) {
        const contentRange = `bytes ${range.start}-${range.end}/${metadata.fileSize}`;
        const length = range.end - range.start + 1;
        if (
          tgResp.status === 206 &&
          tgResp.headers.get("Content-Range") !== contentRange
        ) {
          await tgResp.body.cancel();
          return failResponse("Invalid upstream range", 502);
        }
        headers.set("Content-Range", contentRange);
        headers.set("Content-Length", String(length));
        const body =
          tgResp.status === 200
            ? byteWindow(tgResp.body, range.start, length)
            : tgResp.body;
        return new Response(body, { status: 206, headers });
      }
      if (upstreamRange) {
        const contentRange = tgResp.headers.get("Content-Range");
        const contentLength = tgResp.headers.get("Content-Length");

        if (contentRange) headers.set("Content-Range", contentRange);
        if (contentLength) headers.set("Content-Length", contentLength);

        return new Response(tgResp.body, {
          status: tgResp.status,
          headers,
        });
      }

      const contentLength = tgResp.headers.get("Content-Length");
      if (contentLength) headers.set("Content-Length", contentLength);

      return new Response(tgResp.body, { status: tgResp.status, headers });
    } catch (error) {
      return failResponse(`File not found for key: ${key}`, 404);
    }
  }

  /**
   * 合并分片文件
   */
  private async getMergedFile(
    key: string,
    req: Request | undefined,
    metadata: FileMetadata,
    value: string | ReadableStream | ArrayBuffer | null
  ): Promise<Response> {
    const ext = key.substring(key.lastIndexOf(".") + 1);
    const contentType = getContentTypeByExt(ext);

    if (!metadata.chunkInfo) {
      return failResponse("Invalid metadata: not a chunked file", 400);
    }

    // 解析 chunks
    let chunks: Chunk[] = [];
    try {
      if (value) {
        chunks = JSON.parse(value as string);
      }
    } catch (e) {
      console.error(`[TGAdapter] Failed to parse chunks for ${key}:`, e);
      return failResponse("Failed to parse chunks metadata", 500);
    }

    // 验证分片完整性
    const validation = validateChunksForMerge(chunks, metadata.chunkInfo.total);
    if (!validation.valid) {
      console.error(`[getMergedFile] ${validation.reason}`);
      return failResponse(validation.reason || "Invalid metadata", 425);
    }

    // 排序并计算总大小
    const { sortedChunks, totalSize } = sortChunksAndCalculateSize(chunks);

    // 解析 Range 请求
    const requestedRange = req?.headers.get("If-Range")
      ? null
      : (req?.headers.get("Range") ?? null);
    const rangeResult = parseRangeHeader(requestedRange, totalSize);
    if (requestedRange !== null && !rangeResult) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${totalSize}` },
      });
    }

    // 计算实际响应的字节范围
    const start = rangeResult ? rangeResult.start : 0;
    const end = rangeResult ? rangeResult.end : totalSize - 1;

    // 准备上下文
    const botToken = this.env.TG_BOT_TOKEN;
    const apiBaseUrl = this.env.TG_API_BASE_URL;
    const getFilePath = (fileId: string, forceRefresh = false) =>
      this.getCachedTgFilePath(fileId, forceRefresh);

    const stream = createChunkStream(
      sortedChunks,
      start,
      end,
      async (chunk, range, signal) => {
        const full = range.offset === 0 && range.length === chunk.size;
        const rangeEnd = range.offset + range.length - 1;
        const fetchChunk = async (forceRefresh = false) => {
          const filePath = await getFilePath(chunk.file_id, forceRefresh);
          signal.throwIfAborted();
          if (!filePath) throw new Error(`Missing chunk ${chunk.idx}`);
          return fetch(buildTgFileUrl(botToken, filePath, apiBaseUrl), {
            signal,
            headers: full
              ? undefined
              : { Range: `bytes=${range.offset}-${rangeEnd}` },
          });
        };
        let response = await fetchChunk();
        if (response.status === 401 || response.status === 404) {
          await response.body?.cancel();
          response = await fetchChunk(true);
        }
        if (!response.ok || !response.body) {
          await response.body?.cancel();
          throw new Error(`Failed to fetch chunk ${chunk.idx}`);
        }
        if (!full && response.status === 200)
          return byteWindow(response.body, range.offset, range.length);
        if (
          (full && response.status !== 200) ||
          (!full &&
            (response.status !== 206 ||
              response.headers.get("Content-Range") !==
                `bytes ${range.offset}-${rangeEnd}/${chunk.size}`))
        ) {
          await response.body.cancel();
          throw new Error(`Invalid upstream range for chunk ${chunk.idx}`);
        }
        return response.body;
      }
    );

    const hasRange = rangeResult !== null;

    return new Response(stream, {
      status: hasRange ? 206 : 200,
      headers: {
        "Content-Type": contentType,
        ...(hasRange
          ? { "Content-Range": `bytes ${start}-${end}/${totalSize}` }
          : {}),
        "Content-Length": String(end - start + 1),
        "Content-Disposition": encodeContentDisposition(metadata.fileName),
        "Cache-Control": "public, max-age=3600",
        "Accept-Ranges": "bytes",
      },
    });
  }

  async delete(
    key: string,
    waitUntil?: (promise: Promise<unknown>) => void
  ): Promise<{ isDeleted: boolean }> {
    const kv = this.env[this.kvName];
    const item = await this.getFileMetadataWithValue(key);
    if (!item) return { isDeleted: false };
    if (item.metadata.contentStorage) return this.deleteIndexed(key);
    const originalKey = extractKeyFromTrash(key);
    const chunks = item.metadata.chunkInfo
      ? await getStoredChunks(kv, originalKey, item.value)
      : [];
    const messages = [
      ...(item.metadata.telegramMessages ?? []),
      ...chunks.flatMap((chunk) =>
        chunk.telegramMessage ? [chunk.telegramMessage] : []
      ),
    ];
    const missingReferences = item.metadata.chunkInfo
      ? chunks.some((chunk) => !chunk.telegramMessage)
      : messages.length === 0;
    const pendingMessages = new Map(
      messages.map((message) => [
        `${message.chatId}:${message.messageId}`,
        message,
      ])
    );
    // Give Telegram cleanup one time limit for the whole file, including chunks.
    const signal = AbortSignal.timeout(15_000);
    for (const [ref, message] of pendingMessages) {
      if (signal.aborted) break;
      if (await this.tryDeleteMessage(message, signal)) {
        pendingMessages.delete(ref);
      }
    }

    await Promise.all(
      chunks.map((chunk) => kv.delete(chunkReceiptKey(originalKey, chunk.idx)))
    );
    await kv.delete(key);
    if (pendingMessages.size > 0 || missingReferences) {
      console.warn("Telegram cleanup incomplete for deleted file", {
        key,
        remainingMessages: pendingMessages.size,
        missingReferences,
      });
      const destinations: { chatId: string | number; messageId?: number }[] = [
        ...pendingMessages.values(),
      ];
      if (missingReferences && this.env.TG_CHAT_ID) {
        destinations.push({ chatId: this.env.TG_CHAT_ID });
      }
      if (destinations.length > 0) {
        const reminder = this.sendDeletionNotices(
          key,
          item.metadata.fileName,
          destinations
        );
        if (waitUntil) waitUntil(reminder);
        else await reminder;
      }
    }
    return { isDeleted: true };
  }

  private async sendDeletionNotices(
    key: string,
    fileName: string,
    destinations: { chatId: string | number; messageId?: number }[]
  ): Promise<void> {
    const signal = AbortSignal.timeout(10_000);
    let sent = 0;
    for (const destination of destinations) {
      if (signal.aborted) break;
      if (
        await sendTelegramDeletionNotice(this.env.TG_BOT_TOKEN, {
          ...destination,
          fileName,
          apiBaseUrl: this.env.TG_API_BASE_URL,
          signal,
        })
      ) {
        sent++;
      }
    }
    if (sent < destinations.length) {
      console.warn("Telegram deletion reminder could not be sent", {
        key,
        unsentNotices: destinations.length - sent,
      });
    }
  }

  private async tryDeleteMessage(
    message: TelegramMessageRef,
    signal: AbortSignal
  ): Promise<boolean> {
    try {
      const response = await fetch(
        buildTgApiUrl(
          this.env.TG_BOT_TOKEN,
          "deleteMessage",
          this.env.TG_API_BASE_URL
        ),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: message.chatId,
            message_id: message.messageId,
          }),
          signal,
        }
      );
      const result = (await response.json()) as {
        ok?: boolean;
        description?: string;
      } | null;
      return (
        (response.ok && result?.ok === true) ||
        (response.status === 400 &&
          result?.description === "Bad Request: message to delete not found")
      );
    } catch {
      return false;
    }
  }

  private async sendToTelegram(
    formData: FormData,
    apiEndpoint: string
  ): Promise<ApiResponse<any>> {
    let retriedRateLimit = false;
    const deadline = Date.now() + 120_000;
    for (;;) {
      let response: Response;
      let data;
      try {
        response = await fetch(
          buildTgApiUrl(
            this.env.TG_BOT_TOKEN,
            apiEndpoint,
            this.env.TG_API_BASE_URL
          ),
          {
            method: "POST",
            body: formData,
            signal: AbortSignal.timeout(
              Math.max(1, Math.min(60_000, deadline - Date.now()))
            ),
          }
        );
        data = await response.json().catch(() => null);
      } catch {
        return {
          success: false,
          message: "Telegram upload outcome is unknown",
        };
      }
      if (response.ok && data?.ok) return { success: true, data };

      if (
        response.status === 429 &&
        data?.ok === false &&
        (data.error_code === 429 || data.parameters?.retry_after !== undefined)
      ) {
        const advertised = data.parameters?.retry_after;
        const seconds =
          Number.isSafeInteger(advertised) && advertised > 0 ? advertised : 1;
        if (
          retriedRateLimit ||
          seconds > 2 ||
          Date.now() + seconds * 1000 >= deadline
        )
          throw new UploadRateLimitError(seconds);
        retriedRateLimit = true;
        await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
        continue;
      }
      if (
        apiEndpoint === "sendPhoto" &&
        response.status === 400 &&
        data?.ok === false
      ) {
        const document = new FormData();
        document.append("chat_id", formData.get("chat_id") as string);
        document.append("document", formData.get("photo") as File);
        formData = document;
        apiEndpoint = "sendDocument";
        continue;
      }
      return {
        success: false,
        message:
          response.status >= 500 || response.ok
            ? "Telegram upload outcome is unknown"
            : `Telegram rejected the upload (${response.status})`,
      };
    }
  }
}
