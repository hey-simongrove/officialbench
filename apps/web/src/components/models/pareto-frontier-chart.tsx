"use client";

import React, { useMemo, useState } from "react";
import { Sparkles, TrendingUp } from "lucide-react";
import type { DisplayCurrency } from "@ob/contracts/public";
import { formatCurrencyPer1M } from "@ob/contracts/format-metric";
import { Card } from "@ob/ui/card";
import { Badge } from "@ob/ui/badge";
import {
  computeParetoFrontier,
  getLabVisual,
  type CatalogBenchmarkPeer,
} from "@/components/models/model-helpers";
import { useI18n } from "@/components/i18n/i18n-provider";
import { fmt } from "@/i18n";

interface ParetoFrontierChartProps {
  peers: CatalogBenchmarkPeer[];
  currentModel: {
    id: string;
    upstreamId?: string | null;
    name: string;
    lab: string;
  };
  currency: DisplayCurrency;
}

interface PlotPoint {
  id: string;
  name: string;
  lab: string;
  labLabel: string;
  color: string;
  price: number;
  score: number;
  inputPer1M: number | null;
  outputPer1M: number | null;
  isCurrent: boolean;
  isPareto: boolean;
}

const VB_W = 640;
const VB_H = 310;
const PAD = { top: 26, right: 28, bottom: 44, left: 50 };

export function ParetoFrontierChart({
  peers,
  currentModel,
  currency,
}: ParetoFrontierChartProps) {
  const { dict } = useI18n();
  const t = dict.modelDetail;
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const {
    points,
    frontier,
    currentPoint,
    minLogP,
    maxLogP,
    minScore,
    maxScore,
    xTicks,
    yTicks,
  } = useMemo(() => {
    const rawPoints: Array<Omit<PlotPoint, "isPareto">> = [];
    for (const peer of peers) {
      const score = peer.artificialAnalysis.intelligence_index;
      const price = peer.blendedPer1M;
      if (
        score === undefined ||
        price === null ||
        !Number.isFinite(price) ||
        price <= 0
      ) {
        continue;
      }
      const isCurrent =
        (peer.localModelId && peer.localModelId === currentModel.id) ||
        (currentModel.upstreamId &&
          currentModel.upstreamId.toLowerCase() === peer.id.toLowerCase()) ||
        peer.id.toLowerCase() === currentModel.id.toLowerCase();

      const labVis = getLabVisual(peer.lab);
      rawPoints.push({
        id: peer.id,
        name: isCurrent ? currentModel.name : peer.name,
        lab: peer.lab,
        labLabel: peer.labLabel,
        color: labVis.color,
        price,
        score,
        inputPer1M: peer.inputPer1M,
        outputPer1M: peer.outputPer1M,
        isCurrent: Boolean(isCurrent),
      });
    }

    const { frontier: rawFrontier, frontierIds } =
      computeParetoFrontier(rawPoints);
    const enriched: PlotPoint[] = rawPoints.map((p) => ({
      ...p,
      isPareto: frontierIds.has(p.id),
    }));
    const enrichedFrontier: PlotPoint[] = rawFrontier.map((p) => ({
      ...p,
      isPareto: true,
    }));
    const cur = enriched.find((p) => p.isCurrent) ?? null;

    const prices = enriched.map((p) => p.price);
    const scores = enriched.map((p) => p.score);
    const minP = Math.max(0.05, (Math.min(...prices, 0.2) || 0.2) * 0.72);
    const maxP = (Math.max(...prices, 16) || 16) * 1.45;
    const loLog = Math.log10(minP);
    const hiLog = Math.log10(maxP);

    const loScore = Math.max(
      0,
      Math.floor((Math.min(...scores, 30) - 6) / 10) * 10
    );
    const hiScore = Math.min(
      100,
      Math.ceil((Math.max(...scores, 65) + 6) / 10) * 10
    );

    const candidates =
      currency === "CNY"
        ? [0.5, 1, 2, 5, 10, 20, 50, 100, 200]
        : [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50];
    const xt = candidates.filter((v) => v >= minP * 0.95 && v <= maxP * 1.02);

    const yt: number[] = [];
    for (let s = loScore; s <= hiScore; s += 10) yt.push(s);

    return {
      points: enriched,
      frontier: enrichedFrontier,
      currentPoint: cur,
      minLogP: loLog,
      maxLogP: hiLog,
      minScore: loScore,
      maxScore: Math.max(loScore + 20, hiScore),
      xTicks: xt,
      yTicks: yt,
    };
  }, [peers, currentModel, currency]);

  const plotW = VB_W - PAD.left - PAD.right;
  const plotH = VB_H - PAD.top - PAD.bottom;

  const toX = (price: number) => {
    const ratio =
      (Math.log10(price) - minLogP) / Math.max(0.1, maxLogP - minLogP);
    return Math.round((PAD.left + Math.max(0, Math.min(1, ratio)) * plotW) * 100) / 100;
  };

  const toY = (score: number) => {
    const ratio = (score - minScore) / Math.max(1, maxScore - minScore);
    return Math.round((PAD.top + (1 - Math.max(0, Math.min(1, ratio))) * plotH) * 100) / 100;
  };

  const frontierPath = useMemo(() => {
    if (frontier.length < 2) return "";
    return frontier
      .map(
        (p, i) =>
          `${i === 0 ? "M" : "L"} ${toX(p.price).toFixed(1)} ${toY(p.score).toFixed(1)}`
      )
      .join(" ");
  }, [frontier, minLogP, maxLogP, minScore, maxScore]);

  const frontierAreaPath = useMemo(() => {
    if (frontier.length < 2) return "";
    const firstX = toX(frontier[0].price);
    const lastX = toX(frontier[frontier.length - 1].price);
    const baseY = PAD.top + plotH;
    return `${frontierPath} L ${lastX.toFixed(1)} ${baseY} L ${firstX.toFixed(1)} ${baseY} Z`;
  }, [frontier, frontierPath, plotH]);

  const activePoint = hoveredId
    ? points.find((p) => p.id === hoveredId) ?? currentPoint
    : currentPoint;

  const labeledParetoIds = useMemo(() => {
    const ids = new Set<string>();
    const placed: Array<{ x: number; y: number }> = [];
    if (currentPoint) {
      placed.push({ x: toX(currentPoint.price), y: toY(currentPoint.score) });
    }
    for (const p of frontier) {
      if (p.isCurrent) continue;
      const cx = toX(p.price);
      const cy = toY(p.score);
      const overlaps = placed.some(
        (q) => Math.abs(q.x - cx) < 78 && Math.abs(q.y - cy) < 22
      );
      if (!overlaps) {
        ids.add(p.id);
        placed.push({ x: cx, y: cy });
      }
    }
    return ids;
  }, [frontier, currentPoint, minLogP, maxLogP, minScore, maxScore]);

  return (
    <Card className="p-5 space-y-3 flex flex-col justify-between">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-indigo-500" />
            <h3 className="text-sm font-semibold text-foreground">
              {t.paretoTitle}
            </h3>
            {currentPoint && (
              <Badge
                variant={currentPoint.isPareto ? "baseline" : "outline"}
                className="text-[10px]"
              >
                {currentPoint.isPareto ? t.paretoOnFrontier : t.paretoRefFrontier}
              </Badge>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {t.paretoSubtitle}
          </p>
        </div>

        <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-500 ring-2 ring-indigo-500/30" />
            <span className="text-foreground font-medium">
              {t.paretoCurrentModel}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 border-t-2 border-dashed border-emerald-500" />
            <span>{dict.scatter.paretoFrontier}</span>
          </span>
        </div>
      </div>

      {points.length === 0 ? (
        <div className="h-[260px] flex items-center justify-center text-xs text-muted-foreground">
          {t.paretoEmpty}
        </div>
      ) : (
        <div className="relative w-full">
          <svg
            viewBox={`0 0 ${VB_W} ${VB_H}`}
            className="w-full h-auto overflow-visible select-none"
            role="img"
            aria-label={t.paretoAria}
          >
            <defs>
              <linearGradient id="paretoAreaFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity={0.14} />
                <stop offset="100%" stopColor="#10b981" stopOpacity={0.01} />
              </linearGradient>
            </defs>

            {yTicks.map((val) => {
              const y = toY(val);
              return (
                <g key={val}>
                  <line
                    x1={PAD.left}
                    y1={y}
                    x2={VB_W - PAD.right}
                    y2={y}
                    stroke="var(--border)"
                    strokeDasharray="3 4"
                    strokeOpacity={0.75}
                  />
                  <text
                    x={PAD.left - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize={10.5}
                    fontFamily="var(--font-mono), monospace"
                    fill="var(--muted-foreground)"
                  >
                    {val}
                  </text>
                </g>
              );
            })}

            {xTicks.map((val) => {
              const x = toX(val);
              return (
                <g key={val}>
                  <line
                    x1={x}
                    y1={PAD.top}
                    x2={x}
                    y2={PAD.top + plotH}
                    stroke="var(--border)"
                    strokeDasharray="3 4"
                    strokeOpacity={0.45}
                  />
                  <text
                    x={x}
                    y={PAD.top + plotH + 16}
                    textAnchor="middle"
                    fontSize={10.5}
                    fontFamily="var(--font-mono), monospace"
                    fill="var(--muted-foreground)"
                  >
                    {formatCurrencyPer1M(val, currency)}
                  </text>
                </g>
              );
            })}

            <text
              x={PAD.left + plotW / 2}
              y={VB_H - 6}
              textAnchor="middle"
              fontSize={10.5}
              fill="var(--muted-foreground)"
            >
              {fmt(t.paretoXAxis, { currency })}
            </text>
            <text
              x={13}
              y={PAD.top + plotH / 2}
              textAnchor="middle"
              fontSize={10.5}
              fill="var(--muted-foreground)"
              transform={`rotate(-90, 13, ${PAD.top + plotH / 2})`}
            >
              {t.paretoYAxis}
            </text>

            <text
              x={PAD.left + 8}
              y={PAD.top + 14}
              fontSize={10}
              fontWeight={500}
              fill="#10b981"
              opacity={0.85}
            >
              {t.paretoOptimalHint}
            </text>

            {frontierAreaPath && (
              <path d={frontierAreaPath} fill="url(#paretoAreaFill)" />
            )}
            {frontierPath && (
              <path
                d={frontierPath}
                fill="none"
                stroke="#10b981"
                strokeWidth={2}
                strokeDasharray="6 4"
                strokeOpacity={0.85}
              />
            )}

            {points
              .filter((p) => !p.isCurrent)
              .map((p) => {
                const cx = toX(p.price);
                const cy = toY(p.score);
                const isHov = hoveredId === p.id;
                const labelRight = cx < VB_W - PAD.right - 95;
                return (
                  <g
                    key={p.id}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredId(p.id)}
                    onMouseLeave={() => setHoveredId(null)}
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isHov ? 7 : p.isPareto ? 5 : 4}
                      fill={p.isPareto ? "#10b981" : p.color}
                      fillOpacity={isHov ? 1 : p.isPareto ? 0.88 : 0.42}
                      stroke="var(--card)"
                      strokeWidth={1.5}
                    />
                    {labeledParetoIds.has(p.id) && (
                      <text
                        x={labelRight ? cx + 8 : cx - 8}
                        y={cy + 3.5}
                        textAnchor={labelRight ? "start" : "end"}
                        fontSize={10}
                        fill="var(--muted-foreground)"
                      >
                        {p.name.length > 16 ? `${p.name.slice(0, 15)}…` : p.name}
                      </text>
                    )}
                  </g>
                );
              })}

            {currentPoint &&
              (() => {
                const cx = toX(currentPoint.price);
                const cy = toY(currentPoint.score);
                const placeLeft = cx > PAD.left + plotW * 0.58;
                const labelX = placeLeft ? cx - 12 : cx + 12;
                const anchor = placeLeft ? "end" : "start";
                return (
                  <g
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredId(currentPoint.id)}
                    onMouseLeave={() => setHoveredId(null)}
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={14}
                      fill="#4f46e5"
                      fillOpacity={0.18}
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={7.5}
                      fill="#4f46e5"
                      stroke="#ffffff"
                      strokeWidth={2.2}
                    />
                    <text
                      x={labelX}
                      y={cy - 4}
                      textAnchor={anchor}
                      fontSize={11.5}
                      fontWeight={700}
                      fill="var(--foreground)"
                    >
                      {currentPoint.name}
                    </text>
                    <text
                      x={labelX}
                      y={cy + 10}
                      textAnchor={anchor}
                      fontSize={10}
                      fontFamily="var(--font-mono), monospace"
                      fill="#4f46e5"
                      fontWeight={600}
                    >
                      AA {currentPoint.score.toFixed(1)} ·{" "}
                      {formatCurrencyPer1M(currentPoint.price, currency)}/1M
                    </text>
                  </g>
                );
              })()}
          </svg>
        </div>
      )}

      {activePoint && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-secondary/25 px-3 py-2 text-xs tabular-nums">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
            <span className="font-semibold text-foreground truncate">
              {activePoint.name}
            </span>
            <span className="text-[11px] text-muted-foreground">
              ({activePoint.labLabel})
            </span>
            {activePoint.isPareto && (
              <span className="rounded bg-emerald-500/15 px-1.5 py-0 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                {t.paretoOptimal}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 font-mono text-[11px]">
            <span>
              {t.paretoStatusIntel}{" "}
              <strong className="text-foreground">
                {activePoint.score.toFixed(1)}
              </strong>
            </span>
            <span>
              {t.paretoStatusPrice}{" "}
              <strong className="text-foreground">
                {formatCurrencyPer1M(activePoint.price, currency)}/1M
              </strong>
            </span>
          </div>
        </div>
      )}
    </Card>
  );
}
