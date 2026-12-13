"use client";
import { t, useLocale } from "@/lib/i18n";

import { useEffect, useState } from "react";
import { usePreviewStore } from "@/stores/preview-store";
import { getFileDownloadUrl, getFileUrl } from "@/lib/api";
import { downloadFile } from "@/lib/utils";
import { Copy, CopyCheck, Download, Minus, X, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { DraggablePreviewBookmark } from "./DraggablePreviewBookmark";

export function GlobalTextReader() {
  useLocale();
  const { audio, video, text, minimize, maximize, close } = usePreviewStore();
  const activeFile = text?.file;
  const fileKey = activeFile?.name;
  const viewState = text?.viewState;

  const [content, setContent] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!fileKey) return;
    const controller = new AbortController();
    const { signal } = controller;

    const fetchContent = async () => {
      try {
        const url = getFileUrl(fileKey);
        const res = await fetch(url, { signal });
        if (!res.ok) throw new Error(t("加载文件失败"));
        const text = await res.text();
        if (!signal.aborted) setContent(text);
      } catch (err) {
        if (!signal.aborted)
          setError(err instanceof Error ? err.message : t("未知错误"));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    };

    void fetchContent();
    return () => controller.abort();
  }, [fileKey]);

  const handleCopy = async () => {
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      toast.success(t("已复制到剪贴板"));
      setTimeout(() => setCopied(false), 2000);
    } catch (_err) {
      toast.error(t("复制失败"));
    }
  };

  const handleDownload = () => {
    if (!activeFile) return;
    const url = getFileDownloadUrl(activeFile.name);
    void downloadFile(url, activeFile.metadata)
      .then((result) => {
        if (result.status === "cancelled") return;
      })
      .catch(() => {
        toast.error(t("下载失败"));
      });
  };

  if (!activeFile) return null;

  return (
    <>
      {/* FULL VIEW OVERLAY */}
      <div
        className={cn(
          "fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm transition-all duration-300",
          viewState === "full"
            ? "opacity-100 pointer-events-auto"
            : "opacity-0 pointer-events-none scale-95"
        )}
        onClick={(e) => {
          if (e.target === e.currentTarget) minimize("text");
        }}
      >
        <div className="relative w-[calc(100%-2rem)] sm:w-[90vw] h-[82vh] max-w-4xl bg-card rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-border m-4">
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-border shrink-0 bg-muted/40">
            <div className="flex items-center gap-2.5 min-w-0 pr-4">
              <FileText className="h-4 w-4 text-primary shrink-0" />
              <h3 className="font-semibold text-sm truncate">
                {activeFile.metadata?.fileName || t("文本查看器")}
              </h3>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {content && !loading && !error && (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 rounded-lg"
                    onClick={handleCopy}
                    title={t("复制内容")}
                  >
                    {copied ? (
                      <CopyCheck className="h-4 w-4 text-emerald-500" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 rounded-lg"
                    onClick={handleDownload}
                    title={t("下载文件")}
                  >
                    <Download className="h-4 w-4" />
                  </Button>
                </>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-lg"
                onClick={() => minimize("text")}
                title={t("最小化")}
              >
                <Minus className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-lg"
                onClick={() => close("text")}
                title={t("关闭")}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Content Area */}
          <div className="flex-1 w-full overflow-hidden flex flex-col relative bg-background">
            <div className="flex-1 w-full overflow-auto p-5 sm:p-6 custom-scrollbar">
              {loading ? (
                <div className="flex h-full items-center justify-center text-muted-foreground">
                  <span className="animate-pulse">{t("加载中...")}</span>
                </div>
              ) : error ? (
                <div className="flex h-full items-center justify-center text-destructive">
                  {error}
                </div>
              ) : (
                <pre className="whitespace-pre-wrap font-mono text-sm leading-relaxed max-w-none text-foreground/90">
                  {content}
                </pre>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* MINIMIZED BOOKMARK (Right Side) */}
      <DraggablePreviewBookmark
        type="text"
        visible={viewState === "minimized"}
        visibleTypes={[
          ...(audio?.viewState === "minimized" ? ["audio" as const] : []),
          ...(video?.viewState === "minimized" ? ["video" as const] : []),
          "text",
        ]}
        title={activeFile.metadata?.fileName}
        className="relative flex items-center justify-center bg-background/80 backdrop-blur-md border border-r-0 border-border shadow-md rounded-l-full w-11 h-9"
        onActivate={() => maximize("text")}
        onClose={(e) => {
          e.stopPropagation();
          close("text");
        }}
      >
        <div className="z-10 text-primary">
          <FileText className="w-5 h-5" />
        </div>
      </DraggablePreviewBookmark>
    </>
  );
}
