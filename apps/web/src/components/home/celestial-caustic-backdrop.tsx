"use client";

import React, { useEffect, useRef } from "react";

interface DustMote {
  nx: number; // normalized 0..1
  ny: number; // normalized 0..1
  depth: number; // 0.3..1.0 parallax factor
  radius: number;
  phase: number;
  isCyan: boolean;
}

interface TrailNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

/**
 * Brand-new light-mode mouse-reactive backdrop:
 * "Celestial Meridian Contour & Optical Loupe Caustic Field"
 *
 * Completely distinct from square spring-mesh grids and Chatterfly's ElasticMesh:
 * 1. Sweeping wide-radius celestial altitude/latitude iso-arcs anchored to the
 *    observatory stage on the right, paired with a single hairline celestial horizon.
 * 2. Desktop `pointer: fine` optical gravitational loupe: moving the cursor
 *    smoothly refracts nearby celestial arcs radially (like passing a crown-glass
 *    lens over an archival astronomical chart) while cursor velocity paints a
 *    subtle dual-tone cool-cyan / indigo chromatic caustic ribbon and parallax dust.
 * 3. Fixed undistorted bottom mask cleanly dissolves into `var(--background)`
 *    across the top edge of the leaderboard.
 * 4. Static single-frame render on touch devices or `prefers-reduced-motion: reduce`.
 */
export function CelestialCausticBackdrop() {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const finePointer = window.matchMedia("(pointer: fine)").matches;

    let width = host.clientWidth;
    let height = host.clientHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Deterministic archival starlight dust motes (SSR-safe, seeded inside effect)
    const motes: DustMote[] = [];
    let seed = 42071;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 52; i++) {
      motes.push({
        nx: rand(),
        ny: rand() * 0.84,
        depth: 0.28 + rand() * 0.72,
        radius: 0.7 + rand() * 1.25,
        phase: rand() * Math.PI * 2,
        isCyan: rand() > 0.58,
      });
    }

    // Pointer physics state (smooth inertial loupe + velocity caustic trail)
    const pointer = {
      active: false,
      tx: width * 0.62,
      ty: height * 0.38,
      x: width * 0.62,
      y: height * 0.38,
      vx: 0,
      vy: 0,
      speed: 0,
      presence: 0,
    };

    const trail: TrailNode[] = [];

    const resize = () => {
      width = host.clientWidth;
      height = host.clientHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();

    const ro = new ResizeObserver(() => {
      resize();
      if (reducedMotion || !finePointer) {
        drawFrame(0);
      }
    });
    ro.observe(host);

    const onPointerMove = (e: PointerEvent) => {
      if (!finePointer || reducedMotion) return;
      const rect = host.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (y >= -60 && y <= rect.height + 60) {
        pointer.active = true;
        pointer.tx = x;
        pointer.ty = y;
      } else {
        pointer.active = false;
      }
    };

    const onPointerLeave = () => {
      pointer.active = false;
    };

    if (finePointer && !reducedMotion) {
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      document.addEventListener("mouseleave", onPointerLeave);
    }

    const isDarkMode = () =>
      document.documentElement.classList.contains("dark");

    /**
     * Optical gravitational loupe deflection:
     * Smooth radial magnification/refraction near the pointer with zero jitter.
     */
    const warpPoint = (
      x: number,
      y: number,
      px: number,
      py: number,
      strength: number
    ): [number, number] => {
      if (strength < 0.002) return [x, y];
      const dx = x - px;
      const dy = y - py;
      const distSq = dx * dx + dy * dy;
      const radius = 250;
      const rSq = radius * radius;
      if (distSq > rSq || distSq < 0.001) return [x, y];

      const dist = Math.sqrt(distSq);
      const t = 1 - dist / radius;
      // Smooth bell-shaped optical refraction envelope (zero at center, peak at mid-radius)
      const lens = Math.sin(t * Math.PI) * t * 22 * strength;
      const nx = dx / dist;
      const ny = dy / dist;

      // Subtle tangential swirl coupled to cursor velocity for fluid optical feel
      const swirlX = pointer.vx * 0.22 * t * t * strength;
      const swirlY = pointer.vy * 0.22 * t * t * strength;

      return [x + nx * lens + swirlX, y + ny * lens + swirlY];
    };

    const drawFrame = (timeMs: number) => {
      const dark = isDarkMode();
      const t = timeMs * 0.001;

      ctx.clearRect(0, 0, width, height);

      // Update inertial loupe kinematics
      const prevX = pointer.x;
      const prevY = pointer.y;
      pointer.x += (pointer.tx - pointer.x) * 0.14;
      pointer.y += (pointer.ty - pointer.y) * 0.14;
      pointer.vx = pointer.x - prevX;
      pointer.vy = pointer.y - prevY;
      const instSpeed = Math.hypot(pointer.vx, pointer.vy);
      pointer.speed = pointer.speed * 0.86 + instSpeed * 0.14;

      const targetPresence = pointer.active ? 1 : 0;
      pointer.presence += (targetPresence - pointer.presence) * 0.08;

      if (pointer.active && instSpeed > 1.2 && !reducedMotion) {
        trail.push({
          x: pointer.x,
          y: pointer.y,
          vx: pointer.vx,
          vy: pointer.vy,
          life: 1,
        });
        if (trail.length > 18) trail.shift();
      }
      for (let i = trail.length - 1; i >= 0; i--) {
        trail[i].life -= 0.045;
        if (trail[i].life <= 0) trail.splice(i, 1);
      }

      // Anchor point of the celestial coordinate system (aligned with right 3D stage)
      const isDesktop = width >= 1024;
      const anchorX = isDesktop ? width * 0.72 : width * 0.5;
      const anchorY = isDesktop ? Math.min(height * 0.36, 250) : 230;

      // 1. Whisper-quiet cool archival atmospheric tint (never a loud nebula)
      const ambGrad = ctx.createRadialGradient(
        anchorX,
        anchorY,
        24,
        anchorX,
        anchorY,
        Math.max(width * 0.62, 540)
      );
      if (dark) {
        ambGrad.addColorStop(0, "rgba(56, 189, 248, 0.035)");
        ambGrad.addColorStop(0.5, "rgba(79, 70, 229, 0.02)");
        ambGrad.addColorStop(1, "rgba(9, 11, 16, 0)");
      } else {
        ambGrad.addColorStop(0, "rgba(186, 230, 253, 0.11)");
        ambGrad.addColorStop(0.45, "rgba(226, 232, 240, 0.1)");
        ambGrad.addColorStop(1, "rgba(248, 250, 252, 0)");
      }
      ctx.fillStyle = ambGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Velocity-weighted optical caustic bloom + chromatic dispersion trail
      const loupeStrength = pointer.presence * (0.72 + Math.min(pointer.speed / 24, 0.85));

      if (pointer.presence > 0.01 && finePointer && !reducedMotion) {
        const speedBoost = Math.min(pointer.speed / 18, 1);

        // Primary cool glacial light field under cursor
        const causticRadius = 230 + speedBoost * 85;
        const cGrad = ctx.createRadialGradient(
          pointer.x,
          pointer.y,
          0,
          pointer.x,
          pointer.y,
          causticRadius
        );
        if (dark) {
          cGrad.addColorStop(
            0,
            `rgba(125, 211, 252, ${(0.11 + speedBoost * 0.08) * pointer.presence})`
          );
          cGrad.addColorStop(
            0.4,
            `rgba(99, 102, 241, ${(0.06 + speedBoost * 0.05) * pointer.presence})`
          );
          cGrad.addColorStop(1, "rgba(9, 11, 16, 0)");
        } else {
          cGrad.addColorStop(
            0,
            `rgba(14, 165, 233, ${(0.085 + speedBoost * 0.065) * pointer.presence})`
          );
          cGrad.addColorStop(
            0.38,
            `rgba(79, 70, 229, ${(0.055 + speedBoost * 0.04) * pointer.presence})`
          );
          cGrad.addColorStop(1, "rgba(248, 250, 252, 0)");
        }
        ctx.fillStyle = cGrad;
        ctx.beginPath();
        ctx.arc(pointer.x, pointer.y, causticRadius, 0, Math.PI * 2);
        ctx.fill();

        // Organic Fresnel crescent caustic arcs aligned to pointer velocity (never flat full circles)
        const dispX = pointer.vx * 1.6;
        const dispY = pointer.vy * 1.6;
        const moveAngle =
          pointer.speed > 0.6 ? Math.atan2(pointer.vy, pointer.vx) : -0.65;
        const ringR = 86 + speedBoost * 38;

        ctx.save();
        ctx.lineCap = "round";
        // Leading cool-cyan optical Fresnel arc
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = dark
          ? `rgba(56, 189, 248, ${(0.16 + speedBoost * 0.14) * pointer.presence})`
          : `rgba(14, 116, 144, ${(0.14 + speedBoost * 0.12) * pointer.presence})`;
        ctx.beginPath();
        ctx.arc(
          pointer.x - dispX * 0.35,
          pointer.y - dispY * 0.35,
          ringR,
          moveAngle - 0.85,
          moveAngle + 0.85
        );
        ctx.stroke();

        // Trailing indigo counter-caustic crescent
        ctx.lineWidth = 1;
        ctx.strokeStyle = dark
          ? `rgba(129, 140, 248, ${(0.14 + speedBoost * 0.12) * pointer.presence})`
          : `rgba(67, 56, 202, ${(0.11 + speedBoost * 0.1) * pointer.presence})`;
        ctx.beginPath();
        ctx.arc(
          pointer.x + dispX * 0.4,
          pointer.y + dispY * 0.4,
          ringR * 0.68,
          moveAngle + Math.PI - 0.72,
          moveAngle + Math.PI + 0.72
        );
        ctx.stroke();
        ctx.restore();

        // Luminous optical slipstream wake when sweeping fast
        if (trail.length > 2) {
          ctx.save();
          ctx.lineCap = "round";
          for (let i = 1; i < trail.length; i++) {
            const a = trail[i - 1];
            const b = trail[i];
            const alpha = b.life * b.life * (dark ? 0.16 : 0.11) * pointer.presence;
            ctx.strokeStyle = dark
              ? `rgba(125, 211, 252, ${alpha})`
              : `rgba(37, 99, 235, ${alpha})`;
            ctx.lineWidth = 1.2 + b.life * 2.2;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // 3. Wide sweeping Celestial Altitude Iso-Arcs (ultra-quiet so right constellation stays crisp)
      const radii = [390, 540, 710, 900];
      const steps = 88;
      const slowDrift = reducedMotion ? 0 : Math.sin(t * 0.25) * 6;

      ctx.save();
      for (let rIdx = 0; rIdx < radii.length; rIdx++) {
        const baseR = radii[rIdx] + slowDrift * (rIdx % 2 === 0 ? 1 : -0.6);
        const isMajor = rIdx === 0 || rIdx === 2;
        const baseAlpha = dark
          ? isMajor
            ? 0.075
            : 0.045
          : isMajor
            ? 0.065
            : 0.038;

        ctx.beginPath();
        let started = false;

        for (let s = 0; s <= steps; s++) {
          const theta = Math.PI * 0.56 + (s / steps) * (Math.PI * 1.48);
          const rawX = anchorX + Math.cos(theta) * baseR;
          // Elliptical perspective flattening for subtle 3D observatory dome feel
          const rawY = anchorY + Math.sin(theta) * baseR * 0.72;

          if (rawX < -80 || rawX > width + 80 || rawY < -60 || rawY > height + 40) {
            started = false;
            continue;
          }

          const [wx, wy] = warpPoint(
            rawX,
            rawY,
            pointer.x,
            pointer.y,
            loupeStrength
          );

          if (!started) {
            ctx.moveTo(wx, wy);
            started = true;
          } else {
            ctx.lineTo(wx, wy);
          }
        }

        ctx.strokeStyle = dark
          ? `rgba(148, 163, 184, ${baseAlpha})`
          : `rgba(51, 65, 85, ${baseAlpha})`;
        ctx.lineWidth = isMajor ? 1 : 0.75;
        ctx.setLineDash(isMajor ? [] : [3, 6]);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // 4. Sweeping Celestial Ecliptic Horizon Curve (links left headline & right stage)
      ctx.beginPath();
      const horizonY = isDesktop ? anchorY + 18 : anchorY + 95;
      const hSteps = 96;
      for (let i = 0; i <= hSteps; i++) {
        const u = i / hSteps;
        const rawX = u * width;
        // Gentle orbital curvature rising slightly toward the right instrument
        const curveOffset = Math.sin(u * Math.PI * 1.15 - 0.25) * 26;
        const rawY = horizonY - curveOffset;
        const [wx, wy] = warpPoint(
          rawX,
          rawY,
          pointer.x,
          pointer.y,
          loupeStrength * 1.15
        );
        if (i === 0) ctx.moveTo(wx, wy);
        else ctx.lineTo(wx, wy);
      }
      const hGrad = ctx.createLinearGradient(0, horizonY, width, horizonY);
      if (dark) {
        hGrad.addColorStop(0, "rgba(148, 163, 184, 0.03)");
        hGrad.addColorStop(0.45, "rgba(129, 140, 248, 0.16)");
        hGrad.addColorStop(0.75, "rgba(56, 189, 248, 0.2)");
        hGrad.addColorStop(1, "rgba(148, 163, 184, 0.04)");
      } else {
        hGrad.addColorStop(0, "rgba(100, 116, 139, 0.04)");
        hGrad.addColorStop(0.45, "rgba(67, 56, 202, 0.14)");
        hGrad.addColorStop(0.75, "rgba(14, 116, 144, 0.16)");
        hGrad.addColorStop(1, "rgba(100, 116, 139, 0.04)");
      }
      ctx.strokeStyle = hGrad;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Delicate meridian vernier ticks along the ecliptic horizon
      for (let i = 4; i < hSteps - 3; i += 4) {
        const u = i / hSteps;
        const rawX = u * width;
        const curveOffset = Math.sin(u * Math.PI * 1.15 - 0.25) * 26;
        const rawY = horizonY - curveOffset;
        const [wx, wy] = warpPoint(
          rawX,
          rawY,
          pointer.x,
          pointer.y,
          loupeStrength * 1.15
        );
        const majorTick = i % 16 === 0;
        const tickLen = majorTick ? 6 : 3;
        ctx.strokeStyle = dark
          ? `rgba(148, 163, 184, ${majorTick ? 0.24 : 0.12})`
          : `rgba(51, 65, 85, ${majorTick ? 0.22 : 0.11})`;
        ctx.lineWidth = majorTick ? 1 : 0.75;
        ctx.beginPath();
        ctx.moveTo(wx, wy - tickLen * 0.5);
        ctx.lineTo(wx, wy + tickLen * 0.5);
        ctx.stroke();
      }

      // 5. Archival parallax celestial dust motes
      const normPx = width > 0 ? (pointer.x / width - 0.5) * pointer.presence : 0;
      const normPy = height > 0 ? (pointer.y / height - 0.5) * pointer.presence : 0;

      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        const driftX = reducedMotion ? 0 : Math.cos(t * 0.22 + m.phase) * 3.5 * m.depth;
        const driftY = reducedMotion ? 0 : Math.sin(t * 0.18 + m.phase) * 2.5 * m.depth;
        const parX = -normPx * 24 * m.depth;
        const parY = -normPy * 16 * m.depth;

        const baseX = m.nx * width + driftX + parX;
        const baseY = m.ny * height + driftY + parY;

        const [mx, my] = warpPoint(
          baseX,
          baseY,
          pointer.x,
          pointer.y,
          loupeStrength * 0.85
        );

        const distToMouse = Math.hypot(mx - pointer.x, my - pointer.y);
        const proximity =
          pointer.presence > 0.01 && distToMouse < 220
            ? (1 - distToMouse / 220) * pointer.presence
            : 0;

        const alpha =
          (dark ? 0.22 : 0.18) * m.depth + proximity * (dark ? 0.45 : 0.35);

        ctx.fillStyle = m.isCyan
          ? dark
            ? `rgba(125, 211, 252, ${alpha})`
            : `rgba(14, 116, 144, ${alpha})`
          : dark
            ? `rgba(199, 210, 254, ${alpha})`
            : `rgba(49, 46, 129, ${alpha})`;

        ctx.beginPath();
        ctx.arc(mx, my, m.radius + proximity * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    };

    if (reducedMotion || !finePointer) {
      drawFrame(0);
      return () => {
        ro.disconnect();
      };
    }

    let rafId = 0;
    const loop = (now: number) => {
      drawFrame(now);
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("mouseleave", onPointerLeave);
    };
  }, []);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 h-[700px] sm:h-[740px] overflow-hidden select-none"
    >
      {/* Subtle archival cool-paper atmospheric gradient */}
      <div
        className="absolute inset-0 opacity-90 dark:opacity-70"
        style={{
          background:
            "radial-gradient(62% 58% at 72% 30%, rgba(224, 231, 255, 0.42) 0%, rgba(224, 242, 254, 0.24) 44%, rgba(248, 250, 252, 0) 78%)",
        }}
      />

      {/* Interactive Celestial Meridian & Optical Caustic Canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full" />

      {/* Fixed undistorted bottom mask dissolving cleanly into the leaderboard */}
      <div
        className="absolute inset-x-0 bottom-0 h-44"
        style={{
          background:
            "linear-gradient(to bottom, transparent 0%, color-mix(in srgb, var(--background) 68%, transparent) 58%, var(--background) 100%)",
        }}
      />
    </div>
  );
}
