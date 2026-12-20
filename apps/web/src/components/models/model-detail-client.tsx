"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Layers,
  Mic,
  Sparkles,
  Type,
  Video,
  Zap,
  Activity,
  Gauge,
  Trophy,
  SlidersHorizontal,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  OFFICIAL_DIRECT_SLUG,
  type DisplayCurrency,
  type OfficialModelProfile,
  type PublicModel,
  type Snapshot,
} from "@ob/contracts/public";
import {
  formatCurrencyPer1M,
  formatTokensCount,
} from "@ob/contracts/format-metric";
import { Card } from "@ob/ui/card";
import { Badge } from "@ob/ui/badge";
import { Button } from "@ob/ui/button";
import { UptimeBar } from "@/components/charts/uptime-bar";
import { vendorStatusClass } from "@/components/official/official-overview-card";
import { getCapability } from "@/components/home/home-snapshot-helpers";
import { cn } from "@ob/contracts/utils";
import {
  BENCHMARK_ORDER,
  buildModelAggregateView,
  buildModelCompareHref,
  buildModelDetailHref,
  computeParetoFrontier,
  formatContextShort,
  formatLatencyAuto,
  formatPriceOrDash,
  getLabVisual,
  getVendorAccent,
  type CatalogBenchmarkPeer,
} from "@/components/models/model-helpers";
import { ParetoFrontierChart } from "@/components/models/pareto-frontier-chart";
import { IntelligenceRankingChart } from "@/components/models/intelligence-ranking-chart";
import {
  ModelDegradationSection,
  type ModelDegradationData,
} from "@/components/degradation/model-degradation-section";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";
import { fmt } from "@/i18n";
import {
  formatMissingProbeL,
  formatBenchmarkMetaL,
  formatChannelLabelL,
  formatDesignArenaCategoryL,
  formatDurationSecondsL,
  formatIncidentCountTextL,
  formatModalityL,
  formatParameterLabelL,
  formatReleaseDateL,
  formatVendorStatusL,
  formatVendorUptimeL,
} from "@/i18n/format";

interface ModelDetailClientProps {
  snapshot: Snapshot;
  currency: DisplayCurrency;
  model: PublicModel;
  profile: OfficialModelProfile | null;
  allProfiles: Record<string, OfficialModelProfile>;
  benchmarkPeers: CatalogBenchmarkPeer[];
  degradation?: ModelDegradationData | null;
}

type ProviderSortKey = "default" | "price" | "ttft" | "uptime";
type PercentileKey = "p50" | "p75" | "p90" | "p95" | "p99";

function ModalityIcon({ name }: { name: string }) {
  switch (name) {
    case "image":
      return <ImageIcon className="h-3.5 w-3.5" />;
    case "file":
      return <FileText className="h-3.5 w-3.5" />;
    case "audio":
      return <Mic className="h-3.5 w-3.5" />;
    case "video":
      return <Video className="h-3.5 w-3.5" />;
    default:
      return <Type className="h-3.5 w-3.5" />;
  }
}

function getStationModelPriceNums(
  station: Snapshot["stations"][number],
  modelId: string
): { input: number | null; output: number | null; cacheRead: number | null } {
  const row =
    station.prices.find((p) => p.modelId === modelId) ??
    station.prices.find((p) => p.modelId === null) ??
    null;
  if (!row || row.unit !== "per1mTokens") {
    return { input: null, output: null, cacheRead: null };
  }
  const toNum = (s: string | null | undefined) => {
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  };
  return {
    input: toNum(row.inputAmount),
    output: toNum(row.outputAmount),
    cacheRead: toNum(row.cacheInputAmount),
  };
}

export function ModelDetailClient({
  snapshot,
  currency,
  model,
  profile,
  allProfiles,
  benchmarkPeers,
  degradation,
}: ModelDetailClientProps) {
  const { locale, dict } = useI18n();
  const t = dict.modelDetail;
  const [copied, setCopied] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [providerSort, setProviderSort] = useState<ProviderSortKey>("default");
  const [requestedPercentile, setPercentile] = useState<PercentileKey>("p50");
  const percentiles = (["p50", "p75", "p90", "p95", "p99"] as const).filter(key =>
    profile?.endpoints?.some(ep => ep.latencyMs[key] != null || ep.throughputTps[key] != null)
  );
  const percentile = percentiles.includes(requestedPercentile) ? requestedPercentile : percentiles[0] ?? "p50";

  const sectionAnchors = [
    { id: "ranking", label: t.anchorRanking },
    { id: "providers", label: t.anchorProviders },
    { id: "pricing", label: t.anchorPricing },
    { id: "performance", label: t.anchorPerformance },
    { id: "uptime", label: t.anchorUptime },
    ...(degradation
      ? [{ id: "degradation", label: dict.nav.modelDegradation }]
      : []),
    { id: "benchmarks", label: t.anchorBenchmarks },
    { id: "specs", label: t.anchorSpecs },
  ];

  const view = useMemo(
    () => buildModelAggregateView(snapshot, model, profile),
    [snapshot, model, profile]
  );

  const vendorAccent = getVendorAccent(model.vendor);
  const comparePartner = useMemo(() => {
    const others = snapshot.models.filter((m) => m.id !== model.id);
    return (
      others.find((m) => m.vendor !== model.vendor) ?? others[0] ?? null
    );
  }, [snapshot.models, model]);

  const upstreamSlug =
    profile?.upstreamId ?? `${model.vendor.toLowerCase()}/${model.id}`;

  const handleCopySlug = () => {
    void navigator.clipboard?.writeText(upstreamSlug).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  const sortedRelayRows = useMemo(() => {
    const rows = [...view.relayRows];
    if (providerSort === "price") {
      rows.sort((a, b) => (a.blendedPrice ?? 1e9) - (b.blendedPrice ?? 1e9));
    } else if (providerSort === "ttft") {
      rows.sort((a, b) => (a.ttftP50 ?? 1e9) - (b.ttftP50 ?? 1e9));
    } else if (providerSort === "uptime") {
      rows.sort((a, b) => (b.uptimePrimary ?? -1) - (a.uptimePrimary ?? -1));
    }
    return rows;
  }, [view.relayRows, providerSort]);

  const priceChartData = useMemo(() => {
    const items: Array<{ name: string; blended: number; isOfficial: boolean }> =
      [];
    if (view.blendedPer1M !== null) {
      items.push({
        name: dict.common.officialDirect,
        blended: view.blendedPer1M,
        isOfficial: true,
      });
    }
    for (const r of view.relayRows) {
      if (r.blendedPrice !== null) {
        items.push({
          name: r.displayName,
          blended: r.blendedPrice,
          isOfficial: false,
        });
      }
    }
    return items.sort((a, b) => a.blended - b.blended);
  }, [view, dict.common.officialDirect]);

  const ttftChartData = useMemo(() => {
    const items: Array<{ name: string; ttft: number; isOfficial: boolean }> = [];
    if (view.ttftP50Ms !== null) {
      items.push({
        name: t.officialEndpointBar,
        ttft: Math.round(view.ttftP50Ms),
        isOfficial: true,
      });
    }
    for (const r of view.relayRows) {
      if (r.ttftP50 !== null) {
        items.push({
          name: r.displayName,
          ttft: Math.round(r.ttftP50),
          isOfficial: false,
        });
      }
    }
    return items.sort((a, b) => a.ttft - b.ttft);
  }, [view, t.officialEndpointBar]);

  const officialPercentiles = useMemo(() => {
    const m = view.official?.metrics;
    if (!m) return [];
    const pairs: Array<{ label: string; ms: number | null }> = [
      { label: "P50", ms: m.ttftP50Ms?.value ?? null },
      { label: "P75", ms: m.ttftP75Ms?.value ?? null },
      { label: "P90", ms: m.ttftP90Ms?.value ?? null },
      { label: "P95", ms: m.ttftP95Ms?.value ?? null },
      { label: "P99", ms: m.ttftP99Ms?.value ?? null },
    ];
    return pairs.filter((p): p is { label: string; ms: number } => p.ms !== null);
  }, [view.official]);

  const benchmarkRows = useMemo(() => {
    const aa = profile?.artificialAnalysis ?? {};
    const keys = [
      ...BENCHMARK_ORDER.filter((k) => aa[k] !== undefined),
      ...Object.keys(aa).filter(
        (k) => !(BENCHMARK_ORDER as readonly string[]).includes(k)
      ),
    ];
    return keys.map((key) => {
      const score = aa[key];
      const peerScores = snapshot.models
        .map((m) => allProfiles[m.id]?.artificialAnalysis?.[key])
        .filter((v): v is number => typeof v === "number");
      const sortedPeers = [...peerScores].sort((a, b) => b - a);
      const rank = sortedPeers.length > 1 ? sortedPeers.indexOf(score) + 1 : null;
      const meta = formatBenchmarkMetaL(key, dict);
      return {
        key,
        score,
        rank,
        totalPeers: sortedPeers.length,
        ...meta,
      };
    });
  }, [profile, snapshot.models, allProfiles, dict]);

  const vendorData = view.official?.vendorData ?? null;
  const incidentSummary = formatIncidentCountTextL(vendorData, dict);
  const recent30dIncidents = useMemo(() => {
    if (!vendorData) return [];
    const winStart = vendorData.incidentCoverage?.windowStart;
    return (vendorData.incidents ?? []).filter(
      (inc) => !winStart || inc.startedAt >= winStart
    );
  }, [vendorData]);

  const description = profile?.description ?? null;
  const descIsLong = (description?.length ?? 0) > 210;

  const intelSpotlight = useMemo(() => {
    const score = profile?.artificialAnalysis?.intelligence_index ?? null;
    const sortedPeers = [...benchmarkPeers]
      .filter((p) => p.artificialAnalysis.intelligence_index !== undefined)
      .sort(
        (a, b) =>
          (b.artificialAnalysis.intelligence_index ?? 0) -
          (a.artificialAnalysis.intelligence_index ?? 0)
      );
    const globalRank =
      score !== null
        ? sortedPeers.findIndex(
            (p) =>
              p.localModelId === model.id ||
              p.id.toLowerCase() === upstreamSlug.toLowerCase()
          ) + 1
        : null;

    const paretoInput = benchmarkPeers
      .filter(
        (p) =>
          p.artificialAnalysis.intelligence_index !== undefined &&
          p.blendedPer1M !== null &&
          p.blendedPer1M > 0
      )
      .map((p) => ({
        id: p.id,
        price: p.blendedPer1M!,
        score: p.artificialAnalysis.intelligence_index!,
      }));
    const { frontierIds } = computeParetoFrontier(paretoInput);
    const curPeer = benchmarkPeers.find(
      (p) =>
        p.localModelId === model.id ||
        p.id.toLowerCase() === upstreamSlug.toLowerCase()
    );
    const isPareto = curPeer ? frontierIds.has(curPeer.id) : false;

    const subScores = benchmarkRows
      .filter((r) => r.key !== "intelligence_index")
      .slice(0, 3);

    return {
      score,
      globalRank: globalRank && globalRank > 0 ? globalRank : null,
      totalRanked: sortedPeers.length,
      isPareto,
      subScores,
    };
  }, [profile, benchmarkPeers, model.id, upstreamSlug, benchmarkRows]);

  const currentLab = upstreamSlug.split("/")[0].toLowerCase();
  const currentLabVis = getLabVisual(currentLab);

  return (
    <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <nav className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <LocaleLink href="/models" className="hover:text-foreground transition-colors">
          {t.breadcrumbModels}
        </LocaleLink>
        <span>/</span>
        <span>{model.vendor}</span>
        <span>/</span>
        <span className="text-foreground font-medium">{model.displayName}</span>
      </nav>

      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
                {model.vendor}: {model.displayName}
              </h1>
              <span
                className={cn(
                  "rounded-md border px-2 py-0.5 text-xs font-medium",
                  vendorAccent.badge
                )}
              >
                {model.vendor}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={handleCopySlug}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary/60 px-2 py-1 font-mono text-[12px] text-muted-foreground hover:text-foreground hover:border-input transition-colors cursor-pointer"
                title={t.copyModelIdTitle}
              >
                <span>{upstreamSlug}</span>
                {copied ? (
                  <Check className="h-3 w-3 text-emerald-500" />
                ) : (
                  <Copy className="h-3 w-3 opacity-70" />
                )}
              </button>
              {profile?.canonicalSlug && profile.canonicalSlug !== upstreamSlug && (
                <span className="font-mono text-[11px] text-muted-foreground">
                  {fmt(t.versionPrefix, {
                    ver: profile.canonicalSlug.split("/").pop() ?? "",
                  })}
                </span>
              )}
              {profile?.reasoning?.mandatory && (
                <Badge variant="baseline" className="text-[11px]">
                  <Sparkles className="h-3 w-3 mr-1" />
                  {t.mandatoryReasoning}
                </Badge>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {comparePartner && (
              <Button asChild variant="baseline" size="sm" className="h-8 text-xs">
                <LocaleLink
                  href={buildModelCompareHref(
                    model,
                    profile,
                    comparePartner,
                    allProfiles[comparePartner.id]
                  )}
                >
                  <ArrowLeftRight className="h-3.5 w-3.5 mr-1.5" />
                  {t.compareModelBtn}
                </LocaleLink>
              </Button>
            )}
            <Button asChild variant="outline" size="sm" className="h-8 text-xs">
              <LocaleLink
                href={`/?model=${encodeURIComponent(model.id)}#leaderboard`}
              >
                {t.findStationsBtn}
              </LocaleLink>
            </Button>
            <Button asChild variant="outline" size="sm" className="h-8 text-xs">
              <LocaleLink
                href={`/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(model.id)}`}
              >
                {t.officialOverviewBtn}
              </LocaleLink>
            </Button>
          </div>
        </div>

        {description && (
          <div className="max-w-4xl text-sm leading-relaxed text-muted-foreground">
            <p className={!descExpanded && descIsLong ? "line-clamp-2" : undefined}>
              {description}
            </p>
            {descIsLong && (
              <button
                type="button"
                onClick={() => setDescExpanded((v) => !v)}
                className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                {descExpanded ? (
                  <>
                    {t.collapseDesc} <ChevronUp className="h-3 w-3" />
                  </>
                ) : (
                  <>
                    {t.expandDesc} <ChevronDown className="h-3 w-3" />
                  </>
                )}
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1">
          <Card className="lg:col-span-5 p-5 relative overflow-hidden border-indigo-500/30 bg-gradient-to-br from-indigo-500/[0.06] via-card to-card flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                  <Sparkles className="h-3.5 w-3.5" />
                  {t.aaIndexTitle}
                </span>
                <div className="flex items-center gap-1.5">
                  {intelSpotlight.globalRank !== null && (
                    <span className="rounded-md bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                      {fmt(t.globalRank, { rank: intelSpotlight.globalRank })}
                    </span>
                  )}
                  {intelSpotlight.isPareto && (
                    <span className="rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                      {t.paretoOptimal}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-baseline gap-2.5 tabular-nums">
                <span className="font-mono text-5xl sm:text-6xl font-bold tracking-tight text-foreground">
                  {intelSpotlight.score !== null
                    ? intelSpotlight.score.toFixed(1)
                    : "—"}
                </span>
                <span className="font-mono text-base text-muted-foreground">
                  / 100
                </span>
              </div>

              {intelSpotlight.score !== null && (
                <div className="space-y-1">
                  <div className="h-2.5 w-full rounded-full bg-secondary overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(4, intelSpotlight.score))}%`,
                        background: `linear-gradient(90deg, #4f46e5 0%, ${currentLabVis.color} 100%)`,
                      }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>{t.aaScoreSub}</span>
                    <a
                      href="#ranking"
                      className="text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 ml-2"
                    >
                      {t.viewRankingLink}
                    </a>
                  </div>
                </div>
              )}

              {intelSpotlight.subScores.length > 0 && (
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border/60 tabular-nums">
                  {intelSpotlight.subScores.map((sub) => (
                    <div
                      key={sub.key}
                      className="rounded-lg border border-border/70 bg-background/70 px-2.5 py-2"
                    >
                      <div className="text-[10px] text-muted-foreground truncate">
                        {sub.shortLabel}
                      </div>
                      <div className="mt-0.5 flex items-baseline justify-between gap-1">
                        <span className="font-mono text-base font-semibold text-foreground">
                          {sub.score.toFixed(1)}
                        </span>
                        {sub.rank !== null && (
                          <span className="font-mono text-[10px] text-muted-foreground">
                            #{sub.rank}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/60 text-xs tabular-nums">
              <div>
                <div className="text-[10px] text-muted-foreground">
                  {t.blendedRefPrice}
                </div>
                <div className="font-mono font-semibold text-foreground mt-0.5">
                  {formatPriceOrDash(view.blendedPer1M, currency)}
                  <span className="text-[10px] font-normal text-muted-foreground ml-0.5">
                    /1M
                  </span>
                </div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground">
                  {t.officialSpeedTtft}
                </div>
                <div className="font-mono font-semibold text-foreground mt-0.5">
                  {view.tpsP50 !== null ? `${view.tpsP50.toFixed(0)} tok/s` : "—"}
                  <span className="text-[10px] font-normal text-muted-foreground ml-1">
                    · {formatLatencyAuto(view.ttftP50Ms)}
                  </span>
                </div>
              </div>
            </div>
          </Card>

          <div className="lg:col-span-7">
            <ParetoFrontierChart
              peers={benchmarkPeers}
              currentModel={{
                id: model.id,
                upstreamId: profile?.upstreamId,
                name: model.displayName,
                lab: currentLab,
              }}
              currency={currency}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-border bg-card p-3.5 space-y-1">
            <div className="text-[11px] text-muted-foreground">
              {t.specPriceTitle}
            </div>
            <div className="font-mono text-base font-semibold tabular-nums text-foreground">
              {formatPriceOrDash(view.inputPer1M, currency)}{" "}
              <span className="text-muted-foreground font-normal">/</span>{" "}
              {formatPriceOrDash(view.outputPer1M, currency)}
            </div>
            <div className="text-[11px] text-muted-foreground">
              {t.specPriceSub}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-3.5 space-y-1">
            <div className="text-[11px] text-muted-foreground">
              {t.specContextTitle}
            </div>
            <div className="font-mono text-base font-semibold tabular-nums text-foreground">
              {formatContextShort(view.contextWindow)}{" "}
              <span className="text-muted-foreground font-normal">/</span>{" "}
              {formatContextShort(view.maxOutputTokens)}
            </div>
            <div className="text-[11px] text-muted-foreground">tokens</div>
          </div>

          <div className="rounded-xl border border-border bg-card p-3.5 space-y-1">
            <div className="text-[11px] text-muted-foreground">
              {t.specModalitiesTitle}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {(profile?.inputModalities.length
                ? profile.inputModalities
                : ["text"]
              ).map((mod) => (
                <span
                  key={mod}
                  className="inline-flex items-center gap-1 rounded border border-border/80 bg-secondary/60 px-1.5 py-0.5 text-[11px] text-foreground"
                >
                  <ModalityIcon name={mod} />
                  {formatModalityL(mod, dict)}
                </span>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-3.5 space-y-1">
            <div className="text-[11px] text-muted-foreground">
              {t.specReleaseTitle}
            </div>
            <div className="font-mono text-base font-semibold tabular-nums text-foreground">
              {formatReleaseDateL(profile?.createdAt, locale)}
            </div>
            <div className="text-[11px] text-muted-foreground">
              {profile?.tokenizer
                ? fmt(t.tokenizerPrefix, { name: profile.tokenizer })
                : t.officialReleaseDate}
            </div>
          </div>
        </div>
      </div>

      <div className="sticky top-13 z-30 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 border-y border-border/70 bg-background/90 backdrop-blur-md">
        <div className="flex items-center justify-between gap-4 overflow-x-auto">
          <div className="flex items-center gap-1 py-2">
            {sectionAnchors.map((sec) => (
              <a
                key={sec.id}
                href={`#${sec.id}`}
                className="shrink-0 rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
              >
                {sec.label}
              </a>
            ))}
          </div>
          <div className="hidden md:flex items-center gap-1.5 shrink-0 text-[11px] text-muted-foreground">
            <span>{t.switchModelLabel}</span>
            {snapshot.models.map((m) => (
              <LocaleLink
                key={m.id}
                href={buildModelDetailHref(m, allProfiles[m.id])}
                className={cn(
                  "rounded px-2 py-1 text-[11px] transition-colors",
                  m.id === model.id
                    ? "bg-indigo-600 text-white font-medium"
                    : "hover:bg-secondary text-muted-foreground hover:text-foreground"
                )}
              >
                {m.shortName}
              </LocaleLink>
            ))}
          </div>
        </div>
      </div>

      <section id="ranking" className="scroll-mt-28 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
              <Trophy className="h-4 w-4 text-amber-500" />
              {t.rankingTitle}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {fmt(t.rankingSubtitle, { model: model.displayName })}
            </p>
          </div>
          {comparePartner && (
            <LocaleLink
              href={buildModelCompareHref(
                model,
                profile,
                comparePartner,
                allProfiles[comparePartner.id]
              )}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              {fmt(t.compareWithPartner, {
                partner: comparePartner.displayName,
              })}
            </LocaleLink>
          )}
        </div>
        <IntelligenceRankingChart
          peers={benchmarkPeers}
          highlightedModels={[
            {
              id: model.id,
              upstreamId: profile?.upstreamId,
              name: model.displayName,
              color: currentLabVis.color,
            },
          ]}
          mode="detail"
          currency={currency}
        />
      </section>

      <section id="providers" className="scroll-mt-28 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
              <Layers className="h-4 w-4 text-indigo-500" />
              {t.providersTitle}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t.providersSubtitle}
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">{t.sortLabel}</span>
            {(
              [
                { id: "default", label: t.sortDefault },
                { id: "price", label: t.sortPrice },
                { id: "ttft", label: t.sortTtft },
                { id: "uptime", label: t.sortUptime },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setProviderSort(opt.id)}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-xs transition-colors cursor-pointer",
                  providerSort === opt.id
                    ? "border-indigo-600 bg-indigo-600 text-white font-medium"
                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <Card className="overflow-hidden">
          <div className="border-b border-border/70 bg-secondary/25 px-4 py-2.5 flex items-center justify-between text-xs">
            <span className="font-medium text-foreground">
              {fmt(t.relaysTableTitle, { count: sortedRelayRows.length })}
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {fmt(t.priceUnitNote, { currency })}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="border-b border-border/70 text-left text-[11px] text-muted-foreground bg-muted/20">
                  <th className="py-2.5 px-4 font-medium">{t.colProvider}</th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    {t.colInput1M}
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    {t.colOutput1M}
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    {t.colCacheRead1M}
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    {t.colTtftP50}
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    {t.colThroughput}
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    {t.colUptime}
                  </th>
                  <th className="py-2.5 px-4 font-medium text-right">
                    {t.colFeatures}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                <tr className="bg-indigo-500/[0.04] hover:bg-indigo-500/[0.08] transition-colors">
                  <td className="py-3 px-4">
                    <LocaleLink
                      href={`/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(model.id)}`}
                      className="flex items-center gap-2 group"
                    >
                      <span className="inline-flex h-2 w-2 rounded-full bg-indigo-600 shrink-0" />
                      <div>
                        <div className="font-semibold text-foreground group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                          {fmt(t.vendorOfficialDirect, { vendor: model.vendor })}
                        </div>
                        <div className="text-[11px] text-indigo-600/80 dark:text-indigo-400/80">
                          {t.officialRefSub}
                        </div>
                      </div>
                    </LocaleLink>
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-medium">
                    {formatPriceOrDash(view.inputPer1M, currency)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-medium">
                    {formatPriceOrDash(view.outputPer1M, currency)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-muted-foreground">
                    {formatPriceOrDash(view.cacheReadPer1M, currency)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono">
                    {formatLatencyAuto(view.ttftP50Ms)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono">
                    {view.tpsP50 !== null
                      ? `${view.tpsP50.toFixed(1)} tok/s`
                      : "—"}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-emerald-600 dark:text-emerald-400">
                    {view.uptime1dPct !== null
                      ? `${view.uptime1dPct.toFixed(2)}%`
                      : "—"}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <Badge variant="baseline" className="text-[10px]">
                      {t.officialFirstPartyBadge}
                    </Badge>
                  </td>
                </tr>

                {sortedRelayRows.map((row) => {
                  const p = getStationModelPriceNums(row.station, model.id);
                  const cacheCap = getCapability(row.obs, "promptCaching");
                  const toolCap = getCapability(row.obs, "toolCalling");
                  const thinkCap = getCapability(row.obs, "extendedThinking");
                  return (
                    <tr
                      key={row.station.slug}
                      className="hover:bg-secondary/40 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <LocaleLink
                          href={`/providers/${row.station.slug}`}
                          className="group block"
                        >
                          <div className="font-medium text-foreground group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                            {row.displayName}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {formatChannelLabelL(row.station, locale, dict)}
                          </div>
                        </LocaleLink>
                      </td>
                      <td className="py-3 px-3 text-right font-mono">
                        {formatPriceOrDash(p.input, currency)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono">
                        {formatPriceOrDash(p.output, currency)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-muted-foreground">
                        {formatPriceOrDash(p.cacheRead, currency)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono">
                        {row.ttftP50 === null ? formatMissingProbeL(row.obs, "ttft", dict) : formatLatencyAuto(row.ttftP50)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono">
                        {row.tps !== null ? `${row.tps.toFixed(1)} tok/s` : formatMissingProbeL(row.obs, "tps", dict)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono">
                        {row.uptimePrimary !== null ? (
                          <span
                            className={cn(
                              row.uptimePrimary >= 99
                                ? "text-emerald-600 dark:text-emerald-400"
                                : row.uptimePrimary >= 95
                                  ? "text-amber-600 dark:text-amber-400"
                                  : "text-red-600 dark:text-red-400"
                            )}
                          >
                            {row.uptimePrimary.toFixed(1)}%
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1">
                          {cacheCap?.status === "verified" && (
                            <span className="rounded bg-emerald-500/10 border border-emerald-500/25 px-1.5 py-0.5 text-[10px] text-emerald-700 dark:text-emerald-300">
                              {t.tagCache}
                            </span>
                          )}
                          {toolCap?.status === "verified" && (
                            <span className="rounded bg-blue-500/10 border border-blue-500/25 px-1.5 py-0.5 text-[10px] text-blue-700 dark:text-blue-300">
                              {t.tagTools}
                            </span>
                          )}
                          {thinkCap?.status === "verified" && (
                            <span className="rounded bg-violet-500/10 border border-violet-500/25 px-1.5 py-0.5 text-[10px] text-violet-700 dark:text-violet-300">
                              {t.tagReasoning}
                            </span>
                          )}
                          {cacheCap?.status !== "verified" &&
                            toolCap?.status !== "verified" &&
                            thinkCap?.status !== "verified" && (
                              <span className="text-[11px] text-muted-foreground">
                                —
                              </span>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        {profile && profile.endpoints.length > 0 && (
          <Card className="overflow-hidden">
            <div className="border-b border-border/70 bg-secondary/25 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-medium text-foreground">
                  {fmt(t.upstreamEndpointsTitle, {
                    count: profile.endpoints.length,
                  })}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <span className="text-[11px] text-muted-foreground mr-1">
                  {t.percentileLabel}
                </span>
                {percentiles.map((pKey) => (
                  <button
                    key={pKey}
                    type="button"
                    onClick={() => setPercentile(pKey)}
                    className={cn(
                      "rounded px-1.5 py-0.5 font-mono text-[11px] uppercase cursor-pointer transition-colors",
                      percentile === pKey
                        ? "bg-indigo-600 text-white font-medium"
                        : "bg-card border border-border text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {pKey}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-border/70 text-left text-[11px] text-muted-foreground bg-muted/20">
                    <th className="py-2.5 px-4 font-medium">
                      {t.colHostedProvider}
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right">
                      {t.colContext}
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right">
                      {t.colInput1M}
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right">
                      {t.colOutput1M}
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right">
                      {t.colCacheRead1M}
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right">
                      {fmt(t.colLatencyPct, { pct: percentile.toUpperCase() })}
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right">
                      {fmt(t.colThroughputPct, {
                        pct: percentile.toUpperCase(),
                      })}
                    </th>
                    <th className="py-2.5 px-4 font-medium text-right">
                      {t.colUptime24h}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {profile.endpoints.map((ep, idx) => {
                    const latVal =
                      ep.latencyMs[percentile] ?? null;
                    const tpsVal =
                      ep.throughputTps[percentile] ?? null;
                    return (
                      <tr
                        key={`${ep.tag}-${idx}`}
                        className="hover:bg-secondary/30 transition-colors"
                      >
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-foreground">
                              {ep.providerName}
                            </span>
                            {ep.serviceTier && (
                              <Badge
                                variant="outline"
                                className="text-[10px] py-0"
                              >
                                {ep.serviceTier}
                              </Badge>
                            )}
                            {ep.quantization && (
                              <Badge
                                variant="outline"
                                className="text-[10px] py-0 font-mono"
                              >
                                {ep.quantization}
                              </Badge>
                            )}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {ep.tag}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          {formatContextShort(ep.contextLength)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          {formatPriceOrDash(ep.inputPer1M, currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          {formatPriceOrDash(ep.outputPer1M, currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-muted-foreground">
                          {formatPriceOrDash(ep.cacheReadPer1M, currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          {formatLatencyAuto(latVal)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          {tpsVal !== null ? `${tpsVal.toFixed(1)} tok/s` : "—"}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono">
                          {ep.uptime1dPct !== null
                            ? `${ep.uptime1dPct.toFixed(2)}%`
                            : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </section>

      <section id="pricing" className="scroll-mt-28 space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            {t.pricingTitle}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t.pricingSubtitle}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Card className="p-5 lg:col-span-6 space-y-4">
            <div className="text-xs font-medium text-muted-foreground">
              {fmt(t.officialPriceBreakdown, { currency })}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 tabular-nums">
              <div className="rounded-lg border border-border/70 bg-secondary/20 p-3">
                <div className="text-[11px] text-muted-foreground">
                  {t.inputToken}
                </div>
                <div className="mt-1 font-mono text-base font-semibold">
                  {formatPriceOrDash(view.inputPer1M, currency)}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  / 1M tokens
                </div>
              </div>
              <div className="rounded-lg border border-border/70 bg-secondary/20 p-3">
                <div className="text-[11px] text-muted-foreground">
                  {t.outputToken}
                </div>
                <div className="mt-1 font-mono text-base font-semibold">
                  {formatPriceOrDash(view.outputPer1M, currency)}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  / 1M tokens
                </div>
              </div>
              <div className="rounded-lg border border-border/70 bg-secondary/20 p-3">
                <div className="text-[11px] text-muted-foreground">
                  {t.blendedRefPrice}
                </div>
                <div className="mt-1 font-mono text-base font-semibold text-indigo-600 dark:text-indigo-400">
                  {formatPriceOrDash(view.blendedPer1M, currency)}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  / 1M tokens
                </div>
              </div>
              <div className="rounded-lg border border-border/70 bg-secondary/20 p-3">
                <div className="text-[11px] text-muted-foreground">
                  {t.cacheRead}
                </div>
                <div className="mt-1 font-mono text-base font-semibold">
                  {formatPriceOrDash(view.cacheReadPer1M, currency)}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  / 1M tokens
                </div>
              </div>
              <div className="rounded-lg border border-border/70 bg-secondary/20 p-3">
                <div className="text-[11px] text-muted-foreground">
                  {t.cacheWrite5m}
                </div>
                <div className="mt-1 font-mono text-base font-semibold">
                  {formatPriceOrDash(view.cacheWritePer1M, currency)}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  / 1M tokens
                </div>
              </div>
              {profile?.cacheWrite1hPer1M !== null &&
              profile?.cacheWrite1hPer1M !== undefined ? (
                <div className="rounded-lg border border-border/70 bg-secondary/20 p-3">
                  <div className="text-[11px] text-muted-foreground">
                    {t.cacheWrite1h}
                  </div>
                  <div className="mt-1 font-mono text-base font-semibold">
                    {formatPriceOrDash(profile.cacheWrite1hPer1M, currency)}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    / 1M tokens
                  </div>
                </div>
              ) : profile?.webSearchPer1K !== null &&
                profile?.webSearchPer1K !== undefined ? (
                <div className="rounded-lg border border-border/70 bg-secondary/20 p-3">
                  <div className="text-[11px] text-muted-foreground">
                    {t.webSearch}
                  </div>
                  <div className="mt-1 font-mono text-base font-semibold">
                    {formatCurrencyPer1M(profile.webSearchPer1K, currency)}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    / 1K calls
                  </div>
                </div>
              ) : null}
            </div>

            {profile && profile.pricingTiers.length > 0 && (
              <div className="pt-2 border-t border-border/60 space-y-2">
                <div className="text-xs font-medium text-foreground">
                  {t.tieredPricing}
                </div>
                <div className="space-y-1.5">
                  {profile.pricingTiers.map((tier) => (
                    <div
                      key={tier.minPromptTokens}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2 text-xs tabular-nums"
                    >
                      <span className="font-mono font-medium text-amber-800 dark:text-amber-200">
                        &gt; {formatTokensCount(tier.minPromptTokens)} prompt
                        tokens
                      </span>
                      <span className="font-mono text-foreground">
                        {fmt(t.tierInOut, {
                          in: formatPriceOrDash(tier.inputPer1M, currency),
                          out: formatPriceOrDash(tier.outputPer1M, currency),
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>

          <Card className="p-5 lg:col-span-6 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-foreground">
                {t.blendedPriceChartTitle}
              </span>
              <span className="font-mono text-[11px] text-muted-foreground">
                {currency} / 1M tok
              </span>
            </div>
            {priceChartData.length === 0 ? (
              <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground">
                {t.noPriceChartData}
              </div>
            ) : (
              <div className="h-[230px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={priceChartData}
                    layout="vertical"
                    margin={{ top: 4, right: 24, left: 8, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      opacity={0.18}
                      horizontal={false}
                    />
                    <XAxis
                      type="number"
                      tick={{ fontSize: 11 }}
                      tickFormatter={(v) =>
                        formatCurrencyPer1M(Number(v), currency)
                      }
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={86}
                      tick={{ fontSize: 11 }}
                    />
                    <RechartsTooltip
                      formatter={(value: unknown) => [
                        `${formatCurrencyPer1M(Number(value), currency)} / 1M`,
                        t.blendedPriceTooltip,
                      ]}
                      contentStyle={{
                        fontSize: "12px",
                        borderRadius: "8px",
                        borderColor: "var(--border)",
                        backgroundColor: "var(--popover)",
                        color: "var(--popover-foreground)",
                      }}
                    />
                    <Bar dataKey="blended" radius={[0, 4, 4, 0]} maxBarSize={22}>
                      {priceChartData.map((entry) => (
                        <Cell
                          key={entry.name}
                          fill={entry.isOfficial ? "#4f46e5" : "#10b981"}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>
        </div>
      </section>

      <section id="performance" className="scroll-mt-28 space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
            <Gauge className="h-4 w-4 text-indigo-500" />
            {t.perfTitle}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t.perfSubtitle}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Card className="p-5 lg:col-span-5 space-y-4">
            <div className="grid grid-cols-2 gap-3 tabular-nums">
              <div className="rounded-lg border border-border/70 bg-secondary/20 p-3">
                <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                  <Zap className="h-3 w-3 text-amber-500" /> {t.officialTpsP50}
                </div>
                <div className="mt-1 font-mono text-xl font-semibold">
                  {view.tpsP50 !== null ? `${view.tpsP50.toFixed(1)}` : "—"}
                  <span className="ml-1 text-xs font-normal text-muted-foreground">
                    tok/s
                  </span>
                </div>
              </div>
              <div className="rounded-lg border border-border/70 bg-secondary/20 p-3">
                <div className="text-[11px] text-muted-foreground">
                  {t.officialTtftP50}
                </div>
                <div className="mt-1 font-mono text-xl font-semibold">
                  {formatLatencyAuto(view.ttftP50Ms)}
                </div>
              </div>
            </div>

            {officialPercentiles.length > 0 ? (
              <div className="space-y-2 pt-1">
                <div className="text-xs font-medium text-muted-foreground">
                  {t.officialPercentilesTitle}
                </div>
                <div className="space-y-2 tabular-nums">
                  {(() => {
                    const maxMs = Math.max(
                      ...officialPercentiles.map((p) => p.ms),
                      1
                    );
                    return officialPercentiles.map((p) => (
                      <div
                        key={p.label}
                        className="flex items-center gap-3 text-xs"
                      >
                        <span className="w-8 font-mono text-muted-foreground">
                          {p.label}
                        </span>
                        <div className="flex-1 h-2 rounded-full bg-secondary overflow-hidden">
                          <div
                            className="h-full rounded-full bg-indigo-500"
                            style={{
                              width: `${Math.max(6, Math.round((p.ms / maxMs) * 100))}%`,
                            }}
                          />
                        </div>
                        <span className="w-16 text-right font-mono font-medium">
                          {formatLatencyAuto(p.ms)}
                        </span>
                      </div>
                    ));
                  })()}
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border/70 bg-muted/20 px-4 py-8 text-center text-xs text-muted-foreground">
                {dict.scatter.officialNoTtftTitle}
              </div>
            )}
          </Card>

          <Card className="p-5 lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-foreground">
                {t.ttftChartTitle}
              </span>
              <span className="font-mono text-[11px] text-muted-foreground">
                ms
              </span>
            </div>
            {ttftChartData.length === 0 ? (
              <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground">
                {t.noTtftData}
              </div>
            ) : (
              <div className="h-[230px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={ttftChartData}
                    margin={{ top: 8, right: 16, left: 4, bottom: 8 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      opacity={0.18}
                      vertical={false}
                    />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis
                      tick={{ fontSize: 11 }}
                      tickFormatter={(v) => `${v}ms`}
                      width={56}
                    />
                    <RechartsTooltip
                      formatter={(value: unknown) => [
                        formatLatencyAuto(Number(value)),
                        "TTFT P50",
                      ]}
                      contentStyle={{
                        fontSize: "12px",
                        borderRadius: "8px",
                        borderColor: "var(--border)",
                        backgroundColor: "var(--popover)",
                        color: "var(--popover-foreground)",
                      }}
                    />
                    <Bar dataKey="ttft" radius={[4, 4, 0, 0]} maxBarSize={38}>
                      {ttftChartData.map((entry) => (
                        <Cell
                          key={entry.name}
                          fill={entry.isOfficial ? "#4f46e5" : "#0ea5e9"}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>
        </div>
      </section>

      <section id="uptime" className="scroll-mt-28 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-500" />
              {t.uptimeTitle}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {fmt(t.uptimeSubtitle, { vendor: model.vendor })}
            </p>
          </div>
          {vendorData?.vendorStatus && (
            <span
              className={cn(
                "rounded-md border px-2.5 py-1 text-xs font-medium",
                vendorStatusClass(vendorData.vendorStatus)
              )}
            >
              {fmt(t.vendorCurrentStatus, {
                vendor: model.vendor,
                status: formatVendorStatusL(vendorData.vendorStatus, dict),
              })}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Card className="p-5 lg:col-span-7 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums text-xs">
              <div className="rounded-lg border border-border/70 bg-secondary/20 p-3">
                <div className="text-muted-foreground">{t.endpoint24h}</div>
                <div className="mt-1 font-mono text-base font-semibold">
                  {view.uptime1dPct !== null
                    ? `${view.uptime1dPct.toFixed(2)}%`
                    : "—"}
                </div>
              </div>
              {(["7d", "30d", "90d"] as const).map((win) => {
                const key =
                  win === "7d"
                    ? "uptime7dPct"
                    : win === "30d"
                      ? "uptime30dPct"
                      : "uptime90dPct";
                const text = formatVendorUptimeL(
                  vendorData?.metrics[key],
                  vendorData?.dailyCoverage?.[win],
                  dict
                );
                const days = win === "7d" ? 7 : win === "30d" ? 30 : 90;
                return (
                  <div
                    key={win}
                    className="rounded-lg border border-border/70 bg-secondary/20 p-3"
                  >
                    <div className="text-muted-foreground">
                      {fmt(t.vendorDays, { days })}
                    </div>
                    <div className="mt-1 font-mono text-base font-semibold">
                      {text ?? "—"}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">
                  {fmt(t.incidents30dTitle, {
                    summary:
                      incidentSummary ??
                      fmt(dict.common.incidentsCount, {
                        n: recent30dIncidents.length,
                      }),
                  })}
                </span>
                <a
                  href="https://llmstatus.net"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1"
                >
                  llmstatus.net <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              {recent30dIncidents.length === 0 ? (
                <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-secondary/15 px-3 py-3 text-xs text-muted-foreground">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  <span>{t.noIncidents30d}</span>
                </div>
              ) : (
                <div className="space-y-2 max-h-[240px] overflow-y-auto pr-1">
                  {recent30dIncidents.slice(0, 6).map((inc) => (
                    <div
                      key={inc.id}
                      className="rounded-lg border border-border/70 px-3 py-2 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded border px-1.5 py-0 text-[10px] font-medium",
                            inc.status === "outage"
                              ? "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300"
                              : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                          )}
                        >
                          <AlertCircle className="h-3 w-3" />
                          {inc.status === "outage"
                            ? t.incidentOutage
                            : t.incidentDegraded}
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {inc.startedAt.slice(0, 16).replace("T", " ")}Z ·{" "}
                          {fmt(t.incidentDuration, {
                            duration: formatDurationSecondsL(
                              inc.durationSeconds,
                              dict
                            ),
                          })}
                        </span>
                      </div>
                      {inc.description && (
                        <p className="text-[11px] text-muted-foreground line-clamp-2">
                          {inc.description}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          <Card className="p-5 lg:col-span-5 space-y-3">
            <div className="text-xs font-medium text-foreground">
              {t.relayUptime30dTitle}
            </div>
            {view.relayRows.length === 0 ? (
              <div className="text-xs text-muted-foreground py-6 text-center">
                {t.noRelayUptime}
              </div>
            ) : (
              <div className="space-y-3">
                {view.relayRows.map((row) => (
                  <div key={row.station.slug} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <LocaleLink
                        href={`/providers/${row.station.slug}`}
                        className="font-medium hover:text-indigo-600 dark:hover:text-indigo-400"
                      >
                        {row.displayName}
                      </LocaleLink>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {row.uptimePrimary !== null
                          ? `${row.uptimePrimary.toFixed(1)}%`
                          : dict.common.collecting}
                      </span>
                    </div>
                    <UptimeBar daily={row.uptimeDaily30d} compact={false} />
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </section>

      {degradation && (
        <ModelDegradationSection
          modelName={model.displayName}
          data={degradation}
        />
      )}

      <section id="benchmarks" className="scroll-mt-28 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
              <Trophy className="h-4 w-4 text-amber-500" />
              {t.benchmarksTitle}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t.benchmarksSubtitle}
            </p>
          </div>
          {comparePartner && (
            <LocaleLink
              href={`${buildModelCompareHref(
                model,
                profile,
                comparePartner,
                allProfiles[comparePartner.id]
              )}#benchmarks`}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              {t.compareSideBySide}
            </LocaleLink>
          )}
        </div>

        {benchmarkRows.length === 0 &&
        (!profile || profile.designArena.length === 0) ? (
          <Card className="p-8 text-center text-xs text-muted-foreground">
            {t.noBenchmarks}
          </Card>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {benchmarkRows.length > 0 && (
              <Card
                className={cn(
                  "p-5 space-y-4",
                  profile && profile.designArena.length > 0
                    ? "lg:col-span-7"
                    : "lg:col-span-12"
                )}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">
                    {t.aaSpecialTitle}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {t.aaSpecialSub}
                  </span>
                </div>
                <div className="space-y-3 tabular-nums">
                  {benchmarkRows.map((row) => (
                    <div key={row.key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-foreground">
                            {row.label}
                          </span>
                          {row.rank !== null && (
                            <span
                              className={cn(
                                "rounded px-1.5 py-0 font-mono text-[10px] font-medium",
                                row.rank === 1
                                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                  : "bg-secondary text-muted-foreground"
                              )}
                            >
                              #{row.rank}/{row.totalPeers}
                            </span>
                          )}
                        </div>
                        <span className="font-mono font-semibold text-foreground">
                          {row.score.toFixed(1)}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-secondary overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.min(100, Math.max(4, row.score))}%`,
                            backgroundColor: vendorAccent.bar,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {profile && profile.designArena.length > 0 && (
              <Card className="p-5 lg:col-span-5 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">
                    {t.designArenaTitle}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {fmt(t.designArenaTop, {
                      count: profile.designArena.length,
                    })}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 tabular-nums">
                  {profile.designArena.slice(0, 8).map((item) => (
                    <div
                      key={`${item.arena}-${item.category}`}
                      className="rounded-lg border border-border/70 bg-secondary/20 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-foreground truncate">
                          {formatDesignArenaCategoryL(item.category, dict)}
                        </div>
                        <div className="text-[10px] text-muted-foreground font-mono">
                          ELO {item.elo}
                          {item.winRate !== null
                            ? fmt(t.winRate, { pct: item.winRate })
                            : ""}
                        </div>
                      </div>
                      {item.rank !== null && (
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold shrink-0",
                            item.rank === 1
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : "bg-secondary text-muted-foreground"
                          )}
                        >
                          #{item.rank}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            )}
          </div>
        )}
      </section>

      <section id="specs" className="scroll-mt-28 space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-indigo-500" />
            {t.specsTitle}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t.specsSubtitle}
          </p>
        </div>

        <Card className="p-5 space-y-5 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <div className="text-muted-foreground">{t.specTokenizer}</div>
              <div className="mt-1 font-mono font-medium text-foreground">
                {profile?.tokenizer ?? "—"}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground">{t.specModeration}</div>
              <div className="mt-1 font-medium text-foreground">
                {profile?.isModerated === true
                  ? t.moderationOn
                  : profile?.isModerated === false
                    ? t.moderationOff
                    : "—"}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground">{t.specOpenWeight}</div>
              <div className="mt-1 font-medium text-foreground">
                {profile?.isOpenWeight === true
                  ? t.openWeightYes
                  : profile?.isOpenWeight === false
                    ? t.openWeightNo
                    : "—"}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground">
                {t.specOutputModalities}
              </div>
              <div className="mt-1 font-medium text-foreground">
                {(profile?.outputModalities.length
                  ? profile.outputModalities
                  : ["text"]
                )
                  .map((m) => formatModalityL(m, dict))
                  .join(dict.common.comma)}
              </div>
            </div>
          </div>

          {profile?.reasoning && (
            <div className="border-t border-border/60 pt-4 space-y-2">
              <div className="font-medium text-foreground">
                {t.reasoningConfig}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">
                  {profile.reasoning.mandatory
                    ? t.reasoningMandatory
                    : t.reasoningOptional}
                </Badge>
                {profile.reasoning.defaultEffort && (
                  <Badge variant="outline" className="font-mono">
                    {fmt(t.reasoningDefaultEffort, {
                      effort: profile.reasoning.defaultEffort,
                    })}
                  </Badge>
                )}
                {profile.reasoning.supportedEfforts.length > 0 && (
                  <span className="text-muted-foreground">
                    {t.reasoningSupportedEfforts}
                    <span className="font-mono text-foreground ml-1">
                      {profile.reasoning.supportedEfforts.join(" / ")}
                    </span>
                  </span>
                )}
              </div>
            </div>
          )}

          {profile && profile.apiEndpoints.length > 0 && (
            <div className="border-t border-border/60 pt-4 space-y-2">
              <div className="font-medium text-foreground">
                {t.supportedApiEndpoints}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {profile.apiEndpoints.map((ep) => (
                  <code
                    key={ep}
                    className="rounded border border-border bg-secondary/50 px-2 py-1 font-mono text-[11px] text-foreground"
                  >
                    {ep}
                  </code>
                ))}
              </div>
            </div>
          )}

          {profile && profile.supportedParameters.length > 0 && (
            <div className="border-t border-border/60 pt-4 space-y-2">
              <div className="font-medium text-foreground">
                {fmt(t.supportedParamsTitle, {
                  count: profile.supportedParameters.length,
                })}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {profile.supportedParameters.map((param) => (
                  <span
                    key={param}
                    className="rounded-md border border-border/80 bg-secondary/30 px-2.5 py-1 text-[11px] text-foreground"
                  >
                    {formatParameterLabelL(param, dict)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}
