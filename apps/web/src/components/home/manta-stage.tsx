"use client";

import React, { useEffect, useRef, useState } from "react";
import { cn } from "@ob/contracts/utils";
import {
  CURRENT,
  FLAP_AMP,
  STATIC_FLAP_AMP,
  Mat4,
  Vec3,
  basePose,
  headForwardTanX,
  lookAt,
  multiply,
  perspective,
  poseMatrix,
  staticPose,
  transformPoint,
  wingPoint,
} from "@/components/home/manta/manta-math";
import {
  MantaRenderer,
  createMantaRenderer,
} from "@/components/home/manta/manta-renderer";

export interface HeroPointerState {
  active: boolean;
  nx: number; // -0.5 .. 0.5 across the hero
  ny: number;
}

interface MantaStageProps {
  selectedModel: string;
  pointerRef: React.MutableRefObject<HeroPointerState>;
}

/* ------------------------------------------------------------------ */
/* Cast                                                                */
/* ------------------------------------------------------------------ */

const FRONT_MARKS = [
  { id: "front-gpt", name: "GPT", src: "/brand/openai-blossom.svg", size: 32 },
  { id: "front-claude", name: "Claude", src: "/brand/claude.svg", size: 24 },
  { id: "front-gemini", name: "Gemini", src: "/brand/gemini.svg", size: 24 },
] as const;

type Hovered = { kind: "model"; index: number } | null;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

function parseColor(input: string, fallback: Vec3): Vec3 {
  const v = input.trim();
  const hex = v.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  const rgb = v.match(/rgba?\(([^)]+)\)/);
  if (rgb) {
    const p = rgb[1].split(/[ ,]+/).map(Number);
    if (p.length >= 3) return [p[0] / 255, p[1] / 255, p[2] / 255];
  }
  return fallback;
}

interface Layout {
  fov: number;
  eye: Vec3;
  target: Vec3;
  sx: number;
  sy: number;
  refH: number;
  desktop: boolean;
}

function layoutFor(w: number, h: number): Layout {
  const desktop = w >= 1024;
  const refH = desktop ? 530 : 650;
  const safeW = Math.max(1, w);
  const safeH = Math.max(1, h);
  const content = Math.min(safeW, 1440);
  const px = desktop ? (safeW - content) / 2 + content * 0.71 : safeW * 0.49;
  const py = desktop ? refH * 0.6 : refH * 0.74;
  const scale = desktop ? Math.min(0.93, safeW / 1390) : Math.min(0.64, safeW / 775);
  return {
    fov: 2 * Math.atan(Math.tan(13.7 * Math.PI / 180) * (safeH / 560) / scale),
    eye: [0.08, 4.65, 1.95],
    target: [0, 0.02, 0.05],
    sx: (px / safeW) * 2 - 1,
    sy: 1 - (py / safeH) * 2,
    refH,
    desktop,
  };
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export function MantaStage({
  pointerRef,
}: MantaStageProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<HTMLCanvasElement>(null);
  const modelEls = useRef<(HTMLButtonElement | null)[]>([]);
  const tipRef = useRef<HTMLDivElement>(null);

  const [hovered, setHovered] = useState<Hovered>(null);
  const hoveredRef = useRef<Hovered>(null);
  const requestFrameRef = useRef<() => void>(() => {});

  useEffect(() => {
    hoveredRef.current = hovered;
    requestFrameRef.current();
  }, [hovered]);

  /* -------------------------- render loop -------------------------- */
  useEffect(() => {
    const host = hostRef.current;
    const field = fieldRef.current;
    const glCanvas = glRef.current;
    if (!host || !field || !glCanvas) return;
    const ctx = field.getContext("2d");
    if (!ctx) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = motionQuery.matches;
    const finePointer = window.matchMedia("(any-pointer: fine)");

    let renderer: MantaRenderer | null = createMantaRenderer(glCanvas);
    let glLost = false;
    let still: HTMLImageElement | null = null;
    const staticScene = () => reduced || !renderer || glLost;
    const loadStill = () => {
      if (still) return;
      still = new Image();
      still.onload = () => requestFrame();
      still.src = "/manta-jade.webp";
    };

    let W = host.clientWidth;
    let H = host.clientHeight;
    let layout = layoutFor(W, H);
    let view: Mat4 = lookAt(layout.eye, layout.target, [0, 1, 0]);
    let proj: Mat4 = perspective(layout.fov, W / Math.max(1, H), 0.1, 40, layout.sx, layout.sy);
    let vp: Mat4 = multiply(proj, view);
    let depthRef = Math.hypot(
      layout.eye[0] - layout.target[0],
      layout.eye[1] - layout.target[1],
      layout.eye[2] - layout.target[2]
    );

    let fog: Vec3 = [0.93, 0.95, 0.975];
    let dark = 0;
    const readTheme = () => {
      const cs = getComputedStyle(document.documentElement);
      fog = parseColor(cs.getPropertyValue("--hero-mist"), fog);
      dark = document.documentElement.classList.contains("dark") ? 1 : 0;
    };
    readTheme();

    const resize = () => {
      W = host.clientWidth;
      H = host.clientHeight;
      layout = layoutFor(W, H);
      view = lookAt(layout.eye, layout.target, [0, 1, 0]);
      proj = perspective(layout.fov, W / Math.max(1, H), 0.1, 40, layout.sx, layout.sy);
      vp = multiply(proj, view);
      depthRef = Math.hypot(
        layout.eye[0] - layout.target[0],
        layout.eye[1] - layout.target[1],
        layout.eye[2] - layout.target[2]
      );
      const fdpr = Math.min(window.devicePixelRatio || 1, 1.5);
      field.width = Math.round(W * fdpr);
      field.height = Math.round(H * fdpr);
      ctx.setTransform(fdpr, 0, 0, fdpr, 0, 0);
      renderer?.resize(W, H, Math.min(window.devicePixelRatio || 1, 1.75));
      requestFrame();
    };

    const project = (p: Vec3) => {
      const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12];
      const y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13];
      const w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
      const iw = 1 / Math.max(w, 0.001);
      return {
        x: (x * iw * 0.5 + 0.5) * W,
        y: (1 - (y * iw * 0.5 + 0.5)) * H,
        depth: w,
      };
    };

    /** Readability mask: fades the field over the left copy column and lower cards. */
    const copyMask = (x: number, y: number) => {
      const lowerFade = 1 - 0.55 * smooth(layout.refH * 0.92, layout.refH * 1.45, y);
      if (layout.desktop) {
        const content = Math.min(W, 1440);
        const left = (W - content) / 2;
        return (0.16 + 0.84 * smooth(left + content * 0.16, left + content * 0.56, x)) * lowerFade;
      }
      return (0.2 + 0.8 * smooth(layout.refH * 0.22, layout.refH * 0.55, y)) * lowerFade;
    };

    // deterministic marine snow distributed across the 3D water column
    let seed = 90217;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const motes = Array.from({ length: 64 }, () => ({
      p: [rand() * 7.0 - 3.8, rand() * 2.6 - 1.3, rand() * 4.8 - 2.8] as Vec3,
      r: 0.6 + rand() * 1.1,
      ph: rand() * Math.PI * 2,
    }));

    // dynamic state
    let sceneT = staticScene() ? 1.15 : 0.5;
    let timeScale = 1;
    const ptr = {
      yaw: 0,
      yawVel: 0,
      pitch: 0,
      pitchVel: 0,
      ox: 0,
      oz: 0,
    };
    interface SteerSample {
      t: number;
      yaw: number;
      pitch: number;
      rollDelta: number;
      ox: number;
      oz: number;
      bendDelta: number;
    }
    const steerHistory: SteerSample[] = [];
    const sampleSteerAt = (tQuery: number): SteerSample => {
      const n = steerHistory.length;
      if (n === 0 || tQuery <= steerHistory[0].t) {
        return n > 0 && tQuery >= steerHistory[0].t - 0.001
          ? steerHistory[0]
          : { t: tQuery, yaw: 0, pitch: 0, rollDelta: 0, ox: 0, oz: 0, bendDelta: 0 };
      }
      if (tQuery >= steerHistory[n - 1].t) return steerHistory[n - 1];
      let lo = 0;
      let hi = n - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (steerHistory[mid].t <= tQuery) lo = mid;
        else hi = mid;
      }
      const a = steerHistory[lo];
      const b = steerHistory[hi];
      const u = clamp((tQuery - a.t) / Math.max(1e-5, b.t - a.t), 0, 1);
      return {
        t: tQuery,
        yaw: a.yaw + (b.yaw - a.yaw) * u,
        pitch: a.pitch + (b.pitch - a.pitch) * u,
        rollDelta: a.rollDelta + (b.rollDelta - a.rollDelta) * u,
        ox: a.ox + (b.ox - a.ox) * u,
        oz: a.oz + (b.oz - a.oz) * u,
        bendDelta: a.bendDelta + (b.bendDelta - a.bendDelta) * u,
      };
    };

    const modelM = new Float32Array(16);
    const trailMats: Mat4[] = Array.from({ length: 48 }, () => new Float32Array(16));
    const pastPhase = new Float32Array(48);
    const pastBend = new Float32Array(48);

    const RIBBONS: { s: number; t: number; tip: boolean; sign: number }[] = [
      { s: 0.995, t: 0.5, tip: true, sign: 1 },
      { s: -0.995, t: 0.5, tip: true, sign: -1 },
      { s: 0.62, t: 1, tip: false, sign: 1 },
      { s: -0.62, t: 1, tip: false, sign: -1 },
      { s: 0.3, t: 1, tip: false, sign: 1 },
      { s: -0.3, t: 1, tip: false, sign: -1 },
    ];

    let raf = 0;
    let last = 0;
    let visible = true;
    let running = false;

    const frame = (now: number) => {
      raf = 0;
      const dtRaw = last ? (now - last) / 1000 : 1 / 60;
      last = now;
      const dt = Math.min(0.05, dtRaw);
      const hov = hoveredRef.current;
      const isStatic = staticScene();

      // ---------- time & pointer ----------
      const targetScale = hov ? 0 : 1;
      timeScale += (targetScale - timeScale) * (1 - Math.exp(-dt * 3.5));
      if (!isStatic) sceneT += dt * timeScale;

      const pr = pointerRef.current;
      const pose = isStatic ? staticPose() : basePose(sceneT);
      const activeAmp = isStatic ? STATIC_FLAP_AMP : FLAP_AMP;
      const pivot = project(pose.pos);
      const dx = (pr.nx + 0.5) * W - pivot.x;
      const dy = (pr.ny + 0.5) * H - pivot.y;
      const reach = 1 - smooth(layout.refH * 0.65, layout.refH * 1.18, Math.hypot(dx, dy));
      const canSteer = pr.active && finePointer.matches;
      const targetYaw = canSteer ? 0.22 * Math.tanh(dx / (layout.refH * 0.25)) * reach : 0;
      const targetPitch = canSteer ? 0.038 * Math.tanh(dy / (layout.refH * 0.30)) * reach : 0;

      if (isStatic) {
        ptr.yaw = 0;
        ptr.yawVel = 0;
        ptr.pitch = 0;
        ptr.pitchVel = 0;
        ptr.ox = 0;
        ptr.oz = 0;
      } else if (!hov) {
        // Critically damped heading + gentle lane glide composing with swim locomotion.
        ptr.yawVel += ((targetYaw - ptr.yaw) * 14 - 7.5 * ptr.yawVel) * dt;
        ptr.yaw += ptr.yawVel * dt;
        ptr.pitchVel += ((targetPitch - ptr.pitch) * 12 - 7 * ptr.pitchVel) * dt;
        ptr.pitch += ptr.pitchVel * dt;

        const kGlide = 1 - Math.exp(-dt * 2.4);
        ptr.ox += (ptr.yaw * 0.36 - ptr.ox) * kGlide;
        ptr.oz += (-Math.abs(ptr.yaw) * 0.035 - ptr.oz) * kGlide;
      } else {
        const damp = Math.exp(-dt * 10);
        ptr.yawVel *= damp;
        ptr.pitchVel *= damp;
      }

      const rollDelta = -ptr.yaw * 0.26 - ptr.yawVel * 0.16;
      const bendDelta = ptr.yaw * 0.55 + ptr.yawVel * 0.45;
      const livePos: Vec3 = [
        pose.pos[0] + ptr.ox,
        pose.pos[1],
        pose.pos[2] + ptr.oz,
      ];
      const liveYaw = pose.yaw + ptr.yaw;
      const livePitch = pose.pitch + ptr.pitch;
      const liveRoll = pose.roll + rollDelta;
      const liveBend = isStatic ? 0 : clamp(pose.bend + bendDelta, -0.45, 0.45);

      if (
        !isStatic &&
        (steerHistory.length === 0 ||
          sceneT - steerHistory[steerHistory.length - 1].t >= 0.025)
      ) {
        steerHistory.push({
          t: sceneT,
          yaw: ptr.yaw,
          pitch: ptr.pitch,
          rollDelta,
          ox: ptr.ox,
          oz: ptr.oz,
          bendDelta,
        });
        while (steerHistory.length > 1 && steerHistory[1].t < sceneT - 6.5) {
          steerHistory.shift();
        }
      }

      poseMatrix(livePos, liveYaw, livePitch, liveRoll, modelM);
      const onAnimal = (point: Vec3) => project(transformPoint(modelM, point));
      // Work in the projected plane of the nose. Pixel spacing keeps the
      // medallions separate even when the disc is foreshortened or resized.
      const nose = wingPoint(0, 0, 1, pose.phase, activeAmp, liveBend);
      const rim = onAnimal(nose);
      const tanX = headForwardTanX(liveBend);
      const ahead = onAnimal([nose[0] + tanX * 0.1, nose[1], nose[2] + 0.1]);
      const length = Math.max(0.001, Math.hypot(ahead.x - rim.x, ahead.y - rim.y));
      const forwardX = (ahead.x - rim.x) / length;
      const forwardY = (ahead.y - rim.y) / length;
      const markScale = layout.desktop ? 1 : 0.8;
      const modelScreen = FRONT_MARKS.map((_, i) => {
        const column = i - (FRONT_MARKS.length - 1) / 2;
        const across = column * 44 * markScale;
        const forward = (33 - column * column * 1.25) * markScale;
        return {
          x: rim.x + across * forwardY + forward * forwardX,
          y: rim.y - across * forwardX + forward * forwardY,
        };
      });

      ctx.clearRect(0, 0, W, H);
      let drawFallback: (() => void) | null = null;
      // ---------- WebGL manta (with a drawn fallback when GL is unavailable) ----------
      if (renderer && !glLost) {
        renderer.draw({
          model: modelM,
          view,
          proj,
          eye: layout.eye,
          fog,
          phase: pose.phase,
          amp: activeAmp,
          bend: liveBend,
        });
      } else {
        loadStill();
        drawFallback = () => {
          if (!still?.naturalWidth) return;
          // Bounds of the isolated WebGL still at the reference lens (560px,
          // 27.4 degrees). Reproject it around the same optical centre as the
          // live buttons so the head and tail anchors survive every resize.
          const scale = (H / 560) * Math.tan(13.7 * Math.PI / 180) / Math.tan(layout.fov / 2);
          const x = W * (1 + layout.sx) / 2 - 342.9 * scale;
          const y = H * (1 - layout.sy) / 2 - 289.3 * scale;
          ctx.drawImage(still, x, y, still.naturalWidth * scale / 2, still.naturalHeight * scale / 2);
        };
      }

      // ---------- field canvas ----------
      const center = project(transformPoint(modelM, [0, 0, 0]));
      const wingL = onAnimal(wingPoint(-1, 0.45, 1, pose.phase, activeAmp, liveBend));
      const wingR = onAnimal(wingPoint(1, 0.45, 1, pose.phase, activeAmp, liveBend));
      const spanPx = Math.hypot(wingR.x - wingL.x, wingR.y - wingL.y);
      const spanAngle = Math.atan2(wingR.y - wingL.y, wingR.x - wingL.x) * 0.35;
      const alt = clamp(livePos[1] * 3.2, -0.35, 0.35);

      // A cool pool of water light behind the manta, plus a soft cast shadow
      // on the "seabed" below it that breathes with wingspan and water depth.
      const glowR = Math.min(W, layout.refH * 1.6) * 0.46;
      const g = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, glowR);
      if (dark) {
        g.addColorStop(0, "rgba(96,130,184,0.24)");
        g.addColorStop(0.55, "rgba(70,100,150,0.10)");
        g.addColorStop(1, "rgba(90,120,170,0)");
      } else {
        g.addColorStop(0, "rgba(214,230,248,0.72)");
        g.addColorStop(0.5, "rgba(228,239,251,0.4)");
        g.addColorStop(1, "rgba(236,243,251,0)");
      }
      ctx.fillStyle = g;
      ctx.fillRect(center.x - glowR, center.y - glowR, glowR * 2, glowR * 2);

      const shadowCX = center.x + 10;
      const shadowCY = center.y + layout.refH * 0.1 + alt * 12;
      const refSpan = Math.min(W, layout.refH * 2.1);
      const shadowRX = clamp(spanPx * 0.48, refSpan * 0.22, refSpan * 0.34) * (1 + alt * 0.08);
      const shadowRY = layout.refH * 0.055 * (1 + alt * 0.08);
      const shadowFade = 1 - alt * 0.2;
      const sh = ctx.createRadialGradient(shadowCX, shadowCY, 0, shadowCX, shadowCY, shadowRX);
      if (dark) {
        sh.addColorStop(0, `rgba(2,6,14,${(0.32 * shadowFade).toFixed(3)})`);
        sh.addColorStop(0.6, `rgba(2,6,14,${(0.12 * shadowFade).toFixed(3)})`);
        sh.addColorStop(1, "rgba(2,6,14,0)");
      } else {
        sh.addColorStop(0, `rgba(71,92,122,${(0.16 * shadowFade).toFixed(3)})`);
        sh.addColorStop(0.55, `rgba(88,110,142,${(0.07 * shadowFade).toFixed(3)})`);
        sh.addColorStop(1, "rgba(88,110,142,0)");
      }
      ctx.save();
      ctx.translate(shadowCX, shadowCY);
      ctx.rotate(spanAngle);
      ctx.scale(1, shadowRY / shadowRX);
      ctx.translate(-shadowCX, -shadowCY);
      ctx.fillStyle = sh;
      ctx.beginPath();
      ctx.arc(shadowCX, shadowCY, shadowRX, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // marine snow drifting past the swimming manta along the water current
      for (const m of motes) {
        if (!isStatic) {
          m.p[0] += CURRENT[0] * 0.65 * dt * timeScale;
          m.p[1] += Math.sin(sceneT * 0.6 + m.ph) * 0.0012 * timeScale;
          m.p[2] += CURRENT[2] * 0.65 * dt * timeScale;
          if (m.p[0] < -3.8) m.p[0] += 7.0;
          if (m.p[2] < -2.8) m.p[2] += 4.8;
        }
        const s = project(m.p);
        if (s.depth < 0.5 || s.x < -10 || s.x > W + 10 || s.y < -10 || s.y > H + 10) continue;
        const k = depthRef / s.depth;
        const zFade = smooth(-2.8, -2.1, m.p[2]) * (1 - smooth(1.4, 2.0, m.p[2]));
        const alpha = 0.32 * zFade * clamp(k, 0.3, 1.1) * copyMask(s.x, s.y);
        if (alpha < 0.005) continue;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = dark ? "#9fb3d1" : "#6b7f9c";
        ctx.beginPath();
        ctx.arc(s.x, s.y, clamp(m.r * k, 0.5, 2.2), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // wake streamlines: true past wing trajectory advected downstream by the current
      const K = trailMats.length;
      const DT = 0.068;
      for (let k = 0; k < K; k++) {
        const tau = k * DT;
        if (isStatic) {
          poseMatrix(pose.pos, pose.yaw, pose.pitch, pose.roll, trailMats[k]);
          pastPhase[k] = pose.phase - tau * 0.85;
          pastBend[k] = 0;
        } else {
          const tPast = sceneT - tau;
          const ps = basePose(tPast);
          const sh = sampleSteerAt(tPast);
          poseMatrix(
            [ps.pos[0] + sh.ox, ps.pos[1], ps.pos[2] + sh.oz],
            ps.yaw + sh.yaw,
            ps.pitch + sh.pitch,
            ps.roll + sh.rollDelta,
            trailMats[k]
          );
          pastPhase[k] = ps.phase;
          pastBend[k] = clamp(ps.bend + sh.bendDelta, -0.45, 0.45);
        }
      }
      ctx.lineCap = "round";
      for (const rb of RIBBONS) {
        let prev: { x: number; y: number; depth: number } | null = null;
        for (let k = 0; k < K; k++) {
          const tau = k * DT;
          const lp = wingPoint(rb.s, rb.t, 1, pastPhase[k], activeAmp, pastBend[k]);
          const wp = transformPoint(trailMats[k], lp);
          wp[0] += CURRENT[0] * tau;
          wp[1] += CURRENT[1] * tau;
          wp[2] += CURRENT[2] * tau;
          if (rb.tip) {
            // gentle tip-vortex corkscrew that grows downstream
            const rr = Math.min(0.05, tau * 0.02);
            const ang = tau * 2.2 * rb.sign + sceneT * 0.7;
            wp[0] += Math.cos(ang) * rr * 0.6;
            wp[1] += Math.sin(ang) * rr;
          }
          const s = project(wp);
          if (prev) {
            const life = 1 - k / K;
            const intro = smooth(0, 3, k);
            const topFade = smooth(8, 84, s.y);
            const mask = copyMask(s.x, s.y) * topFade;
            const base = rb.tip ? 0.38 : 0.18;
            const alpha = base * Math.pow(life, 1.7) * intro * mask;
            if (alpha > 0.004) {
              ctx.strokeStyle = rb.tip
                ? `rgba(79,70,229,${alpha.toFixed(3)})`
                : dark
                  ? `rgba(148,163,184,${alpha.toFixed(3)})`
                  : `rgba(71,85,105,${alpha.toFixed(3)})`;
              ctx.lineWidth = clamp((rb.tip ? 1.5 : 1) * (depthRef / s.depth), 0.5, 2.2);
              ctx.beginPath();
              ctx.moveTo(prev.x, prev.y);
              ctx.lineTo(s.x, s.y);
              ctx.stroke();
            }
          }
          prev = s;
        }
      }

      drawFallback?.();

      // ---------- DOM medallions ----------
      modelScreen.forEach((s, i) => {
        const el = modelEls.current[i];
        if (!el) return;
        el.style.transform = `translate3d(${(s.x - 18).toFixed(1)}px, ${(s.y - 18).toFixed(1)}px, 0) scale(${markScale})`;
        el.style.opacity = "1";
      });

      // tooltip follows the hovered medallion
      const tip = tipRef.current;
      if (tip && hov) {
        const s = modelScreen[hov.index];
        if (s) {
          const tw = tip.offsetWidth || 220;
          const th = tip.offsetHeight || 64;
          const x = clamp(s.x - tw / 2, 8, W - tw - 8);
          const top = clamp(s.y - th - 24, 8, H - th - 8);
          tip.style.transform = `translate3d(${x.toFixed(1)}px, ${top.toFixed(1)}px, 0)`;
        }
      }

      if (!staticScene() && visible && !document.hidden) schedule();
    };

    function schedule() {
      if (!raf) raf = requestAnimationFrame(frame);
    }
    function requestFrame() {
      if (visible && !document.hidden && (staticScene() || !running)) {
        last = 0;
        if (!raf) raf = requestAnimationFrame(frame);
      }
    }
    requestFrameRef.current = requestFrame;

    const start = () => {
      if (staticScene()) { requestFrame(); return; }
      if (running) return;
      running = true;
      last = 0;
      schedule();
    };
    const stop = () => {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };

    const onMotion = () => {
      reduced = motionQuery.matches;
      if (reduced) { stop(); sceneT = 1.15; requestFrame(); }
      else if (visible && !document.hidden) start();
    };
    motionQuery.addEventListener("change", onMotion);
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    const io = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (visible && !document.hidden) start();
        else stop();
      },
      { threshold: 0.01 }
    );
    io.observe(host);

    const onVis = () => {
      if (document.hidden) stop();
      else if (visible) start();
    };
    document.addEventListener("visibilitychange", onVis);

    const mo = new MutationObserver(() => {
      readTheme();
      requestFrame();
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    const onLost = (e: Event) => {
      e.preventDefault();
      glLost = true;
      stop();
      sceneT = 1.15;
      requestFrame();
    };
    const onRestored = () => {
      renderer = createMantaRenderer(glCanvas);
      glLost = false;
      resize();
      if (visible && !document.hidden) start();
    };
    glCanvas.addEventListener("webglcontextlost", onLost);
    glCanvas.addEventListener("webglcontextrestored", onRestored);

    if (reduced) requestFrame();
    else start();

    return () => {
      stop();
      motionQuery.removeEventListener("change", onMotion);
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      glCanvas.removeEventListener("webglcontextlost", onLost);
      glCanvas.removeEventListener("webglcontextrestored", onRestored);
      if (still) still.onload = null;
      renderer?.dispose();
      requestFrameRef.current = () => {};
    };
  }, [pointerRef]);

  /* -------------------------- tooltip copy ------------------------- */
  const tipTitle = hovered ? FRONT_MARKS[hovered.index].name : "";

  return (
    <div
      ref={hostRef}
      aria-label="青白玉蝠鲼，三枚模型标位于头部前缘外侧"
      role="group"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <canvas ref={fieldRef} aria-hidden="true" className="absolute inset-0 z-0 h-full w-full" />

      <canvas ref={glRef} aria-hidden="true" className="absolute inset-0 z-[2] h-full w-full" />

      <div className="absolute inset-0 z-[3]">
        {FRONT_MARKS.map((mark, i) => (
          <button
            key={mark.id}
            type="button"
            ref={(el) => { modelEls.current[i] = el; }}
            aria-label={mark.name}
            onPointerEnter={() => setHovered({ kind: "model", index: i })}
            onPointerLeave={() => setHovered(null)}
            onFocus={() => setHovered({ kind: "model", index: i })}
            onBlur={() => setHovered(null)}
            onClick={() => setHovered({ kind: "model", index: i })}
            className={cn(
              "pointer-events-auto absolute left-0 top-0 grid size-9 origin-center place-items-center rounded-full border bg-white will-change-transform",
              "shadow-[0_4px_12px_-6px_rgba(15,23,42,0.35)] motion-safe:transition-[border-color,color] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              hovered?.kind === "model" && hovered.index === i ? "border-primary text-primary" : "border-border"
            )}
            style={{ opacity: 0 }}
          >
            <img src={mark.src} alt="" width={mark.size} height={mark.size} draggable={false} />
          </button>
        ))}
      </div>

      {/* hover detail */}
      <div
        ref={tipRef}
        role="status"
        aria-live="polite"
        className={cn(
          "pointer-events-none absolute left-0 top-0 z-[30] whitespace-nowrap rounded-lg border border-border/80 bg-white/95 px-3 py-2 text-[13px] leading-5 text-slate-600 shadow-[0_16px_40px_-18px_rgba(15,23,42,0.45)] backdrop-blur-sm will-change-transform dark:bg-slate-900/95 dark:text-slate-300",
          "transition-opacity duration-150 ease-out",
          hovered ? "opacity-100" : "opacity-0"
        )}
      >
        {hovered && (
          <div className="font-semibold text-foreground">{tipTitle}</div>
        )}
      </div>
    </div>
  );
}
