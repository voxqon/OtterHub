import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { FileMetadata, FileTag, MAX_FILENAME_LENGTH } from "@shared/types";
import { DBAdapterFactory } from "@utils/db-adapter";
import { proxyGet } from "@utils/proxy";
import type { Env } from "../../types/hono";
import { fail, ok } from "@utils/response";
import { normalizeUploadTags } from "@utils/upload-tags";
import { uploadRateLimitResponse } from "@utils/upload-error";
import {
  extractMimeType,
  extractFileNameFromDisposition,
  extractFileNameFromUrl,
} from "@shared/utils/file";

export const urlUploadRoutes = new Hono<{ Bindings: Env }>();

urlUploadRoutes.post(
  "/by-url",
  zValidator(
    "json",
    z.object({
      url: z.string().url(),
      fileName: z.string().optional(),
      isNsfw: z.boolean().optional().default(false),
      tags: z.array(z.enum(FileTag)).optional(),
    })
  ),
  async (c) => {
    const { url, fileName, isNsfw, tags } = c.req.valid("json");

    try {
      const response = await proxyGet(url);
      if (!response.ok) {
        return fail(
          c,
          `Failed to fetch remote file: Status ${response.status}`,
          response.status as any
        );
      }

      if (!response.body) {
        return fail(c, "Empty response body from remote URL", 502);
      }

      // 1. 提取 MIME 类型
      const mimeType = extractMimeType(response.headers.get("content-type"));

      // The upstream filename takes precedence over a generic download URL.
      const resolvedName =
        fileName ||
        extractFileNameFromDisposition(
          response.headers.get("content-disposition")
        ) ||
        extractFileNameFromUrl(url) ||
        "remote_file";

      if (
        resolvedName.length > MAX_FILENAME_LENGTH ||
        /[/\\\x00-\x1f\x7f]/.test(resolvedName)
      ) {
        await response.body.cancel();
        return fail(
          c,
          `Invalid file name (maximum ${MAX_FILENAME_LENGTH} characters, no path separators)`,
          400
        );
      }

      const fileSize = parseInt(response.headers.get("content-length") || "0");

      const dbAdapter = DBAdapterFactory.getAdapter(c.env);
      const metadata: FileMetadata = {
        fileName: resolvedName,
        fileSize,
        uploadedAt: Date.now(),
        liked: false,
        tags: normalizeUploadTags(tags, { forceNsfw: isNsfw }),
      };

      const { key } = await dbAdapter.uploadStream(
        response.body,
        metadata,
        c.executionCtx.waitUntil.bind(c.executionCtx),
        mimeType
      );
      return ok(c, { key, fileSize: metadata.fileSize });
    } catch (error: any) {
      const limited = uploadRateLimitResponse(c, error);
      if (limited) return limited;
      console.error("Remote upload error:", error);
      return fail(c, "Failed to upload remote file", 500);
    }
  }
);
