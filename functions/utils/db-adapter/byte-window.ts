/** Slice a full upstream body when it ignores Range, with bounded buffering. */
export function byteWindow(
  body: ReadableStream<Uint8Array>,
  offset: number,
  length: number
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (length > 0) {
        const { value, done } = await reader.read();
        if (done) {
          controller.error(
            new Error("Upstream body ended before requested range")
          );
          return;
        }
        const start = Math.min(offset, value.byteLength);
        offset -= start;
        const count = Math.min(length, value.byteLength - start);
        if (!count) continue;
        length -= count;
        controller.enqueue(value.subarray(start, start + count));
        if (!length) {
          controller.close();
          await reader.cancel().catch(() => undefined);
        }
        return;
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}
