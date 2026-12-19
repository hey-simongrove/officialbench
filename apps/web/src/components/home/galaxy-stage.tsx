"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { MODEL_MAP, RELAY_PROVIDERS } from "@/data/providers";
import { ModelId } from "@/data/types";
import {
  FrostedOfficialBenchCore,
  OfficialBenchMark,
} from "@/components/brand/officialbench-mark";
import { StationGlyph } from "@/components/brand/station-marks";
import { cn } from "@ob/contracts/utils";

export interface HeroPointerState {
  active: boolean;
  clientX: number;
  clientY: number;
  nx: number; // -0.5 .. 0.5
  ny: number; // -0.5 .. 0.5
}

interface GalaxyStageProps {
  selectedModel: ModelId;
  onSelectModel: (model: ModelId) => void;
  pointerRef: React.MutableRefObject<HeroPointerState>;
}

interface OrbitEntity {
  id: string;
  kind: "model" | "provider";
  label: string;
  orbitRing: 0 | 1 | 2; // 0 = inner models, 1 = mid flagship relays, 2 = outer relays & alerts
  baseAngle: number; // radians
  speed: number; // rad/sec
  tone: "slate" | "sky" | "emerald" | "amber" | "rose";
  clusterSeed: number;
  clusterStars: number;
  modelId?: ModelId;
  providerSlug?: string;
}

const ORBIT_ENTITIES: OrbitEntity[] = [
  // Ring 0 — 6 Flagship Models
  {
    id: "m-opus",
    kind: "model",
    label: "Claude Opus 5.5",
    orbitRing: 0,
    baseAngle: -0.58,
    speed: 0.115,
    tone: "slate",
    clusterSeed: 11,
    clusterStars: 9,
    modelId: "claude-opus-5-5",
  },
  {
    id: "m-fable",
    kind: "model",
    label: "Claude Fable 5.2",
    orbitRing: 0,
    baseAngle: 0.47,
    speed: 0.115,
    tone: "slate",
    clusterSeed: 23,
    clusterStars: 9,
    modelId: "claude-fable-5-2",
  },
  {
    id: "m-sol",
    kind: "model",
    label: "GPT-6.2 Sol",
    orbitRing: 0,
    baseAngle: 1.52,
    speed: 0.115,
    tone: "sky",
    clusterSeed: 37,
    clusterStars: 9,
    modelId: "gpt-6-2-sol",
  },
  {
    id: "m-astra",
    kind: "model",
    label: "GPT-6.2 Astra",
    orbitRing: 0,
    baseAngle: 2.57,
    speed: 0.115,
    tone: "sky",
    clusterSeed: 41,
    clusterStars: 8,
    modelId: "gpt-6-2-astra",
  },
  {
    id: "m-neon",
    kind: "model",
    label: "Gemini 4 Neon",
    orbitRing: 0,
    baseAngle: 3.62,
    speed: 0.115,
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
    orbitRing: 1,
    baseAngle: -0.22,
    speed: -0.078,
    tone: "emerald",
    clusterSeed: 61,
    clusterStars: 14,
    providerSlug: "dmxapi",
  },
  {
    id: "p-foxcode",
    kind: "provider",
    label: "FoxCode API",
    orbitRing: 1,
    baseAngle: 1.05,
    speed: -0.078,
    tone: "emerald",
    clusterSeed: 73,
    clusterStars: 13,
    providerSlug: "foxcode-api",
  },
  {
    id: "p-openrouter",
    kind: "provider",
    label: "OpenRouter",
    orbitRing: 1,
    baseAngle: 2.35,
    speed: -0.078,
    tone: "sky",
    clusterSeed: 83,
    clusterStars: 15,
    providerSlug: "openrouter",
  },
  {
    id: "p-aihubmix",
    kind: "provider",
    label: "AiHubMix",
    orbitRing: 1,
    baseAngle: 3.65,
    speed: -0.078,
    tone: "emerald",
    clusterSeed: 97,
    clusterStars: 12,
    providerSlug: "aihubmix",
  },
  {
    id: "p-poloapi",
    kind: "provider",
    label: "PoloAPI",
    orbitRing: 1,
    baseAngle: 4.92,
    speed: -0.078,
    tone: "emerald",
    clusterSeed: 109,
    clusterStars: 12,
    providerSlug: "poloapi",
  },

  // Ring 2 — Outer Relays & Live Risk Signals
  {
    id: "p-packyapi",
    kind: "provider",
    label: "PackyAPI",
    orbitRing: 2,
    baseAngle: 0.35,
    speed: 0.052,
    tone: "emerald",
    clusterSeed: 127,
    clusterStars: 11,
    providerSlug: "packyapi",
  },
  {
    id: "p-vectra",
    kind: "provider",
    label: "VectraRelay",
    orbitRing: 2,
    baseAngle: 1.72,
    speed: 0.052,
    tone: "emerald",
    clusterSeed: 139,
    clusterStars: 10,
    providerSlug: "vectrarelay",
  },
  {
    id: "p-deeproute",
    kind: "provider",
    label: "DeepRoute",
    orbitRing: 2,
    baseAngle: 2.95,
    speed: 0.052,
    tone: "rose",
    clusterSeed: 151,
    clusterStars: 12,
    providerSlug: "deeproute",
  },
  {
    id: "p-nebula",
    kind: "provider",
    label: "NebulaProxy",
    orbitRing: 2,
    baseAngle: 4.35,
    speed: 0.052,
    tone: "amber",
    clusterSeed: 163,
    clusterStars: 10,
    providerSlug: "nebulaproxy",
  },
  {
    id: "p-silicon",
    kind: "provider",
    label: "SiliconRelay",
    orbitRing: 2,
    baseAngle: 5.55,
    speed: 0.052,
    tone: "amber",
    clusterSeed: 179,
    clusterStars: 11,
    providerSlug: "siliconrelay",
  },
];

interface SpokeSpec {
  angle: number;
  dist: number;
  size: number;
  alpha: number;
  hasRing: boolean;
}

function getClusterSpokes(seed: number, count: number): SpokeSpec[] {
  const spokes: SpokeSpec[] = [];
  for (let i = 0; i < count; i++) {
    const hash = Math.sin(seed * 19.13 + i * 7.77) * 43758.5453;
    const frac = hash - Math.floor(hash);
    const angle = (i / count) * Math.PI * 2 + frac * 0.45;
    const dist = 20 + ((seed * 13 + i * 19) % 30);
    const size = 1.25 + (i % 3) * 0.6;
    const alpha = 0.28 + (i % 4) * 0.14;
    spokes.push({ angle, dist, size, alpha, hasRing: i % 5 === 0 });
  }
  return spokes;
}

const CLUSTER_SPOKE_MAP = Object.fromEntries(
  ORBIT_ENTITIES.map((e) => [e.id, getClusterSpokes(e.clusterSeed, e.clusterStars)])
);

// OfficialBench cool lab palette (slate-navy, glacial sky, emerald, amber, rose — zero purple!)
const TONE_RGB: Record<OrbitEntity["tone"], string> = {
  slate: "30, 58, 138",
  sky: "2, 132, 199",
  emerald: "16, 185, 129",
  amber: "217, 119, 6",
  rose: "225, 29, 72",
};

export function GalaxyStage({
  selectedModel,
  onSelectModel,
  pointerRef,
}: GalaxyStageProps) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const coreRef = useRef<HTMLButtonElement>(null);
  const beamGroupRef = useRef<SVGGElement>(null);
  const rimBeamGroupRef = useRef<SVGGElement>(null);
  const nodeRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Hover/focus state — only triggers React render when hovered entity changes
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [coreHovered, setCoreHovered] = useState(false);
  const hoveredIdRef = useRef<string | null>(null);
  const coreHoveredRef = useRef(false);

  const currentCam = useRef({ px: 0, py: 0 });
  // Damped spring state for center O+B mark proximity follow
  const coreSpring = useRef({ x: 0, y: 0, vx: 0, vy: 0, tiltX: 0, tiltY: 0 });

  useEffect(() => {
    hoveredIdRef.current = hoveredId;
  }, [hoveredId]);

  useEffect(() => {
    coreHoveredRef.current = coreHovered;
  }, [coreHovered]);

  // 60fps Mark-Only Galaxy Engine + Proximity Follow + World-Space Fixed Light Beam
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let width = container.clientWidth;
    let height = container.clientHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = container.clientWidth;
      height = container.clientHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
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

      const isInspecting = Boolean(
        hoveredIdRef.current || coreHoveredRef.current
      );
      const targetSpeed = reducedMotion ? 0 : isInspecting ? 0.1 : 1;
      speedFactor += (targetSpeed - speedFactor) * 0.085;
      simTime += dt * speedFactor;

      const ptr = pointerRef.current;
      const targetPx = !reducedMotion && ptr.active ? ptr.nx : 0;
      const targetPy = !reducedMotion && ptr.active ? ptr.ny : 0;
      currentCam.current.px += (targetPx - currentCam.current.px) * 0.065;
      currentCam.current.py += (targetPy - currentCam.current.py) * 0.065;

      const isDark = document.documentElement.classList.contains("dark");
      const isWide = width >= 1024;

      // Base world anchor of the galaxy center
      const baseCx = isWide ? width * 0.685 : width * 0.5;
      const baseCy = height * 0.5;

      // Orbit center gently responds to subtle global camera parallax
      const orbitCx = baseCx + currentCam.current.px * 14;
      const orbitCy = baseCy + currentCam.current.py * 9;

      // -----------------------------------------------------------------------
      // PROXIMITY MAGNETIC FOLLOW FOR CENTER O+B FROSTED-GLASS MARK
      // -----------------------------------------------------------------------
      let targetFollowX = 0;
      let targetFollowY = 0;
      let targetTiltX = 0;
      let targetTiltY = 0;

      if (!reducedMotion && ptr.active) {
        const rect = container.getBoundingClientRect();
        const localX = ptr.clientX - rect.left;
        const localY = ptr.clientY - rect.top;
        const dx = localX - baseCx;
        const dy = localY - baseCy;
        const dist = Math.hypot(dx, dy);
        const proximityRadius = isWide ? 280 : 200;

        if (dist < proximityRadius) {
          // Smooth cubic falloff inside proximity neighborhood
          const u = 1 - dist / proximityRadius;
          const envelope = u * u * (3 - 2 * u);
          const maxTravel = isWide ? 40 : 24;
          const pullMag = Math.min(maxTravel, dist * 0.46) * envelope;
          if (dist > 0.5) {
            targetFollowX = (dx / dist) * pullMag;
            targetFollowY = (dy / dist) * pullMag;
          }
          targetTiltY = Math.max(-9, Math.min(9, (dx / proximityRadius) * 11 * envelope));
          targetTiltX = Math.max(-8, Math.min(8, (-dy / proximityRadius) * 9.5 * envelope));
        }
      }

      const sp = coreSpring.current;
      if (reducedMotion) {
        sp.x = 0;
        sp.y = 0;
        sp.vx = 0;
        sp.vy = 0;
        sp.tiltX = 0;
        sp.tiltY = 0;
      } else {
        // Expensive, critically-damped precision spring kinematics
        sp.vx = (sp.vx + (targetFollowX - sp.x) * 0.115) * 0.76;
        sp.vy = (sp.vy + (targetFollowY - sp.y) * 0.115) * 0.76;
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.tiltX += (targetTiltX - sp.tiltX) * 0.11;
        sp.tiltY += (targetTiltY - sp.tiltY) * 0.11;
      }

      const coreX = orbitCx + sp.x;
      const coreY = orbitCy + sp.y;

      // Responsive orbital radii (3D tilted ellipses around the sculpted O+B mark)
      const scaleFit = Math.min(1.08, Math.max(0.6, width / 1380));
      const tiltY = 0.38 + currentCam.current.py * 0.035;
      const rotZ = -0.11 + currentCam.current.px * 0.02;
      const cosR = Math.cos(rotZ);
      const sinR = Math.sin(rotZ);

      const ringRadii = [
        166 * scaleFit, // Ring 0: Flagship Models (clears 172x126 O+B glass core cleanly)
        274 * scaleFit, // Ring 1: Core High-Trust Relays
        392 * scaleFit, // Ring 2: Outer Relays & Risk Signals
        540 * scaleFit, // Ring 3: Sweeping outer horizon arc
      ];

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // -----------------------------------------------------------------------
      // 0. SUBTLE STATIONARY WORLD-SPACE INCIDENT LIGHT RAY (Never moves!)
      //    Fixed at (baseCx - 6, baseCy - 4) at -28deg in world coordinates.
      // -----------------------------------------------------------------------
      const beamWorldX = baseCx - 6;
      const beamWorldY = baseCy - 4;
      ctx.save();
      ctx.translate(beamWorldX, beamWorldY);
      ctx.rotate((-28 * Math.PI) / 180);
      const worldBeamGrad = ctx.createLinearGradient(-64, 0, 64, 0);
      if (isDark) {
        worldBeamGrad.addColorStop(0, "rgba(186, 230, 253, 0)");
        worldBeamGrad.addColorStop(0.42, "rgba(186, 230, 253, 0.035)");
        worldBeamGrad.addColorStop(0.5, "rgba(255, 255, 255, 0.06)");
        worldBeamGrad.addColorStop(0.58, "rgba(125, 211, 252, 0.035)");
        worldBeamGrad.addColorStop(1, "rgba(186, 230, 253, 0)");
      } else {
        worldBeamGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
        worldBeamGrad.addColorStop(0.4, "rgba(186, 230, 253, 0.09)");
        worldBeamGrad.addColorStop(0.5, "rgba(255, 255, 255, 0.34)");
        worldBeamGrad.addColorStop(0.6, "rgba(186, 230, 253, 0.08)");
        worldBeamGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
      }
      ctx.fillStyle = worldBeamGrad;
      ctx.fillRect(-64, -height * 0.75, 128, height * 1.5);
      ctx.restore();

      // -----------------------------------------------------------------------
      // 1. Draw sweeping 3D elliptical orbital rings
      // -----------------------------------------------------------------------
      ringRadii.forEach((rx, rIdx) => {
        const ry = rx * tiltY;
        ctx.save();
        ctx.translate(orbitCx, orbitCy);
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
                ? 0.24
                : 0.2
              : isDark
                ? 0.16
                : 0.15;
        ctx.strokeStyle = isDark
          ? `rgba(148, 163, 184, ${ringAlpha})`
          : `rgba(71, 85, 105, ${ringAlpha})`;
        ctx.lineWidth = rIdx === 0 ? 1.15 : 0.95;
        ctx.stroke();

        // Crisp subtle probe pinpoint traveling along each orbit
        if (!reducedMotion && rIdx < 3) {
          const pAngle = simTime * (rIdx === 1 ? -0.36 : 0.28) + rIdx * 2.1;
          const px = Math.cos(pAngle) * rx;
          const py = Math.sin(pAngle) * ry;
          const grad = ctx.createRadialGradient(px, py, 0, px, py, 10);
          grad.addColorStop(
            0,
            isDark ? "rgba(56, 189, 248, 0.5)" : "rgba(2, 132, 199, 0.35)"
          );
          grad.addColorStop(1, "rgba(2, 132, 199, 0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, 10, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      });

      // -----------------------------------------------------------------------
      // 2. Project all 15 mark-only star-clusters & sync frosted medallions
      // -----------------------------------------------------------------------
      ORBIT_ENTITIES.forEach((entity) => {
        const rx = ringRadii[entity.orbitRing];
        const ry = rx * tiltY;
        const angle = entity.baseAngle + simTime * entity.speed;

        const lx = Math.cos(angle) * rx;
        const ly = Math.sin(angle) * ry;
        const depth = Math.sin(angle); // -1 (back) .. +1 (front)

        const sx = orbitCx + lx * cosR - ly * sinR;
        const sy = orbitCy + lx * sinR + ly * cosR;

        const pScale = 0.82 + (depth + 1) * 0.13; // 0.82 .. 1.08
        const pAlpha = 0.58 + (depth + 1) * 0.21; // 0.58 .. 1.0
        const isHovered = hoveredIdRef.current === entity.id;
        const rgb = TONE_RGB[entity.tone];

        // Subtle luminous tether toward the O+B core when hovered
        if (isHovered) {
          ctx.save();
          const tetherGrad = ctx.createLinearGradient(coreX, coreY, sx, sy);
          tetherGrad.addColorStop(0, `rgba(${rgb}, 0.08)`);
          tetherGrad.addColorStop(1, `rgba(${rgb}, 0.48)`);
          ctx.strokeStyle = tetherGrad;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([3, 4]);
          ctx.beginPath();
          ctx.moveTo(coreX, coreY);
          ctx.lineTo(sx, sy);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }

        // Draw delicate radial constellation spokes + micro-stars around each mark
        const spokes = CLUSTER_SPOKE_MAP[entity.id];
        ctx.save();
        ctx.translate(sx, sy);

        const auraR = (isHovered ? 48 : 30) * pScale;
        const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, auraR);
        aura.addColorStop(
          0,
          `rgba(${rgb}, ${isHovered ? 0.26 : 0.13 * pAlpha})`
        );
        aura.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(0, 0, auraR, 0, Math.PI * 2);
        ctx.fill();

        for (let i = 0; i < spokes.length; i++) {
          const spk = spokes[i];
          const spokeAngle = spk.angle + simTime * (entity.speed * 0.35);
          const dist = spk.dist * pScale * (isHovered ? 1.22 : 1);
          const tx = Math.cos(spokeAngle) * dist;
          const ty = Math.sin(spokeAngle) * dist;

          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(tx, ty);
          ctx.strokeStyle = isDark
            ? `rgba(148, 163, 184, ${spk.alpha * pAlpha * 0.48})`
            : `rgba(100, 116, 139, ${spk.alpha * pAlpha * 0.42})`;
          ctx.lineWidth = 0.65;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(tx, ty, spk.size * pScale, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${rgb}, ${Math.min(
            0.92,
            spk.alpha * pAlpha * (isHovered ? 1.55 : 1.08)
          )})`;
          ctx.fill();

          if (spk.hasRing) {
            ctx.beginPath();
            ctx.arc(tx, ty, (spk.size + 2.4) * pScale, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${rgb}, ${spk.alpha * pAlpha * 0.42})`;
            ctx.lineWidth = 0.65;
            ctx.stroke();
          }
        }
        ctx.restore();

        // Sync GPU transform on the mark-only frosted medallion
        const btn = nodeRefs.current[entity.id];
        if (btn) {
          const leftFade =
            isWide && sx < width * 0.38
              ? Math.max(0.2, (sx - width * 0.16) / (width * 0.22))
              : 1;
          const finalScale = isHovered ? Math.max(1.18, pScale * 1.18) : pScale;
          const finalOpacity = isHovered ? 1 : pAlpha * leftFade;
          btn.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${finalScale.toFixed(3)})`;
          btn.style.opacity = finalOpacity.toFixed(3);
          btn.style.zIndex = isHovered
            ? "35"
            : String(Math.round(12 + (depth + 1) * 10));
        }
      });

      // -----------------------------------------------------------------------
      // 3. Position the Center O+B Frosted-Glass Mark & Update World-Space Beam!
      // -----------------------------------------------------------------------
      if (coreRef.current) {
        const coreScale = isWide ? 1 : 0.84;
        coreRef.current.style.transform = `translate3d(${coreX.toFixed(2)}px, ${coreY.toFixed(2)}px, 0) translate(-50%, -50%) scale(${coreScale}) perspective(760px) rotateX(${sp.tiltX.toFixed(2)}deg) rotateY(${sp.tiltY.toFixed(2)}deg)`;

        // Compute fixed world-space beam position inside the O+B emblem's 110x88 local SVG space!
        // As coreX moves +dx right, the stationary world beam shifts -dx left on the glass surface!
        const renderedW = 158 * coreScale;
        const renderedH = 126 * coreScale;
        const deltaWorldX = coreX - beamWorldX;
        const deltaWorldY = coreY - beamWorldY;

        const svgBeamX = 55 - (deltaWorldX / renderedW) * 110;
        const svgBeamY = 44 - (deltaWorldY / renderedH) * 88;
        const beamTransform = `translate(${svgBeamX.toFixed(2)}, ${svgBeamY.toFixed(2)}) rotate(-28)`;

        if (beamGroupRef.current) {
          beamGroupRef.current.setAttribute("transform", beamTransform);
        }
        if (rimBeamGroupRef.current) {
          rimBeamGroupRef.current.setAttribute("transform", beamTransform);
        }
      }

      ctx.restore();
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [pointerRef]);

  const inspectedEntity = useMemo(() => {
    if (!hoveredId) return null;
    return ORBIT_ENTITIES.find((e) => e.id === hoveredId) ?? null;
  }, [hoveredId]);

  const inspectedProvider = useMemo(() => {
    if (!inspectedEntity?.providerSlug) return null;
    return (
      RELAY_PROVIDERS.find((p) => p.slug === inspectedEntity.providerSlug) ??
      null
    );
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

  const activeModelMeta = MODEL_MAP[selectedModel];
  const showHud = Boolean(inspectedEntity || coreHovered);

  return (
    <div
      ref={containerRef}
      className="relative h-[370px] w-full overflow-hidden lg:absolute lg:inset-0 lg:h-full"
    >
      {/* Cool laboratory refraction clouds (slate-sky, glacial cyan, soft emerald — zero purple) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute top-[8%] left-[58%] h-[350px] w-[350px] -translate-x-1/2 rounded-full bg-sky-300/20 dark:bg-sky-500/14 blur-3xl" />
        <div className="absolute top-[36%] left-[75%] h-[290px] w-[290px] -translate-x-1/2 rounded-full bg-slate-300/28 dark:bg-slate-600/16 blur-3xl" />
        <div className="absolute bottom-[-20px] left-[63%] h-[230px] w-[230px] -translate-x-1/2 rounded-full bg-emerald-300/14 dark:bg-emerald-500/10 blur-3xl" />
      </div>

      {/* Full-bleed 3D Orbital Galaxy Canvas */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
      />

      {/* Interactive Mark-Only 3D Frosted-Glass Nodes (ZERO text on stage!) */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        {/* Centerpiece: Freestanding Sculpted O+B Frosted-Glass OfficialBench Mark */}
        <FrostedOfficialBenchCore
          ref={coreRef}
          beamGroupRef={beamGroupRef}
          rimBeamGroupRef={rimBeamGroupRef}
          onMouseEnter={() => setCoreHovered(true)}
          onMouseLeave={() => setCoreHovered(false)}
          onFocus={() => setCoreHovered(true)}
          onBlur={() => setCoreHovered(false)}
          onClick={() => router.push("/providers/official-direct")}
        />

        {/* 15 Orbiting Mark-Only Medallions (Custom geometric glyphs, zero text labels) */}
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
              aria-label={entity.label}
              data-active={isSelectedModel || isHovered}
              onMouseEnter={() => setHoveredId(entity.id)}
              onMouseLeave={() =>
                setHoveredId((prev) => (prev === entity.id ? null : prev))
              }
              onFocus={() => setHoveredId(entity.id)}
              onBlur={() =>
                setHoveredId((prev) => (prev === entity.id ? null : prev))
              }
              onClick={() => handleNodeClick(entity)}
              className={cn(
                "galaxy-mark-medallion pointer-events-auto absolute top-0 left-0 flex h-[32px] w-[32px] items-center justify-center transition-[border-color,background-color,box-shadow] duration-150 cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50",
                entity.kind === "model" ? "rounded-full" : "rounded-[10px]",
                entity.tone === "slate" && "text-slate-800 dark:text-slate-200",
                entity.tone === "sky" && "text-sky-700 dark:text-sky-300",
                entity.tone === "emerald" &&
                  "text-emerald-700 dark:text-emerald-300",
                entity.tone === "amber" && "text-amber-700 dark:text-amber-300",
                entity.tone === "rose" &&
                  "text-rose-600 border-rose-300/80 dark:text-rose-400 dark:border-rose-500/40"
              )}
            >
              <StationGlyph id={entity.id} />
            </button>
          );
        })}
      </div>

      {/* Lightweight Frosted-Glass Detail Card (ONLY visible on hover/focus — hidden at rest, all text >= 13px) */}
      <div
        aria-live="polite"
        className={cn(
          "pointer-events-none absolute right-6 bottom-5 z-30 hidden sm:block transition-[opacity,transform] duration-200 ease-out",
          showHud ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2"
        )}
      >
        {coreHovered ? (
          <div className="constellation-popover w-[280px] rounded-2xl p-3.5 text-[13.5px] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                <OfficialBenchMark className="h-[16px] w-[16px]" />
                <span>Official Direct</span>
              </span>
              <span className="font-mono text-[13px] font-semibold tabular-nums text-sky-700 dark:text-sky-300">
                100.0% 基线
              </span>
            </div>
            <div className="font-mono text-[13px] tabular-nums text-slate-600 dark:text-slate-400">
              {activeModelMeta.shortName} · TTFT {activeModelMeta.officialTtftMs}ms · ¥
              {activeModelMeta.officialBlendedRmbPer1M.toFixed(1)}/1M
            </div>
          </div>
        ) : inspectedProvider && inspectedEntity ? (
          <div className="constellation-popover w-[292px] rounded-2xl p-3.5 text-[13.5px] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={cn(
                    "flex h-6 w-6 items-center justify-center rounded-md bg-slate-900/5 dark:bg-white/10 shrink-0",
                    inspectedEntity.tone === "rose" &&
                      "text-rose-600 dark:text-rose-400",
                    inspectedEntity.tone === "amber" &&
                      "text-amber-700 dark:text-amber-300",
                    inspectedEntity.tone === "emerald" &&
                      "text-emerald-700 dark:text-emerald-300",
                    inspectedEntity.tone === "sky" &&
                      "text-sky-700 dark:text-sky-300"
                  )}
                >
                  <StationGlyph id={inspectedEntity.id} />
                </span>
                <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {inspectedProvider.name}
                </span>
                <span className="text-[13px] text-slate-500 dark:text-slate-400 shrink-0">
                  {inspectedProvider.channelLabel}
                </span>
              </div>
              <span className="font-mono text-[14px] font-bold tabular-nums text-slate-900 dark:text-white">
                {inspectedProvider.overallScore.toFixed(1)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2 font-mono text-[13px] tabular-nums text-slate-700 dark:border-slate-700/60 dark:text-slate-300">
              <span>
                保真{" "}
                <strong
                  className={cn(
                    "font-semibold",
                    inspectedProvider.models[selectedModel].fidelityScore < 94
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-slate-950 dark:text-white"
                  )}
                >
                  {inspectedProvider.models[selectedModel].fidelityScore.toFixed(1)}%
                </strong>
              </span>
              <span>
                TTFT{" "}
                <strong className="font-semibold text-slate-950 dark:text-white">
                  {inspectedProvider.models[selectedModel].ttftP50Ms}ms
                </strong>
              </span>
              <span>
                ¥
                <strong className="font-semibold text-slate-950 dark:text-white">
                  {inspectedProvider.models[selectedModel].effectivePriceRmbPer1M.toFixed(1)}
                </strong>
                /1M
              </span>
            </div>

            <div className="flex items-center justify-between text-[13px] text-slate-600 dark:text-slate-400">
              <span className="truncate">{inspectedProvider.shortTag}</span>
              <span className="inline-flex items-center gap-0.5 font-medium text-sky-700 dark:text-sky-300 shrink-0">
                <span>详测</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </span>
            </div>
          </div>
        ) : inspectedModel && inspectedEntity ? (
          <div className="constellation-popover w-[288px] rounded-2xl p-3.5 text-[13.5px] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/5 text-sky-700 dark:bg-white/10 dark:text-sky-300">
                  <StationGlyph id={inspectedEntity.id} />
                </span>
                <span>{inspectedModel.name}</span>
              </span>
              <span className="font-mono text-[13px] tabular-nums text-slate-500 dark:text-slate-400">
                {inspectedModel.contextWindow}
              </span>
            </div>

            <div className="flex items-center justify-between border-t border-slate-200/70 pt-2 font-mono text-[13px] tabular-nums text-slate-700 dark:border-slate-700/60 dark:text-slate-300">
              <span>TTFT {inspectedModel.officialTtftMs}ms</span>
              <span>{inspectedModel.officialTps} tok/s</span>
              <span>¥{inspectedModel.officialBlendedRmbPer1M.toFixed(1)}/1M</span>
            </div>
          </div>
        ) : null}
      </div>

      {/* Soft atmospheric bottom fade directly into the content below */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-background to-transparent z-10" />
    </div>
  );
}
