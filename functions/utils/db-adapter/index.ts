import { FileMetadata, UploadedChunk } from "@shared/types";
import { isDev } from "../common";
import { R2Adapter } from "./r2-adapter";
import { TGAdapter } from "./tg-adapter";
import { CF } from "types";

export type FileRecord = { metadata: FileMetadata; value: string | null };

// 存储适配器接口定义
export interface DBAdapter {
  // 上传单个完整文件；waitUntil 可选，传入后 AI 分析将在后台异步执行
  uploadFile(
    file: File | Blob | Uint8Array,
    metadata: FileMetadata,
    waitUntil?: (p: Promise<any>) => void
  ): Promise<{ key: string }>;
  uploadStream(
    stream: ReadableStream,
    metadata: FileMetadata,
    waitUntil?: (p: Promise<any>) => void,
    mimeType?: string
  ): Promise<{ key: string }>;
  // 上传分片文件
  uploadChunk(
    key: string,
    chunkIndex: number,
    chunkFile: File | Blob,
    waitUntil?: (promise: Promise<any>) => void
  ): Promise<{ chunkIndex: number; chunk?: UploadedChunk }>;
  initChunkUpload(key: string, metadata: FileMetadata): Promise<void>;
  getUploadParts(key: string, item: FileRecord): Promise<UploadedChunk[]>;
  completeChunkUpload(
    key: string,
    item: FileRecord,
    chunks: UploadedChunk[]
  ): Promise<FileMetadata>;

  // 获取文件，永远返回Response
  get(key: string, req?: Request, item?: FileRecord): Promise<Response>;

  // 删除文件
  // TODO: 是否要在key不存在时直接返回
  delete(
    key: string,
    waitUntil?: (promise: Promise<unknown>) => void
  ): Promise<{ isDeleted: boolean }>;

  // 获取文件元数据（用于权限检查）
  getFileMetadataWithValue(key: string): Promise<{
    metadata: FileMetadata;
    value: string | null;
  } | null>;

  // 将文件移入回收站
  moveToTrash(key: string): Promise<void>;

  // 从回收站还原文件
  restoreFromTrash(trashKey: string): Promise<void>;
}

export enum DBAdapterType {
  R2 = "r2",
  TG = "telegram",
}

// 存储适配器工厂类
export class DBAdapterFactory {
  private static adapterInstances = new WeakMap<
    object,
    Map<string, DBAdapter>
  >();

  static getAdapter(env: any, adapterType?: string): DBAdapter {
    const type = (
      adapterType || (isDev(env) ? DBAdapterType.R2 : DBAdapterType.TG)
    ).toLowerCase();
    let instances = this.adapterInstances.get(env);
    if (!instances) {
      instances = new Map();
      this.adapterInstances.set(env, instances);
    }

    // 检查缓存中是否已有实例
    if (instances.has(type)) {
      return instances.get(type)!;
    }

    // 创建新实例
    let adapter: DBAdapter;
    switch (type.toLowerCase()) {
      case DBAdapterType.R2:
        adapter = new R2Adapter(env, CF.R2_BUCKET, CF.KV_NAME);
        break;
      case DBAdapterType.TG:
        adapter = new TGAdapter(env, CF.KV_NAME);
        break;
      default:
        throw new Error(`Unsupported storage adapter type: ${type}`);
    }
    instances.set(type, adapter);

    return adapter;
  }
}
