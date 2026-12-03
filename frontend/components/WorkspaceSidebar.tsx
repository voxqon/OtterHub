"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Trash2, Settings, LogOut } from "lucide-react";
import { toast } from "sonner";
import { FileType } from "@shared/types";
import { useFileBuckets } from "@/stores/file";
import { useUploadStatusStore } from "@/stores/ui-store";
import { logout } from "@/lib/api";
import { t, useLocale } from "@/lib/i18n";
import { APP_NAME } from "@/lib/ui-text";
import { cn } from "@/lib/utils";
import {
  API_PAGES,
  LIBRARY_PAGES,
  type WorkspacePageId,
} from "@/lib/workspace-pages";
import { OtterLogo } from "./OtterLogo";
import { SafeModeToggle } from "./SafeModeToggle";
import { ImageLoadModeToggle } from "./ImageLoadModeToggle";
import { ThemeToggle } from "./ThemeToggle";
import { LanguageSelect } from "./LanguageSelect";
import { Button } from "./ui/button";

interface WorkspaceSidebarProps {
  page: WorkspacePageId;
  onOpenTrash: () => void;
  onOpenSettings: () => void;
}

export function WorkspaceSidebar({
  page,
  onOpenTrash,
  onOpenSettings,
}: WorkspaceSidebarProps) {
  useLocale();
  const router = useRouter();
  const buckets = useFileBuckets();
  const activeUploadCount = useUploadStatusStore((s) => s.activeCount);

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
          {LIBRARY_PAGES.map((item) => {
            const Icon = item.icon;
            const isActive = page === item.id;

            return (
              <Link
                key={item.id}
                href={item.href}
                title={t(item.label)}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "group relative w-full flex items-center md:justify-center lg:justify-between gap-3 rounded-xl px-2.5 lg:px-3 py-2.5 text-sm font-medium transition-all duration-200 active:scale-[0.98] cursor-pointer",
                  isActive
                    ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20"
                    : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                )}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="h-4.5 w-4.5 shrink-0 transition-transform duration-200 group-hover:scale-110" />
                  <span className="hidden lg:inline truncate">
                    {t(item.label)}
                  </span>
                </span>
                {item.id === "upload" && activeUploadCount > 0 && (
                  <span
                    className={cn(
                      "hidden lg:inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-mono tabular-nums transition-colors",
                      isActive
                        ? "bg-primary-foreground/20 text-primary-foreground"
                        : "bg-primary/15 text-primary"
                    )}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
                    {activeUploadCount}
                  </span>
                )}
              </Link>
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
            className="group w-full flex items-center md:justify-center lg:justify-between gap-3 rounded-xl px-2.5 lg:px-3 py-2.5 text-sm font-medium text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-all duration-200 active:scale-[0.98] cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <Trash2 className="h-4.5 w-4.5 shrink-0 transition-transform duration-200 group-hover:scale-110" />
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
            className="group w-full flex items-center md:justify-center lg:justify-start gap-3 rounded-xl px-2.5 lg:px-3 py-2.5 text-sm font-medium text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-all duration-200 active:scale-[0.98] cursor-pointer"
          >
            <Settings className="h-4.5 w-4.5 shrink-0 transition-transform duration-300 group-hover:rotate-45" />
            <span className="hidden lg:inline truncate">{t("系统设置")}</span>
          </button>
        </div>

        {/* Developer / API */}
        <div className="space-y-1">
          <p className="hidden lg:block px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/75">
            {t("开放接口")}
          </p>
          {API_PAGES.map((item) => {
            const Icon = item.icon;
            const isActive = page === item.id;

            return (
              <Link
                key={item.id}
                href={item.href}
                title={t(item.label)}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "group relative w-full flex items-center md:justify-center lg:justify-between gap-3 rounded-xl px-2.5 lg:px-3 py-2.5 text-sm font-medium transition-all duration-200 active:scale-[0.98] cursor-pointer",
                  isActive
                    ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20"
                    : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                )}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="h-4.5 w-4.5 shrink-0 transition-transform duration-200 group-hover:scale-110" />
                  <span className="hidden lg:inline truncate">
                    {t(item.label)}
                  </span>
                </span>
              </Link>
            );
          })}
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
