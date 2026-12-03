"use client";

import { t, useLocale } from "@/lib/i18n";
import { AlertTriangle } from "lucide-react";

export function NsfwSign() {
  useLocale();
  return (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none p-3">
      <div className="flex flex-col items-center gap-1 bg-background/85 backdrop-blur-md px-3.5 py-2.5 rounded-xl border border-amber-500/30 shadow-md text-center">
        <AlertTriangle className="h-5 w-5 text-amber-500" />
        <span className="text-xs font-semibold text-amber-600 dark:text-amber-300">
          {t("敏感内容")}
        </span>
        <span className="text-[10px] text-muted-foreground">
          {t("安全模式已开启")}
        </span>
      </div>
    </div>
  );
}
