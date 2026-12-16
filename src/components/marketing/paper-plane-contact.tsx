"use client";

import * as React from "react";
import { cn } from "@/lib/cn";

export type PaperPlaneData = { name: string; email: string; message: string };

export type PaperPlaneProps = {
  /** who the letter is addressed to */
  to?: string;
  onSubmit?: (data: PaperPlaneData) => void | Promise<void>;
  /** headline on the thank-you card */
  sentTitle?: string;
  placeholder?: string;
  /** colour of the send button and stamp */
  accent?: string;
  watermark?: boolean;
  watermarkHref?: string;
  className?: string;
  style?: React.CSSProperties;
};

const MOUSE_PX = [
  ".2222......2222.",
  "224422....224422",
  "244442....244442",
  "2244223333224422",
  ".22233333333222.",
  "..333333333333..",
  ".33305333305333.",
  ".33300333300333.",
  "1133333443333311",
  ".33333333333333.",
  "1133331331333311",
  "..333331133333..",
  "...3333333333...",
];
const MOUSE_COL = ["#141320", "#8e88a8", "#cfcbe3", "#ecebf7", "#ff8cc0", "#ffffff"];

function MouseLogo({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={(size * 13) / 16}
      viewBox="0 0 16 13"
      shapeRendering="crispEdges"
      aria-hidden
    >
      {MOUSE_PX.flatMap((row, y) =>
        row
          .split("")
          .map((c, x) =>
            c === "." ? null : (
              <rect
                key={`${x}-${y}`}
                x={x}
                y={y}
                width="1.02"
                height="1.02"
                fill={MOUSE_COL[Number(c)] ?? "#ffffff"}
              />
            )
          )
      )}
    </svg>
  );
}

function Watermark({ href }: { href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Made with MouseUI — open mouseui.21st.dev"
      className="pp-wm group flex items-center gap-2 rounded-full border py-1 pr-3 pl-1 no-underline backdrop-blur-md transition-[padding,box-shadow] duration-500 ease-[cubic-bezier(.2,.8,.2,1)] outline-none hover:pr-2 focus-visible:ring-2"
    >
      <span
        className="grid h-7 w-7 place-items-center rounded-full transition-transform duration-500 group-hover:rotate-[-8deg]"
        style={{ background: "linear-gradient(140deg,#3a1f4a,#0d0b16)" }}
      >
        <MouseLogo />
      </span>
      <span className="text-[13px] font-semibold tracking-[-0.02em]">
        Mouse<span style={{ color: "#c86bff" }}>UI</span>
      </span>
      <span className="grid max-w-0 grid-flow-col items-center gap-1 overflow-hidden font-mono text-[11px] whitespace-nowrap opacity-0 transition-[max-width,opacity] duration-500 ease-[cubic-bezier(.2,.8,.2,1)] group-hover:max-w-[180px] group-hover:opacity-100 group-focus-visible:max-w-[180px] group-focus-visible:opacity-100">
        <span className="mx-1 h-3.5 w-px bg-current opacity-30" />
        mouseui.21st.dev ↗
      </span>
    </a>
  );
}

type V3 = [number, number, number];
type M4 = Float32Array;

function rotAbout(p: V3, a: V3, u: V3, th: number): V3 {
  const vx = p[0] - a[0];
  const vy = p[1] - a[1];
  const vz = p[2] - a[2];
  const c = Math.cos(th);
  const s = Math.sin(th);
  const cx = u[1] * vz - u[2] * vy;
  const cy = u[2] * vx - u[0] * vz;
  const cz = u[0] * vy - u[1] * vx;
  const d = (u[0] * vx + u[1] * vy + u[2] * vz) * (1 - c);
  return [
    a[0] + vx * c + cx * s + u[0] * d,
    a[1] + vy * c + cy * s + u[1] * d,
    a[2] + vz * c + cz * s + u[2] * d,
  ];
}

function m4(): M4 {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}
function mul(a: M4, b: M4): M4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += (a[k * 4 + r] ?? 0) * (b[c * 4 + k] ?? 0);
      o[c * 4 + r] = s;
    }
  return o;
}
function tr(x: number, y: number, z: number): M4 {
  const m = m4();
  m[12] = x;
  m[13] = y;
  m[14] = z;
  return m;
}
function rx(t: number): M4 {
  const m = m4();
  const c = Math.cos(t);
  const s = Math.sin(t);
  m[5] = c;
  m[6] = s;
  m[9] = -s;
  m[10] = c;
  return m;
}
function ry(t: number): M4 {
  const m = m4();
  const c = Math.cos(t);
  const s = Math.sin(t);
  m[0] = c;
  m[2] = -s;
  m[8] = s;
  m[10] = c;
  return m;
}
function rz(t: number): M4 {
  const m = m4();
  const c = Math.cos(t);
  const s = Math.sin(t);
  m[0] = c;
  m[1] = s;
  m[4] = -s;
  m[5] = c;
  return m;
}
function sc(k: number): M4 {
  const m = m4();
  m[0] = m[5] = m[10] = k;
  return m;
}
function persp(fov: number, asp: number, n: number, f: number): M4 {
  const m = new Float32Array(16);
  const t = 1 / Math.tan(fov / 2);
  m[0] = t / asp;
  m[5] = t;
  m[10] = (f + n) / (n - f);
  m[11] = -1;
  m[14] = (2 * f * n) / (n - f);
  return m;
}
function xf(m: M4, p: V3): V3 {
  const x = p[0];
  const y = p[1];
  const z = p[2];
  const w = (m[3] ?? 0) * x + (m[7] ?? 0) * y + (m[11] ?? 0) * z + (m[15] ?? 1);
  return [
    ((m[0] ?? 0) * x + (m[4] ?? 0) * y + (m[8] ?? 0) * z + (m[12] ?? 0)) / w,
    ((m[1] ?? 0) * x + (m[5] ?? 0) * y + (m[9] ?? 0) * z + (m[13] ?? 0)) / w,
    ((m[2] ?? 0) * x + (m[6] ?? 0) * y + (m[10] ?? 0) * z + (m[14] ?? 0)) / w,
  ];
}

type Vert = { u: number; v: number; st: V3[] };
type Rot = {
  side: (p: V3) => boolean;
  axisA: V3;
  axisU: V3;
  th: number;
  lift: number;
  dist: (p: V3) => number;
};
type Stage = { rots: Rot[] };

function buildPlane(W: number, H: number) {
  const hw = W / 2;
  const hh = H / 2;
  const verts: Vert[] = [];
  let tris: number[][] = [];
  const GX = 4;
  const GY = 5;
  for (let j = 0; j <= GY; j++)
    for (let i = 0; i <= GX; i++) {
      const x = -hw + (W * i) / GX;
      const y = -hh + (H * j) / GY;
      verts.push({ u: i / GX, v: j / GY, st: [[x, y, 0]] });
    }
  for (let j = 0; j < GY; j++)
    for (let i = 0; i < GX; i++) {
      const a = j * (GX + 1) + i;
      const b = a + 1;
      const c = a + GX + 2;
      const d = a + GX + 1;
      tris.push([a, b, c], [a, c, d]);
    }

  let edgeCache: Record<string, number> = {};

  const split = (ls: number, a: [number, number], d: [number, number]) => {
    edgeCache = {};
    const sd = (i: number) => {
      const p = verts[i]!.st[ls]!;
      return d[0] * (p[1] - a[1]) - d[1] * (p[0] - a[0]);
    };
    const mid = (i: number, j: number) => {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      const hit = edgeCache[key];
      if (hit !== undefined) return hit;
      const si = sd(i);
      const sj = sd(j);
      const t = si / (si - sj);
      const A = verts[i]!;
      const B = verts[j]!;
      const st: V3[] = A.st.map((p, k) => {
        const bp = B.st[k]!;
        return [
          p[0] + (bp[0] - p[0]) * t,
          p[1] + (bp[1] - p[1]) * t,
          p[2] + (bp[2] - p[2]) * t,
        ];
      });
      verts.push({ u: A.u + (B.u - A.u) * t, v: A.v + (B.v - A.v) * t, st });
      edgeCache[key] = verts.length - 1;
      return verts.length - 1;
    };
    const out: number[][] = [];
    const eps = 0.01;
    for (const t of tris) {
      const s = t.map(sd);
      if (s.every((x) => x >= -eps) || s.every((x) => x <= eps)) {
        out.push(t);
        continue;
      }
      const pos: number[] = [];
      const neg: number[] = [];
      for (let k = 0; k < 3; k++) {
        const i = t[k]!;
        const j = t[(k + 1) % 3]!;
        const si = s[k]!;
        const sj = s[(k + 1) % 3]!;
        if (si >= -eps) pos.push(i);
        if (si <= eps) neg.push(i);
        if ((si > eps && sj < -eps) || (si < -eps && sj > eps)) {
          const m = mid(i, j);
          pos.push(m);
          neg.push(m);
        }
      }
      for (const poly of [pos, neg])
        for (let k = 1; k < poly.length - 1; k++)
          out.push([poly[0]!, poly[k]!, poly[k + 1]!]);
    }
    tris = out;
  };

  const sideFn = (
    ls: number,
    a: [number, number],
    d: [number, number],
    probe: [number, number]
  ) => {
    const sgn = Math.sign(d[0] * (probe[1] - a[1]) - d[1] * (probe[0] - a[0]));
    return {
      side: (p: V3) => sgn * (d[0] * (p[1] - a[1]) - d[1] * (p[0] - a[0])) > 0.01,
      dist: (p: V3) => Math.abs(d[0] * (p[1] - a[1]) - d[1] * (p[0] - a[0])),
      ls,
    };
  };

  const norm = (x: number, y: number): [number, number] => {
    const l = Math.hypot(x, y);
    return [x / l, y / l];
  };

  const stages: Stage[] = [];
  const sideStage: number[][] = [];

  const signFor = (a: V3, u: V3, probe: V3, wantUp: boolean) => {
    const r = rotAbout(probe, a, u, Math.PI / 2);
    return r[2] > probe[2] === wantUp ? 1 : -1;
  };

  const addStage = (
    defs: {
      ls: number;
      a: [number, number];
      d: [number, number];
      probe: [number, number];
      th: number;
      lift: number;
      axis?: (st: number) => { A: V3; U: V3 };
      up: boolean;
    }[]
  ) => {
    const k = stages.length;
    for (const df of defs) split(df.ls, df.a, df.d);
    const rots: Rot[] = [];
    const lsList: number[] = [];
    for (const df of defs) {
      const sf = sideFn(df.ls, df.a, df.d, df.probe);
      const ax = df.axis
        ? df.axis(k)
        : { A: [df.a[0], df.a[1], 0] as V3, U: [df.d[0], df.d[1], 0] as V3 };
      const probe3: V3 = [df.probe[0], df.probe[1], 0];
      const sgn = signFor(
        ax.A,
        ax.U,
        df.axis ? rotAbout(probe3, [0, 0, 0], [0, 1, 0], 0) : probe3,
        df.up
      );
      rots.push({
        side: sf.side,
        dist: sf.dist,
        axisA: ax.A,
        axisU: ax.U,
        th: df.th * sgn,
        lift: df.lift,
      });
      lsList.push(df.ls);
    }
    stages.push({ rots });
    sideStage.push(lsList);
    for (const vt of verts) {
      const prev = vt.st[k]!;
      let next = prev;
      for (let r = 0; r < rots.length; r++) {
        const R = rots[r]!;
        const sp = vt.st[lsList[r]!]!;
        if (R.side(sp)) {
          next = rotAbout(prev, R.axisA, R.axisU, R.th);
          if (R.lift) {
            next = [next[0], next[1], next[2] + R.lift * Math.min(1, R.dist(sp) / 18)];
          }
          break;
        }
      }
      vt.st[k + 1] = next;
    }
  };

  const L1 = norm(-hw, -hw);
  const R1 = norm(hw, -hw);
  addStage([
    { ls: 0, a: [0, hh], d: L1, probe: [-hw, hh], th: Math.PI, lift: 1.4, up: true },
    { ls: 0, a: [0, hh], d: R1, probe: [hw, hh], th: Math.PI, lift: 1.4, up: true },
  ]);

  const b = Math.tan(Math.PI / 8);
  addStage([
    {
      ls: 1,
      a: [0, hh],
      d: norm(-b, -1),
      probe: [-hw, -hh * 0.2],
      th: Math.PI,
      lift: 3.2,
      up: true,
    },
    {
      ls: 1,
      a: [0, hh],
      d: norm(b, -1),
      probe: [hw, -hh * 0.2],
      th: Math.PI,
      lift: 3.2,
      up: true,
    },
  ]);

  const keel = (80 * Math.PI) / 180;
  addStage([
    { ls: 2, a: [0, 0], d: [0, 1], probe: [-hw, 0], th: keel, lift: 0, up: true },
    { ls: 2, a: [0, 0], d: [0, -1], probe: [hw, 0], th: keel, lift: 0, up: true },
  ]);

  const dk = Math.max(14, W * 0.1);
  const s3 = stages[2]!;
  const hingeL = rotAbout(
    [-dk, 0, 0],
    s3.rots[0]!.axisA,
    s3.rots[0]!.axisU,
    s3.rots[0]!.th
  );
  const hingeR = rotAbout(
    [dk, 0, 0],
    s3.rots[1]!.axisA,
    s3.rots[1]!.axisU,
    s3.rots[1]!.th
  );
  const wingTh = keel;
  addStage([
    {
      ls: 2,
      a: [-dk, 0],
      d: [0, 1],
      probe: [-hw, 0],
      th: wingTh,
      lift: 0,
      axis: () => ({ A: hingeL, U: [0, 1, 0] }),
      up: false,
    },
    {
      ls: 2,
      a: [dk, 0],
      d: [0, -1],
      probe: [hw, 0],
      th: wingTh,
      lift: 0,
      axis: () => ({ A: hingeR, U: [0, 1, 0] }),
      up: false,
    },
  ]);

  for (let r = 0; r < 2; r++) {
    const R = stages[3]!.rots[r]!;
    const tip = rotAbout(
      r === 0 ? [-hw, 0, 0] : [hw, 0, 0],
      s3.rots[r]!.axisA,
      s3.rots[r]!.axisU,
      s3.rots[r]!.th
    );
    const a1 = rotAbout(tip, R.axisA, R.axisU, R.th);
    const a2 = rotAbout(tip, R.axisA, R.axisU, -R.th);
    if (Math.abs(a2[2] - R.axisA[2]) < Math.abs(a1[2] - R.axisA[2])) {
      R.th = -R.th;
    }
  }

  for (const vt of verts) {
    const prev = vt.st[3]!;
    let next = prev;
    for (let r = 0; r < 2; r++) {
      const R = stages[3]!.rots[r]!;
      if (R.side(vt.st[2]!)) {
        next = rotAbout(prev, R.axisA, R.axisU, R.th);
        break;
      }
    }
    vt.st[4] = next;
  }

  const idx = new Uint16Array(tris.flat());
  const uv = new Float32Array(verts.length * 2);
  verts.forEach((v, i) => {
    uv[i * 2] = v.u;
    uv[i * 2 + 1] = v.v;
  });

  const pose = (s: number, t: number, out: Float32Array) => {
    for (let i = 0; i < verts.length; i++) {
      const vt = verts[i]!;
      let p = vt.st[s]!;
      if (s < 4 && t > 0) {
        const st = stages[s]!;
        const ls = sideStage[s]!;
        for (let r = 0; r < st.rots.length; r++) {
          const R = st.rots[r]!;
          const sp = vt.st[ls[r]!]!;
          if (R.side(sp)) {
            p = rotAbout(p, R.axisA, R.axisU, R.th * t);
            if (R.lift) {
              p = [p[0], p[1], p[2] + R.lift * t * Math.min(1, R.dist(sp) / 18)];
            }
            break;
          }
        }
      }
      out[i * 3] = p[0];
      out[i * 3 + 1] = p[1];
      out[i * 3 + 2] = p[2];
    }
    return out;
  };

  return { count: verts.length, idx, uv, pose, nose: [0, hh, 0] as V3 };
}

function wrap(c: CanvasRenderingContext2D, text: string, maxW: number) {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const w of para.split(/\s+/)) {
      const t = line ? `${line} ${w}` : w;
      if (c.measureText(t).width > maxW && line) {
        out.push(line);
        line = w;
      } else line = t;
    }
    out.push(line);
  }
  return out;
}

function drawLetter(
  cv: HTMLCanvasElement,
  W: number,
  H: number,
  dpr: number,
  d: PaperPlaneData,
  to: string,
  accent: string
) {
  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  const c = cv.getContext("2d")!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = "#fbf9f4";
  c.fillRect(0, 0, W, H);
  for (let i = 0; i < (W * H) / 18; i++) {
    c.fillStyle = Math.random() < 0.5 ? "rgba(120,100,70,.05)" : "rgba(255,255,255,.6)";
    c.fillRect(Math.random() * W, Math.random() * H, 1, 1);
  }
  const pad = W * 0.09;
  c.strokeStyle = "rgba(60,90,160,.13)";
  c.lineWidth = 1;
  for (let y = H * 0.3; y < H - pad * 0.8; y += 30) {
    c.beginPath();
    c.moveTo(pad, y);
    c.lineTo(W - pad, y);
    c.stroke();
  }
  const sw = W * 0.16;
  const sh = sw * 1.2;
  const sx = W - pad - sw;
  const sy = pad * 0.8;
  c.fillStyle = "#fff";
  c.fillRect(sx - 3, sy - 3, sw + 6, sh + 6);
  c.fillStyle = accent;
  c.fillRect(sx, sy, sw, sh);
  c.fillStyle = "rgba(255,255,255,.92)";
  c.beginPath();
  const cx = sx + sw / 2;
  const cy = sy + sh * 0.46;
  const k = sw * 0.28;
  c.moveTo(cx - k, cy + k * 0.2);
  c.lineTo(cx + k, cy - k * 0.6);
  c.lineTo(cx - k * 0.1, cy + k * 0.7);
  c.closePath();
  c.fill();
  c.font = `600 ${sw * 0.13}px Geist, ui-sans-serif, sans-serif`;
  c.textAlign = "center";
  c.fillText("AIR MAIL", cx, sy + sh * 0.88);
  c.textAlign = "left";
  c.fillStyle = "rgba(30,30,40,.45)";
  c.font = `500 ${Math.max(10, W * 0.026)}px "Geist Mono", ui-monospace, monospace`;
  c.fillText(`TO · ${to.toUpperCase()}`, pad, pad * 1.1);
  c.fillText(
    new Date()
      .toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
      .toUpperCase(),
    pad,
    pad * 1.1 + W * 0.04
  );
  c.fillStyle = "#1d2433";
  c.font = `600 ${W * 0.07}px Caveat, "Segoe Print", cursive`;
  c.fillText(`Dear ${to},`, pad, H * 0.3 - 8);
  c.font = `500 ${W * 0.058}px Caveat, "Segoe Print", cursive`;
  const lines = wrap(c, d.message || "…", W - pad * 2);
  lines
    .slice(0, Math.floor((H * 0.5) / 30))
    .forEach((l, i) => c.fillText(l, pad, H * 0.3 + 30 * (i + 1) - 8));
  c.font = `600 ${W * 0.062}px Caveat, "Segoe Print", cursive`;
  c.textAlign = "right";
  c.fillText(`— ${d.name || "a friend"}`, W - pad, H - pad * 1.25);
  c.font = `500 ${Math.max(10, W * 0.026)}px "Geist Mono", ui-monospace, monospace`;
  c.fillStyle = "rgba(30,30,40,.45)";
  c.fillText(d.email, W - pad, H - pad * 0.7);
}

const VS = `#version 300 es
in vec3 p; in vec2 uv; uniform mat4 mv; uniform mat4 pr; out vec2 vUv; out vec3 vP;
void main(){ vUv = uv; vec4 w = mv * vec4(p,1.); vP = w.xyz; gl_Position = pr * w; }`;
const FS = `#version 300 es
precision highp float; in vec2 vUv; in vec3 vP; uniform sampler2D tx; uniform float fade; out vec4 o;
void main(){
  vec3 n = normalize(cross(dFdx(vP), dFdy(vP)));
  vec3 L = normalize(vec3(-.55,.35,.76));
  float d = abs(dot(n, L));
  float sh = .6 + .44 * d + .06 * pow(d, 30.);
  vec3 c = gl_FrontFacing ? texture(tx, vUv).rgb : vec3(.958,.948,.93);
  o = vec4(c * sh, fade);
}`;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

function fly(rect: DOMRect, tex: HTMLCanvasElement, onDone: () => void) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const wrapEl = document.createElement("div");
  wrapEl.style.cssText = "position:fixed;inset:0;z-index:2147483000;pointer-events:none";
  const cv = document.createElement("canvas");
  cv.width = Math.round(vw * dpr);
  cv.height = Math.round(vh * dpr);
  cv.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
  const trail = document.createElement("canvas");
  trail.width = cv.width;
  trail.height = cv.height;
  trail.style.cssText = cv.style.cssText;
  wrapEl.appendChild(trail);
  wrapEl.appendChild(cv);
  document.body.appendChild(wrapEl);

  const gl = cv.getContext("webgl2", {
    antialias: true,
    premultipliedAlpha: false,
    alpha: true,
  });
  if (!gl) {
    wrapEl.remove();
    onDone();
    return () => {};
  }
  const sh = (t: number, s: string) => {
    const x = gl.createShader(t)!;
    gl.shaderSource(x, s);
    gl.compileShader(x);
    return x;
  };
  const pg = gl.createProgram()!;
  gl.attachShader(pg, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(pg, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(pg);
  gl.useProgram(pg);

  const W = rect.width;
  const H = rect.height;
  const P = buildPlane(W, H);
  const pos = new Float32Array(P.count * 3);
  const pb = gl.createBuffer();
  const ub = gl.createBuffer();
  const ib = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, ub);
  gl.bufferData(gl.ARRAY_BUFFER, P.uv, gl.STATIC_DRAW);
  const aUv = gl.getAttribLocation(pg, "uv");
  gl.enableVertexAttribArray(aUv);
  gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, pb);
  gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
  const aP = gl.getAttribLocation(pg, "p");
  gl.enableVertexAttribArray(aP);
  gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, P.idx, gl.STATIC_DRAW);

  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tex);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const fov = (30 * Math.PI) / 180;
  const D = vh / 2 / Math.tan(fov / 2);
  const pr = persp(fov, vw / vh, 20, D * 6);
  const view = tr(0, 0, -D);
  const uMv = gl.getUniformLocation(pg, "mv");
  const uPr = gl.getUniformLocation(pg, "pr");
  const uFade = gl.getUniformLocation(pg, "fade");
  gl.uniformMatrix4fv(uPr, false, pr);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.viewport(0, 0, cv.width, cv.height);

  const cx0 = rect.left + W / 2 - vw / 2;
  const cy0 = vh / 2 - (rect.top + H / 2);
  const tc = trail.getContext("2d")!;
  const pts: [number, number][] = [];

  const T = {
    f1: [0.15, 0.75] as const,
    f2: [0.8, 1.35] as const,
    f3: [1.4, 1.9] as const,
    f4: [1.95, 2.35] as const,
    tilt: [1.2, 2.3] as const,
    launch: [2.55, 3.75] as const,
  };
  const span = (r: readonly [number, number], s: number) =>
    clamp01((s - r[0]) / (r[1] - r[0]));
  const t0 = performance.now();
  let raf = 0;
  let done = false;
  const frame = (now: number) => {
    const s = (now - t0) / 1000;
    let stage = 0;
    let prog = 0;
    if (s >= T.f4[0]) {
      stage = 3;
      prog = ease(span(T.f4, s));
    } else if (s >= T.f3[0]) {
      stage = 2;
      prog = ease(span(T.f3, s));
    } else if (s >= T.f2[0]) {
      stage = 1;
      prog = ease(span(T.f2, s));
    } else {
      stage = 0;
      prog = ease(span(T.f1, s));
    }
    if (prog >= 1 && stage < 3) {
      stage++;
      prog = 0;
    }
    if (stage === 3 && prog >= 1) {
      stage = 4;
      prog = 0;
    }
    P.pose(stage, prog, pos);
    gl.bindBuffer(gl.ARRAY_BUFFER, pb);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);

    const tl = ease(span(T.tilt, s));
    const ln = span(T.launch, s);
    const pitch = ((-58 * Math.PI) / 180) * tl;
    const yaw = ((-38 * Math.PI) / 180) * tl;
    const roll = Math.sin(s * 7) * 0.16 * ln * (1 - ln) * 4 - ((6 * Math.PI) / 180) * tl;
    const k = 1 - 0.12 * tl;
    const lift = -H * 0.22 * tl;
    const dist =
      ln < 0.14
        ? -50 * Math.sin((ln / 0.14) * Math.PI * 0.5)
        : -50 + Math.pow((ln - 0.14) / 0.86, 2.2) * Math.max(vw, vh) * 2.4;
    const rot = mul(rz(yaw), mul(rx(pitch), ry(roll)));
    const dir = xf(rot, [0, 1, 0]);
    const base = tr(cx0 + dir[0] * dist, cy0 + dir[1] * dist, dir[2] * dist);
    const model = mul(base, mul(rot, mul(sc(k), tr(0, lift / k, 0))));
    const mv = mul(view, model);
    gl.uniformMatrix4fv(uMv, false, mv);
    gl.uniform1f(uFade, 1 - clamp01((ln - 0.85) / 0.15));
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, P.idx.length, gl.UNSIGNED_SHORT, 0);

    if (ln > 0.12) {
      const tail = xf(mul(pr, mv), [0, -H * 0.35, 0]);
      pts.push([
        (tail[0] * 0.5 + 0.5) * trail.width,
        (0.5 - tail[1] * 0.5) * trail.height,
      ]);
    }
    tc.clearRect(0, 0, trail.width, trail.height);
    {
      const c = xf(mul(pr, mv), [0, H * 0.05, 0]);
      const px = (c[0] * 0.5 + 0.5) * trail.width;
      const py = (0.5 - c[1] * 0.5) * trail.height;
      const up = tl * 0.6 + ln * 2;
      const r = (W * 0.32 * (1 - 0.35 * tl) + up * 40) * dpr;
      const a = 0.22 * (1 - clamp01(ln * 1.6)) * clamp01(s / 0.3);
      if (a > 0.003) {
        const ox = (18 + up * 60) * dpr;
        const oy = (26 + up * 80) * dpr;
        const g = tc.createRadialGradient(px + ox, py + oy, 0, px + ox, py + oy, r);
        g.addColorStop(0, `rgba(40,30,10,${a.toFixed(3)})`);
        g.addColorStop(1, "rgba(40,30,10,0)");
        tc.fillStyle = g;
        tc.beginPath();
        tc.ellipse(px + ox, py + oy, r, r * 0.62, -0.5, 0, Math.PI * 2);
        tc.fill();
      }
    }
    if (pts.length > 1) {
      tc.lineWidth = 2.2 * dpr;
      tc.setLineDash([2 * dpr, 9 * dpr]);
      tc.lineCap = "round";
      tc.strokeStyle = `rgba(110,120,150,${(0.55 * (1 - clamp01((s - T.launch[1] + 0.1) / 0.8))).toFixed(3)})`;
      tc.beginPath();
      tc.moveTo(pts[0]![0], pts[0]![1]);
      for (let i = 1; i < pts.length; i++) tc.lineTo(pts[i]![0], pts[i]![1]);
      tc.stroke();
    }
    if (s > T.launch[0] + 0.9 && !done) {
      done = true;
      onDone();
    }
    if (s < T.launch[1] + 0.9) raf = requestAnimationFrame(frame);
    else wrapEl.remove();
  };
  raf = requestAnimationFrame(frame);
  return () => {
    cancelAnimationFrame(raf);
    wrapEl.remove();
  };
}

type Phase = "write" | "folding" | "sent";

export function PaperPlane({
  to = "CertiDesk",
  onSubmit,
  sentTitle = "Your letter is in the air",
  placeholder = "Write anything — a question, a demo request, an idea…",
  accent = "#e0523f",
  watermark = false,
  watermarkHref = "https://mouseui.21st.dev",
  className,
  style,
}: PaperPlaneProps) {
  const sc2 = `pp${React.useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [phase, setPhase] = React.useState<Phase>("write");
  const [data, setData] = React.useState<PaperPlaneData>({
    name: "",
    email: "",
    message: "",
  });
  const [err, setErr] = React.useState("");
  const [shake, setShake] = React.useState(0);
  const cardRef = React.useRef<HTMLFormElement | null>(null);
  const stop = React.useRef<null | (() => void)>(null);

  React.useEffect(() => () => stop.current?.(), []);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data.message.trim()) {
      setErr("Write a few words first.");
      setShake((s) => s + 1);
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(data.email)) {
      setErr("Add an email so the reply can find you.");
      setShake((s) => s + 1);
      return;
    }
    setErr("");
    const card = cardRef.current;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    Promise.resolve(onSubmit?.(data)).catch(() => {});
    if (!card || reduced) {
      setPhase("sent");
      return;
    }
    try {
      await (document as Document & { fonts?: FontFaceSet }).fonts?.load(
        '600 30px "Caveat"'
      );
    } catch {
      // ignore font load errors
    }
    const rect = card.getBoundingClientRect();
    const tex = document.createElement("canvas");
    drawLetter(
      tex,
      rect.width,
      rect.height,
      Math.min(2, window.devicePixelRatio || 1),
      data,
      to,
      accent
    );
    setPhase("folding");
    stop.current = fly(rect, tex, () => setPhase("sent"));
  };

  const reset = () => {
    setData({ name: data.name, email: data.email, message: "" });
    setPhase("write");
  };

  const css = `
@import url('https://fonts.googleapis.com/css2?family=Caveat:wght@500;600&family=Geist:wght@400;500;600&family=Geist+Mono:wght@500&display=swap');
.${sc2}{--ac:${accent};font-family:Geist,ui-sans-serif,system-ui,sans-serif;container-type:inline-size}
.${sc2} .pp-slot{position:relative;width:100%;max-width:440px;margin:0 auto;aspect-ratio:440/560}
.${sc2} .pp-paper{position:absolute;inset:0;display:flex;flex-direction:column;padding:9% 9% 7%;background:#fbf9f4;color:#1d2433;border-radius:4px;box-shadow:0 1px 0 rgba(0,0,0,.04),0 24px 50px -28px rgba(40,30,10,.45),0 2px 6px rgba(40,30,10,.08);
  background-image:repeating-linear-gradient(transparent 0 29px,rgba(60,90,160,.13) 29px 30px);background-position:0 calc(30% - 9px);background-size:100% 100%}
.${sc2} .pp-paper[data-hide]{visibility:hidden}
.${sc2} .pp-paper[data-shake]{animation:${sc2}sh .45s cubic-bezier(.3,1.6,.5,1)}
@keyframes ${sc2}sh{20%{transform:translateX(-8px) rotate(-.6deg)}50%{transform:translateX(7px) rotate(.5deg)}80%{transform:translateX(-3px)}}
.${sc2} .pp-meta{font-family:"Geist Mono",ui-monospace,monospace;font-size:clamp(9px,2.6cqw,11.5px);letter-spacing:.06em;color:rgba(30,30,40,.45);line-height:1.6}
.${sc2} .pp-stamp{position:absolute;right:9%;top:6.5%;width:16%;aspect-ratio:1/1.2;background:var(--ac);outline:3px solid #fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6%;color:#fff;font-size:clamp(7px,2cqw,9px);font-weight:600;letter-spacing:.06em;box-shadow:0 2px 6px rgba(0,0,0,.12);transform:rotate(3deg)}
.${sc2} .pp-stamp svg{width:46%}
.${sc2} .pp-dear{margin-top:auto;margin-bottom:0;font-family:Caveat,"Segoe Print",cursive;font-weight:600;font-size:clamp(24px,7cqw,31px);line-height:30px}
.${sc2} .pp-msg{all:unset;display:block;width:100%;flex:1;min-height:0;margin-top:0;font-family:Caveat,"Segoe Print",cursive;font-weight:500;font-size:clamp(20px,5.8cqw,25.5px);line-height:30px;color:#1d2433;resize:none;white-space:pre-wrap;overflow:auto}
.${sc2} .pp-msg::placeholder{color:rgba(29,36,51,.32)}
.${sc2} .pp-row{display:flex;gap:10px;margin-top:10px}
.${sc2} .pp-in{all:unset;box-sizing:border-box;flex:1;min-width:0;height:36px;border-bottom:1.5px dashed rgba(29,36,51,.22);font-size:14px;color:#1d2433;padding:0 2px;transition:border-color .2s}
.${sc2} .pp-in::placeholder{color:rgba(29,36,51,.38)}
.${sc2} .pp-in:focus{border-bottom-color:var(--ac)}
.${sc2} .pp-msg:focus-visible{outline:none}
.${sc2} .pp-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:14px}
.${sc2} .pp-err{font-size:12.5px;color:var(--ac);min-height:1em}
.${sc2} .pp-send{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 18px 0 16px;border-radius:999px;background:#1d2433;color:#fbf9f4;font-size:14.5px;font-weight:600;cursor:pointer;white-space:nowrap;box-shadow:0 10px 20px -10px rgba(29,36,51,.7);transition:transform .25s cubic-bezier(.3,1.6,.5,1),background .2s}
.${sc2} .pp-send:hover{transform:translateY(-2px);background:color-mix(in oklab,#1d2433,var(--ac) 22%)}
.${sc2} .pp-send:hover svg{transform:translate(3px,-3px) rotate(-6deg)}
.${sc2} .pp-send svg{width:18px;height:18px;transition:transform .35s cubic-bezier(.3,1.6,.5,1)}
.${sc2} .pp-send:focus-visible{outline:2px solid var(--ac);outline-offset:3px}
.${sc2} .pp-sent{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:14px;padding:10%;border-radius:22px;background:color-mix(in oklab,var(--ac),#fff 92%);color:#1d2433;box-shadow:inset 0 0 0 1.5px color-mix(in oklab,var(--ac),transparent 75%);animation:${sc2}in .7s cubic-bezier(.2,.9,.2,1) both}
.dark .${sc2} .pp-sent,.${sc2}.dark .pp-sent{background:color-mix(in oklab,var(--ac),#111 88%);color:#f4f1ea}
@keyframes ${sc2}in{from{opacity:0;transform:scale(.94) translateY(10px)}}
.${sc2} .pp-sent h3{margin:0;font-family:Caveat,cursive;font-weight:600;font-size:clamp(30px,9cqw,42px);line-height:1}
.${sc2} .pp-sent p{margin:0;font-size:14px;line-height:1.5;opacity:.7;max-width:30ch}
.${sc2} .pp-dots{display:flex;gap:6px}
.${sc2} .pp-dots i{width:6px;height:6px;border-radius:50%;background:var(--ac);opacity:.25;animation:${sc2}dot 1.4s ease-in-out infinite}
.${sc2} .pp-dots i:nth-child(2){animation-delay:.15s}.${sc2} .pp-dots i:nth-child(3){animation-delay:.3s}
@keyframes ${sc2}dot{40%{opacity:1;transform:translateY(-3px)}}
.${sc2} .pp-again{all:unset;cursor:pointer;margin-top:6px;font-size:13.5px;font-weight:600;padding:9px 16px;border-radius:99px;box-shadow:inset 0 0 0 1.5px currentColor;opacity:.85}
.${sc2} .pp-again:hover{opacity:1}
.${sc2} .pp-again:focus-visible{outline:2px solid var(--ac);outline-offset:3px}
.${sc2} .pp-wm{background:rgba(255,253,247,.7);color:#111;border-color:rgba(0,0,0,.08)}
.dark .${sc2} .pp-wm,.${sc2}.dark .pp-wm{background:rgba(20,20,20,.6);color:#f3f1ea;border-color:rgba(255,255,255,.1)}
`;

  return (
    <div className={cn(sc2, "w-full", className)} style={style}>
      <style>{css}</style>
      <div className="pp-slot">
        {phase !== "sent" ? (
          <form
            ref={cardRef}
            key={shake}
            className="pp-paper"
            data-hide={phase === "folding" ? "" : undefined}
            data-shake={shake ? "" : undefined}
            onSubmit={send}
            aria-label={`Letter to ${to}`}
            noValidate
          >
            <div className="pp-meta">
              TO · {to.toUpperCase()}
              <br />
              {new Date()
                .toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })
                .toUpperCase()}
            </div>
            <div className="pp-stamp" aria-hidden>
              <svg viewBox="0 0 24 24" fill="currentColor">
                <path d="M2 12.5L22 4l-6.5 17-4-7.5z" />
              </svg>
              AIR MAIL
            </div>
            <p className="pp-dear" style={{ marginTop: "calc(30% - 70px)" }}>
              Dear {to},
            </p>
            <textarea
              className="pp-msg"
              aria-label="Your message"
              placeholder={placeholder}
              value={data.message}
              onChange={(e) => setData({ ...data, message: e.target.value })}
            />
            <div className="pp-row">
              <input
                className="pp-in"
                aria-label="Your name"
                placeholder="Your name"
                value={data.name}
                onChange={(e) => setData({ ...data, name: e.target.value })}
                autoComplete="name"
              />
              <input
                className="pp-in"
                type="email"
                aria-label="Your email"
                placeholder="you@email.com"
                value={data.email}
                onChange={(e) => setData({ ...data, email: e.target.value })}
                autoComplete="email"
              />
            </div>
            <div className="pp-foot">
              <span className="pp-err" role="alert">
                {err}
              </span>
              <button type="submit" className="pp-send" disabled={phase === "folding"}>
                Fold &amp; send
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <path d="M2.5 11.5L21 3.5l-6 17-3.6-6.8z" />
                  <path d="M11.4 13.7L21 3.5" />
                </svg>
              </button>
            </div>
          </form>
        ) : (
          <div className="pp-sent" role="status">
            <div className="pp-dots" aria-hidden>
              <i />
              <i />
              <i />
            </div>
            <h3>{sentTitle}</h3>
            <p>
              {to} will read it soon
              {data.email ? <> and reply to {data.email}</> : null}.
            </p>
            <button type="button" className="pp-again" onClick={reset}>
              Write another
            </button>
          </div>
        )}
      </div>
      {watermark && (
        <div className="mt-6 flex justify-center">
          <Watermark href={watermarkHref} />
        </div>
      )}
    </div>
  );
}

export default PaperPlane;
