"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSnapshot } from "@/components/snapshot-provider";
import {
  OFFICIAL_DIRECT_SLUG,
  type ChannelType,
} from "@ob/contracts/public";
import {
  channelBadgeClass,
  getHomeModelMeta,
  getHomeModelTabs,
  getHomeUptimeWindowDays,
  getOfficialModelDisplay,
  getSnapshotCurrencySymbol,
  getStationModelRows,
} from "@/components/home/home-snapshot-helpers";
import { HomeModelTabs } from "@/components/home/home-model-tabs";
import { OfficialOverviewCard } from "@/components/official/official-overview-card";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";
import { fmt } from "@/i18n";
import {
  formatMissingProbeL,
  formatChannelLabelL,
  formatMetricStatusL,
  formatVendorStatusL,
} from "@/i18n/format";
import { cn } from "@ob/contracts/utils";

interface ModelScatterCompareProps {
  selectedModel: string;
  onSelectModel: (model: string) => void;
}

type PlotChannel = ChannelType | "official";

interface PlotPoint {
  slug: string;
  name: string;
  channelType: PlotChannel;
  isBaseline: boolean;
  price: number;
  ttftMs: number;
}

function channelColor(channelType: PlotChannel): string {
  switch (channelType) {
    case "official":
      return "#4f46e5";
    case "pure-official":
      return "#10b981";
    case "hybrid":
      return "#f59e0b";
    case "reverse-pool":
      return "#ef4444";
  }
}

/** Lower price AND lower TTFT P50 is better (top-left Pareto optimal frontier). */
function computeParetoFrontier(points: PlotPoint[]): PlotPoint[] {
  const sorted = [...points].sort((a, b) =>
    a.price !== b.price ? a.price - b.price : a.ttftMs - b.ttftMs
  );
  const frontier: PlotPoint[] = [];
  let minTtft = Infinity;
  for (const pt of sorted) {
    if (pt.ttftMs < minTtft) {
      frontier.push(pt);
      minTtft = pt.ttftMs;
    }
  }
  return frontier;
}

export function ModelScatterCompare({
  selectedModel,
  onSelectModel,
}: ModelScatterCompareProps) {
  const snapshot = useSnapshot();
  const { locale, dict } = useI18n();
  const t = dict.scatter;
  const [selectedSlug, setSelectedSlug] = useState<string>("");
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null);
  const chartBoxRef = useRef<HTMLDivElement>(null);
  const [chartSize, setChartSize] = useState<{ w: number; h: number }>({
    w: 720,
    h: 290,
  });

  useEffect(() => {
    const el = chartBoxRef.current;
    if (!el) return;
    const sync = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(300, Math.round(rect.width));
      const h = Math.max(200, Math.round(rect.height));
      setChartSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const modelTabs = useMemo(() => getHomeModelTabs(snapshot), [snapshot]);
  const modelMeta = useMemo(
    () => getHomeModelMeta(snapshot, selectedModel),
    [snapshot, selectedModel]
  );
  const officialDisplay = useMemo(
    () => getOfficialModelDisplay(snapshot, selectedModel),
    [snapshot, selectedModel]
  );
  const rows = useMemo(() => {
    const list = [...getStationModelRows(snapshot, selectedModel)];
    list.sort((a, b) => {
      const sA = a.overallScore ?? -1;
      const sB = b.overallScore ?? -1;
      if (sA !== sB) return sB - sA;
      const fA = a.fidelityScore ?? -1;
      const fB = b.fidelityScore ?? -1;
      if (fA !== fB) return fB - fA;
      const tA = a.ttftP50 ?? Number.POSITIVE_INFINITY;
      const tB = b.ttftP50 ?? Number.POSITIVE_INFINITY;
      return tA - tB;
    });
    return list;
  }, [snapshot, selectedModel]);

  const activeRow = useMemo(() => {
    const found = rows.find((r) => r.station.slug === selectedSlug);
    return found ?? rows[0] ?? null;
  }, [rows, selectedSlug]);

  const officialPrice = officialDisplay.blendedPrice;
  const officialTtft = officialDisplay.ttftP50Ms;
  const currencySymbol = getSnapshotCurrencySymbol(snapshot);
  const uptimeDays = getHomeUptimeWindowDays(snapshot);

  const scatterData = useMemo(() => {
    const pts: PlotPoint[] = rows
      .filter(
        (r): r is typeof r & { blendedPrice: number; ttftP50: number } =>
          r.blendedPrice !== null && r.ttftP50 !== null
      )
      .map((r) => ({
        slug: r.station.slug,
        name: r.displayName,
        channelType: r.station.channelType,
        isBaseline: false,
        price: r.blendedPrice,
        ttftMs: Math.round(r.ttftP50),
      }));
    const maxPrice = Math.max(
      officialPrice ?? 0,
      ...pts.map((p) => p.price),
      0
    );
    const maxX =
      maxPrice > 0 ? Math.max(8, Math.ceil((maxPrice * 1.12) / 4) * 4) : 100;
    const maxTtft = Math.max(
      officialTtft ?? 0,
      ...pts.map((p) => p.ttftMs),
      1000
    );
    const tickStepY = Math.max(
      250,
      Math.ceil((maxTtft * 1.12) / 4 / 250) * 250
    );
    const maxY = tickStepY * 4;
    const domainX: [number, number] = [0, maxX];
    const domainY: [number, number] = [0, maxY];
    const paretoFrontier = computeParetoFrontier(pts);
    return { pts, domainX, domainY, paretoFrontier };
  }, [officialPrice, officialTtft, rows]);

  const W = chartSize.w;
  const H = chartSize.h;
  const isNarrow = W < 440;
  const padL = isNarrow ? 50 : 60;
  const padR = isNarrow ? 22 : 34;
  const padT = 28;
  const padB = 24;
  const plotW = Math.max(120, W - padL - padR);
  const plotH = Math.max(120, H - padT - padB);

  const toX = (price: number) => {
    const [x0, x1] = scatterData.domainX;
    return Math.round((padL + ((price - x0) / Math.max(0.001, x1 - x0)) * plotW) * 100) / 100;
  };
  const toY = (ms: number) => {
    const [y0, y1] = scatterData.domainY;
    return Math.round((padT + ((ms - y0) / Math.max(0.001, y1 - y0)) * plotH) * 100) / 100;
  };

  const xTicks = useMemo(() => {
    const [x0, x1] = scatterData.domainX;
    return Array.from({ length: 5 }, (_, i) =>
      Number((x0 + ((x1 - x0) * i) / 4).toFixed(0))
    );
  }, [scatterData.domainX]);

  const yTicks = useMemo(() => {
    const [y0, y1] = scatterData.domainY;
    return Array.from({ length: 5 }, (_, i) =>
      Math.round(y0 + ((y1 - y0) * i) / 4)
    );
  }, [scatterData.domainY]);

  const officialX = officialPrice !== null ? toX(officialPrice) : null;
  const officialY = officialTtft !== null ? toY(officialTtft) : null;
  const paretoPolylinePoints = scatterData.paretoFrontier
    .map((pt) => `${toX(pt.price).toFixed(1)},${toY(pt.ttftMs).toFixed(1)}`)
    .join(" ");

  const plottedPoints = useMemo(() => {
    const placed: Array<{ x: number; y: number }> = [];
    return scatterData.pts
      .map((pt) => ({ pt, cx: toX(pt.price), cy: toY(pt.ttftMs) }))
      .sort((a, b) => a.cy - b.cy || a.cx - b.cx)
      .map(({ pt, cx, cy }) => {
        let ly = cy + 3.5;
        for (const p of placed) {
          if (Math.abs(cx - p.x) < 76 && Math.abs(ly - p.y) < 14) {
            ly = Math.min(padT + plotH - 4, p.y + 14);
          }
        }
        placed.push({ x: cx, y: ly });
        const flipLeft = cx > W - padR - 68;
        return { pt, cx, cy, ly, flipLeft };
      });
  }, [scatterData, W, H, padL, padR, padT, plotW, plotH]);

  const vendorStatus = officialDisplay.official?.vendorData?.vendorStatus ?? null;

  return (
    <section
      id="scatter"
      aria-label={t.title}
      className="border-b border-border/70 bg-background py-8 sm:py-10 scroll-mt-14"
    >
      <div className="mx-auto max-w-[1440px] px-5 sm:px-8 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              {t.title}
            </h2>
            <span className="text-[13px] text-muted-foreground">
              {t.subtitle}
            </span>
          </div>

          <HomeModelTabs
            tabs={modelTabs}
            selectedModel={selectedModel}
            onSelectModel={onSelectModel}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(400px,1fr)] lg:items-stretch">
          <div className="flex flex-col rounded-xl border border-border bg-card p-4 sm:p-5 gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="font-mono text-xs text-muted-foreground tabular-nums">
                {fmt(t.axisNote, { symbol: currencySymbol })}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                    <path
                      d="M6 1L11 6L6 11L1 6Z"
                      fill="var(--card)"
                      stroke="#4f46e5"
                      strokeWidth="1.8"
                    />
                  </svg>
                  {dict.common.officialDirect}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                    <circle cx="5" cy="5" r="4" fill="#10b981" />
                  </svg>
                  {dict.status.channel["pure-official"]}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                    <rect x="1.5" y="1.5" width="7" height="7" rx="1" fill="#f59e0b" />
                  </svg>
                  {dict.status.channel.hybrid}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true">
                    <path d="M5.5 1.5L10 9.5H1Z" fill="#ef4444" />
                  </svg>
                  {dict.status.channel["reverse-pool"]}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <svg width="16" height="10" viewBox="0 0 16 10" aria-hidden="true">
                    <line
                      x1="1"
                      y1="5"
                      x2="15"
                      y2="5"
                      stroke="#6366f1"
                      strokeWidth="1.6"
                      strokeDasharray="4 2.5"
                    />
                  </svg>
                  {t.paretoFrontier}
                </span>
              </div>
            </div>

            <div
              ref={chartBoxRef}
              className="relative w-full h-[250px] sm:h-[280px] lg:h-auto lg:flex-1 lg:min-h-[260px]"
            >
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="block w-full h-full select-none"
                role="img"
                aria-label={fmt(t.chartAria, { model: modelMeta.name })}
              >
                <defs>
                  <radialGradient
                    id="pareto-optimal-glow"
                    cx="0%"
                    cy="0%"
                    r="55%"
                  >
                    <stop offset="0%" stopColor="#10b981" stopOpacity="0.09" />
                    <stop offset="60%" stopColor="#6366f1" stopOpacity="0.03" />
                    <stop offset="100%" stopColor="#6366f1" stopOpacity="0" />
                  </radialGradient>
                </defs>

                <rect
                  x={padL}
                  y={padT}
                  width={plotW}
                  height={plotH}
                  fill="url(#pareto-optimal-glow)"
                  rx={2}
                />
                <text
                  x={padL + 10}
                  y={padT + 17}
                  className="fill-emerald-600/70 dark:fill-emerald-400/70 font-sans text-[10.5px] font-medium pointer-events-none"
                >
                  {t.optimalZone}
                </text>

                {yTicks.map((tick, idx) => {
                  const y = toY(tick);
                  return (
                    <g key={tick}>
                      {idx > 0 && (
                        <line
                          x1={padL}
                          y1={y}
                          x2={W - padR}
                          y2={y}
                          stroke="currentColor"
                          className="text-border/70"
                          strokeDasharray="3 3"
                        />
                      )}
                      <line
                        x1={padL - 4}
                        y1={y}
                        x2={padL}
                        y2={y}
                        stroke="currentColor"
                        className="text-muted-foreground/55"
                        strokeWidth={1.1}
                      />
                      <text
                        x={padL - 9}
                        y={y + 3.5}
                        textAnchor="end"
                        className="fill-muted-foreground font-mono text-[11px]"
                      >
                        {tick}ms
                      </text>
                    </g>
                  );
                })}

                {xTicks.map((tick, idx) => {
                  const x = toX(tick);
                  return (
                    <g key={tick}>
                      {idx > 0 && (
                        <line
                          x1={x}
                          y1={padT}
                          x2={x}
                          y2={padT + plotH}
                          stroke="currentColor"
                          className="text-border/55"
                          strokeDasharray="3 3"
                        />
                      )}
                      <line
                        x1={x}
                        y1={padT - 4}
                        x2={x}
                        y2={padT}
                        stroke="currentColor"
                        className="text-muted-foreground/55"
                        strokeWidth={1.1}
                      />
                      <text
                        x={x}
                        y={padT - 10}
                        textAnchor="middle"
                        className="fill-muted-foreground font-mono text-[11px]"
                      >
                        {currencySymbol}
                        {tick}
                      </text>
                    </g>
                  );
                })}

                <g className="text-muted-foreground/65">
                  <line
                    x1={padL}
                    y1={padT}
                    x2={padL}
                    y2={padT + plotH + 12}
                    stroke="currentColor"
                    strokeWidth={1.35}
                  />
                  <polygon
                    points={`${padL},${padT + plotH + 16} ${padL - 3.8},${padT + plotH + 9} ${padL + 3.8},${padT + plotH + 9}`}
                    fill="currentColor"
                  />
                  <line
                    x1={padL}
                    y1={padT}
                    x2={W - padR + 12}
                    y2={padT}
                    stroke="currentColor"
                    strokeWidth={1.35}
                  />
                  <polygon
                    points={`${W - padR + 16},${padT} ${W - padR + 9},${padT - 3.8} ${W - padR + 9},${padT + 3.8}`}
                    fill="currentColor"
                  />
                </g>

                {officialY !== null && officialTtft !== null && (
                  <>
                    <line
                      x1={padL}
                      y1={officialY}
                      x2={W - padR}
                      y2={officialY}
                      className="stroke-indigo-500/45"
                      strokeWidth={1.1}
                      strokeDasharray="4 3"
                    />
                    <text
                      x={W - padR - 4}
                      y={officialY - 7}
                      textAnchor="end"
                      className="fill-indigo-600 dark:fill-indigo-400 font-mono text-[10.5px] font-medium"
                    >
                      {fmt(t.officialTtftLine, { ms: Math.round(officialTtft) })}
                    </text>
                  </>
                )}

                {officialX !== null && officialPrice !== null && (
                  <>
                    <line
                      x1={officialX}
                      y1={padT}
                      x2={officialX}
                      y2={padT + plotH}
                      className="stroke-indigo-500/40"
                      strokeWidth={1.1}
                      strokeDasharray="4 3"
                    />
                    <text
                      x={officialX - 6}
                      y={padT + plotH - 6}
                      textAnchor="end"
                      className="fill-indigo-600 dark:fill-indigo-400 font-mono text-[10.5px]"
                    >
                      {fmt(t.officialPriceLine, {
                        symbol: currencySymbol,
                        price: officialPrice.toFixed(2),
                      })}
                    </text>
                  </>
                )}

                {officialX !== null && officialY !== null && (
                  <g>
                    <path
                      d={`M ${officialX} ${officialY - 6.5} L ${officialX + 6.5} ${officialY} L ${officialX} ${officialY + 6.5} L ${officialX - 6.5} ${officialY} Z`}
                      fill="var(--card)"
                      stroke="#4f46e5"
                      strokeWidth={2}
                    />
                    <text
                      x={officialX - 10}
                      y={officialY + 16}
                      textAnchor="end"
                      className="fill-indigo-700 dark:fill-indigo-300 font-sans text-[11px] font-semibold pointer-events-none"
                    >
                      {dict.common.officialDirect}
                    </text>
                  </g>
                )}

                {scatterData.paretoFrontier.length >= 2 && (
                  <polyline
                    points={paretoPolylinePoints}
                    fill="none"
                    className="stroke-indigo-500/75 dark:stroke-indigo-400/80"
                    strokeWidth={1.65}
                    strokeDasharray="5 3.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}

                {plottedPoints.map(({ pt, cx, cy, ly, flipLeft }) => {
                  const isSelected = activeRow?.station.slug === pt.slug;
                  const isHovered = hoveredSlug === pt.slug;
                  return (
                    <g
                      key={pt.slug}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredSlug(pt.slug)}
                      onMouseLeave={() => setHoveredSlug(null)}
                      onClick={() => {
                        if (!pt.isBaseline) setSelectedSlug(pt.slug);
                      }}
                    >
                      <circle cx={cx} cy={cy} r={10} fill="transparent" />
                      {(isSelected || isHovered) && (
                        <circle
                          cx={cx}
                          cy={cy}
                          r={12}
                          fill={
                            isSelected ? "#4f46e5" : channelColor(pt.channelType)
                          }
                          fillOpacity={0.16}
                        />
                      )}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isSelected || isHovered ? 6 : 5}
                        fill={channelColor(pt.channelType)}
                        stroke="var(--card)"
                        strokeWidth={1.75}
                      />
                      <text
                        x={flipLeft ? cx - 8 : cx + 8}
                        y={ly}
                        textAnchor={flipLeft ? "end" : "start"}
                        className={cn(
                          "font-sans text-[11px] pointer-events-none",
                          isSelected || isHovered
                            ? "fill-foreground font-semibold"
                            : "fill-muted-foreground"
                        )}
                      >
                        {pt.name}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-border/60 text-xs text-muted-foreground shrink-0">
              <span>
                {scatterData.pts.length === 0
                  ? fmt(t.footerEmpty, {
                      count: rows.length,
                      model: modelMeta.shortName,
                    })
                  : t.footerHint}
              </span>
              <span className="font-mono tabular-nums shrink-0">
                {t.selectedPrefix}
                {activeRow?.displayName ?? "—"}
              </span>
            </div>
          </div>

          <div className="flex flex-col rounded-xl border border-border bg-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-border bg-muted/35 text-[11px] font-medium text-muted-foreground">
                    <th className="py-2.5 pl-4 pr-2 font-semibold text-foreground">
                      {modelMeta.name}
                    </th>
                    <th className="py-2.5 px-2 text-right whitespace-nowrap">
                      <div>{t.colBlendedPrice}</div>
                      <div className="font-mono font-normal text-[10px] opacity-80">
                        {fmt(t.colPriceUnit, { symbol: currencySymbol })}
                      </div>
                    </th>
                    <th className="py-2.5 px-2 text-right whitespace-nowrap">
                      <div>{t.colFidelity}</div>
                      <div className="font-mono font-normal text-[10px] opacity-80">
                        %
                      </div>
                    </th>
                    <th className="py-2.5 px-2 text-right whitespace-nowrap">
                      <div>{t.colTtftP50}</div>
                      <div className="font-mono font-normal text-[10px] opacity-80">
                        ms
                      </div>
                    </th>
                    <th className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                      <div>{fmt(t.colUptime, { days: uptimeDays })}</div>
                      <div className="font-mono font-normal text-[10px] opacity-80">
                        %
                      </div>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/80 text-[13px]">
                  <tr className="bg-indigo-50/55 dark:bg-indigo-500/[0.08] transition-colors">
                    <td className="py-3 pl-4 pr-2 align-top">
                      <div className="flex items-start gap-2">
                        <span
                          className="mt-1.5 h-2 w-2 shrink-0 border-[1.5px] border-indigo-600 bg-card rotate-45 rounded-none"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <LocaleLink
                            href={`/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(selectedModel)}`}
                            className="font-semibold text-indigo-800 dark:text-indigo-200 hover:underline inline-flex items-center gap-1"
                          >
                            <span>{dict.common.officialDirect}</span>
                          </LocaleLink>
                          {vendorStatus && (
                            <div className="mt-0.5 text-[11px] text-muted-foreground">
                              {formatVendorStatusL(vendorStatus, dict)}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-foreground">
                      {officialDisplay.blendedPriceText ?? (
                        <span className="font-normal text-muted-foreground">
                          {dict.common.unmeasured}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-indigo-700 dark:text-indigo-300">
                      100.0%
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums whitespace-nowrap text-foreground">
                      {officialDisplay.ttftP50Ms !== null ? (
                        `${Math.round(officialDisplay.ttftP50Ms)} ms`
                      ) : (
                        <span
                          className="text-muted-foreground"
                          title={t.officialNoTtftTitle}
                        >
                          —
                        </span>
                      )}
                    </td>
                    <td className="py-3 pl-2 pr-4 text-right font-mono tabular-nums whitespace-nowrap text-foreground">
                      {officialDisplay.uptimePrimary !== null ? (
                        `${officialDisplay.uptimePrimary.toFixed(2)}%`
                      ) : (
                        <span className="text-muted-foreground">
                          {dict.common.unmeasured}
                        </span>
                      )}
                    </td>
                  </tr>

                  {rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-4 py-8 text-center text-xs text-muted-foreground"
                      >
                        {fmt(t.noStationsForModel, { model: modelMeta.name })}
                      </td>
                    </tr>
                  ) : (
                    rows.map((row) => {
                      const isSelected =
                        activeRow?.station.slug === row.station.slug;
                      const chLabel = formatChannelLabelL(
                        row.station,
                        locale,
                        dict
                      );
                      return (
                        <tr
                          key={row.station.slug}
                          onClick={() => setSelectedSlug(row.station.slug)}
                          className={cn(
                            "cursor-pointer transition-colors hover:bg-muted/35",
                            isSelected && "bg-background/60"
                          )}
                        >
                          <td className="py-3 pl-4 pr-2 align-top">
                            <div className="flex items-start gap-2">
                              <span
                                className={cn(
                                  "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                                  isSelected
                                    ? "bg-indigo-600"
                                    : row.station.channelType === "pure-official"
                                      ? "bg-emerald-500"
                                      : row.station.channelType === "hybrid"
                                        ? "bg-amber-500"
                                        : "bg-red-500"
                                )}
                                aria-hidden="true"
                              />
                              <div className="min-w-0">
                                <LocaleLink
                                  href={`/providers/${row.station.slug}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="font-semibold text-foreground hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline inline-flex items-center gap-1"
                                >
                                  <span>{row.displayName}</span>
                                </LocaleLink>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                                  <span
                                    className={cn(
                                      "rounded border px-1 py-0 font-medium",
                                      channelBadgeClass(row.station.channelType)
                                    )}
                                  >
                                    {chLabel}
                                  </span>
                                  {isSelected && (
                                    <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                                      {t.currentSelectedTag}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-2 text-right font-mono tabular-nums whitespace-nowrap text-foreground">
                            {row.blendedPrice !== null ? (
                              <span className="font-semibold">
                                {currencySymbol}
                                {row.blendedPrice.toFixed(2)}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">
                                {dict.common.unmeasured}
                              </span>
                            )}
                          </td>
                          <td
                            className={cn(
                              "py-3 px-2 text-right font-mono tabular-nums whitespace-nowrap",
                              row.fidelityScore !== null &&
                                row.fidelityScore < 80
                                ? "text-amber-600 dark:text-amber-400 font-semibold"
                                : "text-foreground"
                            )}
                            title={
                              row.obs.fidelityScore?.sampleCount
                                ? fmt(t.fidelityTitle, {
                                    count: row.obs.fidelityScore.sampleCount,
                                  })
                                : undefined
                            }
                          >
                            {row.fidelityScore !== null ? (
                              `${row.fidelityScore.toFixed(1)}%`
                            ) : (
                              <span className="text-muted-foreground">
                                {formatMissingProbeL(row.obs, "fidelity", dict)}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-2 text-right font-mono tabular-nums whitespace-nowrap text-foreground">
                            {row.ttftP50 !== null ? (
                              `${Math.round(row.ttftP50)} ms`
                            ) : (
                              <span className="text-muted-foreground">
                                {formatMissingProbeL(row.obs, "ttft", dict)}
                              </span>
                            )}
                          </td>
                          <td
                            className={cn(
                              "py-3 pl-2 pr-4 text-right font-mono tabular-nums whitespace-nowrap",
                              row.uptimePrimary !== null &&
                                row.uptimePrimary < 98
                                ? "text-red-600 dark:text-red-400 font-semibold"
                                : "text-foreground"
                            )}
                            title={
                              row.uptimePrimaryMetric.sampleCount
                                ? fmt(t.uptimeTitle, {
                                    count: row.uptimePrimaryMetric.sampleCount,
                                  })
                                : undefined
                            }
                          >
                            {row.uptimePrimary !== null ? (
                              `${row.uptimePrimary.toFixed(2)}%`
                            ) : (
                              <span className="text-muted-foreground">
                                {formatMetricStatusL(row.uptimePrimaryMetric, dict)}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">{t.latencyNote}</p>
        <OfficialOverviewCard
          modelId={selectedModel}
          modelName={modelMeta.name}
          official={officialDisplay.official}
          compact
        />
      </div>
    </section>
  );
}
