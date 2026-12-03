import { FileMetadata } from "@shared/types";

export interface KVNamespace {
  get(key: string, options?: any): Promise<any>;
  put(key: string, value: any, options?: any): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: any): Promise<any>;
  getWithMetadata<T = unknown>(
    key: string
  ): Promise<{ value: any; metadata: T }>;
}

export interface R2Bucket {
  get(key: string, options?: any): Promise<any>;
  head(key: string): Promise<any>;
  put(key: string, value: any, options?: any): Promise<any>;
  delete(key: string | string[]): Promise<void>;
}

export interface ContentStatement {
  bind(...values: (string | number)[]): ContentStatement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

export interface ContentDatabase {
  prepare(sql: string): ContentStatement;
  batch<T>(statements: ContentStatement[]): Promise<{ results: T[] }[]>;
}

/** Cloudflare Workers AI binding（在 Pages Functions Bindings 面板中配置，变量名为 AI） */
export interface WorkersAI {
  run(model: string, inputs: Record<string, any>): Promise<any>;
}

export type Env = {
  oh_file_url: KVNamespace;
  oh_file_r2?: R2Bucket;
  FILE_CONTENT_DB?: ContentDatabase;
  /** JWT 签名密钥，必填；缺失时登录与鉴权将拒绝服务，避免回退到弱密钥 */
  JWT_SECRET: string;
  PASSWORD?: string;
  API_TOKEN?: string;

  TG_CHAT_ID?: string;
  TG_BOT_TOKEN?: string;
  TG_API_BASE_URL?: string;
  TG_WEBHOOK_SECRET?: string;

  /** Workers AI binding，可选；不配置时 AI 富化功能自动跳过 */
  AI?: WorkersAI;
};
