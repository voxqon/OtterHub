"use client";

import { ImageIcon, Music, Video, FileText, Files } from "lucide-react";
import { cn } from "@/lib/utils";
import { useFileDataStore } from "@/stores/file";
import { FileType } from "@shared/types";
import { t, useLocale } from "@/lib/i18n";

const fileTypes = [
  { id: "all", label: "全部", icon: Files },
  { id: FileType.Image, label: "图片", icon: ImageIcon },
  { id: FileType.Audio, label: "音频", icon: Music },
  { id: FileType.Video, label: "视频", icon: Video },
  { id: FileType.Document, label: "文档", icon: FileText },
] as const;

export const fileTypeLabel = (type: FileType) =>
  fileTypes.find((item) => item.id === type)?.label ?? "文档";

export function FileTypeTabs() {
  const locale = useLocale();
  const activeType = useFileDataStore((s) => s.activeType);
  const setActiveType = useFileDataStore((s) => s.setActiveType);

  return (
    <nav
      aria-label={t("文件类型")}
      className="flex items-center justify-between gap-1 border-b border-border sm:justify-start sm:gap-5"
    >
      {fileTypes.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={activeType === id}
          onClick={() => void setActiveType(id)}
          className={cn(
            "-mb-px inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 border-b-2 px-1 text-[13px] font-medium transition-colors sm:gap-2 sm:px-2 sm:text-sm",
            activeType === id
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          <Icon
            className={cn(
              "hidden size-4",
              locale === "en" ? "min-[460px]:block" : "min-[365px]:block"
            )}
          />
          {t(label)}
        </button>
      ))}
    </nav>
  );
}
