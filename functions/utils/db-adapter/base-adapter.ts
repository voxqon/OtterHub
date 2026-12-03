import type { DBAdapter, FileRecord } from ".";
import {
  FileMetadata,
  FileType,
  MAX_FILE_SIZE,
  MAX_CHUNK_SIZE,
  TRASH_EXPIRATION_TTL,
  UploadedChunk,
  TelegramMessageRef,
  chunkPrefix,
  trashPrefix,
} from "@shared/types";
import { extractKeyFromTrash } from "./shared-utils";
import {
  buildKeyId,
  getContentTypeByExt,
  getFileExt,
  getFileTypeByMimeOrExt,
  getUniqueFileId,
} from "../file";
import { TEMP_CHUNK_TTL } from "../../types";
import {
  chunkReceiptKey,
  finalizeUpload,
  getStoredChunks,
  saveCompletedUpload,
} from "../chunk-upload";
import { UploadSizeError } from "../upload-error";
import { readUploadParts } from "./upload-parts";
import { getExtByMime } from "@shared/utils/file";

export abstract class BaseAdapter implements DBAdapter {
  protected env: any;
  protected kvName: string;
  private pendingChunks = new Map<string, Promise<UploadedChunk>>();

  constructor(env: any, kvName: string) {
    this.env = env;
    this.kvName = kvName;
  }

  abstract uploadFile(
    file: File | Blob | Uint8Array,
    metadata: FileMetadata,
    waitUntil?: (p: Promise<any>) => void
  ): Promise<{ key: string }>;

  abstract uploadStream(
    stream: ReadableStream,
    metadata: FileMetadata,
    waitUntil?: (p: Promise<any>) => void,
    mimeType?: string
  ): Promise<{ key: string }>;

  abstract get(
    key: string,
    req?: Request,
    item?: FileRecord
  ): Promise<Response>;
  abstract delete(
    key: string,
    waitUntil?: (promise: Promise<unknown>) => void
  ): Promise<{ isDeleted: boolean }>;

  protected abstract removeUnpublishedParts(
    parts: UploadedChunk[]
  ): Promise<void>;

  private async storePart(
    key: string,
    idx: number,
    file: Blob,
    fileName: string
  ): Promise<UploadedChunk> {
    const stored = await this.uploadToTarget(file, key, idx, fileName);
    return typeof stored === "string"
      ? { idx, file_id: stored, size: file.size }
      : {
          idx,
          file_id: stored.chunkId,
          size: file.size,
          thumbUrl: stored.thumbUrl,
          telegramMessage: stored.telegramMessage,
        };
  }

  protected async uploadWithManifest(
    source: Blob | ReadableStream<Uint8Array>,
    metadata: FileMetadata,
    mimeType?: string
  ): Promise<{ key: string }> {
    const ext =
      getFileExt(metadata.fileName) ||
      getExtByMime(mimeType).replace(/^\./, "");
    const type = getFileTypeByMimeOrExt(
      mimeType || getContentTypeByExt(ext),
      ext
    );
    const key = buildKeyId(type, getUniqueFileId(), ext);
    const parts: UploadedChunk[] = [];
    let size = 0;
    try {
      if (source instanceof Blob && source.size > MAX_FILE_SIZE)
        throw new UploadSizeError("File exceeds 1000 MiB");
      if (source instanceof Blob && source.size <= MAX_CHUNK_SIZE) {
        parts.push(await this.storePart(key, 0, source, metadata.fileName));
        size = source.size;
      } else {
        const stream = source instanceof Blob ? source.stream() : source;
        for await (const bytes of readUploadParts(stream)) {
          size += bytes.byteLength;
          if (size > MAX_FILE_SIZE)
            throw new UploadSizeError("File exceeds 1000 MiB");
          parts.push(
            await this.storePart(
              key,
              parts.length,
              new Blob([bytes], { type: mimeType }),
              metadata.fileName
            )
          );
        }
        if (!parts.length)
          parts.push(
            await this.storePart(key, 0, new Blob(), metadata.fileName)
          );
      }
    } catch (error) {
      if (parts.length)
        await this.removeUnpublishedParts(parts).catch((cleanupError) =>
          console.error("Failed to clean up unpublished parts", cleanupError)
        );
      throw error;
    }
    // A failed KV response could still have published the file. Keep its parts.
    Object.assign(
      metadata,
      await saveCompletedUpload(
        this.env[this.kvName],
        key,
        {
          ...metadata,
          fileSize: size,
          fileType: type,
          ...(parts.length > 1 && {
            chunkInfo: { total: parts.length, uploadedIndices: [] },
          }),
        },
        parts
      )
    );
    return { key };
  }

  async initChunkUpload(key: string, metadata: FileMetadata) {
    metadata.fileType = key.split(":")[0] as FileType;
    await this.env[this.kvName].put(key, "", {
      metadata,
      expirationTtl: TEMP_CHUNK_TTL,
    });
  }

  async getUploadParts(key: string, item: FileRecord) {
    return getStoredChunks(
      this.env[this.kvName],
      key,
      item.value,
      item.metadata
    );
  }

  async completeChunkUpload(
    key: string,
    item: FileRecord,
    receipts: UploadedChunk[]
  ) {
    return finalizeUpload(this.env[this.kvName], key, item, receipts);
  }

  protected async deleteSharedRecord(key: string) {
    // Historical uploads can share provider objects. KV listing is not a safe
    // way to prove there are no other references, so keep their bytes.
    await this.env[this.kvName].delete(key);
    return { isDeleted: true };
  }

  async moveToTrash(key: string): Promise<void> {
    if (key.startsWith(trashPrefix))
      throw new Error("File is already in trash");
    const kv = this.env[this.kvName];
    const item = await this.getFileMetadataWithValue(key);
    if (!item) throw new Error("File not found");
    await kv.put(`${trashPrefix}${key}`, item.value || "", {
      metadata: item.metadata,
      expirationTtl: TRASH_EXPIRATION_TTL,
    });
    await kv.delete(key);
  }

  async restoreFromTrash(trashKey: string): Promise<void> {
    if (!trashKey.startsWith(trashPrefix)) throw new Error("Invalid trash key");
    const kv = this.env[this.kvName];
    const item = await this.getFileMetadataWithValue(trashKey);
    if (!item) throw new Error("File not found in trash");
    await kv.put(extractKeyFromTrash(trashKey), item.value || "", {
      metadata: item.metadata,
    });
    await kv.delete(trashKey);
  }

  protected abstract uploadToTarget(
    chunkFile: File | Blob | Uint8Array,
    parentKey: string,
    chunkIndex: number,
    fileName?: string
  ): Promise<
    | string
    | {
        chunkId: string;
        thumbUrl?: string;
        telegramMessage?: TelegramMessageRef;
      }
  >;

  protected getTempChunkId(parentKey: string, chunkIndex: number): string {
    const shortFileId =
      parentKey.split("_")[1]?.slice(0, 16) || getUniqueFileId();
    return `${chunkPrefix}${shortFileId}_${chunkIndex}`;
  }

  async uploadChunk(
    key: string,
    chunkIndex: number,
    chunkFile: File | Blob,
    waitUntil?: (promise: Promise<any>) => void
  ): Promise<{ chunkIndex: number; chunk?: UploadedChunk }> {
    const kv = this.env[this.kvName];
    const item = await this.getFileMetadataWithValue(key);
    if (!item) throw new Error("File not found");
    const { metadata, value } = item;
    if (!metadata.chunkInfo) throw new Error("Not a chunked file");
    const expectedSize = Math.min(
      MAX_CHUNK_SIZE,
      metadata.fileSize - chunkIndex * MAX_CHUNK_SIZE
    );
    if (
      !Number.isInteger(chunkIndex) ||
      chunkIndex < 0 ||
      chunkIndex >= metadata.chunkInfo.total ||
      chunkFile.size !== expectedSize
    ) {
      throw new Error("Invalid chunk index or size");
    }

    const completed = (
      value ? (JSON.parse(value) as UploadedChunk[]) : []
    ).find((chunk) => chunk.idx === chunkIndex);
    if (completed) return { chunkIndex, chunk: completed };

    const receiptKey = chunkReceiptKey(key, chunkIndex);
    let pending = this.pendingChunks.get(receiptKey);
    if (!pending) {
      pending = (async () => {
        const saved = (await kv.get(
          receiptKey,
          "json"
        )) as UploadedChunk | null;
        if (saved) return saved;
        const chunk = await this.storePart(
          key,
          chunkIndex,
          chunkFile,
          metadata.fileName
        );
        await kv.put(receiptKey, JSON.stringify(chunk), {
          metadata: chunk,
          expirationTtl: TEMP_CHUNK_TTL,
        });
        return chunk;
      })();
      this.pendingChunks.set(receiptKey, pending);
      const clearPending = () => {
        if (this.pendingChunks.get(receiptKey) === pending)
          this.pendingChunks.delete(receiptKey);
      };
      void pending.then(clearPending, clearPending);
    }

    if (waitUntil) {
      // Compatibility for callers using the original asynchronous upload contract.
      waitUntil(
        pending.then(async () => {
          const chunks = await getStoredChunks(kv, key, value);
          if (chunks.length === metadata.chunkInfo!.total)
            await finalizeUpload(kv, key, item, chunks);
        })
      );
      return { chunkIndex };
    }
    return { chunkIndex, chunk: await pending };
  }

  public async getFileMetadataWithValue(
    key: string
  ): Promise<FileRecord | null> {
    const item = await this.env[this.kvName].getWithMetadata(key);
    return item.metadata
      ? { metadata: item.metadata, value: item.value }
      : null;
  }
}
