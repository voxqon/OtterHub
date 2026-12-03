"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ImageIcon,
  Music,
  Video,
  FileText,
  Trash2,
  Settings,
  LogOut,
  BookOpen,
  KeyRound,
} from "lucide-react";
import { toast } from "sonner";
import { FileType } from "@shared/types";
import { useFileBuckets, useFileDataStore } from "@/stores/file";
import { logout } from "@/lib/api";
import { t, useLocale } from "@/lib/i18n";
import { APP_NAME } from "@/lib/ui-text";
import { cn } from "@/lib/utils";
import { OtterLogo } from "./OtterLogo";
import { SafeModeToggle } from "./SafeModeToggle";
import { ImageLoadModeToggle } from "./ImageLoadModeToggle";
import { ThemeToggle } from "./ThemeToggle";
import { LanguageSelect } from "./LanguageSelect";
import { Button } from "./ui/button";

export const WORKSPACE_FILE_TYPES = [
  { id: FileType.Image, label: "图片", icon: ImageIcon },
  { id: FileType.Audio, label: "音频", icon: Music },
  { id: FileType.Video, label: "视频", icon: Video },
  { id: FileType.Document, label: "文档", icon: FileText },
] as const;

interface WorkspaceSidebarProps {
  onOpenTrash: () => void;
  onOpenSettings: () => void;
}

export function WorkspaceSidebar({
  onOpenTrash,
  onOpenSettings,
}: WorkspaceSidebarProps) {
  useLocale();
  const router = useRouter();
  const activeType = useFileDataStore((s) => s.activeType);
  const setActiveType = useFileDataStore((s) => s.setActiveType);
  const buckets = useFileBuckets();

  const trashCount = buckets[FileType.Trash]?.items.length ?? 0;

  const handleLogout = async () => {
    try {
      await logout();
      toast.success(t("登出成功"));
      router.push("/login");
    } catch (error) {
      console.error("Logout failed:", error);
      router.push("/login");
    }
  };

  return (
    <aside className="hidden md:flex md:w-[76px] lg:w-[244px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar/95 backdrop-blur-md sticky top-0 h-screen select-none z-30">
      {/* Brand */}
      <div className="flex h-16 items-center gap-3 px-4 lg:px-5 border-b border-sidebar-border/80">
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className="flex items-center gap-3 group cursor-pointer w-full md:justify-center lg:justify-start"
          title={t("返回顶部")}
        >
          <OtterLogo
            size="md"
            className="transition-transform duration-200 group-hover:scale-105"
          />
          <div className="hidden lg:flex flex-col text-left min-w-0">
            <span className="text-base font-bold tracking-tight text-sidebar-foreground leading-none">
              {APP_NAME}
            </span>
            <span className="text-[11px] text-muted-foreground mt-1 truncate">
              {t("私人云盘")}
            </span>
          </div>
        </button>
      </div>

      {/* Navigation */}
      <div className="flex-1 overflow-y-auto custom-scrollbar px-2.5 lg:px-3 py-4 space-y-6">
        {/* Library */}
        <div className="space-y-1">
          <p className="hidden lg:block px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/75">
            {t("文件库")}
          </p>
          {WORKSPACE_FILE_TYPES.map((item) => {
            const Icon = item.icon;
            const isActive = activeType === item.id;
            const bucket = buckets[item.id];
            const count = bucket?.items.length ?? 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => void setActiveType(item.id)}
                title={t(item.label)}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "w-full flex items-center md:justify-center lg:justify-between gap-3 rounded-xl px-2.5 lg:px-3 py-2.5 text-sm font-medium transition-all cursor-pointer",
                  isActive
                    ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20"
                    : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                )}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="h-4.5 w-4.5 shrink-0" />
                  <span className="hidden lg:inline truncate">
                    {t(item.label)}
                  </span>
                </span>
                {bucket?.initialized && (
                  <span
                    className={cn(
                      "hidden lg:inline-flex items-center justify-center rounded-md px-1.5 py-0.5 text-[11px] font-mono tabular-nums",
                      isActive
                        ? "bg-primary-foreground/20 text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {count}
                    {bucket.hasMore ? "+" : ""}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Vault Tools */}
        <div className="space-y-1">
          <p className="hidden lg:block px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/75">
            {t("管理与工具")}
          </p>
          <button
            type="button"
            onClick={onOpenTrash}
            title={t("回收站")}
            className="w-full flex items-center md:justify-center lg:justify-between gap-3 rounded-xl px-2.5 lg:px-3 py-2.5 text-sm font-medium text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-all cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <Trash2 className="h-4.5 w-4.5 shrink-0" />
              <span className="hidden lg:inline truncate">{t("回收站")}</span>
            </span>
            {trashCount > 0 && (
              <span className="hidden lg:inline-flex items-center justify-center rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-muted-foreground">
                {trashCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title={t("系统设置")}
            className="w-full flex items-center md:justify-center lg:justify-start gap-3 rounded-xl px-2.5 lg:px-3 py-2.5 text-sm font-medium text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-all cursor-pointer"
          >
            <Settings className="h-4.5 w-4.5 shrink-0" />
            <span className="hidden lg:inline truncate">{t("系统设置")}</span>
          </button>
        </div>

        {/* Developer / API */}
        <div className="space-y-1">
          <p className="hidden lg:block px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/75">
            {t("开放接口")}
          </p>
          <Link
            href="/api-keys/"
            title={t("API 密钥管理")}
            className="w-full flex items-center md:justify-center lg:justify-start gap-3 rounded-xl px-2.5 lg:px-3 py-2 text-sm font-medium text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-all"
          >
            <KeyRound className="h-4.5 w-4.5 shrink-0" />
            <span className="hidden lg:inline truncate">
              {t("API 密钥管理")}
            </span>
          </Link>
          <Link
            href="/api-docs/"
            title={t("API 调用说明")}
            className="w-full flex items-center md:justify-center lg:justify-start gap-3 rounded-xl px-2.5 lg:px-3 py-2 text-sm font-medium text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-all"
          >
            <BookOpen className="h-4.5 w-4.5 shrink-0" />
            <span className="hidden lg:inline truncate">
              {t("API 调用说明")}
            </span>
          </Link>
        </div>
      </div>

      {/* Bottom Controls & Logout */}
      <div className="border-t border-sidebar-border/80 p-2.5 lg:p-3.5 space-y-2.5">
        <div className="flex md:flex-col lg:flex-row items-center justify-between gap-1 rounded-xl bg-muted/60 p-1 border border-border/60">
          <SafeModeToggle />
          <ImageLoadModeToggle />
          <ThemeToggle />
        </div>

        <div className="hidden lg:block">
          <LanguageSelect
            compact
            className="bg-background/70 border-border/70"
          />
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={handleLogout}
          title={t("安全退出")}
          className="w-full md:justify-center lg:justify-start gap-2.5 rounded-xl px-2.5 lg:px-3 h-9 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span className="hidden lg:inline text-xs font-medium">
            {t("安全退出")}
          </span>
        </Button>
      </div>
    </aside>
  );
}
