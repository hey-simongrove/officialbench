"use client";

import React from "react";
import { useDisplayCurrency } from "@/components/snapshot-provider";
import { useI18n } from "@/components/i18n/i18n-provider";
import { cn } from "@ob/contracts/utils";

export function CurrencyInlineToggle({ className }: { className?: string }) {
  const { currency, toggleCurrency, isPending } = useDisplayCurrency();
  const { dict } = useI18n();
  const t = dict.nav;

  return (
    <button
      type="button"
      onClick={toggleCurrency}
      disabled={isPending}
      title={currency === "CNY" ? t.currencyCnyTooltip : t.currencyUsdTooltip}
      aria-label={currency === "CNY" ? t.currencyCnyAria : t.currencyUsdAria}
      className={cn(
        "inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-secondary/70 hover:text-foreground cursor-pointer disabled:opacity-50",
        className
      )}
    >
      <span
        className={cn(
          currency === "CNY" && "font-semibold text-foreground"
        )}
      >
        ¥
      </span>
      <span className="opacity-35">/</span>
      <span
        className={cn(
          currency === "USD" && "font-semibold text-foreground"
        )}
      >
        $
      </span>
    </button>
  );
}
