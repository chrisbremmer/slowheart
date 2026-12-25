// What grows on it: patches of barnacles, wet moss, grass and a few wind-bent trees along the spine.
// buildGrowth() places everything once from fixed seeds; every piece hangs from the spine by (s, theta).
// Where things grow is also painted into one map over the body (GROWN), which the hide reads: dark contact
// lines, pale scarred skin round the shells, crust between them, and how thick the moss lies.
import * as THREE from 'three';
import { L, RING, COLONIES, EYE, WOUNDS, rng, profile, unwarpU, warpU } from './shape.js';
import { BASE_UNIFORMS, LIT_UNIFORMS, GLSL_ATTACH, GLSL_LIT, CU } from './common.js';
import { FINS } from './motion.js';
import { HARPOONS } from './iron/iron.js';
import { GLSL_NOISE } from '../core/shared.js';
import { Spine } from '../core/spine.js';

const TAU = Math.PI * 2, clamp = (x, a, b) => Math.min(Math.max(x, a), b), smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const hash = (i, j, k) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise(x, y, k) { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); const a = hash(i, j, k), b = hash(i + 1, j, k), c = hash(i, j + 1, k), d = hash(i + 1, j + 1, k); return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v; }

// ---- where things may grow ------------------------------------------------------------------------------------
// a: metres from the nose, x: metres round the body from the middle of the back.
function mossAt(a, x) { // 0 bare hide .. 1 deep moss. Torn at the edges, with bare gaps, and tongues running down the hollows.
  const along = smooth(170, 330, a) * (1 - smooth(820, 1080, a)), brow = 0.55 * smooth(70, 90, a) * (1 - smooth(130, 165, a)); if (along + brow <= 0) return 0;
  const big = noise(a / 46, x / 60, 1), mid = noise(a / 15 + 9, x / 13, 2), fine = noise(a / 4.7, x / 4.1 + 3, 3), run = noise(a / 6.5, x / 45, 4);
  const bare = smooth(0.34, 0.52, 0.7 * noise(a / 34 + 4, x / 24, 5) + 0.3 * noise(a / 9, x / 8 + 6, 6)); // whole stretches where it has been scraped off
  const w = (10 + 25 * big + 26 * (run - 0.35)) * Math.max(along, brow * 0.55), edge = (w - Math.abs(x)) / 11, body = edge + 1.25 * (mid - 0.5) + 0.75 * (fine - 0.5) + 0.35 * (big - 0.5);
  return clamp(body * 0.75 + 0.30 - 0.9 * (1 - bare), 0, 1) * smooth(0, 0.25, along + brow);
}
const clearOfIron = (a, x, r) => HARPOONS.every(h => { const d = a - h.s * L, R = profile(a)[0], y = x - h.theta * R; return Math.hypot(d, y) > 8 + r && !(d > 0 && d < h.chain * 0.9 && Math.abs(y) < 3 + r); });
const shoulder = (a, t) => FINS.some((F, k) => Math.hypot((a - F.s * L - RING[k][1]) / (RING[k][0] + 3), (Math.abs(t) - F.theta) / (RING[k][2] + 0.06)) < 1);
const wounded = (a, t) => shoulder(a, t) || WOUNDS.some(w => Math.abs(a - w[0]) < w[2] * 1.4 && Math.abs(t - w[1]) * 45 < w[3] * 1.7) || (Math.abs(a - EYE.a) < 24 && Math.abs(Math.abs(t) - EYE.theta) < 0.46);

// Shells: each colony is two to five overlapping, stretched blots with ragged edges. The large settle first, the small fill in between, a few strays lie outside.
function placeShells(radius) {
  const out = [], mats = [], r = rng(90210);
  COLONIES.forEach(([a0, t0, rad, k], c) => {
    const R0 = Math.max(profile(a0)[0], 6), x0 = t0 * R0, mine = [], blots = [], giants = c === 7 || c === 6 || r() < 0.22;
    for (let i = 0, n = 2 + Math.floor(r() * 3.6); i < n; i++) { const an = r() * TAU, q = (i ? 0.35 + 0.5 * r() : 0) * rad; blots.push([Math.cos(an) * q * 1.35, Math.sin(an) * q * 0.9, rad * (0.30 + 0.34 * r()), 1.2 + r() * 1.1, (r() - 0.5) * 1.3]); }
    const field = (u, v) => { let f = -9; for (const [bx, by, br, el, an] of blots) { const X = u - bx, Y = v - by, co = Math.cos(an), si = Math.sin(an); f = Math.max(f, 1 - Math.hypot((X * co + Y * si) / el, Y * co - X * si) / br); } return f + 1.1 * (noise(u / 5.5 + c * 17, v / 5.5, 5) - 0.5) + 0.5 * (noise(u / 2, v / 2 + c * 11, 6) - 0.5); };
    const big = giants ? 5.4 : 1.3 + 1.7 * r() * k, sizes = []; for (let i = 0, n = Math.round(rad * rad * 7 * k + 110); i < n; i++) sizes.push(Math.min(0.38 * Math.pow(1 - r(), -1 / 1.7), big * (0.6 + 0.4 * r()))); sizes.sort((a, b) => b - a);
    for (const size of sizes) {
      const u = (r() + r() - 1) * rad * 2.3, v = (r() + r() - 1) * rad * 1.7, f = field(u, v), a = a0 + u, x = x0 + v, t = x / Math.max(profile(a)[0], 4);
      if (f < 0.10 + 0.05 * size && !(size < 1.6 && f > -0.9 && r() < 0.035)) continue; if (a < 12 || a > 1400 || Math.abs(t) > 2.6 || wounded(a, t) || !clearOfIron(a, x, size)) continue;
      if (size > 0.3 * profile(a)[0] || mine.some(q => Math.hypot(q.a - a, q.x - x) < (q.size + size) * 0.90)) continue;
      mine.push({ a, x, t, size, f, c });
    }
    for (const q of mine) out.push({ ...q, h: radius(q.a / L, q.t) - 0.10 * q.size - 0.15, turn: r() * TAU, lean: (r() - 0.35) * 0.5, seed: r(), tall: 0.55 + 0.50 * r() * r() + 0.14 * r() });
    mats.push({ a: a0, t: t0, reach: rad * 1.9, field, k: 0.55 + 0.45 * r() });
  });
  return { shells: out, mats };
}
function placeTrees(radius) { // loose groves, open ground between them, single trees out on the shoulders
  const r = rng(777), out = [], groves = []; for (let i = 0; i < 22; i++) groves.push([215 + 600 * Math.pow((i + r()) / 22, 1.05), (r() - 0.5) * 22, 8 + r() * 24, 0.35 + r()]);
  for (let i = 0; i < 3600 && out.length < 210; i++) {
    const g = groves[Math.floor(r() * groves.length)], lone = r() < 0.12, a = lone ? 200 + r() * 720 : g[0] + (r() + r() - 1) * g[2], x = lone ? (r() - 0.5) * 44 : g[1] + (r() + r() - 1) * 13; if (r() > g[3]) continue;
    const m = mossAt(a, x); if (m < 0.42 || Math.abs(x) < 2.0) continue; const size = (3.2 + 8.5 * Math.pow(r(), 1.9)) * (lone ? 0.75 : 1) * (1 - 0.30 * smooth(600, 900, a)), t = x / profile(a)[0];
    if (!clearOfIron(a, x, 2.5) || out.some(q => Math.hypot(q.a - a, q.x - x) < 0.36 * (q.size + size))) continue;
    out.push({ a, x, t, size, h: radius(a / L, t) - 0.2, turn: (r() - 0.5) * 0.8, lean: r() * 0.25, seed: r(), tall: 0.82 + r() * 0.32 });
  }
  return out;
}

// ---- the painted map --------------------------------------------------------------------------------------------
// r contact darkness, g pale scarred skin, b moss, a crust. Same warp along the body as the hide's own maps.
export const GROWN = { tGrown: { value: null } };
export const GLSL_GROWN = /* glsl */`
uniform sampler2D tGrown, tMoss; vec4 gwn = vec4(0.0);
void grown(float s, float th, float a, float dist, inout vec4 m, inout float ao) {
  vec4 g = texture(tGrown, vec2(shWarpU(s), th / 6.28318531 + 0.5)); ao *= 1.0 - mix(0.82, 0.30, smoothstep(120.0, 600.0, dist)) * g.x; /* far off, the thin contact lines are lost between the shells */
  m.x = max(m.x * (1.0 - g.w), 0.5 * g.y); m.y *= smoothstep(0.02, 0.75, g.z) * 0.92; m.w = g.w; gwn = g;
}
// Skin round the shells: bleached and scarred, then a crust of tiny shells and lice, tan with cream tips.
vec3 grownSkin(vec3 alb, vec2 p, float dist, vec3 A, vec3 B, inout vec3 N) {
  if (gwn.y + gwn.w < 0.01) return alb; vec4 c = texture(tMoss, p / 17.0), c2 = texture(tMoss, p / 5.3 + 0.4), b = texture(tMoss, p / 41.0 + 0.3), f = texture(tHide, p / 23.0); float far = smoothstep(150.0, 600.0, dist);
  float halo = gwn.y * smoothstep(0.20, 0.60, 0.5 * b.w + 0.5 * f.z), e = gwn.w * (0.60 + 0.40 * b.z) + 0.30 * (c.z - 0.5) * (1.0 - 0.6 * far), crust = smoothstep(0.36, 0.44 + 0.12 * far, e), rim = crust * (1.0 - smoothstep(0.44, 0.62, e)), bead = c.w * (0.35 + 0.65 * c2.w), tip = (0.30 + 0.45 * smoothstep(0.1, 0.9, bead)) * (0.25 + 0.95 * smoothstep(0.30, 0.70, 0.5 * f.z + 0.5 * c.z));
  N = normalize(N - crust * (1.0 - far) * (1.0 * ((c.x - 0.5) * A + (c.y - 0.5) * B) + 0.6 * ((c2.x - 0.5) * A + (c2.y - 0.5) * B))); alb = mix(alb, vec3(0.120, 0.138, 0.172) * (0.5 + 1.2 * f.z), halo * 0.78 * (1.0 - smoothstep(0.24, 0.36, e) * 0.7));
  return mix(alb, mix(mix(vec3(0.085, 0.080, 0.074), vec3(0.36, 0.355, 0.345), tip), vec3(0.300, 0.290, 0.270), far) * (1.0 - 0.45 * rim), crust * 0.95);
}`;
function paint({ shells, mats }, trees, w, h) {
  const d = new Uint8Array(w * h * 4), put = (i, j, c, v) => { const o = (((j % h) + h) % h * w + i) * 4 + c; if (v * 255 > d[o]) d[o] = v * 255; };
  const splat = (a, t, reach, f) => { const R = Math.max(profile(a)[0], 3), i0 = Math.max(0, Math.floor(warpU((a - reach) / L) * w)), i1 = Math.min(w - 1, Math.ceil(warpU((a + reach) / L) * w)), dj = reach / R / TAU * h, jc = (t / TAU + 0.5) * h; for (let i = i0; i <= i1; i++) { const u = unwarpU((i + 0.5) / w) * L - a; for (let j = Math.floor(jc - dj); j <= jc + dj; j++) { const v = ((j + 0.5) / h - 0.5) * TAU * R - t * R, q = Math.hypot(u, v); if (q < reach) f(i, j, q, a + u, t * R + v); } } };
  // mats of crust follow the same ragged field as the shells; bleached skin frays out round them and trails toward the tail
  for (const c of mats) { const x0 = c.t * Math.max(profile(c.a)[0], 6); splat(c.a, c.t, c.reach, (i, j, q, a, x) => { const u = a - c.a, v = x - x0, f = c.field(u, v), n = noise(a / 1.6, x / 1.6, 7), b = noise(a / 6, x / 4, 8), fade = 1 - smooth(0.75, 1, q / c.reach);
    put(i, j, 3, c.k * fade * smooth(-0.02, 0.30, f + 0.5 * (n - 0.5) + 0.5 * (b - 0.6))); put(i, j, 1, 0.85 * fade * smooth(-0.42, 0.02, Math.max(f, c.field(u - 3.5, v)) + 0.7 * (n - 0.5) + 0.9 * (b - 0.5))); }); }
  for (const s of shells) { const k = s.size; splat(s.a, s.t, k * 1.3 + 4, (i, j, q, a, x) => { const n = noise(a / 1.7, x / 1.7, 7); put(i, j, 0, 1 - smooth(0.96 * k, 1.05 * k + 0.35, q)); put(i, j, 1, 0.8 * (1 - smooth(1.05 * k + 0.4, 1.2 * k + 0.8 + 2.6 * n, q)) * smooth(0.2, 0.6, n)); put(i, j, 3, 0.75 * (1 - smooth(k + 0.1, k + 0.5 + 1.5 * n, q)) * smooth(-0.35, 0.15, s.f)); }); }
  for (const s of trees) splat(s.a, s.t, s.size * 0.45, (i, j, q) => put(i, j, 0, 0.55 * (1 - smooth(0, s.size * 0.45, q))));
  for (let i = 0; i < w; i += 2) { const a = unwarpU((i + 1) / w) * L; if (a < 60 || a > 1110) continue; const R = profile(a)[0], n = Math.min(h / 2, Math.ceil(44 / R / TAU * h)); for (let j = -n; j < n; j += 2) { const v = mossAt(a, (j + 1) / h * TAU * R); if (v > 0) for (let q = 0; q < 4; q++) put(i + (q & 1), h / 2 + j + (q >> 1), 2, v); } }
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat); t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

// ---- standing pieces on the skin -----------------------------------------------------------------------------------
// iA: s, theta, radius it stands on, size.   iB: turn, lean toward the tail, seed, height stretch
const ATT = GLSL_ATTACH + /* glsl */`
attribute vec4 iA, iB; varying vec3 vW, vN, vL, vAx; varying vec4 vI; varying vec2 vU; uniform float uTimeV;
void stand(vec3 p, vec3 n, float upright) {
  SpineFrame f = shSpine(iA.x); vec3 r = f.up * cos(iA.y) + f.right * sin(iA.y), A = -f.tan, B, U = normalize(mix(r, f.up, upright)); A = normalize(A - U * dot(A, U)); B = cross(U, A); float c = cos(iB.x), s = sin(iB.x);
  vec3 q = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c), m = vec3(n.x * c - n.z * s, n.y, n.x * s + n.z * c); q.x += iB.y * q.y; m.y -= iB.y * m.x; vL = p; vAx = U;
  vW = f.pos + r * (iA.z * f.scale) + (A * q.x + B * q.z) * iA.w + U * q.y * iA.w * iB.w; vN = normalize(A * m.x + B * m.z + U * m.y / iB.w); vI = vec4(iB.z, iA.w, iA.x, iB.w); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const HEAD = GLSL_LIT + 'varying vec3 vW, vN, vL, vAx; varying vec4 vI; varying vec2 vU; uniform sampler2D tHide, tMoss, tLeaf;\n';

// A barnacle after the ones on whales: six plates, each a fan of ribs that widens downward, smooth panels between them that
// widen upward, a round mouth with orange flesh and a pale ruffled beak. Unit radius, about one unit high.
const RIBS = 6.5, SHELL_V = ATT + /* glsl */`
float fanAt(float f, float y) { return smoothstep(-0.05, 0.05, mix(0.43, 0.13, clamp(y, 0.0, 1.0)) - abs(f)); }
vec3 shape(float a, float r, float y) {
  vec2 c = vec2(cos(a), sin(a)); float f = fract(a * 6.0 / 6.2831853) - 0.5, sd = iB.z * 40.0, wall = smoothstep(0.42, 0.52, r), fan = fanAt(f, y);
  float k = 1.0 + wall * (0.055 * fan + 0.028 * fan * cos(f * ${(RIBS * TAU).toFixed(3)}) + 0.24 * (shNoise(c * 1.2 + sd) - 0.5));
  y *= 1.0 + (0.30 * (shNoise(c * 0.9 + sd + 5.0) - 0.5) + 0.05 * (1.0 - fan)) * smoothstep(0.3, 1.0, y);
  return vec3(c.x * r * k, y, c.y * r * k) + vec3(iB.z - 0.5, 0.0, fract(iB.z * 7.3) - 0.5) * vec3(0.45, 0.0, 0.45) * y * y;
}
void main() {
  float a = uv.x * 6.2831853, r = position.x, y = position.y; vec3 q = shape(a, r, y), ta = shape(a + 0.05, r, y) - q, tr = shape(a, r + position.z * 0.05, y + uv.y * 0.05) - q; vec3 n = cross(tr, ta); vU = vec2(a, r);
  stand(q, normalize(n + 1e-6), 0.0); vL = vec3(q.x, y, q.z);
}`;
const SHELL_F = HEAD + /* glsl */`
void main() {
  vec3 N = normalize(vN), V = uCamPos - vW; float d = length(V); V /= d; float a = vU.x, r = vU.y, y = vL.y, seed = vI.x * 40.0, inside = smoothstep(0.492, 0.466, r), f = fract(a * 0.95492966) - 0.5, px = fwidth(a) * 0.955 * ${RIBS.toFixed(1)}, fine = 1.0 - smoothstep(0.25, 0.7, px); if (px > 2.0) fine = 1.0;
  float w = mix(0.43, 0.13, clamp(y, 0.0, 1.0)), fan = smoothstep(-0.03, 0.03, w - abs(f)) * (1.0 - inside), ph = f * ${(RIBS * TAU).toFixed(3)}, rib = cos(ph), edge = smoothstep(0.05, 0.0, abs(abs(f) - w)) * (1.0 - inside);
  vec2 b = mat2(cos(seed), sin(seed), -sin(seed), cos(seed)) * vec2(cos(a), sin(a)) * r; vec4 t1 = texture(tHide, r < 0.46 ? b * 0.35 + seed : vec2(a * 0.16 + seed, y * 0.10 * vI.y + seed)), t2 = texture(tMoss, r < 0.46 ? b * 0.6 : vec2(a * 0.45, y * 0.4) + seed); vec3 X = normalize(mix(cross(vAx, N), cross(vAx, vec3(0.31, 0.2, 0.93)), step(r, 0.46))), Y = cross(N, X);
  float ring = sin(y * 34.0 + 5.0 * t1.z + 1.5 * rib * fan + seed), near = 1.0 - smoothstep(12.0, 60.0, d / vI.y);
  vec3 G = X * (-sin(ph) * fan * 0.62 * fine + sign(f) * edge * 0.5 * fine) + Y * ring * 0.13 * near * (1.0 - inside) + (X * (t2.x - 0.5) + Y * (t2.y - 0.5)) * 0.35 * near; if (dot(N, V) < 0.0) N = normalize(N - 1.02 * V * dot(N, V)); N = normalize(mix(N, vAx + 0.35 * normalize(vN), 0.92 * smoothstep(0.44, 0.34, r))); vec3 N0 = N; N = normalize(N - G * (1.0 - 0.6 * inside));
  // lime: cream on the ridges and the smooth panels, brown in the grooves, dirt and weed low down
  float groove = fan * (0.5 - 0.5 * rib), grime = smoothstep(0.62, 0.05, y + 0.55 * (t1.z - 0.5) + 0.3 * (t2.z - 0.5)); vec3 alb = mix(vec3(0.50, 0.485, 0.455), vec3(0.66, 0.645, 0.615), smoothstep(0.2, 0.9, y)) * mix(0.60, 1.05, fract(vI.x * 5.7)) * (0.86 + 0.28 * t1.z);
  alb = mix(alb, vec3(0.200, 0.150, 0.108), groove * 0.62 * mix(0.55, 1.0, fine)); alb = mix(alb, vec3(0.10, 0.066, 0.042), edge * 0.6 * fine); alb *= 1.0 - 0.10 * ring * near; alb = mix(alb, vec3(0.42, 0.33, 0.28), (1.0 - fan) * (1.0 - inside) * 0.35 * smoothstep(0.4, 1.0, y));
  alb = mix(alb, mix(vec3(0.060, 0.050, 0.032), vec3(0.052, 0.062, 0.026), t2.z), grime * 0.55); float speck = smoothstep(0.80, 0.90, t2.z * 0.6 + t1.w * 0.5) * near; alb = mix(alb, vec3(0.030), speck * 0.7);
  // mouth: orange membrane round a pale frilled beak with a slit
  float frill = length(b * vec2(1.0, 1.6)) + 0.012 * sin(a * 13.0 + seed), lip = smoothstep(0.225, 0.19, frill), slit = smoothstep(0.05, 0.02, abs(b.y)) * smoothstep(0.17, 0.13, abs(b.x));
  vec3 flesh = mix(vec3(0.30, 0.125, 0.062), vec3(0.27, 0.195, 0.125), smoothstep(0.45, 0.30, r) * (0.55 + 0.6 * t1.z)); flesh *= mix(0.6, 1.05, fract(vI.x * 3.1)); flesh = mix(flesh, vec3(0.50, 0.42, 0.34), lip * (0.72 + 0.28 * sin(a * 26.0 + seed))); flesh = mix(flesh, vec3(0.20, 0.070, 0.034), slit); flesh = mix(flesh, vec3(0.20, 0.165, 0.135), smoothstep(20.0, 90.0, d / vI.y)); alb = mix(alb, flesh, inside);
  float tiny = smoothstep(60.0, 220.0, d / vI.y); N = normalize(mix(N, vAx, 0.62 * tiny)); alb = mix(alb, vec3(0.430, 0.415, 0.385) * mix(0.72, 1.12, fract(vI.x * 5.7)), 0.70 * tiny); // too small to see plates: one chalky speck, no black hole in it
  float away = smoothstep(25.0, 90.0, d / vI.y); alb *= mix(1.0, mix(1.08, 0.66, fan) * (0.72 + 0.6 * t1.z), away * (1.0 - inside));
  float ao = mix(0.30, 1.0, smoothstep(-0.05, 0.45 + 0.25 * away, y)) * mix(1.0, mix(0.50, 0.95, smoothstep(0.42, 0.18, r)), inside) * (1.0 - 0.35 * groove * fine) * (1.0 - 0.3 * edge * fine); ao = mix(ao, 0.82, 0.75 * tiny);
  float wet = mix(smoothstep(0.35, 0.65, t1.z * 0.6 + 0.4 * t2.w), 1.0, inside) * (1.0 - 0.85 * away), s = shCloudShadow(vW) * selfShadow(vW, N0) * mix(1.0, smoothstep(0.0, 0.5, dot(normalize(mix(vAx, N0, 0.3)), uSunDir) + 0.25), inside); vec3 S = shSunColor() * s;
  alb *= vec3(0.78, 0.87, 1.0); vec3 col = alb * (S * max(dot(N, uSunDir), 0.0) * mix(0.55, 1.0, ao) + shAmbient(N) * ao); float nv = max(dot(N, V), 0.0); col += (S * mix(0.05, 0.30, inside * near) * (1.0 - tiny) * sunSpec(N, V, uSunDir, mix(0.72, 0.40, wet), 0.03) + mix(shAmbient(N), shSky(reflect(-V, N)), 0.6) * fres(nv, 0.03, mix(0.8, 0.45, wet)) * mix(0.25, 1.0, near) * smoothstep(-0.2, 0.3, dot(reflect(-V, N0), vAx))) * ao;
  gl_FragColor = vec4(shAtmosphere(col, vW), 1.0);
}`;
// rows: [radius, height]; four meshes of falling detail in one index, so a stretch of body picks one by draw range
function shellGeometry() {
  const full = [[0.99, -0.22], [1.04, -0.02], [1.06, 0.14], [1.05, 0.30], [1.00, 0.46], [0.91, 0.62], [0.80, 0.77], [0.68, 0.89], [0.58, 0.96], [0.51, 0.985], [0.45, 0.93], [0.41, 0.80], [0.31, 0.78], [0.20, 0.88], [0.13, 0.93], [0.0, 0.87]], lods = [[46, full], [20, [0, 2, 4, 6, 8, 9, 11, 13, 15].map(i => full[i])], [11, [1, 4, 7, 9, 11, 15].map(i => full[i])], [6, [2, 6, 9, 13].map(i => full[i])]];
  const p = [], uv = [], ix = [], lod = []; for (const [n, prof] of lods) { const base = p.length / 3, at = ix.length; prof.forEach(([r, y], j) => { const a = prof[Math.max(j - 1, 0)], b = prof[Math.min(j + 1, prof.length - 1)], dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy); for (let i = 0; i <= n; i++) { p.push(r, y, dr / l); uv.push(i / n, dy / l); } });
    for (let j = 0; j < prof.length - 1; j++) for (let i = 0; i < n; i++) { const a = base + j * (n + 1) + i, b = a + n + 1; ix.push(a, b, a + 1); if (j < prof.length - 2) ix.push(b, b + 1, a + 1); } lod.push([at, ix.length - at]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.userData.lod = lod; return g;
}

// ---- trees and grass ---------------------------------------------------------------------------------------------------
function tube(out, pts, rad, seg) {
  const b = out.p.length / 3; pts.forEach((q, k) => { const d = pts[Math.min(k + 1, pts.length - 1)].clone().sub(pts[Math.max(k - 1, 0)]).normalize(), x = new THREE.Vector3(0.31, 0.2, 0.93).cross(d).normalize(), y = d.clone().cross(x); for (let i = 0; i < seg; i++) { const a = i / seg * TAU, n = x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y, Math.sin(a)); out.p.push(q.x + n.x * rad[k], q.y + n.y * rad[k], q.z + n.z * rad[k]); out.n.push(n.x, n.y, n.z); out.c.push(-1, i / seg); } });
  for (let k = 0; k < pts.length - 1; k++) for (let i = 0; i < seg; i++) { const a = b + k * seg + i, c = b + k * seg + (i + 1) % seg; out.ix.push(a, a + seg, c, a + seg, c + seg, c); }
}
// A thorn tree on a sea cliff: bare crooked trunk, limbs only on the lee side (+x, toward the tail), thin flat layers of leaf combed out behind.
function tree(seed, { trunk = 0.62, pads = 11, spread = 1, dead = false } = {}) {
  const r = rng(seed), out = { p: [], n: [], c: [], ix: [] }, V = (x, y, z) => new THREE.Vector3(x, y, z), path = [V(-0.03, -0.08, 0)], rad = [0.040], limbs = []; let q = V(0, 0, 0), d = V(0.10 + r() * 0.2, 1, (r() - 0.5) * 0.5).normalize();
  for (let k = 0; k < 8; k++) { path.push(q.clone()); rad.push(0.029 * (1 - k / 9.5) + (k ? 0 : 0.006)); q = q.clone().addScaledVector(d, trunk / 6); d.add(V(0.10 + 0.05 * k + r() * 0.14, -0.05, (r() - 0.5) * 0.75)).normalize(); } tube(out, path, rad, 6); const trunkEnd = out.ix.length;
  for (let k = 0; k < pads; k++) { const at = 3 + Math.floor(Math.pow(k / pads, 0.8) * 5.9), s = path[at], bd = V(0.35 + r() * 0.9, 0.55 + r() * 0.5, (r() - 0.5) * 2.4).normalize(), len = (0.13 + r() * 0.30) * spread, b = [s.clone()], br = [0.013]; let c = s.clone(); for (let j = 0; j < 3; j++) { c = c.clone().addScaledVector(bd, len / 3); bd.add(V(0.40, -0.16, (r() - 0.5) * 0.7)).normalize(); b.push(c); br.push(0.0095 * (1 - j / 3.3)); } tube(out, b, br, 3); limbs.push([c, 0.7 + r() * 0.6]); if (dead) { const e = c.clone().add(V(0.08 + r() * 0.1, 0.03 + r() * 0.1, (r() - 0.5) * 0.15)); tube(out, [b[2], c, e], [0.006, 0.005, 0.001], 3); } }
  const twigs = out.ix.splice(trunkEnd), cards = dead ? 0 : 20; limbs.push([path[8].clone(), 1.1]); for (let k = 0; k < cards; k++) for (const [t, z] of limbs) {
    const an = r() * TAU, R = Math.sqrt(r()), o = V(Math.cos(an) * R * 0.165 + 0.03, (r() - 0.45) * 0.085 - 0.035 * R * R, Math.sin(an) * R * 0.130).multiplyScalar(z * spread), s = (0.046 + r() * 0.036) * (0.75 + 0.35 * z), c = t.clone().add(o), a = V(1, (r() - 0.5) * 1.0, (r() - 0.5) * 1.2).normalize(), b2 = V((r() - 0.5) * 0.8, (r() - 0.5) * 1.5, 1).cross(a).cross(a).normalize(), n = V(o.x * 3.4, 0.30 + o.y * 9, o.z * 4.5).normalize(), i = out.p.length / 3, sh = clamp(0.62 + o.y * 7 + R * 0.25, 0.15, 1);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { out.p.push(c.x + (a.x * u * 1.35 + b2.x * v) * s, c.y + (a.y * u * 1.35 + b2.y * v) * s, c.z + (a.z * u * 1.35 + b2.z * v) * s); out.n.push(n.x * 1.001, n.y, n.z); out.c.push(u * 0.5 + 0.5 + 2 * Math.floor(sh * 8), v * 0.5 + 0.5); } out.ix.push(i, i + 1, i + 2, i, i + 2, i + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(out.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(out.c, 2)); const leaves = out.ix.length - trunkEnd, part = q => trunkEnd + Math.floor(leaves * q / 6) * 6; g.setIndex(out.ix.concat(twigs)); g.userData.lod = [[0, out.ix.length + twigs.length], [0, part(dead ? 1 : 0.6)], [0, part(0.3)]]; if (dead) g.userData.lod = [g.userData.lod[0]]; return g;
}
function leafMap() { // a twig of small leaves pointing down the wind: r shade, a cover
  const n = 128, d = new Uint8Array(n * n * 4), r = rng(77); for (let k = 0; k < 86; k++) { const x = 0.08 + r() * 0.84, y = 0.5 + (r() + r() - 1) * 0.44 * Math.sqrt(Math.max(0.05, 1 - (2 * x - 1) ** 2)), t = (r() - 0.5) * 2.2, L1 = 0.045 + r() * 0.045, W1 = L1 * 0.40, sh = 110 + r() * 145; for (let j = -14; j <= 14; j++) for (let i = -14; i <= 14; i++) { const px = Math.floor(x * n) + i, py = Math.floor(y * n) + j; if (px < 1 || py < 1 || px > n - 2 || py > n - 2) continue; const u = i / n, v = j / n, p = (u * Math.cos(t) + v * Math.sin(t)) / L1, q = (-u * Math.sin(t) + v * Math.cos(t)) / W1; if (p * p + Math.abs(q) < 1) { const o = (py * n + px) * 4; d[o] = sh * (0.75 + 0.25 * Math.abs(q)); d[o + 3] = 255; } } }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}
const TREE_V = ATT + /* glsl */`varying float vSh; void main() { float lv = uv.x < -0.5 ? 0.0 : 1.0, cell = floor(max(uv.x, 0.0) * 0.5 + 0.001), t = uTimeV, k = position.y * position.y; vU = vec2(lv > 0.5 ? uv.x - 2.0 * cell : -1.0, uv.y); vSh = cell / 8.0; vec3 p = position;
  p.x += k * (0.030 * sin(t * 1.7 + iB.z * 50.0) + 0.04) + lv * 0.008 * sin(t * 7.0 + p.z * 30.0 + iB.z * 20.0); p.z += k * 0.022 * sin(t * 2.3 + iB.z * 31.0) + lv * 0.007 * sin(t * 8.3 + p.x * 31.0); stand(p, normal, 0.45); }`;
const TREE_F = HEAD + /* glsl */`varying float vSh;
void main() {
  vec3 N = normalize(vN), V = uCamPos - vW; float d = length(V); V /= d; vec3 alb; float leaf = 0.0, ao = 1.0;
  if (vU.x < 0.0) { if (vU.x > -0.5) discard; if (dot(N, V) < 0.0) N = -N; alb = vec3(0.046, 0.039, 0.032) * (0.5 + 0.9 * shNoise(vL * vec3(60.0, 9.0, 60.0))); ao = 0.50 + 0.50 * smoothstep(0.0, 0.35, vL.y); }
  else { vec4 t = texture(tLeaf, vU); if (t.w < mix(0.5, 0.28, smoothstep(60.0, 400.0, d))) discard; float hue = fract(vI.x * 7.3); alb = mix(vec3(0.024, 0.040, 0.014), vec3(0.072, 0.092, 0.030), t.x * 0.7 + 0.3 * hue); alb = mix(alb, vec3(0.120, 0.082, 0.036), smoothstep(0.85, 0.98, hue) * 0.4); leaf = 1.0; ao = mix(0.30, 1.0, vSh); }
  float s = shCloudShadow(vW) * selfShadow(vW + uSunDir * 3.0, N * 0.5), nl = dot(N, uSunDir), to = max(dot(-V, uSunDir), 0.0); vec3 S = shSunColor() * s, col = alb * (S * mix(max(nl, 0.0), max(0.0, nl * 0.65 + 0.35), leaf) * mix(ao, 1.0, 0.35) + shAmbient(N) * ao);
  col += leaf * alb * vec3(1.25, 1.0, 0.35) * S * (0.60 * max(-nl, 0.0) + 2.4 * pow(to, 3.0)) * mix(ao, 1.0, 0.3); col += S * sunSpec(N, V, uSunDir, 0.45, 0.035) * mix(1.0, 0.6, leaf) * ao + shSky(reflect(-V, N)) * fres(abs(dot(N, V)), 0.03, 0.6) * ao * mix(0.7, 0.2, leaf);
  gl_FragColor = vec4(shAtmosphere(col, vW), 1.0);
}`;
function tuft() { const p = []; for (let i = 0; i < 9; i++) { const a = i * 2.4, c = Math.cos(a), s = Math.sin(a), R = 0.62 * Math.sqrt(i / 9), w = 0.038, x = Math.cos(i * 1.7) * R, z = Math.sin(i * 1.7) * R, h = 0.55 + 0.45 * ((i * 37) % 10) / 10; p.push(x - s * w, 0, z + c * w, x + s * w, 0, z - c * w, x + c * 0.16, h, z + s * 0.16); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); return g; }
const GRASS_V = ATT + 'uniform vec3 uCamPos;' + /* glsl */`void main() { vU = vec2(position.y, 0.0); vec3 p = position; float k = p.y * p.y; p.x += k * (0.5 + 0.22 * sin(uTimeV * 2.6 + iA.x * 900.0) + 0.10 * sin(uTimeV * 6.1 + iB.z * 60.0)); p.z += k * 0.16 * sin(uTimeV * 3.3 + iB.z * 40.0); stand(p, vec3(0.0, 1.0, 0.0), 0.0); if (distance(vW, uCamPos) > 260.0 * (0.4 + 0.6 * iB.z)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`;
const GRASS_F = HEAD + /* glsl */`void main() { vec3 N = normalize(vN), V = normalize(uCamPos - vW), alb = mix(vec3(0.022, 0.034, 0.010), mix(vec3(0.075, 0.094, 0.030), vec3(0.150, 0.115, 0.055), fract(vI.x * 5.7)), vU.x); float s = shCloudShadow(vW) * selfShadow(vW + uSunDir * 2.0, N); vec3 S = shSunColor() * s; float nl = dot(N, uSunDir); vec3 col = alb * (S * (0.25 + 0.6 * max(nl, 0.0) + 1.6 * pow(max(dot(-V, uSunDir), 0.0), 5.0) * vU.x) + shAmbient(N)) * mix(0.35, 1.0, vU.x); gl_FragColor = vec4(shAtmosphere(col, vW), 1.0); }`;

export function buildGrowth(radius, shadow, group, pieces, ctx = {}) {
  const Q = ctx.quality === 'low' ? 0 : ctx.quality === 'medium' ? 1 : 2, r = rng(5150), time = LIT_UNIFORMS.uTime, row = v => [v.a / L, v.t, v.h, v.size, v.turn, v.lean, v.seed, v.tall];
  const instances = (geo, list) => { const g = new THREE.InstancedBufferGeometry(), A = new Float32Array(list.length * 4), B = new Float32Array(list.length * 4); g.index = geo.index; for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]); list.forEach((v, i) => { const q = row(v); A.set(q.slice(0, 4), i * 4); B.set(q.slice(4), i * 4); }); g.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(B, 4)); g.instanceCount = list.length; return g; };
  // One mesh per clump (key), so clumps out of view or round the far side cost nothing. steps: distances at which the next lighter mesh takes over; end: gone.
  const spine = ctx.creature.spine, f = Spine.makeFrame();
  const plant = (geo, list, vert, frag, { key = v => Math.floor(v.a / 45), cast = true, extra = {}, steps = [], end = Infinity } = {}) => {
    if (!list.length) return; const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...LIT_UNIFORMS, uTimeV: time, tHide: CU.tHide, tMoss: CU.tMoss, ...extra }, vertexShader: vert, fragmentShader: frag }), lod = geo.userData.lod || [[0, geo.index ? geo.index.count : geo.attributes.position.count]], bins = new Map();
    for (const v of list) { const k = key(v); bins.has(k) ? bins.get(k).push(v) : bins.set(k, [v]); }
    for (const part of bins.values()) {
      const g = instances(geo, part), mean = k => part.reduce((s, v) => s + v[k], 0) / part.length, a = mean('a'), c = mean('t'), h = mean('h'), R = Math.max(profile(a)[0], 3), wide = Math.max(...part.map(v => Math.hypot(v.a - a, (v.t - c) * R) + v.size)), turn = Math.min(0.95, wide / R + 0.12);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); g.userData = { s0: Math.min(...part.map(v => v.a)) / L, s1: Math.max(...part.map(v => v.a)) / L, pad: 72 }; const m = new THREE.Mesh(g, mat), s = a / L, co = Math.cos(c), si = Math.sin(c);
      m.userData.pick = cam => {
        spine.frame(s, f); const p = cam.position, nx = f.up.x * co + f.right.x * si, ny = f.up.y * co + f.right.y * si, nz = f.up.z * co + f.right.z * si, x = p.x - f.pos.x - nx * h, y = p.y - f.pos.y - ny * h, z = p.z - f.pos.z - nz * h, l = Math.hypot(x, y, z), d = Math.max(0, l - wide) * Math.tan(cam.fov * Math.PI / 360) / 0.55;
        let k = 0; while (k < steps.length && d > steps[k]) k++; const q = lod[Math.min(k, lod.length - 1)]; g.setDrawRange(q[0], d > end || (l > 2 * wide && x * nx + y * ny + z * nz < -turn * l) ? 0 : q[1]); m.visible = g.drawRange.count > 0;
      }; group.add(m); pieces.push(m); }
    if (cast) { const g = instances(geo, list), q = lod[lod.length - 1]; g.setDrawRange(q[0], q[1]); shadow.add(g, vert, { ...BASE_UNIFORMS, uTimeV: time, uCamPos: LIT_UNIFORMS.uCamPos }); }
  };
  const grown = placeShells(radius), { shells } = grown, trees = placeTrees(radius), shell = shellGeometry(), SV = GLSL_NOISE + SHELL_V;
  GROWN.tGrown.value = paint(grown, trees, Q ? 4096 : 2048, Q ? 1024 : 512); ctx.renderer?.initTexture(GROWN.tGrown.value);
  const q = [0.3, 0.6, 1][Q], patch = v => v.c, size = (lo, hi) => shells.filter(v => v.size > lo && v.size <= hi);
  plant(shell, size(1.7, 99), SV, SHELL_F, { key: patch, steps: [26 * q, 110 * q, 420 * q] }); plant(shell, size(0.8, 1.7), SV, SHELL_F, { key: patch, cast: false, steps: [5 * q, 34 * q, 150 * q], end: 1300 * q }); plant(shell, size(0, 0.8), SV, SHELL_F, { key: patch, cast: false, steps: [-1, 12 * q, 50 * q], end: 380 * q });
  const leaf = { tLeaf: { value: leafMap() } }, kinds = [tree(11), tree(29, { trunk: 0.50, pads: 13, spread: 1.15 }), tree(43, { trunk: 0.72, pads: 9, spread: 0.9 }), tree(57, { pads: 7, dead: true }), tree(71, { trunk: 0.34, pads: 12, spread: 1.05 })];
  kinds.forEach((g, i) => plant(g, trees.filter((v, k) => (k * 7 % 13 === 5 ? 3 : [0, 1, 2, 4][k % 4]) === i), TREE_V, TREE_F, { steps: Q > 1 ? [95, 360] : [35, 160], extra: leaf }));
  const blades = []; for (let i = 0; i < [5000, 12000, 26000][Q]; i++) { const a = 185 + 800 * r() ** 1.1, x = (r() + r() - 1) * 32, m = mossAt(a, x), k = r(), t = x / profile(a)[0]; if (m < 0.25 + 0.5 * k) continue; blades.push({ a, t, h: radius(a / L, t) - 0.06, size: (0.45 + 0.85 * r() * r()) * (0.6 + 0.5 * m), turn: (r() - 0.5) * 1.6, lean: 0.45, seed: r(), tall: 0.6 + r() * 0.5 }); }
  plant(tuft(), blades, GRASS_V, GRASS_F, { cast: false, end: 140 });
  return { shells: shells.length, widest: Math.round(Math.max(...shells.map(s => s.size)) * 21) / 10, trees: trees.length, tufts: blades.length };
}
