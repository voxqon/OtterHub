import { BookOpen, Files, KeyRound, Upload } from "lucide-react";

export const LIBRARY_PAGES = [
  { id: "upload", href: "/file-upload/", label: "上传文件", icon: Upload },
  { id: "files", href: "/", label: "文件列表", icon: Files },
] as const;

export const API_PAGES = [
  { id: "api-keys", href: "/api-keys/", label: "API 密钥管理", icon: KeyRound },
  { id: "api-docs", href: "/api-docs/", label: "API 调用说明", icon: BookOpen },
] as const;

export const ALL_WORKSPACE_PAGES = [...LIBRARY_PAGES, ...API_PAGES] as const;

export type WorkspacePageId = (typeof ALL_WORKSPACE_PAGES)[number]["id"];

export function getWorkspacePage(pathname: string): WorkspacePageId {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  if (normalized === "/file-upload") return "upload";
  if (normalized === "/api-keys") return "api-keys";
  if (normalized === "/api-docs") return "api-docs";
  return "files";
}
