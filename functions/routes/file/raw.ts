import { Hono } from "hono";
import { getFromCache, getRangeFromCache, putToCache } from "@utils/cache";
import { MAX_CHUNK_SIZE } from "@shared/types";
import { parseRangeHeader } from "@utils/db-adapter/shared-utils";
import type { Env } from "../../types/hono";
import { fail } from "@utils/response";
import { getAuthorizedFileAccess } from "./access";

export const rawRoutes = new Hono<{ Bindings: Env }>();

rawRoutes.get("/:key", async (c) => {
  const key = c.req.param("key");
  const access = await getAuthorizedFileAccess(c.env, c.req.raw, key);

  if (access instanceof Response) {
    return access;
  }

  const { db, item, isPrivate } = access;

  try {
    const range = c.req.header("Range");
    const size = item.metadata.fileSize;
    const canCache =
      !isPrivate &&
      !item.metadata.chunkInfo &&
      size > 0 &&
      size <= MAX_CHUNK_SIZE;
    let cached: Response | null = null;
    if (canCache && !c.req.header("If-Range")) {
      try {
        const bytes = parseRangeHeader(range ?? null, size);
        if (bytes)
          cached = await getRangeFromCache(
            c.req.raw,
            bytes.start,
            bytes.end,
            size
          );
        else if (range === undefined) cached = await getFromCache(c.req.raw);
      } catch {
        // Storage remains available if the local cache lookup fails.
      }
    }
    const resp = cached ?? (await db.get(key, c.req.raw, item));
    // The browser must revalidate public previews. Only reuse its bytes after
    // checking current visibility and the actual representation's validator.
    const validator = c.req.header("If-None-Match");
    const etag = resp.headers.get("ETag");
    if (
      canCache &&
      range === undefined &&
      resp.status === 200 &&
      etag &&
      validator &&
      validator
        .split(",")
        .some(
          (tag) => tag.trim().replace(/^W\//, "") === etag.replace(/^W\//, "")
        )
    ) {
      void resp.body?.cancel().catch(() => undefined);
      return new Response(null, {
        status: 304,
        headers: { ETag: etag, "Cache-Control": "no-cache" },
      });
    }
    if (
      !cached &&
      canCache &&
      range === undefined &&
      resp.status === 200 &&
      resp.headers.get("Content-Length") === String(size) &&
      !resp.headers.has("Set-Cookie") &&
      !resp.headers.has("Content-Encoding")
    ) {
      c.executionCtx.waitUntil(
        putToCache(c.req.raw, resp.clone(), "file").catch(() => undefined)
      );
    }
    const headers = new Headers(resp.headers);
    // Re-check the current visibility before reusing any edge cache bytes.
    headers.set(
      "Cache-Control",
      isPrivate ? "private, no-store, max-age=0" : "no-cache"
    );
    return new Response(resp.body, {
      status: resp.status,
      statusText: resp.statusText,
      headers,
    });
  } catch (error: any) {
    console.error("Fetch raw file error:", error);
    return fail(c, error.message);
  }
});
