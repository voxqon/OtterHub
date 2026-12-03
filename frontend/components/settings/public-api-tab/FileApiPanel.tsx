"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  FILE_API_SCOPES,
  type FileApiScope,
  type FileApiTokenStatus,
} from "@shared/types";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { API_URL, unwrap } from "@/lib/api/config";
import { t, useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

async function request<T>(
  path = "",
  method = "GET",
  options?: unknown
): Promise<T> {
  return unwrap<T>(
    fetch(`${API_URL}/settings/file-api${path}`, {
      method,
      credentials: "include",
      cache: "no-store",
      ...(options === undefined
        ? {}
        : {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(options),
          }),
    })
  );
}

export function FileApiPanel() {
  const locale = useLocale();
  const [status, setStatus] = useState<FileApiTokenStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [token, setToken] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [scopes, setScopes] = useState<FileApiScope[]>([
    "files:read",
    "files:write",
  ]);
  const [expiry, setExpiry] = useState("90");

  const refresh = useCallback(async () => {
    setBusy(true);
    setToken("");
    setVisible(false);
    try {
      const data = await request<FileApiTokenStatus>();
      setStatus(data);
      setFailed(false);
      if (data.configured) setScopes(data.scopes);
    } catch {
      setFailed(true);
      setStatus(null);
      toast.error(t("获取文件 API 配置失败"));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const reveal = async () => {
    setBusy(true);
    setToken("");
    try {
      const data = await request<{ token: string; status: FileApiTokenStatus }>(
        "/reveal",
        "POST"
      );
      setToken(data.token);
      setVisible(true);
      setStatus(data.status);
    } catch {
      toast.error(
        t("获取密钥失败，请刷新状态；旧密钥或加密配置变化后需重置密钥。")
      );
    } finally {
      setBusy(false);
    }
  };

  const rotate = async () => {
    if (
      status?.configured &&
      !window.confirm(t("生成新令牌后，旧令牌将失效。继续吗？"))
    )
      return;
    setBusy(true);
    setToken("");
    try {
      const data = await request<{ token: string; status: FileApiTokenStatus }>(
        "/rotate",
        "POST",
        {
          scopes,
          expiresInDays: expiry === "never" ? null : Number(expiry),
        }
      );
      setToken(data.token);
      setVisible(true);
      setStatus(data.status);
      toast.success(t("API 令牌已生成"));
    } catch {
      toast.error(t("生成 API 令牌失败"));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!window.confirm(t("停用文件 API 并撤销当前令牌？"))) return;
    setBusy(true);
    setToken("");
    try {
      setStatus(await request<FileApiTokenStatus>("", "DELETE"));
      toast.success(t("文件 API 已停用"));
    } catch {
      toast.error(t("停用失败"));
    } finally {
      setBusy(false);
    }
  };

  const scopeLabels: Record<FileApiScope, string> = {
    "files:read": t("读取列表、元数据和文件内容"),
    "files:write": t("上传文件、修改名称和标签"),
    "files:delete": t("移入回收站和永久删除"),
  };

  const statusTone = failed
    ? "bg-destructive/10 text-destructive border-destructive/30"
    : status === null
      ? "bg-muted text-muted-foreground border-border"
      : status.enabled
        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
        : status.configured
          ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
          : "bg-muted text-muted-foreground border-border";

  return (
    <section className="rounded-2xl border border-border bg-card p-5 sm:p-6 space-y-5 shadow-2xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-bold tracking-tight">
              {t("文件管理 API")}
            </h2>
            <span
              aria-live="polite"
              className={cn(
                "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
                statusTone
              )}
            >
              {failed
                ? t("获取文件 API 配置失败")
                : status === null
                  ? t("正在读取配置...")
                  : status.enabled
                    ? t("文件 API 已启用")
                    : status.configured
                      ? t("API 令牌已过期")
                      : t("尚未配置令牌")}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            {t(
              "使用独立 Bearer 密钥授权文件增删改查。管理员可获取已有密钥，或重置生成新密钥；刷新状态不会更换密钥。"
            )}
          </p>
        </div>

        <Button
          size="sm"
          variant="outline"
          onClick={refresh}
          disabled={busy}
          className="rounded-xl shrink-0"
        >
          {busy ? (
            <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="mr-2 h-3.5 w-3.5" />
          )}
          {t("刷新状态")}
        </Button>
      </div>

      {failed && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3.5">
          <Link
            className="inline-block text-sm font-medium text-primary hover:underline"
            href="/login/?redirect=%2Fapi-keys%2F"
          >
            {t("登录管理员账号")}
          </Link>
        </div>
      )}

      {status?.configured && (
        <div className="grid gap-1.5 rounded-xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
          <p className="break-all">
            {t("当前权限：{0}", status.scopes.join(", "))}
          </p>
          <p className="font-mono text-xs">
            {t("令牌尾号：{0}", status.fingerprint)}
          </p>
          <p className="text-xs">
            {status.expiresAt
              ? t(
                  "到期时间：{0}",
                  new Date(status.expiresAt).toLocaleString(locale)
                )
              : t("永不过期")}
          </p>
          {!status.recoverable && (
            <p className="text-xs text-amber-600 dark:text-amber-400 pt-1">
              {t("此密钥仅保存了摘要，请重置一次以启用密钥获取功能。")}
            </p>
          )}
        </div>
      )}

      <fieldset className="space-y-3" disabled={busy || status === null}>
        <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t("新令牌权限")}
        </legend>
        <div className="grid gap-2">
          {FILE_API_SCOPES.map((scope) => {
            const checked = scopes.includes(scope);
            return (
              <label
                key={scope}
                className={cn(
                  "flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm cursor-pointer transition-colors",
                  checked
                    ? "border-primary/50 bg-primary/[0.06]"
                    : "border-border bg-background/60 hover:bg-muted/40",
                  (busy || status === null) && "opacity-50 cursor-not-allowed"
                )}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={checked}
                    onChange={(event) =>
                      setScopes((current) =>
                        event.target.checked
                          ? [...current, scope]
                          : current.filter((item) => item !== scope)
                      )
                    }
                  />
                  <span
                    className={cn(
                      "flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border transition-colors",
                      checked
                        ? "bg-primary border-primary text-primary-foreground"
                        : "border-border bg-background"
                    )}
                  >
                    {checked && <Check className="h-3 w-3 stroke-[2.5]" />}
                  </span>
                  <span className="text-foreground font-medium truncate">
                    {scopeLabels[scope]}
                  </span>
                </span>
                <code className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-[11px] font-mono text-muted-foreground">
                  {scope}
                </code>
              </label>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <span className="text-sm font-medium text-foreground">
            {t("令牌有效期")}
          </span>
          <Select
            value={expiry}
            onValueChange={setExpiry}
            disabled={busy || status === null}
          >
            <SelectTrigger className="w-36 rounded-xl bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {[7, 30, 90, 365].map((days) => (
                <SelectItem key={days} value={String(days)}>
                  {t("{0} 天", days)}
                </SelectItem>
              ))}
              <SelectItem value="never">{t("永不过期")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <p className="text-xs text-muted-foreground">
          {t("权限和有效期在生成或重置密钥后生效。")}
        </p>
      </fieldset>

      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          onClick={rotate}
          disabled={busy || status === null || scopes.length === 0}
          className="rounded-xl"
        >
          <KeyRound className="mr-2 h-4 w-4" />
          {status?.configured ? t("重置密钥") : t("生成 API 令牌")}
        </Button>
        {status?.configured && (
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={reveal}
              disabled={busy || !status.recoverable}
              className="rounded-xl"
            >
              <Eye className="mr-2 h-4 w-4" />
              {t("获取密钥")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={revoke}
              disabled={busy}
              className="rounded-xl text-destructive border-destructive/30 hover:text-destructive hover:bg-destructive/10"
            >
              <Trash2 className="mr-2 h-4 w-4" />
              {t("停用文件 API")}
            </Button>
          </>
        )}
      </div>

      {token && (
        <div className="space-y-2 rounded-xl border border-primary/35 bg-primary/[0.06] p-4">
          <label htmlFor="file-api-token" className="text-xs font-semibold">
            {t("当前 API 密钥")}
          </label>
          <div className="flex items-center gap-1.5">
            <input
              id="file-api-token"
              type={visible ? "text" : "password"}
              value={token}
              readOnly
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs"
            />
            <Button
              size="icon"
              variant="outline"
              className="rounded-lg shrink-0"
              onClick={() => setVisible((value) => !value)}
              title={visible ? t("隐藏密钥") : t("显示密钥")}
              aria-label={visible ? t("隐藏密钥") : t("显示密钥")}
            >
              {visible ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </Button>
            <Button
              size="icon"
              variant="outline"
              className="rounded-lg shrink-0"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(token);
                  toast.success(t("已复制"));
                } catch {
                  toast.error(t("复制失败"));
                }
              }}
              title={t("复制令牌")}
              aria-label={t("复制令牌")}
            >
              <Copy className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      <p className="text-xs leading-6 text-muted-foreground">
        {t(
          "密钥在服务端加密保存，只有管理员可以获取；认证使用 SHA-256 摘要。请通过 HTTPS 调用并妥善保存密钥，读取权限包含私有文件。重置和撤销受 KV 同步延迟影响。"
        )}
      </p>

      <div className="flex flex-wrap gap-4 pt-1 border-t border-border/60 text-sm text-primary">
        <Link
          href="/api-docs/"
          className="inline-flex items-center gap-1.5 font-medium hover:underline"
        >
          <BookOpen className="h-4 w-4" />
          {t("API 调用说明")}
        </Link>
        <Link
          href="/api-keys/"
          className="inline-flex items-center gap-1.5 font-medium hover:underline"
        >
          <KeyRound className="h-4 w-4" />
          {t("API 密钥管理")}
        </Link>
      </div>
    </section>
  );
}
