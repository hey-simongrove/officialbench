"use client";

import React, { useEffect, useState } from "react";

interface MorphingHeadlineProps {
  headlines: readonly { prefix: string; suffix: string }[];
  intervalMs?: number;
  stacked?: boolean;
  className: string;
}

export function MorphingHeadline({
  headlines,
  intervalMs = 2600,
  stacked = false,
  className,
}: MorphingHeadlineProps) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [exitingIdx, setExitingIdx] = useState<number | null>(null);
  const [entered, setEntered] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (reducedMotion || headlines.length <= 1) {
      if (reducedMotion) setActiveIdx(0);
      setEntered(true);
      setExitingIdx(null);
      return;
    }

    const cycleTimer = window.setTimeout(() => {
      setExitingIdx(activeIdx);
      setEntered(false);
      setActiveIdx((activeIdx + 1) % headlines.length);
    }, intervalMs + 660);
    return () => window.clearTimeout(cycleTimer);
  }, [activeIdx, headlines.length, intervalMs, reducedMotion]);

  useEffect(() => {
    if (exitingIdx === null || reducedMotion) return;
    // Paint the incoming blurred glyphs before transitioning them to sharp.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setEntered(true));
    });
    const clearExit = window.setTimeout(() => setExitingIdx(null), 900);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(clearExit);
    };
  }, [exitingIdx, reducedMotion]);

  // Keep each prefix with its own suffix while the two lines overlap.
  function renderHeadline(index: number, exiting: boolean) {
    const { prefix, suffix } = headlines[index];
    const hidden = exiting ? entered : !entered;
    const offset = exiting
      ? "translate3d(0, -0.46em, 0) scale(0.96)"
      : "translate3d(0, 0.5em, 0) scale(0.94)";
    const chars = (text: string) =>
      Array.from(text, (ch, i) => (
        <span
          key={i}
          className="inline-block"
          style={{
            opacity: hidden ? 0 : 1,
            transform: hidden ? offset : "none",
            filter: hidden ? "blur(8px)" : "none",
            transitionProperty: "opacity, transform, filter",
            transitionDuration: exiting ? "0.38s, 0.62s, 0.3s" : "0.5s, 0.72s, 0.45s",
            transitionTimingFunction: exiting
              ? "cubic-bezier(0.4, 0, 0.3, 1)"
              : "cubic-bezier(0.4, 0, 0.3, 1), cubic-bezier(0.5, 0, 0.3, 1.4), cubic-bezier(0.4, 0, 0.3, 1)",
            transitionDelay: `${exiting ? i * 34 : 60 + i * 30}ms`,
          }}
        >
          {ch === " " ? "\u00A0" : ch}
        </span>
      ));

    return (
      <span
        key={`${index}-${exiting}`}
        aria-hidden
        className={exiting ? "pointer-events-none absolute left-0 top-0" : "block"}
      >
        <span className={stacked ? "block" : "block lg:inline-block"}>{chars(prefix)}</span>
        <span className="inline-block">{chars(suffix)}</span>
      </span>
    );
  }

  const { prefix, suffix } = headlines[activeIdx];
  return (
    <h1 className={className} aria-label={prefix + (stacked ? " " : "") + suffix}>
      {exitingIdx !== null && !reducedMotion && renderHeadline(exitingIdx, true)}
      {renderHeadline(activeIdx, false)}
    </h1>
  );
}
