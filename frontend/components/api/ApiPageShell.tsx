"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, BookOpen, KeyRound } from "lucide-react";
import { LanguageSelect } from "@/components/LanguageSelect";
import { ThemeToggle } from "@/components/ThemeToggle";
import { OtterLogo } from "@/components/OtterLogo";
import { t, useLocale } from "@/lib/i18n";

export function ApiPageShell({
  children,
  active,
}: {
  children: ReactNode;
  active: "docs" | "keys";
}) {
  useLocale();
  return (
    <div className="relative min-h-screen bg-background text-foreground">
      <div className="pointer-events-none fixed inset-0 z-0">
        <div className="absolute inset-0 vault-grid-pattern opacity-[0.3] dark:opacity-[0.18]" />
      </div>

      <header className="sticky top-0 z-30 border-b border-border bg-glass-bg backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 text-sm font-semibold hover:text-primary transition-colors"
          >
            <ArrowLeft className="h-4 w-4 text-muted-foreground" />
            <OtterLogo size="sm" />
            <span>OtterHub</span>
          </Link>

          <nav
            aria-label="API"
            className="order-3 sm:order-2 flex w-full sm:w-auto items-center gap-1 rounded-xl bg-muted/70 p-1 border border-border/70"
          >
            {(
              [
                {
                  id: "docs",
                  href: "/api-docs/",
                  label: t("API 调用说明"),
                  icon: BookOpen,
                },
                {
                  id: "keys",
                  href: "/api-keys/",
                  label: t("API 密钥管理"),
                  icon: KeyRound,
                },
              ] as const
            ).map((item) => (
              <Link
                key={item.id}
                href={item.href}
                aria-current={active === item.id ? "page" : undefined}
                className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-medium transition-all ${
                  active === item.id
                    ? "bg-card text-primary shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <item.icon className="h-3.5 w-3.5" />
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="order-2 sm:order-3 flex items-center gap-2">
            <LanguageSelect compact className="w-32 sm:w-36 bg-card" />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <div className="relative z-10">{children}</div>
    </div>
  );
}
