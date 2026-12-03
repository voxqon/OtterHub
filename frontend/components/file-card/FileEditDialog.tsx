"use client";

import { t, useLocale } from "@/lib/i18n";
import { useState, useEffect } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { editMetadata, analyzeImage, getFileUrl } from "@/lib/api";
import {
  FileItem,
  FileTag,
  MAX_FILENAME_LENGTH,
  MAX_DESC_LENGTH,
  FileType,
} from "@shared/types";
import { compressImageFromUrl } from "@/lib/utils/file";
import { Label } from "@/components/ui/label";
import { TagSelector } from "@/components/TagSelector";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface EditMetadataDialogProps {
  file: FileItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: (metadata: {
    fileName: string;
    tags: FileTag[];
    desc?: string;
  }) => void;
}

export function FileEditDialog({
  file,
  open,
  onOpenChange,
  onSuccess,
}: EditMetadataDialogProps) {
  useLocale();
  const [baseName, setBaseName] = useState("");
  const [extension, setExtension] = useState("");
  const [tags, setTags] = useState<FileTag[]>([]);
  const [desc, setDesc] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const fullFileNameLength = baseName.length + extension.length;
  const isFileNameValid =
    baseName.trim().length > 0 && fullFileNameLength <= MAX_FILENAME_LENGTH;
  const isDescValid = desc.length <= MAX_DESC_LENGTH;
  const canSubmit = isFileNameValid && isDescValid;
  const isImageFile = file?.name?.startsWith(`${FileType.Image}:`);

  useEffect(() => {
    if (file) {
      const fullFileName = file.metadata?.fileName || "";
      const lastDotIndex = fullFileName.lastIndexOf(".");

      if (lastDotIndex > 0) {
        setBaseName(fullFileName.substring(0, lastDotIndex));
        setExtension(fullFileName.substring(lastDotIndex));
      } else {
        setBaseName(fullFileName);
        setExtension("");
      }

      setTags(file.metadata?.tags || []);
      setDesc(file.metadata?.desc || "");
    }
  }, [file]);

  const handleAnalyzeImage = async () => {
    if (!file || isAnalyzing) return;

    const imgUrl = file.metadata?.thumbUrl || getFileUrl(file.name);

    setIsAnalyzing(true);
    try {
      const blob = await compressImageFromUrl(imgUrl);
      const result = await analyzeImage(file.name, blob);
      const newDesc = result.desc || "";

      if (newDesc.length > MAX_DESC_LENGTH) {
        setDesc(newDesc.slice(0, MAX_DESC_LENGTH));
        toast.info(t("描述已生成，但超过长度限制已自动截断"));
      } else {
        setDesc(newDesc);
        toast.success(t("AI分析完成"));
      }
    } catch (error) {
      console.error("AI analysis error:", error);
      toast.error(t("AI分析失败"), {
        description: error instanceof Error ? error.message : t("未知错误"),
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!file) return;

    if (!isFileNameValid) {
      toast.warning(baseName.trim() ? t("文件名过长") : t("文件名不能为空"));
      return;
    }

    if (!isDescValid) {
      toast.warning(t("描述过长"));
      return;
    }

    setIsSubmitting(true);

    try {
      const updatedMetadata = {
        fileName: `${baseName.trim()}${extension}`,
        tags,
        desc: desc.trim() || undefined,
      };

      await editMetadata(file.name, updatedMetadata);

      toast.success(t("元数据更新成功"));

      onOpenChange(false);
      onSuccess?.(updatedMetadata);
    } catch (error) {
      console.error("Error updating metadata:", error);
      toast.error(t("更新失败"), {
        description: error instanceof Error ? error.message : t("未知错误"),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!file) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-popover border-border text-foreground max-w-md rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-foreground">
            {t("编辑元数据")}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* 文件名 */}
          <div className="space-y-2">
            <Label
              htmlFor="fileName"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("文件名")}
            </Label>
            <div className="flex gap-2 items-center">
              <Input
                id="fileName"
                value={baseName}
                onChange={(e) => setBaseName(e.target.value)}
                placeholder={t("输入文件名")}
                className={`rounded-xl bg-muted/40 border-border text-foreground flex-1 ${!isFileNameValid && baseName ? "border-destructive focus-visible:ring-destructive" : ""}`}
                disabled={isSubmitting}
              />
              {extension && (
                <span className="text-muted-foreground font-mono text-xs bg-muted px-2.5 py-2.5 rounded-xl border border-border whitespace-nowrap">
                  {extension}
                </span>
              )}
            </div>
            <div className="flex justify-between items-center text-xs">
              <span
                className={
                  !isFileNameValid && baseName
                    ? "text-destructive"
                    : "text-muted-foreground"
                }
              >
                {baseName.trim()
                  ? fullFileNameLength > MAX_FILENAME_LENGTH
                    ? t(
                        "文件名过长：{0} / {1}",
                        fullFileNameLength,
                        MAX_FILENAME_LENGTH
                      )
                    : ""
                  : baseName
                    ? t("文件名不能为空")
                    : ""}
              </span>
            </div>
          </div>

          {/* 标签 */}
          <div className="space-y-2">
            <Label className="text-xs font-medium text-muted-foreground">
              {t("标签")}
            </Label>
            <TagSelector
              tags={tags}
              onChange={setTags}
              disabled={isSubmitting}
              placeholder={t("暂无标签，点击下方按钮添加...")}
            />
          </div>

          {/* 描述 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label
                htmlFor="desc"
                className="text-xs font-medium text-muted-foreground"
              >
                {t("描述")}
              </Label>
              {isImageFile && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAnalyzeImage}
                  disabled={isAnalyzing || isSubmitting}
                  title={t("AI 智能分析")}
                  className="h-7 px-2.5 text-xs text-primary border-primary/30 bg-primary/5 hover:bg-primary/10 rounded-lg gap-1"
                >
                  {isAnalyzing ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                </Button>
              )}
            </div>
            <Textarea
              id="desc"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder={t("添加文件描述...")}
              className={`rounded-xl bg-muted/40 border-border text-foreground max-h-[120px] resize-none ${!isDescValid ? "border-destructive focus-visible:ring-destructive" : ""}`}
              disabled={isSubmitting || isAnalyzing}
              rows={3}
            />
            <div className="flex justify-end text-xs font-mono tabular-nums">
              <span
                className={
                  desc.length > MAX_DESC_LENGTH
                    ? "text-destructive"
                    : "text-muted-foreground"
                }
              >
                {desc.length}/{MAX_DESC_LENGTH}
              </span>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
              className="rounded-xl"
            >
              {t("取消")}
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || !canSubmit}
              className="rounded-xl"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  {t("保存中...")}
                </>
              ) : (
                t("保存")
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
