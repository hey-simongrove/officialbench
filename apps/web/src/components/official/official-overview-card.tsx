"use client";

import React from "react";
import { ChevronRight } from "lucide-react";
import {
  OFFICIAL_DIRECT_SLUG,
  type OfficialModelSummary,
  type OfficialVendorData,
  type VendorStatus,
} from "@ob/contracts/public";
import {
  formatOfficialDatumValue,
  formatOfficialPriceValue,
  formatTokensCount,
} from "@ob/contracts/format-metric";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";
import { fmt } from "@/i18n";
import {
  formatIncidentCountTextL,
  formatVendorStatusL,
  formatVendorUptimeL,
} from "@/i18n/format";
import { cn } from "@ob/contracts/utils";

const VENDOR_LABELS: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Google Gemini",
};

export function vendorStatusClass(status: VendorStatus | null): string {
  switch (status) {
    case "operational":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "degraded":
      return "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300";
    case "outage":
      return "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300";
    default:
      return "border-border bg-secondary text-muted-foreground";
  }
}

export function VendorStatusCard({
  vendorData,
  compact = false,
  summaryOnly = false,
}: {
  vendorData: OfficialVendorData;
  compact?: boolean;
  summaryOnly?: boolean;
}) {
  const { dict } = useI18n();
  const t = dict.officialCard;
  const vm = vendorData.metrics;
  const cov = vendorData.dailyCoverage;
  const u7 = formatVendorUptimeL(vm.uptime7dPct, cov?.["7d"], dict);
  const u30 = summaryOnly ? null : formatVendorUptimeL(vm.uptime30dPct, cov?.["30d"], dict);
  const u90 = summaryOnly ? null : formatVendorUptimeL(vm.uptime90dPct, cov?.["90d"], dict);
  const incidentText = formatIncidentCountTextL(vendorData, dict);
  const vendorName = VENDOR_LABELS[vendorData.vendorKey] ?? vendorData.vendorKey;

  return (
    <div
      className={cn(
        "rounded-lg border border-border/80 bg-secondary/25",
        compact ? "p-3 space-y-2" : "p-3.5 space-y-2.5"
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-foreground">
            {fmt(t.vendorStatusTitle, { vendor: vendorName })}
          </span>
          {!summaryOnly && vendorData.vendorStatus && (
            <span
              className={cn(
                "rounded border px-1.5 py-0.5 text-[11px] font-medium",
                vendorStatusClass(vendorData.vendorStatus)
              )}
            >
              {formatVendorStatusL(vendorData.vendorStatus, dict)}
            </span>
          )}
        </div>
      </div>

      {(u7 || u30 || u90 || incidentText) && (
        <div className={cn("grid grid-cols-2 gap-2 text-xs tabular-nums", !summaryOnly && "sm:grid-cols-4")}>
          {u7 && (
            <div>
              <div className="text-[11px] text-muted-foreground">{t.uptime7d}</div>
              <div className="font-mono font-semibold text-foreground">{u7}</div>
            </div>
          )}
          {u30 && (
            <div>
              <div className="text-[11px] text-muted-foreground">{t.uptime30d}</div>
              <div className="font-mono font-semibold text-foreground">{u30}</div>
            </div>
          )}
          {u90 && (
            <div>
              <div className="text-[11px] text-muted-foreground">{t.uptime90d}</div>
              <div className="font-mono font-semibold text-foreground">{u90}</div>
            </div>
          )}
          {incidentText && (
            <div>
              <div className="text-[11px] text-muted-foreground">
                {t.incidents30d}
              </div>
              <div className="font-mono font-semibold text-foreground">
                {incidentText}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function OfficialOverviewCard({
  modelId,
  modelName,
  official,
  showVendor = true,
  compact = false,
  className,
}: {
  modelId: string;
  modelName?: string;
  official: OfficialModelSummary | null;
  showVendor?: boolean;
  compact?: boolean;
  className?: string;
}) {
  const { dict } = useI18n();
  const t = dict.officialCard;
  const m = official?.metrics ?? {};
  const hasPrice = Boolean(m.inputUsdPer1M || m.outputUsdPer1M);
  const hasCachePrice = Boolean(m.cacheReadUsdPer1M || m.cacheWriteUsdPer1M);
  const hasContext = Boolean(m.contextWindow || m.maxOutputTokens);
  const hasEndpoint = Boolean(
    m.uptime30mPct || m.uptime1dPct || m.ttftP50Ms || m.ttftP95Ms || m.tpsP50
  );

  const hasAny =
    hasPrice || hasContext || hasEndpoint || Boolean(official?.vendorData);

  return (
    <div
      className={cn(
        "rounded-xl border border-indigo-500/25 bg-card",
        compact ? "p-3.5 space-y-3" : "p-4 sm:p-5 space-y-3.5",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-2 w-2 rounded-full bg-indigo-600" />
          <h3 className="text-sm font-semibold text-foreground">
            {modelName
              ? fmt(t.overviewTitleWithModel, { model: modelName })
              : t.overviewTitle}
          </h3>
        </div>
        <LocaleLink
          href={`/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(modelId)}`}
          className="inline-flex items-center gap-0.5 text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
        >
          <span>{t.viewOfficialDetail}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </LocaleLink>
      </div>

      {!hasAny ? (
        <div className="rounded-lg border border-dashed border-border/80 bg-secondary/20 px-4 py-5 text-center text-xs text-muted-foreground">
          {t.emptyOverview}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 text-xs tabular-nums lg:grid-cols-4">
          {hasPrice && (
            <div className="rounded-lg border border-border/70 bg-secondary/20 px-3 py-2">
              <div className="text-[11px] text-muted-foreground">
                {t.priceLabel}
              </div>
              <div className="mt-0.5 font-mono font-semibold text-foreground">
                {m.inputUsdPer1M ? formatOfficialPriceValue(m.inputUsdPer1M) : "—"} /{" "}
                {m.outputUsdPer1M ? formatOfficialPriceValue(m.outputUsdPer1M) : "—"}
                <span className="ml-1 font-normal text-[11px] text-muted-foreground">
                  /1M
                </span>
              </div>
              {hasCachePrice && (
                <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                  {t.cacheRead}{" "}
                  {m.cacheReadUsdPer1M
                    ? formatOfficialPriceValue(m.cacheReadUsdPer1M)
                    : "—"}
                  {m.cacheWriteUsdPer1M
                    ? ` · ${t.cacheWrite} ${formatOfficialPriceValue(m.cacheWriteUsdPer1M)}`
                    : ""}
                </div>
              )}
            </div>
          )}

          {hasContext && (
            <div className="rounded-lg border border-border/70 bg-secondary/20 px-3 py-2">
              <div className="text-[11px] text-muted-foreground">
                {t.contextLabel}
              </div>
              <div className="mt-0.5 font-mono font-semibold text-foreground">
                {m.contextWindow ? formatTokensCount(m.contextWindow.value) : "—"}
                {m.maxOutputTokens
                  ? ` / ${formatTokensCount(m.maxOutputTokens.value)}`
                  : ""}
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">tokens</div>
            </div>
          )}

          {hasEndpoint && (
            <div className="rounded-lg border border-border/70 bg-secondary/20 px-3 py-2">
              <div className="text-[11px] text-muted-foreground">
                {t.endpointLabel}
              </div>
              <div className="mt-0.5 font-mono font-semibold text-foreground">
                {m.uptime1dPct
                  ? `24h ${formatOfficialDatumValue(m.uptime1dPct)}`
                  : m.uptime30mPct
                    ? `30m ${formatOfficialDatumValue(m.uptime30mPct)}`
                    : m.ttftP50Ms
                      ? `TTFT ${formatOfficialDatumValue(m.ttftP50Ms)}`
                      : "—"}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                {[
                  m.uptime30mPct ? `30m ${formatOfficialDatumValue(m.uptime30mPct)}` : null,
                  m.ttftP50Ms ? `P50 ${formatOfficialDatumValue(m.ttftP50Ms)}` : null,
                  m.tpsP50 ? formatOfficialDatumValue(m.tpsP50) : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || t.endpointFallback}
              </div>
            </div>
          )}
          {showVendor && official?.vendorData && (
            <VendorStatusCard vendorData={official.vendorData} compact={compact} summaryOnly />
          )}
        </div>
      )}
    </div>
  );
}
