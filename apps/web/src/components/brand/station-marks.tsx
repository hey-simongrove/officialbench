"use client";

import React from "react";

/**
 * Original geometric marks for models and relay stations.
 * - Zero <text> elements, zero letters/words on stage, zero third-party trademark assets.
 * - Crisp 18x18 geometric vector glyphs distinguishable at a glance inside frosted medallions.
 */
export function StationGlyph({ id }: { id: string }) {
  switch (id) {
    // ---------------- 5 FLAGSHIP MODELS (Inner Ring 0) ----------------
    case "m-opus":
      // Concentric diamond-compass emblem
      return (
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
          <path
            d="M10 2.4L17.6 10L10 17.6L2.4 10L10 2.4Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path d="M10 6.5L13.5 10L10 13.5L6.5 10L10 6.5Z" fill="currentColor" />
        </svg>
      );

    case "m-fable":
      // Radial 8-spoke precision burst
      return (
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
          <path
            d="M10 2.5V17.5M2.5 10H17.5M4.7 4.7L15.3 15.3M15.3 4.7L4.7 15.3"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <circle cx="10" cy="10" r="2.2" fill="currentColor" />
        </svg>
      );

    case "m-sol":
      // Interlocked hexagonal aperture prism
      return (
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
          <polygon
            points="10,2.4 16.6,6.2 16.6,13.8 10,17.6 3.4,13.8 3.4,6.2"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <circle cx="10" cy="10" r="2.6" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      );

    case "m-astra":
      // Precision 4-node orbital lattice
      return (
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
          <rect
            x="4.5"
            y="4.5"
            width="11"
            height="11"
            rx="2.5"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <circle cx="4.5" cy="4.5" r="1.7" fill="currentColor" />
          <circle cx="15.5" cy="4.5" r="1.7" fill="currentColor" />
          <circle cx="15.5" cy="15.5" r="1.7" fill="currentColor" />
          <circle cx="4.5" cy="15.5" r="1.7" fill="currentColor" />
        </svg>
      );

    case "m-neon":
      // Concave 4-point celestial star + twin micro-spark
      return (
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
          <path
            d="M9.5 2.5C9.8 6.6 12.4 9.2 16.5 9.5C12.4 9.8 9.8 12.4 9.5 16.5C9.2 12.4 6.6 9.8 2.5 9.5C6.6 9.2 9.2 6.6 9.5 2.5Z"
            fill="currentColor"
          />
          <circle cx="15.8" cy="4.4" r="1.4" fill="currentColor" />
        </svg>
      );

    // ---------------- 10 RELAY PROVIDERS (Ring 1 & Ring 2) ----------------
    case "p-dmxapi":
      // Faceted twin-chevron optical prism mark
      return (
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
          <path
            d="M4.2 4.5L10.5 10L4.2 15.5M10.2 4.5L16.5 10L10.2 15.5"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "p-foxcode":
      // Geometric twin-peak crest mark
      return (
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
          <path
            d="M3.5 15.5L5.2 4.5L10 9.2L14.8 4.5L16.5 15.5L10 13L3.5 15.5Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "p-openrouter":
      // Bifurcated dual-stream routing fork
      return (
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
          <path
            d="M3.5 10H8.5L12.5 5.5H16.5M8.5 10L12.5 14.5H16.5"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="15.8" cy="5.5" r="1.5" fill="currentColor" />
          <circle cx="15.8" cy="14.5" r="1.5" fill="currentColor" />
        </svg>
      );

    case "p-aihubmix":
      // Tri-node delta hub
      return (
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
          <path
            d="M10 3.8L16 14.8H4L10 3.8Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <circle cx="10" cy="4" r="1.8" fill="currentColor" />
          <circle cx="15.8" cy="14.6" r="1.8" fill="currentColor" />
          <circle cx="4.2" cy="14.6" r="1.8" fill="currentColor" />
        </svg>
      );

    case "p-poloapi":
      // Concentric dual-arc radar mark
      return (
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
          <circle cx="10" cy="10" r="2.4" fill="currentColor" />
          <path
            d="M5.2 6.2A6.2 6.2 0 0 1 14.8 6.2M14.8 13.8A6.2 6.2 0 0 1 5.2 13.8"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
          />
        </svg>
      );

    case "p-packyapi":
      // Isometric 3D facet cube
      return (
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
          <path
            d="M10 2.8L16.4 6.5V13.5L10 17.2L3.6 13.5V6.5L10 2.8Z"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path
            d="M3.8 6.6L10 10.2L16.2 6.6M10 10.2V17"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
          />
        </svg>
      );

    case "p-vectra":
      // Precision dual-wing vector emblem
      return (
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
          <path
            d="M3.5 4.8L10 16L16.5 4.8"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M7 4.8L10 10.2L13 4.8"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "p-deeproute":
      // Fractured / deflected prism step (anomaly signal)
      return (
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
          <path
            d="M3.5 6.5L8.5 6.5L11.5 13.5H16.5"
            stroke="currentColor"
            strokeWidth="1.95"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="15.8" cy="6.2" r="1.8" fill="currentColor" />
        </svg>
      );

    case "p-nebula":
      // Crossed elliptical nebula rings
      return (
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
          <ellipse
            cx="10"
            cy="10"
            rx="6.8"
            ry="3.1"
            transform="rotate(-32 10 10)"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <ellipse
            cx="10"
            cy="10"
            rx="6.8"
            ry="3.1"
            transform="rotate(32 10 10)"
            stroke="currentColor"
            strokeWidth="1.65"
          />
        </svg>
      );

    case "p-silicon":
    default:
      // Offset twin-layer wafer tiles
      return (
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
          <rect
            x="3.8"
            y="3.8"
            width="7.8"
            height="7.8"
            rx="1.8"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <rect
            x="8.4"
            y="8.4"
            width="7.8"
            height="7.8"
            rx="1.8"
            stroke="currentColor"
            strokeWidth="1.75"
          />
        </svg>
      );
  }
}
