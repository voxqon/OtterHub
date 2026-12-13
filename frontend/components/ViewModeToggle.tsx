"use client";

import { Grid3x3, LayoutTemplate, List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFileDataStore } from "@/stores/file";
import { useFileUIStore } from "@/stores/file";
import { cn } from "@/lib/utils";
import { ViewMode } from "@/lib/types";
import { FileType } from "@shared/types";

export function ViewModeToggle() {
  const viewMode = useFileUIStore((s) => s.viewMode);
  const setViewMode = useFileUIStore((s) => s.setViewMode);
  const activeType = useFileDataStore((state) => state.activeType);

  return (
    <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-card border border-border shadow-2xs max-sm:[&>button]:w-7 max-sm:[&>button]:px-0">
      {activeType === FileType.Image && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setViewMode(ViewMode.Masonry)}
          aria-label="Masonry"
          aria-pressed={viewMode === ViewMode.Masonry}
          className={cn(
            "h-7.5 px-2.5 rounded-lg transition-all duration-200",
            viewMode === ViewMode.Masonry
              ? "bg-primary text-primary-foreground shadow-2xs hover:bg-primary/90 hover:text-primary-foreground"
              : "text-muted-foreground hover:text-foreground hover:bg-muted"
          )}
        >
          <LayoutTemplate className="h-3.5 w-3.5" />
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setViewMode(ViewMode.Grid)}
        aria-label="Grid"
        aria-pressed={viewMode === ViewMode.Grid}
        className={cn(
          "h-7.5 px-2.5 rounded-lg transition-all duration-200",
          viewMode === ViewMode.Grid
            ? "bg-primary text-primary-foreground shadow-2xs hover:bg-primary/90 hover:text-primary-foreground"
            : "text-muted-foreground hover:text-foreground hover:bg-muted"
        )}
      >
        <Grid3x3 className="h-3.5 w-3.5" />
      </Button>

      <Button
        variant="ghost"
        size="sm"
        onClick={() => setViewMode(ViewMode.List)}
        aria-label="List"
        aria-pressed={viewMode === ViewMode.List}
        className={cn(
          "h-7.5 px-2.5 rounded-lg transition-all duration-200",
          viewMode === ViewMode.List
            ? "bg-primary text-primary-foreground shadow-2xs hover:bg-primary/90 hover:text-primary-foreground"
            : "text-muted-foreground hover:text-foreground hover:bg-muted"
        )}
      >
        <List className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
