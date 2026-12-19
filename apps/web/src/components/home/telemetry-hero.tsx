"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  GitCompare,
  ShieldCheck,
  Zap,
  Database,
  Receipt,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  ArrowUpRight,
  Radio,
} from "lucide-react";
import { Button } from "@ob/ui/button";
import {
  BENCHMARK_MODELS,
  GLOBAL_STATS,
  INITIAL_LIVE_FEED,
  MODEL_MAP,
  OFFICIAL_BASELINE,
  RELAY_PROVIDERS,
} from "@/data/providers";
import { ModelId } from "@/data/types";
import { cn } from "@ob/contracts/utils";

export type CapabilityLens = "latency" | "fidelity" | "cache" | "billing";

interface TelemetryHeroProps {
  selectedModel: ModelId;
  onSelectModel: (model: ModelId) => void;
  activeLens: CapabilityLens;
  onSelectLens: (lens: CapabilityLens) => void;
  onExploreLeaderboard: () => void;
}

const CAPABILITY_LENSES: {
  id: CapabilityLens;
  title: string;
  tag: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: "latency",
    title: "真流式测速",
    tag: "TTFT · ITL",
    icon: Zap,
  },
  {
    id: "fidelity",
    title: "防掺水保真",
    tag: "保真盲测",
    icon: ShieldCheck,
  },
  {
    id: "cache",
    title: "Cache 实测",
    tag: "命中 · 提速",
    icon: Database,
  },
  {
    id: "billing",
    title: "计费诚实度",
    tag: "Usage 对账",
    icon: Receipt,
  },
];

const STAGE_SLUGS = [
  "official-direct",
  "dmxapi",
  "foxcode-api",
  "deeproute",
] as const;

const BILLING_SLUGS = [
  "official-direct",
  "foxcode-api",
  "dmxapi",
  "nebulaproxy",
] as const;

const TARGET_TOKENS = 240;
const RACE_CYCLE_MS = 6400;

export function TelemetryHero({
  selectedModel,
  onSelectModel,
  activeLens,
  onSelectLens,
  onExploreLeaderboard,
}: TelemetryHeroProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const prismRef = useRef<HTMLDivElement>(null);

  // Smooth rAF 3D tilt (zero React state updates on pointermove)
  const targetTilt = useRef({ rx: 2.2, ry: -4.2, gx: 58, gy: 30 });
  const currentTilt = useRef({ rx: 2.2, ry: -4.2, gx: 58, gy: 30 });

  // Streaming race progress (runs via rAF only when latency lens is active)
  const [raceElapsedMs, setRaceElapsedMs] = useState(2600);
  const [raceRunId, setRaceRunId] = useState(0);
  const [cacheMode, setCacheMode] = useState<"cold" | "cached">("cached");
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null);
  const [feedIdx, setFeedIdx] = useState(0);
  const [probeCount, setProbeCount] = useState(GLOBAL_STATS.probes24h);

  // GPU-composited 3D pointer tilt loop
  useEffect(() => {
    const mediaReduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mediaReduced.matches) return;

    let rafId = 0;
    const tick = () => {
      const c = currentTilt.current;
      const t = targetTilt.current;
      c.rx += (t.rx - c.rx) * 0.1;
      c.ry += (t.ry - c.ry) * 0.1;
      c.gx += (t.gx - c.gx) * 0.12;
      c.gy += (t.gy - c.gy) * 0.12;

      if (prismRef.current) {
        prismRef.current.style.setProperty("--rx", `${c.rx.toFixed(2)}deg`);
        prismRef.current.style.setProperty("--ry", `${c.ry.toFixed(2)}deg`);
        prismRef.current.style.setProperty("--gx", `${c.gx.toFixed(1)}%`);
        prismRef.current.style.setProperty("--gy", `${c.gy.toFixed(1)}%`);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Subtle streaming race timer (throttled ~20fps for crisp counters while bars animate smoothly via CSS transform)
  useEffect(() => {
    if (activeLens !== "latency") return;
    const timer = setInterval(() => {
      setRaceElapsedMs((prev) => (prev >= RACE_CYCLE_MS ? 0 : prev + 80));
    }, 80);
    return () => clearInterval(timer);
  }, [activeLens, raceRunId]);

  // Subtle background probe ticker
  useEffect(() => {
    const timer = setInterval(() => {
      setFeedIdx((i) => (i + 1) % INITIAL_LIVE_FEED.length);
      setProbeCount((c) => c + 3);
    }, 3600);
    return () => clearInterval(timer);
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width; // 0..1
    const ny = (e.clientY - rect.top) / rect.height; // 0..1
    targetTilt.current = {
      rx: (0.5 - ny) * 11, // ±5.5deg
      ry: (nx - 0.5) * 14, // ±7deg
      gx: nx * 100,
      gy: ny * 100,
    };
  };

  const handlePointerLeave = () => {
    targetTilt.current = { rx: 2.2, ry: -4.2, gx: 58, gy: 30 };
  };

  const activeSlugs = activeLens === "billing" ? BILLING_SLUGS : STAGE_SLUGS;

  const stageRows = useMemo(() => {
    const all = [OFFICIAL_BASELINE, ...RELAY_PROVIDERS];
    return activeSlugs.map((slug) => {
      const p = all.find((x) => x.slug === slug)!;
      const m = p.models[selectedModel];
      return {
        slug: p.slug,
        name: p.name,
        isBaseline: Boolean(p.isBaseline),
        channelLabel: p.isBaseline ? "官方基准" : p.channelLabel,
        ttftMs: m.ttftP50Ms,
        tps: m.tps,
        itlMs: m.itlJitterMs,
        fidelity: m.fidelityScore,
        fidelityDelta: m.fidelityDelta,
        downgradeAlert: m.downgradeAlert,
        cacheHitRate: m.promptCacheHitRate,
        cacheSpeedupPct: m.promptCacheSpeedupPct,
        priceRmb: m.effectivePriceRmbPer1M,
        billingDev: m.billingDeviationPct,
      };
    });
  }, [activeSlugs, selectedModel]);

  const activeFeed = INITIAL_LIVE_FEED[feedIdx];
  const activeModelMeta = MODEL_MAP[selectedModel];

  const floatingHud = useMemo(() => {
    const dmx = RELAY_PROVIDERS.find((p) => p.slug === "dmxapi")!.models[selectedModel];
    const fox = RELAY_PROVIDERS.find((p) => p.slug === "foxcode-api")!.models[selectedModel];
    const deep = RELAY_PROVIDERS.find((p) => p.slug === "deeproute")!.models[selectedModel];
    const neb = RELAY_PROVIDERS.find((p) => p.slug === "nebulaproxy")!.models[selectedModel];
    switch (activeLens) {
      case "latency":
        return {
          label: "国内实测最低 TTFT",
          value: `${dmx.ttftP50Ms}ms`,
          sub: `DMXAPI · ITL ${dmx.itlJitterMs}ms`,
          tone: "emerald" as const,
        };
      case "fidelity":
        return {
          label: "降级告警检出",
          value: `${deep.fidelityDelta.toFixed(1)}%`,
          sub: `DeepRoute (${deep.fidelityScore}%)`,
          tone: "danger" as const,
        };
      case "cache":
        return {
          label: "Cache 实测最高提速",
          value: `-${fox.promptCacheSpeedupPct}%`,
          sub: `FoxCode 命中率 ${fox.promptCacheHitRate}%`,
          tone: "indigo" as const,
        };
      case "billing":
        return {
          label: "Usage 虚报检出",
          value: `+${neb.billingDeviationPct.toFixed(1)}%`,
          sub: "NebulaProxy vs Tokenizer",
          tone: "amber" as const,
        };
    }
  }, [activeLens, selectedModel]);

  const handleRestartRace = () => {
    setRaceElapsedMs(0);
    setRaceRunId((n) => n + 1);
  };

  return (
    <section className="relative overflow-hidden border-b border-border bg-lab-grid">
      {/* Soft ambient refraction backdrop so frosted glass catches real luminous depth */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-20 right-[6%] h-[460px] w-[460px] rounded-full bg-indigo-500/28 dark:bg-indigo-500/24 blur-3xl" />
        <div className="absolute top-[28%] right-[26%] h-[360px] w-[360px] rounded-full bg-sky-400/26 dark:bg-sky-500/18 blur-3xl" />
        <div className="absolute bottom-[-40px] right-[8%] h-[300px] w-[300px] rounded-full bg-emerald-400/22 dark:bg-emerald-500/18 blur-3xl" />
        <div className="absolute inset-0 bg-[linear-gradient(to_bottom,transparent_78%,var(--background)_100%)]" />
      </div>

      <div className="relative mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-[1400px] flex-col justify-between px-4 pt-10 pb-6 sm:px-6 lg:pt-14">
        <div className="grid flex-1 grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-10">
          {/* LEFT COLUMN: Ultra-scannable positioning + 4 interactive core capability pills */}
          <div className="lg:col-span-5 space-y-6">
            {/* Minimal Live Signal */}
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-card/80 backdrop-blur-md px-3 py-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-300 shadow-2xs">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-telemetry-pulse" />
              <span>LIVE · 6 节点 · 官方直连 100% 基线</span>
            </div>

            {/* Razor-crisp Title (no bloated paragraph) */}
            <div className="space-y-2.5">
              <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:leading-[1.1]">
                LLM 中转站
                <br />
                <span className="bg-gradient-to-r from-indigo-600 via-blue-600 to-sky-600 dark:from-indigo-400 dark:via-sky-400 dark:to-emerald-400 bg-clip-text text-transparent">
                  客观实测实验室
                </span>
              </h1>
              <p className="text-sm text-muted-foreground">
                点击下方任意核心能力，右侧 3D 仪表盘与第二屏榜单同步切换。
              </p>
            </div>

            {/* 4 Interactive Capability Lens Tiles */}
            <div className="grid grid-cols-2 gap-2.5">
              {CAPABILITY_LENSES.map((lens) => {
                const Icon = lens.icon;
                const active = activeLens === lens.id;
                return (
                  <button
                    key={lens.id}
                    type="button"
                    onClick={() => {
                      onSelectLens(lens.id);
                      if (lens.id === "latency") handleRestartRace();
                    }}
                    className={cn(
                      "group relative flex items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-all duration-200 cursor-pointer",
                      active
                        ? "border-indigo-500/50 bg-card shadow-sm ring-1 ring-indigo-500/20"
                        : "border-border/80 bg-card/60 backdrop-blur-xs hover:border-indigo-400/40 hover:bg-card"
                    )}
                  >
                    <div
                      className={cn(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors",
                        active
                          ? "border-indigo-500/30 bg-indigo-600 text-white"
                          : "border-border bg-secondary/70 text-muted-foreground group-hover:text-foreground"
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-foreground leading-tight">
                        {lens.title}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                        {lens.tag}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Clean Primary & Secondary Actions */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                type="button"
                variant="baseline"
                size="lg"
                onClick={onExploreLeaderboard}
                className="h-10 px-5 shadow-sm"
              >
                <span>进入实测榜单</span>
                <ArrowDown className="h-4 w-4" />
              </Button>
              <Button asChild variant="outline" size="lg" className="h-10 bg-card/80 backdrop-blur-xs">
                <Link href="/models/compare">
                  <GitCompare className="h-4 w-4" />
                  <span>模型对比</span>
                </Link>
              </Button>
            </div>

            {/* Minimal Inline Stats (low visual noise) */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border/70 pt-4 font-mono text-xs tabular-nums text-muted-foreground">
              <span>
                <strong className="text-foreground font-semibold">
                  {GLOBAL_STATS.monitoredProviders}
                </strong>{" "}
                标杆站点
              </span>
              <span>
                <strong className="text-foreground font-semibold">
                  {probeCount.toLocaleString("en-US")}
                </strong>{" "}
                24h 探针
              </span>
              <span>
                <strong className="text-amber-600 dark:text-amber-400 font-semibold">
                  2
                </strong>{" "}
                风险告警
              </span>
            </div>
          </div>

          {/* RIGHT COLUMN: Interactive 3D Frosted Glass Telemetry Stage */}
          <div
            ref={stageRef}
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
            className="lg:col-span-7 glass-stage-perspective relative py-6 sm:px-4"
          >
            {/* 3D Rotating Glass Prism */}
            <div ref={prismRef} className="glass-prism-3d relative mx-auto max-w-[660px] my-6">
              {/* Stacked Frosted Glass Backplate (creates unmistakable 3D layered glass parallax) */}
              <div
                aria-hidden="true"
                className="glass-chip glass-depth-back pointer-events-none absolute -inset-x-3 -inset-y-2.5 translate-x-3 translate-y-3 rounded-3xl opacity-75"
              />

              {/* Top Floating 3D Glass Chip (translateZ +24px, completely unobstructed) */}
              <div className="glass-chip glass-depth-mid pointer-events-none absolute -top-11 left-3 z-30 hidden sm:flex items-center gap-2 rounded-full px-3.5 py-1.5 font-mono text-[10px] text-indigo-700 dark:text-indigo-300">
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
                <span>BASELINE: {activeModelMeta.name.toUpperCase()}</span>
                <span className="opacity-50">·</span>
                <span>100% DIRECT</span>
              </div>

              {/* Main 3D Frosted Glass Instrument Card */}
              <div className="glass-panel relative z-10 overflow-hidden rounded-2xl">
                {/* Interactive Cursor Specular Sheen */}
                <div className="glass-specular pointer-events-none absolute inset-0 z-20" />

                {/* Top Chrome: Model Switcher + Lens Action */}
                <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 dark:border-slate-700/50 bg-white/40 dark:bg-slate-900/40 px-4 py-3">
                  <div className="flex items-center gap-1 overflow-x-auto">
                    {BENCHMARK_MODELS.map((m) => {
                      const active = m.id === selectedModel;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            onSelectModel(m.id);
                            if (activeLens === "latency") handleRestartRace();
                          }}
                          className={cn(
                            "rounded-lg px-2.5 py-1 font-mono text-[11px] font-medium transition-all cursor-pointer shrink-0",
                            active
                              ? "bg-indigo-600 text-white shadow-xs"
                              : "text-muted-foreground hover:bg-white/70 dark:hover:bg-slate-800/70 hover:text-foreground"
                          )}
                        >
                          {m.shortName}
                        </button>
                      );
                    })}
                  </div>

                  {activeLens === "latency" && (
                    <button
                      type="button"
                      onClick={handleRestartRace}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-white/70 dark:bg-slate-900/70 px-2.5 py-1 font-mono text-[11px] text-foreground hover:border-indigo-400 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3 text-indigo-500" />
                      <span>重跑并发</span>
                    </button>
                  )}

                  {activeLens === "cache" && (
                    <div className="inline-flex rounded-lg border border-border/80 bg-white/60 dark:bg-slate-900/60 p-0.5 font-mono text-[10px]">
                      <button
                        type="button"
                        onClick={() => setCacheMode("cold")}
                        className={cn(
                          "rounded-md px-2 py-0.5 transition-colors cursor-pointer",
                          cacheMode === "cold"
                            ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        首次 Cold
                      </button>
                      <button
                        type="button"
                        onClick={() => setCacheMode("cached")}
                        className={cn(
                          "rounded-md px-2 py-0.5 transition-colors cursor-pointer",
                          cacheMode === "cached"
                            ? "bg-indigo-600 text-white"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        二次 Cached
                      </button>
                    </div>
                  )}
                </div>

                {/* Center Interactive Telemetry Stage */}
                <div className="relative z-10 p-5 space-y-4">
                  {/* Lens Sub-Header */}
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <Radio className="h-3.5 w-3.5 text-indigo-500 animate-telemetry-pulse" />
                      <span className="font-semibold text-foreground">
                        {activeLens === "latency" && "同题并发流式吐字赛跑"}
                        {activeLens === "fidelity" && "防掺水保真度对照（vs 官方 100%）"}
                        {activeLens === "cache" &&
                          (cacheMode === "cached"
                            ? "Prompt Cache 二次命中实测（TTFT 提速）"
                            : "首次未命中基线（点击右上角切换 Cached）")}
                        {activeLens === "billing" && "实测到手单价 & Usage 偏差核验"}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      {activeLens === "latency"
                        ? `T+${(raceElapsedMs / 1000).toFixed(1)}s`
                        : activeModelMeta.shortName}
                    </span>
                  </div>

                  {/* Interactive 4-Row Glass Telemetry Bars */}
                  <div className="space-y-3">
                    {stageRows.map((row) => {
                      const isHovered = hoveredSlug === row.slug;

                      // Compute bar ratio (0..1) for GPU scaleX transform
                      let scaleRatio = 0.1;
                      let rightPrimary = "";
                      let rightSecondary = "";
                      let barToneClass = row.isBaseline
                        ? "bg-gradient-to-r from-indigo-600 to-blue-500"
                        : "bg-gradient-to-r from-emerald-500 to-teal-400";
                      let pillBadge: { text: string; tone: "baseline" | "danger" | "warn" | "neutral" } = {
                        text: row.channelLabel,
                        tone: row.isBaseline ? "baseline" : "neutral",
                      };

                      if (activeLens === "latency") {
                        const waiting = raceElapsedMs < row.ttftMs;
                        const streamMs = Math.max(0, raceElapsedMs - row.ttftMs);
                        const tokens = Math.min(
                          TARGET_TOKENS,
                          Math.floor((streamMs / 1000) * row.tps)
                        );
                        scaleRatio = waiting
                          ? Math.min(0.14, (raceElapsedMs / Math.max(1, row.ttftMs)) * 0.14)
                          : Math.max(0.08, tokens / TARGET_TOKENS);
                        rightPrimary = waiting ? "等待首字" : `${tokens} tok`;
                        rightSecondary = `${row.ttftMs}ms · ${row.tps} t/s`;
                        if (waiting) {
                          barToneClass = "bg-amber-400/75";
                        } else if (row.downgradeAlert) {
                          barToneClass = "bg-gradient-to-r from-rose-500 to-orange-400";
                          pillBadge = { text: "疑似降级", tone: "danger" };
                        }
                      } else if (activeLens === "fidelity") {
                        scaleRatio = Math.max(0.1, row.fidelity / 100);
                        rightPrimary = `${row.fidelity.toFixed(1)}%`;
                        rightSecondary = row.isBaseline
                          ? "100% 锚点"
                          : `偏移 ${row.fidelityDelta.toFixed(1)}%`;
                        if (row.fidelity < 90) {
                          barToneClass = "bg-gradient-to-r from-rose-500 to-red-400";
                          pillBadge = { text: "降级告警", tone: "danger" };
                        }
                      } else if (activeLens === "cache") {
                        const effectiveTtft =
                          cacheMode === "cached" && row.cacheSpeedupPct > 0
                            ? Math.round(row.ttftMs * (1 - row.cacheSpeedupPct / 100))
                            : row.ttftMs;
                        // Shorter TTFT bar is better — normalize against 800ms
                        scaleRatio = Math.min(1, Math.max(0.15, effectiveTtft / 780));
                        rightPrimary = `${effectiveTtft}ms`;
                        rightSecondary =
                          row.cacheHitRate > 0
                            ? `命中 ${row.cacheHitRate}% · -${row.cacheSpeedupPct}%`
                            : "无缓存命中";
                        if (row.cacheHitRate === 0) {
                          barToneClass = "bg-slate-400/70 dark:bg-slate-600";
                          pillBadge = { text: "无 Cache", tone: "warn" };
                        } else if (cacheMode === "cached" && !row.isBaseline) {
                          barToneClass = "bg-gradient-to-r from-sky-500 to-indigo-500";
                        }
                      } else {
                        // billing
                        const maxPrice = Math.max(...stageRows.map((r) => r.priceRmb), 1);
                        scaleRatio = Math.max(0.18, row.priceRmb / maxPrice);
                        rightPrimary = `¥${row.priceRmb.toFixed(2)}`;
                        rightSecondary = `偏差 +${row.billingDev.toFixed(1)}%`;
                        if (row.billingDev > 2.0) {
                          barToneClass = "bg-gradient-to-r from-amber-500 to-rose-500";
                          pillBadge = { text: `虚报 +${row.billingDev}%`, tone: "danger" };
                        }
                      }

                      return (
                        <Link
                          key={row.slug}
                          href={`/providers/${row.slug}`}
                          onMouseEnter={() => setHoveredSlug(row.slug)}
                          onMouseLeave={() => setHoveredSlug(null)}
                          className={cn(
                            "block rounded-xl border px-3.5 py-2.5 transition-all duration-200",
                            isHovered
                              ? "border-indigo-400/50 bg-white/85 dark:bg-slate-900/80 shadow-xs -translate-y-0.5"
                              : "border-white/60 dark:border-slate-800/70 bg-white/50 dark:bg-slate-900/45"
                          )}
                        >
                          <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={cn(
                                  "font-semibold truncate",
                                  row.isBaseline
                                    ? "text-indigo-700 dark:text-indigo-300"
                                    : "text-foreground"
                                )}
                              >
                                {row.name}
                              </span>
                              <span
                                className={cn(
                                  "rounded-md px-1.5 py-0.5 font-mono text-[10px] border shrink-0",
                                  pillBadge.tone === "baseline" &&
                                    "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
                                  pillBadge.tone === "danger" &&
                                    "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300",
                                  pillBadge.tone === "warn" &&
                                    "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300",
                                  pillBadge.tone === "neutral" &&
                                    "border-border/80 bg-secondary/70 text-muted-foreground"
                                )}
                              >
                                {pillBadge.text}
                              </span>
                            </div>

                            <div className="flex items-center gap-2.5 font-mono text-[11px] tabular-nums shrink-0">
                              <span className="hidden sm:inline text-muted-foreground">
                                {rightSecondary}
                              </span>
                              <span className="font-semibold text-foreground min-w-[60px] text-right">
                                {rightPrimary}
                              </span>
                            </div>
                          </div>

                          {/* GPU-accelerated progress bar (scaleX, zero layout thrash) */}
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/70 dark:bg-slate-800/80">
                            <div
                              className={cn(
                                "h-full w-full origin-left rounded-full transition-transform duration-150 ease-out will-change-transform",
                                barToneClass
                              )}
                              style={{ transform: `scaleX(${scaleRatio.toFixed(3)})` }}
                            />
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>

                {/* Bottom Glass Footer: Single Live Probe Line */}
                <div className="relative z-10 flex items-center justify-between gap-2 border-t border-slate-200/70 dark:border-slate-700/50 bg-white/45 dark:bg-slate-950/45 px-4 py-2.5 text-[11px]">
                  <Link
                    key={activeFeed.id}
                    href={`/providers/${activeFeed.providerSlug}`}
                    className="animate-feed-enter flex items-center gap-2 font-mono min-w-0 hover:underline"
                  >
                    {activeFeed.status === "PASS" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    )}
                    <span className="rounded bg-secondary px-1 py-0.5 text-[10px] text-muted-foreground">
                      {activeFeed.node}
                    </span>
                    <span className="font-semibold text-foreground">
                      {activeFeed.provider}
                    </span>
                    <span className="truncate text-muted-foreground hidden sm:inline">
                      {activeFeed.note}
                    </span>
                  </Link>
                  <button
                    type="button"
                    onClick={onExploreLeaderboard}
                    className="inline-flex items-center gap-1 font-medium text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 cursor-pointer"
                  >
                    <span>看全榜</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Front-Depth Floating Glass HUD Satellite (translateZ +40px, clear below card) */}
              <div className="glass-chip animate-float-front pointer-events-none absolute -bottom-14 right-3 z-30 hidden sm:flex items-center gap-3 rounded-xl px-3.5 py-2.5">
                <div
                  className={cn(
                    "h-2.5 w-2.5 rounded-full shrink-0",
                    floatingHud.tone === "emerald" && "bg-emerald-500",
                    floatingHud.tone === "danger" && "bg-rose-500",
                    floatingHud.tone === "indigo" && "bg-indigo-500",
                    floatingHud.tone === "amber" && "bg-amber-500"
                  )}
                />
                <div className="leading-tight">
                  <div className="text-[10px] text-muted-foreground">
                    {floatingHud.label}
                  </div>
                  <div className="flex items-baseline gap-1.5 font-mono">
                    <span className="text-sm font-bold tabular-nums text-foreground">
                      {floatingHud.value}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {floatingHud.sub}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Minimalist Bridge Cue Connecting Screen 1 -> Screen 2 */}
        <div className="mt-8 flex justify-center">
          <button
            type="button"
            onClick={onExploreLeaderboard}
            className="group inline-flex items-center gap-2 rounded-full border border-border/80 bg-card/75 backdrop-blur-md px-4 py-1.5 text-xs text-muted-foreground transition-all hover:border-indigo-400/50 hover:text-foreground cursor-pointer"
          >
            <span className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
              {activeModelMeta.shortName}
            </span>
            <span>·</span>
            <span>下滑进入 {GLOBAL_STATS.monitoredProviders} 家中转站实测榜单</span>
            <ArrowDown className="h-3.5 w-3.5 transition-transform group-hover:translate-y-0.5" />
          </button>
        </div>
      </div>
    </section>
  );
}
