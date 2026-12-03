import { t } from "@/lib/i18n/core";
import { ApiResponse } from "@shared/types";

export const API_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL?.replace(/\/+$/, "") ||
  (typeof window !== "undefined" ? window.location.origin : "");

/**
 * 统一处理后端 ok / fail 响应
 * 支持传入 Response 对象或 Promise<Response>
 */
export async function unwrap<T>(
  resOrPromise: Response | Promise<Response>
): Promise<T> {
  const res = await resOrPromise;

  if (!res.ok) {
    const raw = await res.text();
    let message = raw;
    try {
      const body = JSON.parse(raw) as ApiResponse;
      message = body.message || raw;
    } catch {
      // Non-JSON errors can come from an upstream proxy.
    }
    throw new Error(message || t("请求失败"));
  }

  const body = (await res.json()) as ApiResponse<T>;
  if (!body.success) {
    throw new Error(body.message || t("请求失败"));
  }

  return body.data as T;
}
