"use client";

import { useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import {
  useFileDataStore,
  useFileUIStore,
  useHasAnySelection,
} from "@/stores/file";
import { ViewMode } from "@/lib/types";
import { getWorkspacePage } from "@/lib/workspace-pages";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { WorkspaceSidebar } from "@/components/WorkspaceSidebar";

const FileUploadZone = dynamic(() =>
  import("./FileUploadZone").then((m) => m.FileUploadZone)
);
const BatchOperationsBar = dynamic(() =>
  import("./batch-operations/BatchOperationsBar").then(
    (m) => m.BatchOperationsBar
  )
);
const TrashSheet = dynamic(() =>
  import("./trash/TrashSheet").then((m) => m.TrashSheet)
);
const SettingsDialog = dynamic(() =>
  import("./settings/SettingsDialog").then((m) => m.SettingsDialog)
);

export function FileWorkspace({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const page = getWorkspacePage(pathname);
  const isFilesPage = page === "files";
  const isUploadPage = page === "upload";
  const hasAnySelection = useHasAnySelection();

  const fetchNextPage = useFileDataStore((s) => s.fetchNextPage);
  const refreshActiveBucket = useFileDataStore((s) => s.refreshActiveBucket);
  const viewMode = useFileUIStore((s) => s.viewMode);

  // Keep the upload queue alive after the first visit, including on navigation.
  const [uploadVisited, setUploadVisited] = useState(isUploadPage);
  if (isUploadPage && !uploadVisited) setUploadVisited(true);

  // undefined means never opened. Both panels have work to do on close.
  const [isTrashOpen, setIsTrashOpen] = useState<boolean>();
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>();

  const isListOrGrid = [ViewMode.Grid, ViewMode.List].includes(viewMode);
  const showBatchBar = hasAnySelection && isListOrGrid;

  useEffect(() => {
    if (!isFilesPage) return;
    const { activeType, buckets } = useFileDataStore.getState();
    const load = buckets[activeType].initialized
      ? refreshActiveBucket
      : fetchNextPage;
    load().catch((error) => {
      console.error("[OtterHubPage] fetch files failed:", error);
    });
  }, [fetchNextPage, isFilesPage, refreshActiveBucket]);

  useEffect(() => {
    if (!isFilesPage) return;
    const refresh = () => {
      if (document.visibilityState === "visible" && navigator.onLine)
        void refreshActiveBucket();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refreshActiveBucket, isFilesPage]);

  return (
    <div className="relative min-h-screen bg-background text-foreground selection:bg-primary/20 selection:text-primary">
      <div className="flex min-h-screen">
        <WorkspaceSidebar
          page={page}
          onOpenTrash={() => setIsTrashOpen(true)}
          onOpenSettings={() => setIsSettingsOpen(true)}
        />

        <div className="flex flex-1 min-w-0 flex-col">
          <Header
            page={page}
            onOpenTrash={() => setIsTrashOpen(true)}
            onOpenSettings={() => setIsSettingsOpen(true)}
          />

          <main
            className={`flex-1 w-full max-w-7xl mx-auto px-4 pb-5 sm:px-6 lg:px-8 lg:pb-6 ${isFilesPage ? "pt-2" : "pt-5 lg:pt-6"}`}
          >
            {uploadVisited && (
              <div hidden={!isUploadPage}>
                <FileUploadZone active={isUploadPage} />
              </div>
            )}
            {!isUploadPage && (
              <div
                key={page}
                className={isFilesPage ? undefined : "animate-page-enter"}
              >
                {children}
              </div>
            )}
          </main>

          {isFilesPage && showBatchBar && <BatchOperationsBar />}

          <Footer />
        </div>
      </div>

      {isTrashOpen !== undefined && (
        <TrashSheet open={isTrashOpen} onOpenChange={setIsTrashOpen} />
      )}
      {isSettingsOpen !== undefined && (
        <SettingsDialog
          open={isSettingsOpen}
          onOpenChange={setIsSettingsOpen}
        />
      )}
    </div>
  );
}
