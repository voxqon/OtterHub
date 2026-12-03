"use client";

import { t, useLocale } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { Loader2, Trash2, Copy, RefreshCw, Inbox } from "lucide-react";
import { toast } from "sonner";

import { shareApi } from "@/lib/api";
import { ShareListItem } from "@shared/types";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { formatFileSize, formatTime } from "@/lib/utils";

export function ShareTab() {
  useLocale();
  const [shares, setShares] = useState<ShareListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [revoking, setRevoking] = useState<string[]>([]);

  const fetchShares = async () => {
    setLoading(true);
    try {
      setShares(await shareApi.list());
    } catch {
      toast.error(t("获取分享失败"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchShares();
  }, []);

  const handleRevoke = async (token: string) => {
    setRevoking((v) => [...v, token]);
    try {
      await shareApi.revoke(token);
      setShares((v) => v.filter((s) => s.token !== token));
      toast.success(t("分享已撤销"));
    } catch {
      toast.error(t("撤销失败"));
    } finally {
      setRevoking((v) => v.filter((t) => t !== token));
    }
  };

  const handleCopy = (token: string) => {
    navigator.clipboard.writeText(`${location.origin}/s?k=${token}`);
    toast.success(t("链接已复制"));
  };

  const renderRows = () => {
    if (loading)
      return (
        <TableRow>
          <TableCell colSpan={5} className="h-32 text-center">
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground/50" />
          </TableCell>
        </TableRow>
      );

    if (!shares.length)
      return (
        <TableRow>
          <TableCell
            colSpan={5}
            className="h-32 text-center text-muted-foreground"
          >
            <div className="flex flex-col items-center justify-center gap-2">
              <Inbox className="h-8 w-8 text-muted-foreground/30" />
              <span>{t("暂无活跃分享")}</span>
            </div>
          </TableCell>
        </TableRow>
      );

    return shares.map((s) => {
      const isBundle = s.type === "bundle";
      const isExpired = s.expiresAt && s.expiresAt < Date.now();
      const isRevoking = revoking.includes(s.token);
      const displayName = isBundle
        ? s.bundleName || `share-${s.token.slice(0, 8)}`
        : s.fileName;

      return (
        <TableRow key={s.token} className="group transition-colors">
          <TableCell>
            <div className="flex flex-col gap-0.5">
              <span
                className="truncate max-w-[200px] font-medium"
                title={displayName}
              >
                {displayName}
              </span>
              <span className="text-xs text-muted-foreground font-mono tabular-nums">
                {formatFileSize(isBundle ? s.totalSize : s.fileSize)}
              </span>
            </div>
          </TableCell>
          <TableCell>
            <Badge variant="outline" className="whitespace-nowrap w-fit">
              {t("共 {0} 个文件", isBundle ? s.files.length : 1)}
            </Badge>
          </TableCell>
          <TableCell className="text-muted-foreground whitespace-nowrap text-xs font-mono tabular-nums">
            {formatTime(s.createdAt)}
          </TableCell>
          <TableCell className="whitespace-nowrap text-xs font-mono tabular-nums">
            {isExpired ? (
              <span className="text-destructive font-sans font-medium">
                {t("已过期")}
              </span>
            ) : (
              <span className="text-muted-foreground">
                {s.expiresAt ? formatTime(s.expiresAt) : t("永久有效")}
              </span>
            )}
          </TableCell>
          <TableCell className="text-right">
            <div className="flex items-center justify-end gap-1">
              <Button
                size="icon"
                variant="ghost"
                onClick={() => handleCopy(s.token)}
                title={t("复制链接")}
                aria-label={t("复制链接")}
                className="h-8 w-8 rounded-lg"
              >
                <Copy className="h-4 w-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                disabled={isRevoking}
                onClick={() => handleRevoke(s.token)}
                className="h-8 w-8 rounded-lg text-destructive hover:bg-destructive/10"
                title={t("撤销分享")}
                aria-label={t("撤销分享")}
              >
                {isRevoking ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
              </Button>
            </div>
          </TableCell>
        </TableRow>
      );
    });
  };

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-lg font-bold tracking-tight">{t("分享链接")}</h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            {t("管理当前活跃的文件分享链接")}
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={fetchShares}
          disabled={loading}
          className="rounded-xl"
        >
          <RefreshCw
            className={`mr-2 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
          />
          {t("刷新")}
        </Button>
      </div>

      {/* Mobile Card List */}
      <div className="flex-1 overflow-y-auto space-y-2.5 md:hidden custom-scrollbar">
        {loading ? (
          <div className="flex h-40 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : !shares.length ? (
          <div className="flex h-40 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border text-muted-foreground">
            <Inbox className="h-8 w-8 opacity-40" />
            <span className="text-sm">{t("暂无活跃分享")}</span>
          </div>
        ) : (
          shares.map((s) => {
            const isBundle = s.type === "bundle";
            const isExpired = s.expiresAt && s.expiresAt < Date.now();
            const isRevoking = revoking.includes(s.token);
            const displayName = isBundle
              ? s.bundleName || `share-${s.token.slice(0, 8)}`
              : s.fileName;
            return (
              <div
                key={s.token}
                className="rounded-xl border border-border bg-card p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p
                      className="text-sm font-semibold truncate"
                      title={displayName}
                    >
                      {displayName}
                    </p>
                    <p className="text-xs text-muted-foreground font-mono mt-0.5">
                      {formatFileSize(isBundle ? s.totalSize : s.fileSize)}
                    </p>
                  </div>
                  <Badge variant="outline" className="shrink-0 text-[11px]">
                    {t("共 {0} 个文件", isBundle ? s.files.length : 1)}
                  </Badge>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/60 text-xs">
                  <span
                    className={
                      isExpired
                        ? "text-destructive font-medium"
                        : "text-muted-foreground font-mono"
                    }
                  >
                    {isExpired
                      ? t("已过期")
                      : s.expiresAt
                        ? formatTime(s.expiresAt)
                        : t("永久有效")}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 rounded-lg"
                      onClick={() => handleCopy(s.token)}
                      title={t("复制链接")}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={isRevoking}
                      onClick={() => handleRevoke(s.token)}
                      className="h-8 w-8 rounded-lg text-destructive hover:bg-destructive/10"
                      title={t("撤销分享")}
                    >
                      {isRevoking ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:flex flex-1 overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
        <div className="h-full w-full overflow-auto custom-scrollbar">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-muted/70 backdrop-blur">
              <TableRow>
                <TableHead>{t("文件")}</TableHead>
                <TableHead>{t("类型")}</TableHead>
                <TableHead>{t("创建时间")}</TableHead>
                <TableHead>{t("过期时间")}</TableHead>
                <TableHead className="text-right">{t("操作")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>{renderRows()}</TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
