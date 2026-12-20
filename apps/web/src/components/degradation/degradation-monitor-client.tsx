"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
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
  VendorStatusResult,
} from "@ob/core/degradation";
import { Card } from "@ob/ui/card";
import { Badge } from "@ob/ui/badge";
import { cn } from "@ob/contracts/utils";
import { VendorLogo } from "@/components/brand/vendor-logo";
import { useI18n } from "@/components/i18n/i18n-provider";
import { fmt } from "@/i18n";

interface DegradationMonitorClientProps {
  attribution: BenchGeckoAttribution;
  vendors: VendorStatusResult[];
  models: ModelDegradationOverviewItem[];
  histories: Record<string, ModelDriftHistoryPoint[]>;
  events: DegradationEventItem[];
}

const VENDOR_LABELS: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Gemini API · TCPING.CN",
};

const VENDOR_STATUS_URLS: Record<string, string> = {
  openai: "https://status.openai.com",
  anthropic: "https://status.claude.com",
  google: "https://www.tcping.cn/status-history/api-gemini",
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function DegradationMonitorClient({
  attribution,
  vendors,
  models,
  histories,
  events,
}: DegradationMonitorClientProps) {
  const { dict } = useI18n();
  const t = dict.degradation;

  const defaultSelected = useMemo(() => {
    const withDrift = models.find((m) => m.driftScore !== null);
    return withDrift?.modelId ?? models[0]?.modelId ?? "";
  }, [models]);

  const [selectedModelId, setSelectedModelId] = useState<string>(defaultSelected);
  const [eventFilter, setEventFilter] = useState<"all" | DegradationEventType>("all");

  const selectedModel =
    models.find((m) => m.modelId === selectedModelId) ?? models[0] ?? null;

  const selectedHistory = useMemo(() => {
    if (!selectedModel) return [];
    return (histories[selectedModel.modelId] ?? []).filter(
      (p) => p.driftScore !== null
    );
  }, [histories, selectedModel]);

  const filteredEvents = useMemo(() => {
    if (eventFilter === "all") return events;
    return events.filter((e) => e.eventType === eventFilter);
  }, [events, eventFilter]);

  const vendorCards = useMemo(() => {
    const byKey = new Map(vendors.map((v) => [v.vendor, v]));
    const keys = Array.from(
      new Set([
        ...models
          .map((m) => m.vendorKey)
          .filter((k): k is "openai" | "anthropic" | "google" => k !== null),
        ...vendors.map((v) => v.vendor),
      ])
    );
    return keys.map((key) => ({
      vendor: key,
      label: VENDOR_LABELS[key] ?? key,
      url: VENDOR_STATUS_URLS[key] ?? "#",
      status: byKey.get(key) ?? null,
    }));
  }, [models, vendors]);

  const renderHealthBadge = (
    status: ModelDegradationOverviewItem["healthStatus"]
  ) => {
    if (status === "healthy") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-3 w-3" />
          {t.statusHealthy}
        </span>
      );
    }
    if (status === "suspected_degradation") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
          <TrendingDown className="h-3 w-3" />
          {t.statusSuspected}
        </span>
      );
    }
    if (status === "serving_outage") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
          <AlertTriangle className="h-3 w-3" />
          {t.statusOutage}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
        <Clock className="h-3 w-3" />
        {status === "unknown" ? t.vendorNoData : t.statusUntracked}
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

  // Deterministic SVG trend chart coordinates (rounded to 2 decimals)
  const chartData = useMemo(() => {
    if (selectedHistory.length < 2) return null;
    const W = 680;
    const H = 200;
    const pad = { top: 20, right: 24, bottom: 32, left: 42 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const scores = selectedHistory.map((p) => p.driftScore as number);
    const minVal = Math.max(0, Math.floor((Math.min(...scores) - 10) / 10) * 10);
    const maxVal = 100;
    const span = Math.max(10, maxVal - minVal);

    const toX = (i: number) =>
      round2(pad.left + (i / Math.max(1, selectedHistory.length - 1)) * plotW);
    const toY = (v: number) =>
      round2(pad.top + (1 - (v - minVal) / span) * plotH);

    const pts = selectedHistory.map((p, i) => ({
      x: toX(i),
      y: toY(p.driftScore as number),
      score: p.driftScore as number,
      date: p.runDate,
    }));
    const polyline = pts.map((p) => `${p.x},${p.y}`).join(" ");
    const baselineY =
      selectedModel?.baselineScore !== null &&
      selectedModel?.baselineScore !== undefined
        ? toY(selectedModel.baselineScore)
        : null;

    const yTicks = [minVal, Math.round((minVal + maxVal) / 2), maxVal];
    return { W, H, pad, pts, polyline, baselineY, yTicks, toY };
  }, [selectedHistory, selectedModel]);

  return (
    <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Header */}
      <header className="space-y-3 border-b border-border pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            {t.eyebrow}
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground/65">
            <a
              href={attribution.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
            >
              <span>{attribution.label}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
            {models.some((m) => m.driftStatus === "consensus") && (
              <>
                <span>·</span>
                <span>{t.sourceConsensus}</span>
              </>
            )}
          </span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
          {t.title}
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
          {t.subtitle}
        </p>
      </header>

      {/* Official Statuspage Attribution Strip */}
      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Activity className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <span>{t.vendorStatusTitle}</span>
        </h2>
        <p className="text-xs text-muted-foreground">{t.statuspageNote}</p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {vendorCards.map((vc) => {
            const hasOutage =
              vc.status !== null &&
              vc.status.unresolvedCount > 0;
            return (
              <a
                key={vc.vendor}
                href={vc.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group rounded-xl border border-border bg-card p-4 transition-colors hover:border-indigo-500/40 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <VendorLogo vendor={vc.vendor} className="h-[18px] w-[18px]" />
                    <span className="text-xs font-semibold text-foreground truncate">
                      {vc.label}
                    </span>
                  </div>
                  {vc.status === null ? (
                    <span className="text-[11px] text-muted-foreground">
                      {t.vendorNoData}
                    </span>
                  ) : hasOutage ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="h-3 w-3" />
                      {vc.status.unresolvedCount > 0
                        ? fmt(t.vendorUnresolved, {
                            count: vc.status.unresolvedCount,
                          })
                        : t.vendorIncident}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" />
                      {t.vendorOperational}
                    </span>
                  )}
                </div>
                <p className="text-[11px] leading-snug text-muted-foreground line-clamp-2">
                  {vc.status?.summary}
                </p>
                {vc.status?.scope?.notice && (
                  <p className="text-[11px] leading-snug text-muted-foreground">
                    {t.vendorOther} · {vc.status.scope.notice}
                  </p>
                )}
                <p className="text-[11px] text-muted-foreground">
                  {vc.status?.collectedAt && new Date(vc.status.collectedAt).toISOString().slice(0, 16).replace("T", " ") + " UTC"}
                </p>
              </a>
            );
          })}
        </div>
      </section>

      {/* Monitored Enabled Models Overview Table */}
      <section className="space-y-3">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <ShieldAlert className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <span>{t.modelsTitle}</span>
          </h2>
          <p className="text-xs text-muted-foreground">{t.modelsHint}</p>
        </div>

        <Card className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-muted/40 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">{t.colModel}</th>
                <th className="px-4 py-3 font-medium">{t.colHealth}</th>
                <th className="px-4 py-3 font-medium text-right">
                  {t.colDriftScore}
                </th>
                <th className="px-4 py-3 font-medium text-right">
                  {t.colDelta}
                </th>
                <th className="px-4 py-3 font-medium text-right">
                  {t.colBench}
                </th>
                <th className="px-4 py-3 font-medium text-right">
                  {t.colSignals}
                </th>
                <th className="px-4 py-3 font-medium text-right">
                  {t.colRunDate}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {models.map((m) => {
                const isSelected = selectedModel?.modelId === m.modelId;
                return (
                  <tr
                    key={m.modelId}
                    onClick={() => setSelectedModelId(m.modelId)}
                    className={cn(
                      "cursor-pointer transition-colors hover:bg-secondary/40",
                      isSelected && "bg-indigo-500/[0.06]"
                    )}
                  >
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2.5">
                        <VendorLogo vendor={m.vendor} className="h-5 w-5" />
                        <div>
                          <div className="font-semibold text-foreground">
                            {m.displayName}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {m.vendor}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {renderHealthBadge(m.healthStatus)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {m.driftScore !== null ? (
                        <span className="font-semibold text-foreground">
                          {m.driftScore.toFixed(1)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {m.driftScore === null ? (
                        <span className="text-muted-foreground">—</span>
                      ) : m.historyCount <= 1 || m.deltaPoints === null ? (
                        <span className="text-[11px] text-muted-foreground">
                          {t.baselineTag}
                        </span>
                      ) : (
                        <span
                          className={cn(
                            m.deltaPoints < 0
                              ? "text-rose-600 dark:text-rose-400 font-semibold"
                              : m.deltaPoints > 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-muted-foreground"
                          )}
                        >
                          {m.deltaPoints > 0 ? "+" : ""}
                          {m.deltaPoints.toFixed(1)}
                          {m.deltaPct !== null
                            ? ` (${m.deltaPct > 0 ? "+" : ""}${m.deltaPct.toFixed(1)}%)`
                            : ""}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {m.benchAvgScore !== null ? (
                        <span className="text-foreground">
                          {m.benchAvgScore.toFixed(1)}
                          {m.benchRank !== null && (
                            <span className="ml-1 text-[10px] text-muted-foreground">
                              #{m.benchRank}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-muted-foreground">
                      {m.driftScore !== null &&
                      (m.flippedAnswers !== null || m.refusals !== null)
                        ? `${m.flippedAnswers ?? 0} / ${m.refusals ?? 0}`
                        : "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-muted-foreground">
                      {m.runDate ?? "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      </section>

      {/* Selected Model Historical Drift Trend */}
      {selectedModel && (
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-foreground">
                {fmt(t.trendTitle, { model: selectedModel.displayName })}
              </h2>
              <p className="text-xs text-muted-foreground">{t.trendSubtitle}</p>
            </div>
            {renderHealthBadge(selectedModel.healthStatus)}
          </div>

          {selectedHistory.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-muted/20 px-4 py-8 text-center text-xs text-muted-foreground">
              {t.trendEmpty}
            </div>
          ) : selectedHistory.length === 1 ? (
            <div className="rounded-lg border border-border/70 bg-secondary/25 px-4 py-5 flex items-center gap-3 text-xs text-muted-foreground">
              <Info className="h-4 w-4 text-indigo-500 shrink-0" />
              <span>
                {fmt(t.trendSingle, {
                  date: selectedHistory[0].runDate,
                  score: (selectedHistory[0].driftScore ?? 0).toFixed(1),
                })}
              </span>
            </div>
          ) : (
            chartData && (
              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${chartData.W} ${chartData.H}`}
                  className="w-full max-w-[760px] h-auto select-none"
                  role="img"
                  aria-label={fmt(t.trendTitle, {
                    model: selectedModel.displayName,
                  })}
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
                        y={chartData.H - 8}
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
      )}

      {/* Degradation, Outage Attribution & Upstream Findings Timeline */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-foreground">
            {t.eventsTitle}
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", t.filterAll],
                ["SUSPECTED_DEGRADATION", t.filterSuspected],
                ["SERVING_OUTAGE", t.filterOutage],
                ["UPSTREAM_FINDING", t.filterFinding],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setEventFilter(key)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                  eventFilter === key
                    ? "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
                    : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <Card className="divide-y divide-border/70">
          {filteredEvents.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-muted-foreground">
              {t.eventsEmpty}
            </div>
          ) : (
            filteredEvents.map((ev) => (
              <div key={ev.eventKey} className="p-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {renderEventBadge(ev.eventType)}
                    {ev.displayName && (
                      <span className="font-mono text-xs font-medium text-foreground">
                        {ev.displayName}
                      </span>
                    )}
                    <span className="text-xs font-semibold text-foreground">
                      {ev.title}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {ev.detectedAt.slice(0, 16).replace("T", " ")} UTC
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {ev.summary}
                </p>
                {ev.sourceUrl && (
                  <a
                    href={ev.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    <span>{t.sourceLink}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            ))
          )}
        </Card>
      </section>
    </div>
  );
}
