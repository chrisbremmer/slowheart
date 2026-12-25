// The pilot: one continuous body sculpted as a distance field, then skinned with surface nets. Lies prone, head forward (-Z).
import { V, MAT, RIG, clamp, mix, smooth } from './kit.js';
const { JACKET, TAN, FLEECE, WOOL, SKIN, BLANKET, SCARF, HELMET, DARK } = MAT, { hypot, sin, cos, abs, min, max, sqrt, floor, exp } = Math;
const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
const cap = (x, y, z, a, b, ra, rb) => { const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2], t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1); return hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t); };
const ell = (x, y, z, c, r) => { const a = (x - c[0]) / r[0], b = (y - c[1]) / r[1], d = (z - c[2]) / r[2], k = hypot(a, b, d), g = hypot(a / r[0], b / r[1], d / r[2]); return g > 0 ? k * (k - 1) / g : -min(...r); };
const hash = (i, j, k) => { let h = (i * 374761393 + j * 668265263 + k * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const noise = (x, y, z) => { const i = floor(x), j = floor(y), k = floor(z); let u = x - i, v = y - j, w = z - k; u *= u * (3 - 2 * u); v *= v * (3 - 2 * v); w *= w * (3 - 2 * w); const l = mix, c = (a, b, d) => hash(i + a, j + b, k + d);
  return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v), l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w); };
const fold = (x, y, z) => { const n = noise(x, y, z); return 1 - abs(2 * n - 1) * 1.6; }; // sharp ridges, round valleys

export const NECK = V(0, 0.215, -0.80);
let afar = false; // the figure for the chase camera: trims narrower than one of its pixels are left off, where they could only sparkle
// Joints for the right side; the left is slightly different so the pose is not a mirror.
const POSE = s => ({ sh: [0.205 * s, 0.165, -0.70], el: [0.385 * s, 0.02 + (s > 0 ? 0.02 : 0), -0.90], ha: [0.235 * s, -0.012, -1.185], hp: [0.095 * s, 0.085, -0.10], kn: [(s > 0 ? 0.155 : 0.135) * s, 0.055, 0.345 + (s > 0 ? 0 : 0.02)], an: [(s > 0 ? 0.125 : 0.110) * s, 0.085, 0.735] });
const R = POSE(1), L = POSE(-1), LOOP = [0, 0.232, -0.838];
export const EYES = V(0.034, 0.338, -1.036);

// Every garment is its own field; the nearest one names the material. out = [distance, material]
// part 0: jacket, trousers, luggage. 1: head and neck. 2: gloves. 3: boots. Fine things get a finer grid.
function field(x, y, z, out, detail, part) {
  const q = x >= 0 ? R : L, s = x >= 0 ? 1 : -1; let d = 9, m = JACKET;
  const put = (e, id) => { if (e < d) { d = e; m = id; } };
  if (part === 0) {
    // Jacket: chest, waist, shoulder blades, sleeves.
    let j = ell(x, y, z, [0, 0.125, -0.56], [0.205, 0.128, 0.30]); j = smin(j, ell(x, y, z, [0, 0.105, -0.24], [0.170, 0.108, 0.24]), 0.10);
    j = smin(j, ell(x, y, z, [0.095 * s, 0.20, -0.62], [0.085, 0.052, 0.13]), 0.06);
    j += 0.012 * exp(-((x / 0.022) ** 2)) * smooth(-0.78, -0.6, z) * (1 - smooth(-0.25, -0.05, z)) * smooth(0.1, 0.18, y);
    let arm = cap(x, y, z, q.sh, q.el, 0.078, 0.056); arm = smin(arm, cap(x, y, z, q.el, [q.ha[0] + 0.02 * s, q.ha[1], q.ha[2] + 0.05], 0.056, 0.041), 0.035); j = smin(j, arm, 0.055);
    if (detail && j < 0.05) {
      const near = hypot(x - q.el[0], y - q.el[1], z - q.el[2]), el = exp(-near * near / 0.012), wa = exp(-(((z + 0.16) / 0.11) ** 2)), pit = exp(-((x - q.sh[0] * 0.75) ** 2 + (z + 0.60) ** 2) / 0.012);
      j -= 0.015 * wa * fold(x * 3.2 + 7, y * 4, z * 17 + 1.5 * noise(x * 8, 1, z * 4)) + 0.013 * el * fold((x + z) * 9, y * 9, (z - x) * 24) + 0.013 * pit * fold((x * s + z) * 16, y * 6 + 3, (z - x * s) * 5) + 0.006 * fold(x * 9 + 3, y * 9, z * 7) - 0.006;
    }
    put(j, JACKET);
    put(max(ell(x, y, z, [0, 0.10, -0.16], [0.172, 0.112, 0.36]), abs(z + 0.045) - 0.032) - 0.009, FLEECE);  // hem, sheepskin turned out: from behind, the pale line between back and legs
    // Trousers, seat to boot top.
    let t = ell(x, y, z, [0, 0.095, -0.04], [0.168, 0.110, 0.17]), leg = cap(x, y, z, q.hp, q.kn, 0.088, 0.064); leg = smin(leg, cap(x, y, z, q.kn, [q.an[0], q.an[1], 0.56], 0.064, 0.056), 0.04); t = smin(t, leg, 0.035);
    if (detail && t < 0.05) { const kn = exp(-((z - q.kn[2]) ** 2) / 0.008), hp = exp(-((z - 0.06) ** 2) / 0.008), bt = exp(-((z - 0.47) ** 2) / 0.003); t -= 0.013 * kn * fold(x * 9, y * 9 + 2, z * 21) + 0.013 * bt * (0.5 + fold(x * 7, y * 7, z * 22)) + 0.012 * hp * fold((x * s - z) * 8, y * 5, (z + x * s) * 17) + 0.005 * fold(x * 12, y * 12, z * 6) - 0.005; }
    put(t, WOOL);
    // Collar of sheepskin, turned up round the neck.
    { const cx = x / 1.30, cz = z + 0.770, cy = y - 0.195 + 0.22 * cz, rr = hypot(cx, cy * 1.05) - 0.090; let c = hypot(rr, cz * 0.80) - 0.043; if (detail && c < 0.04) c -= 0.012 * noise(x * 34, y * 34, z * 34) - 0.004; put(c, FLEECE); }
    // Bedroll lashed low across the back.
    { const by = y - 0.262, bz = z + 0.02, rr = hypot(by, bz), th = Math.atan2(by, bz); let b = max(rr - 0.062 - 0.004 * ((th / 6.2832 + 0.75) % 1), abs(x) - 0.205); b = -smin(-b, 0.012, 0.012); if (detail) b -= 0.005 * fold(x * 9, y * 14, z * 14) - 0.008 * exp(-(((abs(x) - 0.115) / 0.02) ** 2)); put(b, BLANKET); put(max(rr - 0.0665, abs(abs(x) - 0.115) - 0.0125), TAN); }
  } else if (part === 1) {
    // Leather flying helmet, ear flaps, seams, goggle strap, a sliver of face, and the scarf wound up to the nose.
    const hx = x, hy = y - 0.315, hz = z + 0.945; let h = ell(hx, hy, hz, [0, 0.014, 0.010], [0.082, 0.096, 0.108]); h = smin(h, ell(hx, hy, hz, [0, -0.060, -0.018], [0.056, 0.062, 0.074]), 0.05); h = smin(h, cap(hx, hy, hz, [0, 0.018, -0.100], [0, -0.018, -0.110], 0.008, 0.012), 0.018);
    let H = max(h - 0.010, -(hz + 0.048 + max(0, hy) * 0.40)); H -= 0.0035 * exp(-((hx / 0.004) ** 2)) + 0.003 * exp(-(((abs(hx) - 0.048) / 0.004) ** 2)) * smooth(-0.02, 0.02, hy); if (detail) H -= 0.003 * fold(x * 20, y * 20, z * 20) - 0.002; put(H, HELMET); put(h, SKIN);
    put(ell(abs(hx), hy, hz, [0.082, -0.030, 0.012], [0.018, 0.038, 0.034]), HELMET); put(max(cap(abs(hx), hy, hz, [0.086, -0.03, 0.01], [0.060, -0.10, -0.02], 0.012, 0.010), -1), TAN);
    const a = z - LOOP[2], b = y - LOOP[1], ax = b * 0.50 - a * 0.866, up = b * 0.866 + a * 0.50, th = Math.atan2(x, up), rad = hypot(x * 0.94, up); let w = 9; // turns of wool round the neck
    for (let k = 0; k < 3; k++) { const f = (0.5 - 0.5 * cos(th)) ** 1.4, lift = (k - 0.8) * 0.024 + 0.010 * sin(th * (1 + k) + k * 2 + 0.6) + (0.016 + 0.064 * k) * f, rr = 0.082 + 0.006 * sin(th * 2 + k * 1.7) + (k * 0.010 + 0.004) * f; let c = hypot(rad - rr, (ax - lift) * 0.80) - 0.0255 - 0.007 * f; if (detail) c -= 0.0065 * sin(th * 3 + (ax - lift) * 150 + k) * 0.8 + 0.006 * fold(x * 14, y * 14, z * 14) - 0.002; w = smin(w, c, 0.006); } put(w, SCARF);
  } else if (part === 2) {
    // Gauntlets closed round the bar: four fingers over the top, thumb below, a flared cuff.
    const hx = (x * s - 0.232), by = -0.045, bz = -1.226; let g = ell(hx, y, z, [0, -0.012, -1.186], [0.046, 0.026, 0.040]);
    for (let k = 0; k < 4; k++) { const fx = -0.036 + k * 0.0235, r = 0.0128 - (k === 3 ? 0.0012 : 0), p = (t, q2) => [fx + 0.002 * k, by + cos(t) * q2, bz - sin(t) * q2], f = min(cap(hx, y, z, p(-0.75, 0.036), p(0.55, 0.034), r * 1.1, r), cap(hx, y, z, p(0.55, 0.034), p(1.75, 0.030), r, r * 0.95), cap(hx, y, z, p(1.75, 0.030), p(2.8, 0.027), r * 0.95, r * 0.85)); g = smin(g, f, 0.009); }
    g = smin(g, cap(hx, y, z, [-0.036, -0.020, -1.180], [-0.030, -0.066, -1.212], 0.0145, 0.0115), 0.012);
    const c0 = [0.004, -0.010, -1.165], c1 = [0.052, -0.004, -1.065]; let cuff = cap(hx, y, z, c0, c1, 0.036, 0.060); const along = (hx - c0[0]) * 0.43 + (z - c0[2]) * 0.90; cuff = max(cuff, along - 0.092); if (detail) cuff -= 0.003 * fold(x * 20, y * 20, z * 34) - 0.0015; g = smin(g, cuff, 0.012); put(g, TAN); if (!afar) { put(max(cuff - 0.004, abs(along - 0.028) - 0.007), JACKET); put(max(cuff - 0.006, abs(along - 0.084) - 0.011), FLEECE); }
  } else {
    // Boots: shaft with two straps, ankle, foot, welted sole and stacked heel. The soles face back, at the camera.
    const top = [q.an[0] + 0.003 * s, q.an[1] - 0.008, 0.465]; let b = cap(x, y, z, top, [q.an[0], q.an[1], q.an[2] - 0.015], 0.066, 0.044); const fx = x - q.an[0] - (0.105 - y) * 0.07 * s, t = 0.112 - y, h = z - 0.738 - t * 0.10;
    b = smin(b, cap(fx, t, h, [0, 0.01, 0], [0, 0.185, -0.004], 0.041, 0.034), 0.03); b = smin(b, ell(fx, t, h, [0.003 * s, 0.165, -0.002], [0.047, 0.060, 0.034]), 0.02); b = max(b, 0.463 - z);
    if (detail && b < 0.04) b -= 0.007 * exp(-((z - 0.675) ** 2) / 0.0022) * fold(x * 5, y * 6, z * 30) + 0.0025 * fold(x * 16, y * 16, z * 16);
    put(b, TAN);
    const w = 0.033 + 0.014 * smooth(0.08, 0.16, t) - 0.006 * exp(-(((t - 0.075) / 0.03) ** 2)), ends = max(-t - 0.030 + (fx / w) ** 2 * 0.018, t - 0.222 + (fx / w) ** 2 * 0.034), edge = max(abs(fx) - w, ends); put(max(edge, abs(h - 0.040) - 0.0085), DARK); put(max(edge + 0.002, t - 0.048, abs(h - 0.055) - 0.014), DARK);
    if (!afar) put(max(cap(x, y, z, top, [q.an[0], q.an[1], 0.54], 0.073, 0.066), abs(z - 0.488) - 0.020) - 0.005 + (detail ? 0.008 * noise(x * 40, y * 40, z * 40) - 0.004 : 0), FLEECE); // lining turned over the boot tops
  }
  out[0] = d; out[1] = m; return d;
}

// Where a ray going in from r = far meets the pilot: at(r) gives the point. Used to lay straps on the finished body.
const o2 = [0, 0];
export function meet(part, at, far) { let a = far, b = 0; for (let r = far; r > 0; r -= 0.012) { const p = at(r); if (field(p[0], p[1], p[2], o2, true, part) < 0) { b = r; break; } a = r; } for (let i = 0; i < 12; i++) { const m = (a + b) / 2, p = at(m); if (field(p[0], p[1], p[2], o2, true, part) < 0) b = m; else a = m; } return V(...at(a)); }

const PARTS = [[0, 0.0235, [-0.50, -0.14, -1.16], [0.50, 0.40, 0.62]], [1, 0.0130, [-0.16, 0.10, -1.10], [0.16, 0.46, -0.70]], [2, 0.0096, [0.12, -0.12, -1.29], [0.36, 0.08, -1.03]], [2, 0.0096, [-0.36, -0.12, -1.29], [-0.12, 0.08, -1.03]], [3, 0.0146, [0.02, -0.16, 0.44], [0.24, 0.18, 0.83]], [3, 0.0140, [-0.24, -0.16, 0.44], [-0.02, 0.18, 0.83]]];
export function buildPilot(coarse = 1) { const M = { p: [], n: [], i: [], m: [] }; afar = coarse > 1; for (const [part, cell, lo, hi] of PARTS) net(M, part, cell * coarse, lo, hi); afar = false; return { p: M.p, n: M.n, i: M.i, info: k => M.m[k] }; }
const all = (x, y, z, o) => { let d = field(x, y, z, o, false, 0); if (z < -0.62) d = min(d, field(x, y, z, o, false, 1)); if (z < -1.0) d = min(d, field(x, y, z, o, false, 2)); if (z > 0.35) d = min(d, field(x, y, z, o, false, 3)); return d; };
function net(OUT, part, cell, lo, hi) {
  const n = lo.map((l, i) => Math.ceil((hi[i] - l) / cell) + 1), [nx, ny, nz] = n, D = new Float32Array(nx * ny * nz), o = [0, 0], id = (i, j, k) => i + nx * (j + ny * k);
  // March in blocks: a block whose middle is far from the skin is skipped.
  const S = 5, half = S * cell * 0.5 * 1.75 + 0.03; D.fill(1);
  for (let k = 0; k < nz; k += S) for (let j = 0; j < ny; j += S) for (let i = 0; i < nx; i += S) {
    const c = field(lo[0] + (i + S / 2 - 0.5) * cell, lo[1] + (j + S / 2 - 0.5) * cell, lo[2] + (k + S / 2 - 0.5) * cell, o, false, part); if (abs(c) > half * 1.6) { if (c < 0) for (let c2 = k; c2 < min(k + S, nz); c2++) for (let b = j; b < min(j + S, ny); b++) for (let a = i; a < min(i + S, nx); a++) D[id(a, b, c2)] = -1; continue; }
    for (let c2 = k; c2 < min(k + S, nz); c2++) for (let b = j; b < min(j + S, ny); b++) for (let a = i; a < min(i + S, nx); a++) D[id(a, b, c2)] = field(lo[0] + a * cell, lo[1] + b * cell, lo[2] + c2 * cell, o, true, part);
  }
  const at = new Int32Array(nx * ny * nz).fill(-1), { p: P, n: N, i: I, m: M } = OUT, e = part ? 0.002 : 0.0035;
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0, c = 0, X = 0, Y = 0, Z = 0; const v = []; for (let q = 0; q < 8; q++) { const d = D[id(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))]; v.push(d); if (d < 0) mask |= 1 << q; }
    if (!mask || mask === 255) continue;
    for (let a = 0; a < 8; a++) for (const b of [a | 1, a | 2, a | 4]) if (b !== a && (v[a] < 0) !== (v[b] < 0)) { const t = v[a] / (v[a] - v[b]); X += (a & 1) + ((b & 1) - (a & 1)) * t; Y += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; Z += (a >> 2) + ((b >> 2) - (a >> 2)) * t; c++; }
    let x = lo[0] + (i + X / c) * cell, y = lo[1] + (j + Y / c) * cell, z = lo[2] + (k + Z / c) * cell, gx, gy, gz;
    for (let r = 0; r < 2; r++) { const d = field(x, y, z, o, true, part); gx = field(x + e, y, z, o, true, part) - field(x - e, y, z, o, true, part); gy = field(x, y + e, z, o, true, part) - field(x, y - e, z, o, true, part); gz = field(x, y, z + e, o, true, part) - field(x, y, z - e, o, true, part); const l = hypot(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l; if (r === 0) { const m = clamp(d, -cell * 0.5, cell * 0.5) * 0.85; x -= gx * m; y -= gy * m; z -= gz * m; } }
    field(x, y, z, o, true, part); const mat = o[1];
    // Occlusion from the field itself: how fast it opens up along the normal.
    let ao = 0, w = 1; for (const h of [0.02, 0.05, 0.10, 0.18]) { ao += w * max(0, h - all(x + gx * h, y + gy * h, z + gz * h, o)) / h; w *= 0.75; }
    at[id(i, j, k)] = P.length / 3; P.push(x, y, z); N.push(gx, gy, gz); M.push([mat, RIG.PILOT, clamp(1 - ao * 0.33, 0.12, 1), 0.5]);
  }
  const quad = (a, b, c, d, f) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (f) I.push(a, b, c, a, c, d); else I.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = D[id(i, j, k)] < 0;
    if (s !== D[id(i + 1, j, k)] < 0) quad(at[id(i, j - 1, k - 1)], at[id(i, j, k - 1)], at[id(i, j, k)], at[id(i, j - 1, k)], s);
    if (s !== D[id(i, j + 1, k)] < 0) quad(at[id(i - 1, j, k - 1)], at[id(i - 1, j, k)], at[id(i, j, k)], at[id(i, j, k - 1)], s);
    if (s !== D[id(i, j, k + 1)] < 0) quad(at[id(i - 1, j - 1, k)], at[id(i, j - 1, k)], at[id(i, j, k)], at[id(i - 1, j, k)], s);
  }
}
