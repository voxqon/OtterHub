import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { FileType, type FileItem, type ListFilesResponse } from "@shared/types";
import type { Env } from "../../types/hono";
import { fail } from "@utils/response";
import { authMiddleware } from "middleware/auth";

export const listRoutes = new Hono<{ Bindings: Env }>();

// Only the workspace opts into the compact shape. Keep other callers' cursors
// and metadata intact, including the legacy unfiltered trash listing.
function libraryItem({ name, expiration, metadata }: FileItem): FileItem {
  const {
    fileName,
    originalFileName,
    fileSize,
    uploadedAt,
    liked,
    tags,
    desc,
    chunkInfo,
    thumbUrl,
  } = metadata;
  return {
    name,
    expiration,
    metadata: {
      fileName,
      originalFileName,
      fileSize,
      uploadedAt,
      liked,
      tags,
      desc,
      chunkInfo,
      thumbUrl,
    },
  };
}

listRoutes.get(
  "/list",
  authMiddleware,
  zValidator(
    "query",
    z.object({
      limit: z.coerce.number().int().positive().default(50),
      cursor: z.string().optional(),
      fileType: z.enum(FileType).optional(),
      view: z.literal("library").optional(),
    })
  ),
  async (c) => {
    const { limit, cursor, fileType, view } = c.req.valid("query");
    const kv = c.env.oh_file_url;

    const options = {
      prefix: fileType ? `${fileType}:` : undefined,
      limit: Math.min(limit, 1000),
      cursor,
    };

    try {
      c.header("Cache-Control", "private, no-store");
      const compact = view === "library";
      const pattern =
        compact && !fileType
          ? /^(img|audio|video|doc):/
          : /^(img|audio|video|doc|trash):/;
      let scanned = 0;
      // Internal keys can occupy an entire KV page. Stop at the first
      // useful page and never let one UI request scan the whole namespace.
      for (let page = 1; ; page++) {
        const result: ListFilesResponse = await kv.list(options);
        scanned += result.keys.length;
        const keys = result.keys.filter(
          (item) => pattern.test(item.name) && (!compact || item.metadata)
        );
        if (
          !compact ||
          keys.length ||
          result.list_complete ||
          page >= 3 ||
          !result.cursor ||
          result.cursor === options.cursor
        ) {
          return c.json({
            success: true,
            data: {
              keys: compact ? keys.map(libraryItem) : keys,
              list_complete: result.list_complete,
              cursor: result.cursor,
              ...(compact && { scanned }),
            },
          });
        }
        options.cursor = result.cursor;
      }
    } catch (err) {
      console.error("[KV:list] error:", err);
      return fail(c, "Failed to fetch files");
    }
  }
);
