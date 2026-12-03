"use client";

import { t, useLocale } from "@/lib/i18n";
import { FileItem } from "@shared/types";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatFileSize, formatTime } from "@/lib/utils";
import { Clock, File, Code, Copy, Check, Tag, HardDrive } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FileTagBadge } from "@/components/FileTagBadge";
import { toast } from "sonner";

interface FileDetailDialogProps {
  file: FileItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function FileDetailDialog({
  file,
  open,
  onOpenChange,
}: FileDetailDialogProps) {
  useLocale();
  const [copied, setCopied] = useState(false);

  if (!file) return null;

  const jsonString = JSON.stringify(file, null, 2);

  const handleCopyJson = () => {
    navigator.clipboard.writeText(jsonString);
    setCopied(true);
    toast.success(t("JSON 已复制到剪贴板"));
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-popover border-border text-foreground max-w-md rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-foreground">{t("文件详情")}</DialogTitle>
        </DialogHeader>

        <div className="space-y-3.5">
          <div className="flex items-start gap-3 rounded-xl bg-muted/40 p-3 border border-border/60">
            <File className="h-4.5 w-4.5 text-primary mt-0.5 shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-xs text-muted-foreground mb-0.5">
                {t("文件名")}
              </p>
              <p className="text-sm font-medium text-foreground break-all">
                {file.metadata?.fileName}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex items-start gap-2.5 rounded-xl bg-muted/40 p-3 border border-border/60">
              <HardDrive className="h-4 w-4 text-indigo-500 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground mb-0.5">
                  {t("文件大小")}
                </p>
                <p className="text-sm font-mono font-medium text-foreground tabular-nums">
                  {formatFileSize(file.metadata?.fileSize ?? 0)}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded-xl bg-muted/40 p-3 border border-border/60">
              <Clock className="h-4 w-4 text-amber-500 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground mb-0.5">
                  {t("上传时间")}
                </p>
                <p className="text-xs font-mono font-medium text-foreground tabular-nums">
                  {formatTime(file.metadata?.uploadedAt)}
                </p>
              </div>
            </div>
          </div>

          {file.metadata?.desc && (
            <div className="rounded-xl bg-muted/40 p-3 border border-border/60">
              <p className="text-xs text-muted-foreground mb-1">{t("描述")}</p>
              <p className="text-sm text-foreground break-words">
                {file.metadata.desc}
              </p>
            </div>
          )}

          {file.metadata.tags && file.metadata.tags.length > 0 && (
            <div className="flex items-start gap-3 rounded-xl bg-muted/40 p-3 border border-border/60">
              <Tag className="h-4.5 w-4.5 text-emerald-500 mt-0.5 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-xs text-muted-foreground mb-1.5">
                  {t("标签")}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {file.metadata.tags.map((tag) => (
                    <FileTagBadge key={tag} tag={tag} />
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-border pt-4">
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-2">
              <Code className="h-4 w-4 text-primary" />
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t("JSON 数据")}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleCopyJson}
              className="h-7 px-2.5 text-xs rounded-lg gap-1.5"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-primary" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? t("已复制") : t("复制")}
            </Button>
          </div>
          <div className="bg-muted/50 rounded-xl p-3.5 overflow-x-auto overflow-y-auto max-h-64 border border-border">
            <pre className="text-xs text-foreground/85 font-mono whitespace-pre-wrap break-all leading-relaxed">
              {jsonString}
            </pre>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
