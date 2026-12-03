"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { FileUploadZone } from "@/components/FileUploadZone";
import { BatchOperationsBar } from "@/components/batch-operations/BatchOperationsBar";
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
import { TrashSheet } from "@/components/trash/TrashSheet";
import { SettingsDialog } from "@/components/settings/SettingsDialog";

export function FileWorkspace({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const page = getWorkspacePage(pathname);
  const isFilesPage = page === "files";
  const isUploadPage = page === "upload";
  const hasAnySelection = useHasAnySelection();

  const { fetchNextPage, refreshActiveBucket } = useFileDataStore();
  const { viewMode } = useFileUIStore();

  const [isTrashOpen, setIsTrashOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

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
      {/* Subtle architectural riverstone grid + top tidepool tint */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="absolute inset-0 vault-grid-pattern opacity-[0.35] dark:opacity-[0.22]" />
        <div className="absolute inset-x-0 top-0 h-72 bg-linear-to-b from-primary/[0.06] via-transparent to-transparent" />
      </div>

      <div className="relative z-10 flex min-h-screen">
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

          <main className="flex-1 w-full max-w-7xl mx-auto px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
            <div
              hidden={!isUploadPage}
              className={isUploadPage ? "animate-page-enter" : undefined}
            >
              <FileUploadZone active={isUploadPage} />
            </div>
            {!isUploadPage && (
              <div key={page} className="animate-page-enter">
                {children}
              </div>
            )}
          </main>

          {isFilesPage && showBatchBar && <BatchOperationsBar />}

          <Footer />
        </div>
      </div>

      <TrashSheet open={isTrashOpen} onOpenChange={setIsTrashOpen} />
      <SettingsDialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen} />
    </div>
  );
}
