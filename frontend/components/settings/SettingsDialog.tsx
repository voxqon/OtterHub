"use client";
import { t, useLocale } from "@/lib/i18n";

import { useEffect, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { WallpaperTab } from "./wallpaper-tab/WallpaperTab";
import { GeneralTab } from "./general-tab/GeneralTab";
import {
  LayoutGrid,
  Image as ImageIcon,
  Settings,
  Share2,
  KeyRound,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ShareTab } from "./share-tab/ShareTab";
import { useUIStore } from "@/stores/ui-store";
import { SettingTab } from "@/lib/types/settings";
import type { SettingsSnapshot } from "@/stores/general-store";
import { useGeneralSettingsStore } from "@/stores/general-store";
import { PublicApiTab } from "./public-api-tab/PublicApiTab";

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SettingsDialog({ open, onOpenChange }: SettingsDialogProps) {
  useLocale();
  const settingsSnapshotRef = useRef<SettingsSnapshot | null>(null);
  const previousOpenRef = useRef(open);

  const menuItems = [
    {
      id: SettingTab.General,
      label: t("常规设置"),
      icon: Settings,
      color: "text-slate-500",
    },
    {
      id: SettingTab.Wallpaper,
      label: t("随机壁纸"),
      icon: ImageIcon,
      color: "text-sky-500",
    },
    {
      id: SettingTab.Share,
      label: t("分享管理"),
      icon: Share2,
      color: "text-emerald-500",
    },
    {
      id: SettingTab.PublicApi,
      label: t("公共接口"),
      icon: KeyRound,
      color: "text-amber-600",
    },
  ];

  const activeTab = useUIStore((state) => state.activeSettingTab);
  const setActiveTab = useUIStore((state) => state.setActiveSettingTab);

  const resetGeneralSettingsSnapshot = () => {
    settingsSnapshotRef.current = useGeneralSettingsStore
      .getState()
      .getSettingsSnapshot();
  };

  useEffect(() => {
    const wasOpen = previousOpenRef.current;

    if (open && (!wasOpen || !settingsSnapshotRef.current)) {
      // 弹窗打开时记录当前快照，用于关闭时对比是否有变更。
      settingsSnapshotRef.current = useGeneralSettingsStore
        .getState()
        .getSettingsSnapshot();
    }

    if (wasOpen && !open) {
      // 弹窗关闭时检测变更，有则静默同步到云端。
      const snapshot = settingsSnapshotRef.current;
      const store = useGeneralSettingsStore.getState();
      if (snapshot && store.hasSettingsChanged(snapshot)) {
        store.syncSettings({ silent: true }).catch(() => {
          // 关闭弹窗时不阻塞用户操作，同步失败留待下次打开后重试。
        });
      }
    }

    previousOpenRef.current = open;
  }, [open]);

  // 当 tab 改变时
  const handleTabChange = (id: string) => {
    setActiveTab(id);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="w-full max-w-[95vw] sm:max-w-[92vw] lg:max-w-5xl h-[88vh] flex flex-col p-0 gap-0 overflow-hidden bg-background border-border shadow-2xl rounded-2xl"
      >
        <DialogHeader className="px-6 py-4 border-b border-border bg-card/60">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-primary/10 text-primary">
              <Settings className="h-4 w-4" />
            </div>
            <DialogTitle className="text-base font-bold tracking-tight">
              {t("系统设置")}
            </DialogTitle>
          </div>
        </DialogHeader>

        <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
          {/* 左侧侧边栏 / 顶部菜单 (移动端) */}
          <aside className="w-full md:w-48 lg:w-56 border-b md:border-b-0 md:border-r border-border bg-sidebar/70 flex flex-row md:flex-col p-2.5 md:p-3 gap-1.5 overflow-x-auto md:overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden shrink-0">
            {menuItems.map((item) => (
              <button
                key={item.id}
                title={item.label}
                onClick={() => handleTabChange(item.id)}
                className={cn(
                  "flex items-center rounded-xl text-xs sm:text-sm font-medium transition-all group relative shrink-0 gap-2.5 px-3.5 py-2.5 justify-start w-auto md:w-full cursor-pointer",
                  activeTab === item.id
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <item.icon
                  className={cn(
                    "h-4 w-4 shrink-0 transition-transform group-hover:scale-105",
                    activeTab === item.id
                      ? "text-primary-foreground"
                      : item.color
                  )}
                />
                <span className="whitespace-nowrap">{item.label}</span>
              </button>
            ))}
          </aside>

          {/* 右侧内容区 */}
          <main className="flex-1 p-4 sm:p-6 md:p-8 overflow-hidden flex flex-col bg-background">
            <div
              key={activeTab}
              className="flex-1 min-h-0 animate-in fade-in slide-in-from-bottom-1 duration-200"
            >
              {activeTab === SettingTab.Wallpaper && <WallpaperTab />}
              {activeTab === SettingTab.General && (
                <GeneralTab
                  onGeneralSettingsSnapshotReset={resetGeneralSettingsSnapshot}
                />
              )}
              {activeTab === SettingTab.Share && <ShareTab />}
              {activeTab === SettingTab.PublicApi && <PublicApiTab />}
              {activeTab !== SettingTab.Wallpaper &&
                activeTab !== SettingTab.General &&
                activeTab !== SettingTab.Share &&
                activeTab !== SettingTab.PublicApi && (
                  <div className="h-full flex flex-col items-center justify-center text-muted-foreground/20">
                    <div className="p-8 rounded-full bg-muted/30 border border-dashed border-border/50 mb-4">
                      <LayoutGrid className="h-16 w-16" />
                    </div>
                    <p className="text-sm font-bold uppercase tracking-widest">
                      {t("功能开发中")}
                    </p>
                  </div>
                )}
            </div>
          </main>
        </div>
      </DialogContent>
    </Dialog>
  );
}
