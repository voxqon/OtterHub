"use client";

import { Check, Loader2, Play, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FileTagBadge } from "@/components/FileTagBadge";
import { FileActions } from "./FileActions";
import { FileContent } from "./FileContent";
import { FileItem, FileType } from "@shared/types";
import { cn, formatFileSize, formatDate } from "@/lib/utils";
import { useFileCardActions } from "./hooks";
import { NsfwSign } from "./NsfwSign";
import { fileTypeLabel } from "@/components/FileTypeTabs";
import { useGeneralSettingsStore } from "@/stores/general-store";
import { t, useLocale } from "@/lib/i18n";
import { ImageLoadMode } from "@/lib/types";

interface FileCardGridProps {
  file: FileItem;
  actions: ReturnType<typeof useFileCardActions>;
}

export function FileCardGrid({ file, actions }: FileCardGridProps) {
  useLocale();
  const {
    isSelected,
    fileType,
    blur,
    isIncompleteUpload,
    isResuming,
    setShowDetail,
    handleSelect,
    handleDelete,
    handleCopyLink,
    handleDownload,
    handleView,
    handleEdit,
    handleToggleLike,
    handleResumeUpload,
  } = actions;

  const safeMode = useGeneralSettingsStore((s) => s.safeMode);
  const imageLoadMode = useGeneralSettingsStore((s) => s.imageLoadMode);
  const tags = file.metadata?.tags ?? [];
  const desc = file.metadata?.desc;
  const showPoster =
    fileType === FileType.Video &&
    !!file.metadata?.thumbUrl &&
    imageLoadMode !== ImageLoadMode.NoImage;
  const hasMedia = fileType === FileType.Image || showPoster;

  const stageBg: Record<FileType, string> = {
    [FileType.Image]: "bg-muted/50",
    [FileType.Video]:
      "bg-violet-500/[0.08] text-violet-600 dark:text-violet-300",
    [FileType.Audio]:
      "bg-emerald-500/[0.08] text-emerald-700 dark:text-emerald-300",
    [FileType.Document]: "bg-sky-500/[0.07] text-sky-700 dark:text-sky-300",
    [FileType.Trash]: "bg-muted/50",
  };

  return (
    <div
      className={cn(
        "group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card transition-colors duration-150",
        isSelected
          ? "border-primary ring-2 ring-primary/30 shadow-md shadow-primary/10"
          : "border-border hover:border-primary/50"
      )}
    >
      {/* Top Media Stage */}
      <div
        className={cn(
          "relative aspect-4/3 sm:aspect-[1.65] w-full overflow-hidden flex items-center justify-center",
          stageBg[fileType],
          fileType !== FileType.Image && "cursor-pointer"
        )}
        onClick={() => {
          if (fileType !== FileType.Image) {
            handleView();
          }
        }}
      >
        <div className="w-full h-full flex items-center justify-center transition-transform duration-300 group-hover:scale-[1.03]">
          <FileContent
            fileType={fileType}
            fileKey={file.name}
            fileName={file.metadata?.fileName}
            safeMode={safeMode}
            canPreview={!blur}
            tags={tags}
            fileSize={file.metadata?.fileSize ?? 0}
            imageLoadMode={imageLoadMode}
            thumbUrl={file.metadata?.thumbUrl || ""}
            className="size-10 min-[380px]:size-12 sm:size-14"
          />
        </div>

        {showPoster && !blur && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm border border-white/20 shadow-md group-hover:scale-110 transition-transform">
              <Play className="h-4 w-4 fill-current ml-0.5" />
            </div>
          </div>
        )}

        {blur && <NsfwSign />}

        {/* Selection Checkbox */}
        <button
          type="button"
          aria-label={isSelected ? t("取消") : t("选择")}
          onClick={handleSelect}
          className={cn(
            "absolute top-2 left-2 z-10 flex size-7 items-center justify-center rounded-md border transition-colors cursor-pointer",
            isSelected
              ? "bg-primary border-primary text-primary-foreground shadow-sm"
              : "opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100",
            !isSelected &&
              (hasMedia
                ? "bg-black/40 border-white/60 hover:bg-black/60"
                : "bg-card/50 border-muted-foreground/60 hover:border-primary")
          )}
        >
          {isSelected && <Check className="h-4 w-4 stroke-[2.5]" />}
        </button>

        {/* Actions Menu */}
        <div className="absolute top-1.5 right-1.5 z-10">
          <FileActions
            overlay={hasMedia}
            onDownload={handleDownload}
            onDelete={handleDelete}
            onView={handleView}
            onEdit={handleEdit}
            onToggleLike={handleToggleLike}
            onCopyLink={handleCopyLink}
            onShowDetail={() => setShowDetail(true)}
            onShare={actions.handleShare}
            isLiked={file.metadata?.liked || false}
          />
        </div>

        {/* Tags Strip */}
        {tags.length > 0 && (
          <div className="pointer-events-none absolute bottom-2 left-2.5 z-10 flex flex-wrap gap-1 max-w-[calc(100%-1.25rem)]">
            {tags.map((tag) => (
              <FileTagBadge key={tag} tag={tag} forceDark={hasMedia} />
            ))}
          </div>
        )}
      </div>

      {/* Metadata Footer (click toggles selection) */}
      <div
        onClick={handleSelect}
        className={cn(
          "flex flex-1 flex-col justify-between gap-1.5 p-3 border-t border-border/60 cursor-pointer transition-colors",
          isSelected ? "bg-primary/[0.06]" : "hover:bg-muted/30"
        )}
      >
        <div className="min-w-0 space-y-0.5">
          <p
            className={cn(
              "text-xs sm:text-sm font-semibold text-foreground truncate transition-all",
              blur && "blur-xs select-none opacity-75"
            )}
            title={file.metadata?.fileName}
          >
            {file.metadata?.fileName || file.name}
          </p>
          {file.metadata.originalFileName && (
            <p
              className={cn(
                "text-[11px] text-muted-foreground truncate",
                blur && "blur-xs select-none"
              )}
            >
              {t("原始文件名")} · {file.metadata.originalFileName}
            </p>
          )}
          {desc && (
            <p
              className={cn(
                "text-[11px] text-muted-foreground truncate",
                blur && "blur-xs select-none"
              )}
              title={desc}
            >
              {desc}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <p className="flex flex-1 min-w-0 items-center gap-1.5 text-[11px] sm:text-xs text-muted-foreground tabular-nums">
            <span className="hidden shrink-0 sm:inline">
              {t(fileTypeLabel(fileType))}
            </span>
            <span className="hidden size-0.5 rounded-full bg-current opacity-60 sm:inline" />
            <span className="shrink-0">
              {formatFileSize(file.metadata?.fileSize || 0)}
            </span>
            <span className="ml-auto truncate">
              {formatDate(file.metadata?.uploadedAt || 0)}
            </span>
          </p>

          {isIncompleteUpload && (
            <Button
              variant="outline"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                handleResumeUpload();
              }}
              disabled={isResuming}
              title={t("继续上传")}
              className="h-6 px-2 text-[11px] rounded-md border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300 hover:bg-amber-500/20 shrink-0 font-mono"
            >
              {isResuming ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <>
                  <RotateCw className="h-3 w-3 mr-1" />
                  {file.metadata.chunkInfo!.uploadedIndices.length}/
                  {file.metadata.chunkInfo!.total}
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
