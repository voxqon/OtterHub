export function createUploadQueue(limit: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(
    upload: () => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> => {
    signal?.throwIfAborted();
    if (active >= limit) {
      await new Promise<void>((resolve, reject) => {
        const start = () => {
          signal?.removeEventListener("abort", abort);
          resolve();
        };
        const abort = () => {
          const index = waiting.indexOf(start);
          if (index >= 0) waiting.splice(index, 1);
          reject(signal?.reason);
        };
        waiting.push(start);
        signal?.addEventListener("abort", abort, { once: true });
      });
    } else active++;
    try {
      signal?.throwIfAborted();
      return await upload();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
