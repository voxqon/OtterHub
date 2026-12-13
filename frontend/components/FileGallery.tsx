"use client";

import { t, useLocale } from "@/lib/i18n";
import {
  useActiveBucket,
  useActiveSelectedKeys,
  useFilteredFiles,
  useFileDataStore,
  useFileQueryStore,
  useFileUIStore,
  setPageSelection,
} from "@/stores/file";
import { FileCard } from "@/components/file-card";
import { ViewModeToggle } from "@/components/ViewModeToggle";
import { SortTypeDropdown } from "@/components/SortTypeDropdown";
import { FilterDropdown } from "@/components/FilterDropdown";
import { FileTypeTabs } from "@/components/FileTypeTabs";
import { Pagination } from "@/components/Pagination";
import { ViewMode } from "@/lib/types";
import { TAG_CONFIG, formatDate, formatFileSize } from "@/lib/utils";
import { FileItem } from "@shared/types";
import Link from "next/link";
import {
  ChevronDown,
  Loader2,
  CircleAlert,
  CheckSquare,
  Square,
  X,
  SearchX,
  RotateCcw,
  Heart,
  Upload,
  FolderOpen,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import dynamic from "next/dynamic";
import { PhotoProvider } from "react-photo-view";
import { PhotoToolbar } from "./FileImagePreview";
import { useEffect, useMemo } from "react";

const MasonryGrid = dynamic(
  () => import("./masonry/MasonryGrid").then((m) => m.MasonryGrid),
  { loading: () => <FileGallerySkeleton viewMode={ViewMode.Grid} /> }
);

function FileGallerySkeleton({ viewMode }: { viewMode: ViewMode }) {
  if (viewMode === ViewMode.List) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="flex items-center gap-4 rounded-xl border border-border bg-card/70 px-4 py-3 animate-pulse"
          >
            <div className="h-10 w-10 rounded-lg bg-muted shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-1/3 rounded bg-muted" />
              <div className="h-2.5 w-1/4 rounded bg-muted" />
            </div>
            <div className="h-8 w-16 rounded-lg bg-muted" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3 sm:gap-4">
      {Array.from({ length: 8 }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-2xl border border-border bg-card/70 overflow-hidden animate-pulse"
        >
          <div className="aspect-4/3 sm:aspect-[1.65] bg-muted" />
          <div className="p-3 space-y-2">
            <div className="h-3.5 w-3/4 rounded bg-muted" />
            <div className="h-2.5 w-1/2 rounded bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

function FileViewRenderer({
  viewMode,
  files,
}: {
  viewMode: ViewMode;
  files: FileItem[];
}) {
  useLocale();
  if (viewMode === ViewMode.Grid) {
    return (
      <div
        key="grid"
        className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3 sm:gap-4 animate-in fade-in duration-200"
      >
        {files.map((file) => (
          <FileCard key={file.name} file={file} />
        ))}
      </div>
    );
  }

  if (viewMode === ViewMode.Masonry) {
    return (
      <div
        key="masonry"
        className="w-full min-w-0 animate-in fade-in duration-200"
      >
        <MasonryGrid files={files} />
      </div>
    );
  }

  // 列表模式
  return (
    <div key="list" className="space-y-2 animate-in fade-in duration-200">
      {files.map((file) => (
        <FileCard key={file.name} file={file} listView />
      ))}
    </div>
  );
}

export function FileGallery() {
  useLocale();
  const {
    viewMode,
    itemsPerPage,
    setItemsPerPage,
    currentPage,
    setCurrentPage,
  } = useFileUIStore();
  const fetchNextPage = useFileDataStore((s) => s.fetchNextPage);
  const fetchBucket = useFileDataStore((s) => s.fetchBucket);
  const activeType = useFileDataStore((s) => s.activeType);
  const {
    searchQuery,
    filterLiked,
    filterTags,
    filterDateRange,
    setSearchQuery,
    setFilterLiked,
    setFilterTags,
    setFilterDateRange,
    resetFilters,
  } = useFileQueryStore();
  const files = useFilteredFiles();
  const resultSize = useMemo(
    () =>
      formatFileSize(
        files.reduce((sum, item) => sum + (item.metadata?.fileSize ?? 0), 0)
      ),
    [files]
  );
  const bucket = useActiveBucket();
  const activeSelectedKeys = useActiveSelectedKeys();

  // 当筛选条件变化时，重置页码到第一页
  useEffect(() => {
    if (useFileUIStore.getState().currentPage !== 0) setCurrentPage(0);
  }, [searchQuery, filterLiked, filterTags, filterDateRange, setCurrentPage]);

  useEffect(() => {
    const lastPage = Math.max(0, Math.ceil(files.length / itemsPerPage) - 1);
    if (currentPage > lastPage) setCurrentPage(lastPage);
  }, [files.length, itemsPerPage, currentPage, setCurrentPage]);

  const handlePageChange = (selectedItem: { selected: number }) => {
    setCurrentPage(selectedItem.selected);
  };

  const handleItemsPerPageChange = (size: number) => {
    setItemsPerPage(size);
  };

  const offset = currentPage * itemsPerPage;
  const currentFiles = useMemo(
    () =>
      viewMode === ViewMode.Masonry
        ? files
        : files.slice(offset, offset + itemsPerPage),
    [viewMode, files, offset, itemsPerPage]
  );

  const selectedSet = useMemo(
    () => new Set(activeSelectedKeys),
    [activeSelectedKeys]
  );
  const isPageAllSelected =
    currentFiles.length > 0 &&
    currentFiles.every((file) => selectedSet.has(file.name));

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    filterLiked ||
    filterTags.length > 0 ||
    Boolean(filterDateRange.start || filterDateRange.end);

  const togglePageSelection = () => {
    setPageSelection(
      currentFiles.map((file) => file.name),
      !isPageAllSelected
    );
  };

  const isInitialLoading =
    !bucket.initialized && !bucket.error && bucket.items.length === 0;
  const isInitialError =
    bucket.error && bucket.items.length === 0 && !bucket.loading;
  const isFilteredEmpty = bucket.initialized && files.length === 0;

  const loadLabel = bucket.loading
    ? t("加载中")
    : bucket.error
      ? t("重试")
      : t("加载更多");
  const selectLabel = isPageAllSelected ? t("取消本页全选") : t("全选当前页");

  return (
    <PhotoProvider
      maskOpacity={0.85}
      toolbarRender={(props) => <PhotoToolbar {...props} />}
    >
      {/* Toolbar */}
      <div className="mb-4 space-y-3.5">
        <FileTypeTabs />
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground sm:gap-3">
            {viewMode !== ViewMode.Masonry && currentFiles.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                title={selectLabel}
                aria-label={selectLabel}
                aria-pressed={isPageAllSelected}
                onClick={togglePageSelection}
                className="size-7 rounded-lg hover:bg-muted hover:text-foreground"
              >
                {isPageAllSelected ? (
                  <CheckSquare className="size-4 text-primary" />
                ) : (
                  <Square className="size-4" />
                )}
              </Button>
            )}
            <span
              role="status"
              className="min-w-0 truncate font-medium tabular-nums text-foreground/85"
            >
              {isInitialLoading
                ? t("加载中")
                : hasActiveFilters
                  ? t("匹配 {0} 项", files.length)
                  : bucket.hasMore
                    ? t("已加载 {0} 项", files.length)
                    : t("共 {0} 个文件", files.length)}
            </span>
            {files.length > 0 && (
              <span className="hidden border-l border-border pl-3 tabular-nums lg:inline">
                {resultSize}
              </span>
            )}
            {bucket.hasMore && files.length > 0 && (
              <Button
                onClick={fetchNextPage}
                disabled={bucket.loading}
                variant="ghost"
                size="sm"
                aria-label={loadLabel}
                className="hidden h-8 gap-1 rounded-lg text-xs text-primary hover:bg-primary/10 hover:text-primary md:inline-flex"
              >
                {loadLabel}
                <ChevronDown className="size-3.5" />
              </Button>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <Button
              variant="outline"
              size="icon"
              aria-pressed={filterLiked}
              aria-label={t("只看收藏内容")}
              title={t("只看收藏内容")}
              onClick={() => setFilterLiked(!filterLiked)}
              className="hidden size-9 rounded-xl bg-card text-muted-foreground aria-pressed:border-rose-400/40 aria-pressed:text-rose-500 min-[380px]:inline-flex"
            >
              <Heart className={filterLiked ? "fill-current" : ""} />
            </Button>
            <FilterDropdown />
            <SortTypeDropdown />
            <ViewModeToggle />
          </div>
        </div>

        {bucket.error && bucket.items.length > 0 && (
          <div
            role="alert"
            className="flex items-center gap-2 text-xs text-destructive"
          >
            <CircleAlert className="size-4" />
            {t("加载文件失败")}
            <button
              className="cursor-pointer underline"
              onClick={() => void fetchBucket(activeType, true)}
            >
              {t("刷新")}
            </button>
          </div>
        )}

        {/* Active Filter Chips */}
        {hasActiveFilters && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs animate-in fade-in slide-in-from-top-1 duration-200">
            {searchQuery.trim() && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="inline-flex max-w-full items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-foreground/80 hover:border-primary/40 cursor-pointer"
              >
                <span className="truncate">“{searchQuery.trim()}”</span>
                <X className="h-3 w-3 text-muted-foreground" />
              </button>
            )}
            {filterLiked && (
              <button
                type="button"
                onClick={() => setFilterLiked(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-rose-600 dark:text-rose-300 transition-all hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
              >
                <Heart className="h-3 w-3 fill-current" />
                <span>{t("收藏")}</span>
                <X className="h-3 w-3" />
              </button>
            )}
            {filterTags.map((tag) => {
              const cfg = TAG_CONFIG[tag];
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() =>
                    setFilterTags(filterTags.filter((item) => item !== tag))
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-foreground/80 hover:border-primary/40 transition-all hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
                >
                  <span>{cfg?.label || tag}</span>
                  <X className="h-3 w-3 text-muted-foreground" />
                </button>
              );
            })}
            {(filterDateRange.start || filterDateRange.end) && (
              <button
                type="button"
                onClick={() => setFilterDateRange({})}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-foreground/80 hover:border-primary/40 transition-all hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
              >
                <span>
                  {filterDateRange.start
                    ? formatDate(filterDateRange.start)
                    : ""}
                  {filterDateRange.start && filterDateRange.end ? " - " : ""}
                  {filterDateRange.end ? formatDate(filterDateRange.end) : ""}
                </span>
                <X className="h-3 w-3 text-muted-foreground" />
              </button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetFilters}
              className="h-6 px-2 text-xs text-muted-foreground hover:text-destructive"
            >
              {t("清除")}
            </Button>
            {bucket.hasMore && (
              <span className="text-muted-foreground">
                {t("仅筛选已加载的文件")}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Main Gallery States */}
      {isInitialLoading ? (
        <FileGallerySkeleton viewMode={viewMode} />
      ) : isInitialError ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-destructive/30 bg-destructive/5 py-14 px-6 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
            <CircleAlert className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-foreground mb-1">
            {t("加载文件失败")}
          </p>
          <p className="text-xs text-muted-foreground mb-4">
            {t("请检查网络连接或登录状态后重试")}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchNextPage()}
            className="rounded-xl gap-1.5"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t("重试")}
          </Button>
        </div>
      ) : isFilteredEmpty ? (
        bucket.hasMore ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card/50 px-5 py-14 text-center">
            <SearchX className="size-7 text-muted-foreground" />
            <p className="text-sm">
              {hasActiveFilters
                ? t("已加载的文件中没有匹配项")
                : t("本页没有可显示的文件")}
            </p>
            <div className="flex gap-2">
              {hasActiveFilters && (
                <Button variant="outline" size="sm" onClick={resetFilters}>
                  {t("清除")}
                </Button>
              )}
              <Button
                size="sm"
                disabled={bucket.loading}
                onClick={fetchNextPage}
              >
                {loadLabel}
              </Button>
            </div>
          </div>
        ) : hasActiveFilters ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/50 py-14 px-6 text-center animate-in fade-in duration-200">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <SearchX className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-foreground mb-1">
              {t("没有匹配的文件")}
            </p>
            <p className="text-xs text-muted-foreground mb-4">
              {t("尝试调整搜索关键词或筛选条件")}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={resetFilters}
              className="rounded-xl gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {t("清除")}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/50 py-16 px-6 text-center animate-in fade-in duration-200">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <FolderOpen className="h-7 w-7" />
            </div>
            <p className="text-base font-semibold text-foreground mb-1">
              {t("暂无任何文件")}
            </p>
            <p className="text-xs text-muted-foreground mb-5 max-w-sm">
              {t("支持图片、音频、视频与各类文档")}
            </p>
            <Button asChild size="sm" className="rounded-xl gap-2 px-4">
              <Link href="/file-upload/">
                <Upload className="h-3.5 w-3.5" />
                <span>{t("上传文件")}</span>
              </Link>
            </Button>
          </div>
        )
      ) : (
        <FileViewRenderer viewMode={viewMode} files={currentFiles} />
      )}

      {viewMode !== ViewMode.Masonry && files.length > 0 && (
        <Pagination
          totalItems={files.length}
          itemsPerPage={itemsPerPage}
          currentPage={currentPage}
          hasMore={bucket.hasMore}
          loading={bucket.loading}
          error={bucket.error}
          onPageChange={handlePageChange}
          onLoadMore={fetchNextPage}
          onItemsPerPageChange={handleItemsPerPageChange}
        />
      )}

      {viewMode === ViewMode.Masonry && bucket.hasMore && files.length > 0 && (
        <div className="flex justify-center py-8">
          <Button
            onClick={fetchNextPage}
            disabled={bucket.loading}
            variant="outline"
            className="rounded-xl gap-2 px-6 bg-card"
          >
            {bucket.loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
            <span>{bucket.loading ? t("加载中") : t("加载更多")}</span>
          </Button>
        </div>
      )}
    </PhotoProvider>
  );
}
