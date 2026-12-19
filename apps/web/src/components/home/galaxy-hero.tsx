"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowRight,
  AlertTriangle,
  Cpu,
  GitCompare,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@ob/ui/button";
import { Badge } from "@ob/ui/badge";
import {
  BENCHMARK_MODELS,
  GLOBAL_STATS,
  MODEL_MAP,
  OFFICIAL_BASELINE,
  RELAY_PROVIDERS,
} from "@/data/providers";
import { ModelId } from "@/data/types";
import { cn } from "@ob/contracts/utils";

interface GalaxyHeroProps {
  selectedModel: ModelId;
  onSelectModel: (model: ModelId) => void;
  onExploreLeaderboard: () => void;
}

interface OrbitEntity {
  id: string;
  kind: "model" | "provider";
  label: string;
  subLabel: string;
  orbitRing: 0 | 1 | 2; // 0 = inner models, 1 = mid flagship relays, 2 = outer relays & alerts
  baseAngle: number; // radians
  speed: number; // rad/sec
  tone: "indigo" | "emerald" | "amber" | "rose" | "sky";
  clusterSeed: number;
  clusterStars: number;
  modelId?: ModelId;
  providerSlug?: string;
}

// Carefully spaced initial angles so even at rest (or reduced-motion) the galaxy reads like a balanced star chart
const ORBIT_ENTITIES: OrbitEntity[] = [
  // Ring 0 — 6 Flagship Models
  {
    id: "m-opus",
    kind: "model",
    label: "Opus 5.5",
    subLabel: "Anthropic",
    orbitRing: 0,
    baseAngle: -0.55,
    speed: 0.14,
    tone: "indigo",
    clusterSeed: 11,
    clusterStars: 9,
    modelId: "claude-opus-5-5",
  },
  {
    id: "m-fable",
    kind: "model",
    label: "Fable 5.2",
    subLabel: "Anthropic",
    orbitRing: 0,
    baseAngle: 0.5,
    speed: 0.14,
    tone: "indigo",
    clusterSeed: 23,
    clusterStars: 9,
    modelId: "claude-fable-5-2",
  },
  {
    id: "m-sol",
    kind: "model",
    label: "GPT-6.2 Sol",
    subLabel: "OpenAI",
    orbitRing: 0,
    baseAngle: 1.55,
    speed: 0.14,
    tone: "sky",
    clusterSeed: 37,
    clusterStars: 9,
    modelId: "gpt-6-2-sol",
  },
  {
    id: "m-astra",
    kind: "model",
    label: "GPT-6.2 Astra",
    subLabel: "OpenAI",
    orbitRing: 0,
    baseAngle: 2.6,
    speed: 0.14,
    tone: "sky",
    clusterSeed: 41,
    clusterStars: 8,
    modelId: "gpt-6-2-astra",
  },
  {
    id: "m-neon",
    kind: "model",
    label: "Gemini 4 Neon",
    subLabel: "Google",
    orbitRing: 0,
    baseAngle: 3.65,
    speed: 0.14,
    tone: "sky",
    clusterSeed: 53,
    clusterStars: 8,
    modelId: "gemini-4-neon",
  },

  // Ring 1 — Core High-Trust Relays
  {
    id: "p-dmxapi",
    kind: "provider",
    label: "DMXAPI",
    subLabel: "95.8 · 422ms",
    orbitRing: 1,
    baseAngle: -0.22,
    speed: -0.095,
    tone: "emerald",
    clusterSeed: 61,
    clusterStars: 13,
    providerSlug: "dmxapi",
  },
  {
    id: "p-foxcode",
    kind: "provider",
    label: "FoxCode API",
    subLabel: "Cache 95%",
    orbitRing: 1,
    baseAngle: 1.05,
    speed: -0.095,
    tone: "emerald",
    clusterSeed: 73,
    clusterStars: 12,
    providerSlug: "foxcode-api",
  },
  {
    id: "p-openrouter",
    kind: "provider",
    label: "OpenRouter",
    subLabel: "99.9% 保真",
    orbitRing: 1,
    baseAngle: 2.35,
    speed: -0.095,
    tone: "emerald",
    clusterSeed: 83,
    clusterStars: 14,
    providerSlug: "openrouter",
  },
  {
    id: "p-aihubmix",
    kind: "provider",
    label: "AiHubMix",
    subLabel: "94.6 · 稳定",
    orbitRing: 1,
    baseAngle: 3.65,
    speed: -0.095,
    tone: "emerald",
    clusterSeed: 97,
    clusterStars: 11,
    providerSlug: "aihubmix",
  },
  {
    id: "p-poloapi",
    kind: "provider",
    label: "PoloAPI",
    subLabel: "10并发 99.8%",
    orbitRing: 1,
    baseAngle: 4.92,
    speed: -0.095,
    tone: "emerald",
    clusterSeed: 109,
    clusterStars: 11,
    providerSlug: "poloapi",
  },

  // Ring 2 — Outer Relays & Live Risk Signals
  {
    id: "p-packyapi",
    kind: "provider",
    label: "PackyAPI",
    subLabel: "8.2 折官转",
    orbitRing: 2,
    baseAngle: 0.35,
    speed: 0.062,
    tone: "emerald",
    clusterSeed: 127,
    clusterStars: 10,
    providerSlug: "packyapi",
  },
  {
    id: "p-vectra",
    kind: "provider",
    label: "VectraRelay",
    subLabel: "华南 384ms",
    orbitRing: 2,
    baseAngle: 1.72,
    speed: 0.062,
    tone: "emerald",
    clusterSeed: 139,
    clusterStars: 9,
    providerSlug: "vectrarelay",
  },
  {
    id: "p-deeproute",
    kind: "provider",
    label: "DeepRoute",
    subLabel: "疑似降级告警",
    orbitRing: 2,
    baseAngle: 2.95,
    speed: 0.062,
    tone: "rose",
    clusterSeed: 151,
    clusterStars: 10,
    providerSlug: "deeproute",
  },
  {
    id: "p-nebula",
    kind: "provider",
    label: "NebulaProxy",
    subLabel: "计费 +8.6%",
    orbitRing: 2,
    baseAngle: 4.35,
    speed: 0.062,
    tone: "amber",
    clusterSeed: 163,
    clusterStars: 9,
    providerSlug: "nebulaproxy",
  },
  {
    id: "p-silicon",
    kind: "provider",
    label: "SiliconRelay",
    subLabel: "6.4 折混流",
    orbitRing: 2,
    baseAngle: 5.55,
    speed: 0.062,
    tone: "amber",
    clusterSeed: 179,
    clusterStars: 10,
    providerSlug: "siliconrelay",
  },
];

// Deterministic micro-star constellation around each cluster
function getClusterSpokes(seed: number, count: number) {
  const spokes: { angle: number; dist: number; size: number; alpha: number }[] = [];
  for (let i = 0; i < count; i++) {
    const hash = Math.sin(seed * 19.13 + i * 7.77) * 43758.5453;
    const frac = hash - Math.floor(hash);
    const angle = (i / count) * Math.PI * 2 + frac * 0.45;
    const dist = 16 + ((seed * 13 + i * 17) % 24);
    const size = 1.2 + (i % 3) * 0.55;
    const alpha = 0.25 + (i % 4) * 0.14;
    spokes.push({ angle, dist, size, alpha });
  }
  return spokes;
}

const CLUSTER_SPOKE_MAP = Object.fromEntries(
  ORBIT_ENTITIES.map((e) => [e.id, getClusterSpokes(e.clusterSeed, e.clusterStars)])
);

const TONE_RGB: Record<OrbitEntity["tone"], string> = {
  indigo: "79, 70, 229",
  sky: "14, 165, 233",
  emerald: "16, 185, 129",
  amber: "245, 158, 11",
  rose: "225, 29, 72",
};

export function GalaxyHero({
  selectedModel,
  onSelectModel,
  onExploreLeaderboard,
}: GalaxyHeroProps) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const coreRef = useRef<HTMLButtonElement>(null);
  const nodeRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Hover state (only updates React when hovered entity changes — zero per-frame React renders!)
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [coreHovered, setCoreHovered] = useState(false);
  const hoveredIdRef = useRef<string | null>(null);
  const coreHoveredRef = useRef(false);

  // Smooth camera parallax refs
  const targetCam = useRef({ px: 0, py: 0 });
  const currentCam = useRef({ px: 0, py: 0 });

  useEffect(() => {
    hoveredIdRef.current = hoveredId;
  }, [hoveredId]);

  useEffect(() => {
    coreHoveredRef.current = coreHovered;
  }, [coreHovered]);

  // 60fps GPU-friendly Canvas + Direct-DOM-Ref 3D Orbital Galaxy Engine
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = container.clientWidth;
    let height = container.clientHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = container.clientWidth;
      height = container.clientHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let rafId = 0;
    let lastTs = performance.now();
    let simTime = 0;
    let speedFactor = 1;

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      // Gently decelerate orbital velocity when inspecting a node so hovering & clicking feels effortless
      const isInspecting = Boolean(hoveredIdRef.current || coreHoveredRef.current);
      const targetSpeed = reducedMotion ? 0 : isInspecting ? 0.14 : 1;
      speedFactor += (targetSpeed - speedFactor) * 0.08;
      simTime += dt * speedFactor;

      // Lerp gentle 3D camera parallax
      currentCam.current.px += (targetCam.current.px - currentCam.current.px) * 0.07;
      currentCam.current.py += (targetCam.current.py - currentCam.current.py) * 0.07;

      const isDark = document.documentElement.classList.contains("dark");
      const isWide = width >= 1024;
      const cx = (isWide ? width * 0.68 : width * 0.5) + currentCam.current.px * 16;
      const cy = (isWide ? height * 0.5 : height * 0.66) + currentCam.current.py * 10;

      // Responsive orbital radii (3D tilted ellipses)
      const scaleFit = Math.min(1.08, Math.max(0.62, width / 1380));
      const tiltY = 0.36 + currentCam.current.py * 0.04; // 3D inclination foreshortening
      const rotZ = -0.11 + currentCam.current.px * 0.025; // subtle cosmic slant
      const cosR = Math.cos(rotZ);
      const sinR = Math.sin(rotZ);

      const ringRadii = [
        148 * scaleFit, // Ring 0: Models
        262 * scaleFit, // Ring 1: Core Relays
        382 * scaleFit, // Ring 2: Outer Relays & Alerts
        535 * scaleFit, // Ring 3: Sweeping atmospheric background arc
      ];

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // 1. Draw sweeping 3D elliptical orbital rings
      ringRadii.forEach((rx, rIdx) => {
        const ry = rx * tiltY;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rotZ);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        const ringAlpha =
          rIdx === 3
            ? isDark
              ? 0.09
              : 0.1
            : rIdx === 0
              ? isDark
                ? 0.22
                : 0.18
              : isDark
                ? 0.15
                : 0.14;
        ctx.strokeStyle = isDark
          ? `rgba(148, 163, 184, ${ringAlpha})`
          : `rgba(100, 116, 139, ${ringAlpha})`;
        ctx.lineWidth = rIdx === 0 ? 1.15 : 0.9;
        ctx.stroke();

        // Subtle luminous telemetry pulse traveling along each orbit
        if (!reducedMotion && rIdx < 3) {
          const pAngle = simTime * (rIdx === 1 ? -0.42 : 0.34) + rIdx * 2.1;
          const px = Math.cos(pAngle) * rx;
          const py = Math.sin(pAngle) * ry;
          const grad = ctx.createRadialGradient(px, py, 0, px, py, 16);
          grad.addColorStop(0, "rgba(99, 102, 241, 0.55)");
          grad.addColorStop(1, "rgba(99, 102, 241, 0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, 16, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      });

      // 2. Project all orbiting star-clusters in 3D space and draw constellation spokes + sync DOM glass nodes
      ORBIT_ENTITIES.forEach((entity) => {
        const rx = ringRadii[entity.orbitRing];
        const ry = rx * tiltY;
        const angle = entity.baseAngle + simTime * entity.speed;

        // Local 3D orbit coordinates
        const lx = Math.cos(angle) * rx;
        const ly = Math.sin(angle) * ry;
        const depth = Math.sin(angle); // -1 (far back) .. +1 (front closest)

        // Apply orbital plane rotation
        const sx = cx + lx * cosR - ly * sinR;
        const sy = cy + lx * sinR + ly * cosR;

        // Perspective depth scaling & opacity
        const pScale = 0.8 + (depth + 1) * 0.135; // 0.80 .. 1.07
        const pAlpha = 0.56 + (depth + 1) * 0.22; // 0.56 .. 1.0
        const isHovered = hoveredIdRef.current === entity.id;
        const rgb = TONE_RGB[entity.tone];

        // Draw delicate radial constellation spokes + micro-stars around each cluster (OpenRouter nebula look!)
        const spokes = CLUSTER_SPOKE_MAP[entity.id];
        ctx.save();
        ctx.translate(sx, sy);

        // Soft glowing cluster aura
        const auraR = (isHovered ? 46 : 30) * pScale;
        const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, auraR);
        aura.addColorStop(
          0,
          `rgba(${rgb}, ${isHovered ? 0.26 : 0.14 * pAlpha})`
        );
        aura.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(0, 0, auraR, 0, Math.PI * 2);
        ctx.fill();

        // Fine gossamer spokes + satellite star dots
        for (let i = 0; i < spokes.length; i++) {
          const sp = spokes[i];
          const spokeAngle = sp.angle + simTime * (entity.speed * 0.35);
          const dist = sp.dist * pScale * (isHovered ? 1.2 : 1);
          const tx = Math.cos(spokeAngle) * dist;
          const ty = Math.sin(spokeAngle) * dist;

          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(tx, ty);
          ctx.strokeStyle = isDark
            ? `rgba(148, 163, 184, ${sp.alpha * pAlpha * 0.48})`
            : `rgba(100, 116, 139, ${sp.alpha * pAlpha * 0.42})`;
          ctx.lineWidth = 0.65;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(tx, ty, sp.size * pScale, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${rgb}, ${Math.min(0.9, sp.alpha * pAlpha * (isHovered ? 1.5 : 1.05))})`;
          ctx.fill();
        }
        ctx.restore();

        // Sync GPU transform directly on the frosted glass DOM pill (zero React re-renders!)
        const btn = nodeRefs.current[entity.id];
        if (btn) {
          // Fade nodes gracefully when they sweep deep behind the left foreground headline
          const leftFade =
            isWide && sx < width * 0.37
              ? Math.max(0.18, (sx - width * 0.15) / (width * 0.22))
              : 1;
          const finalScale = isHovered ? Math.max(1.06, pScale * 1.08) : pScale;
          const finalOpacity = isHovered ? 1 : pAlpha * leftFade;
          btn.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${finalScale.toFixed(3)})`;
          btn.style.opacity = finalOpacity.toFixed(3);
          btn.style.zIndex = isHovered
            ? "35"
            : String(Math.round(12 + (depth + 1) * 10));
        }
      });

      // 3. Position the Central 3D Frosted Glass Core Prism cleanly at (cx, cy)
      if (coreRef.current) {
        const tiltX = (-currentCam.current.py * 9).toFixed(2);
        const tiltYDeg = (currentCam.current.px * 11).toFixed(2);
        coreRef.current.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0) translate(-50%, -50%) perspective(700px) rotateX(${tiltX}deg) rotateY(${tiltYDeg}deg)`;
      }

      ctx.restore();
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5; // -0.5..0.5
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    targetCam.current = { px: nx, py: ny };
  };

  const handlePointerLeave = () => {
    targetCam.current = { px: 0, py: 0 };
  };

  const inspectedEntity = useMemo(() => {
    if (!hoveredId) return null;
    return ORBIT_ENTITIES.find((e) => e.id === hoveredId) ?? null;
  }, [hoveredId]);

  const inspectedProvider = useMemo(() => {
    if (!inspectedEntity?.providerSlug) return null;
    return RELAY_PROVIDERS.find((p) => p.slug === inspectedEntity.providerSlug) ?? null;
  }, [inspectedEntity]);

  const inspectedModel = useMemo(() => {
    if (!inspectedEntity?.modelId) return null;
    return MODEL_MAP[inspectedEntity.modelId];
  }, [inspectedEntity]);

  const handleNodeClick = (entity: OrbitEntity) => {
    if (entity.kind === "model" && entity.modelId) {
      onSelectModel(entity.modelId);
    } else if (entity.kind === "provider" && entity.providerSlug) {
      router.push(`/providers/${entity.providerSlug}`);
    }
  };

  return (
    <section
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="relative w-full overflow-hidden border-b border-border/60 bg-gradient-to-b from-[#f1f5fb] via-[#f7f9fc] to-background dark:from-[#0c1018] dark:via-[#0a0d14] dark:to-background"
    >
      {/* Subtle atmospheric refraction clouds behind the frosted glass orbits */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute top-[8%] left-[56%] h-[360px] w-[360px] -translate-x-1/2 rounded-full bg-indigo-400/18 dark:bg-indigo-500/18 blur-3xl" />
        <div className="absolute top-[36%] left-[74%] h-[300px] w-[300px] -translate-x-1/2 rounded-full bg-sky-400/16 dark:bg-sky-500/14 blur-3xl" />
        <div className="absolute bottom-[-20px] left-[62%] h-[240px] w-[240px] -translate-x-1/2 rounded-full bg-emerald-400/12 dark:bg-emerald-500/12 blur-3xl" />
      </div>

      {/* Full-bleed 3D Orbital Galaxy Canvas */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
      />

      {/* Interactive Orbiting 3D Frosted Glass Star-Cluster Nodes */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        {/* Sculpted Central 3D Frosted Glass Core Prism (Official Direct 100% Baseline) */}
        <button
          ref={coreRef}
          type="button"
          onMouseEnter={() => setCoreHovered(true)}
          onMouseLeave={() => setCoreHovered(false)}
          onClick={() => router.push("/providers/official-direct")}
          className="galaxy-core-glass pointer-events-auto absolute top-0 left-0 z-20 flex h-[92px] w-[92px] flex-col items-center justify-center rounded-[26px] transition-shadow duration-200 hover:ring-2 hover:ring-indigo-500/40 cursor-pointer"
          aria-label="Official Direct 100% 官方直连基准核"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-blue-500 text-white shadow-sm">
            <Activity className="h-5 w-5 stroke-[2.3]" />
          </div>
          <span className="mt-1.5 font-mono text-[9px] font-semibold tracking-wider text-indigo-700 dark:text-indigo-300">
            100% 官基
          </span>
        </button>

        {/* Orbiting Frosted Glass Nodes (Models & Relay Providers) */}
        {ORBIT_ENTITIES.map((entity) => {
          const isSelectedModel =
            entity.kind === "model" && entity.modelId === selectedModel;
          const isHovered = hoveredId === entity.id;

          return (
            <button
              key={entity.id}
              ref={(el) => {
                nodeRefs.current[entity.id] = el;
              }}
              type="button"
              data-active={isSelectedModel || isHovered}
              onMouseEnter={() => setHoveredId(entity.id)}
              onMouseLeave={() => setHoveredId((prev) => (prev === entity.id ? null : prev))}
              onFocus={() => setHoveredId(entity.id)}
              onBlur={() => setHoveredId((prev) => (prev === entity.id ? null : prev))}
              onClick={() => handleNodeClick(entity)}
              className={cn(
                "galaxy-glass-node pointer-events-auto absolute top-0 left-0 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] transition-[border-color,background-color,box-shadow] duration-150 cursor-pointer select-none",
                isSelectedModel && "ring-1 ring-indigo-500/50"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full shrink-0",
                  entity.tone === "indigo" && "bg-indigo-600 dark:bg-indigo-400",
                  entity.tone === "sky" && "bg-sky-500",
                  entity.tone === "emerald" && "bg-emerald-500",
                  entity.tone === "amber" && "bg-amber-500",
                  entity.tone === "rose" && "bg-rose-500"
                )}
              />
              <span className="font-medium text-foreground whitespace-nowrap">
                {entity.label}
              </span>
              {entity.kind === "model" && (
                <span className="rounded bg-indigo-500/10 px-1 py-0 font-mono text-[9px] text-indigo-600 dark:text-indigo-300">
                  模型
                </span>
              )}
              {entity.tone === "rose" && (
                <AlertTriangle className="h-2.5 w-2.5 text-rose-500 shrink-0" />
              )}
            </button>
          );
        })}
      </div>

      {/* Interactive 3D Frosted Glass Inspector HUD (bottom-right of galaxy, appears on hover/focus) */}
      <div
        className={cn(
          "pointer-events-none absolute right-6 bottom-5 z-30 hidden sm:block transition-all duration-200 ease-out",
          inspectedEntity || coreHovered
            ? "opacity-100 translate-y-0"
            : "opacity-90 translate-y-0"
        )}
      >
        {coreHovered ? (
          <div className="glass-panel w-[290px] rounded-xl p-3.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                Official Direct · 基准核心
              </span>
              <Badge variant="baseline" className="font-mono text-[10px] py-0">
                100% 锚点
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Anthropic / OpenAI / Google 官方直连同步对照组，用于标定所有中转站的保真度偏移与延迟损耗。
            </p>
          </div>
        ) : inspectedProvider ? (
          <div className="glass-panel w-[290px] rounded-xl p-3.5 text-xs space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-semibold text-foreground truncate">
                  {inspectedProvider.name}
                </span>
                <Badge
                  variant={
                    inspectedProvider.channelType === "pure-official"
                      ? "success"
                      : inspectedProvider.channelType === "hybrid"
                        ? "warning"
                        : "danger"
                  }
                  className="text-[9px] py-0 px-1.5"
                >
                  {inspectedProvider.channelLabel}
                </Badge>
              </div>
              <span className="font-mono font-bold tabular-nums text-foreground">
                {inspectedProvider.overallScore.toFixed(1)}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px] tabular-nums">
              <div className="rounded-md bg-secondary/70 px-2 py-1">
                <div className="text-[9px] text-muted-foreground">保真度</div>
                <div className="font-semibold">
                  {inspectedProvider.models[selectedModel].fidelityScore.toFixed(1)}%
                </div>
              </div>
              <div className="rounded-md bg-secondary/70 px-2 py-1">
                <div className="text-[9px] text-muted-foreground">TTFT</div>
                <div className="font-semibold">
                  {inspectedProvider.models[selectedModel].ttftP50Ms}ms
                </div>
              </div>
              <div className="rounded-md bg-secondary/70 px-2 py-1">
                <div className="text-[9px] text-muted-foreground">实测/1M</div>
                <div className="font-semibold">
                  ¥{inspectedProvider.models[selectedModel].effectivePriceRmbPer1M.toFixed(1)}
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between text-[10px] text-indigo-600 dark:text-indigo-400">
              <span>{inspectedProvider.shortTag}</span>
              <span>点击查看深度报告 →</span>
            </div>
          </div>
        ) : inspectedModel ? (
          <div className="glass-panel w-[290px] rounded-xl p-3.5 text-xs space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5 text-indigo-500" />
                {inspectedModel.name}
              </span>
              <Badge variant="baseline" className="font-mono text-[10px] py-0">
                {inspectedModel.contextWindow}
              </Badge>
            </div>
            <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground tabular-nums">
              <span>官基 TTFT {inspectedModel.officialTtftMs}ms</span>
              <span>{inspectedModel.officialTps} tok/s</span>
              <span>¥{inspectedModel.officialBlendedRmbPer1M.toFixed(1)}/1M</span>
            </div>
            <div className="text-[10px] text-indigo-600 dark:text-indigo-400">
              点击立即切换下方榜单至该模型 →
            </div>
          </div>
        ) : (
          <div className="glass-chip rounded-full px-3 py-1 font-mono text-[10px] text-muted-foreground flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-telemetry-pulse" />
            <span>悬停星团查看实测 · 点击模型切换榜单 / 点击站点看详情</span>
          </div>
        )}
      </div>

      {/* Left Foreground Content — OpenRouter-style restrained typography & generous whitespace */}
      <div className="relative z-20 mx-auto flex min-h-[470px] sm:min-h-[500px] max-w-[1440px] items-center px-5 py-12 sm:px-8 pointer-events-none">
        <div className="pointer-events-auto relative max-w-[430px] space-y-5">
          {/* Soft mist halo strictly behind left copy so typography stays razor-crisp */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-8 -z-10 rounded-3xl bg-radial from-background/90 via-background/60 to-transparent blur-xl"
          />

          <div className="space-y-3">
            <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-[46px] sm:leading-[1.08]">
              中转站实测基准
              <br />
              官方直连作标尺
            </h1>
            <p className="max-w-[380px] text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
              自动化持续实测 LLM 中转站的模型保真度、首字延迟、Prompt Cache 与计费诚实度。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
            <Button
              type="button"
              variant="baseline"
              size="lg"
              onClick={onExploreLeaderboard}
              className="h-10 rounded-lg px-5 text-sm shadow-xs"
            >
              <span>查看实测榜单</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
            <Button
              asChild
              variant="outline"
              size="lg"
              className="h-10 rounded-lg bg-card/85 backdrop-blur-xs px-4 text-sm"
            >
              <Link href="/models/compare">
                <GitCompare className="h-4 w-4" />
                <span>模型对比</span>
              </Link>
            </Button>
          </div>

          {/* OpenRouter-style clean 3-stat row (no card borders, pure typography) */}
          <div className="flex items-center gap-7 pt-2">
            <div>
              <div className="font-mono text-base font-bold tabular-nums text-foreground">
                {GLOBAL_STATS.monitoredProviders}+1
              </div>
              <div className="text-[11px] text-muted-foreground">中转站与官基</div>
            </div>
            <div>
              <div className="font-mono text-base font-bold tabular-nums text-foreground">
                148K+
              </div>
              <div className="text-[11px] text-muted-foreground">24h 探针样本</div>
            </div>
            <div>
              <div className="font-mono text-base font-bold tabular-nums text-foreground">
                {BENCHMARK_MODELS.length}
              </div>
              <div className="text-[11px] text-muted-foreground">旗舰模型池</div>
            </div>
          </div>
        </div>
      </div>

      {/* Soft atmospheric bottom fade directly into the content strip below */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-background to-transparent z-10" />
    </section>
  );
}
