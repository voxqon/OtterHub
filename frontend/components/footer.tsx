"use client";

import { Github } from "lucide-react";

export function Footer() {
  return (
    <footer className="border-t border-border/60 py-5 px-4 text-xs text-muted-foreground">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-6 gap-y-2">
        <a
          href="https://github.com/voxqon/OtterHub.git"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
        >
          <Github className="h-4 w-4" />
          <span className="font-medium">OtterHub</span>
        </a>
      </div>
    </footer>
  );
}
