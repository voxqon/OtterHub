"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  X,
  Menu,
  RefreshCw,
  Trash2,
  Settings,
  LogOut,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { FileType } from "@shared/types";
import { t, useLocale } from "@/lib/i18n";
import {
  useActiveBucket,
  useFileDataStore,
  useFileQueryStore,
} from "@/stores/file";
import { useUploadStatusStore } from "@/stores/ui-store";
import { logout } from "@/lib/api";
import { APP_NAME } from "@/lib/ui-text";
import { cn } from "@/lib/utils";
import {
  ALL_WORKSPACE_PAGES,
  API_PAGES,
  LIBRARY_PAGES,
  type WorkspacePageId,
} from "@/lib/workspace-pages";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { ImageLoadModeToggle } from "./ImageLoadModeToggle";
import { SafeModeToggle } from "./SafeModeToggle";
import { ThemeToggle } from "./ThemeToggle";
import { LanguageSelect } from "./LanguageSelect";
import { OtterLogo } from "./OtterLogo";
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "./ui/sheet";

interface HeaderProps {
  page: WorkspacePageId;
  onOpenTrash?: () => void;
  onOpenSettings?: () => void;
}

export function Header({ page, onOpenTrash, onOpenSettings }: HeaderProps) {
  useLocale();
  const router = useRouter();
  const searchQuery = useFileQueryStore((s) => s.searchQuery);
  const setSearchQuery = useFileQueryStore((s) => s.setSearchQuery);
  const activeType = useFileDataStore((s) => s.activeType);
  const fetchBucket = useFileDataStore((s) => s.fetchBucket);
  const trashCount = useFileDataStore(
    (s) => s.buckets[FileType.Trash].items.length
  );
  const bucket = useActiveBucket();
  const activeUploadCount = useUploadStatusStore((s) => s.activeCount);

  const [showMobileSearch, setShowMobileSearch] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const activePage = ALL_WORKSPACE_PAGES.find((item) => item.id === page)!;
  const isFilesPage = page === "files";

  // "/" keyboard shortcut to focus search on desktop
  useEffect(() => {
    if (!isFilesPage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (window.innerWidth >= 768 && searchInputRef.current) {
        e.preventDefault();
        searchInputRef.current.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFilesPage]);

  const handleRefresh = () => {
    void fetchBucket(activeType, true);
  };

  const handleLogout = async () => {
    setMobileMenuOpen(false);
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
    <header className="sticky top-0 z-30 w-full border-b border-border bg-background">
      {/* Mobile Header (< md) */}
      <div className="flex md:hidden h-14 items-center px-3 gap-2">
        {isFilesPage && showMobileSearch ? (
          <div className="flex w-full items-center gap-2 animate-in fade-in slide-in-from-top-1 duration-200">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                autoFocus
                placeholder={t("搜索文件名、描述或标签")}
                aria-label={t("搜索文件...")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-10 w-full pl-9 pr-9 bg-background border-border rounded-xl text-sm"
              />
              {searchQuery && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setSearchQuery("")}
                  aria-label={t("清除")}
                  className="absolute right-1 top-1/2 -translate-y-1/2 h-8 w-8 text-muted-foreground"
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setShowMobileSearch(false);
                setSearchQuery("");
              }}
              className="text-sm font-medium text-primary px-2 shrink-0"
            >
              {t("取消")}
            </Button>
          </div>
        ) : (
          <div className="flex w-full items-center justify-between gap-1.5 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("打开菜单")}
                    className="h-9 w-9 rounded-xl shrink-0"
                  >
                    <Menu className="h-5 w-5" />
                  </Button>
                </SheetTrigger>
                <SheetContent
                  side="left"
                  className="w-[82vw] max-w-[320px] p-0 flex flex-col bg-sidebar border-r border-sidebar-border"
                >
                  <SheetHeader className="px-5 py-4 border-b border-sidebar-border text-left">
                    <SheetTitle className="flex items-center gap-2.5">
                      <OtterLogo size="sm" />
                      <div className="flex flex-col">
                        <span className="text-base font-bold leading-none">
                          {APP_NAME}
                        </span>
                        <span className="text-[11px] font-normal text-muted-foreground mt-1">
                          {t("私人云盘")}
                        </span>
                      </div>
                    </SheetTitle>
                  </SheetHeader>

                  <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
                    <div className="space-y-1">
                      <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {t("文件库")}
                      </p>
                      {LIBRARY_PAGES.map(({ id, href, label, icon: Icon }) => (
                        <Link
                          key={id}
                          href={href}
                          onClick={() => setMobileMenuOpen(false)}
                          aria-current={id === page ? "page" : undefined}
                          className={cn(
                            "flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200 active:scale-[0.98]",
                            id === page
                              ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20"
                              : "text-foreground/80 hover:bg-muted"
                          )}
                        >
                          <span className="flex items-center gap-3">
                            <Icon className="h-4 w-4" />
                            {t(label)}
                          </span>
                          {id === "upload" && activeUploadCount > 0 && (
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-mono tabular-nums",
                                id === page
                                  ? "bg-primary-foreground/20 text-primary-foreground"
                                  : "bg-primary/15 text-primary"
                              )}
                            >
                              <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
                              {activeUploadCount}
                            </span>
                          )}
                        </Link>
                      ))}
                    </div>

                    <div className="space-y-1">
                      <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {t("管理与工具")}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onOpenTrash?.();
                        }}
                        className="w-full flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium text-foreground/80 hover:bg-muted transition-colors"
                      >
                        <span className="flex items-center gap-3">
                          <Trash2 className="h-4 w-4" />
                          {t("回收站")}
                        </span>
                        {trashCount > 0 && (
                          <span className="text-xs font-mono tabular-nums bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
                            {trashCount}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onOpenSettings?.();
                        }}
                        className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-foreground/80 hover:bg-muted transition-colors"
                      >
                        <Settings className="h-4 w-4" />
                        {t("系统设置")}
                      </button>
                    </div>

                    <div className="space-y-1">
                      <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {t("开放接口")}
                      </p>
                      {API_PAGES.map(({ id, href, label, icon: Icon }) => (
                        <Link
                          key={id}
                          href={href}
                          prefetch={false}
                          onClick={() => setMobileMenuOpen(false)}
                          aria-current={id === page ? "page" : undefined}
                          className={cn(
                            "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200 active:scale-[0.98]",
                            id === page
                              ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20"
                              : "text-foreground/80 hover:bg-muted"
                          )}
                        >
                          <Icon className="h-4 w-4" />
                          {t(label)}
                        </Link>
                      ))}
                    </div>

                    <div className="rounded-xl border border-border bg-card p-3 space-y-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {t("偏好设置")}
                      </p>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">{t("安全模式")}</span>
                        <SafeModeToggle />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">{t("图片加载")}</span>
                        <ImageLoadModeToggle />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">{t("深色模式")}</span>
                        <ThemeToggle />
                      </div>
                      <div className="pt-1">
                        <LanguageSelect compact />
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-sidebar-border p-3">
                    <Button
                      variant="ghost"
                      onClick={handleLogout}
                      className="w-full justify-start gap-2.5 rounded-xl text-destructive hover:text-destructive hover:bg-destructive/10"
                    >
                      <LogOut className="h-4 w-4" />
                      {t("安全退出")}
                    </Button>
                  </div>
                </SheetContent>
              </Sheet>

              <OtterLogo size="sm" />
              <h1 className="text-sm font-semibold truncate">
                {t(activePage.label)}
              </h1>
            </div>

            {isFilesPage && (
              <div className="flex items-center gap-1 shrink-0">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={handleRefresh}
                  disabled={bucket.loading}
                  aria-label={t("刷新")}
                  className="h-9 w-9 rounded-xl text-muted-foreground"
                >
                  <RefreshCw
                    className={cn("h-4 w-4", bucket.loading && "animate-spin")}
                  />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowMobileSearch(true)}
                  aria-label={t("搜索文件...")}
                  className="h-9 w-9 rounded-xl text-muted-foreground"
                >
                  <Search className="h-4 w-4" />
                </Button>
                <Button asChild size="icon" className="size-9 rounded-xl">
                  <Link href="/file-upload/" aria-label={t("上传文件")}>
                    <Upload className="size-4" />
                  </Link>
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Desktop / Tablet Command Header (md+) */}
      <div className="hidden md:flex h-16 items-center justify-between gap-4 px-6 lg:px-8">
        <div className="flex items-center gap-3 min-w-0">
          <div
            key={page}
            className="flex items-center gap-2.5 min-w-0 animate-in fade-in slide-in-from-left-2 duration-200"
          >
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight text-foreground truncate">
                {t(activePage.label)}
              </h1>
            </div>
          </div>
          {isFilesPage && bucket.loading && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
              <RefreshCw className="h-3 w-3 animate-spin" />
              {t("加载中")}
            </span>
          )}
        </div>

        {isFilesPage && (
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="relative group w-60 lg:w-80">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
              <Input
                ref={searchInputRef}
                placeholder={t("搜索文件名、描述或标签")}
                aria-label={t("搜索文件...")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    if (searchQuery) setSearchQuery("");
                    else searchInputRef.current?.blur();
                  }
                }}
                className="h-9.5 w-full rounded-xl border-border bg-card/80 pl-9 pr-14 text-sm shadow-2xs focus-visible:ring-2 focus-visible:ring-primary/25 transition-all"
              />
              {searchQuery ? (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setSearchQuery("")}
                  aria-label={t("清除")}
                  className="absolute right-1 top-1/2 -translate-y-1/2 h-7.5 w-7.5 text-muted-foreground hover:text-foreground rounded-lg"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              ) : (
                <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 hidden lg:inline-flex h-5 items-center rounded border border-border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground">
                  /
                </kbd>
              )}
            </div>

            <Button
              variant="outline"
              size="icon"
              onClick={handleRefresh}
              disabled={bucket.loading}
              title={t("刷新")}
              aria-label={t("刷新")}
              className="h-9.5 w-9.5 rounded-xl bg-card/80"
            >
              <RefreshCw
                className={cn("h-4 w-4", bucket.loading && "animate-spin")}
              />
            </Button>
            <Button asChild className="h-9.5 rounded-xl px-4">
              <Link href="/file-upload/">
                <Upload className="size-4" />
                {t("上传文件")}
              </Link>
            </Button>
          </div>
        )}
      </div>
    </header>
  );
}
