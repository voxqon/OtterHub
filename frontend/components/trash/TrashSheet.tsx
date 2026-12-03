"use client";
import { t, useLocale } from "@/lib/i18n";

import { useEffect, useState } from "react";
import { Trash2, Loader2, RefreshCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { FileType } from "@shared/types";
import { TrashFileCard } from "@/components/trash/TrashFileCard";
import { deleteFile, restoreFile } from "@/lib/api";
import { toast } from "sonner";
import { useFileDataStore, useFileUIStore } from "@/stores/file";
import { processBatch } from "@/lib/utils";

interface TrashSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function TrashSheet({ open, onOpenChange }: TrashSheetProps) {
  useLocale();
  const {
    buckets,
    fetchBucket,
    restoreFromTrashLocal,
    deleteFilesLocalByType,
  } = useFileDataStore();
  const { selectedKeys, clearSelection } = useFileUIStore();
  const [isBatchProcessing, setIsBatchProcessing] = useState(false);

  const trashBucket = buckets[FileType.Trash];
  const isEmpty = trashBucket.items.length === 0;
  const selectedTrashKeys = selectedKeys[FileType.Trash] || [];
  const hasSelection = selectedTrashKeys.length > 0;

  useEffect(() => {
    if (open && trashBucket.items.length === 0 && trashBucket.hasMore) {
      fetchBucket(FileType.Trash);
    }
  }, [open, fetchBucket, trashBucket.items.length, trashBucket.hasMore]);

  // 当 Sheet 关闭时清除选中
  useEffect(() => {
    if (!open) {
      clearSelection(FileType.Trash);
    }
  }, [open, clearSelection]);

  const handleLoadMore = () => {
    fetchBucket(FileType.Trash);
  };

  const handleBatchRestore = async () => {
    if (!confirm(t("确定还原选中的 {0} 个文件?", selectedTrashKeys.length)))
      return;

    setIsBatchProcessing(true);
    const toastId = toast.loading(
      t("正在还原 {0} 个文件...", selectedTrashKeys.length)
    );

    try {
      const selectedItems = trashBucket.items.filter((item) =>
        selectedTrashKeys.includes(item.name)
      );

      await processBatch(
        selectedItems,
        async (item) => {
          await restoreFile(item.name);
          restoreFromTrashLocal(item);
        },
        (current, total) => {
          toast.loading(t("正在还原 {0}/{1} 个文件...", current, total), {
            id: toastId,
          });
        },
        10
      );

      clearSelection(FileType.Trash);

      toast.success(t("已还原 {0} 个文件", selectedTrashKeys.length), {
        id: toastId,
      });
    } catch (_error) {
      toast.error(t("批量还原失败"), { id: toastId });
    } finally {
      setIsBatchProcessing(false);
    }
  };

  const handleBatchDelete = async () => {
    if (
      !confirm(
        t(
          "确定永久删除选中的 {0} 个文件? 此操作不可恢复！",
          selectedTrashKeys.length
        )
      )
    )
      return;

    setIsBatchProcessing(true);
    const toastId = toast.loading(
      t("正在删除 {0} 个文件...", selectedTrashKeys.length)
    );

    try {
      const selectedItems = trashBucket.items.filter((item) =>
        selectedTrashKeys.includes(item.name)
      );

      await processBatch(
        selectedItems,
        async (item) => {
          await deleteFile(item.name);
          deleteFilesLocalByType([item.name], FileType.Trash);
        },
        (current, total) => {
          toast.loading(t("正在删除 {0}/{1} 个文件...", current, total), {
            id: toastId,
          });
        },
        10
      );

      clearSelection(FileType.Trash);
      toast.success(t("已永久删除 {0} 个文件", selectedTrashKeys.length), {
        id: toastId,
      });
    } catch (error) {
      toast.error(t("批量删除失败"), {
        id: toastId,
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setIsBatchProcessing(false);
    }
  };

  const handleEmptyTrash = async () => {
    if (isEmpty) return;
    if (!confirm(t("确定清空回收站吗？所有文件将被永久删除且无法恢复！")))
      return;

    setIsBatchProcessing(true);
    const toastId = toast.loading(t("正在清空回收站..."));

    try {
      // 注意：这里只删除当前已加载的 items。如果后端没有清空接口，只能这样处理。
      // 如果 items 非常多，建议后端增加 Empty Trash 接口。
      const itemsToDelete = [...trashBucket.items];

      await processBatch(
        itemsToDelete,
        async (item) => {
          await deleteFile(item.name);
          deleteFilesLocalByType([item.name], FileType.Trash);
        },
        (current, total) => {
          toast.loading(t("正在删除 {0}/{1} 个文件...", current, total), {
            id: toastId,
          });
        },
        10
      );

      toast.success(t("回收站已清空"), { id: toastId });
    } catch (error) {
      toast.error(t("清空回收站失败"), {
        id: toastId,
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setIsBatchProcessing(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-[540px] flex flex-col p-0 bg-background border-l border-border">
        <SheetHeader className="px-6 py-4 border-b border-border pr-12">
          <div className="flex items-center justify-between gap-3">
            <div>
              <SheetTitle className="flex items-center gap-2 text-base font-bold">
                <Trash2 className="h-4.5 w-4.5 text-muted-foreground" />
                {t("回收站")}
              </SheetTitle>
              <SheetDescription className="text-xs text-muted-foreground mt-1">
                {t("文件将于 30 天后永久删除。")}
              </SheetDescription>
            </div>
            {!isEmpty && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleEmptyTrash}
                disabled={isBatchProcessing}
                className="rounded-xl text-destructive border-destructive/30 hover:text-destructive hover:bg-destructive/10 shrink-0"
              >
                {isBatchProcessing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                )}
                {t("清空回收站")}
              </Button>
            )}
          </div>
        </SheetHeader>

        <div
          className={`flex-1 overflow-y-auto min-h-0 px-4 py-3 ${hasSelection ? "pb-20" : ""}`}
        >
          {isEmpty && !trashBucket.loading ? (
            <div className="h-full flex flex-col items-center justify-center text-muted-foreground gap-2.5 min-h-[300px]">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted">
                <Trash2 className="h-6 w-6 opacity-50" />
              </div>
              <p className="text-sm font-medium">{t("回收站为空")}</p>
            </div>
          ) : (
            <div className="space-y-2">
              {trashBucket.items.map((file) => (
                <TrashFileCard key={file.name} file={file} />
              ))}

              {trashBucket.loading && (
                <div className="flex justify-center py-6">
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                </div>
              )}

              {!trashBucket.loading && trashBucket.hasMore && (
                <div className="flex justify-center pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleLoadMore}
                    className="rounded-xl"
                  >
                    {t("加载更多")}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Batch Operations Footer */}
        {hasSelection && (
          <div className="absolute bottom-0 left-0 right-0 px-5 py-3.5 border-t border-border bg-popover/95 backdrop-blur-xl flex items-center justify-between animate-in slide-in-from-bottom-5">
            <div className="text-xs font-semibold font-mono tabular-nums">
              {t("已选择 {0} 项", selectedTrashKeys.length)}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleBatchRestore}
                disabled={isBatchProcessing}
                className="rounded-xl gap-1.5 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10"
              >
                {isBatchProcessing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCcw className="h-3.5 w-3.5" />
                )}
                {t("还原")}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={handleBatchDelete}
                disabled={isBatchProcessing}
                className="rounded-xl gap-1.5"
              >
                {isBatchProcessing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                {t("删除")}
              </Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
