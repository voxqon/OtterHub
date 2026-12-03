"use client";

import { t, useLocale } from "@/lib/i18n";
import {
  Check,
  Loader2,
  RotateCw,
  Music,
  Video,
  FileText,
  ImageIcon,
  Eye,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FileTagBadge } from "@/components/FileTagBadge";
import { FileDetailDialog } from "@/components/file-card/FileDetailDialog";
import { FileActions } from "./FileActions";
import { FileItem, FileType } from "@shared/types";
import { cn, formatFileSize, formatTime } from "@/lib/utils";
import { useFileCardActions } from "./hooks";
import { FileEditDialog } from "./FileEditDialog";
import { fileTypeLabel } from "@/components/FileTypeDropdown";
import { ShareDialog } from "../file/share-dialog";

interface FileCardListProps {
  file: FileItem;
  actions: ReturnType<typeof useFileCardActions>;
}

export function FileCardList({ file, actions }: FileCardListProps) {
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

  const tags = file.metadata?.tags ?? [];
  const desc = file.metadata?.desc;

  const getFileIcon = () => {
    switch (fileType) {
      case FileType.Audio:
        return <Music className="h-4 w-4 text-emerald-500" />;
      case FileType.Video:
        return <Video className="h-4 w-4 text-indigo-500" />;
      case FileType.Image:
        return <ImageIcon className="h-4 w-4 text-sky-500" />;
      default:
        return <FileText className="h-4 w-4 text-amber-500" />;
    }
  };

  return (
    <>
      <div
        className={cn(
          "group flex items-center gap-3 px-3.5 py-2.5 rounded-xl border transition-all duration-200 cursor-pointer bg-card hover:-translate-y-[1px] hover:shadow-xs active:scale-[0.998]",
          isSelected
            ? "bg-primary/[0.07] border-primary ring-1 ring-primary/30"
            : "border-border hover:border-primary/40 hover:bg-card"
        )}
        onClick={handleSelect}
      >
        {/* Selection Checkbox */}
        <div
          className={cn(
            "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors",
            isSelected
              ? "bg-primary border-primary text-primary-foreground"
              : "border-border bg-background/80 group-hover:border-primary/50"
          )}
        >
          {isSelected && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
        </div>

        {/* File Icon */}
        <div className="flex items-center justify-center shrink-0 w-9 h-9 rounded-lg bg-muted/70 border border-border/60">
          {getFileIcon()}
        </div>

        {/* File Info */}
        <div className="flex-1 min-w-0 flex flex-col gap-1">
          <div className="flex items-center gap-2 min-w-0">
            <p
              className={cn(
                "text-sm font-semibold truncate leading-tight text-foreground",
                blur && "blur-xs select-none opacity-80"
              )}
              title={file.metadata?.fileName}
            >
              {file.metadata?.fileName}
            </p>
            {desc && (
              <span
                className={cn(
                  "hidden md:inline text-xs text-muted-foreground truncate max-w-xs",
                  blur && "blur-xs select-none"
                )}
                title={desc}
              >
                — {desc}
              </span>
            )}
          </div>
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
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground leading-none font-mono tabular-nums">
            <span>{t(fileTypeLabel(fileType))}</span>
            <span className="opacity-40">•</span>
            <span className="shrink-0">
              {formatFileSize(file.metadata?.fileSize || 0)}
            </span>
            <span className="opacity-40">•</span>
            <span className="shrink-0 truncate">
              {formatTime(file.metadata?.uploadedAt || 0)}
            </span>
            {tags.length > 0 && (
              <>
                <span className="opacity-40">•</span>
                <div className="flex flex-wrap gap-1 font-sans">
                  {tags.map((tag) => (
                    <FileTagBadge key={tag} tag={tag} />
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {/* 继续上传按钮 */}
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
            className="h-7 border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300 hover:bg-amber-500/20 shrink-0 px-2 rounded-lg text-xs font-mono"
          >
            {isResuming ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RotateCw className="h-3.5 w-3.5" />
            )}
            <span className="ml-1.5 text-xs hidden sm:inline">
              {file.metadata.chunkInfo!.uploadedIndices?.length || 0}/
              {file.metadata.chunkInfo!.total}
            </span>
          </Button>
        )}

        {/* Quick View Button on Desktop */}
        <Button
          variant="ghost"
          size="icon"
          title={t("查看")}
          aria-label={t("查看")}
          onClick={(e) => {
            e.stopPropagation();
            handleView();
          }}
          className="hidden sm:inline-flex h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
        >
          <Eye className="h-4 w-4" />
        </Button>

        {/* Actions */}
        <FileActions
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
