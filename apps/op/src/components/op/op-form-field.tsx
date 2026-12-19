"use client";

import React from "react";
import { cn } from "@ob/contracts/utils";

export const OP_SELECT_CLASS =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export const OP_TEXTAREA_CLASS =
  "flex min-h-[84px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export function publicWebUrl(path = "/"): string {
  const base = (process.env.NEXT_PUBLIC_WEB_URL || "").replace(/\/$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${cleanPath}`;
}

export function OpSwitch({
  label,
  checked,
  disabled,
  ariaLabel,
  onToggle,
  compact,
}: {
  label?: string;
  checked: boolean;
  disabled?: boolean;
  ariaLabel: string;
  onToggle: () => void;
  compact?: boolean;
}) {
  return (
    <label
      className={cn(
        "inline-flex items-center gap-2 text-xs select-none",
        compact
          ? "h-6"
          : "rounded-md border border-border bg-card px-2.5 h-8",
        disabled ? "opacity-60 cursor-wait" : "cursor-pointer"
      )}
    >
      {label && <span className="text-muted-foreground">{label}</span>}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={onToggle}
        className={cn(
          "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          disabled ? "cursor-wait" : "cursor-pointer",
          checked ? "bg-emerald-600" : "bg-muted-foreground/30"
        )}
      >
        <span
          className={cn(
            "pointer-events-none block h-3 w-3 rounded-full bg-white shadow-sm transition-transform",
            checked ? "translate-x-3.5" : "translate-x-0.5"
          )}
        />
      </button>
    </label>
  );
}

export function OpField({
  id,
  label,
  required,
  hint,
  error,
  className,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label
        htmlFor={id}
        className="block text-xs font-medium text-foreground"
      >
        {label}
        {required && (
          <span className="ml-0.5 text-rose-600 dark:text-rose-400">*</span>
        )}
      </label>
      {children}
      {hint && !error && (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p className="text-[11px] leading-relaxed text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}
    </div>
  );
}
