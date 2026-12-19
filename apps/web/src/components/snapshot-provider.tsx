"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import type { DisplayCurrency, Snapshot } from "@ob/contracts/public";
import { getCurrencySymbol } from "@ob/contracts/format-metric";

interface DisplayCurrencyContextValue {
  currency: DisplayCurrency;
  symbol: "¥" | "$";
  isPending: boolean;
  setCurrency: (next: DisplayCurrency) => void;
  toggleCurrency: () => void;
}

const SnapshotContext = createContext<Snapshot | null>(null);
const CurrencyContext = createContext<DisplayCurrencyContextValue>({
  currency: "CNY",
  symbol: "¥",
  isPending: false,
  setCurrency: () => {},
  toggleCurrency: () => {},
});

export function SnapshotProvider({
  snapshot,
  currency = "CNY",
  children,
}: {
  snapshot: Snapshot | null;
  currency?: DisplayCurrency;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [isTransitionPending, startTransition] = useTransition();
  const [submitting, setSubmitting] = useState(false);

  const setCurrency = useCallback(
    (next: DisplayCurrency) => {
      if (next === currency || submitting) return;
      setSubmitting(true);
      void fetch("/api/public/currency", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currency: next }),
      })
        .then((res) => {
          if (res.ok) {
            startTransition(() => {
              router.refresh();
            });
          }
        })
        .finally(() => {
          setSubmitting(false);
        });
    },
    [currency, submitting, router]
  );

  const toggleCurrency = useCallback(() => {
    setCurrency(currency === "CNY" ? "USD" : "CNY");
  }, [currency, setCurrency]);

  const currencyValue = useMemo<DisplayCurrencyContextValue>(
    () => ({
      currency,
      symbol: getCurrencySymbol(currency),
      isPending: submitting || isTransitionPending,
      setCurrency,
      toggleCurrency,
    }),
    [currency, submitting, isTransitionPending, setCurrency, toggleCurrency]
  );

  return (
    <SnapshotContext.Provider value={snapshot}>
      <CurrencyContext.Provider value={currencyValue}>
        {children}
      </CurrencyContext.Provider>
    </SnapshotContext.Provider>
  );
}

export function useSnapshot(): Snapshot | null {
  return useContext(SnapshotContext);
}

export function useDisplayCurrency(): DisplayCurrencyContextValue {
  return useContext(CurrencyContext);
}
