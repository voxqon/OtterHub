import { MAX_CHUNK_SIZE } from "@shared/types";

// URL uploads may have no Content-Length. Split by actual bytes, using the same
// boundaries as resumable uploads to stay within the provider limit.
export async function* readUploadParts(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  let buffer: Uint8Array<ArrayBuffer> = new Uint8Array(MAX_CHUNK_SIZE);
  let offset = 0;
  let done = false;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) {
        done = true;
        if (offset) yield buffer.subarray(0, offset);
        return;
      }
      const bytes = result.value;
      let consumed = 0;
      while (consumed < bytes.byteLength) {
        const length = Math.min(
          bytes.byteLength - consumed,
          buffer.length - offset
        );
        buffer.set(bytes.subarray(consumed, consumed + length), offset);
        offset += length;
        consumed += length;
        if (offset === buffer.length) {
          yield buffer;
          buffer = new Uint8Array(MAX_CHUNK_SIZE);
          offset = 0;
        }
      }
    }
  } finally {
    if (!done) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
