import type { ReactNode } from "react";
import { FileWorkspace } from "@/components/FileWorkspace";

export default function LibraryLayout({ children }: { children: ReactNode }) {
  return <FileWorkspace>{children}</FileWorkspace>;
}
