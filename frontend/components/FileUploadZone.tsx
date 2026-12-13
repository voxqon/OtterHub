"use client";

import { t, useLocale } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Upload,
  FolderUp,
  FileUp,
  Loader2,
  Link2,
  CheckCircle2,
  AlertCircle,
  PauseCircle,
  RotateCcw,
  Trash2,
  ArrowRight,
  ImageIcon,
  Music,
  Video,
  FileText,
  ShieldCheck,
  ShieldOff,
  ClipboardPaste,
  Sparkles,
  X,
} from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TagSelector } from "@/components/TagSelector";
import { uploadByUrl } from "@/lib/api";
import { uploadFileWithProgress, UploadHttpError } from "@/lib/api/file";
import { createUploadQueue } from "@/lib/api/upload-queue";
import {
  runChunkUpload,
  waitForUploadNetwork,
  withUploadRateLimit,
  type UploadStage,
} from "@/lib/api/resumable-upload";
import {
  formatFileSize,
  getFileType,
  getFileTypeFromKey,
  cn,
  scanFiles,
} from "@/lib/utils";
import { extractFileNameFromUrl } from "@shared/utils/file";
import { useFileDataStore } from "@/stores/file";
import { useUploadStatusStore } from "@/stores/ui-store";
import { toast } from "sonner";
import {
  FileTag,
  FileType,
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
  fileType: FileType;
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

function FileTypeIcon({ fileType }: { fileType: FileType }) {
  switch (fileType) {
    case FileType.Image:
      return <ImageIcon className="h-4 w-4 text-sky-500" />;
    case FileType.Audio:
      return <Music className="h-4 w-4 text-emerald-500" />;
    case FileType.Video:
      return <Video className="h-4 w-4 text-indigo-500" />;
    default:
      return <FileText className="h-4 w-4 text-amber-500" />;
  }
}

export function FileUploadZone({ active }: { active: boolean }) {
  useLocale();
  const addFileLocal = useFileDataStore((s) => s.addFileLocal);
  const setActiveUploadCount = useUploadStatusStore((s) => s.setActiveCount);
  const { nsfwDetection, defaultUploadTags } = useGeneralSettingsStore();

  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<
    Record<string, UploadProgressItem>
  >({});
  const [sessionTags, setSessionTags] = useState<FileTag[]>(defaultUploadTags);
  const [hasCustomTags, setHasCustomTags] = useState(false);
  const [showUrlForm, setShowUrlForm] = useState(false);
  const [remoteUrl, setRemoteUrl] = useState("");
  const [remoteFileName, setRemoteFileName] = useState("");
  const [isUrlUploading, setIsUrlUploading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const nextId = useRef(0);
  const filesRef = useRef(new Map<string, File>());
  const controllers = useRef(new Map<string, AbortController>());
  const activeRef = useRef(active);
  activeRef.current = active;

  const activeTags = hasCustomTags ? sessionTags : defaultUploadTags;

  useEffect(() => {
    const activeControllers = controllers.current;
    return () => {
      for (const controller of activeControllers.values()) controller.abort();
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
    async (id: string, file: File, tagsSnapshot: FileTag[]) => {
      if (controllers.current.has(id)) return;
      const controller = new AbortController();
      const { signal } = controller;
      controllers.current.set(id, controller);
      const large = file.size > MAX_CHUNK_SIZE;
      const fileType = getFileType(file.type, file.name);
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
              fileType,
              error,
            },
          };
        });
      };

      update("queued", 0);
      try {
        await runFile(async () => {
          if (large) {
            const result = await runChunkUpload(
              file,
              {
                fileType,
                fileName: file.name,
                fileSize: file.size,
                totalChunks: Math.ceil(file.size / MAX_CHUNK_SIZE),
                tags: tagsSnapshot,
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
          let isUnsafe = false;
          if (nsfwDetection && file.type.startsWith("image/")) {
            const { nsfwDetector } = await import("@/lib/nsfw-detector");
            signal.throwIfAborted();
            isUnsafe = await nsfwDetector.isUnsafeImg(file);
          }
          signal.throwIfAborted();
          const key = await withUploadRateLimit(
            async () => {
              submitted = false;
              update("queued");
              return uploadFileWithProgress(
                file,
                { nsfw: isUnsafe, tags: tagsSnapshot },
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
                    ...tagsSnapshot,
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
        if (!activeRef.current) {
          toast.success(`${t("上传成功")}: ${file.name}`);
        }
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
    [addFileLocal, dismiss, nsfwDetection]
  );

  const handleFiles = useCallback(
    (files: FileList | File[]) => {
      const tagsSnapshot = [...activeTags];
      for (const file of Array.from(files)) {
        if (file.size > MAX_FILE_SIZE) {
          toast.warning(t("文件大小超过 {0}", formatFileSize(MAX_FILE_SIZE)));
          continue;
        }
        if (file.name.length > MAX_FILENAME_LENGTH) {
          toast.warning(t("文件名不能超过 {0} 个字符", MAX_FILENAME_LENGTH));
          continue;
        }
        const id = String(nextId.current++);
        filesRef.current.set(id, file);
        void startFile(id, file, tagsSnapshot);
      }
    },
    [activeTags, startFile]
  );

  const handleUrlUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = remoteUrl.trim();
    if (!trimmedUrl || isUrlUploading) return;

    try {
      const parsed = new URL(trimmedUrl);
      if (!["http:", "https:"].includes(parsed.protocol)) {
        toast.warning(t("请输入有效的 HTTP/HTTPS 链接"));
        return;
      }
    } catch {
      toast.warning(t("请输入有效的 HTTP/HTTPS 链接"));
      return;
    }

    const customName = remoteFileName.trim();
    if (customName && customName.length > MAX_FILENAME_LENGTH) {
      toast.warning(t("文件名不能超过 {0} 个字符", MAX_FILENAME_LENGTH));
      return;
    }

    const id = String(nextId.current++);
    const displayName =
      customName || extractFileNameFromUrl(trimmedUrl) || "remote_file";
    const guessedType = getFileType("", displayName);

    setIsUrlUploading(true);
    setUploadProgress((prev) => ({
      ...prev,
      [id]: {
        name: displayName,
        size: 0,
        percent: 45,
        stage: "uploading",
        fileType: guessedType,
      },
    }));

    try {
      const result = await uploadByUrl(
        trimmedUrl,
        customName || undefined,
        false,
        activeTags
      );
      const resolvedType = getFileTypeFromKey(result.key);
      addFileLocal(
        {
          name: result.key,
          metadata: {
            fileName: displayName,
            fileSize: result.fileSize,
            uploadedAt: Date.now(),
            liked: false,
            tags: [...activeTags],
          },
        },
        resolvedType
      );
      setUploadProgress((prev) => ({
        ...prev,
        [id]: {
          name: displayName,
          size: result.fileSize,
          percent: 100,
          stage: "done",
          fileType: resolvedType,
        },
      }));
      toast.success(t("远程文件导入成功"));
      setRemoteUrl("");
      setRemoteFileName("");
      setShowUrlForm(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : t("上传失败");
      setUploadProgress((prev) => ({
        ...prev,
        [id]: {
          name: displayName,
          size: 0,
          percent: 0,
          stage: "failed",
          fileType: guessedType,
          error: message,
        },
      }));
      toast.error(message);
    } finally {
      setIsUrlUploading(false);
    }
  };

  // Full-window file drag-and-drop listener
  useEffect(() => {
    if (!active) return;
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
  }, [active, handleFiles]);

  // Clipboard paste upload when active
  useEffect(() => {
    if (!active) return;
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        e.preventDefault();
        void handleFiles(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [active, handleFiles]);

  const progressEntries = useMemo(
    () => Object.entries(uploadProgress),
    [uploadProgress]
  );

  const stats = useMemo(() => {
    let uploading = 0;
    let done = 0;
    let failed = 0;
    let paused = 0;
    let totalPercent = 0;

    for (const [, item] of progressEntries) {
      totalPercent += item.percent;
      if (item.stage === "done") done += 1;
      else if (item.stage === "failed") failed += 1;
      else if (item.stage === "paused") paused += 1;
      else uploading += 1;
    }

    const avgPercent =
      progressEntries.length > 0
        ? Math.round(totalPercent / progressEntries.length)
        : 0;
    return { uploading, done, failed, paused, avgPercent };
  }, [progressEntries]);

  useEffect(() => {
    setActiveUploadCount(stats.uploading);
  }, [setActiveUploadCount, stats.uploading]);

  const clearCompleted = () => {
    setUploadProgress((prev) => {
      const next: Record<string, UploadProgressItem> = {};
      for (const [key, item] of Object.entries(prev)) {
        if (item.stage !== "done") next[key] = item;
      }
      return next;
    });
  };

  const retryAll = () => {
    const tagsSnapshot = [...activeTags];
    for (const [key, item] of progressEntries) {
      if (item.stage === "failed" || item.stage === "paused") {
        const file = filesRef.current.get(key);
        if (file) void startFile(key, file, tagsSnapshot);
      }
    }
  };

  const hasRetryable = progressEntries.some(
    ([key, item]) =>
      (item.stage === "failed" || item.stage === "paused") &&
      filesRef.current.has(key)
  );

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Full-screen drop overlay when dragging files over window */}
      {isDragging && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-md p-6 animate-in fade-in duration-150 pointer-events-none">
          <div className="flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-primary bg-card/95 px-10 py-12 text-center shadow-2xl max-w-md w-full animate-in zoom-in-95 duration-150">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/25 animate-float-gentle">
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

      {/* Hero Upload Dropzone */}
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
          "group relative overflow-hidden rounded-3xl border-2 border-dashed px-6 py-10 sm:px-10 sm:py-12 text-center cursor-pointer transition-all duration-300",
          isDragging
            ? "border-primary bg-primary/10 shadow-xl shadow-primary/10 scale-[1.01]"
            : "border-border/90 bg-linear-to-b from-card/95 to-card/70 hover:border-primary/60 hover:shadow-lg hover:shadow-primary/5"
        )}
      >
        <div className="pointer-events-none absolute inset-0 bg-radial from-primary/[0.06] via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />

        <div className="relative z-10 flex flex-col items-center">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/20 transition-all duration-300 group-hover:-translate-y-1 group-hover:bg-primary group-hover:text-primary-foreground group-hover:shadow-lg group-hover:shadow-primary/25">
            <Upload className="h-7 w-7" />
          </div>

          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-foreground">
            {t("拖拽文件到此处，或点击浏览本地文件")}
          </h2>
          <p className="mt-2 max-w-xl text-xs sm:text-sm text-muted-foreground leading-relaxed">
            {t(
              "支持图片、音频、视频及文档，单文件最大 {0}，大文件自动分片与断点续传",
              formatFileSize(MAX_FILE_SIZE)
            )}
          </p>

          {/* Primary Actions */}
          <div
            className="mt-6 flex flex-wrap items-center justify-center gap-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <Button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-10 rounded-xl px-5 gap-2 shadow-sm shadow-primary/20 transition-transform active:scale-[0.98]"
            >
              <FileUp className="h-4 w-4" />
              <span>{t("选择文件")}</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => folderInputRef.current?.click()}
              className="h-10 rounded-xl px-4 gap-2 bg-background/80 transition-transform active:scale-[0.98]"
            >
              <FolderUp className="h-4 w-4 text-primary" />
              <span>{t("选择文件夹")}</span>
            </Button>

            <Button
              type="button"
              variant={showUrlForm ? "secondary" : "outline"}
              onClick={() => setShowUrlForm((v) => !v)}
              className="h-10 rounded-xl px-4 gap-2 bg-background/80 transition-transform active:scale-[0.98]"
            >
              <Link2 className="h-4 w-4 text-primary" />
              <span>{t("URL 导入")}</span>
            </Button>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <ClipboardPaste className="h-3.5 w-3.5 text-primary/80" />
              {t("支持 Ctrl+V 直接粘贴文件")}
            </span>
            <span className="hidden sm:inline text-border">•</span>
            <span>{t("大文件中断后，重新选择原文件即可续传。")}</span>
          </div>
        </div>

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
        <input
          ref={folderInputRef}
          type="file"
          multiple
          {...({ webkitdirectory: "", directory: "" } as Record<
            string,
            string
          >)}
          onChange={(e) => {
            if (e.target.files) {
              void handleFiles(e.target.files);
              e.target.value = "";
            }
          }}
          className="hidden"
        />
      </div>

      {/* Expandable URL Remote Upload Form */}
      {showUrlForm && (
        <form
          onSubmit={handleUrlUpload}
          className="rounded-2xl border border-primary/25 bg-card p-4 sm:p-5 shadow-xs animate-in fade-in slide-in-from-top-2 duration-200 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Link2 className="h-4 w-4 text-primary" />
              <span>{t("通过 URL 远程导入")}</span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setShowUrlForm(false)}
              aria-label={t("关闭")}
              className="h-7 w-7 rounded-lg text-muted-foreground"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_220px_auto]">
            <Input
              type="url"
              required
              placeholder="https://example.com/file.png"
              value={remoteUrl}
              onChange={(e) => setRemoteUrl(e.target.value)}
              disabled={isUrlUploading}
              className="h-10 rounded-xl bg-background"
            />
            <Input
              type="text"
              placeholder={t("自定义文件名（可选）")}
              value={remoteFileName}
              onChange={(e) => setRemoteFileName(e.target.value)}
              disabled={isUrlUploading}
              className="h-10 rounded-xl bg-background"
            />
            <Button
              type="submit"
              disabled={isUrlUploading || !remoteUrl.trim()}
              className="h-10 rounded-xl px-5 gap-2"
            >
              {isUrlUploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              <span>{t("开始导入")}</span>
            </Button>
          </div>
        </form>
      )}

      {/* Session Upload Options Strip */}
      <div className="rounded-2xl border border-border bg-card/85 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-2xs">
        <div className="flex-1 min-w-0 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <span>{t("本次上传标签")}</span>
            {hasCustomTags && (
              <button
                type="button"
                onClick={() => {
                  setHasCustomTags(false);
                  setSessionTags(defaultUploadTags);
                }}
                className="text-[11px] font-medium normal-case text-primary hover:underline cursor-pointer"
              >
                {t("恢复默认")}
              </button>
            )}
          </div>
          <TagSelector
            tags={activeTags}
            onChange={(next) => {
              setHasCustomTags(true);
              setSessionTags(next);
            }}
            placeholder={t("添加标签...")}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium",
              nsfwDetection
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-border bg-muted/50 text-muted-foreground"
            )}
          >
            {nsfwDetection ? (
              <ShieldCheck className="h-3.5 w-3.5" />
            ) : (
              <ShieldOff className="h-3.5 w-3.5" />
            )}
            <span>
              {nsfwDetection
                ? t("NSFW 自动检测已开启")
                : t("NSFW 自动检测已关闭")}
            </span>
          </span>
        </div>
      </div>

      {/* Upload Queue or Quick Capabilities */}
      {progressEntries.length > 0 ? (
        <section className="rounded-2xl border border-border bg-card/90 p-4 sm:p-5 space-y-4 shadow-2xs animate-in fade-in slide-in-from-bottom-2 duration-200">
          {/* Queue Summary Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold tracking-tight">
                  {t("上传队列")}
                </h3>
                <span className="rounded-lg bg-muted px-2 py-0.5 text-[11px] font-mono tabular-nums text-muted-foreground">
                  {progressEntries.length}
                </span>
                {stats.uploading > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {t("进行中 {0}", stats.uploading)}
                  </span>
                )}
                {stats.done > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3 w-3" />
                    {t("已完成 {0}", stats.done)}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <Progress
                  value={stats.avgPercent}
                  className="h-1.5 w-40 sm:w-56 rounded-full"
                />
                <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                  {stats.avgPercent}%
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {hasRetryable && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={retryAll}
                  className="h-8 rounded-xl gap-1.5 text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t("全部重试")}
                </Button>
              )}
              {stats.done > 0 && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={clearCompleted}
                    className="h-8 rounded-xl gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t("清空已完成")}
                  </Button>
                  <Button
                    asChild
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-xl gap-1.5 text-xs border-primary/30 text-primary hover:bg-primary/10"
                  >
                    <Link href="/">
                      <span>{t("前往文件列表")}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Queue Items Grid */}
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {progressEntries.map(([key, item]) => {
              const isDone = item.stage === "done";
              const isFailed = item.stage === "failed";
              const isPaused = item.stage === "paused";
              const isActive = !isDone && !isFailed && !isPaused;

              return (
                <div
                  key={key}
                  className={cn(
                    "rounded-2xl border p-3.5 transition-all duration-200 animate-in fade-in slide-in-from-top-1",
                    isDone
                      ? "border-emerald-500/30 bg-emerald-500/[0.04]"
                      : isFailed
                        ? "border-destructive/35 bg-destructive/[0.04]"
                        : "border-border bg-background/70"
                  )}
                >
                  <div className="flex items-start justify-between gap-2.5 mb-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-muted/80 border border-border/60">
                        {isDone ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                        ) : isFailed ? (
                          <AlertCircle className="h-4 w-4 text-destructive" />
                        ) : isPaused ? (
                          <PauseCircle className="h-4 w-4 text-amber-500" />
                        ) : (
                          <FileTypeIcon fileType={item.fileType} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p
                          className="text-xs font-semibold text-foreground truncate"
                          title={item.name}
                        >
                          {item.name}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-muted-foreground">
                          {item.size > 0 ? formatFileSize(item.size) : "URL"}
                        </p>
                      </div>
                    </div>

                    <span
                      className={cn(
                        "shrink-0 font-mono text-xs font-semibold tabular-nums",
                        isDone
                          ? "text-emerald-600 dark:text-emerald-400"
                          : isFailed
                            ? "text-destructive"
                            : "text-primary"
                      )}
                    >
                      {item.percent}%
                    </span>
                  </div>

                  <Progress
                    aria-label={item.name}
                    value={item.percent}
                    className="h-1.5 rounded-full"
                  />

                  <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                    <span
                      role="status"
                      className={cn(
                        "inline-flex items-center gap-1 font-medium",
                        isDone
                          ? "text-emerald-600 dark:text-emerald-400"
                          : isFailed
                            ? "text-destructive"
                            : isPaused
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-muted-foreground"
                      )}
                    >
                      {isActive && (
                        <Loader2
                          aria-hidden="true"
                          className="h-3 w-3 animate-spin text-primary"
                        />
                      )}
                      {stageLabel(item.stage)}
                    </span>

                    <div className="flex items-center gap-1">
                      {(isPaused || isFailed) && filesRef.current.has(key) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            const file = filesRef.current.get(key);
                            if (file)
                              void startFile(key, file, [...activeTags]);
                          }}
                          className="h-6 px-2 text-[11px] rounded-lg"
                        >
                          {item.size > MAX_CHUNK_SIZE
                            ? t("继续上传")
                            : t("重试")}
                        </Button>
                      )}
                      {isActive && controllers.current.has(key) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => controllers.current.get(key)?.abort()}
                          className="h-6 px-2 text-[11px] rounded-lg text-muted-foreground hover:text-foreground"
                        >
                          {item.size > MAX_CHUNK_SIZE
                            ? t("暂停上传")
                            : t("取消上传")}
                        </Button>
                      )}
                      {!isActive && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => dismiss(key)}
                          className="h-6 px-2 text-[11px] rounded-lg text-muted-foreground hover:text-foreground"
                        >
                          {t("关闭")}
                        </Button>
                      )}
                    </div>
                  </div>

                  {item.error && (
                    <p className="mt-2 break-words text-[11px] text-destructive/90 leading-relaxed">
                      {item.error}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            {
              icon: Sparkles,
              title: t("自动分片与续传"),
              desc: t(
                "大文件自动分片并发传输，中断后重新选择同一文件即可无缝续传。"
              ),
            },
            {
              icon: FolderUp,
              title: t("文件夹与剪贴板"),
              desc: t(
                "支持整文件夹拖入上传，也可在页面内直接 Ctrl+V 粘贴图片与文件。"
              ),
            },
            {
              icon: Link2,
              title: t("URL 远程拉取"),
              desc: t(
                "输入远程文件直链即可由服务端流式导入，无需先下载到本地。"
              ),
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-2xl border border-border/80 bg-card/70 p-4 transition-all duration-200 hover:border-primary/35 hover:bg-card hover:-translate-y-0.5 shadow-2xs"
            >
              <div className="mb-2.5 flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <item.icon className="h-4 w-4" />
              </div>
              <h3 className="text-xs sm:text-sm font-semibold text-foreground">
                {item.title}
              </h3>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
