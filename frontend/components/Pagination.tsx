"use client";

import { t, useLocale } from "@/lib/i18n";
import ReactPaginate from "react-paginate";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Ellipsis,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface Props {
  totalItems: number;
  itemsPerPage: number;
  currentPage: number;
  hasMore: boolean;
  loading: boolean;
  error?: boolean;
  onPageChange: (selectedItem: { selected: number }) => void;
  onLoadMore: () => void;
  onItemsPerPageChange: (size: number) => void;
  showPagination?: boolean;
  className?: string;
}

const ITEMS_PER_PAGE_OPTIONS = [20, 50, 100, 200, 1000];

export function Pagination({
  totalItems,
  itemsPerPage,
  currentPage,
  hasMore,
  loading,
  error,
  onPageChange,
  onLoadMore,
  onItemsPerPageChange,
  className,
}: Props) {
  useLocale();
  const pageCount = Math.max(1, Math.ceil(totalItems / itemsPerPage));

  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4 py-6 flex-wrap border-t border-border/60 mt-6",
        className
      )}
    >
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-card border border-border">
          <span>{t("每页")}</span>
          <Select
            value={itemsPerPage.toString()}
            onValueChange={(value) => onItemsPerPageChange(Number(value))}
          >
            <SelectTrigger className="h-6 w-16 bg-transparent border-0 text-foreground text-xs shadow-none focus:ring-0 px-1 font-mono">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {ITEMS_PER_PAGE_OPTIONS.map((size) => (
                <SelectItem
                  key={size}
                  value={size.toString()}
                  className="text-xs font-mono"
                >
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <span className="font-mono tabular-nums text-foreground/70">
          {t("共 {0} 个文件", totalItems)}
        </span>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <ReactPaginate
          breakLabel="..."
          nextLabel={<ChevronRight className="h-4 w-4" />}
          onPageChange={onPageChange}
          pageRangeDisplayed={3}
          marginPagesDisplayed={1}
          pageCount={pageCount}
          previousLabel={<ChevronLeft className="h-4 w-4" />}
          renderOnZeroPageCount={null}
          containerClassName="flex items-center gap-1"
          pageClassName="flex items-center justify-center"
          pageLinkClassName="min-w-[34px] h-8.5 px-2 flex items-center justify-center rounded-lg text-xs font-mono text-foreground/80 hover:bg-muted transition-colors cursor-pointer"
          previousClassName="flex items-center justify-center"
          previousLinkClassName="min-w-[34px] h-8.5 px-2 flex items-center justify-center rounded-lg text-foreground/80 hover:bg-muted transition-colors cursor-pointer"
          nextClassName="flex items-center justify-center"
          nextLinkClassName="min-w-[34px] h-8.5 px-2 flex items-center justify-center rounded-lg text-foreground/80 hover:bg-muted transition-colors cursor-pointer"
          breakClassName="flex items-center justify-center"
          breakLinkClassName="min-w-[28px] h-8.5 flex items-center justify-center text-muted-foreground text-xs"
          activeLinkClassName="!bg-primary !text-primary-foreground font-semibold shadow-xs"
          disabledClassName="opacity-40 pointer-events-none"
          forcePage={currentPage}
        />

        {hasMore && (
          <Button
            onClick={onLoadMore}
            disabled={loading}
            variant="outline"
            size="sm"
            title={loading ? t("加载中") : error ? t("重试") : t("加载更多")}
            className="h-8.5 px-3 rounded-lg bg-card border-primary/30 text-primary hover:bg-primary/10 disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : error ? (
              <CircleAlert className="h-3.5 w-3.5 text-destructive" />
            ) : (
              <Ellipsis className="h-3.5 w-3.5" />
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
