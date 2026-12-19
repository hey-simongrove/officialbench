"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  SlidersHorizontal,
  ArrowUpDown,
  Search,
  X,
  RotateCcw,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  Table2,
} from "lucide-react";
import { hasConfirmedCacheHit } from "@ob/contracts/format-metric";
import { useSnapshot } from "@/components/snapshot-provider";
import {
  OFFICIAL_DIRECT_SLUG,
  type ChannelType,
} from "@ob/contracts/public";
import {
  channelBadgeClass,
  findMatchingPrice,
  getCapability,
  getHomeModelMeta,
  getHomeModelTabs,
  getHomeUptimeWindowDays,
  getOfficialModelDisplay,
  getSnapshotCurrencySymbol,
  getStationModelRows,
  type StationModelRow,
} from "@/components/home/home-snapshot-helpers";
import { Button } from "@ob/ui/button";
import { Checkbox } from "@ob/ui/checkbox";
import { Input } from "@ob/ui/input";
import { HomeModelTabs } from "@/components/home/home-model-tabs";
import { Sparkline } from "@/components/charts/sparkline";
import { UptimeBar } from "@/components/charts/uptime-bar";
import { StationGlyph } from "@/components/brand/station-marks";
import { CurrencyInlineToggle } from "@/components/layout/currency-inline-toggle";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";
import { fmt, type Dictionary } from "@/i18n";
import {
  formatCapabilityStatusL,
  formatChannelLabelL,
  formatMetricStatusL,
  formatPriceLineL,
} from "@/i18n/format";
import { cn, getStationGlyphId } from "@ob/contracts/utils";

export type ShortlistSortKey =
  | "fidelity"
  | "ttft"
  | "price"
  | "uptime"
  | "overallScore";

interface LeaderboardWorkbenchProps {
  selectedModel: string;
  onSelectModel: (model: string) => void;
}

const SORT_DEFAULTS: Record<ShortlistSortKey, boolean> = {
  fidelity: false,
  ttft: true,
  price: true,
  uptime: false,
  overallScore: false,
};

function compareNullable(
  a: number | null,
  b: number | null,
  asc: boolean
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return asc ? a - b : b - a;
}

function summarizeRowCapabilities(
  row: StationModelRow,
  dict: Dictionary
): string {
  const t = dict.leaderboard;
  const parts: string[] = [];
  const cache = getCapability(row.obs, "promptCaching");
  if (cache && cache.status !== "unmeasured") {
    const speedup =
      hasConfirmedCacheHit(cache) && cache.speedupPct != null
        ? fmt(t.cacheSpeedup, {
            sign: cache.speedupPct > 0 ? "-" : "+",
            pct: Math.abs(cache.speedupPct).toFixed(1),
          })
        : "";
    parts.push(`Cache ${formatCapabilityStatusL(cache.status, dict)}${speedup}`);
  } else {
    parts.push(t.cachePending);
  }
  const tools = getCapability(row.obs, "toolCalling");
  if (tools?.status === "verified") parts.push(t.capToolsPass);
  const thinking = getCapability(row.obs, "extendedThinking");
  if (thinking?.status === "verified") parts.push(t.capThinkingPass);
  const structured = getCapability(row.obs, "structuredOutput");
  if (structured?.status === "verified") parts.push("JSON Schema");
  return parts.join(" · ");
}

function extractTraceTtftSeries(row: StationModelRow): number[] {
  return [...row.obs.recentTraces]
    .filter((t) => t.ttftMs !== null && Number.isFinite(t.ttftMs))
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((t) => Math.round(t.ttftMs as number));
}

export function LeaderboardWorkbench({
  selectedModel,
  onSelectModel,
}: LeaderboardWorkbenchProps) {
  const snapshot = useSnapshot();
  const { locale, dict } = useI18n();
  const t = dict.leaderboard;
  const uptimeDays = getHomeUptimeWindowDays(snapshot);

  const searchParams = useSearchParams();
  const qSort = searchParams.get("sort");
  const initialSort: ShortlistSortKey =
    qSort && qSort in SORT_DEFAULTS ? (qSort as ShortlistSortKey) : "fidelity";

  const [sortField, setSortField] = useState<ShortlistSortKey>(initialSort);
  const [sortAsc, setSortAsc] = useState(SORT_DEFAULTS[initialSort]);

  useEffect(() => {
    if (qSort && qSort in SORT_DEFAULTS) {
      const next = qSort as ShortlistSortKey;
      setSortField(next);
      setSortAsc(SORT_DEFAULTS[next]);
    }
  }, [qSort]);

  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [channelFilter, setChannelFilter] = useState<ChannelType | "all">("all");
  const [reqPromptCache, setReqPromptCache] = useState(false);
  const [reqAnthropicNative, setReqAnthropicNative] = useState(false);
  const [reqThinking, setReqThinking] = useState(false);
  const [reqToolCalling, setReqToolCalling] = useState(false);
  const [reqStructured, setReqStructured] = useState(false);
  const [onlyHighUptime, setOnlyHighUptime] = useState(false);

  const [showAllCompact, setShowAllCompact] = useState(false);
  const [showFullTable, setShowFullTable] = useState(false);

  const modelTabs = useMemo(() => getHomeModelTabs(snapshot), [snapshot]);
  const activeModelInfo = useMemo(
    () => getHomeModelMeta(snapshot, selectedModel),
    [snapshot, selectedModel]
  );
  const officialDisplay = useMemo(
    () => getOfficialModelDisplay(snapshot, selectedModel),
    [snapshot, selectedModel]
  );
  const currencySymbol = getSnapshotCurrencySymbol(snapshot);
  const priceUnit = `${currencySymbol}/1M`;

  const allModelRows = useMemo(
    () => getStationModelRows(snapshot, selectedModel),
    [snapshot, selectedModel]
  );

  const sortOptions: Array<{
    id: ShortlistSortKey;
    label: string;
    basis: string;
  }> = [
    {
      id: "fidelity",
      label: t.sortFidelity,
      basis: fmt(t.basisFidelity, { model: activeModelInfo.shortName }),
    },
    {
      id: "ttft",
      label: t.sortTtft,
      basis: fmt(t.basisTtft, { model: activeModelInfo.shortName }),
    },
    {
      id: "price",
      label: t.sortPrice,
      basis: fmt(t.basisPrice, { model: activeModelInfo.shortName }),
    },
    {
      id: "uptime",
      label: fmt(t.sortUptime, { days: uptimeDays }),
      basis: fmt(t.basisUptime, {
        model: activeModelInfo.shortName,
        days: uptimeDays,
      }),
    },
    {
      id: "overallScore",
      label: t.sortOverall,
      basis: t.basisOverall,
    },
  ];

  const activeFilterCount = [
    channelFilter !== "all",
    reqPromptCache,
    reqAnthropicNative,
    reqThinking,
    reqToolCalling,
    reqStructured,
    onlyHighUptime,
    searchQuery.trim().length > 0,
  ].filter(Boolean).length;

  const resetFilters = () => {
    setSearchQuery("");
    setChannelFilter("all");
    setReqPromptCache(false);
    setReqAnthropicNative(false);
    setReqThinking(false);
    setReqToolCalling(false);
    setReqStructured(false);
    setOnlyHighUptime(false);
  };

  const handleSortSelect = (field: ShortlistSortKey) => {
    if (sortField === field) {
      setSortAsc((v) => !v);
    } else {
      setSortField(field);
      setSortAsc(SORT_DEFAULTS[field]);
    }
  };

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const list = allModelRows.filter((row) => {
      const chLabel = formatChannelLabelL(row.station, locale, dict);
      if (
        q &&
        !`${row.displayName} ${row.station.slug} ${chLabel} ${row.channelLabel}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      if (channelFilter !== "all" && row.station.channelType !== channelFilter)
        return false;
      if (
        reqPromptCache &&
        !hasConfirmedCacheHit(getCapability(row.obs, "promptCaching"))
      )
        return false;
      if (
        reqAnthropicNative &&
        !["verified", "partial"].includes(
          getCapability(row.obs, "anthropicNative")?.status ?? "unmeasured"
        )
      )
        return false;
      if (
        reqThinking &&
        getCapability(row.obs, "extendedThinking")?.status !== "verified"
      )
        return false;
      if (
        reqToolCalling &&
        getCapability(row.obs, "toolCalling")?.status !== "verified"
      )
        return false;
      if (
        reqStructured &&
        getCapability(row.obs, "structuredOutput")?.status !== "verified"
      )
        return false;
      if (
        onlyHighUptime &&
        (row.uptimePrimary === null || row.uptimePrimary < 98.0)
      )
        return false;
      return true;
    });

    list.sort((a, b) => {
      switch (sortField) {
        case "fidelity": {
          const d = compareNullable(a.fidelityScore, b.fidelityScore, sortAsc);
          return d !== 0 ? d : compareNullable(a.ttftP50, b.ttftP50, true);
        }
        case "overallScore": {
          const d = compareNullable(a.overallScore, b.overallScore, sortAsc);
          return (
            d ||
            compareNullable(a.fidelityScore, b.fidelityScore, false) ||
            compareNullable(a.ttftP50, b.ttftP50, true)
          );
        }
        case "ttft":
          return compareNullable(a.ttftP50, b.ttftP50, sortAsc);
        case "price":
          return compareNullable(a.blendedPrice, b.blendedPrice, sortAsc);
        case "uptime":
          return compareNullable(a.uptimePrimary, b.uptimePrimary, sortAsc);
      }
    });

    return list;
  }, [
    allModelRows,
    locale,
    dict,
    searchQuery,
    channelFilter,
    reqPromptCache,
    reqAnthropicNative,
    reqThinking,
    reqToolCalling,
    reqStructured,
    onlyHighUptime,
    sortField,
    sortAsc,
  ]);

  const topShortlist = filteredRows.slice(0, 10);
  const remainingRows = filteredRows.slice(10);
  const compactExpanded = showAllCompact || activeFilterCount > 0;
  const displayedShortlist = compactExpanded ? filteredRows : topShortlist;

  const activeSortMeta =
    sortOptions.find((o) => o.id === sortField) ?? sortOptions[0];

  const getLocalizedPriceLabel = (row: StationModelRow) => {
    const matched = findMatchingPrice(row.station.prices, selectedModel);
    return matched ? formatPriceLineL(matched, dict) : null;
  };

  return (
    <div>
      <section
        id="leaderboard"
        aria-label={t.title}
        className="mx-auto max-w-[1440px] px-5 py-10 sm:px-8 sm:py-12 space-y-4 scroll-mt-14"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              {t.title}
            </h2>
            <span className="text-[13px] text-muted-foreground">
              {t.sortCurrent}
              <strong className="font-medium text-foreground">
                {activeSortMeta.basis}
              </strong>
              {sortAsc !== SORT_DEFAULTS[sortField] ? t.sortReversed : ""}
            </span>
          </div>

          <LocaleLink
            href={`/models/${encodeURIComponent(selectedModel)}`}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300 transition-colors shrink-0"
          >
            <span>
              {fmt(t.viewModelDetail, { model: activeModelInfo.shortName })}
            </span>
            <ArrowRight className="h-3.5 w-3.5" />
          </LocaleLink>
        </div>

        <div className="sticky top-[52px] z-30 -mx-5 px-5 sm:-mx-8 sm:px-8 bg-background/92 backdrop-blur-md border-y border-border/80">
          <div className="flex min-w-0 flex-col gap-2.5 py-2.5 xl:flex-row xl:items-center xl:justify-between">
            <HomeModelTabs
              tabs={modelTabs}
              selectedModel={selectedModel}
              onSelectModel={onSelectModel}
            />

            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label={t.sortGroupAria}
                className="inline-flex max-w-full items-center overflow-x-auto rounded-lg border border-border/80 bg-card p-0.5"
              >
                {sortOptions.map((opt) => {
                  const active = sortField === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSortSelect(opt.id)}
                      className={cn(
                        "shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                        active
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="relative w-40 sm:w-44">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.searchPlaceholder}
                  className="h-8 pl-8 text-[13px] bg-card"
                />
              </div>

              <button
                type="button"
                onClick={() => setFilterDrawerOpen((v) => !v)}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-[13px] font-medium transition-colors cursor-pointer",
                  filterDrawerOpen || activeFilterCount > 0
                    ? "border-indigo-500/50 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                    : "border-border bg-card text-foreground hover:bg-secondary/70"
                )}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>{t.filterBtn}</span>
                {activeFilterCount > 0 && (
                  <span className="font-mono text-xs font-semibold tabular-nums">
                    ({activeFilterCount})
                  </span>
                )}
              </button>

              <CurrencyInlineToggle className="h-8 px-2" />
            </div>
          </div>
        </div>

        {filterDrawerOpen && (
          <div className="animate-feed-enter rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-border/70 pb-3">
              <span className="text-sm font-semibold text-foreground">
                {t.filterTitle}
              </span>
              <div className="flex items-center gap-3">
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-1 text-[13px] text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t.resetFilters}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFilterDrawerOpen(false)}
                  className="text-muted-foreground hover:text-foreground cursor-pointer"
                  aria-label={t.closeFilterAria}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              <div className="space-y-2.5">
                <div className="text-[13px] font-medium text-muted-foreground">
                  {t.channelGroup}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: "all", label: t.channelAll },
                      {
                        id: "pure-official",
                        label: dict.status.channel["pure-official"],
                      },
                      { id: "hybrid", label: dict.status.channel.hybrid },
                      {
                        id: "reverse-pool",
                        label: dict.status.channel["reverse-pool"],
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setChannelFilter(opt.id)}
                      className={cn(
                        "rounded-md border px-2.5 py-1.5 text-[13px] font-medium transition-colors cursor-pointer",
                        channelFilter === opt.id
                          ? "border-indigo-500/50 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-[13px] font-medium text-muted-foreground">
                  {t.l2Group}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    {
                      id: "cache",
                      label: t.filterCache,
                      checked: reqPromptCache,
                      onChange: setReqPromptCache,
                    },
                    {
                      id: "anthropic",
                      label: t.filterAnthropic,
                      checked: reqAnthropicNative,
                      onChange: setReqAnthropicNative,
                    },
                    {
                      id: "thinking",
                      label: t.filterThinking,
                      checked: reqThinking,
                      onChange: setReqThinking,
                    },
                    {
                      id: "tools",
                      label: t.filterTools,
                      checked: reqToolCalling,
                      onChange: setReqToolCalling,
                    },
                    {
                      id: "structured",
                      label: t.filterStructured,
                      checked: reqStructured,
                      onChange: setReqStructured,
                    },
                  ].map((item) => (
                    <label
                      key={item.id}
                      className="flex items-center gap-2 text-[13px] text-foreground cursor-pointer select-none"
                    >
                      <Checkbox
                        checked={item.checked}
                        onCheckedChange={(v) => item.onChange(Boolean(v))}
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-[13px] font-medium text-muted-foreground">
                  {t.stabilityGroup}
                </div>
                <div className="space-y-2.5">
                  <label className="flex items-center gap-2 text-[13px] text-foreground cursor-pointer select-none">
                    <Checkbox
                      checked={onlyHighUptime}
                      onCheckedChange={(v) => setOnlyHighUptime(Boolean(v))}
                    />
                    <span>{fmt(t.filterHighUptime, { days: uptimeDays })}</span>
                  </label>
                </div>
              </div>
            </div>
          </div>
        )}

        {allModelRows.length === 0 ? (
          <div className="rounded-xl border border-border bg-card px-6 py-10 text-center space-y-2">
            <p className="text-sm font-medium text-foreground">
              {fmt(t.emptyModelTitle, { model: activeModelInfo.name })}
            </p>
            <p className="text-xs text-muted-foreground">
              {snapshot ? t.emptyModelDesc : t.emptySnapshotDesc}
            </p>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="rounded-xl border border-border bg-card px-6 py-10 text-center space-y-3">
            <p className="text-sm text-muted-foreground">{t.emptyFiltered}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetFilters}
              className="gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {t.resetFiltersBtn}
            </Button>
          </div>
        ) : (
          <>
            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-border bg-muted/35 text-xs font-medium text-muted-foreground">
                      <th className="py-2.5 pl-4 pr-2 min-w-[240px]">
                        {fmt(t.colStation, { model: activeModelInfo.name })}
                      </th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSortSelect("fidelity")}
                          className={cn(
                            "inline-flex items-center gap-1 hover:text-foreground cursor-pointer",
                            sortField === "fidelity" &&
                              "text-foreground font-semibold"
                          )}
                        >
                          <span>{t.colFidelity}</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSortSelect("ttft")}
                          className={cn(
                            "inline-flex items-center gap-1 hover:text-foreground cursor-pointer",
                            sortField === "ttft" &&
                              "text-foreground font-semibold"
                          )}
                        >
                          <span>{t.colTtft}</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSortSelect("price")}
                          className={cn(
                            "inline-flex items-center gap-1 hover:text-foreground cursor-pointer",
                            sortField === "price" &&
                              "text-foreground font-semibold"
                          )}
                        >
                          <span>{fmt(t.colPrice, { unit: priceUnit })}</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSortSelect("uptime")}
                          className={cn(
                            "inline-flex items-center gap-1 hover:text-foreground cursor-pointer",
                            sortField === "uptime" &&
                              "text-foreground font-semibold"
                          )}
                        >
                          <span>{fmt(t.colUptime, { days: uptimeDays })}</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSortSelect("overallScore")}
                          className={cn(
                            "inline-flex items-center gap-1 hover:text-foreground cursor-pointer",
                            sortField === "overallScore" &&
                              "text-foreground font-semibold"
                          )}
                        >
                          <span>{t.colOverall}</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="w-10 py-2.5 pr-4" />
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-border/80 text-[13px]">
                    <tr className="bg-indigo-50/55 dark:bg-indigo-500/[0.08]">
                      <td className="py-3 pl-4 pr-2">
                        <div className="flex items-center gap-2.5">
                          <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-indigo-600 font-mono text-xs font-bold text-white shrink-0">
                            B
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <LocaleLink
                                href={`/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(selectedModel)}`}
                                className="font-semibold text-indigo-900 dark:text-indigo-200 hover:underline"
                              >
                                {dict.common.officialDirect}
                              </LocaleLink>
                              <span className="rounded border border-indigo-500/25 bg-indigo-500/10 px-1.5 py-0 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                                {dict.common.officialBaseline100}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-indigo-700 dark:text-indigo-300">
                        100.0%
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-medium tabular-nums whitespace-nowrap text-foreground">
                        <span>
                          {officialDisplay.ttftP50Ms !== null ? (
                            Math.round(officialDisplay.ttftP50Ms)
                          ) : (
                            <span
                              className="font-normal text-muted-foreground"
                              title={dict.scatter.officialNoTtftTitle}
                            >
                              —
                            </span>
                          )}
                        </span>
                        {officialDisplay.tpsP50 !== null && (
                          <span className="ml-1 text-[11px] font-normal text-muted-foreground">
                            / {officialDisplay.tpsP50.toFixed(1)}t/s
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-foreground">
                        {officialDisplay.blendedPriceText ?? (
                          <span className="font-normal text-muted-foreground">
                            {dict.common.unmeasured}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-foreground">
                        {officialDisplay.uptimePrimary !== null ? (
                          `${officialDisplay.uptimePrimary.toFixed(2)}%`
                        ) : (
                          <span className="text-muted-foreground">
                            {dict.common.unmeasured}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-indigo-700 dark:text-indigo-300">
                        100.0
                      </td>
                      <td className="py-3 pr-4 text-right">
                        <LocaleLink
                          href={`/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(selectedModel)}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-indigo-700 hover:bg-indigo-500/10 dark:text-indigo-300 transition-colors"
                          aria-label={t.viewOfficialAria}
                        >
                          <ChevronRight className="h-4 w-4" />
                        </LocaleLink>
                      </td>
                    </tr>

                    {displayedShortlist.map((row, idx) => {
                      const chLabel = formatChannelLabelL(
                        row.station,
                        locale,
                        dict
                      );
                      const priceLabel = getLocalizedPriceLabel(row);
                      return (
                        <tr
                          key={row.station.slug}
                          className="transition-colors hover:bg-muted/35"
                        >
                          <td className="py-3 pl-4 pr-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="w-6 font-mono text-xs font-semibold text-muted-foreground tabular-nums shrink-0">
                                #{idx + 1}
                              </span>
                              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-border bg-secondary/70 text-foreground shrink-0">
                                <StationGlyph
                                  id={getStationGlyphId(row.station.slug)}
                                />
                              </span>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <LocaleLink
                                    href={`/providers/${row.station.slug}`}
                                    className="font-semibold text-foreground hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                                  >
                                    {row.displayName}
                                  </LocaleLink>
                                  <span
                                    className={cn(
                                      "rounded border px-1.5 py-0 text-[11px] font-medium",
                                      channelBadgeClass(row.station.channelType)
                                    )}
                                  >
                                    {chLabel}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-xs text-muted-foreground truncate max-w-md">
                                  {summarizeRowCapabilities(row, dict)}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td
                            className={cn(
                              "py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap",
                              row.fidelityScore !== null &&
                                row.fidelityScore < 80
                                ? "text-amber-600 dark:text-amber-400 font-semibold"
                                : "text-foreground"
                            )}
                            title={
                              row.obs.fidelityScore?.sampleCount
                                ? fmt(dict.scatter.fidelityTitle, {
                                    count: row.obs.fidelityScore.sampleCount,
                                  })
                                : undefined
                            }
                          >
                            {row.fidelityScore !== null ? (
                              `${row.fidelityScore.toFixed(1)}%`
                            ) : (
                              <span className="text-muted-foreground">
                                {dict.common.unmeasured}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap text-foreground">
                            <span>
                              {row.ttftP50 !== null
                                ? Math.round(row.ttftP50)
                                : formatMetricStatusL(
                                    row.obs.relay.ttftP50Ms,
                                    dict
                                  )}
                            </span>
                            {row.tps !== null && (
                              <span className="ml-1 text-[11px] text-muted-foreground">
                                / {row.tps.toFixed(1)}t/s
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            {row.blendedPrice !== null ? (
                              <span className="font-semibold text-foreground">
                                {currencySymbol}
                                {row.blendedPrice.toFixed(2)}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">
                                {priceLabel ?? dict.common.unmeasured}
                              </span>
                            )}
                          </td>
                          <td
                            className={cn(
                              "py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap",
                              row.uptimePrimary !== null &&
                                row.uptimePrimary < 98
                                ? "text-red-600 dark:text-red-400 font-semibold"
                                : "text-foreground"
                            )}
                            title={
                              row.uptimePrimaryMetric.sampleCount
                                ? fmt(dict.scatter.uptimeTitle, {
                                    count: row.uptimePrimaryMetric.sampleCount,
                                  })
                                : undefined
                            }
                          >
                            {row.uptimePrimary !== null
                              ? `${row.uptimePrimary.toFixed(2)}%`
                              : formatMetricStatusL(
                                  row.uptimePrimaryMetric,
                                  dict
                                )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-foreground">
                            {row.overallScore !== null ? (
                              row.overallScore.toFixed(1)
                            ) : (
                              <span className="font-normal text-muted-foreground">
                                {dict.common.unmeasured}
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-4 text-right">
                            <LocaleLink
                              href={`/providers/${row.station.slug}`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                              aria-label={fmt(t.viewStationAria, {
                                name: row.displayName,
                              })}
                            >
                              <ChevronRight className="h-4 w-4" />
                            </LocaleLink>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              {remainingRows.length > 0 && activeFilterCount === 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllCompact((v) => !v)}
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-[13px] font-medium text-foreground hover:bg-secondary/70 transition-colors cursor-pointer"
                >
                  <span>
                    {showAllCompact
                      ? fmt(t.collapseMore, { count: remainingRows.length })
                      : fmt(t.expandMore, {
                          count: remainingRows.length,
                          total: filteredRows.length,
                        })}
                  </span>
                  {showAllCompact ? (
                    <ChevronUp className="h-4 w-4 text-muted-foreground" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowFullTable((v) => !v)}
                aria-expanded={showFullTable}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-card px-3.5 py-2 text-[13px] font-medium text-indigo-600 hover:bg-secondary/60 dark:text-indigo-400 transition-colors cursor-pointer"
              >
                <Table2 className="h-3.5 w-3.5" />
                <span>
                  {showFullTable
                    ? t.collapseFullTable
                    : fmt(t.expandFullTable, { days: uptimeDays })}
                </span>
                {showFullTable ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>
            </div>

            {showFullTable && (
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-muted/25 text-xs font-medium text-muted-foreground">
                        <th className="py-2.5 pl-4 pr-2 min-w-[205px]">
                          {fmt(t.colStation, {
                            model: activeModelInfo.shortName,
                          })}
                        </th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">
                          {t.colOverall}
                        </th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">
                          {t.colFidelity}
                        </th>
                        <th className="py-2.5 px-2 whitespace-nowrap min-w-[180px]">
                          {t.fullColTtftCurve}
                        </th>
                        <th className="py-2.5 px-2 whitespace-nowrap min-w-[140px]">
                          {fmt(t.sortUptime, { days: uptimeDays })}
                        </th>
                        <th className="py-2.5 px-2 whitespace-nowrap">
                          {t.fullColCapabilities}
                        </th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">
                          {fmt(t.colPrice, { unit: priceUnit })}
                        </th>
                        <th className="w-8 py-2.5 pr-3" />
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-border text-xs">
                      <tr className="bg-indigo-50/55 dark:bg-indigo-500/[0.08]">
                        <td className="py-2.5 pl-4 pr-2">
                          <LocaleLink
                            href={`/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(selectedModel)}`}
                            className="font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
                          >
                            {t.officialBaselineRow}
                          </LocaleLink>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold tabular-nums text-indigo-700 dark:text-indigo-300">
                          100.0
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold tabular-nums text-indigo-700 dark:text-indigo-300">
                          100.0%
                        </td>
                        <td className="py-2.5 px-2 font-mono tabular-nums text-foreground">
                          {officialDisplay.ttftP50Ms !== null
                            ? `${Math.round(officialDisplay.ttftP50Ms)}ms`
                            : "—"}
                          {officialDisplay.tpsP50 !== null
                            ? ` / ${officialDisplay.tpsP50.toFixed(1)}`
                            : ""}
                        </td>
                        <td className="py-2.5 px-2 font-mono tabular-nums text-foreground">
                          {officialDisplay.uptimePrimary !== null
                            ? `${officialDisplay.uptimePrimary.toFixed(2)}%`
                            : dict.common.unmeasured}
                        </td>
                        <td className="py-2.5 px-2 text-indigo-700 dark:text-indigo-300 font-medium">
                          {dict.common.officialReference}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold tabular-nums">
                          {officialDisplay.blendedPriceText ??
                            dict.common.unmeasured}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          <LocaleLink
                            href={`/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(selectedModel)}`}
                            className="text-muted-foreground hover:text-indigo-600"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </LocaleLink>
                        </td>
                      </tr>

                      {filteredRows.map((row, idx) => {
                        const traceSeries = extractTraceTtftSeries(row);
                        const cacheCap = getCapability(
                          row.obs,
                          "promptCaching"
                        );
                        const chLabel = formatChannelLabelL(
                          row.station,
                          locale,
                          dict
                        );
                        const priceLabel = getLocalizedPriceLabel(row);
                        return (
                          <tr
                            key={row.station.slug}
                            className="hover:bg-muted/35 transition-colors"
                          >
                            <td className="py-2.5 pl-4 pr-2">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-muted-foreground w-5 tabular-nums">
                                  {idx + 1}
                                </span>
                                <div>
                                  <LocaleLink
                                    href={`/providers/${row.station.slug}`}
                                    className="font-semibold text-foreground hover:text-indigo-600 dark:hover:text-indigo-400"
                                  >
                                    {row.displayName}
                                  </LocaleLink>
                                  <span className="ml-1.5 text-muted-foreground">
                                    · {chLabel}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono font-semibold tabular-nums text-foreground">
                              {row.overallScore !== null ? (
                                row.overallScore.toFixed(1)
                              ) : (
                                <span className="font-normal text-muted-foreground">
                                  {dict.common.unmeasured}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums text-foreground">
                              {row.fidelityScore !== null ? (
                                `${row.fidelityScore.toFixed(1)}%`
                              ) : (
                                <span className="text-muted-foreground">
                                  {dict.common.unmeasured}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2">
                              <div className="flex items-center gap-3">
                                <span className="font-mono tabular-nums w-[84px]">
                                  {row.ttftP50 !== null
                                    ? `${Math.round(row.ttftP50)}ms`
                                    : dict.common.unmeasured}
                                  {row.tps !== null
                                    ? ` / ${row.tps.toFixed(1)}`
                                    : ""}
                                </span>
                                {traceSeries.length >= 2 && (
                                  <Sparkline
                                    data={traceSeries}
                                    baselineValue={
                                      officialDisplay.ttftP50Ms ?? undefined
                                    }
                                  />
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-2">
                              <div className="space-y-1">
                                <div className="font-mono tabular-nums">
                                  {row.uptimePrimary !== null ? (
                                    `${row.uptimePrimary.toFixed(2)}%`
                                  ) : (
                                    <span className="text-muted-foreground">
                                      {formatMetricStatusL(
                                        row.uptimePrimaryMetric,
                                        dict
                                      )}
                                    </span>
                                  )}
                                </div>
                                {row.uptimePrimary !== null &&
                                  row.uptimeDailyPrimary.length > 0 && (
                                    <UptimeBar
                                      daily={row.uptimeDailyPrimary}
                                      compact
                                    />
                                  )}
                              </div>
                            </td>
                            <td className="py-2.5 px-2 font-mono text-muted-foreground tabular-nums">
                              {cacheCap && cacheCap.status !== "unmeasured"
                                ? `Cache ${formatCapabilityStatusL(cacheCap.status, dict)}`
                                : t.cacheUnmeasured}
                              {row.itlJitterMs !== null
                                ? ` · ITL ${Math.round(row.itlJitterMs)}ms`
                                : ""}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono font-semibold tabular-nums">
                              {row.blendedPrice !== null
                                ? `${currencySymbol}${row.blendedPrice.toFixed(2)}`
                                : priceLabel ?? dict.common.unmeasured}
                            </td>
                            <td className="py-2.5 pr-3 text-right">
                              <LocaleLink
                                href={`/providers/${row.station.slug}`}
                                className="text-muted-foreground hover:text-foreground"
                              >
                                <ChevronRight className="h-4 w-4" />
                              </LocaleLink>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
