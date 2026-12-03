"use client";

import { useEffect, useState } from "react";
import { FileUploadZone } from "@/components/FileUploadZone";
import { FileGallery } from "@/components/FileGallery";
import { BatchOperationsBar } from "@/components/batch-operations/BatchOperationsBar";
import { EmptyState } from "@/components/EmptyState";
import {
  useActiveItems,
  useActiveBucket,
  useFileDataStore,
  useFileUIStore,
  useHasAnySelection,
} from "@/stores/file";
import { ViewMode } from "@/lib/types";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { WorkspaceSidebar } from "@/components/WorkspaceSidebar";
import { TrashSheet } from "@/components/trash/TrashSheet";
import { SettingsDialog } from "@/components/settings/SettingsDialog";

export default function OtterHubPage() {
  const activeItems = useActiveItems();
  const bucket = useActiveBucket();
  const hasAnySelection = useHasAnySelection();

  const { fetchNextPage, refreshActiveBucket } = useFileDataStore();
  const { viewMode } = useFileUIStore();

  const [isTrashOpen, setIsTrashOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const isListOrGrid = [ViewMode.Grid, ViewMode.List].includes(viewMode);
  const showBatchBar = hasAnySelection && isListOrGrid;

  const isEmpty =
    activeItems.length === 0 &&
    bucket.initialized &&
    !bucket.loading &&
    !bucket.error &&
    !bucket.hasMore;

  useEffect(() => {
    fetchNextPage().catch((error) => {
      console.error("[OtterHubPage] fetch files failed:", error);
    });
  }, [fetchNextPage]);

  useEffect(() => {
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
  }, [refreshActiveBucket]);

  return (
    <div className="relative min-h-screen bg-background text-foreground selection:bg-primary/20 selection:text-primary">
      {/* Subtle architectural riverstone grid + top tidepool tint */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="absolute inset-0 vault-grid-pattern opacity-[0.35] dark:opacity-[0.22]" />
        <div className="absolute inset-x-0 top-0 h-72 bg-linear-to-b from-primary/[0.06] via-transparent to-transparent" />
      </div>

      <div className="relative z-10 flex min-h-screen">
        <WorkspaceSidebar
          onOpenTrash={() => setIsTrashOpen(true)}
          onOpenSettings={() => setIsSettingsOpen(true)}
        />

        <div className="flex flex-1 min-w-0 flex-col">
          <Header
            onOpenTrash={() => setIsTrashOpen(true)}
            onOpenSettings={() => setIsSettingsOpen(true)}
          />

          <main className="flex-1 w-full max-w-7xl mx-auto px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
            <FileUploadZone />

            {isEmpty ? <EmptyState /> : <FileGallery />}
          </main>

          {showBatchBar && <BatchOperationsBar />}

          <Footer />
        </div>
      </div>

      <TrashSheet open={isTrashOpen} onOpenChange={setIsTrashOpen} />
      <SettingsDialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen} />
    </div>
  );
}
