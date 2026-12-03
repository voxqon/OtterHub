import { MAX_CHUNK_SIZE } from "@shared/types";

type DigestStream = WritableStream<Uint8Array> & {
  digest: Promise<ArrayBuffer>;
};

export type ContentHashes = { md5: string; sha256: string };

export class ContentUploadError extends Error {
  constructor(
    message: string,
    readonly status: 413 | 503 = 503
  ) {
    super(message);
  }
}

export const hexDigest = (data: ArrayBuffer) =>
  Array.from(new Uint8Array(data), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");

export function contentHasher() {
  const RuntimeCrypto = crypto as Crypto & {
    DigestStream: new (algorithm: string) => DigestStream;
  };
  const streams = [
    new RuntimeCrypto.DigestStream("MD5"),
    new RuntimeCrypto.DigestStream("SHA-256"),
  ];
  const writers = streams.map((stream) => stream.getWriter());
  const digests = Promise.all(streams.map((stream) => stream.digest));
  void digests.catch(() => undefined);
  return {
    async write(bytes: Uint8Array) {
      if (bytes.byteLength)
        await Promise.all(writers.map((w) => w.write(bytes)));
    },
    async finish(): Promise<ContentHashes> {
      await Promise.all(writers.map((w) => w.close()));
      const [md5, sha256] = await digests;
      return { md5: hexDigest(md5), sha256: hexDigest(sha256) };
    },
    async abort() {
      await Promise.allSettled(writers.map((writer) => writer.abort()));
    },
  };
}

export async function hashStream(
  stream: ReadableStream<Uint8Array>
): Promise<ContentHashes> {
  let hasher: ReturnType<typeof contentHasher> | undefined;
  try {
    hasher = contentHasher();
    await stream.pipeTo(new WritableStream({ write: hasher.write }));
    return await hasher.finish();
  } catch (error) {
    await hasher?.abort();
    console.error("Failed to read and hash uploaded content", error);
    throw new ContentUploadError("Could not verify uploaded file content");
  }
}

// URL uploads may have no Content-Length. Split by actual bytes, using the same
// boundaries as resumable uploads so both upload paths can share storage.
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
