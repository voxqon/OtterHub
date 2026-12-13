import { create } from "zustand";
import { persist } from "zustand/middleware";
import { ListFilesRequest, ViewMode } from "@/lib/types";
import { getFileList } from "@/lib/api";
import { getFileTypeFromKey } from "@/lib/utils/file";
import { useFileUIStore } from "./ui";
import {
  FileItem,
  FileMetadata,
  trashPrefix,
  FileType,
  TRASH_EXPIRATION_TTL,
} from "@shared/types";
import { storeKey } from "..";

type FileBucket = {
  items: FileItem[];
  cursor?: string;
  hasMore: boolean;
  loading: boolean;
  error: boolean;
  initialized: boolean;
  lastSyncedAt: number;
  refreshDelay: number;
  scanned: number;
};
export type FileFilter = FileType | "all";
const MIN_REFRESH_DELAY = 15_000;
const MAX_REFRESH_DELAY = 60_000;

const belongsTo = (name: string, type: FileFilter) =>
  type === "all"
    ? !name.startsWith(trashPrefix)
    : getFileTypeFromKey(name) === type;

const recentChanges = new Map<string, { item: FileItem | null; at: number }>();
function pruneChanges(now: number) {
  for (const [key, change] of recentChanges) {
    if (now - change.at <= 65_000) break;
    recentChanges.delete(key);
  }
}
const rememberChange = (name: string, item: FileItem | null) => {
  const at = Date.now();
  pruneChanges(at);
  // Move repeated edits to the back so expiry only walks the stale prefix.
  recentChanges.delete(name);
  recentChanges.set(name, { item, at });
};

function reconcilePage(
  previous: FileItem[],
  keys: FileItem[],
  type: FileFilter,
  append: boolean
) {
  pruneChanges(Date.now());
  const merged = new Map<string, FileItem>();
  if (append) for (const item of previous) merged.set(item.name, item);
  for (const item of keys) {
    if (belongsTo(item.name, type)) merged.set(item.name, item);
  }
  for (const [name, change] of recentChanges) {
    if (!belongsTo(name, type)) continue;
    if (change.item) merged.set(name, change.item);
    else merged.delete(name);
  }
  const items = [...merged.values()];
  let unchanged = items.length === previous.length;
  for (let i = 0; i < items.length; i++) {
    const prev = previous[i];
    if (items[i] === prev) continue;
    if (
      prev?.name === items[i].name &&
      prev.expiration === items[i].expiration &&
      JSON.stringify(prev.metadata) === JSON.stringify(items[i].metadata)
    ) {
      items[i] = prev;
    } else unchanged = false;
  }
  return unchanged ? previous : items;
}

/**
 * 按文件名合并本地和服务端文件列表
 */
function mergeByName(local: FileItem[], remote: FileItem[]): FileItem[] {
  const map = new Map<string, FileItem>();
  for (const item of local) map.set(item.name, item);
  for (const item of remote) map.set(item.name, item);
  return Array.from(map.values());
}

interface FileDataState {
  activeType: FileFilter;
  buckets: Record<FileFilter, FileBucket>;

  // actions
  setActiveType: (type: FileFilter) => Promise<void>;
  fetchNextPage: () => Promise<void>;
  fetchBucket: (type: FileFilter, refresh?: boolean) => Promise<void>;
  refreshActiveBucket: () => Promise<void>;

  addFileLocal: (file: FileItem, fileType: FileType) => void;
  deleteFilesLocal: (names: string[]) => void;
  deleteFilesLocalByType: (names: string[], type: FileType) => void;
  moveToTrashLocal: (file: FileItem) => Promise<void>;
  restoreFromTrashLocal: (file: FileItem) => Promise<void>;
  updateFileMetadata: (name: string, metadata: FileMetadata) => void;
}

const emptyBucket = (): FileBucket => ({
  items: [],
  cursor: undefined,
  hasMore: true,
  loading: false,
  error: false,
  initialized: false,
  lastSyncedAt: 0,
  refreshDelay: MIN_REFRESH_DELAY,
  scanned: 0,
});

export const useFileDataStore = create<FileDataState>()(
  persist(
    (set, get) => ({
      activeType: "all",
      buckets: {
        all: emptyBucket(),
        [FileType.Image]: emptyBucket(),
        [FileType.Audio]: emptyBucket(),
        [FileType.Video]: emptyBucket(),
        [FileType.Document]: emptyBucket(),
        [FileType.Trash]: emptyBucket(),
      },

      setActiveType: async (type) => {
        const { activeType } = get();
        const { viewMode } = useFileUIStore.getState();
        if (
          activeType === FileType.Image &&
          type !== FileType.Image &&
          viewMode === ViewMode.Masonry
        ) {
          useFileUIStore.setState({ viewMode: ViewMode.Grid });
        }
        set({ activeType: type });
        if (type !== activeType) useFileUIStore.getState().setCurrentPage(0);

        const { buckets } = get();
        const bucket = buckets[type];
        const { all } = buckets;
        // A complete, fresh library is already an index for every active type.
        // A partial page is never authoritative, even if it has no matches.
        if (
          type !== "all" &&
          type !== FileType.Trash &&
          !bucket.initialized &&
          !bucket.loading &&
          all.initialized &&
          !all.hasMore &&
          !all.loading &&
          !all.error &&
          Date.now() - all.lastSyncedAt < all.refreshDelay
        ) {
          const items = all.items.filter((item) => belongsTo(item.name, type));
          set({
            buckets: {
              ...buckets,
              [type]: {
                ...emptyBucket(),
                items,
                scanned: items.length,
                initialized: true,
                hasMore: false,
                lastSyncedAt: all.lastSyncedAt,
              },
            },
          });
          return;
        }
        if (!bucket.initialized) {
          await get().fetchNextPage();
        } else {
          await get().refreshActiveBucket();
        }
      },

      fetchNextPage: async () => {
        const { activeType } = get();
        await get().fetchBucket(activeType);
      },

      refreshActiveBucket: async () => {
        const { activeType, buckets } = get();
        const bucket = buckets[activeType];
        if (
          !bucket.error &&
          Date.now() - bucket.lastSyncedAt < bucket.refreshDelay
        )
          return;
        await get().fetchBucket(activeType, true);
      },

      fetchBucket: async (type, refresh = false) => {
        const { buckets } = get();
        const bucket = buckets[type];

        if (bucket.loading || (!refresh && !bucket.hasMore)) return;

        set((state) => ({
          buckets: {
            ...state.buckets,
            [type]: { ...bucket, loading: true, error: false },
          },
        }));

        try {
          const { itemsPerPage } = useFileUIStore.getState();
          const params: ListFilesRequest = {
            view: "library",
            ...(type !== "all" && { fileType: type }),
            limit: (refresh
              ? Math.min(
                  1000,
                  Math.max(itemsPerPage, bucket.scanned, bucket.items.length)
                )
              : itemsPerPage
            ).toString(),
          };
          if (!refresh && bucket.cursor) params.cursor = bucket.cursor;

          const data = await getFileList(params);
          if (
            !data.list_complete &&
            (!data.cursor || data.cursor === params.cursor)
          )
            throw new Error("File list cursor did not advance");

          set((state) => {
            const prev = state.buckets[type];
            const scanned = data.scanned ?? data.keys.length;
            const preserveTail =
              refresh && !data.list_complete && bucket.scanned > scanned;
            const items = reconcilePage(
              prev.items,
              data.keys,
              type,
              (!refresh && bucket.initialized) || preserveTail
            );
            const unchanged =
              refresh &&
              prev.initialized &&
              prev.items === items &&
              prev.hasMore === !data.list_complete;
            return {
              buckets: {
                ...state.buckets,
                [type]: {
                  items,
                  scanned: preserveTail
                    ? prev.scanned
                    : (refresh ? 0 : prev.scanned) + scanned,
                  refreshDelay: unchanged
                    ? Math.min(MAX_REFRESH_DELAY, prev.refreshDelay * 2)
                    : MIN_REFRESH_DELAY,
                  cursor: preserveTail ? prev.cursor : data.cursor,
                  hasMore: preserveTail ? prev.hasMore : !data.list_complete,
                  loading: false,
                  error: false,
                  initialized: true,
                  lastSyncedAt: Date.now(),
                },
              },
            };
          });
        } catch (error) {
          console.error(`Failed to fetch bucket ${type}:`, error);
          set((state) => ({
            buckets: {
              ...state.buckets,
              [type]: { ...state.buckets[type], loading: false, error: true },
            },
          }));
        }
      },

      addFileLocal: (file, fileType) => {
        rememberChange(file.name, file);
        set((state) => ({
          buckets: {
            ...state.buckets,
            [fileType]: {
              ...state.buckets[fileType],
              items: mergeByName(state.buckets[fileType].items, [file]),
            },
            ...(fileType !== FileType.Trash && {
              all: {
                ...state.buckets.all,
                items: mergeByName(state.buckets.all.items, [file]),
              },
            }),
          },
        }));
      },

      moveToTrashLocal: async (file: FileItem) => {
        const fileType = getFileTypeFromKey(file.name);
        get().deleteFilesLocalByType([file.name], fileType);
        get().addFileLocal(
          {
            ...file,
            name: trashPrefix + file.name,
            expiration: Math.floor(Date.now() / 1000) + TRASH_EXPIRATION_TTL,
          },
          FileType.Trash
        );
      },

      restoreFromTrashLocal: async (file: FileItem) => {
        const originalKey = file.name.startsWith(trashPrefix)
          ? file.name.slice(trashPrefix.length)
          : file.name;
        const originalType = getFileTypeFromKey(originalKey);
        get().deleteFilesLocalByType([file.name], FileType.Trash);
        const { expiration: _expiration, ...restored } = file;
        get().addFileLocal({ ...restored, name: originalKey }, originalType);
      },

      deleteFilesLocal: (names: string[]) =>
        set((state) => {
          const removed = new Set(names);
          names.forEach((name) => rememberChange(name, null));
          // 1. 更新 buckets
          const newBuckets = Object.entries(state.buckets).reduce(
            (acc, [type, bucket]) => {
              acc[type as FileFilter] = {
                ...bucket,
                items: bucket.items.filter((item) => !removed.has(item.name)),
              };
              return acc;
            },
            {} as Record<FileFilter, FileBucket>
          );

          // 2. 同步清理 selection
          const { selectedKeys } = useFileUIStore.getState();
          const newSelectedKeys = Object.entries(selectedKeys).reduce(
            (acc, [type, keys]) => {
              acc[type as FileType] = keys.filter((key) => !removed.has(key));
              return acc;
            },
            {} as Record<FileType, string[]>
          );
          useFileUIStore.setState({ selectedKeys: newSelectedKeys });

          return { buckets: newBuckets };
        }),

      deleteFilesLocalByType: (names: string[], type: FileType) =>
        set((state) => {
          const removed = new Set(names);
          names.forEach((name) => rememberChange(name, null));
          // 1. 更新指定类型的 bucket
          const newBuckets = {
            ...state.buckets,
            [type]: {
              ...state.buckets[type],
              items: state.buckets[type].items.filter(
                (item) => !removed.has(item.name)
              ),
            },
            ...(type !== FileType.Trash && {
              all: {
                ...state.buckets.all,
                items: state.buckets.all.items.filter(
                  (item) => !removed.has(item.name)
                ),
              },
            }),
          };

          // 2. 同步清理该类型的 selection
          const { selectedKeys } = useFileUIStore.getState();
          const currentSelection = selectedKeys[type] || [];
          const newSelectedKeys = {
            ...selectedKeys,
            [type]: currentSelection.filter((key) => !removed.has(key)),
          };
          useFileUIStore.setState({ selectedKeys: newSelectedKeys });

          return { buckets: newBuckets };
        }),

      updateFileMetadata: (name, metadata) =>
        set((state) => {
          const newBuckets = Object.entries(state.buckets).reduce(
            (acc, [type, bucket]) => {
              acc[type as FileFilter] = {
                ...bucket,
                items: bucket.items.map((item) => {
                  if (item.name !== name) return item;
                  const updated = { ...item, metadata };
                  rememberChange(name, updated);
                  return updated;
                }),
              };
              return acc;
            },
            {} as Record<FileFilter, FileBucket>
          );
          return { buckets: newBuckets };
        }),
    }),
    {
      name: storeKey.FileData,
      partialize: (state) => ({
        activeType: state.activeType,
      }),
    }
  )
);

export const useActiveBucket = () =>
  useFileDataStore((s) => s.buckets[s.activeType]);

export const useActiveItems = () =>
  useFileDataStore((s) => s.buckets[s.activeType].items);

export const useBucketItems = (type: FileType) =>
  useFileDataStore((s) => s.buckets[type].items);

/** 获取所有 buckets（用于跨类型操作） */
export const useFileBuckets = () => useFileDataStore((s) => s.buckets);
