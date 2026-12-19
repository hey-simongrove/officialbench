import { MANTA_FRAG, MANTA_VERT } from "./manta-shaders";
import type { Mat4, Vec3 } from "./manta-math";

export interface MantaDrawParams {
  model: Mat4;
  view: Mat4;
  proj: Mat4;
  eye: Vec3;
  fog: Vec3;
  phase: number;
  amp: number;
  bend: number;
}

export interface MantaRenderer {
  resize: (cssW: number, cssH: number, dpr: number) => void;
  draw: (p: MantaDrawParams) => void;
  dispose: () => void;
}

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    if (process.env.NODE_ENV !== "production") {
      // eslint-disable-next-line no-console
      console.warn("[manta] shader compile failed", gl.getShaderInfoLog(sh));
    }
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

type Verts = number[];

/**
 * Adds a (rings x segments) tube-like patch where every vertex carries the
 * packed (uAround, uAlong, side) parameters the vertex shader understands.
 */
function addGrid(
  verts: Verts,
  idx: number[],
  rings: number,
  along: number,
  side: number,
  wrapped: boolean,
  flip: boolean
) {
  const base = verts.length / 3;
  const ringCount = wrapped ? rings + 1 : rings;
  for (let i = 0; i < ringCount; i++) {
    for (let j = 0; j < along; j++) {
      const uAround = wrapped ? (i / rings) * Math.PI * 2 : -Math.PI + (i / (rings - 1)) * Math.PI * 2;
      verts.push(uAround, j / (along - 1), side);
    }
  }
  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < along - 1; j++) {
      const a = base + i * along + j;
      const b = base + (i + 1) * along + j;
      const c = base + (i + 1) * along + j + 1;
      const d = base + i * along + j + 1;
      if (flip) idx.push(a, c, b, a, d, c);
      else idx.push(a, b, c, a, c, d);
    }
  }
}

/** One continuous disc (dorsal + ventral) and a tapered whip. */
function buildMesh() {
  const verts: Verts = [];
  const idx: number[] = [];

  const S = 161;
  const T = 48;

  for (const side of [1, -1]) {
    const base = verts.length / 3;
    for (let i = 0; i < S; i++) {
      const u = (i / (S - 1)) * 2 - 1;
      const s = Math.sign(u) * Math.pow(Math.abs(u), 1.12);
      for (let j = 0; j < T; j++) {
        const t = 0.5 - 0.5 * Math.cos((j / (T - 1)) * Math.PI);
        verts.push(s, t, side);
      }
    }
    for (let i = 0; i < S - 1; i++) {
      for (let j = 0; j < T - 1; j++) {
        const a = base + i * T + j;
        const b = base + (i + 1) * T + j;
        const c = base + (i + 1) * T + j + 1;
        const d = base + i * T + j + 1;
        if (side > 0) idx.push(a, b, c, a, c, d);
        else idx.push(a, c, b, a, d, c);
      }
    }
  }

  // tail
  addGrid(verts, idx, 14, 48, 2, true, true);

  return { verts: new Float32Array(verts), idx: new Uint16Array(idx) };
}

export function createMantaRenderer(
  canvas: HTMLCanvasElement
): MantaRenderer | null {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    powerPreference: "low-power",
    preserveDrawingBuffer: false,
  }) as WebGLRenderingContext | null;
  if (!gl) return null;

  const vs = compile(gl, gl.VERTEX_SHADER, MANTA_VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, MANTA_FRAG);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;

  const mesh = buildMesh();
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.verts, gl.STATIC_DRAW);
  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STATIC_DRAW);

  const aP = gl.getAttribLocation(prog, "a_p");
  const u = {
    model: gl.getUniformLocation(prog, "u_model"),
    view: gl.getUniformLocation(prog, "u_view"),
    proj: gl.getUniformLocation(prog, "u_proj"),
    phase: gl.getUniformLocation(prog, "u_phase"),
    amp: gl.getUniformLocation(prog, "u_amp"),
    bend: gl.getUniformLocation(prog, "u_bend"),
    eye: gl.getUniformLocation(prog, "u_eye"),
    fog: gl.getUniformLocation(prog, "u_fog"),
  };

  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  gl.clearColor(0, 0, 0, 0);

  return {
    resize(cssW, cssH, dpr) {
      const w = Math.max(1, Math.round(cssW * dpr));
      const h = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
    },
    draw(p) {
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.enableVertexAttribArray(aP);
      gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(u.model, false, p.model);
      gl.uniformMatrix4fv(u.view, false, p.view);
      gl.uniformMatrix4fv(u.proj, false, p.proj);
      gl.uniform1f(u.phase, p.phase);
      gl.uniform1f(u.amp, p.amp);
      gl.uniform1f(u.bend, p.bend);
      gl.uniform3fv(u.eye, p.eye);
      gl.uniform3fv(u.fog, p.fog);
      gl.drawElements(gl.TRIANGLES, mesh.idx.length, gl.UNSIGNED_SHORT, 0);
    },
    dispose() {
      gl.deleteBuffer(vbo);
      gl.deleteBuffer(ibo);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    },
  };
}
