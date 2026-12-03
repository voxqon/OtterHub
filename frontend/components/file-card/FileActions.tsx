"use client";

import { t, useLocale } from "@/lib/i18n";
import {
  MoreVertical,
  Download,
  Trash2,
  Heart,
  Eye,
  Edit,
  Info,
  Link,
  Share2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

interface FileActionsProps {
  onDownload: () => void;
  onDelete: () => void;
  onView: () => void;
  onEdit: () => void;
  onToggleLike: () => void;
  onCopyLink: () => void;
  onShowDetail: () => void;
  onShare: () => void;
  isLiked: boolean;
  overlay?: boolean;
}

export function FileActions({
  onDownload,
  onDelete,
  onView,
  onEdit,
  onToggleLike,
  onCopyLink,
  onShowDetail,
  onShare,
  isLiked,
  overlay = false,
}: FileActionsProps) {
  useLocale();

  const btnClass = overlay
    ? "h-8 w-8 rounded-lg bg-black/55 text-white hover:bg-black/75 hover:text-white backdrop-blur-md border border-white/15 shadow-xs"
    : "h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted";

  return (
    <div className="flex items-center gap-1">
      {/* 收藏按钮 */}
      <Button
        variant="ghost"
        size="icon"
        title={t("收藏")}
        aria-label={t("收藏")}
        className={cn(
          btnClass,
          isLiked
            ? "opacity-100"
            : "opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
        )}
        onClick={(e) => {
          e.stopPropagation();
          onToggleLike();
        }}
      >
        <Heart
          className={cn(
            "h-4 w-4 transition-colors",
            isLiked && "text-rose-500 fill-rose-500"
          )}
        />
      </Button>

      {/* 下拉菜单 */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            title={t("更多操作")}
            aria-label={t("更多操作")}
            className={cn(
              btnClass,
              overlay &&
                "opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 transition-opacity"
            )}
            onClick={(e) => e.stopPropagation()}
          >
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-44 rounded-xl bg-popover border-border shadow-xl"
        >
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onView();
            }}
          >
            <Eye className="h-4 w-4 mr-2 text-muted-foreground" />
            {t("查看")}
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onShare();
            }}
          >
            <Share2 className="h-4 w-4 mr-2 text-muted-foreground" />
            {t("分享")}
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onCopyLink();
            }}
          >
            <Link className="h-4 w-4 mr-2 text-muted-foreground" />
            {t("复制链接")}
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onEdit();
            }}
          >
            <Edit className="h-4 w-4 mr-2 text-muted-foreground" />
            {t("编辑")}
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onDownload();
            }}
          >
            <Download className="h-4 w-4 mr-2 text-muted-foreground" />
            {t("下载")}
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onShowDetail();
            }}
          >
            <Info className="h-4 w-4 mr-2 text-muted-foreground" />
            {t("详情")}
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="text-destructive focus:text-destructive focus:bg-destructive/10"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            {t("删除")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
