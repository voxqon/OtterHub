import type { Context } from "hono";
import { fail } from "./response";
import { ContentUploadError } from "./content-digests";

export class UploadRateLimitError extends Error {
  constructor(readonly retryAfter: number) {
    super("Storage rate limit reached");
  }
}

export function uploadRateLimitResponse(c: Context, error: unknown) {
  if (error instanceof ContentUploadError)
    return fail(c, error.message, error.status);
  if (!(error instanceof UploadRateLimitError)) return;
  c.header("Retry-After", String(error.retryAfter));
  return fail(c, error.message, 429);
}
