/** Dorsal and ventral surfaces of a continuous ray disc plus its whip.
 * The surface functions mirror manta-math.ts for the projected marks and wake.
 */
export const MANTA_VERT = /* glsl */ `
precision highp float;
attribute vec3 a_p; // packed: (s, t, side)

uniform mat4 u_model;
uniform mat4 u_view;
uniform mat4 u_proj;
uniform float u_phase;
uniform float u_amp;
uniform float u_bend;

varying vec3 v_wpos;
varying vec3 v_wnorm;
varying vec3 v_param;
varying vec3 v_local;

const float HALF_SPAN = 1.55;
const float PI = 3.14159265;

float sq(float x) { return x * x; }

/* ---------------- pectoral wing & shared spine ---------------- */

float leZ(float s) {
  float a = abs(s);
  return 0.415 * (1.0 - pow(max(a, 1e-5), 1.35)) + 0.135 * exp(-pow(a / 0.218, 4.5));
}

float teZ(float s) {
  float a = abs(s);
  return -(1.0 - a * a) * (0.035 + 0.63 * exp(-sq(a / 0.445)) + 0.07 * exp(-sq(a / 0.14)));
}

float wingT(float s) {
  float a = abs(s);
  return 0.155 * exp(-sq(a / 0.295)) + 0.048 * sqrt(max(1.0 - a, 0.0));
}

float prof(float t) {
  float c = clamp(t, 0.0, 1.0);
  if (c <= 1e-5 || c >= 1.0 - 1e-5) return 0.0;
  return pow(c, 0.42) * pow(1.0 - c, 0.85) / 0.447;
}

float smoothSpan(float s) {
  return (sqrt(s * s + 0.0256) - 0.16) / 0.85272;
}

vec2 spineDisp(float z0, float amp, float bend) {
  float uBody = 0.55 - z0;
  float dy = amp * (0.042 + 0.072 * smoothstep(0.0, 2.1, uBody)) * sin(u_phase - 1.35 * uBody + 0.6);
  float dx = bend * 0.22 * sq(z0 - 0.06);
  return vec2(dx, dy);
}

float flapY(float s, float tc, float uSpan, float spanEnv, float chordDist, float amp) {
  float a = abs(s);
  float w = u_phase - 1.55 * uSpan - 1.85 * chordDist;
  float stroke = (sin(w) - 0.10 * cos(2.0 * w)) * 0.96;
  float billow = 0.065 * uSpan * (1.0 - a) * smoothstep(0.25, 0.95, tc) * sin(u_phase - 2.2 * uSpan - 2.8 * chordDist);
  return amp * (spanEnv * stroke + billow);
}

vec3 wingPos(float s, float t, float side, float amp, float bend) {
  s = clamp(s, -1.0, 1.0);
  float tc = clamp(t, 0.0, 1.0);
  float a = abs(s);
  float uSpan = smoothSpan(s);
  float spanEnv = uSpan * pow(max(uSpan, 1e-4), 0.35);
  float zLe = leZ(s);
  float z0 = mix(zLe, teZ(s), tc);
  float chordDist = zLe - z0;
  float th = wingT(s) * prof(tc);
  float fy = flapY(s, tc, uSpan, spanEnv, chordDist, amp);
  float ripple = 0.032 * smoothstep(0.0, 0.08, a) * (1.0 - a) * sin(a * 11.0 - tc * 3.0) * tc * (1.0 - tc);
  float droop = 0.08 * sq(sin(a * PI)) - 0.12 * smoothstep(0.58, 1.0, a);
  float camber = 0.10 * sin(PI * tc) * (0.25 + 0.75 * smoothstep(0.0, 0.85, a)) * sqrt(max(0.0, 1.0 - a));
  float shoulder = 0.045 * exp(-sq((a - 0.17) / 0.12) - sq((tc - 0.30) / 0.19));
  vec2 sp = spineDisp(z0, amp, bend);
  float turnFlex = bend * 0.05 * s * uSpan;
  float y = (side > 0.0 ? th * (1.0 + shoulder / 0.18) : -0.6 * th) + droop + camber + 0.018 * a * a + fy + ripple + sp.y + turnFlex;
  float ribWave = sin(u_phase - 1.15 * uSpan);
  float arcPull = (0.36 * sq(amp * ribWave) + 0.035 * amp * ribWave) * uSpan * uSpan;
  float x = s * HALF_SPAN * (1.0 - arcPull) + sp.x;
  float sweepZ = -0.15 * amp * spanEnv * cos(u_phase - 1.45 * uSpan - 1.2 * chordDist);
  return vec3(x, y, z0 + sweepZ);
}

/* ---------------- whip tail ---------------- */

vec3 tailCenter(float tt, float amp, float bend) {
  float z0 = -0.71 - 0.84 * tt;
  vec2 sp = spineDisp(z0, amp, bend);
  float sway = amp * (0.2875 * sin(u_phase - 2.3 * tt) + 0.10 * sin(u_phase * 0.5 - 1.6 * tt)) * tt * (0.35 + 0.65 * tt);
  return vec3(
    sp.x - 0.14 * tt * tt + sway,
    -0.006 + 0.068 * tt + sp.y,
    z0
  );
}

void main() {
  float s = a_p.x;
  float t = a_p.y;
  float side = a_p.z;
  vec3 lp;
  vec3 lpRest;
  vec3 n;

  if (side > 1.5) {
    // tail tube
    float r = 0.019 * pow(max(1.0 - t, 0.0), 0.90) + 0.002;
    vec3 c = tailCenter(t, u_amp, u_bend);
    vec3 dir = normalize(tailCenter(min(t + 0.01, 1.0), u_amp, u_bend) - tailCenter(max(t - 0.01, 0.0), u_amp, u_bend));
    vec3 ref = vec3(0.0, 1.0, 0.0);
    vec3 bx = normalize(cross(ref, dir));
    vec3 by = cross(dir, bx);
    n = bx * cos(s) + by * sin(s);
    lp = c + n * r;

    vec3 cRest = tailCenter(t, 0.0, 0.0);
    lpRest = cRest + vec3(cos(s) * r, sin(s) * r, 0.0);
  } else {
    lp = wingPos(s, t, side, u_amp, u_bend);
    lpRest = wingPos(s, t, side, 0.0, 0.0);
    float e = 0.0035;
    vec3 ps = wingPos(s + e, t, side, u_amp, u_bend) - wingPos(s - e, t, side, u_amp, u_bend);
    vec3 pt = wingPos(s, t + e, side, u_amp, u_bend) - wingPos(s, t - e, side, u_amp, u_bend);
    n = cross(ps, pt);
    float ln = length(n);
    n = ln > 1e-7 ? n / ln : vec3(0.0, 1.0, 0.0);
    if (side < 0.0) n = -n;
  }

  vec4 wp = u_model * vec4(lp, 1.0);
  v_wpos = wp.xyz;
  // Lock stone veins & white-jade shoulders to rest anatomy so texture never slides
  v_local = lpRest;
  v_wnorm = (u_model * vec4(n, 0.0)).xyz;
  v_param = vec3(s, t, side);
  gl_Position = u_proj * u_view * wp;
}
`;

export const MANTA_FRAG = /* glsl */ `
precision highp float;

varying vec3 v_wpos;
varying vec3 v_wnorm;
varying vec3 v_param;
varying vec3 v_local;

uniform vec3 u_eye;
uniform vec3 u_fog;

float sq(float x) { return x * x; }

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// Sample two depths below the polished surface. The deeper inclusions shift
// with the refracted view ray and lose contrast in the denser green core.
float mineral(vec2 p) {
  vec2 warp = vec2(vnoise(p * 1.7 + 3.1), vnoise(p * 1.8 - 7.3));
  vec2 q = mat2(0.86, -0.5, 0.5, 0.86) * p + 0.23 * warp;
  float bloom = vnoise(q * vec2(2.6, 4.3));
  float fibre = vnoise(q * vec2(7.0, 12.0) + 2.6 * bloom);
  float silk = vnoise(q * vec2(18.0, 33.0) + warp * 3.5);
  return 0.60 * bloom + 0.27 * fibre + 0.13 * silk;
}

void main() {
  vec3 V = normalize(u_eye - v_wpos);
  vec3 N = normalize(v_wnorm);
  if (dot(N, V) < 0.0) N = -N;
  float side = v_param.z;
  bool wing = abs(side) < 1.5;
  vec3 L = normalize(vec3(-0.85, 0.67, 0.29));
  float facing = clamp(dot(N, V), 0.0, 1.0);
  float wrapped = clamp(0.54 + 0.46 * dot(N, L), 0.0, 1.0);
  float depth = wing ? (0.15 + 0.78 * sqrt(max(0.0, 1.0 - abs(v_param.x))))
                      * pow(max(0.0, sin(3.14159 * v_param.y)), 0.48)
                     : 0.30;
  vec2 p = v_local.xz + v_local.y * vec2(0.71, -0.94);
  vec3 inside = refract(-V, N, 0.62);
  // Narrow interlocking mineral boundaries are quieter than the larger
  // cloudy inclusions, but stay legible across the near wing and crown.
  vec2 cut = p * 7.0 + vec2(vnoise(p * 8.3), vnoise(p * 9.1 + 4.3)) * 0.85;
  float boundary = vnoise(cut) + 0.08 * vnoise(cut * 4.0);
  float vein = exp(-sq((boundary - 0.55) / 0.018)) * smoothstep(0.37, 0.65, vnoise(p * 4.0 + 2.0));
  float bed = mineral(p * 1.65 + inside.xz * (0.035 + 0.12 * depth));
  float cloud = mineral(p * 1.65);
  float cotton = smoothstep(0.22, 0.75, 0.30 * cloud + 0.70 * bed);
  float fissure = vnoise(p * 3.15 + 1.4 * bed) + 0.11 * vnoise(p * 17.0);
  float seam = exp(-sq((fissure - 0.51) / 0.029)) * smoothstep(0.47, 0.69, cloud);
  vec3 core = mix(vec3(0.37, 0.63, 0.51), vec3(0.89, 0.94, 0.86), 0.095 + 0.57 * cotton);
  // Cloudy white-jade shoulders sweep aft towards either side of the keel.
  // Leave a celadon channel between the two lobes of the chevron.
  float span = abs(v_param.x);
  float shoulderAxis = -0.26 + 0.82 * (1.0 - exp(-span * 6.0)) - 0.43 * span;
  float shoulderWidth = 0.043 + 0.14 * exp(-sq((span - 0.19) / 0.115));
  float shoulder = exp(-sq((v_local.z - shoulderAxis + 0.035 * (cloud - 0.5)) / shoulderWidth))
                 * smoothstep(0.018, 0.13, span) * (1.0 - smoothstep(0.60, 0.97, span));
  if (wing) core = mix(core, vec3(0.94, 0.955, 0.90), shoulder * 0.91);
  vec3 milk = vec3(0.88, 0.95, 0.90);
  // Single-scattering approximation: short paths transmit a pale warm
  // green, while the thicker keel absorbs more red and carries the inclusions.
  float transmitted = exp(-2.1 * depth) * (0.58 + 0.42 * wrapped);
  vec3 stone = mix(core, milk, transmitted * 0.84);
  stone = mix(stone, vec3(0.95, 0.96, 0.86), 0.19 * seam + 0.14 * vein);
  vec3 col = stone * (0.41 + 0.59 * wrapped);
  col += vec3(0.042, 0.061, 0.032) * (1.0 - facing) * (1.0 - depth);

  // Reflected studio lighting. The tall window supplies a crisp edge next
  // to a broad soft reflection, revealing the curvature of the polished stone.
  vec3 R = reflect(-V, N);
  vec3 U = normalize(vec3(0.90, -0.25, 0.28));
  vec3 panel = normalize(vec3(-0.27, 0.91, -0.30));
  vec3 delta = R - panel;
  float du = dot(delta, U);
  float dv = dot(delta, normalize(cross(panel, U)));
  float windowReflection = (1.0 - smoothstep(0.025, 0.11, abs(du)))
               * (1.0 - smoothstep(0.29, 0.49, abs(dv))) * max(dot(R, panel), 0.0);
  float haze = exp(-sq(du / 0.28) - sq(dv / 0.8));
  float rim = pow(1.0 - facing, 3.5);
  float strip = exp(-sq((R.x - 0.33) / 0.075)) * smoothstep(0.0, 0.8, R.y);
  col = mix(col, vec3(0.99, 1.0, 0.965), 0.48 * windowReflection + 0.10 * haze + 0.20 * strip);
  vec3 H = normalize(L + V);
  float gloss = pow(max(dot(N, H), 0.0), 85.0);
  float softKey = max(0.0, dot(R, normalize(vec3(0.25, 0.89, -0.38))));
  col = mix(col, vec3(1.0, 0.995, 0.96), 0.73 * gloss);
  col = mix(col, vec3(1.0, 1.0, 0.975), 0.50 * pow(softKey, 135.0));
  col = mix(col, mix(vec3(0.95, 0.98, 0.91), u_fog, 0.17), rim * 0.44);

  // Premultiplied edge transmission lets the real scene show through.
  float alpha = 1.0 - 0.25 * pow(1.0 - depth, 2.0) * (wing ? 1.0 : 0.3);
  gl_FragColor = vec4(col * alpha, alpha);
}
`;
