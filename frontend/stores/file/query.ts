import { create } from "zustand";
import { persist } from "zustand/middleware";
import { SortType, SortOrder } from "@/lib/types";
import { useMemo } from "react";
import { useActiveItems } from "./data";
import { storeKey } from "..";
import { FileTag, type FileItem } from "@shared/types";

interface FileQueryState {
  searchQuery: string;
  filterLiked: boolean;
  filterTags: FileTag[];
  filterDateRange: { start?: number; end?: number };
  sortType: SortType;
  sortOrder: SortOrder;

  // Actions
  setSearchQuery: (query: string) => void;
  setFilterLiked: (liked: boolean) => void;
  setFilterTags: (tags: FileTag[]) => void;
  setFilterDateRange: (range: { start?: number; end?: number }) => void;
  setSortType: (type: SortType) => void;
  setSortOrder: (order: SortOrder) => void;
  resetFilters: () => void;
}

export const useFileQueryStore = create<FileQueryState>()(
  persist(
    (set) => ({
      searchQuery: "",
      filterLiked: false,
      filterTags: [],
      filterDateRange: {},
      sortType: SortType.UploadedAt,
      sortOrder: SortOrder.Desc,

      setSearchQuery: (query) => set({ searchQuery: query }),

      setFilterLiked: (liked) => set({ filterLiked: liked }),

      setFilterTags: (tags) => set({ filterTags: tags }),

      setFilterDateRange: (range) => set({ filterDateRange: range }),

      setSortType: (type) => {
        set({ sortType: type });
      },

      setSortOrder: (order) => {
        set({ sortOrder: order });
      },

      resetFilters: () =>
        set({
          filterLiked: false,
          filterTags: [],
          filterDateRange: {},
          searchQuery: "",
        }),
    }),
    {
      name: storeKey.FileQuery,
      partialize: (state) => ({
        sortType: state.sortType,
        sortOrder: state.sortOrder,
      }),
    }
  )
);

export const useAvailableTags = () => {
  const items = useActiveItems();
  return useMemo(() => {
    const tags = new Set<FileTag>();
    items.forEach((item) => {
      if (item.metadata?.tags) {
        item.metadata.tags.forEach((tag) => tags.add(tag));
      }
    });
    return Array.from(tags).sort();
  }, [items]);
};

const normalize = (text: string) => text.normalize("NFKC").toLowerCase();
const searchIndex = new WeakMap<FileItem, { text: string; key: string }>();
const nameOrder = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

// File edits replace the item, so stale search text can be garbage-collected.
function matches(item: FileItem, words: string[]) {
  let index = searchIndex.get(item);
  if (!index) {
    const meta = item.metadata;
    const tags = meta?.tags ?? [];
    const text = [
      meta?.fileName || item.name,
      meta?.originalFileName,
      meta?.desc,
      ...tags,
      tags.includes(FileTag.Private) ? "私有" : "",
      tags.includes(FileTag.NSFW) ? "敏感" : "",
    ].join("\n");
    index = { text: normalize(text), key: normalize(item.name) };
    searchIndex.set(item, index);
  }
  return words.every(
    (word) =>
      index.text.includes(word) ||
      (word.length >= 3 && index.key.includes(word))
  );
}

export function sortFiles(
  items: FileItem[],
  sortType: SortType,
  sortOrder: SortOrder
) {
  const direction = sortOrder === SortOrder.Asc ? 1 : -1;
  return items.slice().sort((a, b) => {
    if (sortType === SortType.Name) {
      return (
        direction *
        nameOrder.compare(
          a.metadata?.fileName ?? a.name,
          b.metadata?.fileName ?? b.name
        )
      );
    }
    const field = sortType === SortType.FileSize ? "fileSize" : "uploadedAt";
    return (
      direction * ((a.metadata?.[field] ?? 0) - (b.metadata?.[field] ?? 0))
    );
  });
}

type Filters = Pick<
  FileQueryState,
  "searchQuery" | "filterLiked" | "filterTags" | "filterDateRange"
>;

export function filterFiles(
  items: FileItem[],
  { searchQuery, filterLiked, filterTags, filterDateRange }: Filters
) {
  const query = normalize(searchQuery).trim();
  const words = query ? query.split(/\s+/) : [];
  const { start, end } = filterDateRange;
  if (
    !words.length &&
    !filterLiked &&
    !filterTags.length &&
    start == null &&
    end == null
  )
    return items;
  return items.filter((item) => {
    const meta = item.metadata;
    if (filterLiked && !meta?.liked) return false;
    if (start != null && (meta?.uploadedAt ?? 0) < start) return false;
    if (end != null && (meta?.uploadedAt ?? 0) > end) return false;
    if (
      filterTags.length &&
      !filterTags.every((tag) => meta?.tags?.includes(tag))
    )
      return false;
    return !words.length || matches(item, words);
  });
}

export const useFilteredFiles = () => {
  const {
    searchQuery,
    filterLiked,
    filterTags,
    filterDateRange,
    sortType,
    sortOrder,
  } = useFileQueryStore();
  const items = useActiveItems();
  const sorted = useMemo(
    () => sortFiles(items, sortType, sortOrder),
    [items, sortType, sortOrder]
  );
  return useMemo(
    () =>
      filterFiles(sorted, {
        searchQuery,
        filterLiked,
        filterTags,
        filterDateRange,
      }),
    [sorted, searchQuery, filterLiked, filterTags, filterDateRange]
  );
};
