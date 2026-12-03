"use client";

import { Languages } from "lucide-react";
import {
  LanguagePreference,
  setLanguagePreference,
  t,
  useLanguagePreference,
  useLocale,
} from "@/lib/i18n";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface LanguageSelectProps {
  compact?: boolean;
  className?: string;
}

export function LanguageSelect({
  compact = false,
  className,
}: LanguageSelectProps) {
  useLocale();
  const preference = useLanguagePreference();
  return (
    <Select
      value={preference}
      onValueChange={(value) =>
        setLanguagePreference(value as LanguagePreference)
      }
    >
      <SelectTrigger
        className={cn(
          compact ? "h-8 w-full text-xs" : "w-40 shrink-0",
          className
        )}
        aria-label={t("语言")}
      >
        <Languages className="mr-1.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="auto">{t("跟随浏览器")}</SelectItem>
        <SelectItem value="zh-CN">简体中文</SelectItem>
        <SelectItem value="en">English</SelectItem>
      </SelectContent>
    </Select>
  );
}
