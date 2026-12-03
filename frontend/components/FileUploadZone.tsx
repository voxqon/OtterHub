"use client";

import { t, useLocale } from "@/lib/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { Upload, FolderUp, FileUp, Loader2 } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { uploadFileWithProgress, UploadHttpError } from "@/lib/api/file";
import { createUploadQueue } from "@/lib/api/upload-queue";
import {
  runChunkUpload,
  waitForUploadNetwork,
  withUploadRateLimit,
  type UploadStage,
} from "@/lib/api/resumable-upload";
import { formatFileSize, getFileType, cn, scanFiles } from "@/lib/utils";
import { useFileDataStore } from "@/stores/file";
import { nsfwDetector } from "@/lib/nsfw-detector";
import { toast } from "sonner";
import {
  FileTag,
  MAX_CHUNK_SIZE,
  MAX_FILENAME_LENGTH,
  MAX_FILE_SIZE,
} from "@shared/types";
import { useGeneralSettingsStore } from "@/stores/general-store";
const runFile = createUploadQueue(2);

interface UploadProgressItem {
  name: string;
  size: number;
  percent: number;
  stage: UploadStage;
  error?: string;
}

function stageLabel(stage: UploadStage) {
  switch (stage) {
    case "queued":
      return t("等待上传");
    case "preparing":
      return t("准备文件");
    case "uploading":
      return t("上传中...");
    case "confirming":
      return t("等待服务器确认");
    case "waiting":
      return t("稍候重试");
    case "offline":
      return t("等待网络恢复");
    case "paused":
      return t("已暂停");
    case "failed":
      return t("上传失败");
    case "done":
      return t("上传成功");
  }
}

export function FileUploadZone() {
  useLocale();
  const addFileLocal = useFileDataStore((s) => s.addFileLocal);
  const { nsfwDetection, defaultUploadTags } = useGeneralSettingsStore();
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<
    Record<string, UploadProgressItem>
  >({});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const nextId = useRef(0);
  const filesRef = useRef(new Map<string, File>());
  const controllers = useRef(new Map<string, AbortController>());

  useEffect(() => {
    const active = controllers.current;
    return () => {
      for (const controller of active.values()) controller.abort();
    };
  }, []);

  const dismiss = useCallback((id: string) => {
    filesRef.current.delete(id);
    setUploadProgress((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }, []);

  const startFile = useCallback(
    async (id: string, file: File) => {
      if (controllers.current.has(id)) return;
      const controller = new AbortController();
      const { signal } = controller;
      controllers.current.set(id, controller);
      const large = file.size > MAX_CHUNK_SIZE;
      let submitted = false;
      const update = (stage: UploadStage, percent?: number, error?: string) => {
        setUploadProgress((previous) => {
          const value = percent ?? previous[id]?.percent ?? 0;
          const current = previous[id];
          if (
            current &&
            current.stage === stage &&
            current.percent === value &&
            current.error === error
          )
            return previous;
          return {
            ...previous,
            [id]: {
              name: file.name,
              size: file.size,
              percent: value,
              stage,
              error,
            },
          };
        });
      };
      update("queued", 0);
      try {
        await runFile(async () => {
          const fileType = getFileType(file.type, file.name);
          if (large) {
            const result = await runChunkUpload(
              file,
              {
                fileType,
                fileName: file.name,
                fileSize: file.size,
                totalChunks: Math.ceil(file.size / MAX_CHUNK_SIZE),
                tags: defaultUploadTags,
              },
              { signal, onStage: update }
            );
            addFileLocal(
              { name: result.key, metadata: result.metadata },
              fileType
            );
            return;
          }
          await waitForUploadNetwork(signal, update);
          update("preparing");
          const isUnsafe = nsfwDetection
            ? await nsfwDetector.isUnsafeImg(file)
            : false;
          signal.throwIfAborted();
          const key = await withUploadRateLimit(
            async () => {
              submitted = false;
              update("queued");
              return uploadFileWithProgress(
                file,
                { nsfw: isUnsafe, tags: defaultUploadTags },
                (p) =>
                  update(
                    p.percent === 100 ? "confirming" : "uploading",
                    Math.min(99, p.percent)
                  ),
                signal,
                () => {
                  submitted = true;
                  update("uploading", 0);
                }
              );
            },
            signal,
            update
          );
          addFileLocal(
            {
              name: key,
              metadata: {
                fileName: file.name,
                fileSize: file.size,
                uploadedAt: Date.now(),
                liked: false,
                tags: Array.from(
                  new Set([
                    ...defaultUploadTags,
                    ...(isUnsafe ? [FileTag.NSFW] : []),
                  ])
                ),
              },
            },
            fileType
          );
        }, signal);
        update("done", 100);
        filesRef.current.delete(id);
        setTimeout(() => dismiss(id), 1600);
      } catch (error) {
        const uncertain =
          !large &&
          submitted &&
          (!(error instanceof UploadHttpError) || error.status >= 500);
        if (signal.aborted) {
          if (large || uncertain)
            update(
              "paused",
              undefined,
              uncertain ? t("上传结果未知，重试前请先检查文件列表") : undefined
            );
          else dismiss(id);
          return;
        }
        update(
          "failed",
          undefined,
          uncertain
            ? t("上传结果未知，重试前请先检查文件列表")
            : error instanceof Error
              ? error.message
              : t("上传失败")
        );
      } finally {
        controllers.current.delete(id);
      }
    },
    [addFileLocal, defaultUploadTags, dismiss, nsfwDetection]
  );

  const handleFiles = useCallback(
    (files: FileList | File[]) => {
      for (let file of Array.from(files)) {
        if (file.size > MAX_FILE_SIZE) {
          toast.warning(t("文件大小超过 {0}", formatFileSize(MAX_FILE_SIZE)));
          continue;
        }
        if (file.name.length > MAX_FILENAME_LENGTH) {
          const extIndex = file.name.lastIndexOf(".");
          const ext =
            extIndex > 0 && file.name.length - extIndex < MAX_FILENAME_LENGTH
              ? file.name.slice(extIndex)
              : "";
          const name =
            file.name.slice(0, MAX_FILENAME_LENGTH - ext.length) + ext;
          file = new File([file], name, {
            type: file.type,
            lastModified: file.lastModified,
          });
        }
        const id = String(nextId.current++);
        filesRef.current.set(id, file);
        void startFile(id, file);
      }
    },
    [startFile]
  );
  // Listen for Header / EmptyState upload trigger event
  useEffect(() => {
    const onTrigger = () => {
      fileInputRef.current?.click();
    };
    window.addEventListener("otterhub:trigger-upload", onTrigger);
    return () =>
      window.removeEventListener("otterhub:trigger-upload", onTrigger);
  }, []);

  // Full-window file drag-and-drop listener
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types || []).includes("Files");

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setIsDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsDragging(false);
    };
    const onDrop = async (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDragging(false);

      if (e.dataTransfer?.items) {
        const files = await scanFiles(e.dataTransfer.items);
        void handleFiles(files);
      } else if (e.dataTransfer?.files) {
        void handleFiles(e.dataTransfer.files);
      }
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [handleFiles]);

  const progressEntries = Object.entries(uploadProgress);

  return (
    <div className="mb-5">
      {/* Full-screen drop overlay when dragging files over window */}
      {isDragging && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-md p-6 animate-in fade-in duration-150 pointer-events-none">
          <div className="flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-primary bg-card/95 px-10 py-12 text-center shadow-2xl max-w-md w-full">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/25">
              <FolderUp className="h-8 w-8" />
            </div>
            <p className="text-lg font-bold text-foreground">
              {t("松开鼠标即可极速上传")}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {t("支持图片、音频、视频及文档，多文件与大文件自动分片上传")}
            </p>
          </div>
        </div>
      )}

      {/* Compact, tactile drop strip */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => fileInputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        className={cn(
          "group relative flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-dashed px-4 py-3.5 sm:px-5 cursor-pointer transition-all duration-200",
          isDragging
            ? "border-primary bg-primary/10"
            : "border-border bg-card/75 hover:border-primary/50 hover:bg-card shadow-2xs"
        )}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
            <Upload className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground truncate">
              {t("拖拽文件到此处，或点击浏览本地文件")}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t("大文件中断后，重新选择原文件即可续传。")}
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          tabIndex={-1}
          className="hidden sm:inline-flex shrink-0 rounded-xl gap-1.5 font-medium"
        >
          <FileUp className="h-3.5 w-3.5" />
          {t("选择文件")}
        </Button>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          onChange={(e) => {
            if (e.target.files) {
              void handleFiles(e.target.files);
              e.target.value = "";
            }
          }}
          className="hidden"
        />
      </div>

      {/* Active Upload Progress List */}
      {progressEntries.length > 0 && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {progressEntries.map(([key, item]) => (
            <div
              key={key}
              className="rounded-xl border border-border bg-card p-3 shadow-xs animate-in fade-in slide-in-from-top-1 duration-200"
            >
              <div className="flex items-center justify-between gap-2 text-xs mb-2">
                <span className="flex items-center gap-2 min-w-0 font-medium text-foreground">
                  {!["done", "paused", "failed"].includes(item.stage) && (
                    <Loader2
                      aria-hidden="true"
                      className="h-3.5 w-3.5 shrink-0 animate-spin text-primary"
                    />
                  )}
                  <span className="truncate" title={item.name}>
                    {item.name}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-primary font-semibold tabular-nums">
                  {item.percent}%
                </span>
              </div>
              <Progress
                aria-label={item.name}
                value={item.percent}
                className="h-1.5 rounded-full"
              />
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
                <span role="status">{stageLabel(item.stage)}</span>
                <span className="font-mono tabular-nums">
                  {formatFileSize(item.size)}
                </span>
              </div>
              {item.error && (
                <p className="mt-2 break-words text-xs text-muted-foreground">
                  {item.error}
                </p>
              )}
              {item.stage !== "done" && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {item.stage === "paused" || item.stage === "failed" ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          const file = filesRef.current.get(key);
                          if (file) void startFile(key, file);
                        }}
                      >
                        {item.size > MAX_CHUNK_SIZE ? t("继续上传") : t("重试")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => dismiss(key)}
                      >
                        {t("关闭")}
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => controllers.current.get(key)?.abort()}
                    >
                      {item.size > MAX_CHUNK_SIZE
                        ? t("暂停上传")
                        : t("取消上传")}
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
