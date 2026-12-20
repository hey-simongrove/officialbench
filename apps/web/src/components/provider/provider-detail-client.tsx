"use client";

import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
} from "recharts";
import {
  ArrowLeft,
  AlertTriangle,
  CheckCircle2,
  Flag,
  ExternalLink,
  ShieldCheck,
  Clock,
  Activity,
  Cpu,
  Coins,
  Globe,
  ChevronDown,
  ChevronUp,
  Layers,
} from "lucide-react";
import {
  OFFICIAL_DIRECT_SLUG,
  PUBLIC_CAPABILITY_KEYS,
  type CapabilityKey,
  type PublicStation,
  type Snapshot,
} from "@ob/contracts/public";
import {
  channelBadgeClass,
  computeBlendedPrice,
  findMatchingPrice,
  formatIsoShort,
  formatPublicHighlights,
  formatPublicStationName,
  getCapability,
  getHomeModelMeta,
  getHomeModelTabs,
  getOfficialModelDisplay,
  getSnapshotCurrencySymbol,
  measuredValue,
} from "@/components/home/home-snapshot-helpers";
import {
  aggregateStationCapability,
  hasConfirmedCacheHit,
  getLatestStreamPoint,
} from "@ob/contracts/format-metric";
import { Button } from "@ob/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@ob/ui/card";
import { UptimeBar } from "@/components/charts/uptime-bar";
import { CapabilityStatusIcon } from "@/components/capability-status";
import { StationGlyph } from "@/components/brand/station-marks";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";
import { fmt } from "@/i18n";
import {
  formatFidelityDetailL,
  formatMissingProbeL,
  formatCapabilityNameL,
  formatCapabilityShortL,
  formatCapabilityStatusL,
  formatChannelLabelL,
  formatMetricStatusL,
  formatOutcomeL,
  formatPriceLineL,
  formatScenarioL,
  formatStationSummaryL,
} from "@/i18n/format";
import { cn, getStationGlyphId } from "@ob/contracts/utils";

export function ProviderDetailClient({
  snapshot,
  station,
}: {
  snapshot: Snapshot;
  station: PublicStation;
}) {
  const { locale, dict } = useI18n();
  const t = dict.providerDetail;
  const modelTabs = useMemo(() => getHomeModelTabs(snapshot), [snapshot]);
  const stationObs = useMemo(
    () => snapshot.observations.filter((o) => o.stationSlug === station.slug),
    [snapshot.observations, station.slug]
  );

  const defaultModelId = useMemo(() => {
    for (const tab of modelTabs) {
      if (stationObs.some((o) => o.modelId === tab.id)) return tab.id;
    }
    return modelTabs[0]?.id ?? stationObs[0]?.modelId ?? "";
  }, [modelTabs, stationObs]);

  const [selectedModel, setSelectedModel] = useState<string>(defaultModelId);
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);

  const displayName = formatPublicStationName(station);
  const channelLabel = formatChannelLabelL(station, locale, dict);
  const summaryText = formatStationSummaryL(station, locale, dict);

  const activeObs = useMemo(
    () => stationObs.find((o) => o.modelId === selectedModel) ?? null,
    [stationObs, selectedModel]
  );
  const modelMeta = useMemo(
    () => getHomeModelMeta(snapshot, selectedModel),
    [snapshot, selectedModel]
  );
  const officialDisplay = useMemo(
    () => getOfficialModelDisplay(snapshot, selectedModel),
    [snapshot, selectedModel]
  );

  const stationSummaryKpis = useMemo(() => {
    const p50s = stationObs
      .map((o) => measuredValue(o.relay.ttftP50Ms))
      .filter((v): v is number => v !== null);
    const uptimes = stationObs
      .map((o) => measuredValue(o.relay.uptime30d))
      .filter((v): v is number => v !== null);
    const verifiedCaps = PUBLIC_CAPABILITY_KEYS.filter(
      (k) => aggregateStationCapability(stationObs, k).status === "verified"
    ).length;

    const avgP50 =
      p50s.length > 0
        ? `${Math.round(p50s.reduce((s, v) => s + v, 0) / p50s.length)}ms`
        : dict.common.unmeasured;
    const avgUptime =
      uptimes.length > 0
        ? `${(uptimes.reduce((s, v) => s + v, 0) / uptimes.length).toFixed(1)}%`
        : dict.common.unmeasured;

    return [
      {
        label: t.kpiTestedModels,
        val: fmt(t.kpiTestedModelsVal, { count: stationObs.length }),
      },
      { label: t.kpiAvgTtft, val: avgP50 },
      {
        label:
          stationObs.length > 0
            ? fmt(t.kpiAvgUptimeN, { count: stationObs.length })
            : t.kpiAvgUptime,
        val: avgUptime,
      },
      {
        label: t.kpiPassedCaps,
        val: `${verifiedCaps}/${PUBLIC_CAPABILITY_KEYS.length}`,
      },
    ];
  }, [stationObs, dict.common.unmeasured, t]);

  const { highlights, riskFlags } = useMemo(() => {
    const hl: string[] =
      locale === "zh-cn" ? [...formatPublicHighlights(station.highlights)] : [];
    const risks: string[] = [];

    const cacheHitModels = stationObs
      .filter((o) => hasConfirmedCacheHit(getCapability(o, "promptCaching")))
      .map((o) => getHomeModelMeta(snapshot, o.modelId).shortName);

    for (const key of [
      "toolCalling",
      "structuredOutput",
      "extendedThinking",
      "streamingSmoothness",
      "promptCaching",
    ] as CapabilityKey[]) {
      const agg = aggregateStationCapability(stationObs, key);
      if (key === "promptCaching") {
        if (cacheHitModels.length > 0) {
          hl.push(
            fmt(t.hlCacheHit, { models: cacheHitModels.join(dict.common.comma) })
          );
        }
      } else if (agg.status === "verified") {
        hl.push(
          fmt(t.hlCapVerified, { cap: formatCapabilityNameL(key, dict) })
        );
      }
    }

    const lowUptimeModels = stationObs
      .filter((o) => {
        const u = measuredValue(o.relay.uptime30d);
        return u !== null && u < 98;
      })
      .map((o) => getHomeModelMeta(snapshot, o.modelId).shortName);

    if (lowUptimeModels.length > 0) {
      risks.push(
        fmt(t.riskLowUptime, {
          models: lowUptimeModels.join(dict.common.comma),
        })
      );
    }

    const cacheAgg = aggregateStationCapability(stationObs, "promptCaching");
    if (cacheAgg.status === "unmeasured") {
      risks.push(t.riskCacheUnmeasured);
    } else if (cacheAgg.status === "miss") {
      risks.push(t.riskCacheMiss);
    } else if (cacheAgg.status === "partial") {
      const allHit =
        cacheHitModels.length >= stationObs.length && stationObs.length > 0;
      risks.push(
        fmt(allHit ? t.riskCachePartialAll : t.riskCachePartialSome, {
          models: cacheHitModels.join(dict.common.comma),
        })
      );
    }

    if (station.prices.length === 0) {
      risks.push(t.riskNoPrices);
    }

    if (hl.length === 0) {
      hl.push(fmt(t.hlDefault, { count: stationObs.length }));
    }
    if (risks.length === 0) {
      risks.push(t.riskNone);
    }

    return { highlights: hl.slice(0, 4), riskFlags: risks.slice(0, 4) };
  }, [station.highlights, station.prices.length, stationObs, snapshot, locale, dict, t]);

  const fidelityScore = measuredValue(activeObs?.fidelityScore);
  const ttftP50 = measuredValue(activeObs?.relay.ttftP50Ms);
  const ttftP95 = measuredValue(activeObs?.relay.ttftP95Ms);
  const uptime30d = measuredValue(activeObs?.relay.uptime30d);
  const uptime7d = measuredValue(activeObs?.relay.uptime7d);
  const latestStream = getLatestStreamPoint(activeObs);
  const tps = measuredValue(latestStream?.tps);
  const itlJitterMs = measuredValue(latestStream?.itlJitterMs);
  const cacheCap = activeObs ? getCapability(activeObs, "promptCaching") : null;
  const uptimeDaily = useMemo(
    () =>
      (activeObs?.relay.uptimeDaily30d ?? [])
        .map((d) => measuredValue(d.rate))
        .filter((v): v is number => v !== null),
    [activeObs]
  );

  const currencySymbol = getSnapshotCurrencySymbol(snapshot);
  const matchedPrice = findMatchingPrice(station.prices, selectedModel);
  const blendedPrice = computeBlendedPrice(matchedPrice);
  const officialPriceRatioPct =
    blendedPrice !== null &&
    officialDisplay.blendedPrice !== null &&
    officialDisplay.blendedPrice > 0
      ? (blendedPrice / officialDisplay.blendedPrice) * 100
      : null;

  const measuredCapabilities = useMemo(
    () =>
      PUBLIC_CAPABILITY_KEYS.map((key) => {
        const item = activeObs ? getCapability(activeObs, key) : null;
        return { key, item, status: item?.status ?? ("unmeasured" as const) };
      }).filter((c) => c.status !== "unmeasured"),
    [activeObs]
  );

  const modelKpiCards = useMemo(() => {
    const cards: Array<{
      id: string;
      label: string;
      icon: React.ReactNode;
      value: React.ReactNode;
      valueClassName?: string;
      sub: React.ReactNode;
    }> = [];

    if (activeObs) {
      cards.push({
        id: "fidelity",
        label: t.cardFidelity,
        icon: <ShieldCheck className="h-3.5 w-3.5 text-indigo-500" />,
        value: fidelityScore !== null ? `${fidelityScore.toFixed(1)}%` : formatMissingProbeL(activeObs, "fidelity", dict),
        sub: formatFidelityDetailL(activeObs, dict) ?? t.cardFidelitySub,
      });
    }

    if (activeObs) {
      cards.push({
        id: "ttft",
        label: t.cardTtft,
        icon: <Clock className="h-3.5 w-3.5 text-indigo-500" />,
        value: ttftP50 !== null ? `${Math.round(ttftP50)}ms` : formatMissingProbeL(activeObs, "ttft", dict),
        sub: (
          <>
            P95 {ttftP95 !== null ? `${Math.round(ttftP95)}ms` : dict.common.unmeasured}
            {officialDisplay.ttftP50Ms !== null
              ? fmt(t.cardTtftOfficial, {
                  ms: Math.round(officialDisplay.ttftP50Ms),
                })
              : ""}
          </>
        ),
      });
    }

    if (activeObs && latestStream) {
      cards.push({
        id: "tps",
        label: t.cardTpsJitter,
        icon: <Activity className="h-3.5 w-3.5 text-indigo-500" />,
        value: tps === null ? formatMissingProbeL(activeObs, "tps", dict) : (
          <>
            {tps.toFixed(1)}{" "}
            <span className="text-xs font-normal text-muted-foreground">
              tok/s
            </span>
          </>
        ),
        sub: fmt(t.cardItlJitter, {
          val:
            itlJitterMs !== null
              ? `${Math.round(itlJitterMs)}ms`
              : dict.common.unmeasured,
        }),
      });
    }

    if (uptime30d !== null) {
      cards.push({
        id: "uptime",
        label: t.cardUptime30d,
        icon: <Layers className="h-3.5 w-3.5 text-indigo-500" />,
        value: `${uptime30d.toFixed(2)}%`,
        valueClassName:
          uptime30d < 98
            ? "text-red-600 dark:text-red-400"
            : "text-foreground",
        sub: (
          <>
            {t.cardUptime7d}{" "}
            {uptime7d !== null
              ? `${uptime7d.toFixed(2)}%`
              : formatMetricStatusL(activeObs?.relay.uptime7d, dict)}
          </>
        ),
      });
    }

    if (cacheCap && cacheCap.status !== "unmeasured") {
      cards.push({
        id: "cache",
        label: "Prompt Cache",
        icon: <Cpu className="h-3.5 w-3.5 text-indigo-500" />,
        value: formatCapabilityStatusL(cacheCap.status, dict),
        sub:
          hasConfirmedCacheHit(cacheCap) && cacheCap.speedupPct != null
            ? fmt(t.cardCacheSpeedup, {
                sign: cacheCap.speedupPct > 0 ? "-" : "+",
                pct: Math.abs(cacheCap.speedupPct).toFixed(1),
              })
            : hasConfirmedCacheHit(cacheCap) &&
                cacheCap.cachedReadTokens != null
              ? fmt(t.cardCacheRead, { tokens: cacheCap.cachedReadTokens })
              : t.cardCacheNoSample,
      });
    }

    if (blendedPrice !== null) {
      cards.push({
        id: "price",
        label: t.cardPrice,
        icon: <Coins className="h-3.5 w-3.5 text-indigo-500" />,
        value: `${currencySymbol}${blendedPrice.toFixed(2)}`,
        sub: officialDisplay.blendedPriceText
          ? fmt(t.cardPriceOfficial, {
              price: officialDisplay.blendedPriceText,
            })
          : matchedPrice
            ? formatPriceLineL(matchedPrice, dict)
            : t.cardPriceUnmeasured,
      });
    }

    return cards;
  }, [
    fidelityScore,
    activeObs,
    ttftP50,
    ttftP95,
    officialDisplay.ttftP50Ms,
    officialDisplay.blendedPriceText,
    tps,
    latestStream,
    itlJitterMs,
    uptime30d,
    uptime7d,
    cacheCap,
    blendedPrice,
    currencySymbol,
    matchedPrice,
    dict,
    t,
  ]);

  const ttftChartData = useMemo(() => {
    if (!activeObs) return [];
    return [...activeObs.recentTraces]
      .filter((tr) => tr.ttftMs !== null && Number.isFinite(tr.ttftMs))
      .sort((a, b) => a.at.localeCompare(b.at))
      .map((tr) => ({
        time: tr.at.slice(11, 16),
        fullTime: formatIsoShort(tr.at),
        scenario: formatScenarioL(tr.scenario, dict),
        providerTtft: Math.round(tr.ttftMs as number),
        baselineTtft:
          officialDisplay.ttftP50Ms !== null
            ? Math.round(officialDisplay.ttftP50Ms)
            : undefined,
      }));
  }, [activeObs, officialDisplay.ttftP50Ms, dict]);

  const modelLatencyBars = useMemo(() => {
    const items = modelTabs.map((tab) => {
      const obs = stationObs.find((o) => o.modelId === tab.id);
      const p50 = measuredValue(obs?.relay.ttftP50Ms);
      const u30 = measuredValue(obs?.relay.uptime30d);
      return {
        id: tab.id,
        name: tab.shortName,
        p50: p50 !== null ? Math.round(p50) : null,
        u30,
      };
    });
    const maxP50 = Math.max(...items.map((i) => i.p50 ?? 0), 1000);
    return { items, maxP50 };
  }, [modelTabs, stationObs]);

  const errorBreakdown = useMemo(() => {
    const e = activeObs?.relay.errors7d ?? {};
    const ok = e.ok ?? 0;
    const rate429 = e.rate_limit ?? 0;
    const up5xx = e.upstream_error ?? 0;
    const proto400 = e.protocol_error ?? 0;
    const otherErr =
      (e.truncated ?? 0) + (e.timeout ?? 0) + (e.network_error ?? 0);
    const total = ok + rate429 + up5xx + proto400 + otherErr;
    const pct = (n: number) =>
      total > 0 ? `${((n / total) * 100).toFixed(1)}%` : "—";
    return {
      total,
      items: [
        {
          label: t.err200,
          val: pct(ok),
          count: ok,
          tone: "text-emerald-600 dark:text-emerald-400",
        },
        {
          label: t.err429,
          val: pct(rate429),
          count: rate429,
          tone: "text-amber-600 dark:text-amber-400",
        },
        {
          label: t.err5xx,
          val: pct(up5xx),
          count: up5xx,
          tone: "text-red-600 dark:text-red-400",
        },
        {
          label: t.err400,
          val: pct(proto400),
          count: proto400,
          tone: "text-muted-foreground",
        },
        {
          label: t.errOther,
          val: pct(otherErr),
          count: otherErr,
          tone: "text-muted-foreground",
        },
      ],
    };
  }, [activeObs, t]);

  const latestUsageTrace = useMemo(() => {
    if (!activeObs) return null;
    return activeObs.recentTraces.find((tr) => tr.usage !== null) ?? null;
  }, [activeObs]);

  const traces = activeObs?.recentTraces ?? [];

  return (
    <div className="mx-auto max-w-[1440px] px-5 py-8 sm:px-8 space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <LocaleLink
          href="/#leaderboard"
          className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{t.backLeaderboard}</span>
        </LocaleLink>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <LocaleLink href={`/submit?tab=feedback&provider=${station.slug}`}>
              <Flag className="h-3.5 w-3.5" />
              <span>{t.feedbackBtn}</span>
            </LocaleLink>
          </Button>
          {station.websiteUrl && (
            <Button asChild variant="ghost" size="sm">
              <a
                href={station.websiteUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>{t.websiteBtn}</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-3 max-w-3xl">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-secondary/70 text-foreground shrink-0">
                <StationGlyph id={getStationGlyphId(station.slug)} />
              </span>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                    {station.websiteUrl ? (
                      <a
                        href={station.websiteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group inline-flex items-center gap-2 transition-colors hover:text-indigo-600 dark:hover:text-indigo-400"
                      >
                        <span className="underline-offset-4 group-hover:underline">
                          {displayName}
                        </span>
                        <ExternalLink className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-indigo-600 dark:group-hover:text-indigo-400" />
                      </a>
                    ) : (
                      displayName
                    )}
                  </h1>
                  <span
                    className={cn(
                      "rounded-md border px-2 py-0.5 text-xs font-medium",
                      channelBadgeClass(station.channelType)
                    )}
                  >
                    {channelLabel}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-muted-foreground">
                  <span>{fmt(t.coveredModels, { count: stationObs.length })}</span>
                  <span>·</span>
                  <span>
                    {station.sourceKind === "station"
                      ? t.sourceStation
                      : t.sourceAuto}
                  </span>
                  <span>·</span>
                  <span>
                    {fmt(t.snapshotUpdated, {
                      asOf: snapshot.asOf.replace("T", " ").slice(0, 16),
                    })}
                  </span>
                </div>
              </div>
            </div>
            <p className="max-w-[65ch] text-sm leading-relaxed text-muted-foreground">
              {summaryText}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 shrink-0">
            {stationSummaryKpis.map((s) => (
              <div
                key={s.label}
                className="rounded-lg border border-border bg-background/70 px-3.5 py-2.5 text-center min-w-[92px]"
              >
                <div className="text-xs text-muted-foreground">{s.label}</div>
                <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-foreground">
                  {s.val}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 border-t border-border/70 pt-4 md:grid-cols-2">
          <div className="space-y-2">
            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              {t.highlightsTitle}
            </div>
            <ul className="space-y-1.5 text-[13px] text-foreground">
              {highlights.map((h) => (
                <li key={h} className="flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  <span>{h}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="space-y-2">
            <div className="text-xs font-semibold text-amber-700 dark:text-amber-400">
              {t.risksTitle}
            </div>
            <ul className="space-y-1.5 text-[13px] text-foreground">
              {riskFlags.map((r) => (
                <li key={r} className="flex items-start gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
                  <span>{r}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <div className="flex w-full min-w-0 max-w-full items-center gap-2 overflow-x-auto lg:w-auto">
          <span className="text-[13px] font-medium text-muted-foreground shrink-0">
            {t.switchModelLabel}
          </span>
          {modelTabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSelectedModel(item.id);
                setExpandedTraceId(null);
              }}
              className={cn(
                "rounded-md border px-3 py-1.5 text-[13px] font-medium transition-colors shrink-0 cursor-pointer",
                selectedModel === item.id
                  ? "border-indigo-600 bg-indigo-600 text-white dark:border-indigo-500 dark:bg-indigo-500"
                  : "border-border bg-background text-muted-foreground hover:text-foreground"
              )}
            >
              {item.name}
            </button>
          ))}
        </div>
        <LocaleLink
          href={`/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(selectedModel)}`}
          className="font-mono text-xs text-indigo-600 hover:underline dark:text-indigo-400"
        >
          {fmt(t.controlGroup, { model: modelMeta.shortName })}
        </LocaleLink>
      </div>

      {modelKpiCards.length > 0 && (
        <div
          className={cn(
            "grid grid-cols-2 gap-3.5 sm:grid-cols-3",
            modelKpiCards.length >= 6
              ? "lg:grid-cols-6"
              : modelKpiCards.length === 5
                ? "lg:grid-cols-5"
                : modelKpiCards.length === 4
                  ? "lg:grid-cols-4"
                  : "lg:grid-cols-3"
          )}
        >
          {modelKpiCards.map((card) => (
            <Card key={card.id} className="p-4 sm:p-5 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{card.label}</span>
                {card.icon}
              </div>
              <div
                className={cn(
                  "font-mono text-xl font-bold tabular-nums",
                  card.valueClassName ?? "text-foreground"
                )}
              >
                {card.value}
              </div>
              <div className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                {card.sub}
              </div>
            </Card>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">
                  {fmt(t.ttftTrendTitle, { model: modelMeta.shortName })}
                </CardTitle>
                <CardDescription className="mt-1 text-[13px]">
                  {fmt(t.ttftTrendDesc, { name: displayName })}
                </CardDescription>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  {displayName}
                </span>
                {officialDisplay.ttftP50Ms !== null && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-0.5 w-3 border-t-2 border-dashed border-indigo-500" />
                    {dict.common.officialDirect}
                  </span>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {ttftChartData.length === 0 ? (
              <div className="flex h-[260px] items-center justify-center rounded-lg border border-dashed border-border/80 bg-secondary/20 text-xs text-muted-foreground">
                {fmt(t.ttftTrendEmpty, { model: modelMeta.name })}
              </div>
            ) : (
              <div className="h-[260px] w-full pt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={ttftChartData}
                    margin={{ top: 8, right: 12, left: 6, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="ttftGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="5%"
                          stopColor="#10b981"
                          stopOpacity={0.22}
                        />
                        <stop
                          offset="95%"
                          stopColor="#10b981"
                          stopOpacity={0.0}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(148,163,184,0.22)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="time"
                      tick={{ fontSize: 11, fill: "#64748b" }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "#64748b" }}
                      tickLine={false}
                      axisLine={false}
                      width={56}
                      unit="ms"
                    />
                    <RechartsTooltip
                      contentStyle={{
                        backgroundColor: "var(--popover)",
                        borderColor: "var(--border)",
                        borderRadius: "8px",
                        fontSize: "12px",
                        fontFamily: "var(--font-mono)",
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="providerTtft"
                      name={`${displayName} TTFT (ms)`}
                      stroke="#10b981"
                      strokeWidth={2}
                      fill="url(#ttftGrad)"
                      isAnimationActive={false}
                    />
                    {officialDisplay.ttftP50Ms !== null && (
                      <Line
                        type="monotone"
                        dataKey="baselineTtft"
                        name={t.ttftBaselineLegend}
                        stroke="#4f46e5"
                        strokeWidth={1.75}
                        strokeDasharray="4 4"
                        dot={false}
                        isAnimationActive={false}
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-1.5 text-base">
              <Globe className="h-4 w-4 text-indigo-500" />
              <span>{t.crossModelTitle}</span>
            </CardTitle>
            <CardDescription className="text-[13px]">
              {t.crossModelDesc}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 pt-2">
            {modelLatencyBars.items.map((item) => {
              const barPct =
                item.p50 !== null
                  ? Math.min(
                      100,
                      Math.max(
                        6,
                        Math.round((item.p50 / modelLatencyBars.maxP50) * 100)
                      )
                    )
                  : 0;
              const isSelected = item.id === selectedModel;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedModel(item.id);
                    setExpandedTraceId(null);
                  }}
                  className="w-full space-y-1 text-left cursor-pointer group"
                >
                  <div className="flex items-center justify-between text-[13px]">
                    <span
                      className={cn(
                        "font-medium transition-colors group-hover:text-indigo-600 dark:group-hover:text-indigo-400",
                        isSelected &&
                          "text-indigo-700 dark:text-indigo-300 font-semibold"
                      )}
                    >
                      {item.name}
                    </span>
                    <div className="flex items-center gap-2.5 font-mono text-xs tabular-nums">
                      <span className="text-muted-foreground">
                        {item.u30 !== null
                          ? `${item.u30.toFixed(1)}%`
                          : dict.common.unmeasured}
                      </span>
                      <span className="font-semibold text-foreground w-16 text-right">
                        {item.p50 !== null
                          ? `${item.p50}ms`
                          : dict.common.unmeasured}
                      </span>
                    </div>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                    {item.p50 !== null && (
                      <div
                        className={cn(
                          "h-full rounded-full",
                          isSelected
                            ? "bg-indigo-500"
                            : item.p50 <= 2500
                              ? "bg-emerald-500"
                              : "bg-amber-500"
                        )}
                        style={{ width: `${barPct}%` }}
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">
                {t.uptimeTimelineTitle}
              </CardTitle>
              <span
                className={cn(
                  "font-mono text-[13px] font-semibold tabular-nums",
                  uptime30d !== null
                    ? uptime30d < 98
                      ? "text-red-600 dark:text-red-400"
                      : "text-emerald-600 dark:text-emerald-400"
                    : "text-muted-foreground"
                )}
              >
                30d SLA{" "}
                {uptime30d !== null
                  ? `${uptime30d.toFixed(2)}%`
                  : formatMetricStatusL(activeObs?.relay.uptime30d, dict)}
              </span>
            </div>
            <CardDescription className="text-[13px]">
              {t.uptimeTimelineDesc}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-2">
            {uptimeDaily.length > 0 ? (
              <UptimeBar daily={uptimeDaily} compact={false} />
            ) : (
              <div className="rounded-lg border border-dashed border-border/80 bg-secondary/20 px-4 py-5 text-center text-xs text-muted-foreground">
                {t.uptimeTimelineEmpty}
              </div>
            )}
            <div className="flex items-center justify-between font-mono text-xs text-muted-foreground">
              <span>{t.uptimeWindow30d}</span>
              <span>{t.uptimeLegend}</span>
              <span>{t.uptimeToday}</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 border-t border-border pt-4">
              {errorBreakdown.items.map((err) => (
                <div
                  key={err.label}
                  className="rounded-lg border border-border bg-muted/30 p-2.5"
                >
                  <div className="text-xs text-muted-foreground">
                    {err.label}
                  </div>
                  <div
                    className={cn(
                      "mt-0.5 font-mono text-sm font-semibold tabular-nums",
                      err.tone
                    )}
                  >
                    {err.val}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t.priceAuditTitle}</CardTitle>
            <CardDescription className="text-[13px]">
              {t.priceAuditDesc}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3.5 pt-2 text-[13px]">
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3.5 py-2.5">
              <span className="text-muted-foreground">{t.planLabel}</span>
              <span className="font-mono font-medium text-foreground">
                {matchedPrice ? matchedPrice.planLabel : dict.common.unmeasured}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-lg border border-border p-3">
                <div className="text-xs text-muted-foreground">
                  {t.stationBlendedPrice}
                </div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums">
                  {blendedPrice !== null ? (
                    <>
                      {currencySymbol}
                      {blendedPrice.toFixed(2)}
                      <span className="text-xs font-normal text-muted-foreground">
                        {" "}
                        /1M
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">
                      {dict.common.unmeasured}
                    </span>
                  )}
                </div>
              </div>
              <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/5 p-3">
                <div className="text-xs text-indigo-700 dark:text-indigo-300">
                  {t.officialBlendedPrice}
                </div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
                  {officialDisplay.blendedPriceText ? (
                    <>
                      {officialDisplay.blendedPriceText}
                      <span className="text-xs font-normal opacity-80">
                        {" "}
                        /1M
                      </span>
                    </>
                  ) : (
                    <span>{dict.common.unmeasured}</span>
                  )}
                </div>
              </div>
            </div>
            {officialPriceRatioPct !== null && (
              <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3.5 py-2.5">
                <span className="text-muted-foreground">{t.priceRatioLabel}</span>
                <span
                  className={cn(
                    "font-mono font-semibold tabular-nums",
                    officialPriceRatioPct < 100
                      ? "text-emerald-600 dark:text-emerald-400"
                      : officialPriceRatioPct > 100
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-foreground"
                  )}
                >
                  {Number(officialPriceRatioPct.toFixed(1))}%
                </span>
              </div>
            )}
            <div className="rounded-lg border border-border p-3.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  {t.latestUsageLabel}
                </span>
                <span className="font-mono text-xs font-medium tabular-nums text-foreground">
                  {latestUsageTrace?.usage
                    ? `${dict.common.priceInPrefix} ${latestUsageTrace.usage.inputTokens ?? "—"} / ${dict.common.priceOutPrefix} ${latestUsageTrace.usage.outputTokens ?? "—"} tok`
                    : t.usageNone}
                </span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {latestUsageTrace?.usage?.cachedReadTokens
                  ? fmt(t.usageCachedDesc, {
                      tokens: latestUsageTrace.usage.cachedReadTokens,
                    })
                  : t.usageDefaultDesc}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {measuredCapabilities.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t.l2Title}</CardTitle>
            <CardDescription className="text-[13px]">{t.l2Desc}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {measuredCapabilities.map(({ key, item, status }) => (
                <div
                  key={key}
                  className="flex items-start gap-3 rounded-lg border border-border bg-muted/20 p-3.5"
                >
                  <CapabilityStatusIcon
                    status={status}
                    className="mt-0.5 shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[13px] font-semibold text-foreground">
                        {formatCapabilityNameL(key, dict)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {formatCapabilityShortL(status, dict)}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {item?.thinking
                        ? fmt(dict.zones.thinkingDetail, { ...item.thinking })
                        : item?.note || t.l2PendingNote}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">{t.tracesTitle}</CardTitle>
              <CardDescription className="mt-1 text-[13px]">
                {t.tracesDesc}
              </CardDescription>
            </div>
            <span className="font-mono text-xs text-muted-foreground">
              {fmt(t.tracesCount, { count: traces.length })}
            </span>
          </div>
        </CardHeader>
        <CardContent>
          {traces.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border/80 bg-secondary/20 px-4 py-8 text-center text-xs text-muted-foreground">
              {fmt(t.tracesEmpty, { model: modelMeta.name })}
            </div>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border overflow-hidden">
              {traces.map((tr) => {
                const expanded = expandedTraceId === tr.id;
                const isOk = tr.outcome === "ok";
                const scenarioLabel = formatScenarioL(tr.scenario, dict);
                const outcomeLabel = formatOutcomeL(tr.outcome, dict);

                return (
                  <div key={tr.id} className="bg-card">
                    <button
                      type="button"
                      onClick={() => setExpandedTraceId(expanded ? null : tr.id)}
                      className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left font-mono text-xs hover:bg-muted/40 transition-colors cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 font-semibold",
                            isOk
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                          )}
                        >
                          {outcomeLabel}
                        </span>
                        <span className="text-muted-foreground">
                          {formatIsoShort(tr.at)}
                        </span>
                        <span className="font-sans font-semibold text-foreground">
                          {scenarioLabel}
                        </span>
                        {tr.httpCode !== null && (
                          <span className="rounded border border-border px-1.5 py-0 text-muted-foreground">
                            HTTP {tr.httpCode}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span>
                          {tr.ttftMs !== null
                            ? `TTFT ${Math.round(tr.ttftMs)}ms`
                            : "TTFT —"}
                        </span>
                        {tr.usage?.cachedReadTokens != null &&
                          tr.usage.cachedReadTokens > 0 && (
                            <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                              {t.traceCacheReadTag}
                            </span>
                          )}
                        {expanded ? (
                          <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                        )}
                      </div>
                    </button>

                    {expanded && (
                      <div className="border-t border-border bg-muted/25 px-4 py-3.5 space-y-3 text-xs">
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 font-mono">
                          <div className="rounded border border-border bg-card px-3 py-2">
                            <div className="font-sans text-muted-foreground">
                              {t.traceSummaryLabel}
                            </div>
                            <div className="mt-1 font-sans text-foreground">
                              {tr.summary || t.traceSummaryDefault}
                            </div>
                          </div>
                          <div className="rounded border border-border bg-card px-3 py-2">
                            <div className="font-sans text-muted-foreground">
                              {t.traceUsageLabel}
                            </div>
                            <div className="mt-1 text-foreground tabular-nums">
                              {tr.usage
                                ? `${dict.common.priceInPrefix} ${tr.usage.inputTokens ?? "—"} / ${dict.common.priceOutPrefix} ${tr.usage.outputTokens ?? "—"} tok`
                                : t.traceNoUsage}
                            </div>
                          </div>
                          <div className="rounded border border-border bg-card px-3 py-2">
                            <div className="font-sans text-muted-foreground">
                              {t.traceCacheReasoningLabel}
                            </div>
                            <div className="mt-1 text-foreground tabular-nums">
                              {fmt(t.traceCacheReasoningVal, {
                                cache: tr.usage?.cachedReadTokens ?? "—",
                                reasoning: tr.usage?.reasoningTokens ?? 0,
                              })}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
