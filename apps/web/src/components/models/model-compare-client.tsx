"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  Check,
  ExternalLink,
  HelpCircle,
  Minus,
  Sparkles,
  Trophy,
  X,
} from "lucide-react";
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
} from "recharts";
import {
  type DisplayCurrency,
  type OfficialModelProfile,
  type Snapshot,
} from "@ob/contracts/public";
import {
  formatCurrencyPer1M,
  formatTokensCount,
} from "@ob/contracts/format-metric";
import { Card } from "@ob/ui/card";
import { Button } from "@ob/ui/button";
import { vendorStatusClass } from "@/components/official/official-overview-card";
import { cn } from "@ob/contracts/utils";
import {
  BENCHMARK_ORDER,
  buildModelAggregateView,
  buildModelCompareHref,
  buildModelDetailHref,
  formatContextShort,
  formatLatencyAuto,
  formatPriceOrDash,
  getVendorAccent,
  pickWinner,
  type CatalogBenchmarkPeer,
} from "@/components/models/model-helpers";
import { IntelligenceRankingChart } from "@/components/models/intelligence-ranking-chart";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";
import { fmt, type Dictionary } from "@/i18n";
import {
  formatBenchmarkMetaL,
  formatModalityL,
  formatReleaseDateL,
  formatVendorStatusL,
} from "@/i18n/format";

interface ModelCompareClientProps {
  snapshot: Snapshot;
  currency: DisplayCurrency;
  profiles: Record<string, OfficialModelProfile>;
  benchmarkPeers: CatalogBenchmarkPeer[];
  initialModelA: string;
  initialModelB: string;
}

const COLOR_A = "#4f46e5";
const COLOR_B = "#10b981";

function WinnerCell({
  winner,
  side,
  highlight,
  betterTitle,
  children,
}: {
  winner: "a" | "b" | "tie" | null;
  side: "a" | "b";
  highlight: boolean;
  betterTitle: string;
  children: React.ReactNode;
}) {
  const isWin = highlight && winner === side;
  return (
    <td
      className={cn(
        "py-3 px-4 align-top transition-colors",
        isWin && "bg-emerald-500/[0.08]"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div
          className={cn(
            "min-w-0",
            isWin
              ? "font-semibold text-emerald-700 dark:text-emerald-300"
              : "text-foreground"
          )}
        >
          {children}
        </div>
        {isWin && (
          <span
            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 mt-0.5"
            title={betterTitle}
          >
            <Check className="h-2.5 w-2.5" />
          </span>
        )}
      </div>
    </td>
  );
}

function BoolPill({
  value,
  dict,
}: {
  value: boolean | null;
  dict: Dictionary;
}) {
  const t = dict.modelCompare;
  if (value === null) {
    return (
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <Minus className="h-3.5 w-3.5" /> {t.boolUnknown}
      </span>
    );
  }
  return value ? (
    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
      <Check className="h-3.5 w-3.5" /> {t.boolSupported}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-muted-foreground">
      <X className="h-3.5 w-3.5 opacity-70" /> {t.boolNo}
    </span>
  );
}

export function ModelCompareClient({
  snapshot,
  currency,
  profiles,
  benchmarkPeers,
  initialModelA,
  initialModelB,
}: ModelCompareClientProps) {
  const router = useRouter();
  const { locale, dict, lp } = useI18n();
  const t = dict.modelCompare;
  const models = snapshot.models;

  const [idA, setIdA] = useState(initialModelA);
  const [idB, setIdB] = useState(initialModelB);
  const [highlightBest, setHighlightBest] = useState(true);

  const syncUrl = (nextA: string, nextB: string) => {
    const mA = models.find((m) => m.id === nextA);
    const mB = models.find((m) => m.id === nextB);
    if (!mA || !mB) return;
    router.replace(
      lp(buildModelCompareHref(mA, profiles[mA.id], mB, profiles[mB.id])),
      { scroll: false }
    );
  };

  const handleSelectA = (next: string) => {
    if (next === idB) {
      setIdA(next);
      setIdB(idA);
      syncUrl(next, idA);
      return;
    }
    setIdA(next);
    syncUrl(next, idB);
  };

  const handleSelectB = (next: string) => {
    if (next === idA) {
      setIdA(idB);
      setIdB(next);
      syncUrl(idB, next);
      return;
    }
    setIdB(next);
    syncUrl(idA, next);
  };

  const handleSwap = () => {
    setIdA(idB);
    setIdB(idA);
    syncUrl(idB, idA);
  };

  const modelA = models.find((m) => m.id === idA) ?? models[0];
  const modelB =
    models.find((m) => m.id === idB && m.id !== modelA?.id) ??
    models.find((m) => m.id !== modelA?.id) ??
    models[0];

  const viewA = useMemo(
    () =>
      modelA
        ? buildModelAggregateView(snapshot, modelA, profiles[modelA.id] ?? null)
        : null,
    [snapshot, modelA, profiles]
  );
  const viewB = useMemo(
    () =>
      modelB
        ? buildModelAggregateView(snapshot, modelB, profiles[modelB.id] ?? null)
        : null,
    [snapshot, modelB, profiles]
  );

  const benchmarkComparison = useMemo(() => {
    if (!viewA || !viewB) return [];
    const aaA = viewA.profile?.artificialAnalysis ?? {};
    const aaB = viewB.profile?.artificialAnalysis ?? {};
    const allKeys = Array.from(
      new Set([
        ...BENCHMARK_ORDER.filter(
          (k) => aaA[k] !== undefined || aaB[k] !== undefined
        ),
        ...Object.keys(aaA),
        ...Object.keys(aaB),
      ])
    );
    return allKeys.map((key) => {
      const a = aaA[key] ?? null;
      const b = aaB[key] ?? null;
      const meta = formatBenchmarkMetaL(key, dict);
      return {
        key,
        a,
        b,
        winner: pickWinner(a, b, "higher"),
        ...meta,
      };
    });
  }, [viewA, viewB, dict]);

  const radarData = useMemo(
    () =>
      benchmarkComparison
        .filter((r) => r.a !== null && r.b !== null)
        .map((r) => ({
          metric: r.shortLabel,
          A: r.a!,
          B: r.b!,
        })),
    [benchmarkComparison]
  );

  const faqItems = useMemo(() => {
    if (!viewA || !viewB) return [];
    const nameA = viewA.model.displayName;
    const nameB = viewB.model.displayName;
    const items: Array<{ q: string; a: string }> = [];

    if (viewA.contextWindow && viewB.contextWindow) {
      const ctxWin = pickWinner(
        viewA.contextWindow,
        viewB.contextWindow,
        "higher"
      );
      items.push({
        q: fmt(t.faqContextQ, { a: nameA, b: nameB }),
        a:
          ctxWin === "tie"
            ? fmt(t.faqContextTie, { ctx: viewA.contextWindow.toLocaleString("en-US") })
            : ctxWin === "a"
              ? fmt(t.faqContextWin, {
                  winner: nameA,
                  winCtx: viewA.contextWindow.toLocaleString("en-US"),
                  loser: nameB,
                  loseCtx: viewB.contextWindow.toLocaleString("en-US"),
                })
              : fmt(t.faqContextWin, {
                  winner: nameB,
                  winCtx: viewB.contextWindow.toLocaleString("en-US"),
                  loser: nameA,
                  loseCtx: viewA.contextWindow.toLocaleString("en-US"),
                }),
      });
    }

    if (viewA.blendedPer1M !== null && viewB.blendedPer1M !== null) {
      const pWin = pickWinner(viewA.blendedPer1M, viewB.blendedPer1M, "lower");
      items.push({
        q: fmt(t.faqPriceQ, { a: nameA, b: nameB }),
        a:
          pWin === "tie"
            ? fmt(t.faqPriceTie, {
                price: formatCurrencyPer1M(viewA.blendedPer1M, currency),
                inPrice: formatPriceOrDash(viewA.inputPer1M, currency),
                outPrice: formatPriceOrDash(viewA.outputPer1M, currency),
              })
            : pWin === "a"
              ? fmt(t.faqPriceWin, {
                  winner: nameA,
                  winPrice: formatCurrencyPer1M(viewA.blendedPer1M, currency),
                  loser: nameB,
                  losePrice: formatCurrencyPer1M(viewB.blendedPer1M, currency),
                })
              : fmt(t.faqPriceWin, {
                  winner: nameB,
                  winPrice: formatCurrencyPer1M(viewB.blendedPer1M, currency),
                  loser: nameA,
                  losePrice: formatCurrencyPer1M(viewA.blendedPer1M, currency),
                }),
      });
    }

    if (viewA.tpsP50 !== null && viewB.tpsP50 !== null) {
      const sWin = pickWinner(viewA.tpsP50, viewB.tpsP50, "higher");
      items.push({
        q: fmt(t.faqSpeedQ, { a: nameA, b: nameB }),
        a:
          sWin === "tie"
            ? fmt(t.faqSpeedTie, { tps: viewA.tpsP50.toFixed(1) })
            : sWin === "a"
              ? fmt(t.faqSpeedWin, {
                  winner: nameA,
                  winTps: viewA.tpsP50.toFixed(1),
                  loser: nameB,
                  loseTps: viewB.tpsP50.toFixed(1),
                })
              : fmt(t.faqSpeedWin, {
                  winner: nameB,
                  winTps: viewB.tpsP50.toFixed(1),
                  loser: nameA,
                  loseTps: viewA.tpsP50.toFixed(1),
                }),
      });
    }

    const intelA = viewA.profile?.artificialAnalysis?.intelligence_index;
    const intelB = viewB.profile?.artificialAnalysis?.intelligence_index;
    const engA = viewA.profile?.artificialAnalysis?.engineering_index;
    const engB = viewB.profile?.artificialAnalysis?.engineering_index;
    if (intelA !== undefined && intelB !== undefined) {
      const iWin = pickWinner(intelA, intelB, "higher");
      const engNote =
        engA !== undefined && engB !== undefined
          ? fmt(t.faqIntelEngNote, {
              a: nameA,
              engA: engA.toFixed(1),
              b: nameB,
              engB: engB.toFixed(1),
            })
          : t.faqIntelPeriod;
      items.push({
        q: fmt(t.faqIntelQ, { a: nameA, b: nameB }),
        a:
          iWin === "tie"
            ? fmt(t.faqIntelTie, { score: intelA.toFixed(1), engNote })
            : iWin === "a"
              ? fmt(t.faqIntelWin, {
                  winner: nameA,
                  winScore: intelA.toFixed(1),
                  loseScore: intelB.toFixed(1),
                  engNote,
                })
              : fmt(t.faqIntelWin, {
                  winner: nameB,
                  winScore: intelB.toFixed(1),
                  loseScore: intelA.toFixed(1),
                  engNote,
                }),
      });
    }

    return items;
  }, [viewA, viewB, currency, t]);

  if (!viewA || !viewB || models.length < 2) {
    return (
      <div className="mx-auto max-w-[1120px] px-4 py-12">
        <Card className="p-8 text-center text-xs text-muted-foreground">
          {t.needTwoModelsClient}
        </Card>
      </div>
    );
  }

  const accentA = getVendorAccent(viewA.model.vendor);
  const accentB = getVendorAccent(viewB.model.vendor);
  const paramsA = new Set(viewA.profile?.supportedParameters ?? []);
  const paramsB = new Set(viewB.profile?.supportedParameters ?? []);

  const featureRows: Array<{
    label: string;
    a: boolean | null;
    b: boolean | null;
  }> = [
    {
      label: t.featToolUse,
      a: viewA.profile ? paramsA.has("tools") || paramsA.has("tool_choice") : null,
      b: viewB.profile ? paramsB.has("tools") || paramsB.has("tool_choice") : null,
    },
    {
      label: t.featStructured,
      a: viewA.profile
        ? paramsA.has("structured_outputs") || paramsA.has("response_format")
        : null,
      b: viewB.profile
        ? paramsB.has("structured_outputs") || paramsB.has("response_format")
        : null,
    },
    {
      label: t.featReasoning,
      a: viewA.profile
        ? Boolean(viewA.profile.reasoning) || paramsA.has("reasoning")
        : null,
      b: viewB.profile
        ? Boolean(viewB.profile.reasoning) || paramsB.has("reasoning")
        : null,
    },
    {
      label: t.featReasoningEffort,
      a: viewA.profile ? paramsA.has("reasoning_effort") : null,
      b: viewB.profile ? paramsB.has("reasoning_effort") : null,
    },
    {
      label: t.featCaching,
      a: viewA.cacheReadPer1M !== null || viewA.cacheWritePer1M !== null,
      b: viewB.cacheReadPer1M !== null || viewB.cacheWritePer1M !== null,
    },
    {
      label: t.featWebSearch,
      a: viewA.profile ? viewA.profile.webSearchPer1K !== null : null,
      b: viewB.profile ? viewB.profile.webSearchPer1K !== null : null,
    },
    {
      label: t.featSeed,
      a: viewA.profile ? paramsA.has("seed") : null,
      b: viewB.profile ? paramsB.has("seed") : null,
    },
    {
      label: t.featVerbosity,
      a: viewA.profile ? paramsA.has("verbosity") : null,
      b: viewB.profile ? paramsB.has("verbosity") : null,
    },
    {
      label: t.featModerated,
      a: viewA.profile?.isModerated ?? null,
      b: viewB.profile?.isModerated ?? null,
    },
  ];

  const maxTtft = Math.max(viewA.ttftP50Ms ?? 0, viewB.ttftP50Ms ?? 0, 1);
  const maxTps = Math.max(viewA.tpsP50 ?? 0, viewB.tpsP50 ?? 0, 1);

  return (
    <div className="mx-auto max-w-[1180px] px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <nav className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <LocaleLink href="/models" className="hover:text-foreground transition-colors">
          {dict.modelDetail.breadcrumbModels}
        </LocaleLink>
        <span>/</span>
        <span>{t.breadcrumbCompare}</span>
        <span>/</span>
        <span className="text-foreground font-medium">
          {viewA.model.displayName} {t.vs} {viewB.model.displayName}
        </span>
      </nav>

      <div className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
          {viewA.model.displayName}{" "}
          <span className="text-muted-foreground font-normal">{t.vs}</span>{" "}
          {viewB.model.displayName}
        </h1>
        <p className="text-xs sm:text-sm text-muted-foreground max-w-3xl leading-relaxed">
          {fmt(t.heroDesc, {
            vendorA: viewA.model.vendor,
            modelA: viewA.model.displayName,
            vendorB: viewB.model.vendor,
            modelB: viewB.model.displayName,
          })}
        </p>
      </div>

      <div className="sticky top-13 z-30 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-3 border-y border-border/70 bg-background/95 backdrop-blur-md">
        <div className="grid grid-cols-1 md:grid-cols-[180px_1fr_auto_1fr] items-center gap-3">
          <div className="flex items-center justify-between md:justify-start gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={highlightBest}
              onClick={() => setHighlightBest((v) => !v)}
              className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer select-none"
            >
              <span
                className={cn(
                  "inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors",
                  highlightBest ? "bg-emerald-500" : "bg-muted-foreground/30"
                )}
              >
                <span
                  className={cn(
                    "h-4 w-4 rounded-full bg-white shadow-sm transition-transform",
                    highlightBest ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </span>
              <span>{t.highlightBest}</span>
            </button>
            <span className="md:hidden text-[11px] text-muted-foreground">
              {t.onlyTwoSupported}
            </span>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-indigo-500/30 bg-card px-3 py-2">
            <span
              className="h-2.5 w-2.5 rounded-full shrink-0"
              style={{ backgroundColor: COLOR_A }}
            />
            <select
              aria-label={t.selectLeftAria}
              value={viewA.model.id}
              onChange={(e) => handleSelectA(e.target.value)}
              className="flex-1 min-w-0 bg-transparent text-sm font-semibold text-foreground outline-none cursor-pointer"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.vendor}: {m.displayName}
                </option>
              ))}
            </select>
            <LocaleLink
              href={buildModelDetailHref(viewA.model, viewA.profile)}
              className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 inline-flex items-center gap-0.5"
            >
              {t.detailShort} <ExternalLink className="h-3 w-3" />
            </LocaleLink>
          </div>

          <div className="flex justify-center">
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={handleSwap}
              className="h-9 w-9 rounded-full cursor-pointer"
              title={t.swapAria}
              aria-label={t.swapAria}
            >
              <ArrowLeftRight className="h-4 w-4" />
            </Button>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-card px-3 py-2">
            <span
              className="h-2.5 w-2.5 rounded-full shrink-0"
              style={{ backgroundColor: COLOR_B }}
            />
            <select
              aria-label={t.selectRightAria}
              value={viewB.model.id}
              onChange={(e) => handleSelectB(e.target.value)}
              className="flex-1 min-w-0 bg-transparent text-sm font-semibold text-foreground outline-none cursor-pointer"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.vendor}: {m.displayName}
                </option>
              ))}
            </select>
            <LocaleLink
              href={buildModelDetailHref(viewB.model, viewB.profile)}
              className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline shrink-0 inline-flex items-center gap-0.5"
            >
              {t.detailShort} <ExternalLink className="h-3 w-3" />
            </LocaleLink>
          </div>
        </div>
      </div>

      {/* SECTION 1: Overview */}
      <Card className="overflow-hidden">
        <div className="border-b border-border/70 bg-secondary/25 px-4 py-3 text-sm font-semibold text-foreground">
          {t.sectionOverview}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums table-fixed min-w-[620px]">
            <thead>
              <tr className="border-b border-border/70 text-left text-[11px] text-muted-foreground bg-muted/15">
                <th className="py-2.5 px-4 w-[200px] font-medium">
                  {t.colAttribute}
                </th>
                <th className="py-2.5 px-4 font-semibold text-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: COLOR_A }}
                    />
                    {viewA.model.displayName}
                  </span>
                </th>
                <th className="py-2.5 px-4 font-semibold text-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: COLOR_B }}
                    />
                    {viewB.model.displayName}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              <tr>
                <td className="py-3 px-4 text-muted-foreground font-medium">
                  {t.attrVendor}
                </td>
                <td className="py-3 px-4">
                  <span
                    className={cn(
                      "rounded border px-2 py-0.5 text-[11px] font-medium",
                      accentA.badge
                    )}
                  >
                    {viewA.model.vendor}
                  </span>
                </td>
                <td className="py-3 px-4">
                  <span
                    className={cn(
                      "rounded border px-2 py-0.5 text-[11px] font-medium",
                      accentB.badge
                    )}
                  >
                    {viewB.model.vendor}
                  </span>
                </td>
              </tr>
              <tr>
                <td className="py-3 px-4 text-muted-foreground font-medium">
                  {t.attrUpstreamId}
                </td>
                <td className="py-3 px-4 font-mono text-[11px]">
                  {viewA.profile?.upstreamId ?? viewA.model.id}
                </td>
                <td className="py-3 px-4 font-mono text-[11px]">
                  {viewB.profile?.upstreamId ?? viewB.model.id}
                </td>
              </tr>
              <tr>
                <td className="py-3 px-4 text-muted-foreground font-medium">
                  {t.attrReleaseDate}
                </td>
                <td className="py-3 px-4 font-mono">
                  {formatReleaseDateL(viewA.profile?.createdAt, locale)}
                </td>
                <td className="py-3 px-4 font-mono">
                  {formatReleaseDateL(viewB.profile?.createdAt, locale)}
                </td>
              </tr>
              {(() => {
                const win = pickWinner(
                  viewA.contextWindow,
                  viewB.contextWindow,
                  "higher"
                );
                return (
                  <tr>
                    <td className="py-3 px-4 text-muted-foreground font-medium">
                      {t.attrContext}
                    </td>
                    <WinnerCell
                      winner={win}
                      side="a"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono text-sm">
                        {formatContextShort(viewA.contextWindow)}
                      </span>
                      {viewA.contextWindow && (
                        <span className="ml-1.5 text-[11px] text-muted-foreground font-normal">
                          ({viewA.contextWindow.toLocaleString("en-US")} tok)
                        </span>
                      )}
                    </WinnerCell>
                    <WinnerCell
                      winner={win}
                      side="b"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono text-sm">
                        {formatContextShort(viewB.contextWindow)}
                      </span>
                      {viewB.contextWindow && (
                        <span className="ml-1.5 text-[11px] text-muted-foreground font-normal">
                          ({viewB.contextWindow.toLocaleString("en-US")} tok)
                        </span>
                      )}
                    </WinnerCell>
                  </tr>
                );
              })()}
              {(() => {
                const win = pickWinner(
                  viewA.maxOutputTokens,
                  viewB.maxOutputTokens,
                  "higher"
                );
                return (
                  <tr>
                    <td className="py-3 px-4 text-muted-foreground font-medium">
                      {t.attrMaxOutput}
                    </td>
                    <WinnerCell
                      winner={win}
                      side="a"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {formatContextShort(viewA.maxOutputTokens)}
                      </span>
                    </WinnerCell>
                    <WinnerCell
                      winner={win}
                      side="b"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {formatContextShort(viewB.maxOutputTokens)}
                      </span>
                    </WinnerCell>
                  </tr>
                );
              })()}
              <tr>
                <td className="py-3 px-4 text-muted-foreground font-medium">
                  {t.attrReasoning}
                </td>
                <td className="py-3 px-4">
                  {viewA.profile?.reasoning
                    ? `${viewA.profile.reasoning.mandatory ? t.reasoningMandatory : t.reasoningOptional}${
                        viewA.profile.reasoning.defaultEffort
                          ? fmt(t.reasoningDefault, {
                              effort: viewA.profile.reasoning.defaultEffort,
                            })
                          : ""
                      }`
                    : "—"}
                </td>
                <td className="py-3 px-4">
                  {viewB.profile?.reasoning
                    ? `${viewB.profile.reasoning.mandatory ? t.reasoningMandatory : t.reasoningOptional}${
                        viewB.profile.reasoning.defaultEffort
                          ? fmt(t.reasoningDefault, {
                              effort: viewB.profile.reasoning.defaultEffort,
                            })
                          : ""
                      }`
                    : "—"}
                </td>
              </tr>
              <tr>
                <td className="py-3 px-4 text-muted-foreground font-medium">
                  {t.attrInputModalities}
                </td>
                <td className="py-3 px-4">
                  {(viewA.profile?.inputModalities.length
                    ? viewA.profile.inputModalities
                    : ["text"]
                  )
                    .map((m) => formatModalityL(m, dict))
                    .join(dict.common.comma)}
                </td>
                <td className="py-3 px-4">
                  {(viewB.profile?.inputModalities.length
                    ? viewB.profile.inputModalities
                    : ["text"]
                  )
                    .map((m) => formatModalityL(m, dict))
                    .join(dict.common.comma)}
                </td>
              </tr>
              <tr>
                <td className="py-3 px-4 text-muted-foreground font-medium">
                  {t.attrTokenizer}
                </td>
                <td className="py-3 px-4 font-mono">
                  {viewA.profile?.tokenizer ?? "—"}
                </td>
                <td className="py-3 px-4 font-mono">
                  {viewB.profile?.tokenizer ?? "—"}
                </td>
              </tr>
              {(() => {
                const win = pickWinner(
                  viewA.relayRows.length,
                  viewB.relayRows.length,
                  "higher"
                );
                return (
                  <tr>
                    <td className="py-3 px-4 text-muted-foreground font-medium">
                      {t.attrRelayCount}
                    </td>
                    <WinnerCell
                      winner={win}
                      side="a"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {fmt(t.relayCountVal, {
                          count: viewA.relayRows.length,
                        })}
                      </span>
                    </WinnerCell>
                    <WinnerCell
                      winner={win}
                      side="b"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {fmt(t.relayCountVal, {
                          count: viewB.relayRows.length,
                        })}
                      </span>
                    </WinnerCell>
                  </tr>
                );
              })()}
            </tbody>
          </table>
        </div>
      </Card>

      {/* SECTION 2: Pricing */}
      <Card className="overflow-hidden">
        <div className="border-b border-border/70 bg-secondary/25 px-4 py-3 flex items-center justify-between">
          <span className="text-sm font-semibold text-foreground">
            {t.sectionPricing}
          </span>
          <span className="font-mono text-[11px] text-muted-foreground">
            {fmt(t.pricingUnitNote, { currency })}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums table-fixed min-w-[620px]">
            <tbody className="divide-y divide-border/60">
              {(
                [
                  { label: t.priceInput, a: viewA.inputPer1M, b: viewB.inputPer1M },
                  {
                    label: t.priceOutput,
                    a: viewA.outputPer1M,
                    b: viewB.outputPer1M,
                  },
                  {
                    label: t.priceBlended,
                    a: viewA.blendedPer1M,
                    b: viewB.blendedPer1M,
                  },
                  {
                    label: t.priceCacheRead,
                    a: viewA.cacheReadPer1M,
                    b: viewB.cacheReadPer1M,
                  },
                  {
                    label: t.priceCacheWrite5m,
                    a: viewA.cacheWritePer1M,
                    b: viewB.cacheWritePer1M,
                  },
                  {
                    label: t.priceCacheWrite1h,
                    a: viewA.profile?.cacheWrite1hPer1M ?? null,
                    b: viewB.profile?.cacheWrite1hPer1M ?? null,
                  },
                ] as const
              ).map((row) => {
                const win = pickWinner(row.a, row.b, "lower");
                return (
                  <tr key={row.label}>
                    <td className="py-3 px-4 w-[200px] text-muted-foreground font-medium">
                      {row.label}
                    </td>
                    <WinnerCell
                      winner={win}
                      side="a"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono text-sm">
                        {formatPriceOrDash(row.a, currency)}
                      </span>
                      {row.a !== null && (
                        <span className="ml-1 text-[10px] text-muted-foreground font-normal">
                          /1M
                        </span>
                      )}
                    </WinnerCell>
                    <WinnerCell
                      winner={win}
                      side="b"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono text-sm">
                        {formatPriceOrDash(row.b, currency)}
                      </span>
                      {row.b !== null && (
                        <span className="ml-1 text-[10px] text-muted-foreground font-normal">
                          /1M
                        </span>
                      )}
                    </WinnerCell>
                  </tr>
                );
              })}

              {(() => {
                const a = viewA.profile?.webSearchPer1K ?? null;
                const b = viewB.profile?.webSearchPer1K ?? null;
                const win = pickWinner(a, b, "lower");
                return (
                  <tr>
                    <td className="py-3 px-4 text-muted-foreground font-medium">
                      {t.priceWebSearch}
                    </td>
                    <WinnerCell
                      winner={win}
                      side="a"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {a !== null
                          ? fmt(t.per1kCalls, {
                              price: formatCurrencyPer1M(a, currency),
                            })
                          : "—"}
                      </span>
                    </WinnerCell>
                    <WinnerCell
                      winner={win}
                      side="b"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {b !== null
                          ? fmt(t.per1kCalls, {
                              price: formatCurrencyPer1M(b, currency),
                            })
                          : "—"}
                      </span>
                    </WinnerCell>
                  </tr>
                );
              })()}

              <tr>
                <td className="py-3 px-4 text-muted-foreground font-medium">
                  {t.priceLongContext}
                </td>
                <td className="py-3 px-4 font-mono text-[11px]">
                  {viewA.profile && viewA.profile.pricingTiers.length > 0
                    ? viewA.profile.pricingTiers
                        .map(
                          (tier) =>
                            `>${formatTokensCount(tier.minPromptTokens)}: ${formatPriceOrDash(tier.inputPer1M, currency)} / ${formatPriceOrDash(tier.outputPer1M, currency)}`
                        )
                        .join(dict.common.semicolon)
                    : t.noPricingTiers}
                </td>
                <td className="py-3 px-4 font-mono text-[11px]">
                  {viewB.profile && viewB.profile.pricingTiers.length > 0
                    ? viewB.profile.pricingTiers
                        .map(
                          (tier) =>
                            `>${formatTokensCount(tier.minPromptTokens)}: ${formatPriceOrDash(tier.inputPer1M, currency)} / ${formatPriceOrDash(tier.outputPer1M, currency)}`
                        )
                        .join(dict.common.semicolon)
                    : t.noPricingTiers}
                </td>
              </tr>

              {(() => {
                const a = viewA.bestRelayPrice?.price ?? null;
                const b = viewB.bestRelayPrice?.price ?? null;
                const win = pickWinner(a, b, "lower");
                return (
                  <tr>
                    <td className="py-3 px-4 text-muted-foreground font-medium">
                      {t.priceBestRelay}
                    </td>
                    <WinnerCell
                      winner={win}
                      side="a"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      {viewA.bestRelayPrice ? (
                        <div>
                          <span className="font-mono text-sm">
                            {formatCurrencyPer1M(
                              viewA.bestRelayPrice.price,
                              currency
                            )}
                          </span>
                          <span className="ml-1 text-[10px] text-muted-foreground font-normal">
                            /1M ·{" "}
                            <LocaleLink
                              href={`/providers/${viewA.bestRelayPrice.slug}`}
                              className="hover:underline"
                            >
                              {viewA.bestRelayPrice.stationName}
                            </LocaleLink>
                          </span>
                        </div>
                      ) : (
                        "—"
                      )}
                    </WinnerCell>
                    <WinnerCell
                      winner={win}
                      side="b"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      {viewB.bestRelayPrice ? (
                        <div>
                          <span className="font-mono text-sm">
                            {formatCurrencyPer1M(
                              viewB.bestRelayPrice.price,
                              currency
                            )}
                          </span>
                          <span className="ml-1 text-[10px] text-muted-foreground font-normal">
                            /1M ·{" "}
                            <LocaleLink
                              href={`/providers/${viewB.bestRelayPrice.slug}`}
                              className="hover:underline"
                            >
                              {viewB.bestRelayPrice.stationName}
                            </LocaleLink>
                          </span>
                        </div>
                      ) : (
                        "—"
                      )}
                    </WinnerCell>
                  </tr>
                );
              })()}
            </tbody>
          </table>
        </div>
      </Card>

      {/* SECTION 3: Performance & Reliability */}
      <Card className="overflow-hidden">
        <div className="border-b border-border/70 bg-secondary/25 px-4 py-3 text-sm font-semibold text-foreground">
          {t.sectionPerf}
        </div>

        {(viewA.ttftP50Ms !== null ||
          viewB.ttftP50Ms !== null ||
          viewA.tpsP50 !== null ||
          viewB.tpsP50 !== null) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 border-b border-border/60 bg-muted/10 tabular-nums text-xs">
            <div className="space-y-2.5">
              <div className="font-medium text-muted-foreground">
                {t.perfTtftBar}
              </div>
              <div className="space-y-2">
                {[
                  {
                    name: viewA.model.displayName,
                    val: viewA.ttftP50Ms,
                    color: COLOR_A,
                  },
                  {
                    name: viewB.model.displayName,
                    val: viewB.ttftP50Ms,
                    color: COLOR_B,
                  },
                ].map((item) => (
                  <div key={item.name} className="space-y-1">
                    <div className="flex justify-between">
                      <span>{item.name}</span>
                      <span className="font-mono font-semibold">
                        {formatLatencyAuto(item.val)}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-secondary overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: item.val
                            ? `${Math.max(8, Math.round((item.val / maxTtft) * 100))}%`
                            : "0%",
                          backgroundColor: item.color,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="font-medium text-muted-foreground">
                {t.perfTpsBar}
              </div>
              <div className="space-y-2">
                {[
                  {
                    name: viewA.model.displayName,
                    val: viewA.tpsP50,
                    color: COLOR_A,
                  },
                  {
                    name: viewB.model.displayName,
                    val: viewB.tpsP50,
                    color: COLOR_B,
                  },
                ].map((item) => (
                  <div key={item.name} className="space-y-1">
                    <div className="flex justify-between">
                      <span>{item.name}</span>
                      <span className="font-mono font-semibold">
                        {item.val !== null ? `${item.val.toFixed(1)} tok/s` : "—"}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-secondary overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: item.val
                            ? `${Math.max(8, Math.round((item.val / maxTps) * 100))}%`
                            : "0%",
                          backgroundColor: item.color,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums table-fixed min-w-[620px]">
            <tbody className="divide-y divide-border/60">
              {(() => {
                const win = pickWinner(viewA.ttftP50Ms, viewB.ttftP50Ms, "lower");
                return (
                  <tr>
                    <td className="py-3 px-4 w-[200px] text-muted-foreground font-medium">
                      {t.perfTtftP50}
                    </td>
                    <WinnerCell
                      winner={win}
                      side="a"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {formatLatencyAuto(viewA.ttftP50Ms)}
                      </span>
                    </WinnerCell>
                    <WinnerCell
                      winner={win}
                      side="b"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {formatLatencyAuto(viewB.ttftP50Ms)}
                      </span>
                    </WinnerCell>
                  </tr>
                );
              })()}
              {(() => {
                const win = pickWinner(viewA.ttftP90Ms, viewB.ttftP90Ms, "lower");
                return (
                  <tr>
                    <td className="py-3 px-4 text-muted-foreground font-medium">
                      {t.perfTtftP90}
                    </td>
                    <WinnerCell
                      winner={win}
                      side="a"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {formatLatencyAuto(viewA.ttftP90Ms)}
                      </span>
                    </WinnerCell>
                    <WinnerCell
                      winner={win}
                      side="b"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {formatLatencyAuto(viewB.ttftP90Ms)}
                      </span>
                    </WinnerCell>
                  </tr>
                );
              })()}
              {(() => {
                const win = pickWinner(viewA.tpsP50, viewB.tpsP50, "higher");
                return (
                  <tr>
                    <td className="py-3 px-4 text-muted-foreground font-medium">
                      {t.perfTpsP50}
                    </td>
                    <WinnerCell
                      winner={win}
                      side="a"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {viewA.tpsP50 !== null
                          ? `${viewA.tpsP50.toFixed(1)} tok/s`
                          : "—"}
                      </span>
                    </WinnerCell>
                    <WinnerCell
                      winner={win}
                      side="b"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {viewB.tpsP50 !== null
                          ? `${viewB.tpsP50.toFixed(1)} tok/s`
                          : "—"}
                      </span>
                    </WinnerCell>
                  </tr>
                );
              })()}
              {(() => {
                const win = pickWinner(
                  viewA.uptime1dPct,
                  viewB.uptime1dPct,
                  "higher"
                );
                return (
                  <tr>
                    <td className="py-3 px-4 text-muted-foreground font-medium">
                      {t.perfUptime24h}
                    </td>
                    <WinnerCell
                      winner={win}
                      side="a"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {viewA.uptime1dPct !== null
                          ? `${viewA.uptime1dPct.toFixed(2)}%`
                          : "—"}
                      </span>
                    </WinnerCell>
                    <WinnerCell
                      winner={win}
                      side="b"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {viewB.uptime1dPct !== null
                          ? `${viewB.uptime1dPct.toFixed(2)}%`
                          : "—"}
                      </span>
                    </WinnerCell>
                  </tr>
                );
              })()}
              {(() => {
                const win = pickWinner(
                  viewA.vendorUptime30dPct,
                  viewB.vendorUptime30dPct,
                  "higher"
                );
                return (
                  <tr>
                    <td className="py-3 px-4 text-muted-foreground font-medium">
                      {t.perfVendorUptime30d}
                    </td>
                    <WinnerCell
                      winner={win}
                      side="a"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {viewA.vendorUptime30dPct !== null
                          ? `${viewA.vendorUptime30dPct.toFixed(2)}%`
                          : "—"}
                      </span>
                    </WinnerCell>
                    <WinnerCell
                      winner={win}
                      side="b"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      <span className="font-mono">
                        {viewB.vendorUptime30dPct !== null
                          ? `${viewB.vendorUptime30dPct.toFixed(2)}%`
                          : "—"}
                      </span>
                    </WinnerCell>
                  </tr>
                );
              })()}
              <tr>
                <td className="py-3 px-4 text-muted-foreground font-medium">
                  {t.perfVendorStatus}
                </td>
                <td className="py-3 px-4">
                  {viewA.official?.vendorData?.vendorStatus ? (
                    <span
                      className={cn(
                        "rounded border px-2 py-0.5 text-[11px] font-medium",
                        vendorStatusClass(
                          viewA.official.vendorData.vendorStatus
                        )
                      )}
                    >
                      {formatVendorStatusL(
                        viewA.official.vendorData.vendorStatus,
                        dict
                      )}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="py-3 px-4">
                  {viewB.official?.vendorData?.vendorStatus ? (
                    <span
                      className={cn(
                        "rounded border px-2 py-0.5 text-[11px] font-medium",
                        vendorStatusClass(
                          viewB.official.vendorData.vendorStatus
                        )
                      )}
                    >
                      {formatVendorStatusL(
                        viewB.official.vendorData.vendorStatus,
                        dict
                      )}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
              {(() => {
                const win = pickWinner(
                  viewA.bestRelayTtft?.ttftMs,
                  viewB.bestRelayTtft?.ttftMs,
                  "lower"
                );
                return (
                  <tr>
                    <td className="py-3 px-4 text-muted-foreground font-medium">
                      {t.perfBestRelayTtft}
                    </td>
                    <WinnerCell
                      winner={win}
                      side="a"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      {viewA.bestRelayTtft ? (
                        <span className="font-mono">
                          {formatLatencyAuto(viewA.bestRelayTtft.ttftMs)}
                          <span className="ml-1.5 text-[10px] text-muted-foreground font-sans font-normal">
                            ({viewA.bestRelayTtft.stationName})
                          </span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </WinnerCell>
                    <WinnerCell
                      winner={win}
                      side="b"
                      highlight={highlightBest}
                      betterTitle={t.betterTitle}
                    >
                      {viewB.bestRelayTtft ? (
                        <span className="font-mono">
                          {formatLatencyAuto(viewB.bestRelayTtft.ttftMs)}
                          <span className="ml-1.5 text-[10px] text-muted-foreground font-sans font-normal">
                            ({viewB.bestRelayTtft.stationName})
                          </span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </WinnerCell>
                  </tr>
                );
              })()}
            </tbody>
          </table>
        </div>
      </Card>

      {/* SECTION 4: Benchmarks */}
      <section id="benchmarks" className="scroll-mt-28 space-y-4">
        <IntelligenceRankingChart
          peers={benchmarkPeers}
          highlightedModels={[
            {
              id: viewA.model.id,
              upstreamId: viewA.profile?.upstreamId,
              name: viewA.model.displayName,
              color: COLOR_A,
            },
            {
              id: viewB.model.id,
              upstreamId: viewB.profile?.upstreamId,
              name: viewB.model.displayName,
              color: COLOR_B,
            },
          ]}
          mode="compare"
          currency={currency}
        />

        <Card className="overflow-hidden">
          <div className="border-b border-border/70 bg-secondary/25 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-amber-500" />
              <span className="text-sm font-semibold text-foreground">
                {t.sectionBenchmarks}
              </span>
            </div>
            <span className="text-[11px] text-muted-foreground">
              {t.benchmarksSource}
            </span>
          </div>

          {benchmarkComparison.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              {t.benchmarksEmpty}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-border/60">
              {radarData.length >= 3 && (
                <div className="p-5 lg:col-span-5 flex flex-col justify-between">
                  <div className="flex items-center justify-center gap-4 text-xs mb-2">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: COLOR_A }}
                      />
                      {viewA.model.shortName}
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: COLOR_B }}
                      />
                      {viewB.model.shortName}
                    </span>
                  </div>
                  <div className="h-[280px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <RadarChart data={radarData} outerRadius="72%">
                        <PolarGrid stroke="var(--border)" />
                        <PolarAngleAxis
                          dataKey="metric"
                          tick={{
                            fontSize: 11,
                            fill: "var(--muted-foreground)",
                          }}
                        />
                        <PolarRadiusAxis
                          angle={30}
                          domain={[0, 100]}
                          tick={{ fontSize: 10 }}
                          tickCount={5}
                        />
                        <Radar
                          name={viewA.model.displayName}
                          dataKey="A"
                          stroke={COLOR_A}
                          fill={COLOR_A}
                          fillOpacity={0.22}
                          strokeWidth={2}
                        />
                        <Radar
                          name={viewB.model.displayName}
                          dataKey="B"
                          stroke={COLOR_B}
                          fill={COLOR_B}
                          fillOpacity={0.22}
                          strokeWidth={2}
                        />
                        <RechartsTooltip
                          contentStyle={{
                            fontSize: "12px",
                            borderRadius: "8px",
                            borderColor: "var(--border)",
                            backgroundColor: "var(--popover)",
                            color: "var(--popover-foreground)",
                          }}
                        />
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              <div
                className={cn(
                  "overflow-x-auto",
                  radarData.length >= 3 ? "lg:col-span-7" : "lg:col-span-12"
                )}
              >
                <table className="w-full text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-border/70 text-left text-[11px] text-muted-foreground bg-muted/15">
                      <th className="py-2.5 px-4 font-medium">
                        {t.colDimension}
                      </th>
                      <th className="py-2.5 px-4 font-semibold text-foreground">
                        {viewA.model.shortName}
                      </th>
                      <th className="py-2.5 px-4 font-semibold text-foreground">
                        {viewB.model.shortName}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {benchmarkComparison.map((row) => {
                      const diff =
                        row.a !== null && row.b !== null
                          ? Number((row.a - row.b).toFixed(1))
                          : null;
                      return (
                        <tr key={row.key}>
                          <td className="py-3 px-4">
                            <div className="font-medium text-foreground">
                              {row.label}
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                              {row.description}
                            </div>
                          </td>
                          <WinnerCell
                            winner={row.winner}
                            side="a"
                            highlight={highlightBest}
                            betterTitle={t.betterTitle}
                          >
                            <div className="flex items-center gap-1.5 font-mono text-sm">
                              <span>
                                {row.a !== null ? row.a.toFixed(1) : "—"}
                              </span>
                              {diff !== null && diff > 0 && (
                                <span className="rounded bg-emerald-500/15 px-1 py-0 text-[10px] text-emerald-700 dark:text-emerald-300">
                                  +{diff.toFixed(1)}
                                </span>
                              )}
                            </div>
                          </WinnerCell>
                          <WinnerCell
                            winner={row.winner}
                            side="b"
                            highlight={highlightBest}
                            betterTitle={t.betterTitle}
                          >
                            <div className="flex items-center gap-1.5 font-mono text-sm">
                              <span>
                                {row.b !== null ? row.b.toFixed(1) : "—"}
                              </span>
                              {diff !== null && diff < 0 && (
                                <span className="rounded bg-emerald-500/15 px-1 py-0 text-[10px] text-emerald-700 dark:text-emerald-300">
                                  +{Math.abs(diff).toFixed(1)}
                                </span>
                              )}
                            </div>
                          </WinnerCell>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>
      </section>

      {/* SECTION 5: Features & Parameters */}
      <Card className="overflow-hidden">
        <div className="border-b border-border/70 bg-secondary/25 px-4 py-3 text-sm font-semibold text-foreground">
          {t.sectionFeatures}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs table-fixed min-w-[620px]">
            <tbody className="divide-y divide-border/60">
              {featureRows.map((row) => (
                <tr key={row.label}>
                  <td className="py-3 px-4 w-[200px] text-muted-foreground font-medium">
                    {row.label}
                  </td>
                  <td className="py-3 px-4">
                    <BoolPill value={row.a} dict={dict} />
                  </td>
                  <td className="py-3 px-4">
                    <BoolPill value={row.b} dict={dict} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* SECTION 6: FAQ */}
      {faqItems.length > 0 && (
        <Card className="p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <HelpCircle className="h-4 w-4 text-indigo-500" />
            <span>{t.faqTitle}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {faqItems.map((item) => (
              <div
                key={item.q}
                className="rounded-lg border border-border/70 bg-secondary/20 p-3.5 space-y-1.5"
              >
                <div className="text-xs font-semibold text-foreground">
                  {item.q}
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {item.a}
                </p>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-border/60 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-muted-foreground flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
              {t.faqCtaText}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline" className="h-7 text-xs">
                <LocaleLink
                  href={buildModelDetailHref(viewA.model, viewA.profile)}
                >
                  {fmt(t.faqDetailBtn, { model: viewA.model.displayName })}
                </LocaleLink>
              </Button>
              <Button asChild size="sm" variant="outline" className="h-7 text-xs">
                <LocaleLink
                  href={buildModelDetailHref(viewB.model, viewB.profile)}
                >
                  {fmt(t.faqDetailBtn, { model: viewB.model.displayName })}
                </LocaleLink>
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
