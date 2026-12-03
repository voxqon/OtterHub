import { t } from "@/lib/i18n/core";
import { MAX_CHUNK_SIZE, type ChunkUploadInitPayload } from "@shared/types";
import { API_URL } from "./config";
import {
  completeChunkUpload,
  getUploadChunkProgress,
  uploadChunkInit,
  uploadChunkWithProgress,
  UploadHttpError,
} from "./file";

export type UploadStage =
  | "queued"
  | "preparing"
  | "uploading"
  | "confirming"
  | "waiting"
  | "offline"
  | "failed"
  | "paused"
  | "done";

type Checkpoint = {
  key: string;
  expires: number;
  confirmed?: number[];
  uncertainUntil?: Record<number, number>;
};
const activeKeys = new Set<string>();
const sessionLifetime = 60 * 60 * 1000;
const receiptVisibilityDelay = 65_000;

function checkpoint(
  name: string,
  value?: Checkpoint | null
): Checkpoint | undefined {
  try {
    const key = `otterhub:upload:${API_URL}:${name}`;
    if (value === null) localStorage.removeItem(key);
    else if (value) localStorage.setItem(key, JSON.stringify(value));
    else {
      const saved = JSON.parse(
        localStorage.getItem(key) ?? "null"
      ) as Checkpoint | null;
      if (saved && typeof saved.key === "string" && saved.expires > Date.now())
        return saved;
      if (saved) localStorage.removeItem(key);
    }
  } catch {
    // Upload can continue if storage is disabled or full.
  }
}

export async function fileFingerprint(file: File) {
  if (!globalThis.crypto?.subtle) return undefined;
  // Resume only when every byte is the same, even if a file was edited without
  // changing its name, size or modification time. The server computes the
  // actual whole-file hashes independently.
  const digests: ArrayBuffer[] = [];
  for (let offset = 0; offset < file.size; offset += MAX_CHUNK_SIZE) {
    const part = await file
      .slice(offset, offset + MAX_CHUNK_SIZE)
      .arrayBuffer();
    digests.push(await crypto.subtle.digest("SHA-256", part));
  }
  const data = await new Blob([
    JSON.stringify([file.name, file.size, file.lastModified]),
    ...digests,
  ]).arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(hash, (value) => value.toString(16).padStart(2, "0")).join(
    ""
  );
}

function wait(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
  });
}

export async function waitForUploadNetwork(
  signal: AbortSignal,
  onStage: (stage: UploadStage) => void
) {
  signal.throwIfAborted();
  if (typeof window === "undefined" || navigator.onLine !== false) return;
  onStage("offline");
  await new Promise<void>((resolve, reject) => {
    function clear() {
      window.removeEventListener("online", online);
      signal.removeEventListener("abort", cancel);
    }
    function online() {
      clear();
      resolve();
    }
    function cancel() {
      clear();
      reject(signal.reason);
    }
    window.addEventListener("online", online, { once: true });
    signal.addEventListener("abort", cancel, { once: true });
  });
}

function isStatus(error: unknown, ...statuses: number[]) {
  return error instanceof UploadHttpError && statuses.includes(error.status);
}

function unknownOutcome(error: unknown) {
  return !(error instanceof UploadHttpError) || error.status >= 500;
}

export async function withUploadRateLimit<T>(
  send: () => Promise<T>,
  signal: AbortSignal,
  report: (stage: UploadStage) => void
) {
  try {
    return await send();
  } catch (error) {
    if (!(error instanceof UploadHttpError) || error.status !== 429)
      throw error;
    const header = error.retryAfter;
    const seconds = header && /^\d+$/.test(header) ? Number(header) : NaN;
    const retryAt =
      header && !Number.isFinite(seconds) ? Date.parse(header) : NaN;
    const delay = Number.isFinite(seconds)
      ? seconds * 1000
      : Number.isFinite(retryAt)
        ? retryAt - Date.now()
        : 0;
    if (delay > 30_000) throw error;
    report("waiting");
    await wait(Math.max(500, delay) + Math.random() * 300, signal);
    return send();
  }
}

export async function runChunkUpload(
  file: File,
  payload: ChunkUploadInitPayload,
  options: {
    signal: AbortSignal;
    existingKey?: string;
    onStage?: (stage: UploadStage, percent?: number) => void;
  }
) {
  const { signal, existingKey } = options;
  const report = (stage: UploadStage, percent?: number) =>
    options.onStage?.(stage, percent);
  report("preparing");
  const fingerprint = await fileFingerprint(file);
  const flightKey =
    fingerprint ??
    existingKey ??
    `${file.name}:${file.size}:${file.lastModified}`;
  if (activeKeys.has(flightKey)) throw new Error(t("这个文件已在上传队列中"));
  activeKeys.add(flightKey);
  try {
    const local = fingerprint ? checkpoint(fingerprint) : undefined;
    let session =
      local && (!existingKey || existingKey === local.key) ? local : undefined;
    const resume = Boolean(session || existingKey);
    await waitForUploadNetwork(signal, report);
    if (!session) {
      report("preparing");
      const key = existingKey ?? (await uploadChunkInit(payload, signal));
      session = { key, expires: Date.now() + sessionLifetime };
    }
    const { key } = session;
    const uncertainUntil = (session.uncertainUntil ??= {});
    const confirmed = new Set(session.confirmed);
    const save = () => {
      if (fingerprint)
        checkpoint(fingerprint, { ...session, confirmed: [...confirmed] });
    };
    save();
    const total = payload.totalChunks;
    const receipts = new Map<number, string>();
    const bytes = new Map<number, number>();
    const chunkSize = (index: number) =>
      Math.min(MAX_CHUNK_SIZE, file.size - index * MAX_CHUNK_SIZE);
    const update = (stage: UploadStage) =>
      report(
        stage,
        Math.min(
          99,
          Math.floor(
            ([...bytes.values()].reduce((sum, value) => sum + value, 0) /
              file.size) *
              100
          )
        )
      );
    async function refresh() {
      await waitForUploadNetwork(signal, report);
      update("confirming");
      const progress = await getUploadChunkProgress(key, signal);
      if (progress.total !== total) throw new Error(t("文件不匹配"));
      progress.uploadedIndices.forEach((index, i) => {
        const receipt = progress.receipts[i];
        if (!receipt || index < 0 || index >= total) return;
        receipts.set(index, receipt);
        confirmed.add(index);
        bytes.set(index, chunkSize(index));
        delete uncertainUntil[index];
      });
      save();
    }
    async function retryMissing<T>(request: () => Promise<T>) {
      try {
        return await request();
      } catch (error) {
        if (!isStatus(error, 404)) throw error;
        report("waiting");
        await wait(1400, signal);
        return request();
      }
    }
    if (resume) await retryMissing(refresh);
    const missing = Array.from({ length: total }, (_, index) => index).filter(
      (index) => !receipts.has(index)
    );
    if (
      missing.some(
        (index) =>
          confirmed.has(index) || (uncertainUntil[index] ?? 0) > Date.now()
      )
    )
      throw new Error(t("服务器仍在确认分片，请稍后继续上传"));
    let next = 0;
    let failed = false;
    let failure: unknown;
    async function uploadMissing() {
      while (!failed && next < missing.length) {
        const index = missing[next++];
        const size = chunkSize(index);
        const start = index * MAX_CHUNK_SIZE;
        try {
          await waitForUploadNetwork(signal, report);
          report("queued");
          const result = await withUploadRateLimit(
            () =>
              retryMissing(() =>
                uploadChunkWithProgress(
                  key,
                  index,
                  file.slice(start, start + size),
                  (progress) => {
                    bytes.set(
                      index,
                      Math.min(
                        size,
                        Math.floor((progress.percent * size) / 100)
                      )
                    );
                    update(
                      progress.percent === 100 ? "confirming" : "uploading"
                    );
                  },
                  signal,
                  () => {
                    uncertainUntil[index] =
                      Date.now() + 180_000 + receiptVisibilityDelay;
                    save();
                    update("uploading");
                  }
                )
              ),
            signal,
            report
          );
          if (result.chunkIndex !== index || !result.receipt)
            throw new Error(t("请求失败"));
          receipts.set(index, result.receipt);
          confirmed.add(index);
          bytes.set(index, size);
          delete uncertainUntil[index];
          save();
        } catch (error) {
          if (!signal.aborted && !unknownOutcome(error))
            delete uncertainUntil[index];
          else if (uncertainUntil[index])
            uncertainUntil[index] = Date.now() + receiptVisibilityDelay;
          save();
          failed = true;
          failure ??= error;
        }
      }
    }
    await Promise.all([uploadMissing(), uploadMissing()]);
    signal.throwIfAborted();
    if (failed && unknownOutcome(failure)) {
      // Inspect provider receipts before resending a mutation whose result was lost.
      await refresh();
      if (missing.some((index) => (uncertainUntil[index] ?? 0) > Date.now()))
        throw new Error(t("服务器仍在确认分片，请稍后继续上传"));
      if (receipts.size < total) throw failure;
    } else if (failed) throw failure;
    update("confirming");
    const finish = () =>
      completeChunkUpload(key, [...receipts.values()], signal);
    let metadata;
    try {
      metadata = await finish();
    } catch (error) {
      if (!unknownOutcome(error) && !isStatus(error, 404)) throw error;
      await waitForUploadNetwork(signal, report);
      report("waiting");
      await wait(1400, signal);
      update("confirming");
      metadata = await finish();
    }
    if (fingerprint) checkpoint(fingerprint, null);
    return { key, metadata };
  } finally {
    activeKeys.delete(flightKey);
  }
}
