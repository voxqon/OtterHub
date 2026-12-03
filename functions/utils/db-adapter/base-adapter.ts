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
  validateUploadParts,
} from "../chunk-upload";
import { ContentIndex, type ContentStorage } from "../content-index";
import {
  ContentUploadError,
  contentHasher,
  hashStream,
  readUploadParts,
  type ContentHashes,
} from "../content-digests";
import { createChunkStream } from "./chunk-stream";
import { getExtByMime } from "@shared/utils/file";

export abstract class BaseAdapter implements DBAdapter {
  protected env: any;
  protected kvName: string;
  protected readonly storage: ContentStorage = "r2";
  protected readonly contentIndex?: ContentIndex;
  private pendingChunks = new Map<string, Promise<UploadedChunk>>();

  constructor(env: any, kvName: string) {
    this.env = env;
    this.kvName = kvName;
    if (env.FILE_CONTENT_DB)
      this.contentIndex = new ContentIndex(env.FILE_CONTENT_DB);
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

  protected async storeContentPart(
    key: string,
    index: number,
    file: Blob,
    fileName: string,
    knownHashes?: ContentHashes
  ): Promise<UploadedChunk> {
    const hashes = knownHashes ?? (await hashStream(file.stream()));
    return this.contentIndex!.storePart(
      key,
      index,
      this.storage,
      hashes,
      async (id) => {
        const stored = await this.uploadToTarget(
          file,
          key,
          index,
          fileName,
          id
        );
        return typeof stored === "string"
          ? { file_id: stored, size: file.size }
          : {
              file_id: stored.chunkId,
              size: file.size,
              thumbUrl: stored.thumbUrl,
              telegramMessage: stored.telegramMessage,
            };
      }
    );
  }

  protected abstract openContentPart(
    id: string
  ): Promise<ReadableStream<Uint8Array>>;
  protected abstract verifyContentPart(part: UploadedChunk): Promise<void>;
  protected abstract removeContentParts(
    parts: Omit<UploadedChunk, "idx">[]
  ): Promise<string[]>;

  protected async uploadIndexed(
    source: Blob | ReadableStream<Uint8Array>,
    metadata: FileMetadata,
    mimeType?: string
  ) {
    const ext =
      getFileExt(metadata.fileName) ||
      getExtByMime(mimeType).replace(/^\./, "");
    const type = getFileTypeByMimeOrExt(
      mimeType || getContentTypeByExt(ext),
      ext
    );
    const key = buildKeyId(type, getUniqueFileId(), ext);
    const index = this.contentIndex!;
    await index.start(key);
    let publishing = false;
    try {
      const parts: UploadedChunk[] = [];
      let size = 0;
      let hashes;
      if (source instanceof Blob && source.size <= MAX_CHUNK_SIZE) {
        hashes = await hashStream(source.stream());
        const part = await this.storeContentPart(
          key,
          0,
          source,
          metadata.fileName,
          hashes
        );
        await this.verifyContentPart(part);
        parts.push(part);
        size = source.size;
      } else {
        const hasher = contentHasher();
        try {
          for await (const bytes of readUploadParts(
            source instanceof Blob ? source.stream() : source
          )) {
            size += bytes.byteLength;
            if (size > MAX_FILE_SIZE)
              throw new ContentUploadError("File exceeds 1000 MiB", 413);
            await hasher.write(bytes);
            const blob = new Blob([bytes], { type: mimeType });
            const part = await this.storeContentPart(
              key,
              parts.length,
              blob,
              metadata.fileName
            );
            await this.verifyContentPart(part);
            parts.push(part);
          }
          hashes = await hasher.finish();
        } catch (error) {
          await hasher.abort();
          throw error;
        }
        if (!parts.length) {
          const part = await this.storeContentPart(
            key,
            0,
            new Blob(),
            metadata.fileName,
            hashes
          );
          await this.verifyContentPart(part);
          parts.push(part);
        }
      }
      Object.assign(metadata, hashes, {
        fileSize: size,
        fileType: type,
        contentStorage: this.storage,
        ...(parts.length > 1 && {
          chunkInfo: { total: parts.length, uploadedIndices: [] },
        }),
      });
      await index.complete(key, hashes, parts.length);
      // If KV's write outcome is uncertain, keep the parts pinned so any
      // published entry remains downloadable.
      publishing = true;
      Object.assign(
        metadata,
        await saveCompletedUpload(this.env[this.kvName], key, metadata, parts)
      );
      return { key };
    } catch (error) {
      if (!publishing)
        await index
          .remove(key, (parts) => this.removeContentParts(parts))
          .catch((cleanupError) =>
            console.error("Failed to release upload parts", cleanupError)
          );
      throw error;
    }
  }

  async initChunkUpload(key: string, metadata: FileMetadata) {
    if (this.contentIndex) {
      metadata.fileType = key.split(":")[0] as FileType;
      metadata.contentStorage = this.storage;
      await this.contentIndex.start(key);
    }
    await this.env[this.kvName].put(key, "", {
      metadata,
      expirationTtl: TEMP_CHUNK_TTL,
    });
  }

  async getUploadParts(key: string, item: FileRecord) {
    if (item.metadata.contentStorage)
      return this.requireContentIndex().parts(key);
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
    const { metadata } = item;
    const kv = this.env[this.kvName];
    if (!metadata.contentStorage)
      return finalizeUpload(kv, key, item, receipts);
    const index = this.requireContentIndex();
    const parts = await index.parts(key);
    validateUploadParts(metadata, parts);
    for (const receipt of receipts) {
      if (
        parts[receipt.idx]?.file_id !== receipt.file_id ||
        parts[receipt.idx]?.size !== receipt.size
      )
        throw new Error("Invalid chunk manifest");
    }
    if (metadata.md5 && metadata.sha256) return metadata;
    const hashes = await hashStream(
      createChunkStream(parts, 0, metadata.fileSize - 1, (part) =>
        this.openContentPart(part.file_id)
      )
    );
    await index.complete(key, hashes, parts.length);
    return saveCompletedUpload(kv, key, { ...metadata, ...hashes }, parts);
  }

  protected requireContentIndex() {
    if (!this.contentIndex)
      throw new ContentUploadError("File content index is unavailable");
    return this.contentIndex;
  }

  protected async deleteIndexed(key: string) {
    const index = this.requireContentIndex();
    await this.env[this.kvName].delete(key);
    await index.remove(extractKeyFromTrash(key), (parts) =>
      this.removeContentParts(parts)
    );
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
    fileName?: string,
    contentId?: string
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

    if (metadata.contentStorage) {
      const chunk = await this.storeContentPart(
        key,
        chunkIndex,
        chunkFile,
        metadata.fileName
      );
      await this.verifyContentPart(chunk);
      if (waitUntil && !metadata.sha256) {
        const parts = await this.getUploadParts(key, item);
        if (parts.length === metadata.chunkInfo.total)
          await this.completeChunkUpload(key, item, parts);
      }
      return { chunkIndex, chunk };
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
        const result = await this.uploadToTarget(
          chunkFile,
          key,
          chunkIndex,
          metadata.fileName
        );
        const chunk: UploadedChunk = {
          idx: chunkIndex,
          file_id: typeof result === "string" ? result : result.chunkId,
          size: chunkFile.size,
          ...(typeof result === "string" || !result.thumbUrl
            ? {}
            : { thumbUrl: result.thumbUrl }),
          ...(typeof result === "string" || !result.telegramMessage
            ? {}
            : { telegramMessage: result.telegramMessage }),
        };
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
