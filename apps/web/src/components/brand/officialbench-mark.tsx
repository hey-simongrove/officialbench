"use client";

import React, { forwardRef } from "react";
import { cn } from "@ob/contracts/utils";

/**
 * Concentric-Interlocked OfficialBench 'O + B' Geometric Emblem (viewBox: 0 0 110 88)
 *
 * - Left 'O': Complete, unbroken Bauhaus geometric ring (cx=38, cy=44, R_outer=32, R_inner=16)
 *   — 100% unmistakable 'O', never an open 'C'.
 * - Right 'B': Bold twin-chamber geometric 'B' whose inner left contour cradles the 'O'
 *   concentrically at R=37.5 (a razor-uniform 5.5-unit curved benchmark calibration gap),
 *   fusing 'O' and 'B' into a single official emblem (not two separate typed letters).
 */
export const OB_EMBLEM_PATH = [
  // Complete closed 'O' outer circle (clockwise) + inner aperture (counter-clockwise)
  "M 38 12 A 32 32 0 1 1 38 76 A 32 32 0 1 1 38 12 Z",
  "M 38 28 A 16 16 0 1 0 38 60 A 16 16 0 1 0 38 28 Z",
  // Concentric-cradling 'B' outer silhouette (clockwise)
  "M 57.55 12 L 87.5 12 A 16.5 16.5 0 0 1 93.16 44 A 16.5 16.5 0 0 1 87.5 76 L 57.55 76 A 37.5 37.5 0 0 0 57.55 12 Z",
  // 'B' upper D-aperture (counter-clockwise)
  "M 81.5 22.5 L 81.5 34.5 L 87.5 34.5 A 6 6 0 0 0 87.5 22.5 Z",
  // 'B' lower D-aperture (counter-clockwise)
  "M 81.5 53.5 L 81.5 65.5 L 87.5 65.5 A 6 6 0 0 0 87.5 53.5 Z",
].join(" ");

/**
 * Normalized objectBoundingBox path (0..1) of the exact same 110x88 O+B emblem
 * so CSS `clip-path: url(#...)` clips real `backdrop-filter` strictly to the glass body
 * while keeping the inner apertures and concentric calibration gap crystal-clear!
 */
const OB_NORMALIZED_CLIP_PATH = [
  "M 0.3455 0.1364 A 0.2909 0.3636 0 1 1 0.3455 0.8636 A 0.2909 0.3636 0 1 1 0.3455 0.1364 Z",
  "M 0.3455 0.3182 A 0.1455 0.1818 0 1 0 0.3455 0.6818 A 0.1455 0.1818 0 1 0 0.3455 0.3182 Z",
  "M 0.5232 0.1364 L 0.7955 0.1364 A 0.15 0.1875 0 0 1 0.8469 0.5 A 0.15 0.1875 0 0 1 0.7955 0.8636 L 0.5232 0.8636 A 0.3409 0.4261 0 0 0 0.5232 0.1364 Z",
  "M 0.7409 0.2557 L 0.7409 0.392 L 0.7955 0.392 A 0.0545 0.0682 0 0 0 0.7955 0.2557 Z",
  "M 0.7409 0.608 L 0.7409 0.7443 L 0.7955 0.7443 A 0.0545 0.0682 0 0 0 0.7955 0.608 Z",
].join(" ");

interface OfficialBenchMarkProps {
  className?: string;
}

const OB_TILE_MARK_PATH =
  "M 36.000 0.000 A 36.000 36.000 0 0 0 36.000 72.000 L 105.688 72.000 A 12.312 12.312 0 0 0 105.688 41.220 L 105.688 30.780 A 12.312 12.312 0 0 0 105.688 0.000 L 36.000 0.000 Z M 36.000 14.500 A 21.500 21.500 0 1 0 36.000 57.500 A 21.500 21.500 0 1 0 36.000 14.500 Z M 75.582 14.500 L 93.488 14.500 A 8.140 8.140 0 0 1 93.488 30.780 L 75.582 30.780 A 3.582 3.582 0 0 1 72.000 27.198 V 18.082 A 3.582 3.582 0 0 1 75.582 14.500 Z M 75.582 41.220 L 93.488 41.220 A 8.140 8.140 0 0 1 93.488 57.500 L 75.582 57.500 A 3.582 3.582 0 0 1 72.000 53.918 V 44.802 A 3.582 3.582 0 0 1 75.582 41.220 Z";

/**
 * Clean solid geometric OfficialBench emblem for Navbar / compact UI contexts.
 */
export function OfficialBenchMark({ className }: OfficialBenchMarkProps) {
  return (
    <svg
      viewBox="0 0 128 128"
      fill="none"
      aria-hidden="true"
      className={cn("inline-block shrink-0", className)}
    >
      <rect width="128" height="128" rx="28" fill="#070C0D" />
      <g
        fill="#F3F0E4"
        fillRule="evenodd"
        transform="translate(16.000 34.712) scale(0.81356)"
      >
        <path d={OB_TILE_MARK_PATH} />
      </g>
    </svg>
  );
}

interface FrostedOfficialBenchCoreProps {
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onFocus: () => void;
  onBlur: () => void;
  onClick: () => void;
  beamGroupRef: React.RefObject<SVGGElement | null>;
  rimBeamGroupRef: React.RefObject<SVGGElement | null>;
}

/**
 * Freestanding 3D Sculpted Frosted-Glass OfficialBench O+B Emblem Centerpiece:
 * - Interlocked O+B geometric silhouette (158x126px) — zero card box, zero text.
 * - Real browser `backdrop-filter: blur(16px) saturate(190%)` clipped strictly to the
 *   hollow O+B emblem via normalized SVG `<clipPath>`.
 * - Extruded 3D optical slab thickness + machined inner/outer crystal bevels.
 * - World-space FIXED collimated light beam: counter-translates in rAF as the emblem
 *   follows the cursor so the reflection visibly glides across the glass surface!
 */
export const FrostedOfficialBenchCore = forwardRef<
  HTMLButtonElement,
  FrostedOfficialBenchCoreProps
>(function FrostedOfficialBenchCore(
  {
    onMouseEnter,
    onMouseLeave,
    onFocus,
    onBlur,
    onClick,
    beamGroupRef,
    rimBeamGroupRef,
  },
  ref
) {
  return (
    <button
      ref={ref}
      type="button"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onFocus={onFocus}
      onBlur={onBlur}
      onClick={onClick}
      aria-label="OfficialBench 官方直连 100% 基准核心"
      className="group pointer-events-auto absolute top-0 left-0 z-25 h-[126px] w-[158px] cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50 rounded-2xl"
    >
      {/* Hidden normalized clipPath definition for real backdrop-filter strictly inside O+B */}
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <defs>
          <clipPath
            id="ob-frosted-backdrop-clip"
            clipPathUnits="objectBoundingBox"
          >
            <path d={OB_NORMALIZED_CLIP_PATH} clipRule="evenodd" />
          </clipPath>
        </defs>
      </svg>

      {/* Soft architectural ground elevation shadow cast by the floating glass emblem */}
      <svg
        viewBox="0 0 110 88"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full translate-y-[7px] scale-[0.99] opacity-55 blur-[7px] dark:opacity-80"
      >
        <path
          d={OB_EMBLEM_PATH}
          fill="rgba(15, 23, 42, 0.34)"
          fillRule="evenodd"
        />
      </svg>

      {/* Layer 1: Real CSS backdrop-filter clipped strictly to the hollow O+B emblem */}
      <div
        aria-hidden="true"
        className="ob-frosted-backdrop pointer-events-none absolute inset-0"
        style={{
          clipPath: "url(#ob-frosted-backdrop-clip)",
          WebkitClipPath: "url(#ob-frosted-backdrop-clip)",
        }}
      />

      {/* Layer 2: 3D Extruded Glass Depth + World-Space Fixed Light Beam + Machined Bevels */}
      <svg
        viewBox="0 0 110 88"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      >
        <defs>
          <mask id="ob-body-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="110" height="88">
            <rect width="110" height="88" fill="black" />
            <path d={OB_EMBLEM_PATH} fill="white" fillRule="evenodd" />
          </mask>

          <mask id="ob-rim-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="110" height="88">
            <rect width="110" height="88" fill="black" />
            <path
              d={OB_EMBLEM_PATH}
              stroke="white"
              strokeWidth="2.5"
              fill="none"
            />
          </mask>

          {/* Translucent cool optical crown-glass base body gradient */}
          <linearGradient id="ob-glass-tint" x1="8" y1="8" x2="104" y2="82" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.64" />
            <stop offset="46%" stopColor="#E2E8F0" stopOpacity="0.34" />
            <stop offset="78%" stopColor="#BAE6FD" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#94A3B8" stopOpacity="0.46" />
          </linearGradient>

          {/* 3D extruded side-wall bevel gradient (cool architectural steel-slate) */}
          <linearGradient id="ob-extrude-wall" x1="10" y1="10" x2="102" y2="82" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#64748B" stopOpacity="0.34" />
            <stop offset="55%" stopColor="#334155" stopOpacity="0.48" />
            <stop offset="100%" stopColor="#0F172A" stopOpacity="0.56" />
          </linearGradient>

          {/* Bevel rim stroke gradient */}
          <linearGradient id="ob-rim-bevel" x1="8" y1="10" x2="104" y2="78" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
            <stop offset="42%" stopColor="#F1F5F9" stopOpacity="0.72" />
            <stop offset="75%" stopColor="#38BDF8" stopOpacity="0.46" />
            <stop offset="100%" stopColor="#334155" stopOpacity="0.6" />
          </linearGradient>

          {/* FIXED WORLD-SPACE COLLIMATED LIGHT BEAM */}
          <linearGradient id="ob-fixed-beam-body" x1="-28" y1="0" x2="42" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="22%" stopColor="#E0F2FE" stopOpacity="0.24" />
            <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.88" />
            <stop offset="54%" stopColor="#FFFFFF" stopOpacity="0.95" />
            <stop offset="70%" stopColor="#BAE6FD" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>

          {/* Crisp rim glare where the fixed beam strikes beveled glass edges */}
          <linearGradient id="ob-fixed-beam-rim" x1="-22" y1="0" x2="34" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="38%" stopColor="#7DD3FC" stopOpacity="0.78" />
            <stop offset="50%" stopColor="#FFFFFF" stopOpacity="1" />
            <stop offset="64%" stopColor="#E0F2FE" stopOpacity="0.82" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* 3D Extruded Back Crystal Thickness Wall */}
        <g transform="translate(2.3, 3.8)">
          <path
            d={OB_EMBLEM_PATH}
            fill="url(#ob-extrude-wall)"
            fillRule="evenodd"
          />
        </g>

        {/* Front Frosted Glass Body Tint */}
        <path
          d={OB_EMBLEM_PATH}
          fill="url(#ob-glass-tint)"
          fillRule="evenodd"
        />

        {/* WORLD-SPACE FIXED LIGHT BEAM REFLECTION ACROSS GLASS BODY */}
        <g mask="url(#ob-body-mask)">
          <g ref={beamGroupRef} transform="translate(52, 44) rotate(-28)">
            <rect
              x="-28"
              y="-110"
              width="70"
              height="220"
              fill="url(#ob-fixed-beam-body)"
            />
            <rect
              x="21"
              y="-110"
              width="4.5"
              height="220"
              fill="#FFFFFF"
              fillOpacity="0.54"
            />
          </g>
        </g>

        {/* Ambient Machined Bevel Rim around all outer & inner edges of O and B */}
        <path
          d={OB_EMBLEM_PATH}
          stroke="url(#ob-rim-bevel)"
          strokeWidth="1.4"
          fill="none"
        />

        {/* WORLD-SPACE FIXED BEAM RIM SPECULAR HOTSPOT */}
        <g mask="url(#ob-rim-mask)">
          <g ref={rimBeamGroupRef} transform="translate(52, 44) rotate(-28)">
            <rect
              x="-22"
              y="-110"
              width="56"
              height="220"
              fill="url(#ob-fixed-beam-rim)"
            />
          </g>
        </g>
      </svg>
    </button>
  );
});
