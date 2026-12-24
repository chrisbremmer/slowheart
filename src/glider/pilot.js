// The pilot: one continuous body sculpted as a distance field, then skinned with surface nets. Lies prone, head forward (-Z).
import { V, MAT, RIG, clamp, mix, smooth } from './kit.js';
const { JACKET, TAN, FLEECE, WOOL, SKIN, GLASS, BLANKET, BRASS } = MAT, { hypot, sin, cos, abs, min, max, sqrt, floor, exp } = Math;
const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
const cap = (x, y, z, a, b, ra, rb) => { const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2], t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1); return hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t); };
const ell = (x, y, z, c, r) => { const a = (x - c[0]) / r[0], b = (y - c[1]) / r[1], d = (z - c[2]) / r[2], k = hypot(a, b, d), g = hypot(a / r[0], b / r[1], d / r[2]); return g > 0 ? k * (k - 1) / g : -min(...r); };
const hash = (i, j, k) => { let h = (i * 374761393 + j * 668265263 + k * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const noise = (x, y, z) => { const i = floor(x), j = floor(y), k = floor(z); let u = x - i, v = y - j, w = z - k; u *= u * (3 - 2 * u); v *= v * (3 - 2 * v); w *= w * (3 - 2 * w); const l = mix, c = (a, b, d) => hash(i + a, j + b, k + d);
  return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v), l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w); };
const fold = (x, y, z) => { const n = noise(x, y, z); return 1 - abs(2 * n - 1) * 1.6; }; // sharp ridges, round valleys

export const NECK = V(0, 0.215, -0.80);
// Joints for the right side; the left is slightly different so the pose is not a mirror.
const POSE = s => ({ sh: [0.205 * s, 0.165, -0.70], el: [0.385 * s, 0.02 + (s > 0 ? 0.02 : 0), -0.90], ha: [0.235 * s, -0.012, -1.205], hp: [0.095 * s, 0.085, -0.10], kn: [(s > 0 ? 0.155 : 0.135) * s, 0.055, 0.345 + (s > 0 ? 0 : 0.02)], an: [0.115 * s, 0.085, 0.755], to: [0.125 * s, -0.045, 0.80] });
const R = POSE(1), L = POSE(-1);

// Every garment is its own field; the nearest one names the material. out = [distance, material]
function field(x, y, z, out, detail) {
  const q = x >= 0 ? R : L, s = x >= 0 ? 1 : -1; let d = 9, m = JACKET;
  const put = (e, id) => { if (e < d) { d = e; m = id; } };
  // Jacket: chest, waist, shoulder blades, sleeves.
  let j = ell(x, y, z, [0, 0.125, -0.56], [0.205, 0.128, 0.30]); j = smin(j, ell(x, y, z, [0, 0.105, -0.24], [0.170, 0.108, 0.24]), 0.10);
  j = smin(j, ell(x, y, z, [0.095 * s, 0.20, -0.62], [0.085, 0.052, 0.13]), 0.06);
  const groove = 0.012 * exp(-((x / 0.022) ** 2)) * smooth(-0.78, -0.6, z) * (1 - smooth(-0.25, -0.05, z)) * smooth(0.1, 0.18, y); j += groove;
  let arm = cap(x, y, z, q.sh, q.el, 0.078, 0.056); arm = smin(arm, cap(x, y, z, q.el, q.ha, 0.056, 0.040), 0.035); j = smin(j, arm, 0.055);
  if (detail && j < 0.05) {
    const near = hypot(x - q.el[0], y - q.el[1], z - q.el[2]), el = exp(-near * near / 0.012), wa = exp(-(((z + 0.16) / 0.11) ** 2)), pit = exp(-((x - q.sh[0] * 0.75) ** 2 + (z + 0.60) ** 2) / 0.012);
    j -= 0.013 * wa * fold(x * 3.2 + 7, y * 4, z * 17 + 1.5 * noise(x * 8, 1, z * 4)) + 0.011 * el * fold((x + z) * 9, y * 9, (z - x) * 24) + 0.010 * pit * fold((x * s + z) * 16, y * 6 + 3, (z - x * s) * 5) + 0.005 * fold(x * 9 + 3, y * 9, z * 7) - 0.006;
    const cuff = hypot(x - q.ha[0] - 0.03 * s, y - q.ha[1], z - q.ha[2] - 0.075); if (cuff < 0.075) j -= 0.006;
  }
  put(j, JACKET);
  // Jacket hem and belt.
  const hem = max(ell(x, y, z, [0, 0.10, -0.16], [0.172, 0.112, 0.36]), abs(z + 0.045) - 0.030); put(hem - 0.004, JACKET);
  put(max(j - 0.010, abs(z + 0.115 - 0.03 * x * x) - 0.021), TAN);
  // Harness: two shoulder straps that cross between the blades.
  const st = abs(x * s - (0.035 + 0.55 * (abs(z + 0.52)) * 0.62)), on = y > 0.10 && z > -0.80 && z < -0.12; if (on) put(max(j - 0.0085, st - 0.017), TAN);
  put(max(ell(x, y, z, [0, 0.262, -0.52], [0.034, 0.02, 0.034]), -1), BRASS);
  // Trousers, seat to boot.
  let t = ell(x, y, z, [0, 0.095, -0.04], [0.168, 0.110, 0.17]); let leg = cap(x, y, z, q.hp, q.kn, 0.088, 0.063); leg = smin(leg, cap(x, y, z, q.kn, [q.an[0], q.an[1], q.an[2] - 0.2], 0.063, 0.060), 0.04); t = smin(t, leg, 0.035);
  if (detail && t < 0.05) { const kn = exp(-((z - q.kn[2]) ** 2) / 0.006), hp = exp(-((z - 0.06) ** 2) / 0.008); t -= 0.011 * kn * fold(x * 9, y * 9 + 2, z * 21) + 0.011 * hp * fold((x * s - z) * 8, y * 5, (z + x * s) * 17) + 0.005 * fold(x * 12, y * 12, z * 6) - 0.005; }
  put(t, WOOL);
  // Boots: tall shaft, ankle, foot hooked over the bar, sole and heel.
  const k0 = [q.an[0] + 0.003 * s, q.an[1] - 0.006, q.an[2] - 0.29]; let b = cap(x, y, z, k0, q.an, 0.067, 0.047); b = smin(b, cap(x, y, z, q.an, q.to, 0.050, 0.043), 0.03);
  if (detail && b < 0.04) b -= 0.007 * exp(-((z - q.an[2] + 0.05) ** 2) / 0.003) * fold(x * 8, y * 14, z * 30);
  put(b, TAN); put(max(cap(x, y, z, k0, q.an, 0.074, 0.054), abs(z - k0[2] - 0.028) - 0.013), JACKET); put(max(cap(x, y, z, k0, q.an, 0.073, 0.053), abs(z - k0[2] - 0.17) - 0.009), JACKET);
  const sole = max(cap(x, y, z, [q.an[0], q.an[1] + 0.012, q.an[2] + 0.018], [q.to[0], q.to[1] - 0.012, q.to[2] + 0.018], 0.051, 0.049), -(z - (q.an[2] + 0.036))); put(sole, JACKET);
  put(max(cap(x, y, z, [q.an[0], q.an[1] + 0.03, q.an[2] + 0.022], [q.an[0], q.an[1] - 0.012, q.an[2] + 0.022], 0.044, 0.044), -(z - (q.an[2] + 0.048))), JACKET);
  // Gloves closed round the bar.
  let g = ell(x, y, z, [q.ha[0], q.ha[1] - 0.018, q.ha[2] - 0.012], [0.050, 0.040, 0.046]); g = smin(g, cap(x, y, z, q.ha, [q.ha[0] + 0.035 * s, q.ha[1] + 0.002, q.ha[2] + 0.075], 0.036, 0.046), 0.02);
  if (detail && g < 0.03) g += 0.005 * max(0, sin((x * s - 0.19) * 285)) * smooth(-1.19, -1.23, z);
  put(g, TAN);
  // Collar of sheepskin, rolled round the neck.
  { const cx = x / 1.18, cz = z + 0.795, cy = y - 0.215 - 0.30 * -cz * 0.6, rr = hypot(cx, cy * 1.05) - 0.092; let c = hypot(rr, cz * 0.85) - 0.041; if (detail && c < 0.04) c -= 0.010 * noise(x * 34, y * 34, z * 34) + 0.004 * noise(x * 80, y * 80, z * 80) - 0.005; put(c, FLEECE); }
  // Head: leather flying helmet, flaps, a seam ridge, goggles and strap, a sliver of face.
  { const hx = x, hy = y - 0.315, hz = z + 0.955; let h = ell(hx, hy, hz, [0, 0.012, 0.008], [0.085, 0.098, 0.108]); h = smin(h, ell(hx, hy, hz, [0, -0.065, 0.04], [0.066, 0.075, 0.08]), 0.05);
    const cover = h - 0.010, face = hz + 0.055 + max(0, hy) * 0.35, H = max(cover, -face - 0.0); let helm = H - 0.003 * exp(-((hx / 0.004) ** 2)) - 0.0025 * exp(-(((abs(hx) - 0.05) / 0.004) ** 2)); if (detail) helm -= 0.003 * fold(x * 22, y * 22, z * 22) - 0.002; put(helm, TAN);
    put(h, SKIN); put(ell(abs(hx), hy, hz, [0.083, -0.03, 0.012], [0.017, 0.036, 0.032]), TAN);
    put(max(h - 0.0185, abs(hy - 0.018 + 0.25 * (hz + 0.03)) - 0.013), JACKET);
    const gx = abs(hx) - 0.034, gr = hypot(gx, hy - 0.022) - 0.026; put(max(hypot(max(gr, 0), 0) - 0.006, abs(hz + 0.103) - 0.020), BRASS); put(max(gr + 0.002, abs(hz + 0.110) - 0.016), GLASS); }
  // Bedroll lashed across the small of the back... low, so that the back still reads.
  { const by = y - 0.262, bz = z + 0.02, rr = hypot(by, bz), th = Math.atan2(by, bz); let b = max(rr - 0.062 - 0.004 * ((th / 6.2832 + 0.75) % 1), abs(x) - 0.205); b = -smin(-b, 0.012, 0.012); if (detail) b -= 0.004 * fold(x * 9, y * 14, z * 14) + 0.007 * -exp(-(((abs(x) - 0.115) / 0.02) ** 2)); put(b, BLANKET); put(max(rr - 0.0665, abs(abs(x) - 0.115) - 0.0125), TAN); }
  out[0] = d; out[1] = m; return d;
}

export function buildPilot(cell = 0.0155) {
  const lo = [-0.50, -0.14, -1.30], hi = [0.50, 0.46, 0.92], n = lo.map((l, i) => Math.ceil((hi[i] - l) / cell) + 1), [nx, ny, nz] = n, D = new Float32Array(nx * ny * nz), o = [0, 0], id = (i, j, k) => i + nx * (j + ny * k);
  // March in blocks: a block whose middle is far from the skin is skipped.
  const S = 5, half = S * cell * 0.5 * 1.75 + 0.03; D.fill(1);
  for (let k = 0; k < nz; k += S) for (let j = 0; j < ny; j += S) for (let i = 0; i < nx; i += S) {
    const c = field(lo[0] + (i + S / 2 - 0.5) * cell, lo[1] + (j + S / 2 - 0.5) * cell, lo[2] + (k + S / 2 - 0.5) * cell, o, false); if (abs(c) > half * 1.6) { if (c < 0) for (let c2 = k; c2 < min(k + S, nz); c2++) for (let b = j; b < min(j + S, ny); b++) for (let a = i; a < min(i + S, nx); a++) D[id(a, b, c2)] = -1; continue; }
    for (let c2 = k; c2 < min(k + S, nz); c2++) for (let b = j; b < min(j + S, ny); b++) for (let a = i; a < min(i + S, nx); a++) D[id(a, b, c2)] = field(lo[0] + a * cell, lo[1] + b * cell, lo[2] + c2 * cell, o, true);
  }
  const at = new Int32Array(nx * ny * nz).fill(-1), P = [], N = [], I = [], M = [], e = 0.0035;
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0, c = 0, X = 0, Y = 0, Z = 0; const v = []; for (let q = 0; q < 8; q++) { const d = D[id(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))]; v.push(d); if (d < 0) mask |= 1 << q; }
    if (!mask || mask === 255) continue;
    for (let a = 0; a < 8; a++) for (const b of [a | 1, a | 2, a | 4]) if (b !== a && (v[a] < 0) !== (v[b] < 0)) { const t = v[a] / (v[a] - v[b]); X += (a & 1) + ((b & 1) - (a & 1)) * t; Y += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; Z += (a >> 2) + ((b >> 2) - (a >> 2)) * t; c++; }
    let x = lo[0] + (i + X / c) * cell, y = lo[1] + (j + Y / c) * cell, z = lo[2] + (k + Z / c) * cell, gx, gy, gz;
    for (let r = 0; r < 2; r++) { const d = field(x, y, z, o, true); gx = field(x + e, y, z, o, true) - field(x - e, y, z, o, true); gy = field(x, y + e, z, o, true) - field(x, y - e, z, o, true); gz = field(x, y, z + e, o, true) - field(x, y, z - e, o, true); const l = hypot(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l; if (r === 0) { const m = clamp(d, -cell * 0.5, cell * 0.5) * 0.85; x -= gx * m; y -= gy * m; z -= gz * m; } }
    field(x, y, z, o, true); const mat = o[1];
    // Occlusion from the field itself: how fast it opens up along the normal.
    let ao = 0, w = 1; for (const h of [0.02, 0.05, 0.10, 0.18]) { ao += w * max(0, h - field(x + gx * h, y + gy * h, z + gz * h, o, false)) / h; w *= 0.75; }
    at[id(i, j, k)] = P.length / 3; P.push(x, y, z); N.push(gx, gy, gz); M.push([mat, RIG.PILOT, clamp(1 - ao * 0.42, 0.12, 1), 0.5]);
  }
  const quad = (a, b, c, d, f) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (f) I.push(a, b, c, a, c, d); else I.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = D[id(i, j, k)] < 0;
    if (s !== D[id(i + 1, j, k)] < 0) quad(at[id(i, j - 1, k - 1)], at[id(i, j, k - 1)], at[id(i, j, k)], at[id(i, j - 1, k)], s);
    if (s !== D[id(i, j + 1, k)] < 0) quad(at[id(i - 1, j, k - 1)], at[id(i - 1, j, k)], at[id(i, j, k)], at[id(i, j, k - 1)], s);
    if (s !== D[id(i, j, k + 1)] < 0) quad(at[id(i - 1, j - 1, k)], at[id(i, j - 1, k)], at[id(i, j, k)], at[id(i - 1, j, k)], s);
  }
  return { p: P, n: N, i: I, info: k => M[k] };
}
