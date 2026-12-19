"use client";

import React, { useMemo, useState } from "react";
import { ChevronDown, Info } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DisplayCurrency } from "@ob/contracts/public";
import { formatCurrencyPer1M } from "@ob/contracts/format-metric";
import { Card } from "@ob/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ob/ui/tooltip";
import {
  BENCHMARK_ORDER,
  getLabVisual,
  type CatalogBenchmarkPeer,
} from "@/components/models/model-helpers";
import { useI18n } from "@/components/i18n/i18n-provider";
import { fmt } from "@/i18n";
import { formatBenchmarkMetaL } from "@/i18n/format";

export interface HighlightedRankingModel {
  id: string;
  upstreamId?: string | null;
  name: string;
  color?: string;
}

interface IntelligenceRankingChartProps {
  peers: CatalogBenchmarkPeer[];
  highlightedModels: HighlightedRankingModel[];
  mode: "detail" | "compare";
  currency: DisplayCurrency;
  className?: string;
}

interface RankingBarDatum {
  id: string;
  name: string;
  shortName: string;
  lab: string;
  labLabel: string;
  labShort: string;
  color: string;
  score: number;
  blendedPer1M: number | null;
  isHighlighted: boolean;
}

function shortenModelName(name: string): string {
  return name.length > 18 ? `${name.slice(0, 17)}…` : name;
}

interface CustomXAxisTickProps {
  x?: number;
  y?: number;
  payload?: { value: string };
  dataById: Map<string, RankingBarDatum>;
}

function CustomRankingXTick({
  x = 0,
  y = 0,
  payload,
  dataById,
}: CustomXAxisTickProps) {
  const item = payload ? dataById.get(payload.value) : undefined;
  if (!item) return null;

  return (
    <g transform={`translate(${x},${y})`}>
      <g transform="translate(0, 11)">
        <rect
          x={-10}
          y={-8}
          width={20}
          height={15}
          rx={4}
          fill={item.color}
          fillOpacity={item.isHighlighted ? 0.95 : 0.28}
        />
        <text
          x={0}
          y={2.5}
          textAnchor="middle"
          fill={item.isHighlighted ? "#ffffff" : "currentColor"}
          fontSize={8.5}
          fontWeight={700}
          fontFamily="var(--font-mono), monospace"
          opacity={item.isHighlighted ? 1 : 0.78}
        >
          {item.labShort}
        </text>
      </g>

      <text
        x={0}
        y={30}
        dy={4}
        textAnchor="end"
        transform="rotate(-35, 0, 30)"
        fontSize={11}
        fontWeight={item.isHighlighted ? 700 : 400}
        fill={
          item.isHighlighted ? "var(--foreground)" : "var(--muted-foreground)"
        }
      >
        {item.shortName}
      </text>
    </g>
  );
}

export function IntelligenceRankingChart({
  peers,
  highlightedModels,
  mode,
  currency,
  className,
}: IntelligenceRankingChartProps) {
  const { dict } = useI18n();
  const t = dict.modelDetail;

  const availableMetrics = useMemo(() => {
    const keys: string[] = [];
    for (const k of BENCHMARK_ORDER) {
      if (peers.some((p) => p.artificialAnalysis[k] !== undefined)) {
        keys.push(k);
      }
    }
    return keys.length > 0 ? keys : ["intelligence_index"];
  }, [peers]);

  const [selectedMetric, setSelectedMetric] = useState<string>(
    availableMetrics[0] ?? "intelligence_index"
  );

  const metricKey = availableMetrics.includes(selectedMetric)
    ? selectedMetric
    : availableMetrics[0];
  const metricMeta = formatBenchmarkMetaL(metricKey, dict);

  const { chartData, missingHighlighted, dataById } = useMemo(() => {
    const matchHighlight = (
      peer: CatalogBenchmarkPeer
    ): HighlightedRankingModel | undefined => {
      const peerIdLow = peer.id.toLowerCase();
      return highlightedModels.find(
        (h) =>
          (peer.localModelId && peer.localModelId === h.id) ||
          (h.upstreamId && h.upstreamId.toLowerCase() === peerIdLow) ||
          peerIdLow === h.id.toLowerCase()
      );
    };

    const highlightedEntries: RankingBarDatum[] = [];
    const highlightedIds = new Set<string>();

    for (const peer of peers) {
      const hm = matchHighlight(peer);
      if (!hm) continue;
      const score = peer.artificialAnalysis[metricKey];
      if (score === undefined) continue;
      const labVis = getLabVisual(peer.lab);
      highlightedIds.add(peer.id.toLowerCase());
      highlightedEntries.push({
        id: peer.id,
        name: hm.name || peer.name,
        shortName: shortenModelName(hm.name || peer.name),
        lab: peer.lab,
        labLabel: peer.labLabel,
        labShort: labVis.short,
        color: hm.color ?? labVis.color,
        score,
        blendedPer1M: peer.blendedPer1M,
        isHighlighted: true,
      });
    }

    const missing: string[] = [];
    for (const hm of highlightedModels) {
      const foundInChart = highlightedEntries.some((e) => {
        const peer = peers.find((p) => p.id === e.id);
        return (
          (peer?.localModelId && peer.localModelId === hm.id) ||
          (hm.upstreamId && hm.upstreamId.toLowerCase() === e.id.toLowerCase())
        );
      });
      if (!foundInChart) missing.push(hm.name);
    }

    const bestOtherByLab = new Map<string, CatalogBenchmarkPeer>();
    for (const peer of peers) {
      if (highlightedIds.has(peer.id.toLowerCase())) continue;
      const score = peer.artificialAnalysis[metricKey];
      if (score === undefined) continue;
      const prev = bestOtherByLab.get(peer.lab);
      if (!prev || score > (prev.artificialAnalysis[metricKey] ?? -1)) {
        bestOtherByLab.set(peer.lab, peer);
      }
    }

    const otherEntries: RankingBarDatum[] = Array.from(bestOtherByLab.values())
      .sort(
        (a, b) =>
          (b.artificialAnalysis[metricKey] ?? 0) -
          (a.artificialAnalysis[metricKey] ?? 0)
      )
      .slice(0, Math.max(6, 10 - highlightedEntries.length))
      .map((peer) => {
        const labVis = getLabVisual(peer.lab);
        return {
          id: peer.id,
          name: peer.name,
          shortName: shortenModelName(peer.name),
          lab: peer.lab,
          labLabel: peer.labLabel,
          labShort: labVis.short,
          color: labVis.color,
          score: peer.artificialAnalysis[metricKey]!,
          blendedPer1M: peer.blendedPer1M,
          isHighlighted: false,
        };
      });

    const combined = [...highlightedEntries, ...otherEntries].sort(
      (a, b) => b.score - a.score || (a.isHighlighted ? -1 : 1)
    );

    const map = new Map<string, RankingBarDatum>();
    for (const item of combined) map.set(item.id, item);

    return {
      chartData: combined,
      missingHighlighted: missing,
      dataById: map,
    };
  }, [peers, highlightedModels, metricKey]);

  const maxScore = useMemo(() => {
    const peak = Math.max(...chartData.map((d) => d.score), 60);
    return peak > 80 ? 100 : 80;
  }, [chartData]);

  return (
    <Card className={`p-5 space-y-4 ${className ?? ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="relative inline-flex items-center">
              <select
                aria-label={t.rankSelectAria}
                value={metricKey}
                onChange={(e) => setSelectedMetric(e.target.value)}
                className="appearance-none rounded-lg border border-border bg-secondary/40 hover:bg-secondary/70 pl-3 pr-8 py-1.5 text-xs font-semibold text-foreground outline-none transition-colors cursor-pointer"
              >
                {availableMetrics.map((k) => (
                  <option key={k} value={k}>
                    {formatBenchmarkMetaL(k, dict).label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-muted-foreground" />
            </div>

            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  aria-label={t.rankInfoAria}
                >
                  <Info className="h-3.5 w-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs text-xs">
                {fmt(t.rankInfoTooltip, { desc: metricMeta.description })}
              </TooltipContent>
            </Tooltip>
          </div>
          <div className="text-[11px] text-muted-foreground tabular-nums">
            {fmt(t.rankScoreRange, { count: chartData.length })}
          </div>
        </div>

        <div className="flex flex-col items-start sm:items-end gap-1 text-[11px]">
          <div className="flex items-center gap-2 text-foreground font-medium">
            <span className="inline-block h-2 w-2 rounded-full bg-foreground" />
            <span>
              {mode === "compare" ? t.rankLegendCompare : t.rankLegendCurrent}
            </span>
          </div>
          <div className="flex items-center gap-2 text-muted-foreground">
            <span className="inline-block h-2 w-2 rounded-full bg-muted-foreground/45" />
            <span>{t.rankLegendOthers}</span>
          </div>
        </div>
      </div>

      {chartData.length === 0 ? (
        <div className="h-[260px] flex items-center justify-center text-xs text-muted-foreground">
          {t.rankEmpty}
        </div>
      ) : (
        <div className="h-[310px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData}
              margin={{ top: 26, right: 14, left: -12, bottom: 72 }}
              barCategoryGap="22%"
            >
              <CartesianGrid
                strokeDasharray="3 4"
                vertical={false}
                stroke="var(--border)"
                opacity={0.7}
              />
              <XAxis
                dataKey="id"
                axisLine={false}
                tickLine={false}
                interval={0}
                tick={(props) => (
                  <CustomRankingXTick {...props} dataById={dataById} />
                )}
              />
              <YAxis
                domain={[0, maxScore]}
                ticks={
                  maxScore === 100
                    ? [0, 20, 40, 60, 80, 100]
                    : [0, 20, 40, 60, 80]
                }
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                width={42}
              />
              <RechartsTooltip
                cursor={{ fill: "var(--muted)", opacity: 0.35 }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const item = payload[0].payload as RankingBarDatum;
                  return (
                    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-md space-y-1">
                      <div className="flex items-center gap-2 font-semibold text-popover-foreground">
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span>{item.name}</span>
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {fmt(t.rankTooltipLab, { lab: item.labLabel })}
                      </div>
                      <div className="font-mono text-xs tabular-nums text-popover-foreground">
                        {metricMeta.label}:{" "}
                        <span className="font-semibold">
                          {item.score.toFixed(1)}
                        </span>{" "}
                        / 100
                      </div>
                      {item.blendedPer1M !== null && (
                        <div className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {fmt(t.rankTooltipPrice, {
                            price: formatCurrencyPer1M(
                              item.blendedPer1M,
                              currency
                            ),
                          })}
                        </div>
                      )}
                    </div>
                  );
                }}
              />
              <Bar dataKey="score" radius={[4, 4, 0, 0]} maxBarSize={52}>
                {chartData.map((entry) => (
                  <Cell
                    key={entry.id}
                    fill={entry.color}
                    fillOpacity={entry.isHighlighted ? 0.96 : 0.32}
                    stroke={entry.isHighlighted ? entry.color : "none"}
                    strokeWidth={entry.isHighlighted ? 1.5 : 0}
                  />
                ))}
                <LabelList
                  dataKey="score"
                  position="top"
                  content={(props) => {
                    const x = Number(props.x ?? 0);
                    const y = Number(props.y ?? 0);
                    const width = Number(props.width ?? 0);
                    const value = Number(props.value ?? 0);
                    const idx = Number(props.index ?? -1);
                    const item = chartData[idx];
                    if (!item) return null;
                    return (
                      <text
                        x={x + width / 2}
                        y={y - 7}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={item.isHighlighted ? 700 : 500}
                        fontFamily="var(--font-mono), monospace"
                        fill={
                          item.isHighlighted
                            ? "var(--foreground)"
                            : "var(--muted-foreground)"
                        }
                      >
                        {value.toFixed(1)}
                      </text>
                    );
                  }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="space-y-1 pt-1 border-t border-border/50 text-[11px] text-muted-foreground">
        {missingHighlighted.length > 0 && (
          <div>
            {fmt(t.rankMissingNotice, {
              models: missingHighlighted.join(dict.common.comma),
              metric: metricMeta.label,
            })}
          </div>
        )}
        <div>{t.rankSourceNotice}</div>
      </div>
    </Card>
  );
}
