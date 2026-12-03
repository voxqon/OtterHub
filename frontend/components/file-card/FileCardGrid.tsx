"use client";

import { Check, Loader2, Play, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FileTagBadge } from "@/components/FileTagBadge";
import { FileDetailDialog } from "@/components/file-card/FileDetailDialog";
import { FileActions } from "./FileActions";
import { FileContent } from "./FileContent";
import { FileItem, FileType } from "@shared/types";
import { cn, formatFileSize, formatDate } from "@/lib/utils";
import { useFileCardActions } from "./hooks";
import { NsfwSign } from "./NsfwSign";
import { fileTypeLabel } from "@/components/FileTypeDropdown";
import { FileEditDialog } from "./FileEditDialog";
import { ShareDialog } from "../file/share-dialog";
import { useGeneralSettingsStore } from "@/stores/general-store";
import { t, useLocale } from "@/lib/i18n";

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
    showDetail,
    showEdit,
    isResuming,
    setShowDetail,
    setShowEdit,
    handleSelect,
    handleDelete,
    handleCopyLink,
    handleDownload,
    handleView,
    handleEdit,
    handleEditSuccess,
    handleToggleLike,
    handleResumeUpload,
  } = actions;

  const { safeMode, imageLoadMode } = useGeneralSettingsStore();
  const tags = file.metadata?.tags ?? [];
  const desc = file.metadata?.desc;

  const stageBg: Record<FileType, string> = {
    [FileType.Image]: "bg-muted/50",
    [FileType.Video]: "bg-slate-900/10 dark:bg-slate-900/60",
    [FileType.Audio]: "bg-emerald-500/[0.07]",
    [FileType.Document]: "bg-amber-500/[0.07]",
    [FileType.Trash]: "bg-muted/50",
  };

  return (
    <>
      <div
        className={cn(
          "group relative flex flex-col rounded-2xl overflow-hidden border transition-all duration-200 bg-card shadow-2xs hover:-translate-y-0.5",
          isSelected
            ? "border-primary ring-2 ring-primary/30 shadow-md shadow-primary/10"
            : "border-border hover:border-primary/40 hover:shadow-md"
        )}
      >
        {/* Top Media Stage */}
        <div
          className={cn(
            "relative aspect-4/3 w-full overflow-hidden flex items-center justify-center",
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
              safeMode={safeMode}
              canPreview={!blur}
              tags={tags}
              fileSize={file.metadata?.fileSize ?? 0}
              imageLoadMode={imageLoadMode}
              thumbUrl={file.metadata?.thumbUrl || ""}
              className="h-14 w-14"
            />
          </div>

          {fileType === FileType.Video && file.metadata?.thumbUrl && !blur && (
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
              "absolute top-2.5 left-2.5 z-10 flex h-7 w-7 items-center justify-center rounded-lg border transition-all duration-150 backdrop-blur-md cursor-pointer hover:scale-105 active:scale-95",
              isSelected
                ? "bg-primary border-primary text-primary-foreground shadow-sm"
                : "bg-black/40 border-white/40 text-white opacity-100 md:opacity-0 md:group-hover:opacity-100 hover:bg-black/60"
            )}
          >
            {isSelected && <Check className="h-4 w-4 stroke-[2.5]" />}
          </button>

          {/* Actions Menu */}
          <div className="absolute top-2.5 right-2.5 z-10">
            <FileActions
              overlay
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
                <FileTagBadge key={tag} tag={tag} forceDark />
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
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground font-mono tabular-nums min-w-0">
              <span className="shrink-0">{t(fileTypeLabel(fileType))}</span>
              <span className="opacity-40">•</span>
              <span className="shrink-0">
                {formatFileSize(file.metadata?.fileSize || 0)}
              </span>
              <span className="opacity-40">•</span>
              <span className="truncate">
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

      <FileDetailDialog
        file={file}
        open={showDetail}
        onOpenChange={setShowDetail}
      />
      <FileEditDialog
        file={file}
        open={showEdit}
        onOpenChange={setShowEdit}
        onSuccess={handleEditSuccess}
      />
      <ShareDialog
        open={actions.showShare}
        onOpenChange={actions.setShowShare}
        fileKey={file.name}
        fileName={file.metadata?.fileName}
      />
    </>
  );
}
