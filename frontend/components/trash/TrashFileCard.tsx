"use client";
import { t, useLocale } from "@/lib/i18n";

import { useState, useMemo } from "react";
import { RefreshCcw, Trash2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFileDataStore } from "@/stores/file";
import { useFileUIStore } from "@/stores/file";
import { FileItem, FileType, trashPrefix } from "@shared/types";
import { getFileTypeFromKey, cn } from "@/lib/utils";
import { FileContent } from "@/components/file-card";
import { deleteFile, getTrashFileUrl, restoreFile } from "@/lib/api";
import { toast } from "sonner";
import { useGeneralSettingsStore } from "@/stores/general-store";

interface TrashFileCardProps {
  file: FileItem;
}

export function TrashFileCard({ file }: TrashFileCardProps) {
  useLocale();
  const { restoreFromTrashLocal, deleteFilesLocalByType } = useFileDataStore();

  const { toggleSelection, selectedKeys } = useFileUIStore();
  const { imageLoadMode } = useGeneralSettingsStore();
  const [isRestoring, setIsRestoring] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const fileType = useMemo(() => {
    const realKey = file.name.startsWith(trashPrefix)
      ? file.name.slice(trashPrefix.length)
      : file.name;
    return getFileTypeFromKey(realKey);
  }, [file.name]);
  const isSelected = selectedKeys[FileType.Trash]?.includes(file.name);

  const remainingText = (() => {
    const exp = file.expiration;
    if (!exp) return "N/A";
    const ms = exp * 1000 - Date.now();
    if (ms <= 0) return t("已过期");

    const dayMs = 24 * 60 * 60 * 1000;
    const hourMs = 60 * 60 * 1000;
    const days = Math.floor(ms / dayMs);
    const hours = Math.floor((ms % dayMs) / hourMs);
    return t("剩余 {0}天{1}小时", days, hours);
  })();

  const handleRestore = async (e: React.MouseEvent) => {
    e.stopPropagation();

    setIsRestoring(true);
    try {
      await restoreFile(file.name).then(() => {
        restoreFromTrashLocal(file);
      });
      toast.success(t("恢复成功"));
    } catch (_error) {
      toast.error(t("恢复失败"));
    } finally {
      setIsRestoring(false);
    }
  };

  const handleDeletePermanently = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (
      !confirm(
        t("确定永久删除 {0} ? 此操作不可恢复！", file.metadata?.fileName)
      )
    )
      return;

    setIsDeleting(true);
    try {
      await deleteFile(file.name).then(() => {
        deleteFilesLocalByType([file.name], FileType.Trash);
      });
      toast.success(t("删除成功"));
    } catch (error) {
      toast.error(t("删除失败"), {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSelect = (e: React.MouseEvent) => {
    e.stopPropagation();
    toggleSelection(file.name, FileType.Trash);
  };

  return (
    <div
      className={cn(
        "group relative flex items-center gap-3 p-2.5 rounded-xl border transition-all cursor-pointer",
        isSelected
          ? "bg-primary/[0.08] border-primary ring-1 ring-primary/30"
          : "bg-card border-border hover:border-primary/40"
      )}
      onClick={handleSelect}
    >
      {/* Preview */}
      <div className="shrink-0 w-10 h-10 rounded-lg bg-muted overflow-hidden relative flex items-center justify-center border border-border/60">
        <FileContent
          fileType={fileType}
          fileKey={file.name}
          safeMode={false}
          canPreview={false}
          fileSize={file.metadata?.fileSize || 0}
          imageLoadMode={imageLoadMode}
          thumbUrl={file.metadata?.thumbUrl || ""}
          imgSrc={getTrashFileUrl(file.name)}
          className="h-5 w-5"
        />
      </div>

      {/* Info */}
      <div className="flex-1 min-w-0">
        <p
          className="text-sm font-medium truncate text-foreground"
          title={file.metadata?.fileName || file.name}
        >
          {file.metadata?.fileName || file.name}
        </p>
        <p className="text-xs text-muted-foreground font-mono mt-0.5">
          {remainingText}
        </p>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-1 shrink-0">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15"
          onClick={handleRestore}
          disabled={isRestoring || isDeleting}
          title={t("还原")}
          aria-label={t("还原")}
        >
          {isRestoring ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCcw className="h-4 w-4" />
          )}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 rounded-lg text-destructive hover:bg-destructive/15"
          onClick={handleDeletePermanently}
          disabled={isRestoring || isDeleting}
          title={t("永久删除")}
          aria-label={t("永久删除")}
        >
          {isDeleting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Trash2 className="h-4 w-4" />
          )}
        </Button>
      </div>
    </div>
  );
}
