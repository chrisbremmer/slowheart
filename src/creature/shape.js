// The resting body: a function of s (nose 0, tail 1) and theta (0 back, +PI/2 right, PI belly) giving metres right, up and
// forward of the spine. Evaluated once into a grid; the drawn mesh and the collision lookups both read that grid.
import { BODY_LENGTH as L } from '../core/shared.js';

const PI = Math.PI, clamp = (x, a, b) => Math.min(Math.max(x, a), b), mix = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const PERM = (() => { const r = rng(77), p = new Float32Array(4096); for (let i = 0; i < 4096; i++) p[i] = r() * 2 - 1; return p; })();
const h3 = (x, y, z) => PERM[(Math.imul(x, 73) + Math.imul(y, 1031) + Math.imul(z, 2477) + (Math.imul(x ^ (y << 3), 19) ^ Math.imul(z, 37))) & 4095];
export function noise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let u = x - i, v = y - j, w = z - k; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const a = mix(mix(h3(i, j, k), h3(i + 1, j, k), u), mix(h3(i, j + 1, k), h3(i + 1, j + 1, k), u), v), b = mix(mix(h3(i, j, k + 1), h3(i + 1, j, k + 1), u), mix(h3(i, j + 1, k + 1), h3(i + 1, j + 1, k + 1), u), v);
  return mix(a, b, w);
}
// Smooth curve through keys (monotone cubic).
function curve(keys) {
  const n = keys.length, x = keys.map(k => k[0]), y = keys.map(k => k[1]), d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((y[i + 1] - y[i]) / (x[i + 1] - x[i]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  return s => { s = clamp(s, x[0], x[n - 1]); let i = 0; while (i < n - 2 && s > x[i + 1]) i++; const h = x[i + 1] - x[i], t = (s - x[i]) / h, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * y[i + 1] + (t3 - t2) * h * m[i + 1]; };
}
const W = curve([[0, 31], [.02, 43], [.05, 52], [.085, 56], [.12, 54.5], [.16, 57.5], [.22, 55], [.3, 47], [.4, 37], [.5, 28.5], [.6, 21.5], [.7, 15.6], [.8, 10.4], [.9, 6], [.97, 3.4], [1, 1.2]]);
const TOP = curve([[0, 14], [.02, 27], [.045, 38], [.07, 45], [.095, 46], [.13, 47], [.17, 51], [.22, 51.5], [.3, 46], [.4, 38], [.5, 31], [.6, 24.5], [.7, 18.5], [.8, 13], [.9, 7.6], [.97, 4], [1, 1.4]]);
const BOT = curve([[0, 19], [.02, 33], [.045, 45], [.08, 52], [.12, 55], [.16, 60], [.21, 58], [.28, 49], [.4, 38], [.5, 31], [.6, 24], [.7, 18], [.8, 12.6], [.9, 7.4], [.97, 3.9], [1, 1.4]]);
export const EYE = { s: 0.0755, theta: 1.5, rx: 10.5, ry: 6.8, ball: 12.5 };
export const mouth = curve([[0, 1.70], [.02, 1.74], [.045, 1.86], [.065, 2.02], [.082, 2.24], [.094, 2.42]]);
export const MOUTH_END = 0.094;
export const WOUNDS = [{ s: 0.262, theta: 1.46, a: 25, b: 8.5, depth: 5.5 }, { s: 0.415, theta: -1.2, a: 17, b: 6.5, depth: 4 }];
export const meanRadius = s => Math.max(0.6, (W(s) * 2 + TOP(s) + BOT(s)) / 4 * capOf(s));
const capOf = s => { const x = clamp(s / 0.021, 0, 1); return Math.pow(Math.max(1e-6, 1 - Math.pow(1 - x, 2.35)), 0.5); };
const gauss = (x, w) => Math.exp(-(x * x) / (w * w));

export function shapePoint(s, th, out) {
  const sn = Math.sin(th), cs = Math.cos(th), at = Math.abs(th), sg = th < 0 ? -1 : 1, cap = capOf(s), z = s * L;
  const w = W(s) * cap, h = (cs > 0 ? TOP(s) : BOT(s)) * cap, p = mix(2.45, 2.0, sstep(0.05, 0.2, s));
  let r = Math.pow(Math.pow(Math.abs(sn) / w, p) + Math.pow(Math.abs(cs) / h, p), -1 / p), ax = 0;
  const big = sstep(0.002, 0.03, s), R = Math.max(r, 1), px = sn * r, py = cs * r;
  // Slow unevenness: no part of an old animal is a clean tube.
  const taper = clamp(R / 40, 0.12, 1);
  r += taper * big * (2.4 * noise(px / 46, py / 46, z / 62) + 1.25 * noise(px / 19 + 7, py / 19, z / 27) + 0.55 * noise(px / 8.5, py / 8.5 + 3, z / 11));
  // Backbone: a row of worn knuckles, stronger where the body narrows.
  const v = Math.cos(z / 23 * PI * 2 + 1.4 * noise(z / 70, 2, 5));
  r += gauss(th * R, 9 * taper + 2) * sstep(0.10, 0.2, s) * (2.0 + 1.7 * v) * taper;
  // Long muscle seams on the flanks and either side of the back.
  r -= sstep(0.17, 0.26, s) * taper * (2.4 * gauss((at - 1.72 - 0.08 * noise(z / 90, 1, 0)) * R, 5.5 * taper + 1.2) + 1.5 * gauss((at - 0.62) * R, 6 * taper + 1));
  // Ribs just showing under the skin of the chest and belly.
  r += 0.75 * taper * sstep(0.2, 0.25, s) * (1 - sstep(0.46, 0.56, s)) * sstep(0.7, 1.1, at) * (1 - sstep(2.1, 2.5, at)) * Math.sin((z + at * 26) / 21 * PI * 2 + 2.6 * noise(z / 40, at * 2, 3)) * Math.max(0, 0.3 + 1.1 * noise(z / 60, at * 1.5, 9));
  // Rolls of hide behind the jaw and round the fin roots, where the neck folds.
  const neck = sstep(0.092, 0.115, s) * (1 - sstep(0.15, 0.2, s)) * sstep(0.7, 1.3, at) * (1 - sstep(2.15, 2.5, at));
  if (neck > 0) { const f = Math.sin((z + 16 * Math.sin(at * 2.2) + 15 * noise(z / 26, at * 2.1, sg) + 5 * noise(z / 9, at * 5, sg)) / 14 * PI * 2); r += neck * (0.25 + 0.95 * Math.max(0, 0.5 + noise(z / 19 + 40, at * 3.1, sg * 2))) * (Math.pow(0.5 + 0.5 * f, 0.7) * 2 - 1.1); }
  // Head. Lips and the long jaw line.
  const tm = mouth(s), jaw = big * (1 - sstep(MOUTH_END - 0.012, MOUTH_END + 0.004, s)), dm = (at - tm) * R;
  r += jaw * (-4.6 * gauss(dm, 2.1) + 3.0 * gauss(dm - 8.5, 6.5) + 1.8 * gauss(dm + 6.5, 4.5));
  r += 3.0 * sstep(0.074, 0.088, s) * (1 - sstep(0.094, 0.118, s)) * gauss((at - 2.42) * R, 14);
  // Brow: a heavy shelf that starts at the snout and hangs over the eye, with a dished cheek below it.
  const browT = 1.18 - 0.30 * sstep(0.02, 0.06, s) + 0.12 * sstep(0.075, 0.11, s);
  r += big * 6.2 * gauss((at - browT) * R, 7.5) * sstep(0.014, 0.055, s) * (1 - sstep(0.088, 0.125, s)) * (1 + 0.22 * noise(z / 9, at * 5, sg * 3));
  r -= 2.8 * gauss((s - 0.045) * L, 26) * gauss((at - 1.45) * R, 10);
  r += 2.6 * gauss(th * R, 10) * sstep(0.004, 0.02, s) * (1 - sstep(0.05, 0.075, s)) + (s < 0.06 ? 1.2 * big * Math.max(0, noise(px / 6, py / 6, z / 6)) * gauss(th * R, 16) : 0);
  // Blowhole mound with two slits.
  const bz = (s - 0.064) * L; r += 3.4 * gauss(bz, 13) * gauss(th * R, 11); r -= 3.6 * gauss(bz, 5.5) * gauss((at - 0.075 - bz * 0.0016) * R, 1.6);
  // Eye socket: a deep bowl in a swollen rim. The lids are a separate finer piece that closes it.
  const ez = (s - EYE.s) * L, ec = (at - EYE.theta) * R, e = Math.hypot(ez / 1.35, ec);
  r += 2.6 * gauss(e - 17.5, 6); r -= 13.5 * (1 - sstep(6.5, 15.2, e));
  // Throat pleats: broad and shallow here; the fine map sharpens the grooves.
  const pm = pleatMask(s, at); if (pm > 0) { const f = Math.abs(Math.sin(pleatPhase(s, th) * PI)); r += pm * taper * (1.9 * Math.pow(f, 0.55) - 1.2); }
  for (const o of WOUNDS) { if (o.theta * sg < 0) continue; const a = (s - o.s) * L / o.a, b = (at - Math.abs(o.theta)) * R / o.b, q = Math.hypot(a, b) + 0.30 * noise(z / 7, at * 9, o.a) + 0.12 * noise(z / 2.6, at * 22, o.a); if (q < 1.7) { const inside = 1 - sstep(0.62, 1.0, q); r += 1.5 * gauss(q - 1.12, 0.2) - o.depth * inside + inside * 2.2 * Math.pow(0.5 + 0.5 * Math.cos((ribPhase(z, at)) * PI * 2), 2); } }
  r = Math.max(r, 0.05); out[0] = sn * r; out[1] = cs * r; out[2] = ax; return out;
}
export const ribPhase = (z, at) => (z + at * 26) / 8.6;
export const PLEATS = 58;
export const pleatPhase = (s, th) => th * PLEATS / (PI * 2) + 0.35 * noise(s * L / 55, Math.round(th * 4) * 0, 4.5) + 0.5;
export const pleatMask = (s, at) => sstep(0.012, 0.035, s) * (1 - sstep(0.37, 0.44, s)) * sstep(0, 0.16, at - Math.max(2.02 + 0.10 * sstep(0.1, 0.4, s), s < MOUTH_END ? mouth(s) + 0.17 : 0));

// ---- the grid ----
const ROWS = 780, COLS = 236;
export class Body {
  constructor() {
    // Rows close together on the head, wider toward the tail.
    const M = 6000, acc = new Float64Array(M + 1), sp = z => 0.12 + 1.25 * sstep(0, 22, z) + 0.75 * sstep(200, 420, z) + 0.75 * sstep(700, 1200, z);
    for (let i = 1; i <= M; i++) acc[i] = acc[i - 1] + 1 / sp((i - 0.5) / M * L);
    this.rowS = new Float64Array(ROWS + 1); let j = 0; for (let i = 0; i <= ROWS; i++) { const a = acc[M] * i / ROWS; while (j < M - 1 && acc[j + 1] < a) j++; this.rowS[i] = (j + (a - acc[j]) / (acc[j + 1] - acc[j])) / M; } this.rowS[0] = 0; this.rowS[ROWS] = 1;
    this.inv = new Float32Array(8193); j = 0; for (let i = 0; i <= 8192; i++) { const s = i / 8192; while (j < ROWS - 1 && this.rowS[j + 1] < s) j++; this.inv[i] = j + (s - this.rowS[j]) / (this.rowS[j + 1] - this.rowS[j]); }
    const V = (ROWS + 1) * (COLS + 1), P = this.pos = new Float32Array(V * 3), st = this.st = new Float32Array(V * 2), Nn = this.nor = new Float32Array(V * 3), o = [0, 0, 0];
    for (let i = 0; i <= ROWS; i++) for (let k = 0; k <= COLS; k++) {
      const a = i * (COLS + 1) + k, th = (k / COLS) * PI * 2 - PI; st[a * 2] = this.rowS[i]; st[a * 2 + 1] = th;
      if (k === COLS) { const b = i * (COLS + 1); P[a * 3] = P[b * 3]; P[a * 3 + 1] = P[b * 3 + 1]; P[a * 3 + 2] = P[b * 3 + 2]; continue; }
      shapePoint(this.rowS[i], th, o); P[a * 3] = o[0]; P[a * 3 + 1] = o[1]; P[a * 3 + 2] = o[2];
    }
    for (let i = 0; i <= ROWS; i++) for (let k = 0; k <= COLS; k++) {
      const i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, ROWS), k0 = k === 0 ? COLS - 1 : k - 1, k1 = k === COLS ? 1 : k + 1, a = (i * (COLS + 1) + k) * 3, A = (i0 * (COLS + 1) + k) * 3, B = (i1 * (COLS + 1) + k) * 3, C = (i * (COLS + 1) + k0) * 3, D = (i * (COLS + 1) + k1) * 3;
      const ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2] - (this.rowS[i1] - this.rowS[i0]) * L, vx = P[D] - P[C], vy = P[D + 1] - P[C + 1], vz = P[D + 2] - P[C + 2];
      let x = vy * uz - vz * uy, y = vz * ux - vx * uz, z = vx * uy - vy * ux; const l = Math.hypot(x, y, z); if (l < 1e-9 || i === 0) { x = 0; y = 0; z = 1; } else { x /= l; y /= l; z /= l; }
      Nn[a] = x; Nn[a + 1] = y; Nn[a + 2] = z;
    }
    const idx = this.index = new Uint32Array(ROWS * COLS * 6); let q = 0;
    for (let i = 0; i < ROWS; i++) for (let k = 0; k < COLS; k++) { const a = i * (COLS + 1) + k, b = a + COLS + 1; idx[q++] = a; idx[q++] = b; idx[q++] = a + 1; idx[q++] = b; idx[q++] = b + 1; idx[q++] = a + 1; }
  }
  // Rest offset and normal at any point, bilinear in the same grid that is drawn. out: x, y, forward, nx, ny, nforward
  at(s, th, out) {
    th -= PI * 2 * Math.floor((th + PI) / (PI * 2)); s = clamp(s, 0, 1);
    const g = s * 8192, gi = Math.min(g | 0, 8191), r = this.inv[gi] + (this.inv[gi + 1] - this.inv[gi]) * (g - gi), i = Math.min(r | 0, ROWS - 1), c = (th + PI) / (PI * 2) * COLS, k = Math.min(c | 0, COLS - 1), u = r - i, v = c - k;
    const a = (i * (COLS + 1) + k) * 3, b = a + 3, d = a + (COLS + 1) * 3, e = d + 3, A = (1 - u) * (1 - v), B = (1 - u) * v, C = u * (1 - v), D = u * v, P = this.pos, Q = this.nor;
    for (let q = 0; q < 3; q++) { out[q] = P[a + q] * A + P[b + q] * B + P[d + q] * C + P[e + q] * D; out[3 + q] = Q[a + q] * A + Q[b + q] * B + Q[d + q] * C + Q[e + q] * D; }
    return out;
  }
}
// How much a patch of flesh follows the lagging blubber: the belly swings, the back barely moves.
export const fleshWeight = (x, y) => { const l = Math.hypot(x, y) || 1; return 0.3 + 0.7 * sstep(0.35, -0.75, y / l); };
