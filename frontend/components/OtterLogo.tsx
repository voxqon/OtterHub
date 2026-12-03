"use client";

import { cn } from "@/lib/utils";

interface OtterLogoProps {
  size?: "sm" | "md" | "lg";
  className?: string;
}

/** OtterHub geometric riverstone & otter emblem */
export function OtterLogo({ size = "md", className }: OtterLogoProps) {
  const boxSizes = {
    sm: "h-8 w-8 rounded-lg",
    md: "h-9 w-9 rounded-xl",
    lg: "h-16 w-16 rounded-2xl",
  };

  const iconSizes = {
    sm: "h-5 w-5",
    md: "h-5 w-5",
    lg: "h-9 w-9",
  };

  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center bg-primary text-primary-foreground shadow-sm shadow-primary/20 ring-1 ring-inset ring-white/20 select-none",
        boxSizes[size],
        className
      )}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={iconSizes[size]}
      >
        {/* Minimalist river-otter face & tidepool wave emblem */}
        <path
          d="M7.5 11.2C7.5 7.9 10.6 5.5 16 5.5C21.4 5.5 24.5 7.9 24.5 11.2C24.5 12.1 24.3 13 23.9 13.8C25.2 14.9 26 16.5 26 18.4C26 22.8 21.8 26 16 26C10.2 26 6 22.8 6 18.4C6 16.5 6.8 14.9 8.1 13.8C7.7 13 7.5 12.1 7.5 11.2Z"
          fill="currentColor"
          fillOpacity="0.18"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        {/* Ears */}
        <circle cx="8.5" cy="9.2" r="2.1" fill="currentColor" />
        <circle cx="23.5" cy="9.2" r="2.1" fill="currentColor" />
        {/* Eyes */}
        <circle cx="12.2" cy="14.2" r="1.35" fill="currentColor" />
        <circle cx="19.8" cy="14.2" r="1.35" fill="currentColor" />
        {/* Nose & snout */}
        <ellipse cx="16" cy="17.2" rx="2.3" ry="1.6" fill="currentColor" />
        <path
          d="M13.2 20.4C14.1 21.3 15.1 21.5 16 20.6C16.9 21.5 17.9 21.3 18.8 20.4"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
