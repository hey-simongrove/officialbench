"use client";

import React, { useMemo, useState } from "react";
import { ArrowRight, ChevronRight, Globe } from "lucide-react";
import { hasConfirmedCacheHit } from "@ob/contracts/format-metric";
import { useSnapshot } from "@/components/snapshot-provider";
import { OFFICIAL_DIRECT_SLUG } from "@ob/contracts/public";
import {
  formatIsoShort,
  getCapability,
  getHomeModelMeta,
  getHomeModelTabs,
  getOfficialModelDisplay,
  getSnapshotCurrencySymbol,
  getStationModelRows,
  pickTraceSample,
} from "@/components/home/home-snapshot-helpers";
import { HomeModelTabs } from "@/components/home/home-model-tabs";
import { UptimeBar, type UptimeSlot } from "@/components/charts/uptime-bar";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";
import { fmt } from "@/i18n";
import {
  formatCapabilityStatusL,
  formatChannelLabelL,
  formatScenarioL,
} from "@/i18n/format";
import { cn } from "@ob/contracts/utils";

interface ScenarioChartsProps {
  selectedModel: string;
  onSelectModel: (model: string) => void;
}

type SessionCacheMode = "coding" | "nocache";

const SESSION_MILLION_TOKENS = 0.2;

export function ScenarioCharts({
  selectedModel,
  onSelectModel,
}: ScenarioChartsProps) {
  const snapshot = useSnapshot();
  const { locale, dict } = useI18n();
  const t = dict.scenarios;
  const [sessionMode, setSessionMode] = useState<SessionCacheMode>("coding");

  const modelTabs = useMemo(() => getHomeModelTabs(snapshot), [snapshot]);
  const modelMeta = useMemo(
    () => getHomeModelMeta(snapshot, selectedModel),
    [snapshot, selectedModel]
  );
  const officialDisplay = useMemo(
    () => getOfficialModelDisplay(snapshot, selectedModel),
    [snapshot, selectedModel]
  );
  const rows = useMemo(
    () => getStationModelRows(snapshot, selectedModel),
    [snapshot, selectedModel]
  );

  const latencyPanel = useMemo(() => {
    const items: {
      slug: string;
      name: string;
      isBaseline: boolean;
      p50: number;
      p95: number | null;
      jitter: number | null;
      href: string;
    }[] = [];

    if (officialDisplay.ttftP50Ms !== null) {
      items.push({
        slug: OFFICIAL_DIRECT_SLUG,
        name: dict.common.officialDirect,
        isBaseline: true,
        p50: Math.round(officialDisplay.ttftP50Ms),
        p95: officialDisplay.ttftP95Ms === null ? null : Math.round(officialDisplay.ttftP95Ms),
        jitter: null,
        href: `/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(selectedModel)}`,
      });
    }

    for (const r of rows) {
      if (r.ttftP50 === null) continue;
      items.push({
        slug: r.station.slug,
        name: r.displayName,
        isBaseline: false,
        p50: Math.round(r.ttftP50),
        p95: r.ttftP95 === null ? null : Math.round(r.ttftP95),
        jitter: r.itlJitterMs,
        href: `/providers/${r.station.slug}`,
      });
    }

    items.sort((a, b) => a.p50 - b.p50);
    const maxMs = Math.max(...items.map((r) => r.p95 ?? r.p50), 600);
    return { rows: items, maxMs };
  }, [rows, officialDisplay, selectedModel, dict.common.officialDirect]);

  const uptimePanel = useMemo(() => {
    const items: {
      slug: string;
      name: string;
      isBaseline: boolean;
      uptime: number | null;
      sampleCount: number;
      slots: UptimeSlot[];
      href: string;
    }[] = [];

    if (officialDisplay.uptime1d !== null) {
      const offVal = officialDisplay.uptime1d;
      const offSlots: UptimeSlot[] = Array.from({ length: 24 }, (_, idx) => ({
        label: `T-${24 - idx}h`,
        value: offVal,
      }));
      items.push({
        slug: OFFICIAL_DIRECT_SLUG,
        name: dict.common.officialDirect,
        isBaseline: true,
        uptime: offVal,
        sampleCount: 0,
        slots: offSlots,
        href: `/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(selectedModel)}`,
      });
    }

    for (const r of rows) {
      const slots: UptimeSlot[] =
        r.uptimeHourly24h.length > 0
          ? r.uptimeHourly24h.map((h) => ({
              label: h.hour.slice(5),
              value: h.value,
              sampleCount: h.sampleCount,
            }))
          : Array.from({ length: 24 }, (_, idx) => ({
              label: `T-${24 - idx}h`,
              value: null,
            }));
      items.push({
        slug: r.station.slug,
        name: r.displayName,
        isBaseline: false,
        uptime: r.uptime24h,
        sampleCount: r.uptime24hMetric?.sampleCount ?? 0,
        slots,
        href: `/providers/${r.station.slug}`,
      });
    }

    items.sort((a, b) => {
      if (a.isBaseline !== b.isBaseline) return a.isBaseline ? -1 : 1;
      if (a.uptime === null && b.uptime === null) {
        return b.sampleCount - a.sampleCount;
      }
      if (a.uptime === null) return 1;
      if (b.uptime === null) return -1;
      return b.uptime - a.uptime;
    });
    return items;
  }, [rows, officialDisplay, selectedModel, dict.common.officialDirect]);

  const currencySymbol = getSnapshotCurrencySymbol(snapshot);

  const sessionCosts = useMemo(() => {
    const cacheUtil = sessionMode === "coding" ? 0.5 : 0;

    type CostRow = {
      slug: string;
      name: string;
      href: string;
      isBaseline: boolean;
      channelType: "official" | "pure-official" | "hybrid" | "reverse-pool";
      sessionCost: number | null;
      currencySymbol: "¥" | "$";
    };

    const list: CostRow[] = [];

    const offCost =
      officialDisplay.blendedPrice !== null
        ? SESSION_MILLION_TOKENS *
          officialDisplay.blendedPrice *
          (1 - cacheUtil * 0.62)
        : null;
    list.push({
      slug: OFFICIAL_DIRECT_SLUG,
      name: dict.common.officialDirect,
      href: `/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(selectedModel)}`,
      isBaseline: true,
      channelType: "official",
      sessionCost: offCost,
      currencySymbol,
    });

    for (const r of rows) {
      const cacheCap = getCapability(r.obs, "promptCaching");
      const discount = hasConfirmedCacheHit(cacheCap) ? 1 - cacheUtil * 0.62 : 1;
      const cost =
        r.blendedPrice !== null
          ? SESSION_MILLION_TOKENS * r.blendedPrice * discount
          : null;
      list.push({
        slug: r.station.slug,
        name: r.displayName,
        href: `/providers/${r.station.slug}`,
        isBaseline: false,
        channelType: r.station.channelType,
        sessionCost: cost,
        currencySymbol,
      });
    }

    const measuredCosts = list
      .map((r) => r.sessionCost)
      .filter((v): v is number => v !== null);
    const maxCost = Math.max(...measuredCosts, 0.01);
    const hasAnyPrice = measuredCosts.length > 0;

    list.sort((a, b) => {
      if (a.sessionCost === null && b.sessionCost === null) {
        return a.isBaseline ? -1 : b.isBaseline ? 1 : 0;
      }
      if (a.sessionCost === null) return 1;
      if (b.sessionCost === null) return -1;
      return a.sessionCost - b.sessionCost;
    });

    return { rows: list, maxCost, hasAnyPrice };
  }, [
    rows,
    officialDisplay,
    sessionMode,
    selectedModel,
    currencySymbol,
    dict.common.officialDirect,
  ]);

  const usageSample = useMemo(() => {
    if (snapshot) {
      const stationBySlug = new Map(snapshot.stations.map((s) => [s.slug, s]));
      const warmHits: Array<{
        station: (typeof snapshot.stations)[number];
        displayName: string;
        obs: (typeof snapshot.observations)[number];
        trace: (typeof snapshot.observations)[number]["recentTraces"][number];
      }> = [];
      for (const obs of snapshot.observations) {
        if (obs.modelId !== selectedModel) continue;
        const st = stationBySlug.get(obs.stationSlug);
        if (!st) continue;
        const cache = getCapability(obs, "promptCaching");
        if (!cache || !hasConfirmedCacheHit(cache)) continue;
        for (const tr of obs.recentTraces) {
          if (
            tr.scenario === "cache" &&
            tr.step === 2 &&
            cache.evidenceIds.includes(tr.id) &&
            tr.outcome === "ok" &&
            (tr.usage?.cachedReadTokens ?? 0) > 0
          ) {
            warmHits.push({
              station: st,
              displayName:
                rows.find((r) => r.station.slug === st.slug)?.displayName ??
                st.name,
              obs,
              trace: tr,
            });
          }
        }
      }
      if (warmHits.length > 0) {
        warmHits.sort((a, b) => b.trace.at.localeCompare(a.trace.at));
        const best = warmHits[0];
        return {
          ...best,
          cacheCap: getCapability(best.obs, "promptCaching"),
        };
      }
    }

    const preferred = pickTraceSample(
      snapshot,
      selectedModel,
      [
        "cache",
        "tools",
        "stream",
        "code",
        "reasoning",
        "instructions",
        "heartbeat",
      ],
      true
    );
    if (!preferred || preferred.obs.modelId !== selectedModel) return null;
    const cacheCap = getCapability(preferred.obs, "promptCaching");
    return {
      station: preferred.station,
      displayName: preferred.displayName,
      obs: preferred.obs,
      trace: preferred.trace,
      cacheCap,
    };
  }, [snapshot, selectedModel, rows]);

  const officialPriceHeader = officialDisplay.blendedPriceText
    ? `${officialDisplay.blendedPriceText}/1M`
    : dict.common.unmeasured;
  const officialTtftHeader =
    officialDisplay.ttftP50Ms !== null
      ? `${Math.round(officialDisplay.ttftP50Ms)}ms`
      : "—";

  return (
    <section
      id="scenarios"
      aria-label={t.title}
      className="border-y border-border/70 bg-secondary/35 py-10 sm:py-12 scroll-mt-14"
    >
      <div className="mx-auto max-w-[1440px] px-5 sm:px-8 space-y-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              {t.title}
            </h2>
            <span className="font-mono text-[13px] text-muted-foreground tabular-nums">
              {fmt(t.headerMeta, {
                model: modelMeta.name,
                price: officialPriceHeader,
                ttft: officialTtftHeader,
              })}
            </span>
          </div>

          <HomeModelTabs
            tabs={modelTabs}
            selectedModel={selectedModel}
            onSelectModel={onSelectModel}
            ariaLabel={t.switchModelAria}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* 1. TTFT P50 / P95 Range */}
          <article className="flex flex-col justify-between rounded-xl border border-border bg-card p-5 gap-4">
            <div className="space-y-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold tracking-tight text-foreground">
                    {t.ttftTitle}
                  </h3>
                  <p className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
                    {t.ttftSubtitle}
                  </p>
                </div>
                <LocaleLink
                  href={`/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(selectedModel)}`}
                  className="font-mono text-xs text-indigo-600 hover:underline dark:text-indigo-400 tabular-nums shrink-0"
                >
                  {fmt(t.ttftOfficialBadge, { ttft: officialTtftHeader })}
                </LocaleLink>
              </div>

              {latencyPanel.rows.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border/80 bg-secondary/20 px-4 py-8 text-center text-xs text-muted-foreground">
                  {fmt(t.ttftEmpty, { model: modelMeta.name })}
                </div>
              ) : (
                <div className="space-y-2">
                  {latencyPanel.rows.map((r) => {
                    const p50Pct = Math.max(
                      4,
                      Math.round((r.p50 / latencyPanel.maxMs) * 100)
                    );
                    const p95Pct = r.p95 === null ? 0 : Math.min(
                      100,
                      Math.round((r.p95 / latencyPanel.maxMs) * 100)
                    );
                    const baseLinePct =
                      officialDisplay.ttftP50Ms !== null
                        ? Math.min(
                            100,
                            Math.round(
                              (officialDisplay.ttftP50Ms / latencyPanel.maxMs) *
                                100
                            )
                          )
                        : null;

                    return (
                      <LocaleLink
                        key={r.slug}
                        href={r.href}
                        className="group grid grid-cols-[110px_1fr_92px] items-center gap-2.5 text-[13px]"
                      >
                        <span
                          className={cn(
                            "truncate font-medium group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors",
                            r.isBaseline
                              ? "text-indigo-700 dark:text-indigo-300 font-semibold"
                              : "text-foreground"
                          )}
                        >
                          {r.name}
                        </span>
                        <div className="relative h-2 w-full rounded-full bg-secondary overflow-hidden">
                          <div
                            className={cn(
                              "absolute inset-y-0 left-0 rounded-full opacity-30",
                              r.isBaseline
                                ? "bg-indigo-500"
                                : r.jitter !== null && r.jitter >= 50
                                  ? "bg-amber-500"
                                  : "bg-emerald-500"
                            )}
                            style={{ width: `${p95Pct}%` }}
                          />
                          <div
                            className={cn(
                              "relative h-full rounded-full",
                              r.isBaseline
                                ? "bg-indigo-600 dark:bg-indigo-400"
                                : r.jitter !== null && r.jitter >= 50
                                  ? "bg-amber-500"
                                  : "bg-emerald-500"
                            )}
                            style={{ width: `${p50Pct}%` }}
                          />
                          {baseLinePct !== null && (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-y-0 w-[1.5px] bg-indigo-500/60"
                              style={{ left: `${baseLinePct}%` }}
                            />
                          )}
                        </div>
                        <span className="text-right font-mono text-xs tabular-nums whitespace-nowrap text-foreground">
                          <b>{r.p50}</b>
                          <span className="text-muted-foreground">
                            {r.p95 !== null ? `/${r.p95}` : ""}ms
                          </span>
                        </span>
                      </LocaleLink>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border/70 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{t.ttftFooter}</span>
              </span>
            </div>
          </article>

          {/* 2. Last 24h Hourly Uptime */}
          <article className="flex flex-col justify-between rounded-xl border border-border bg-card p-5 gap-4">
            <div className="space-y-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold tracking-tight text-foreground">
                    {t.uptimeTitle}
                  </h3>
                  <p className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
                    {t.uptimeSubtitle}
                  </p>
                </div>
                <span className="font-mono text-xs text-muted-foreground tabular-nums shrink-0">
                  {uptimePanel.some((r) => r.uptime !== null && r.uptime < 99.5)
                    ? t.uptimeFluctuation
                    : t.uptimeMeasured}
                </span>
              </div>

              {uptimePanel.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border/80 bg-secondary/20 px-4 py-8 text-center text-xs text-muted-foreground">
                  {fmt(t.uptimeEmpty, { model: modelMeta.name })}
                </div>
              ) : (
                <div className="space-y-2">
                  {uptimePanel
                    .filter((r) => !r.isBaseline)
                    .map((r) => {
                      const rowTitle =
                        r.uptime === null
                          ? t.uptimeRowNoSample
                          : fmt(t.uptimeRowTooltip, {
                              pct: r.uptime.toFixed(2),
                              count: r.sampleCount,
                            });
                      const dotColor =
                        r.uptime === null
                          ? "bg-muted-foreground/40"
                          : r.uptime >= 99.5
                            ? "bg-[#00C875]"
                            : r.uptime >= 98
                              ? "bg-[#F59E0B]"
                              : "bg-[#FF2B55]";
                      return (
                        <LocaleLink
                          key={r.slug}
                          href={r.href}
                          title={rowTitle}
                          className="group grid grid-cols-[106px_1fr_64px] items-center gap-2.5 text-[13px]"
                        >
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <span
                              aria-hidden="true"
                              className={cn(
                                "h-1.5 w-1.5 rounded-full shrink-0",
                                dotColor
                              )}
                            />
                            <span className="truncate font-medium text-foreground group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                              {r.name}
                            </span>
                          </span>
                          <div className="min-w-0">
                            <UptimeBar slots={r.slots} />
                          </div>
                          <span className="text-right font-mono text-xs tabular-nums whitespace-nowrap">
                            {r.uptime === null ? (
                              <span className="text-muted-foreground">—</span>
                            ) : (
                              <b
                                className={cn(
                                  r.uptime < 98
                                    ? "text-[#FF2B55]"
                                    : "text-foreground"
                                )}
                              >
                                {r.uptime.toFixed(2)}%
                              </b>
                            )}
                          </span>
                        </LocaleLink>
                      );
                    })}

                  {uptimePanel
                    .filter((r) => r.isBaseline)
                    .map((r) => (
                      <div
                        key={r.slug}
                        className="border-t border-border/70 pt-2"
                      >
                        <LocaleLink
                          href={r.href}
                          title={fmt(t.uptimeOfficialTooltip, {
                            pct: r.uptime?.toFixed(2) ?? "—",
                          })}
                          className="group grid grid-cols-[106px_1fr_64px] items-center gap-2.5 text-[13px]"
                        >
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rounded-full bg-[#00C875] shrink-0"
                            />
                            <span className="truncate font-semibold text-indigo-700 dark:text-indigo-300 group-hover:underline">
                              {r.name}
                            </span>
                          </span>
                          <div className="min-w-0">
                            <UptimeBar slots={r.slots} />
                          </div>
                          <span className="text-right font-mono text-xs font-semibold tabular-nums text-foreground whitespace-nowrap">
                            {r.uptime !== null ? `${r.uptime.toFixed(2)}%` : "—"}
                          </span>
                        </LocaleLink>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-border/70 text-xs text-muted-foreground">
              <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#00C875]" />
                  ≥99.5%
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#F59E0B]" />
                  98–99.5%
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#FF2B55]" />
                  &lt;98%
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#E2EFE8] dark:bg-[#0D2B20]" />
                  {dict.common.noSample}
                </span>
              </span>
            </div>
          </article>

          {/* 3. Session Cost Estimate */}
          <article className="flex flex-col justify-between rounded-xl border border-border bg-card p-5 gap-4">
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold tracking-tight text-foreground">
                    {t.costTitle}
                  </h3>
                  <p className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
                    {t.costSubtitle}
                  </p>
                </div>
                <div className="inline-flex rounded-md border border-border bg-secondary/60 p-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSessionMode("coding")}
                    className={cn(
                      "rounded px-2 py-0.5 text-xs font-medium transition-colors cursor-pointer",
                      sessionMode === "coding"
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {t.costCache50}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSessionMode("nocache")}
                    className={cn(
                      "rounded px-2 py-0.5 text-xs font-medium transition-colors cursor-pointer",
                      sessionMode === "nocache"
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {t.costNoCache}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {sessionCosts.rows.map((r) => {
                  const pct =
                    r.sessionCost !== null
                      ? Math.max(
                          6,
                          Math.round(
                            (r.sessionCost / sessionCosts.maxCost) * 100
                          )
                        )
                      : 0;
                  return (
                    <LocaleLink
                      key={r.slug}
                      href={r.href}
                      className="group grid grid-cols-[110px_1fr_92px] items-center gap-2.5 text-[13px]"
                    >
                      <span
                        className={cn(
                          "truncate font-medium group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors",
                          r.isBaseline
                            ? "text-indigo-700 dark:text-indigo-300 font-semibold"
                            : "text-foreground"
                        )}
                      >
                        {r.name}
                      </span>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                        {r.sessionCost !== null && (
                          <div
                            className={cn(
                              "h-full rounded-full",
                              r.isBaseline
                                ? "bg-indigo-600 dark:bg-indigo-400"
                                : r.channelType === "pure-official"
                                  ? "bg-emerald-500"
                                  : r.channelType === "hybrid"
                                    ? "bg-amber-500"
                                    : "bg-red-500/80"
                            )}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        )}
                      </div>
                      <span className="text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        {r.sessionCost !== null ? (
                          <b className="font-semibold text-foreground">
                            {r.currencySymbol}
                            {r.sessionCost.toFixed(2)}
                          </b>
                        ) : (
                          <span className="text-muted-foreground">
                            {dict.common.unmeasured}
                          </span>
                        )}
                      </span>
                    </LocaleLink>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border/70 text-xs text-muted-foreground">
              <span>
                {sessionCosts.hasAnyPrice
                  ? t.costFooterMeasured
                  : t.costFooterFallback}
              </span>
            </div>
          </article>

          {/* 4. Token Billing Reconciliation Sample */}
          <article className="flex flex-col justify-between rounded-xl border border-border bg-card p-5 gap-4">
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold tracking-tight text-foreground">
                      {t.usageTitle}
                    </h3>
                    <span className="inline-flex items-center rounded border border-border bg-secondary/70 px-1.5 py-0 text-[11px] font-medium text-muted-foreground">
                      {t.usageBadge}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
                    {usageSample
                      ? `${usageSample.displayName} · ${modelMeta.name} · ${formatScenarioL(usageSample.trace.scenario, dict)} · ${formatIsoShort(usageSample.trace.at)}`
                      : fmt(t.usageEmptySub, { model: modelMeta.name })}
                  </p>
                </div>
                {usageSample && (
                  <LocaleLink
                    href={`/providers/${usageSample.station.slug}`}
                    className="inline-flex items-center gap-0.5 text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 shrink-0"
                  >
                    <span>{t.viewProfile}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </LocaleLink>
                )}
              </div>

              {usageSample && usageSample.trace.usage ? (
                <>
                  <div className="grid grid-cols-3 gap-2.5 rounded-lg border border-border/80 bg-secondary/35 p-3">
                    <div>
                      <div className="text-[11px] text-muted-foreground">
                        {t.usageInput}
                      </div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums text-foreground">
                        {usageSample.trace.usage.inputTokens ?? "—"}
                        <span className="ml-1 text-xs font-normal text-muted-foreground">
                          tokens
                        </span>
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-muted-foreground">
                        {t.usageOutput}
                      </div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums text-foreground">
                        {usageSample.trace.usage.outputTokens ?? "—"}
                        <span className="ml-1 text-xs font-normal text-muted-foreground">
                          tokens
                        </span>
                      </div>
                    </div>
                    <div className="text-right">
                      {(usageSample.trace.usage.cachedReadTokens ?? 0) === 0 &&
                      (usageSample.trace.usage.cacheWriteTokens ?? 0) > 0 ? (
                        <>
                          <div className="text-[11px] text-muted-foreground">
                            {t.usageCacheWrite}
                          </div>
                          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                            {usageSample.trace.usage.cacheWriteTokens}
                            <span className="ml-1 text-xs font-normal text-muted-foreground">
                              tokens
                            </span>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-[11px] text-muted-foreground">
                            {t.usageCachedRead}
                          </div>
                          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                            {usageSample.trace.usage.cachedReadTokens ?? "—"}
                            <span className="ml-1 text-xs font-normal text-muted-foreground">
                              tokens
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2.5 py-1.5 font-mono tabular-nums">
                      <span className="text-muted-foreground font-sans">
                        {fmt(t.usageCache30d, {
                          station: usageSample.displayName,
                        })}
                      </span>
                      <span className="font-semibold text-foreground">
                        {usageSample.cacheCap
                          ? `${formatCapabilityStatusL(usageSample.cacheCap.status, dict)}${
                              hasConfirmedCacheHit(usageSample.cacheCap) &&
                              usageSample.cacheCap.cachedReadTokens != null
                                ? fmt(t.usagePeakHit, {
                                    tokens: usageSample.cacheCap.cachedReadTokens,
                                  })
                                : ""
                            }${
                              hasConfirmedCacheHit(usageSample.cacheCap) &&
                              usageSample.cacheCap.speedupPct !== null &&
                              usageSample.cacheCap.speedupPct !== undefined
                                ? fmt(dict.leaderboard.cacheSpeedup, {
                                    sign:
                                      usageSample.cacheCap.speedupPct > 0
                                        ? "-"
                                        : "+",
                                    pct: Math.abs(
                                      usageSample.cacheCap.speedupPct
                                    ).toFixed(1),
                                  })
                                : ""
                            }`
                          : dict.common.unmeasured}
                      </span>
                    </div>

                    <div className="divide-y divide-border/60 rounded-md border border-border/70">
                      <div className="flex items-center justify-between px-2.5 py-1.5">
                        <LocaleLink
                          href={`/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(selectedModel)}`}
                          className="font-medium text-indigo-700 dark:text-indigo-300 hover:underline"
                        >
                          {dict.common.officialDirect}
                        </LocaleLink>
                        <span className="font-mono tabular-nums text-muted-foreground">
                          {officialDisplay.blendedPriceText
                            ? `${officialDisplay.blendedPriceText}/1M`
                            : t.usageOfficialUnmeasured}
                        </span>
                      </div>
                      {rows.slice(0, 2).map((r) => {
                        const c = getCapability(r.obs, "promptCaching");
                        const chLabel = formatChannelLabelL(
                          r.station,
                          locale,
                          dict
                        );
                        return (
                          <div
                            key={r.station.slug}
                            className="flex items-center justify-between px-2.5 py-1.5"
                          >
                            <LocaleLink
                              href={`/providers/${r.station.slug}`}
                              className="font-medium text-foreground hover:text-indigo-600 dark:hover:text-indigo-400"
                            >
                              {r.displayName}
                              <span className="ml-1.5 font-normal text-muted-foreground">
                                · {chLabel}
                              </span>
                            </LocaleLink>
                            <div className="flex items-center gap-3 font-mono tabular-nums">
                              <span className="text-muted-foreground">
                                {r.blendedPrice !== null
                                  ? `${currencySymbol}${r.blendedPrice.toFixed(2)}/1M`
                                  : t.usageStationPriceUnmeasured}
                              </span>
                              <span className="text-right font-medium text-foreground">
                                {c
                                  ? formatCapabilityStatusL(c.status, dict)
                                  : dict.common.unmeasured}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : (
                <div className="rounded-lg border border-dashed border-border/80 bg-secondary/20 px-4 py-8 text-center text-xs text-muted-foreground">
                  {fmt(t.usageEmptyBox, { model: modelMeta.name })}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-border/70 text-xs text-muted-foreground">
              <span>{t.usageFooterNote}</span>
              <LocaleLink
                href="/methodology#billing"
                className="inline-flex items-center gap-0.5 font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 shrink-0"
              >
                <span>{t.usageMethodologyLink}</span>
                <ArrowRight className="h-3 w-3" />
              </LocaleLink>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
