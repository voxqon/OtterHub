"use client";

import { t, useLocale } from "@/lib/i18n";
import { UploadCloud } from "lucide-react";
import { OtterLogo } from "./OtterLogo";
import { Button } from "./ui/button";
import { triggerUploadPicker } from "./header";

export function EmptyState() {
  useLocale();
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/50 py-16 px-6 text-center">
      <OtterLogo size="lg" className="mb-5 shadow-lg shadow-primary/15" />

      <h3 className="text-lg font-bold text-foreground mb-1.5 tracking-tight">
        {t("暂无任何文件")}
      </h3>
      <p className="text-muted-foreground max-w-sm mb-6 text-sm leading-relaxed">
        {t(
          "将文件拖放到上方的上传区域，或直接点击浏览，开启你的个人资源知识库。"
        )}
      </p>

      <Button
        onClick={triggerUploadPicker}
        className="rounded-xl gap-2 px-5 shadow-sm"
      >
        <UploadCloud className="h-4 w-4" />
        <span>{t("上传文件")}</span>
      </Button>

      <p className="mt-4 text-xs text-muted-foreground/80">
        {t("支持图片、音频、视频与各类文档")}
      </p>
    </div>
  );
}
