"use client";

import React, { useMemo } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  ShieldAlert,
  TrendingDown,
} from "lucide-react";
import type {
  BenchGeckoAttribution,
  DegradationEventItem,
  DegradationEventType,
  ModelDegradationOverviewItem,
  ModelDriftHistoryPoint,
} from "@ob/core/degradation";
import { Card } from "@ob/ui/card";
import { Badge } from "@ob/ui/badge";
import { cn } from "@ob/contracts/utils";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";
import { fmt } from "@/i18n";

export interface ModelDegradationData {
  attribution: BenchGeckoAttribution;
  overview: ModelDegradationOverviewItem | null;
  history: ModelDriftHistoryPoint[];
  events: DegradationEventItem[];
}

interface ModelDegradationSectionProps {
  modelName: string;
  data: ModelDegradationData;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function ModelDegradationSection({
  modelName,
  data,
}: ModelDegradationSectionProps) {
  const { dict } = useI18n();
  const t = dict.degradation;
  const { attribution, overview, history, events } = data;

  const driftPoints = useMemo(
    () => history.filter((p) => p.driftScore !== null),
    [history]
  );

  const chartData = useMemo(() => {
    if (driftPoints.length < 2) return null;
    const W = 640;
    const H = 180;
    const pad = { top: 18, right: 20, bottom: 28, left: 38 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const scores = driftPoints.map((p) => p.driftScore as number);
    const minVal = Math.max(0, Math.floor((Math.min(...scores) - 10) / 10) * 10);
    const maxVal = 100;
    const span = Math.max(10, maxVal - minVal);

    const toX = (i: number) =>
      round2(pad.left + (i / Math.max(1, driftPoints.length - 1)) * plotW);
    const toY = (v: number) =>
      round2(pad.top + (1 - (v - minVal) / span) * plotH);

    const pts = driftPoints.map((p, i) => ({
      x: toX(i),
      y: toY(p.driftScore as number),
      date: p.runDate,
    }));
    const polyline = pts.map((p) => `${p.x},${p.y}`).join(" ");
    const baselineY =
      overview?.baselineScore !== null && overview?.baselineScore !== undefined
        ? toY(overview.baselineScore)
        : null;

    return {
      W,
      H,
      pad,
      pts,
      polyline,
      baselineY,
      yTicks: [minVal, Math.round((minVal + maxVal) / 2), maxVal],
      toY,
    };
  }, [driftPoints, overview]);

  const healthStatus = overview?.healthStatus ?? "untracked";
  const vendorStatus = overview?.vendorStatus ?? null;
  const vendorHasOutage =
    vendorStatus !== null &&
    vendorStatus.unresolvedCount > 0;

  const renderHealthBadge = () => {
    if (healthStatus === "healthy") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-3 w-3" />
          {t.statusHealthy}
        </span>
      );
    }
    if (healthStatus === "suspected_degradation") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
          <TrendingDown className="h-3 w-3" />
          {t.statusSuspected}
        </span>
      );
    }
    if (healthStatus === "serving_outage") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
          <AlertTriangle className="h-3 w-3" />
          {t.statusOutage}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/60 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
        <Clock className="h-3 w-3" />
        {healthStatus === "unknown" ? t.vendorNoData : t.statusUntracked}
      </span>
    );
  };

  const renderEventBadge = (type: DegradationEventType) => {
    if (type === "SUSPECTED_DEGRADATION") {
      return (
        <Badge
          variant="outline"
          className="border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[10px]"
        >
          {t.eventSuspected}
        </Badge>
      );
    }
    if (type === "SERVING_OUTAGE") {
      return (
        <Badge
          variant="outline"
          className="border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px]"
        >
          {t.eventOutage}
        </Badge>
      );
    }
    return (
      <Badge
        variant="outline"
        className="border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-[10px]"
      >
        {t.eventFinding}
      </Badge>
    );
  };

  return (
    <section id="degradation" className="scroll-mt-28 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-indigo-500" />
              {t.title}
            </h2>
            {renderHealthBadge()}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">{t.subtitle}</p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground/65">
            <a
              href={attribution.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
            >
              <span>{attribution.label}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
            {overview?.driftStatus === "consensus" && (
              <>
                <span>·</span>
                <span>{t.sourceConsensus}</span>
              </>
            )}
          </span>
          <LocaleLink
            href="/degradation"
            className="inline-flex items-center gap-1 font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            <span>{t.modelsTitle}</span>
            <ArrowRight className="h-3 w-3" />
          </LocaleLink>
        </div>
      </div>

      {/* 4 Key Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-4 space-y-1">
          <div className="text-[11px] text-muted-foreground">
            {t.colDriftScore}
          </div>
          <div className="font-mono text-xl font-semibold tabular-nums text-foreground">
            {overview?.driftScore !== null && overview?.driftScore !== undefined
              ? overview.driftScore.toFixed(1)
              : "—"}
          </div>
          <div className="text-[11px] text-muted-foreground font-mono">
            {overview?.runDate ?? t.statusUntracked}
          </div>
        </Card>

        <Card className="p-4 space-y-1">
          <div className="text-[11px] text-muted-foreground">{t.colDelta}</div>
          <div className="font-mono text-xl font-semibold tabular-nums">
            {overview?.driftScore === null || overview?.driftScore === undefined ? (
              <span className="text-muted-foreground">—</span>
            ) : (overview.historyCount ?? 0) <= 1 || overview.deltaPoints === null ? (
              <span className="text-sm font-medium text-muted-foreground">
                {t.baselineTag}
              </span>
            ) : (
              <span
                className={cn(
                  overview.deltaPoints < 0
                    ? "text-rose-600 dark:text-rose-400"
                    : overview.deltaPoints > 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-foreground"
                )}
              >
                {overview.deltaPoints > 0 ? "+" : ""}
                {overview.deltaPoints.toFixed(1)}
              </span>
            )}
          </div>
          <div className="text-[11px] text-muted-foreground font-mono">
            {overview?.driftScore !== null &&
            overview?.driftScore !== undefined &&
            (overview.flippedAnswers !== null || overview.refusals !== null)
              ? `${t.colSignals}: ${overview.flippedAnswers ?? 0} / ${overview.refusals ?? 0}`
              : "—"}
          </div>
        </Card>

        <Card className="p-4 space-y-1">
          <div className="text-[11px] text-muted-foreground">{t.colBench}</div>
          <div className="font-mono text-xl font-semibold tabular-nums text-foreground">
            {overview?.benchAvgScore !== null &&
            overview?.benchAvgScore !== undefined
              ? overview.benchAvgScore.toFixed(1)
              : "—"}
            {overview?.benchRank !== null && overview?.benchRank !== undefined && (
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                #{overview.benchRank}
              </span>
            )}
          </div>
        </Card>

        <Card className="p-4 space-y-1">
          <div className="text-[11px] text-muted-foreground">
            {t.vendorStatusTitle}
          </div>
          <div className="text-sm font-semibold">
            {vendorStatus === null ? (
              <span className="text-muted-foreground">{t.vendorNoData}</span>
            ) : vendorHasOutage ? (
              <span className="text-amber-600 dark:text-amber-400">
                {vendorStatus.unresolvedCount > 0
                  ? fmt(t.vendorUnresolved, {
                      count: vendorStatus.unresolvedCount,
                    })
                  : t.vendorIncident}
              </span>
            ) : (
              <span className="text-emerald-600 dark:text-emerald-400">
                {t.vendorOperational}
              </span>
            )}
          </div>
          <div className="text-[11px] text-muted-foreground truncate">
            {vendorStatus?.summary || (overview?.vendorKey === "google" ? "TCPING.CN" : overview?.vendor)}
            {vendorStatus?.collectedAt && " · " + new Date(vendorStatus.collectedAt).toISOString().slice(0, 16).replace("T", " ") + " UTC"}
          </div>
        </Card>
      </div>

      {/* Trend & Attribution Events */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-7 p-5 space-y-3">
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold text-foreground">
              {fmt(t.trendTitle, { model: modelName })}
            </h3>
            <p className="text-xs text-muted-foreground">{t.trendSubtitle}</p>
          </div>

          {driftPoints.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-muted/20 px-4 py-6 text-xs text-muted-foreground">
              {t.trendEmpty}
            </div>
          ) : driftPoints.length === 1 ? (
            <div className="rounded-lg border border-border/70 bg-secondary/25 px-4 py-4 flex items-center gap-2.5 text-xs text-muted-foreground">
              <Info className="h-4 w-4 text-indigo-500 shrink-0" />
              <span>
                {fmt(t.trendSingle, {
                  date: driftPoints[0].runDate,
                  score: (driftPoints[0].driftScore ?? 0).toFixed(1),
                })}
              </span>
            </div>
          ) : (
            chartData && (
              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${chartData.W} ${chartData.H}`}
                  className="w-full h-auto select-none"
                  role="img"
                  aria-label={fmt(t.trendTitle, { model: modelName })}
                >
                  {chartData.yTicks.map((val) => {
                    const y = chartData.toY(val);
                    return (
                      <g key={val}>
                        <line
                          x1={chartData.pad.left}
                          y1={y}
                          x2={chartData.W - chartData.pad.right}
                          y2={y}
                          stroke="var(--border)"
                          strokeDasharray="3 4"
                        />
                        <text
                          x={chartData.pad.left - 8}
                          y={round2(y + 3.5)}
                          textAnchor="end"
                          fontSize={10}
                          fontFamily="var(--font-mono), monospace"
                          fill="var(--muted-foreground)"
                        >
                          {val}
                        </text>
                      </g>
                    );
                  })}
                  {chartData.baselineY !== null && (
                    <line
                      x1={chartData.pad.left}
                      y1={chartData.baselineY}
                      x2={chartData.W - chartData.pad.right}
                      y2={chartData.baselineY}
                      stroke="#10b981"
                      strokeDasharray="5 4"
                      strokeOpacity={0.7}
                    />
                  )}
                  <polyline
                    fill="none"
                    stroke="#4f46e5"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={chartData.polyline}
                  />
                  {chartData.pts.map((p) => (
                    <g key={p.date}>
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={3.5}
                        fill="#4f46e5"
                        stroke="var(--card)"
                        strokeWidth={1.5}
                      />
                      <text
                        x={p.x}
                        y={chartData.H - 6}
                        textAnchor="middle"
                        fontSize={9.5}
                        fontFamily="var(--font-mono), monospace"
                        fill="var(--muted-foreground)"
                      >
                        {p.date.slice(5)}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
            )
          )}
        </Card>

        <Card className="lg:col-span-5 p-5 flex flex-col justify-between gap-3">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">
              {t.eventsTitle}
            </h3>
            {events.length === 0 ? (
              <p className="text-xs text-muted-foreground py-3">
                {t.eventsEmpty}
              </p>
            ) : (
              <div className="space-y-3 divide-y divide-border/60">
                {events.slice(0, 4).map((ev) => (
                  <div key={ev.eventKey} className="pt-2.5 first:pt-0 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      {renderEventBadge(ev.eventType)}
                      <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                        {ev.detectedAt.slice(0, 10)}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-foreground">
                      {ev.title}
                    </div>
                    <p className="text-[11px] leading-relaxed text-muted-foreground line-clamp-2">
                      {ev.summary}
                    </p>
                    {ev.sourceUrl && (
                      <a
                        href={ev.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        <span>{t.sourceLink}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>
    </section>
  );
}
