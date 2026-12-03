"use client";

import {
  ImageIcon,
  Music,
  Video,
  FileText,
  ChevronDown,
  Files,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useFileDataStore } from "@/stores/file";
import { FileType } from "@shared/types";
import { t, useLocale } from "@/lib/i18n";

const fileTypes = [
  { id: "all", label: "全部类型", icon: Files },
  { id: FileType.Image, label: "图片", icon: ImageIcon },
  { id: FileType.Audio, label: "音频", icon: Music },
  { id: FileType.Video, label: "视频", icon: Video },
  { id: FileType.Document, label: "文档", icon: FileText },
] as const;

export const fileTypeLabel = (type: FileType) =>
  fileTypes.find((item) => item.id === type)?.label ?? "文档";

export function FileTypeDropdown() {
  useLocale();
  const activeType = useFileDataStore((s) => s.activeType);
  const setActiveType = useFileDataStore((s) => s.setActiveType);

  const currentType = fileTypes.find((type) => type.id === activeType);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t("文件类型")}
          className="h-9 px-2.5 rounded-xl gap-1.5 font-semibold text-foreground hover:bg-muted data-[state=open]:bg-muted"
        >
          {currentType?.icon && (
            <currentType.icon className="text-primary h-4 w-4" />
          )}
          <span className="text-sm">{currentType && t(currentType.label)}</span>
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-40 rounded-xl border border-border bg-popover shadow-xl"
      >
        {fileTypes.map((type) => {
          const Icon = type.icon;

          return (
            <DropdownMenuItem
              key={type.id}
              onClick={() => setActiveType(type.id)}
              className={`
                flex items-center gap-2
                rounded-md
                px-2 py-1.5
                text-sm
                transition-colors

                ${
                  activeType === type.id
                    ? "bg-primary/15 text-primary"
                    : "text-foreground/80"
                }

                hover:bg-secondary/60
                hover:text-foreground

                focus:bg-secondary/60
                focus:text-foreground
              `}
            >
              <Icon className="h-4 w-4 mr-2 text-foreground/60" />
              {t(type.label)}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
