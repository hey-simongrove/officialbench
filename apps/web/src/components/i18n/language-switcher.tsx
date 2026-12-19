"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, Globe } from "lucide-react";
import { Button } from "@ob/ui/button";
import {
  LOCALES,
  LOCALE_META,
  defaultCurrencyForLocale,
  switchLocaleHref,
  type Locale,
} from "@/i18n";
import { useI18n } from "@/components/i18n/i18n-provider";
import { cn } from "@ob/contracts/utils";

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { locale, dict } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const handleSelect = async (target: Locale) => {
    setOpen(false);
    if (target === locale) return;
    const search = typeof window !== "undefined" ? window.location.search : "";
    const hash = typeof window !== "undefined" ? window.location.hash : "";
    const nextHref = `${switchLocaleHref(pathname, search, target)}${hash}`;
    await fetch("/api/public/currency", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ currency: defaultCurrencyForLocale(target) }),
    }).catch(() => {});
    router.push(nextHref);
  };

  if (compact) {
    return (
      <div className="flex flex-wrap gap-1.5">
        {LOCALES.map((code) => {
          const meta = LOCALE_META[code];
          const active = code === locale;
          return (
            <button
              key={code}
              type="button"
              onClick={() => handleSelect(code)}
              className={cn(
                "rounded-md border px-2.5 py-1 text-xs transition-colors cursor-pointer",
                active
                  ? "border-indigo-500/50 bg-indigo-500/10 font-medium text-foreground"
                  : "border-border bg-background text-muted-foreground hover:text-foreground"
              )}
            >
              {meta.label}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div ref={rootRef} className="relative">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="gap-1.5 px-2 text-muted-foreground hover:text-foreground"
        onClick={() => setOpen((v) => !v)}
        aria-label={`${dict.nav.languageAria} (${LOCALE_META[locale].label})`}
        aria-expanded={open}
        aria-haspopup="menu"
        title={LOCALE_META[locale].label}
      >
        <Globe aria-hidden className="h-3.5 w-3.5" />
        <span>{locale.startsWith("zh-") ? "CN" : locale.toUpperCase()}</span>
      </Button>

      {open && (
        <div
          role="menu"
          aria-label={dict.nav.languageAria}
          className="absolute right-0 top-full mt-1.5 w-44 rounded-xl border border-border bg-popover p-1.5 shadow-lg z-50"
        >
          {LOCALES.map((code) => {
            const meta = LOCALE_META[code];
            const active = code === locale;
            return (
              <button
                key={code}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => handleSelect(code)}
                className={cn(
                  "flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[13px] transition-colors cursor-pointer",
                  active
                    ? "font-medium text-foreground bg-secondary/60"
                    : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground"
                )}
              >
                <span>{meta.label}</span>
                {active && <Check className="h-3.5 w-3.5 shrink-0 text-foreground" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
