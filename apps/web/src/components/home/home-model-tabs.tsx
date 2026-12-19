"use client";

import React from "react";
import type { HomeModelTab } from "@/components/home/home-snapshot-helpers";
import { useI18n } from "@/components/i18n/i18n-provider";
import { cn } from "@ob/contracts/utils";

interface HomeModelTabsProps {
  tabs: HomeModelTab[];
  selectedModel: string;
  onSelectModel: (modelId: string) => void;
  ariaLabel?: string;
}

export function HomeModelTabs({
  tabs,
  selectedModel,
  onSelectModel,
  ariaLabel,
}: HomeModelTabsProps) {
  const { dict } = useI18n();
  if (tabs.length === 0) return null;

  return (
    <div
      role="tablist"
      aria-label={ariaLabel ?? dict.common.selectFlagshipModel}
      className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-border bg-card p-0.5"
    >
      {tabs.map((m) => {
        const active = m.id === selectedModel;
        return (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelectModel(m.id)}
            className={cn(
              "shrink-0 rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors cursor-pointer",
              active
                ? "bg-indigo-600 text-white dark:bg-indigo-500"
                : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground"
            )}
          >
            {m.name}
          </button>
        );
      })}
    </div>
  );
}
