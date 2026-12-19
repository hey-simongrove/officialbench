/**
 * Minimal column-major mat4 helpers plus the procedural manta body shared by
 * the GPU (see manta-shaders.ts, which mirrors these formulas) and the CPU
 * (used to anchor logo medallions and wake trails to the moving body).
 */

export type Vec3 = [number, number, number];
export type Mat4 = Float32Array;

export function mat4(): Mat4 {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

export function multiply(a: Mat4, b: Mat4, out: Mat4 = new Float32Array(16)): Mat4 {
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[r] * b[c * 4] +
        a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] +
        a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

/** Perspective projection with lens shift (sx, sy in NDC units). */
export function perspective(
  fovy: number,
  aspect: number,
  near: number,
  far: number,
  sx = 0,
  sy = 0
): Mat4 {
  const f = 1 / Math.tan(fovy / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[8] = -sx;
  m[9] = -sy;
  m[10] = (far + near) / (near - far);
  m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}

export function lookAt(eye: Vec3, target: Vec3, up: Vec3): Mat4 {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let l = Math.hypot(zx, zy, zz);
  zx /= l;
  zy /= l;
  zz /= l;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz);
  xx /= l;
  xy /= l;
  xz /= l;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  const m = new Float32Array(16);
  m[0] = xx;
  m[1] = yx;
  m[2] = zx;
  m[4] = xy;
  m[5] = yy;
  m[6] = zy;
  m[8] = xz;
  m[9] = yz;
  m[10] = zz;
  m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  m[15] = 1;
  return m;
}

/** Model matrix = T(pos) * Ry(yaw) * Rx(pitch) * Rz(roll). */
export function poseMatrix(
  pos: Vec3,
  yaw: number,
  pitch: number,
  roll: number,
  out: Mat4 = new Float32Array(16)
): Mat4 {
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw);
  const cp = Math.cos(pitch),
    sp = Math.sin(pitch);
  const cr = Math.cos(roll),
    sr = Math.sin(roll);
  // R = Ry * Rx * Rz
  // Rx*Rz
  const a00 = cr,
    a01 = -sr,
    a02 = 0;
  const a10 = cp * sr,
    a11 = cp * cr,
    a12 = -sp;
  const a20 = sp * sr,
    a21 = sp * cr,
    a22 = cp;
  // Ry * (Rx*Rz)
  const r00 = cy * a00 + sy * a20;
  const r01 = cy * a01 + sy * a21;
  const r02 = cy * a02 + sy * a22;
  const r10 = a10;
  const r11 = a11;
  const r12 = a12;
  const r20 = -sy * a00 + cy * a20;
  const r21 = -sy * a01 + cy * a21;
  const r22 = -sy * a02 + cy * a22;
  out[0] = r00;
  out[1] = r10;
  out[2] = r20;
  out[3] = 0;
  out[4] = r01;
  out[5] = r11;
  out[6] = r21;
  out[7] = 0;
  out[8] = r02;
  out[9] = r12;
  out[10] = r22;
  out[11] = 0;
  out[12] = pos[0];
  out[13] = pos[1];
  out[14] = pos[2];
  out[15] = 1;
  return out;
}

export function transformPoint(m: Mat4, p: Vec3): Vec3 {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

export function transformDir(m: Mat4, p: Vec3): Vec3 {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2],
  ];
}

/* ------------------------------------------------------------------ */
/* Procedural manta body. Keep in sync with manta-shaders.ts.          */
/* Local frame: +x span, +y dorsal, +z forward (head).                 */
/* s in [-1, 1] spanwise, t in [0, 1] leading edge -> trailing edge.   */
/* ------------------------------------------------------------------ */

export const HALF_SPAN = 1.55;
export const FLAP_AMP = 0.38;
export const STATIC_FLAP_AMP = 0.14;

const sq = (x: number) => x * x;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** C-infinity spanwise coordinate in [0, 1] with zero slope & curvature jump at s = 0. */
function smoothSpan(s: number): number {
  return (Math.sqrt(s * s + 0.0256) - 0.16) / 0.85272;
}

// The rounded forehead merges into the leading edge at the shoulders.
// Both edges converge at the tip; the posterior margin sweeps back to
// the tail root only across the inner half of the span.
export function leZ(s: number): number {
  const a = Math.abs(s);
  return 0.415 * (1 - Math.pow(a, 1.35)) + 0.135 * Math.exp(-Math.pow(a / 0.218, 4.5));
}

export function teZ(s: number): number {
  const a = Math.abs(s);
  return -(1 - a * a) * (0.035 + 0.63 * Math.exp(-sq(a / 0.445)) + 0.07 * Math.exp(-sq(a / 0.14)));
}

export function coreThickness(s: number): number {
  const a = Math.abs(s);
  return 0.155 * Math.exp(-sq(a / 0.295)) + 0.048 * Math.sqrt(Math.max(0, 1 - a));
}

export function chordProfile(t: number): number {
  const c = clamp(t, 0, 1);
  return (Math.pow(c, 0.42) * Math.pow(1 - c, 0.85)) / 0.447;
}

/** Shared C1-continuous longitudinal & lateral spine wave from head through tail. */
export function spineDisp(
  z0: number,
  phase: number,
  amp = FLAP_AMP,
  bend = 0
): [number, number] {
  const uBody = 0.55 - z0;
  const dy =
    amp *
    (0.042 + 0.072 * smoothstep(0, 2.1, uBody)) *
    Math.sin(phase - 1.35 * uBody + 0.6);
  const dx = bend * 0.22 * sq(z0 - 0.06);
  return [dx, dy];
}

/** Forward tangent slope dx/dz of the curved spine at the nose (z0 = 0.55). */
export function headForwardTanX(bend: number): number {
  return bend * 0.44 * (0.55 - 0.06);
}

/** Mobuliform pectoral wave parameterized by smoothSpan and physical chord distance. */
export function flapY(s: number, t: number, phase: number, amp = FLAP_AMP): number {
  const sc = clamp(s, -1, 1);
  const tc = clamp(t, 0, 1);
  const a = Math.abs(sc);
  const uSpan = smoothSpan(sc);
  const spanEnv = uSpan * Math.pow(Math.max(uSpan, 1e-4), 0.35);
  const chordDist = (leZ(sc) - teZ(sc)) * tc;
  const w = phase - 1.55 * uSpan - 1.85 * chordDist;
  const stroke = (Math.sin(w) - 0.10 * Math.cos(2 * w)) * 0.96;
  const billow =
    0.065 *
    uSpan *
    (1 - a) *
    smoothstep(0.25, 0.95, tc) *
    Math.sin(phase - 2.2 * uSpan - 2.8 * chordDist);
  return amp * (spanEnv * stroke + billow);
}

/** Surface point on the wing (side = 1 dorsal, -1 ventral). */
export function wingPoint(
  s: number,
  t: number,
  side: 1 | -1,
  phase: number,
  amp = FLAP_AMP,
  bend = 0
): Vec3 {
  const sc = clamp(s, -1, 1);
  const tc = clamp(t, 0, 1);
  const a = Math.abs(sc);
  const uSpan = smoothSpan(sc);
  const spanEnv = uSpan * Math.pow(Math.max(uSpan, 1e-4), 0.35);
  const zLe = leZ(sc);
  const z0 = zLe + (teZ(sc) - zLe) * tc;
  const chordDist = zLe - z0;
  const th = coreThickness(sc) * chordProfile(tc);
  const fy = flapY(sc, tc, phase, amp);
  const ripple =
    0.032 * smoothstep(0, 0.08, a) * (1 - a) * Math.sin(a * 11 - tc * 3) * tc * (1 - tc);
  const droop = 0.08 * sq(Math.sin(a * Math.PI)) - 0.12 * smoothstep(0.58, 1, a);
  const camber =
    0.10 *
    Math.sin(Math.PI * tc) *
    (0.25 + 0.75 * smoothstep(0, 0.85, a)) *
    Math.sqrt(Math.max(0, 1 - a));
  // Paired shoulder masses taper into the back; the forehead shares their skin.
  const shoulder = 0.045 * Math.exp(-sq((a - 0.17) / 0.12) - sq((tc - 0.3) / 0.19));
  const [sx, sy] = spineDisp(z0, phase, amp, bend);
  const turnFlex = bend * 0.05 * sc * uSpan;
  const y =
    (side > 0 ? th * (1 + shoulder / 0.18) : -0.6 * th) +
    droop +
    camber +
    0.018 * a * a +
    fy +
    ripple +
    sy +
    turnFlex;
  // Monotonic rib-integrated span contraction keeps pointed wingtips closed and smooth
  const ribWave = Math.sin(phase - 1.15 * uSpan);
  const arcPull =
    (0.36 * sq(amp * ribWave) + 0.035 * amp * ribWave) * uSpan * uSpan;
  const x = sc * HALF_SPAN * (1 - arcPull) + sx;
  // Inclined stroke-plane pectoral sweep: forward on downstroke, aft on recovery
  const sweepZ =
    -0.15 * amp * spanEnv * Math.cos(phase - 1.45 * uSpan - 1.2 * chordDist);
  return [x, y, z0 + sweepZ];
}

/* ------------------------------------------------------------------ */
/* Deterministic swim & cruising locomotion                            */
/* ------------------------------------------------------------------ */

export interface MantaPose {
  pos: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
  phase: number;
  bend: number;
}

export const FLAP_PERIOD = 3.5; // seconds per wing beat: fluid reef-manta cruise
export const BASE_YAW = 0.23;
export const BASE_PITCH = 0.04;

export function basePose(t: number): MantaPose {
  const phase = (t * Math.PI * 2) / FLAP_PERIOD;
  const w1 = 0.42;
  const w2 = 0.27;

  // Continuous figure-8 / S-curve cruising glide within the right hero water column
  const cruiseX = 0.18 * Math.sin(t * w1) + 0.045 * Math.sin(t * w2 * 2 + 0.9);
  const cruiseZ = 0.015 + 0.062 * Math.sin(t * w2 + 1.2) - 0.02 * Math.cos(t * w1 * 2);
  const cruiseY = 0.046 * Math.sin(t * 0.33 + 0.7);

  // Path velocity & lateral curvature align heading, bank roll, and spine flex
  const vx =
    0.18 * w1 * Math.cos(t * w1) +
    0.045 * (w2 * 2) * Math.cos(t * w2 * 2 + 0.9);
  const vy = 0.046 * 0.33 * Math.cos(t * 0.33 + 0.7);
  const ax =
    -0.18 * w1 * w1 * Math.sin(t * w1) -
    0.045 * sq(w2 * 2) * Math.sin(t * w2 * 2 + 0.9);

  // Stroke-synced thrust surge along heading and reactive body heave
  const surge = 0.032 * Math.sin(phase - 0.7);
  const heave = -0.04 * Math.sin(phase + 0.45);

  const yaw = BASE_YAW + 1.55 * vx;
  const pitch = BASE_PITCH - 0.42 * vy + 0.032 * Math.sin(phase - 1.05);
  const roll = -0.085 - 1.85 * vx - 1.7 * ax + 0.024 * Math.sin(phase * 0.5);
  const bend = clamp(1.8 * vx + 2.4 * ax, -0.35, 0.35);

  return {
    pos: [
      cruiseX + Math.sin(yaw) * surge,
      cruiseY + heave,
      cruiseZ + Math.cos(yaw) * surge,
    ],
    yaw,
    pitch,
    roll,
    phase,
    bend,
  };
}

/** Calm poised pose for prefers-reduced-motion and static fallback alignment. */
export function staticPose(): MantaPose {
  const t = 1.15;
  const phase = (t * Math.PI * 2) / 7.4;
  return {
    pos: [0.0146, 0.0267, 0.0754],
    yaw: 0.283,
    pitch: 0.0423,
    roll: -0.0581,
    phase,
    bend: 0,
  };
}

/** Current flowing head-to-tail opposite the manta's forward swim heading. */
export const CURRENT: Vec3 = [-0.22, 0.02, -0.52];

/** Centreline of the whip, shared with tailCenter in the vertex shader. */
export function tailPoint(
  u: number,
  phase: number,
  amp = FLAP_AMP,
  bend = 0
): Vec3 {
  const z0 = -0.71 - 0.84 * u;
  const [sx, sy] = spineDisp(z0, phase, amp, bend);
  const sway =
    amp *
    (0.2875 * Math.sin(phase - 2.3 * u) + 0.10 * Math.sin(phase * 0.5 - 1.6 * u)) *
    u *
    (0.35 + 0.65 * u);
  return [sx - 0.14 * u * u + sway, -0.006 + 0.068 * u + sy, z0];
}
