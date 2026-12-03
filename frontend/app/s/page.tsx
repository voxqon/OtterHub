"use client";

import { t, useLocale } from "@/lib/i18n";
import { useCallback, useEffect, useState, Suspense, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { shareApi } from "@/lib/api/share";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Download,
  FileIcon,
  Loader2,
  AlertCircle,
  Package,
  Archive,
  Image,
  Music,
  Video,
  FileText,
  Eye,
  ChevronLeft,
  ChevronRight,
  X,
  CalendarClock,
} from "lucide-react";
import { formatFileSize, formatTime, getFileCategoryByName } from "@/lib/utils";
import { ShareMetaResponse } from "@shared/types";
import { OtterLogo } from "@/components/OtterLogo";
import { LanguageSelect } from "@/components/LanguageSelect";
import { ThemeToggle } from "@/components/ThemeToggle";

const getFileCategory = (name: string) => getFileCategoryByName(name);

const FileIconByType = ({
  category,
  className,
}: {
  category: string;
  className?: string;
}) => {
  useLocale();
  const icons: Record<string, any> = {
    image: Image,
    video: Video,
    audio: Music,
    text: FileText,
  };
  const Icon = icons[category] || FileIcon;
  return <Icon className={className} />;
};

const triggerDownload = (url: string, filename: string) => {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
};

function ShareContent() {
  useLocale();
  const token = useSearchParams().get("k");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<ShareMetaResponse | null>(null);
  const [isActioning, setIsActioning] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  useEffect(() => {
    if (!token) return (setError("链接无效"), setLoading(false));
    shareApi
      .getMeta(token)
      .then(setMeta)
      .catch(() => setError("无法读取文件信息"))
      .finally(() => setLoading(false));
  }, [token]);

  const previewableFiles = useMemo(
    () =>
      (meta?.files || [])
        .map((f, i) => ({ ...f, originalIndex: i }))
        .filter((f) =>
          ["image", "video", "audio"].includes(getFileCategory(f.name))
        ),
    [meta?.files]
  );

  const currentPreviewIndexInList = previewableFiles.findIndex(
    (f) => f.originalIndex === previewIndex
  );
  const currentPreviewFile = previewableFiles[currentPreviewIndexInList];

  const handlePreviewNav = useCallback(
    (step: number) => {
      const len = previewableFiles.length;
      if (len === 0) return;
      const nextIdx = (currentPreviewIndexInList + step + len) % len;
      setPreviewIndex(previewableFiles[nextIdx].originalIndex);
    },
    [previewableFiles, currentPreviewIndexInList]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (previewIndex === null) return;
      if (e.key === "Escape") setPreviewIndex(null);
      if (e.key === "ArrowLeft") handlePreviewNav(-1);
      if (e.key === "ArrowRight") handlePreviewNav(1);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [previewIndex, handlePreviewNav]);

  const executeDownload = async (action: () => string, filename: string) => {
    if (!token) return;
    setIsActioning(true);
    try {
      triggerDownload(action(), filename);
    } catch (err) {
      console.error(err);
    } finally {
      setIsActioning(false);
    }
  };

  if (loading) return <FullScreenLoader />;
  if (error) return <ErrorCard error={error} />;

  const isBundle = meta?.type === "bundle";

  return (
    <>
      {currentPreviewFile && token && (
        <PreviewModal
          file={currentPreviewFile}
          token={token}
          total={previewableFiles.length}
          currentIndex={currentPreviewIndexInList}
          onClose={() => setPreviewIndex(null)}
          onNav={handlePreviewNav}
        />
      )}

      <div className="relative flex min-h-screen flex-col items-center justify-between bg-background p-4 sm:p-6 overflow-hidden">
        <div className="pointer-events-none fixed inset-0 z-0">
          <div className="absolute inset-0 vault-grid-pattern opacity-[0.35] dark:opacity-[0.22]" />
          <div className="absolute inset-x-0 top-0 h-72 bg-linear-to-b from-primary/[0.08] via-transparent to-transparent" />
        </div>

        {/* Top bar */}
        <header className="relative z-10 w-full max-w-4xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <OtterLogo size="sm" />
            <span className="text-sm font-bold tracking-tight">OtterHub</span>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSelect compact className="w-36 bg-card/80" />
            <ThemeToggle />
          </div>
        </header>

        <Card
          className={`relative z-10 my-6 border-border shadow-2xl bg-card rounded-3xl w-full ${isBundle ? "max-w-3xl" : "max-w-md"}`}
        >
          <CardHeader className="text-center space-y-4">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-primary border border-primary/20">
              {isBundle ? (
                <Package className="h-8 w-8" />
              ) : (
                <FileIcon className="h-8 w-8" />
              )}
            </div>
            <div className="space-y-1.5">
              <CardTitle className="text-lg sm:text-xl break-all font-bold tracking-tight">
                {isBundle
                  ? meta?.bundleName || `share-${token?.slice(0, 8)}`
                  : meta?.fileName}
              </CardTitle>
              <p className="text-xs sm:text-sm text-muted-foreground font-mono tabular-nums">
                {isBundle
                  ? t(
                      "{0} 个文件 · {1}",
                      meta?.files?.length || 0,
                      formatFileSize(meta?.totalSize || 0)
                    )
                  : formatFileSize(meta?.fileSize || 0)}
              </p>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {isBundle ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-h-[420px] overflow-y-auto custom-scrollbar p-0.5">
                {meta?.files?.map((file, i) => {
                  const cat = getFileCategory(file.name);
                  const isPrev = ["image", "video", "audio"].includes(cat);
                  const url = shareApi.getDownloadUrl(token!, file.key);

                  return (
                    <div
                      key={file.key || i}
                      className="group relative rounded-xl bg-muted/40 border border-border overflow-hidden hover:border-primary/50 transition-all"
                      onClick={() => isPrev && setPreviewIndex(i)}
                    >
                      <div className="aspect-square flex items-center justify-center bg-muted/60">
                        {cat === "image" && url ? (
                          <img
                            src={url}
                            alt={file.name}
                            className="w-full h-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <FileIconByType
                            category={cat}
                            className="h-10 w-10 text-primary/60"
                          />
                        )}
                      </div>
                      <div className="p-2.5 bg-card border-t border-border/60">
                        <p
                          className="text-xs font-medium truncate"
                          title={file.name}
                        >
                          {file.name}
                        </p>
                        <p className="text-[11px] text-muted-foreground font-mono tabular-nums mt-0.5">
                          {formatFileSize(file.size)}
                        </p>
                      </div>
                      <div className="absolute top-2 right-2 flex items-center gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                        {isPrev && (
                          <Button
                            size="icon"
                            variant="secondary"
                            className="h-7 w-7 rounded-lg bg-black/60 text-white hover:bg-black/80 border border-white/15"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewIndex(i);
                            }}
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        <Button
                          size="icon"
                          variant="secondary"
                          className="h-7 w-7 rounded-lg bg-black/60 text-white hover:bg-black/80 border border-white/15"
                          onClick={(e) => {
                            e.stopPropagation();
                            executeDownload(
                              () => shareApi.getDownloadUrl(token!, file.key),
                              file.name
                            );
                          }}
                        >
                          <Download className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              meta?.mimeType?.startsWith("image/") &&
              token && (
                <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-border bg-muted/40">
                  <img
                    src={shareApi.getDownloadUrl(token)}
                    alt={meta.fileName}
                    className="h-full w-full object-contain"
                  />
                </div>
              )
            )}

            <StatusBadges meta={meta} />
          </CardContent>

          <CardFooter>
            <Button
              className="w-full h-11 rounded-xl text-sm font-semibold shadow-md shadow-primary/20 transition-all"
              disabled={isActioning}
              onClick={() =>
                isBundle
                  ? executeDownload(
                      () => shareApi.getDownloadAllUrl(token!),
                      `${meta?.bundleName || `share-${token!.slice(0, 8)}`}.zip`
                    )
                  : executeDownload(
                      () => shareApi.getDownloadUrl(token!),
                      meta?.fileName || "download"
                    )
              }
            >
              {isActioning ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t("下载中...")}
                </>
              ) : isBundle ? (
                <>
                  <Archive className="mr-2 h-4 w-4" />
                  {t("下载全部 (ZIP)")}
                </>
              ) : (
                <>
                  <Download className="mr-2 h-4 w-4" />
                  {t("下载文件")}
                </>
              )}
            </Button>
          </CardFooter>
        </Card>

        <div className="text-center text-xs text-muted-foreground z-10">
          Powered by OtterHub
        </div>
      </div>
    </>
  );
}

const FullScreenLoader = () => {
  useLocale();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
    </div>
  );
};

const ErrorCard = ({ error }: { error: string }) => {
  useLocale();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md rounded-2xl border-destructive/40 bg-card text-center shadow-xl">
        <CardHeader>
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/10">
            <AlertCircle className="h-6 w-6 text-destructive" />
          </div>
          <CardTitle className="text-destructive">{t("链接不可用")}</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          {t(error)}
        </CardContent>
      </Card>
    </div>
  );
};

const StatusBadges = ({ meta }: { meta: ShareMetaResponse | null }) => {
  useLocale();
  return (
    <div className="flex flex-col gap-2">
      {meta?.expiresAt && (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-primary/20 bg-primary/10 px-3 py-2 text-xs font-medium text-primary">
          <CalendarClock className="h-4 w-4 shrink-0" />
          <span>{t("将于 {0} 过期", formatTime(meta.expiresAt))}</span>
        </div>
      )}
    </div>
  );
};

const PreviewModal = ({
  file,
  token,
  total,
  currentIndex,
  onClose,
  onNav,
}: any) => {
  useLocale();
  const cat = getFileCategory(file.name);
  const url = shareApi.getDownloadUrl(token, file.key);

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 sm:p-14"
      onClick={handleBackdropClick}
    >
      <button
        onClick={onClose}
        aria-label={t("关闭")}
        className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors z-20"
      >
        <X className="h-5 w-5 text-white" />
      </button>
      <div className="absolute top-4 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-black/60 text-white text-xs sm:text-sm max-w-[70%] truncate z-20">
        {file.name}
      </div>

      {total > 1 && (
        <>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onNav(-1);
            }}
            className="absolute left-3 sm:left-4 p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors z-20"
          >
            <ChevronLeft className="h-7 w-7 text-white" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onNav(1);
            }}
            className="absolute right-3 sm:right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors z-20"
          >
            <ChevronRight className="h-7 w-7 text-white" />
          </button>
        </>
      )}

      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/60 text-white text-xs font-mono z-20">
        {currentIndex + 1} / {total}
      </div>

      {cat === "image" && (
        <img
          src={url}
          alt={file.name}
          className="max-w-full max-h-[82vh] object-contain relative z-10 rounded-lg"
        />
      )}
      {cat === "video" && (
        <video
          src={url}
          controls
          autoPlay
          className="max-w-full max-h-[82vh] relative z-10 rounded-lg"
        />
      )}
      {cat === "audio" && (
        <div className="flex flex-col items-center gap-5 relative z-10 bg-card/10 backdrop-blur-md p-6 rounded-2xl border border-white/15">
          <Music className="h-16 w-16 text-white/70" />
          <p className="text-white text-sm sm:text-base font-medium max-w-xs truncate">
            {file.name}
          </p>
          <audio src={url} controls autoPlay className="w-72 sm:w-80" />
        </div>
      )}
    </div>
  );
};

export default function SharePage() {
  useLocale();
  return (
    <Suspense fallback={<FullScreenLoader />}>
      <ShareContent />
    </Suspense>
  );
}
