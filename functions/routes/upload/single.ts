import { Hono } from "hono";
import { FileMetadata, MAX_FILENAME_LENGTH } from "@shared/types";
import { DBAdapterFactory } from "@utils/db-adapter";
import type { Env } from "../../types/hono";
import { fail, ok } from "@utils/response";
import { normalizeUploadTags, parseUploadTags } from "@utils/upload-tags";
import { uploadRateLimitResponse } from "@utils/upload-error";

export const singleUploadRoutes = new Hono<{ Bindings: Env }>();

singleUploadRoutes.post("/", async (c) => {
  try {
    const formData = await c.req.formData();
    const uploadFile = formData.get("file");

    if (!uploadFile || !(uploadFile instanceof File)) {
      return fail(c, "No file uploaded", 400);
    }

    const originalName = formData.get("fileName");
    const fileName =
      typeof originalName === "string" ? originalName : uploadFile.name;
    if (
      !fileName ||
      fileName.length > MAX_FILENAME_LENGTH ||
      /[/\\\x00-\x1f\x7f]/.test(fileName)
    )
      return fail(
        c,
        `Invalid file name (maximum ${MAX_FILENAME_LENGTH} characters, no path separators)`,
        400
      );
    const fileSize = uploadFile.size;
    const isNsfw = formData.get("nsfw") === "true";
    const rawTags = formData.get("tags");
    const tags =
      typeof rawTags === "string" ? parseUploadTags(rawTags) : undefined;

    const dbAdapter = DBAdapterFactory.getAdapter(c.env);
    const metadata: FileMetadata = {
      fileName,
      fileSize,
      uploadedAt: Date.now(),
      liked: false,
      tags: normalizeUploadTags(tags, { forceNsfw: isNsfw }),
    };

    const { key } = await dbAdapter.uploadFile(
      uploadFile,
      metadata,
      c.executionCtx.waitUntil.bind(c.executionCtx)
    );
    return ok(c, key);
  } catch (error: any) {
    const limited = uploadRateLimitResponse(c, error);
    if (limited) return limited;
    console.error("Upload error:", error);
    if (
      error.message?.startsWith("Invalid tag") ||
      error.message === "Invalid tags payload"
    ) {
      return fail(c, error.message, 400);
    }
    return fail(c, "Failed to upload file", 500);
  }
});
