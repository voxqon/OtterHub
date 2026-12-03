import { BaseAdapter } from "./base-adapter";
import type { FileRecord } from ".";
import { createChunkStream } from "./chunk-stream";
import { encodeContentDisposition } from "../common";
import {
  getUniqueFileId,
  buildKeyId,
  getFileIdFromKey,
  getContentTypeByExt,
  getFileTypeByMimeOrExt,
} from "../file";
import {
  Chunk,
  FileMetadata,
  MAX_CHUNK_NUM,
  type UploadedChunk,
} from "@shared/types";
import { ContentUploadError } from "../content-digests";
import {
  extractKeyFromTrash,
  parseRangeHeader,
  sortChunksAndCalculateSize,
  validateChunksForMerge,
} from "./shared-utils";
import { failResponse } from "@utils/response";

// R2存储适配器实现
export class R2Adapter extends BaseAdapter {
  private bucketName: string;

  constructor(env: any, bucketName: string, kvName: string) {
    super(env, kvName);
    this.bucketName = bucketName;
  }

  async uploadFile(
    file: File | Blob | Uint8Array,
    metadata: FileMetadata
  ): Promise<{ key: string }> {
    if (this.contentIndex) {
      const blob =
        file instanceof Blob ? file : new Blob([Uint8Array.from(file)]);
      return this.uploadIndexed(blob, metadata, blob.type);
    }
    const fileId = getUniqueFileId();
    const fileName = metadata.fileName;
    const fileExtension = (fileName.split(".").pop() ?? "").toLowerCase();

    const mimeType = (file as any).type || getContentTypeByExt(fileExtension);
    const fileType = getFileTypeByMimeOrExt(mimeType, fileExtension);

    // 构建带有前缀的完整fileId
    const key = buildKeyId(fileType, fileId, fileExtension);

    // 将文件上传到R2存储
    await this.env[this.bucketName].put(key, file, {
      httpMetadata: {
        contentType: mimeType,
      },
    });

    // 将文件信息保存到KV存储（value 为空字符串，chunks 在 metadata）
    if (this.env[this.kvName]) {
      await this.env[this.kvName].put(key, "", { metadata });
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
    const fileId = getUniqueFileId();
    const fileName = metadata.fileName;
    const fileExtension = (fileName.split(".").pop() ?? "").toLowerCase();
    // 优先使用传入的 mimeType,否则根据扩展名推导
    const contentType = mimeType || getContentTypeByExt(fileExtension);

    const fileType = getFileTypeByMimeOrExt(contentType, fileExtension);

    const key = buildKeyId(fileType, fileId, fileExtension);

    // 直接流式上传到 R2
    await this.env[this.bucketName].put(key, stream, {
      httpMetadata: {
        contentType,
      },
    });

    // 保存元数据
    if (this.env[this.kvName]) {
      await this.env[this.kvName].put(key, "", { metadata });
    }

    return { key };
  }

  /**
   * 上传分片到 R2 存储
   * 由基类的 consumeChunk 模板方法调用
   */
  protected async uploadToTarget(
    chunkFile: File | Blob | Uint8Array,
    parentKey: string,
    chunkIndex: number,
    _fileName?: string,
    contentId?: string
  ): Promise<string> {
    const bucket = this.env[this.bucketName];
    const chunkId = contentId
      ? `content/${contentId}`
      : this.getTempChunkId(parentKey, chunkIndex);

    const stored = await bucket.put(chunkId, chunkFile, {
      // A stale KV receipt or a lost KV write must not overwrite a chunk
      // already accepted by R2 under this upload key and index.
      onlyIf: new Headers({ "If-None-Match": "*" }),
      httpMetadata: {
        contentType: (chunkFile as any).type || "application/octet-stream",
      },
    });
    if (stored === null) {
      const existing = await bucket.head(chunkId);
      if (
        !existing ||
        existing.size !==
          (chunkFile instanceof Uint8Array
            ? chunkFile.byteLength
            : chunkFile.size)
      )
        throw new Error("Stored chunk size does not match");
    }

    return chunkId;
  }

  async get(key: string, req?: Request, item?: FileRecord): Promise<Response> {
    item ??= (await this.getFileMetadataWithValue(key)) ?? undefined;
    const { isChunk } = getFileIdFromKey(key);
    if (isChunk || item?.metadata.chunkInfo) {
      return await this.getMergedFile(key, req, item);
    }
    return await this.getSingleFile(key, req, item);
  }

  protected async openContentPart(id: string) {
    const object = await this.env[this.bucketName].get(id);
    if (!object?.body)
      throw new ContentUploadError("Stored file content is unavailable");
    return object.body;
  }

  protected async verifyContentPart(part: UploadedChunk) {
    const object = await this.env[this.bucketName].head(part.file_id);
    if (object?.size !== part.size)
      throw new ContentUploadError("Stored file content is unavailable");
  }

  protected async removeContentParts(parts: Omit<UploadedChunk, "idx">[]) {
    const keys = parts.map((part) => part.file_id);
    await this.env[this.bucketName].delete(keys);
    return keys;
  }

  private async getSingleFile(
    key: string,
    req?: Request,
    existingItem?: FileRecord
  ): Promise<Response> {
    try {
      const pointer =
        existingItem?.metadata.contentStorage && existingItem.value
          ? (JSON.parse(existingItem.value) as Chunk[])[0]?.file_id
          : undefined;
      const r2Key = pointer ?? extractKeyFromTrash(key);
      let range = req?.headers.get("Range");
      let object = await this.env[this.bucketName].get(
        r2Key,
        range ? { range: req!.headers } : undefined
      );
      const ifRange = req?.headers.get("If-Range");
      if (object && range && ifRange && ifRange !== object.httpEtag) {
        await object.body?.cancel();
        range = null;
        object = await this.env[this.bucketName].get(r2Key);
      }
      if (!object) {
        console.error(`[getSingleFile] File not found in R2: ${r2Key}`);
        return failResponse(`File not found for key: ${key}`, 404);
      }

      const headers = new Headers();
      object.writeHttpMetadata(headers);
      headers.set("etag", object.httpEtag);
      headers.set("Accept-Ranges", "bytes");

      // 覆盖 Content-Type 为标准的（带 charset）
      const ext = key.substring(key.lastIndexOf(".") + 1);
      headers.set("Content-Type", getContentTypeByExt(ext));

      const size = object.size;
      const item = existingItem ?? (await this.getFileMetadataWithValue(key));
      if (!item) {
        await object.body?.cancel();
        return failResponse("Metadata not found", 404);
      }
      headers.set(
        "Content-Disposition",
        encodeContentDisposition(item.metadata.fileName, false)
      );

      // 处理 Range 请求（使用通用工具函数）
      const rangeResult = parseRangeHeader(range ?? null, size);
      if (range && !rangeResult) {
        await object.body?.cancel();
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${size}` },
        });
      }
      if (rangeResult) {
        const { start, end } = rangeResult;

        headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
        headers.set("Content-Length", String(end - start + 1));

        return new Response(object.body, { status: 206, headers });
      }

      headers.set("Content-Length", String(size));
      return new Response(object.body, { status: 200, headers });
    } catch (error) {
      console.error(`[getSingleFile] Error:`, error);
      return failResponse(`Failed to read file: ${error}`, 500);
    }
  }

  private async getMergedFile(
    key: string,
    req?: Request,
    existingItem?: FileRecord
  ): Promise<Response> {
    try {
      const item = existingItem ?? (await this.getFileMetadataWithValue(key));
      if (!item) {
        return failResponse("File not found", 404);
      }
      const { metadata, value } = item;

      if (!metadata) {
        console.error(`[getMergedFile] No metadata found for key: ${key}`);
        return failResponse("Metadata not found", 404);
      }

      // 解析 chunks
      let chunks: Chunk[] = [];
      try {
        if (value) {
          chunks = JSON.parse(value);
        }
      } catch (e) {
        console.error(`[getMergedFile] Failed to parse chunks for ${key}:`, e);
        return failResponse("Failed to parse chunks metadata", 500);
      }

      // 使用通用工具函数验证分片完整性
      const validation = validateChunksForMerge(
        chunks,
        metadata.chunkInfo?.total ?? 0
      );
      if (!validation.valid) {
        console.error(`[getMergedFile] ${validation.reason}`);
        return failResponse(validation.reason || "Invalid metadata", 425);
      }

      // 使用通用工具函数排序并计算总大小
      const { sortedChunks, totalSize } = sortChunksAndCalculateSize(chunks);

      const headers = new Headers();
      const ext = metadata.fileName.split(".").pop()?.toLowerCase() || "bin";
      headers.set("Content-Type", getContentTypeByExt(ext));
      headers.set("Accept-Ranges", "bytes");

      // 处理 Range 请求（使用通用工具函数）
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
      if (metadata.contentStorage) {
        const from = rangeResult?.start ?? 0;
        const to = rangeResult?.end ?? totalSize - 1;
        let offset = 0;
        const touched = sortedChunks.filter((chunk) => {
          const start = offset;
          offset += chunk.size;
          return start <= to && offset > from;
        });
        try {
          for (let i = 0; i < touched.length; i += 6)
            await Promise.all(
              touched
                .slice(i, i + 6)
                .map((chunk) => this.verifyContentPart(chunk))
            );
        } catch {
          return failResponse("Stored file content is unavailable", 404);
        }
      }
      if (rangeResult) {
        const { start, end } = rangeResult;

        headers.set("Content-Range", `bytes ${start}-${end}/${totalSize}`);
        headers.set("Content-Length", String(end - start + 1));
        headers.set("Cache-Control", "no-cache");

        return new Response(this.createRangeStream(sortedChunks, start, end), {
          status: 206,
          headers,
        });
      }

      // 非 Range：返回完整文件
      headers.set("Content-Length", String(totalSize));
      headers.set(
        "Content-Disposition",
        encodeContentDisposition(metadata.fileName)
      );

      return new Response(this.createMergedStream(sortedChunks), {
        status: 200,
        headers,
      });
    } catch (error) {
      console.error(`[getMergedFile] Error:`, error);
      return failResponse(`Failed to read merged file: ${error}`, 500);
    }
  }

  // 创建合并流
  private createMergedStream(chunks: Chunk[]) {
    const total = chunks.reduce((size, chunk) => size + chunk.size, 0);
    return this.createRangeStream(chunks, 0, total - 1);
  }

  // 创建 Range 流
  private createRangeStream(chunks: Chunk[], start: number, end: number) {
    const bucket = this.env[this.bucketName];
    return createChunkStream(chunks, start, end, async (chunk, range) => {
      const object = await bucket.get(
        chunk.file_id,
        range.offset === 0 && range.length === chunk.size
          ? undefined
          : { range }
      );
      if (!object) throw new Error(`Missing chunk ${chunk.idx}`);
      return object.body;
    });
  }

  async delete(key: string): Promise<{ isDeleted: boolean }> {
    try {
      const item = await this.getFileMetadataWithValue(key);
      if (item?.metadata.contentStorage) return await this.deleteIndexed(key);
      let chunks: Chunk[] = [];
      if (item?.value) {
        try {
          chunks = JSON.parse(item?.value);
        } catch (e) {
          console.error(`[delete] Failed to parse chunks for ${key}:`, e);
          // 如果解析失败，可能是单文件或损坏的元数据，继续尝试删除主文件
        }
      }

      const originalKey = extractKeyFromTrash(key);
      const objectKeys = new Set([
        originalKey,
        ...chunks.map((chunk) => chunk.file_id),
      ]);
      // A partial upload may have reached R2 before its receipt reached KV.
      // On explicit permanent deletion, include its deterministic object keys.
      if (
        item?.metadata.chunkInfo &&
        chunks.length < item.metadata.chunkInfo.total
      ) {
        const { total } = item.metadata.chunkInfo;
        if (
          Number.isSafeInteger(total) &&
          total > 0 &&
          total <= MAX_CHUNK_NUM
        ) {
          for (let index = 0; index < total; index++)
            objectKeys.add(this.getTempChunkId(originalKey, index));
        }
      }
      const bucket = this.env[this.bucketName];
      if (objectKeys.size === 1) await bucket.delete(originalKey);
      else await bucket.delete([...objectKeys]);

      // 从KV存储中删除文件信息
      await this.env[this.kvName].delete(key);

      return { isDeleted: true };
    } catch (error) {
      console.error("R2 delete error:", error);
      return { isDeleted: false };
    }
  }
}
