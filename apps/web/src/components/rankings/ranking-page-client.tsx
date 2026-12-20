"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  ArrowRight,
  Award,
  BookOpen,
  ChevronRight,
  ScatterChart,
  ShieldCheck,
  Table2,
  Wallet,
  Zap,
} from "lucide-react";
import { OFFICIAL_DIRECT_SLUG } from "@ob/contracts/public";
import { cn, getStationGlyphId } from "@ob/contracts/utils";
import { Card } from "@ob/ui/card";
import { useSnapshot } from "@/components/snapshot-provider";
import {
  channelBadgeClass,
  findMatchingPrice,
  getCapability,
  getDefaultModelId,
  getHomeModelMeta,
  getHomeModelTabs,
  getHomeUptimeWindowDays,
  getOfficialModelDisplay,
  getSnapshotCurrencySymbol,
  getStationModelRows,
  type StationModelRow,
} from "@/components/home/home-snapshot-helpers";
import { HomeModelTabs } from "@/components/home/home-model-tabs";
import { StationGlyph } from "@/components/brand/station-marks";
import { CurrencyInlineToggle } from "@/components/layout/currency-inline-toggle";
import { Sparkline } from "@/components/charts/sparkline";
import { UptimeBar } from "@/components/charts/uptime-bar";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";
import { fmt } from "@/i18n";
import {
  formatFidelityDetailL,
  formatMissingProbeL,
  formatCapabilityStatusL,
  formatChannelLabelL,
  formatMetricStatusL,
  formatPriceLineL,
} from "@/i18n/format";
import {
  RANKING_METRICS,
  getRankingMeta,
  type RankingMetric,
} from "@/components/rankings/ranking-config";

const METRIC_ICONS: Record<RankingMetric, React.ReactNode> = {
  fidelity: <ShieldCheck className="h-3.5 w-3.5" />,
  ttft: <Zap className="h-3.5 w-3.5" />,
  uptime: <Activity className="h-3.5 w-3.5" />,
  price: <Wallet className="h-3.5 w-3.5" />,
  overall: <Award className="h-3.5 w-3.5" />,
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

function formatMsShort(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "—";
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${Math.round(ms)} ms`;
}

function extractTraceTtftSeries(row: StationModelRow): number[] {
  return [...row.obs.recentTraces]
    .filter((t) => t.ttftMs !== null && Number.isFinite(t.ttftMs))
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((t) => Math.round(t.ttftMs as number));
}

export function RankingPageClient({ metric }: { metric: RankingMetric }) {
  const snapshot = useSnapshot();
  const searchParams = useSearchParams();
  const { locale, dict } = useI18n();
  const r = dict.rankings;
  const uptimeDays = getHomeUptimeWindowDays(snapshot);
  const currencySymbol = getSnapshotCurrencySymbol(snapshot);
  const priceUnit = `${currencySymbol}/1M`;

  const modelTabs = useMemo(() => getHomeModelTabs(snapshot), [snapshot]);
  const qModel = searchParams.get("model");
  const [selectedModel, setSelectedModel] = useState<string>(() => {
    if (qModel && modelTabs.some((m) => m.id === qModel)) return qModel;
    return getDefaultModelId(snapshot);
  });

  useEffect(() => {
    if (qModel && modelTabs.some((m) => m.id === qModel)) {
      setSelectedModel(qModel);
      return;
    }
    setSelectedModel((current) =>
      modelTabs.some((m) => m.id === current) ? current : getDefaultModelId(snapshot)
    );
  }, [qModel, modelTabs, snapshot]);

  const activeModelMeta = useMemo(
    () => getHomeModelMeta(snapshot, selectedModel),
    [snapshot, selectedModel]
  );
  const officialDisplay = useMemo(
    () => getOfficialModelDisplay(snapshot, selectedModel),
    [snapshot, selectedModel]
  );

  const sortedRows = useMemo(() => {
    const rows = [...getStationModelRows(snapshot, selectedModel)];
    rows.sort((a, b) => {
      switch (metric) {
        case "fidelity":
          return (
            compareNullable(a.fidelityScore, b.fidelityScore, false) ||
            compareNullable(a.ttftP50, b.ttftP50, true)
          );
        case "ttft":
          return compareNullable(a.ttftP50, b.ttftP50, true);
        case "uptime":
          return (
            compareNullable(a.uptimePrimary, b.uptimePrimary, false) ||
            compareNullable(a.ttftP50, b.ttftP50, true)
          );
        case "price":
          return compareNullable(a.blendedPrice, b.blendedPrice, true);
        case "overall":
          return (
            compareNullable(a.overallScore, b.overallScore, false) ||
            compareNullable(a.fidelityScore, b.fidelityScore, false) ||
            compareNullable(a.ttftP50, b.ttftP50, true)
          );
      }
    });
    return rows;
  }, [snapshot, selectedModel, metric]);

  const meta = getRankingMeta(metric, dict, uptimeDays);

  const renderPrimaryHeader = () => {
    switch (metric) {
      case "fidelity":
        return r.colFidelity;
      case "ttft":
        return r.colTtft;
      case "uptime":
        return fmt(r.colUptime, { days: uptimeDays });
      case "price":
        return r.colPrice;
      case "overall":
        return r.colOverall;
    }
  };

  const renderPrimaryCell = (row: StationModelRow) => {
    switch (metric) {
      case "fidelity": {
        const cache = getCapability(row.obs, "promptCaching");
        const tools = getCapability(row.obs, "toolCalling");
        const thinking = getCapability(row.obs, "extendedThinking");
        const chips: string[] = [];
        if (cache && cache.status !== "unmeasured") {
          chips.push(`Cache ${formatCapabilityStatusL(cache.status, dict)}`);
        }
        if (tools?.status === "verified") chips.push(dict.leaderboard.capToolsPass);
        if (thinking?.status === "verified") {
          chips.push(dict.leaderboard.capThinkingPass);
        }
        return (
          <div className="space-y-1">
            <div className="font-mono text-base font-bold tabular-nums text-foreground">
              {row.fidelityScore !== null
                ? `${row.fidelityScore.toFixed(1)}%`
                : formatMissingProbeL(row.obs, "fidelity", dict)}
            </div>
            {row.fidelityScore !== null && (
              <div className="text-xs text-muted-foreground">
                {formatFidelityDetailL(row.obs, dict)}
              </div>
            )}
            {chips.length > 0 && (
              <div className="max-w-[260px] text-[11px] text-muted-foreground">
                {chips.join(" · ")}
              </div>
            )}
          </div>
        );
      }

      case "ttft": {
        const offTtft = officialDisplay.ttftP50Ms;
        let diffTag: string | null = null;
        let diffGood = false;
        if (row.ttftP50 !== null && offTtft !== null && offTtft > 0) {
          if (row.ttftP50 < offTtft) {
            diffTag = fmt(r.vsOfficialFaster, {
              pct: Math.round(((offTtft - row.ttftP50) / offTtft) * 100),
            });
            diffGood = true;
          } else {
            diffTag = fmt(r.vsOfficialRatio, {
              ratio: (row.ttftP50 / offTtft).toFixed(1),
            });
          }
        }
        const series = extractTraceTtftSeries(row);
        return (
          <div className="flex items-center gap-4">
            <div className="space-y-0.5">
              <div className="flex items-baseline gap-2 font-mono tabular-nums">
                <span className="text-base font-bold text-foreground">
                  {row.ttftP50 === null ? formatMissingProbeL(row.obs, "ttft", dict) : formatMsShort(row.ttftP50)}
                </span>
                {row.ttftP95 !== null && (
                  <span className="text-[11px] text-muted-foreground">
                    P95 {formatMsShort(row.ttftP95)}
                  </span>
                )}
              </div>
              {diffTag && (
                <div
                  className={cn(
                    "font-mono text-[11px]",
                    diffGood
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-muted-foreground"
                  )}
                >
                  {diffTag}
                </div>
              )}
            </div>
            {series.length >= 2 && (
              <div className="hidden sm:block">
                <Sparkline
                  data={series}
                  width={84}
                  height={22}
                  baselineValue={offTtft ?? undefined}
                />
              </div>
            )}
          </div>
        );
      }

      case "uptime": {
        const hourlySlots = row.uptimeHourly24h.map((h) => ({
          label: `${h.hour.slice(11, 13)}:00`,
          value: h.value,
          sampleCount: h.sampleCount,
        }));
        return (
          <div className="space-y-1.5 min-w-[180px] max-w-[260px]">
            <div className="flex items-baseline gap-2 font-mono tabular-nums">
              <span
                className={cn(
                  "text-base font-bold",
                  row.uptimePrimary !== null && row.uptimePrimary >= 99.5
                    ? "text-emerald-600 dark:text-emerald-400"
                    : row.uptimePrimary !== null && row.uptimePrimary < 98
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-foreground"
                )}
              >
                {row.uptimePrimary !== null
                  ? `${row.uptimePrimary.toFixed(2)}%`
                  : formatMetricStatusL(row.uptimePrimaryMetric, dict)}
              </span>
              {row.uptime24h !== null && (
                <span className="text-[11px] text-muted-foreground">
                  24h {row.uptime24h.toFixed(1)}%
                </span>
              )}
            </div>
            {hourlySlots.length > 0 ? (
              <UptimeBar slots={hourlySlots} />
            ) : (
              row.uptimeDailyPrimary.length > 0 && (
                <UptimeBar daily={row.uptimeDailyPrimary} compact />
              )
            )}
          </div>
        );
      }

      case "price": {
        const matched = findMatchingPrice(row.station.prices, selectedModel);
        const priceLine = matched ? formatPriceLineL(matched, dict) : null;
        const offPrice = officialDisplay.blendedPrice;
        let diffTag: string | null = null;
        let cheaper = false;
        if (row.blendedPrice !== null && offPrice !== null && offPrice > 0) {
          const pct = Math.round(
            (Math.abs(offPrice - row.blendedPrice) / offPrice) * 100
          );
          if (row.blendedPrice <= offPrice) {
            diffTag = fmt(r.vsOfficialSave, { pct });
            cheaper = true;
          } else {
            diffTag = fmt(r.vsOfficialPremium, { pct });
          }
        }
        return (
          <div className="space-y-0.5">
            <div className="flex items-baseline gap-2 font-mono tabular-nums">
              <span className="text-base font-bold text-foreground">
                {row.blendedPrice !== null
                  ? `${currencySymbol}${row.blendedPrice.toFixed(2)}`
                  : "—"}
              </span>
              {row.blendedPrice !== null && (
                <span className="text-[11px] text-muted-foreground">
                  {priceUnit}
                </span>
              )}
              {diffTag && (
                <span
                  className={cn(
                    "text-[11px] font-medium",
                    cheaper
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-amber-600 dark:text-amber-400"
                  )}
                >
                  {diffTag}
                </span>
              )}
            </div>
            {priceLine && (
              <div className="font-mono text-[11px] text-muted-foreground">
                {priceLine}
              </div>
            )}
          </div>
        );
      }

      case "overall": {
        const pct =
          row.overallScore !== null
            ? Math.max(0, Math.min(100, row.overallScore))
            : 0;
        return (
          <div className="space-y-1.5 min-w-[140px] max-w-[200px]">
            <div className="font-mono text-base font-bold tabular-nums text-foreground">
              {row.overallScore !== null ? row.overallScore.toFixed(1) : "—"}
            </div>
            {row.overallScore !== null && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-indigo-500"
                  style={{ width: `${pct}%` }}
                />
              </div>
            )}
          </div>
        );
      }
    }
  };

  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Top Metric Switcher */}
      <div className="flex flex-wrap items-center gap-1.5">
        {RANKING_METRICS.map((m) => {
          const itemMeta = getRankingMeta(m, dict, uptimeDays);
          const active = m === metric;
          const href =
            selectedModel && m !== metric
              ? `/rankings/${m}?model=${encodeURIComponent(selectedModel)}`
              : `/rankings/${m}`;
          return (
            <LocaleLink
              key={m}
              href={href}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                active
                  ? "border-indigo-600/40 bg-indigo-600 text-white dark:border-indigo-400/40 dark:bg-indigo-500"
                  : "border-border bg-card text-muted-foreground hover:border-input hover:text-foreground"
              )}
            >
              {METRIC_ICONS[m]}
              <span>{itemMeta.navLabel}</span>
            </LocaleLink>
          );
        })}
      </div>

      {/* Page Header + Model Tabs */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            {meta.title}
          </h1>
          <p className="text-xs text-muted-foreground max-w-2xl">
            {meta.subtitle}
          </p>
          {metric === "overall" && (
            <p className="text-[11px] text-muted-foreground/80">
              {r.stationWideHint}
            </p>
          )}
        </div>
        <HomeModelTabs
          tabs={modelTabs}
          selectedModel={selectedModel}
          onSelectModel={setSelectedModel}
        />
      </div>

      {/* Official Direct Reference Strip */}
      {snapshot && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/25 bg-indigo-500/[0.04] px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
            <span className="inline-flex items-center gap-1.5 font-medium text-indigo-700 dark:text-indigo-300">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>
                {fmt(r.officialRefLabel, { model: activeModelMeta.name })}
              </span>
            </span>
            <span className="font-mono text-muted-foreground tabular-nums">
              {dict.leaderboard.sortFidelity} 100
            </span>
            <span className="font-mono text-muted-foreground tabular-nums">
              TTFT P50 {formatMsShort(officialDisplay.ttftP50Ms)}
            </span>
            <span className="font-mono text-muted-foreground tabular-nums">
              {fmt(r.colUptime, { days: uptimeDays })}{" "}
              {officialDisplay.uptimePrimary !== null
                ? `${officialDisplay.uptimePrimary.toFixed(2)}%`
                : "—"}
            </span>
            <span className="font-mono text-muted-foreground tabular-nums">
              {r.colPrice}{" "}
              {officialDisplay.blendedPrice !== null
                ? `${currencySymbol}${officialDisplay.blendedPrice.toFixed(2)} ${priceUnit}`
                : "—"}
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <CurrencyInlineToggle />
            <LocaleLink
              href={`/providers/${OFFICIAL_DIRECT_SLUG}`}
              className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              <span>{r.officialRefLink}</span>
              <ArrowRight className="h-3 w-3" />
            </LocaleLink>
          </div>
        </div>
      )}

      {/* Main Ranking Table */}
      {!snapshot ? (
        <Card className="p-10 text-center text-xs text-muted-foreground">
          {dict.common.noData}
        </Card>
      ) : sortedRows.length === 0 ? (
        <Card className="p-10 text-center text-xs text-muted-foreground">
          {dict.common.noStations}
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-muted/40 text-muted-foreground">
              <tr>
                <th className="w-16 px-4 py-3 font-medium">{r.colRank}</th>
                <th className="px-4 py-3 font-medium">{r.colStation}</th>
                <th className="px-4 py-3 font-medium text-foreground">
                  {renderPrimaryHeader()}
                </th>
                {metric !== "fidelity" && (
                  <th className="px-4 py-3 font-medium">
                    {dict.leaderboard.sortFidelity}
                  </th>
                )}
                {metric !== "ttft" && (
                  <th className="px-4 py-3 font-medium">TTFT P50</th>
                )}
                {metric === "ttft" && (
                  <th className="px-4 py-3 font-medium">{r.colTps}</th>
                )}
                {metric !== "uptime" && (
                  <th className="px-4 py-3 font-medium">
                    {fmt(r.colUptime, { days: uptimeDays })}
                  </th>
                )}
                {metric !== "price" && (
                  <th className="px-4 py-3 font-medium">{r.colPrice}</th>
                )}
                <th className="w-12 px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {sortedRows.map((row, index) => {
                const rank = index + 1;
                const chLabel = formatChannelLabelL(row.station, locale, dict);
                return (
                  <tr
                    key={row.station.slug}
                    className="group hover:bg-muted/30 transition-colors"
                  >
                    <td className="px-4 py-3.5 align-middle">
                      <span
                        className={cn(
                          "inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 font-mono text-xs font-semibold tabular-nums",
                          rank === 1
                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            : rank <= 3
                              ? "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
                              : "text-muted-foreground"
                        )}
                      >
                        #{rank}
                      </span>
                    </td>

                    <td className="px-4 py-3.5 align-middle">
                      <LocaleLink
                        href={`/providers/${row.station.slug}`}
                        className="flex items-center gap-3 min-w-[160px]"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-secondary/70 text-foreground">
                          <StationGlyph
                            id={getStationGlyphId(row.station.slug)}
                          />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold text-foreground group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                            {row.displayName}
                          </div>
                          <span
                            className={cn(
                              "mt-0.5 inline-block rounded border px-1.5 py-0 text-[10px] font-medium leading-4",
                              channelBadgeClass(row.station.channelType)
                            )}
                          >
                            {chLabel}
                          </span>
                        </div>
                      </LocaleLink>
                    </td>

                    <td className="px-4 py-3.5 align-middle">
                      {renderPrimaryCell(row)}
                    </td>

                    {metric !== "fidelity" && (
                      <td className="px-4 py-3.5 align-middle font-mono tabular-nums text-muted-foreground">
                        {row.fidelityScore !== null
                          ? row.fidelityScore.toFixed(1)
                          : formatMissingProbeL(row.obs, "fidelity", dict)}
                      </td>
                    )}

                    {metric !== "ttft" && (
                      <td className="px-4 py-3.5 align-middle font-mono tabular-nums text-muted-foreground">
                        {row.ttftP50 === null ? formatMissingProbeL(row.obs, "ttft", dict) : formatMsShort(row.ttftP50)}
                      </td>
                    )}

                    {metric === "ttft" && (
                      <td className="px-4 py-3.5 align-middle font-mono tabular-nums text-muted-foreground">
                        {row.tps !== null ? `${row.tps.toFixed(1)} tok/s` : formatMissingProbeL(row.obs, "tps", dict)}
                      </td>
                    )}

                    {metric !== "uptime" && (
                      <td className="px-4 py-3.5 align-middle font-mono tabular-nums text-muted-foreground">
                        {row.uptimePrimary !== null
                          ? `${row.uptimePrimary.toFixed(2)}%`
                          : formatMetricStatusL(row.uptimePrimaryMetric, dict)}
                      </td>
                    )}

                    {metric !== "price" && (
                      <td className="px-4 py-3.5 align-middle font-mono tabular-nums text-muted-foreground">
                        {row.blendedPrice !== null
                          ? `${currencySymbol}${row.blendedPrice.toFixed(2)}`
                          : "—"}
                      </td>
                    )}

                    <td className="px-4 py-3.5 align-middle text-right">
                      <LocaleLink
                        href={`/providers/${row.station.slug}`}
                        aria-label={r.detailLink}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </LocaleLink>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      {/* Related Views */}
      <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-muted-foreground">
        {metric !== "fidelity" && (
          <LocaleLink
            href="/#scatter"
            className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
          >
            <ScatterChart className="h-3.5 w-3.5" />
            <span>{r.linkScatter}</span>
          </LocaleLink>
        )}
        <LocaleLink
          href="/matrix"
          className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
        >
          <Table2 className="h-3.5 w-3.5" />
          <span>{r.linkMatrix}</span>
        </LocaleLink>
        <LocaleLink
          href="/methodology"
          className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span>{r.linkMethodology}</span>
        </LocaleLink>
      </div>
    </div>
  );
}
