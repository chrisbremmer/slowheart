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
    const big = giants ? 4.3 : 1.9 + 1.4 * r() * k, sizes = [], least = 0.40, p = 1.0, top = 1 - Math.pow(least / big, p); // from least to big, ever fewer toward the large; a hard upper limit would leave a crowd of equal ones
    for (let i = 0, n = Math.round(rad * rad * 2.9 * k + 150); i < n; i++) sizes.push(least * Math.pow(1 - r() * top, -1 / p)); sizes.sort((a, b) => b - a);
    for (const size of sizes) {
      const [bx, by, br, el, an] = blots[Math.floor(r() * blots.length)], w = r() * TAU, l = Math.sqrt(r()) * br * 1.1, X = Math.cos(w) * l * el, Y = Math.sin(w) * l, stray = r() < 0.12, by1 = !stray && mine.length > 3 && r() < 0.62 && mine[Math.floor(r() * mine.length)], snug = by1 && (by1.size + size) * (0.91 + 0.05 * r()); // most settle against one that is already there
      const u = by1 ? by1.a - a0 + Math.cos(w) * snug : stray ? (r() + r() - 1) * rad * 2.3 : bx + X * Math.cos(an) - Y * Math.sin(an), v = by1 ? by1.x - x0 + Math.sin(w) * snug : stray ? (r() + r() - 1) * rad * 1.7 : by + X * Math.sin(an) + Y * Math.cos(an), f = field(u, v), a = a0 + u, x = x0 + v, t = x / Math.max(profile(a)[0], 4);
      if (f < 0.10 + 0.05 * size && !(size < 1.8 && f > -0.9 && r() < 0.16)) continue; if (a < 12 || a > 1400 || Math.abs(t) > 2.6 || wounded(a, t) || !clearOfIron(a, x, size)) continue;
      if (size > 0.3 * profile(a)[0] || mine.some(q => Math.hypot(q.a - a, q.x - x) < (q.size + size) * 0.90)) continue;
      mine.push({ a, x, t, size, f, c });
    }
    for (const q of mine) out.push({ ...q, h: radius(q.a / L, q.t) - 0.10 * q.size - 0.15, turn: r() * TAU, lean: (r() - 0.35) * 0.5, seed: r(), tall: 0.72 + 0.55 * r() * r() + 0.16 * r() });
    mats.push({ a: a0, t: t0, reach: rad * 1.9, field, k: 0.55 + 0.45 * r() });
  });
  return { shells: out, mats };
}
// Groves in the shelter of the ridge, open ground between them, a few single trees out on the shoulders, and low scrub round and between them all.
// The wind trims a grove to a wedge: its windward end is cropped short, the tallest stand well behind.
function placeTrees(radius) {
  const r = rng(777), trees = [], scrub = [], groves = []; for (let i = 0; i < 24; i++) groves.push([212 + 620 * Math.pow((i + r()) / 24, 1.05), (r() - 0.5) * 24, 9 + r() * 22, 0.35 + r(), 5 + r() * 7]);
  const stand = (list, a, x, size, near) => { if (!clearOfIron(a, x, 2.5) || near.some(q => Math.hypot(q.a - a, q.x - x) < 0.30 * (q.size + size))) return; const t = x / profile(a)[0]; list.push({ a, x, t, size, h: radius(a / L, t) - 0.05 * size, turn: (r() - 0.5) * 0.7, lean: r() * 0.22, seed: r(), tall: 0.84 + r() * 0.30 }); };
  for (let i = 0; i < 6000 && trees.length < 230; i++) {
    const g = groves[Math.floor(r() * groves.length)], lone = r() < 0.10, u = r() + r() - 1, a = lone ? 200 + r() * 720 : g[0] + u * g[2], x = lone ? (r() - 0.5) * 44 : g[1] + (r() + r() - 1) * g[4]; if (r() > g[3] || mossAt(a, x) < 0.40) continue;
    stand(trees, a, x, (2.7 + 5.0 * Math.pow(r(), 1.7)) * (lone ? 0.85 : 0.60 + 0.55 * smooth(-0.9, 0.5, u)) * (1 - 0.30 * smooth(600, 900, a)), trees);
  }
  for (let i = 0; i < 9000 && scrub.length < 430; i++) {
    const g = groves[Math.floor(r() * groves.length)], free = r() < 0.45, a = free ? 190 + r() * 780 : g[0] + (r() + r() - 1.1) * g[2] * 1.5, x = free ? (r() + r() - 1) * 34 : g[1] + (r() + r() - 1) * g[4] * 2.0; if (mossAt(a, x) < 0.30 + 0.35 * r()) continue;
    stand(scrub, a, x, (1.2 + 2.2 * Math.pow(r(), 1.5)) * (1 - 0.25 * smooth(600, 950, a)), scrub);
  }
  return { trees, scrub };
}

// ---- the painted map --------------------------------------------------------------------------------------------
// r contact darkness, g pale scarred skin, b moss, a crust. Same warp along the body as the hide's own maps.
// Two layers in one picture: what grows where on the body, and a tile of small barnacles. A shader may read 16 pictures at most and the fins already need 15, so this takes only one place.
export const GROWN = { tGrown: { value: null } };
export const GLSL_GROWN = /* glsl */`
uniform highp sampler2DArray tGrown; uniform sampler2D tMoss; vec4 gwn = vec4(0.0);
vec4 smallShells(vec2 tiles) { return texture(tGrown, vec3(tiles * 512.0 / vec2(textureSize(tGrown, 0).xy), 1.0)); }
void grown(float s, float th, float a, float dist, inout vec4 m, inout float ao) {
  vec4 g = texture(tGrown, vec3(shWarpU(s), th / 6.28318531 + 0.5, 0.0)); ao *= 1.0 - mix(0.82, 0.46, smoothstep(120.0, 700.0, dist)) * g.x;
  m.x = max(m.x * (1.0 - g.w), 0.5 * g.y); m.y *= smoothstep(0.02, 0.75, g.z) * 0.92; m.w = g.w; gwn = g;
}
// Moss: cushions a stride wide with dark gaps between them, tussocks combed down the wind, patches of dry grass and grey lichen. The colours are its own, whatever skin lies under it.
// Skin round the shells: bleached, with the pale rings that lost shells leave behind, then a crust of small barnacles pressed together, each whole or not there.
vec3 grownSkin(vec3 alb, vec2 p, float dist, vec3 A, vec3 B, inout vec3 N) {
  if (gwn.y + gwn.z + gwn.w < 0.01) return alb; vec4 f = texture(tHide, p / 23.0); float far = smoothstep(150.0, 600.0, dist);
  if (gwn.z > 0.01) { // soft tones from the smooth noise; the cells of the moss tile only give relief, or it looks paved
    vec4 g = texture(tHide, vec2(p.x / 14.0, p.y / 6.5) + 0.6), t = texture(tMoss, vec2(p.x / 15.0, p.y / 10.0) + 0.09 * (g.xy - 0.5) + 0.15); float k = smoothstep(0.05, 0.40, gwn.z + 0.70 * (g.z - 0.5) + 0.20 * (t.z - 0.5)), tone = smoothstep(0.22, 0.78, 0.48 * g.z + 0.38 * f.z + 0.14 * t.z), dry = smoothstep(0.52, 0.66, 0.6 * f.z + 0.4 * g.z), grey = smoothstep(0.46, 0.34, f.z) * smoothstep(0.45, 0.60, g.z);
    vec3 m = mix(vec3(0.090, 0.148, 0.060), vec3(0.220, 0.318, 0.124), tone); m = mix(m, vec3(0.330, 0.272, 0.150) * (0.65 + 0.7 * g.z), 0.75 * dry); m = mix(m, vec3(0.310, 0.350, 0.276), 0.55 * grey);
    alb = mix(alb, m * mix(0.66, 1.0, t.w) * (1.0 - 0.35 * g.w), k); N = normalize(N - k * (0.50 * ((g.x - 0.5) * A + (g.y - 0.5) * B) + 0.40 * (1.0 - far) * ((t.x - 0.5) * A + (t.y - 0.5) * B)));
  }
  if (gwn.y + gwn.w < 0.01) return alb; vec4 c = smallShells(p / 11.0), o = smallShells(p.yx / 23.0 + 0.37); float nigh = 1.0 - far;
  float halo = gwn.y * smoothstep(0.28, 0.62, f.z), e = gwn.w * (0.86 + 0.50 * (f.z - 0.5)) + 1.05 * (c.w - 0.75) * (1.0 - 0.8 * far), crust = smoothstep(0.34, 0.42 + 0.12 * far, e);
  float ring = smoothstep(0.07, 0.24, length(o.xy - 0.5)) * smoothstep(0.72, 0.80, o.w) * smoothstep(0.10, 0.45, gwn.y) * (1.0 - crust) * nigh, gap = smoothstep(0.42, 0.12, c.w) * smoothstep(0.25, 0.55, gwn.w) * nigh;
  alb = mix(alb, vec3(0.120, 0.138, 0.172) * (0.5 + 1.2 * f.z), halo * 0.62); alb = mix(alb, vec3(0.250, 0.262, 0.285), 0.42 * ring); alb *= 1.0 - 0.72 * gap;
  N = normalize(N - crust * nigh * 3.0 * ((c.x - 0.5) * A + (c.y - 0.5) * B));
  return mix(alb, mix(mix(vec3(0.066, 0.052, 0.040), vec3(0.640, 0.655, 0.655), c.z), vec3(0.335, 0.335, 0.325), far), crust * 0.97);
}`;
// A tile of small barnacles of all sizes. rg: slope, b: shade (ribs, dark rim, flesh in the mouth), a: 0 between the shells, else a number of its own per shell, 0.5 to 1.
function crustMap(n = 512, m = 11) {
  const r = rng(404), d = new Uint8Array(n * n * 4), top = new Float32Array(n * n), all = [], sizes = [], k = n / m, apart = (q, x, y) => { let u = q.x - x, v = q.y - y; u -= Math.round(u / m) * m; v -= Math.round(v / m) * m; return u * u + v * v; }; for (let i = 0; i < 4200; i++) sizes.push(0.15 * Math.pow(1 - r() * 0.90, -1 / 1.55)); sizes.sort((a, b) => b - a);
  for (const R of sizes) { const x = r() * m, y = r() * m; let ok = true; for (let i = 0; i < all.length && ok; i++) { const s = (all[i].R + R) * 0.90; ok = apart(all[i], x, y) >= s * s; } if (ok) all.push({ x, y, R, id: r(), tone: 0.62 + 0.38 * r(), turn: r() * TAU, lean: r() * TAU, el: 0.05 + 0.13 * r() }); }
  for (let i = 0; i < n * n; i++) { d[i * 4] = d[i * 4 + 1] = 128; d[i * 4 + 2] = 26; }
  for (const q of all) { const w = Math.ceil(q.R * k) + 1, X = Math.round(q.x * k), Y = Math.round(q.y * k); for (let j = -w; j <= w; j++) for (let i = -w; i <= w; i++) {
    const u = ((X + i + 0.5) / k - q.x) / q.R, v = ((Y + j + 0.5) / k - q.y) / q.R; if (u * u + v * v > 1.3) continue; const a = Math.atan2(v, u), out = 1 + q.el * Math.cos(2 * a + q.turn) + 0.06 * Math.cos(3 * a + q.lean) + 0.035 * Math.cos(6 * a + q.turn), l = Math.sqrt(u * u + v * v) / out, u2 = u - 0.17 * Math.cos(q.lean), v2 = v - 0.17 * Math.sin(q.lean), l2 = Math.sqrt(u2 * u2 + v2 * v2) / out, o = ((Y + j + n) % n) * n + (X + i + n) % n; if (l > 1) continue;
    const e = clamp((l - 0.40) / 0.60, 0, 0.94), h = Math.sqrt(1 - e * e), dip = smooth(0.42, 0.30, l2); if (h <= top[o]) continue; top[o] = h;
    const steep = -e / h * 1.25 * (1 - dip) + 1.1 * dip * smooth(0.16, 0.28, l2), rib = 0.5 - 0.5 * Math.cos(a * 11 + q.turn), shade = q.tone * (1 - 0.42 * rib * rib * smooth(0.46, 0.66, l)) * (1 - 0.60 * smooth(0.78, 1, l)) * (1 - 0.55 * smooth(0.50, 0.42, l2)), s = shade * (1 - dip) + dip * (0.36 + 0.16 * smooth(0.18, 0.08, l2));
    d[o * 4] = clamp(0.5 + 0.2 * steep * u / (l || 1), 0, 1) * 255; d[o * 4 + 1] = clamp(0.5 + 0.2 * steep * v / (l || 1), 0, 1) * 255; d[o * 4 + 2] = s * 255; d[o * 4 + 3] = (0.5 + 0.5 * q.id) * 255; } }
  return d;
}
function paint({ shells, mats }, trees, w, h) {
  const d = new Uint8Array(w * h * 8), put = (i, j, c, v) => { const o = (((j % h) + h) % h * w + i) * 4 + c; if (v * 255 > d[o]) d[o] = v * 255; };
  const splat = (a, t, reach, f) => { const R = Math.max(profile(a)[0], 3), i0 = Math.max(0, Math.floor(warpU((a - reach) / L) * w)), i1 = Math.min(w - 1, Math.ceil(warpU((a + reach) / L) * w)), dj = reach / R / TAU * h, jc = (t / TAU + 0.5) * h; for (let i = i0; i <= i1; i++) { const u = unwarpU((i + 0.5) / w) * L - a; for (let j = Math.floor(jc - dj); j <= jc + dj; j++) { const v = ((j + 0.5) / h - 0.5) * TAU * R - t * R, q = Math.hypot(u, v); if (q < reach) f(i, j, q, a + u, t * R + v); } } };
  // mats of crust follow the same ragged field as the shells; bleached skin frays out round them and trails toward the tail
  for (const c of mats) { const x0 = c.t * Math.max(profile(c.a)[0], 6); splat(c.a, c.t, c.reach, (i, j, q, a, x) => { const u = a - c.a, v = x - x0, f = c.field(u, v), n = noise(a / 1.6, x / 1.6, 7), b = noise(a / 6, x / 4, 8), fade = 1 - smooth(0.45, 1, q / c.reach);
    put(i, j, 3, c.k * fade * smooth(0.0, 0.46, f + 0.5 * (n - 0.5) + 0.5 * (b - 0.6))); put(i, j, 1, 0.85 * fade * smooth(-0.42, 0.02, Math.max(f, c.field(u - 3.5, v)) + 0.7 * (n - 0.5) + 0.9 * (b - 0.5))); }); }
  for (const s of shells) { const k = s.size; splat(s.a, s.t, k * 1.3 + 4, (i, j, q, a, x) => { const n = noise(a / 1.7, x / 1.7, 7); put(i, j, 0, 1 - smooth(0.96 * k, 1.05 * k + 0.35, q)); put(i, j, 1, 0.8 * (1 - smooth(1.05 * k + 0.4, 1.2 * k + 0.8 + 2.6 * n, q)) * smooth(0.2, 0.6, n)); put(i, j, 3, 0.75 * (1 - smooth(k + 0.1, k + 0.5 + 1.5 * n, q)) * smooth(-0.35, 0.15, s.f)); }); }
  for (const s of trees) splat(s.a, s.t, s.size * 0.45, (i, j, q) => put(i, j, 0, 0.55 * (1 - smooth(0, s.size * 0.45, q))));
  for (let i = 0; i < w; i += 2) { const a = unwarpU((i + 1) / w) * L; if (a < 60 || a > 1110) continue; const R = profile(a)[0], n = Math.min(h / 2, Math.ceil(44 / R / TAU * h)); for (let j = -n; j < n; j += 2) { const v = mossAt(a, (j + 1) / h * TAU * R); if (v > 0) for (let q = 0; q < 4; q++) put(i + (q & 1), h / 2 + j + (q >> 1), 2, v); } }
  const n = 512, tile = crustMap(n); for (let j = 0; j < h; j++) for (let i = 0; i < w; i += n) d.set(tile.subarray((j % n) * n * 4, (j % n + 1) * n * 4), (w * h + j * w + i) * 4);
  const t = new THREE.DataArrayTexture(d, w, h, 2); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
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
  float groove = fan * (0.5 - 0.5 * rib), grime = smoothstep(0.62, 0.05, y + 0.55 * (t1.z - 0.5) + 0.3 * (t2.z - 0.5)); vec3 alb = mix(vec3(0.57, 0.545, 0.495), vec3(0.75, 0.735, 0.690), smoothstep(0.2, 0.9, y)) * mix(0.72, 1.05, fract(vI.x * 5.7)) * (0.88 + 0.24 * t1.z);
  alb = mix(alb, vec3(0.250, 0.190, 0.135), groove * groove * 0.70 * mix(0.45, 1.0, fine)); alb = mix(alb, vec3(0.13, 0.088, 0.056), edge * 0.55 * fine); alb *= 1.0 - 0.10 * ring * near; alb = mix(alb, vec3(0.56, 0.44, 0.37), (1.0 - fan) * (1.0 - inside) * 0.30 * smoothstep(0.4, 1.0, y));
  alb = mix(alb, mix(vec3(0.060, 0.050, 0.032), vec3(0.052, 0.062, 0.026), t2.z), grime * 0.55); float speck = smoothstep(0.80, 0.90, t2.z * 0.6 + t1.w * 0.5) * near; alb = mix(alb, vec3(0.030), speck * 0.7);
  alb *= 1.0 - 0.62 * smoothstep(0.445, 0.475, r) * smoothstep(0.56, 0.50, r) * (1.0 - 0.5 * near);
  // mouth: orange membrane round a pale frilled beak with a slit
  float frill = length(b * vec2(1.0, 1.6)) + 0.012 * sin(a * 13.0 + seed), lip = smoothstep(0.225, 0.19, frill), slit = smoothstep(0.05, 0.02, abs(b.y)) * smoothstep(0.17, 0.13, abs(b.x));
  vec3 flesh = mix(vec3(0.30, 0.125, 0.062), vec3(0.27, 0.195, 0.125), smoothstep(0.45, 0.30, r) * (0.55 + 0.6 * t1.z)); flesh *= mix(0.6, 1.05, fract(vI.x * 3.1)); flesh = mix(flesh, vec3(0.50, 0.42, 0.34), lip * (0.72 + 0.28 * sin(a * 26.0 + seed))); flesh = mix(flesh, vec3(0.20, 0.070, 0.034), slit); flesh = mix(flesh, vec3(0.34, 0.265, 0.200), smoothstep(20.0, 90.0, d / vI.y)); alb = mix(alb, flesh, inside);
  float tiny = smoothstep(60.0, 220.0, d / vI.y); N = normalize(mix(N, vAx, 0.74 * tiny)); alb = mix(alb, vec3(0.590, 0.570, 0.530) * mix(0.72, 1.10, fract(vI.x * 5.7)), 0.80 * tiny); // too small to see plates: one chalky speck, no black hole in it
  float away = smoothstep(25.0, 90.0, d / vI.y); alb *= mix(1.0, mix(1.04, 0.86, fan) * (0.78 + 0.44 * t1.z), away * (1.0 - inside));
  float ao = mix(0.30, 1.0, smoothstep(-0.05, 0.45 + 0.25 * away, y)) * mix(1.0, mix(0.50, 0.95, smoothstep(0.42, 0.18, r)), inside) * (1.0 - 0.35 * groove * fine) * (1.0 - 0.3 * edge * fine); ao = mix(ao, 0.82, 0.75 * tiny);
  float wet = mix(smoothstep(0.35, 0.65, t1.z * 0.6 + 0.4 * t2.w), 1.0, inside) * (1.0 - 0.85 * away), damp = smoothstep(0.40, 0.62, 0.6 * t1.z + 0.4 * fract(vI.x * 11.3)) * (1.0 - inside), /* beads and films of water on some of the plates */ s = shCloudShadow(vW) * selfShadow(vW, N0) * mix(1.0, smoothstep(0.0, 0.5, dot(normalize(mix(vAx, N0, 0.3)), uSunDir) + 0.25), inside); vec3 S = shSunColor() * s;
  alb *= vec3(0.78, 0.87, 1.0); vec3 col = alb * (S * max(dot(N, uSunDir), 0.0) * mix(0.55, 1.0, ao) + shAmbient(N) * ao); float nv = max(dot(N, V), 0.0); col += (S * mix(mix(0.05, 0.9, damp), 0.30, inside * near) * (1.0 - tiny) * sunSpec(N, V, uSunDir, mix(mix(0.72, 0.40, wet), 0.30, damp), 0.04) + mix(shAmbient(N), shSky(reflect(-V, N)), 0.6) * fres(nv, 0.03, mix(0.8, 0.45, wet)) * mix(0.25, 1.0, near) * smoothstep(-0.2, 0.3, dot(reflect(-V, N0), vAx))) * ao;
  gl_FragColor = vec4(shAtmosphere(col, vW), 1.0);
}`;
// Too far off to see plates: a cream cone with a flesh-coloured mouth, its light worked out at the corners.
const SHELL_FAR_V = GLSL_LIT + ATT + /* glsl */`varying vec3 vT, vA, vS;
void main() { float a = uv.x * 6.2831853, y = position.y; vec2 c = vec2(cos(a), sin(a)); stand(vec3(c.x * position.x, y, c.y * position.x) + vec3(iB.z - 0.5, 0.0, fract(iB.z * 7.3) - 0.5) * vec3(0.45, 0.0, 0.45) * y * y, normalize(vec3(c.x * uv.y, -position.z, c.y * uv.y) + 1e-6), 0.0);
  float d = distance(vW, uCamPos); vS = vec3(position.x, y, smoothstep(60.0, 220.0, d / iA.w)); vN = normalize(mix(vN, vAx, 0.74 * vS.z)); vU = vec2(shCloudShadow(vW) * selfShadow(vW, vAx), 0.0); vA = shHaze(vW, vT); }`;
const SHELL_FAR_F = HEAD + /* glsl */`varying vec3 vT, vA, vS;
void main() {
  vec3 N = normalize(vN), S = shSunColor() * vU.x; float in_ = smoothstep(0.50, 0.44, vS.x), y = vS.y, one = fract(vI.x * 5.7);
  vec3 alb = vec3(0.665, 0.645, 0.590) * mix(0.72, 1.05, one); alb = mix(alb, vec3(0.056, 0.056, 0.030), 0.42 * smoothstep(0.55, 0.0, y)); alb = mix(alb, vec3(0.34, 0.265, 0.200), in_); alb = mix(alb, vec3(0.590, 0.570, 0.530) * mix(0.72, 1.10, one), 0.80 * vS.z);
  alb *= 1.0 - 0.80 * smoothstep(0.30, 0.16, vS.x); // the dark of the opening, which says barnacle and not bead: the lid is closed, so it is painted
  float ao = mix(mix(0.30, 1.0, smoothstep(-0.05, 0.70, y)) * mix(1.0, 0.70, in_), 0.82, 0.75 * vS.z); alb *= vec3(0.78, 0.87, 1.0);
  vec3 col = alb * (S * max(dot(N, uSunDir), 0.0) * mix(0.55, 1.0, ao) + shAmbient(N) * ao); gl_FragColor = vec4(col * vT + vA, 1.0);
}`;
// rows: [radius, height]; five meshes of falling detail in one index, so a stretch of body picks one by draw range. The two for far off are a plain cone with a lid:
// eight sides, since six read as a nut at twenty pixels, and five (15 triangles) for shells a few pixels wide.
function shellGeometry() {
  const full = [[0.99, -0.22], [1.04, -0.02], [1.06, 0.14], [1.05, 0.30], [1.00, 0.46], [0.91, 0.62], [0.80, 0.77], [0.68, 0.89], [0.58, 0.96], [0.51, 0.985], [0.45, 0.93], [0.41, 0.80], [0.31, 0.78], [0.20, 0.88], [0.13, 0.93], [0.0, 0.87]], cone = [[1.06, 0.14], [0.64, 0.93], [0.0, 0.87]], lods = [[46, full], [20, [0, 2, 4, 6, 8, 9, 11, 13, 15].map(i => full[i])], [11, [1, 4, 7, 9, 11, 15].map(i => full[i])], [8, cone], [5, cone]];
  const p = [], uv = [], ix = [], lod = []; for (const [n, prof] of lods) { const base = p.length / 3, at = ix.length; prof.forEach(([r, y], j) => { const a = prof[Math.max(j - 1, 0)], b = prof[Math.min(j + 1, prof.length - 1)], dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy); for (let i = 0; i <= n; i++) { p.push(r, y, dr / l); uv.push(i / n, dy / l); } });
    for (let j = 0; j < prof.length - 1; j++) for (let i = 0; i < n; i++) { const a = base + j * (n + 1) + i, b = a + n + 1; ix.push(a, b, a + 1); if (j < prof.length - 2) ix.push(b, b + 1, a + 1); } lod.push([at, ix.length - at]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.userData.lod = lod; return g;
}

// ---- trees, scrub and grass ------------------------------------------------------------------------------------------
// A crown is a few clumps. Each has an opaque lumpy core, which keeps the crown whole and calm at any distance, and near by also sprays of leaf for the ragged edge.
// Sizes are in units of the plant's own size; +x is down the wind, toward the tail. uv: place on the leaf picture. aK: 0 bark, 1 leaf, 2 core; how much open sky it sees.
const V3 = (x, y, z) => new THREE.Vector3(x, y, z), GOLD = (1 + Math.sqrt(5)) / 2;
const ICO = [[-1, GOLD, 0], [1, GOLD, 0], [-1, -GOLD, 0], [1, -GOLD, 0], [0, -1, GOLD], [0, 1, GOLD], [0, -1, -GOLD], [0, 1, -GOLD], [GOLD, 0, -1], [GOLD, 0, 1], [-GOLD, 0, -1], [-GOLD, 0, 1]].map(v => v.map(x => x / Math.hypot(1, GOLD)));
const ICO_FACES = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
class Plant {
  constructor(seed) { this.r = rng(seed); this.p = []; this.n = []; this.uv = []; this.k = []; this.ix = []; this.lod = []; }
  put(p, n, u, v, kind, open) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.uv.push(u, v); this.k.push(kind, open); return this.p.length / 3 - 1; }
  level(draw) { const from = this.ix.length; draw(); this.lod.push([from, this.ix.length - from]); }
  bark(pts, rad, seg) {
    const b = this.p.length / 3; pts.forEach((q, j) => { const d = pts[Math.min(j + 1, pts.length - 1)].clone().sub(pts[Math.max(j - 1, 0)]).normalize(), x = V3(0.31, 0.2, 0.93).cross(d).normalize(), y = d.clone().cross(x); for (let i = 0; i < seg; i++) { const a = i / seg * TAU, n = x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y, Math.sin(a)); this.put(q.clone().addScaledVector(n, rad[j]), n, 0, 0, 0, 0.45 + 0.45 * smooth(0, 0.3, q.y)); } });
    for (let j = 0; j < pts.length - 1; j++) for (let i = 0; i < seg; i++) { const a = b + j * seg + i, c = b + j * seg + (i + 1) % seg; this.ix.push(a, a + seg, c, a + seg, c + seg, c); }
  }
  core({ c, R }, grow, lo, hi) { // a lump with a flat underside, turned and dented at random
    const r = this.r, b = this.p.length / 3, t = r() * TAU, co = Math.cos(t), si = Math.sin(t); for (const [a, y, d] of ICO) { const x = a * co - d * si, z = a * si + d * co, w = grow * (0.86 + 0.28 * r()); this.put(V3(c.x + x * R.x * w, c.y + y * R.y * w * (y < 0 ? 0.6 : 1), c.z + z * R.z * w), V3(x / R.x, y / R.y, z / R.z).normalize(), 0, 0, 2, lo + (hi - lo) * smooth(-0.8, 0.9, y)); } for (const i of ICO_FACES) this.ix.push(b + i);
  }
  dir() { const r = this.r, a = r() * TAU, y = -0.30 + 1.30 * Math.pow(r(), 0.85), q = Math.sqrt(1 - y * y); return V3(Math.cos(a) * q, y, Math.sin(a) * q); }
  spray({ c, R }, s) { // a card with a twig on it, combed down the wind
    const r = this.r, d = this.dir(), w = 0.80 + 0.30 * r(), at = V3(c.x + d.x * R.x * w, c.y + d.y * R.y * w * (d.y < 0 ? 0.6 : 1), c.z + d.z * R.z * w), n = V3(d.x / R.x, d.y / R.y, d.z / R.z).normalize(), a = V3(1, 0.30 * d.y + (r() - 0.5) * 0.9, (r() - 0.5) * 1.2).normalize(), b = d.clone().add(V3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(1.5)).cross(a).normalize(), open = 0.42 + 0.58 * smooth(-0.3, 0.7, d.y), i = this.p.length / 3; s *= 0.8 + 0.5 * r();
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.put(at.clone().addScaledVector(a, u * s * 1.35).addScaledVector(b, v * s), n, u * 0.5 + 0.5, v * 0.5 + 0.5, 1, open); this.ix.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  tip({ c, R }, s) { // far away: one leaf-coloured splinter standing out of the core
    const r = this.r, d = this.dir(), at = V3(c.x + d.x * R.x * 0.85, c.y + d.y * R.y * 0.85 * (d.y < 0 ? 0.6 : 1), c.z + d.z * R.z * 0.85), n = V3(d.x / R.x, d.y / R.y, d.z / R.z).normalize(), a = V3(0.9, 0.25 + 0.5 * d.y, (r() - 0.5) * 0.9).normalize().multiplyScalar(s * (0.8 + 0.6 * r())), b = d.clone().cross(a).normalize().multiplyScalar(s * 0.45), o = 0.5 + 0.5 * smooth(-0.3, 0.7, d.y);
    this.ix.push(this.put(at.clone().sub(b), n, 0, 0, 2, o), this.put(at.clone().add(b), n, 0, 0, 2, o), this.put(at.clone().add(a).addScaledVector(d, s * 0.35), n, 0, 0, 2, 1));
  }
  geometry() { const g = new THREE.BufferGeometry(), f = (k, a, n) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); f('position', this.p, 3); f('normal', this.n, 3); f('uv', this.uv, 2); f('aK', this.k, 2); g.setIndex(this.ix); g.userData.lod = this.lod; return g; }
}
const merge = (clumps, n) => { const out = []; for (let g = 0; g < n; g++) { const part = clumps.filter((_, k) => Math.floor(k * n / clumps.length) === g), lo = V3(9, 9, 9), hi = V3(-9, -9, -9); for (const { c, R } of part) { lo.min(c.clone().addScaledVector(R, -0.92)); hi.max(c.clone().addScaledVector(R, 0.92)); } out.push({ c: lo.clone().add(hi).multiplyScalar(0.5), R: hi.sub(lo).multiplyScalar(0.5) }); } return out; };
// A thorn tree on a sea cliff: a bare crooked trunk that leans away from the wind, and a dense shorn crown streaming out behind it.
// layers: a pine instead, with flat shelves of needles at several heights. dead: bleached wood.
function tree(seed, { trunk = 0.56, clumps = 6, reach = 0.80, lift = 0.20, fat = 1, flat = 0.55, layers = false, dead = false } = {}) {
  const P = new Plant(seed), r = P.r, path = [V3(-0.03, -0.10, 0)], rad = [0.050], crown = [], limbs = []; let q = V3(0, 0, 0), d = V3(0.22 + r() * 0.25, 1, (r() - 0.5) * 0.4).normalize();
  for (let k = 0; k < 7; k++) { path.push(q.clone()); rad.push(0.034 * (1 - k / 9) + (k ? 0 : 0.010)); q = q.clone().addScaledVector(d, trunk / 6); d.add(V3(0.10 + 0.06 * k * (layers ? 0.3 : 1) + r() * 0.12, -0.03, (r() - 0.5) * 0.7)).normalize(); }
  const top = path[7]; for (let k = 0; k < clumps; k++) {
    const u = k / Math.max(clumps - 1, 1), R = fat * (layers ? 0.25 - 0.10 * u : 0.215 - 0.085 * u) * (0.85 + 0.3 * r()), from = path[layers ? 3 + Math.floor(u * 4) : 4 + Math.floor((1 - u) * 3 * r() + u * 3)];
    const c = dead ? V3(from.x + 0.10 + 0.26 * r(), from.y + 0.02 + 0.20 * r(), (k % 2 ? 1 : -1) * (0.08 + 0.24 * r())) : layers ? V3(from.x + (0.10 + 0.20 * r()) * (1.2 - u), from.y + 0.03 + 0.05 * u, (k % 2 ? 1 : -1) * (0.17 - 0.12 * u) * (0.6 + 0.6 * r())) : V3(top.x - 0.12 + reach * u, top.y + lift * Math.sin(0.35 + 1.9 * u) - 0.02 + (r() - 0.5) * 0.05, (k % 2 ? 1 : -1) * (0.16 - 0.06 * u) * (0.4 + 0.9 * r()));
    if (!dead) crown.push({ c, R: V3(R * 1.35, R * flat, R * 1.10) }); const mid = from.clone().lerp(c, 0.5); mid.y -= 0.02; limbs.push([[from, mid.add(V3(0, 0, (r() - 0.5) * 0.08)), c.clone()], [0.017, 0.012, 0.005]]);
    if (dead) for (let j = 0; j < 3; j++) { const e = mid.clone().lerp(c, 0.25 + 0.3 * j), g = V3(0.05 + r() * 0.10, 0.02 + r() * 0.11, (r() - 0.5) * 0.24); limbs.push([[e, e.clone().add(g), e.clone().add(g.clone().multiplyScalar(1.6)).add(V3(0.05, (r() - 0.6) * 0.08, (r() - 0.5) * 0.08))], [0.009, 0.006, 0.002]]); }
  }
  const thin = (list, n) => [0, ...Array.from({ length: n - 1 }, (_, i) => Math.round((i + 1) * (list.length - 1) / (n - 1)))].map(i => list[i]), all = (n, list) => { for (const c of list) for (let i = 0; i < n; i++) P.spray(c, n > 12 ? 0.075 : 0.120); };
  P.level(() => { P.bark(path, rad, 7); for (const [a, b] of limbs) P.bark(a, b, 4); for (const c of crown) P.core(c, 0.74, 0.10, 0.45); all(24, crown); });
  P.level(() => { P.bark(thin(path, 5), thin(rad, 5), 4); for (const [a, b] of dead ? limbs : limbs.slice(0, 4)) P.bark([a[0], a[a.length - 1]], [b[0], b[b.length - 1]], 3); for (const c of crown) P.core(c, 0.93, 0.28, 1); all(6, crown); });
  const three = merge(crown, dead ? 0 : 3), two = merge(crown, dead ? 0 : 2);
  P.level(() => { P.bark(thin(path, 3), thin(rad, 3), 3); if (dead) for (const [a, b] of limbs.slice(0, 5)) P.bark([a[0], a[a.length - 1]], [b[0] * 1.4, b[b.length - 1]], 3); for (const c of three) { P.core(c, 1, 0.30, 1); for (let i = 0; i < 5; i++) P.tip(c, 0.13); } });
  P.level(() => { P.bark([path[0], top], [0.05, 0.03], 3); for (const c of two) P.core(c, 1.02, 0.35, 1); }); return P.geometry();
}
// Low scrub, shorn to a cushion that rises down the wind.
function bush(seed) {
  const P = new Plant(seed), r = P.r, crown = [0, 1, 2, 3].map(k => ({ c: V3(-0.42 + 0.30 * k + (r() - 0.5) * 0.08, 0.05 + 0.055 * k + 0.05 * r() - (k === 3 ? 0.06 : 0), (k % 2 ? 1 : -1) * 0.10 * (0.5 + r())), R: V3(0.27 + 0.05 * r(), 0.13 + 0.045 * k * (k === 3 ? 0.7 : 1), 0.24 + 0.06 * r()) }));
  P.level(() => { for (const c of crown) { P.core(c, 0.78, 0.15, 0.55); for (let i = 0; i < 20; i++) P.spray(c, 0.085); } });
  P.level(() => { for (const c of crown) { P.core(c, 0.95, 0.30, 1); for (let i = 0; i < 4; i++) P.spray(c, 0.13); } });
  P.level(() => { for (const c of merge(crown, 2)) { P.core(c, 1, 0.35, 1); for (let i = 0; i < 3; i++) P.tip(c, 0.14); } });
  P.level(() => { for (const c of merge(crown, 1)) P.core(c, 0.92, 0.45, 1); }); return P.geometry();
}
function leafMap() { // a twig of small leaves pointing down the wind: r shade, a cover
  const n = 256, d = new Uint8Array(n * n * 4), r = rng(77); for (let k = 0; k < 270; k++) { const x = 0.08 + r() * 0.84, y = 0.5 + (r() + r() - 1) * 0.44 * Math.sqrt(Math.max(0.05, 1 - (2 * x - 1) ** 2)), t = (r() - 0.5) * 2.2, L1 = 0.026 + r() * 0.026, W1 = L1 * 0.40, sh = 110 + r() * 145; for (let j = -14; j <= 14; j++) for (let i = -14; i <= 14; i++) { const px = Math.floor(x * n) + i, py = Math.floor(y * n) + j; if (px < 1 || py < 1 || px > n - 2 || py > n - 2) continue; const u = i / n, v = j / n, p = (u * Math.cos(t) + v * Math.sin(t)) / L1, q = (-u * Math.sin(t) + v * Math.cos(t)) / W1; if (p * p + Math.abs(q) < 1) { const o = (py * n + px) * 4; d[o] = sh * (0.75 + 0.25 * Math.abs(q)); d[o + 3] = 255; } } }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}
// Cloud shadow, the animal's own shadow and the haze change slowly, so they are worked out at the corners and not again for every pixel. vS: kind, open sky, sun, hue.
const PLANT_V = GLSL_LIT + ATT + /* glsl */`attribute vec2 aK; varying vec4 vS; varying vec3 vT, vA;
void main() {
  float t = uTimeV, k = position.y * position.y, lv = step(0.5, aK.x); vU = uv; vec3 p = position;
  p.x += k * (0.030 * sin(t * 1.7 + iB.z * 50.0) + 0.04) + lv * 0.008 * sin(t * 7.0 + p.z * 30.0 + iB.z * 20.0); p.z += k * 0.022 * sin(t * 2.3 + iB.z * 31.0) + lv * 0.007 * sin(t * 8.3 + p.x * 31.0); stand(p, normal, 0.45);
#ifndef SHADOW
  vS = vec4(aK, shCloudShadow(vW) * selfShadow(vW + uSunDir * 3.0, vN * 0.5), fract(iB.z * 7.3)); vA = shHaze(vW, vT);
#endif
}`;
// FAR: nothing is cut out, so the graphics card can skip what lies behind.
const PLANT_F = far => HEAD + (far ? '#define FAR\n' : '') + /* glsl */`varying vec4 vS; varying vec3 vT, vA;
void main() {
  vec3 N = normalize(vN), V = normalize(uCamPos - vW), S = shSunColor() * vS.z, alb, col; float ao = vS.y, shade = 0.62;
  if (vS.x < 0.5) { if (dot(N, V) < 0.0) N = -N; alb = vec3(0.112, 0.096, 0.080);
#ifndef FAR
    alb *= 0.5 + 0.9 * shNoise(vL * vec3(60.0, 9.0, 60.0));
#endif
    col = alb * (S * max(dot(N, uSunDir), 0.0) + shAmbient(N) * ao); gl_FragColor = vec4(col * vT + vA, 1.0); return; }
#ifndef FAR
  if (vS.x < 1.5) { vec4 t = texture(tLeaf, vU); if (t.w < mix(0.48, 0.30, smoothstep(60.0, 260.0, length(uCamPos - vW)))) discard; shade = t.x; } else { vec4 t = texture(tLeaf, vL.xz * 1.7 + vL.y * vec2(0.9, 1.3) + vI.x); shade = t.x * mix(0.3, 1.0, t.w); }
#endif
  vec4 m = texture(tMoss, vec2(vL.x + 0.6 * vL.y, vL.z - 0.4 * vL.y) * 0.36 + vI.x * 7.0); N = normalize(N + 0.8 * vec3(m.x - 0.5, 0.0, m.y - 0.5)); ao *= mix(0.62, 1.0, m.w); // masses of leaf with gaps between them
  float hue = vS.w, h2 = fract(hue * 5.0); alb = mix(mix(vec3(0.036, 0.066, 0.030), vec3(0.050, 0.076, 0.048), h2), mix(vec3(0.106, 0.174, 0.072), vec3(0.146, 0.200, 0.108), h2), clamp(0.15 + 0.75 * shade * (0.55 + 0.75 * m.z), 0.0, 1.0)); alb = mix(alb, vec3(0.180, 0.110, 0.048) * (0.4 + 0.8 * shade), step(0.91, hue) * 0.55); // one in eleven has turned
  float nl = dot(N, uSunDir), to = max(dot(-V, uSunDir), 0.0), rim = 1.0 - abs(dot(N, V));
  col = alb * (S * max(0.0, nl * 0.70 + 0.30) * mix(ao, 1.0, 0.30) + (shAmbient(N) + 0.55 * shAmbient(-N)) * ao) + (0.030 * S * max(nl, 0.0) + 0.040 * shAmbient(N)) * ao; // leaves pass on much of the light from behind, and their waxy skin mirrors a little of it without colour
  col += alb * vec3(1.05, 1.05, 0.55) * S * (0.45 * max(-nl, 0.0) + 1.5 * to * to * to + 0.30 * rim * rim) * mix(ao, 1.0, 0.3);
  gl_FragColor = vec4(col * vT + vA, 1.0);
}`;
function tuft() { // level 0: bent blades in two pieces; level 1: half as many, broader, in one piece
  const p = [], ix = [], lod = [], at = (x, y, z) => { p.push(x, y, z); return p.length / 3 - 1; }; for (const [n, fine, w] of [[8, true, 0.025], [5, false, 0.055]]) { const from = ix.length; for (let i = 0; i < n; i++) {
    const a = i * 2.4, c = Math.cos(a), s = Math.sin(a), R = 0.62 * Math.sqrt((i + 0.3) / n), x = Math.cos(i * 1.7) * R, z = Math.sin(i * 1.7) * R, h = 0.55 + 0.45 * ((i * 37) % 10) / 10, l = at(x - s * w, 0, z + c * w), r = at(x + s * w, 0, z - c * w), tip = at(x + c * 0.20, h, z + s * 0.20);
    if (fine) { const l2 = at(x + c * 0.07 - s * w * 0.8, h * 0.55, z + s * 0.07 + c * w * 0.8), r2 = at(x + c * 0.07 + s * w * 0.8, h * 0.55, z + s * 0.07 - c * w * 0.8); ix.push(l, r, l2, r, r2, l2, l2, r2, tip); } else ix.push(l, r, tip); } lod.push([from, ix.length - from]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.userData.lod = lod; return g;
}
// How far a tuft can be seen depends on its seed (iB.z): it sinks into the moss before it goes. All its light is worked out at the corners.
const GRASS_FAR = [45, 135], GRASS_V = GLSL_LIT + GLSL_ATTACH + /* glsl */`attribute vec4 iA, iB; varying vec3 vC; uniform float uTimeV;
void main() {
  SpineFrame f = shSpine(iA.x); vec3 r = f.up * cos(iA.y) + f.right * sin(iA.y), A = normalize(-f.tan + r * dot(f.tan, r)), B = cross(r, A), root = f.pos + r * (iA.z * f.scale), V = uCamPos - root; float d = length(V), y = position.y, k = y * y, size = iA.w * (1.0 - smoothstep(0.65, 1.0, d / (${GRASS_FAR[0].toFixed(1)} + ${GRASS_FAR[1].toFixed(1)} * iB.z))); V /= d;
  float c = cos(iB.x), s = sin(iB.x); vec2 q = vec2(position.x * c - position.z * s, position.x * s + position.z * c); q.x += iB.y * y + k * (0.50 + 0.22 * sin(uTimeV * 2.6 + iA.x * 900.0) + 0.10 * sin(uTimeV * 6.1 + iB.z * 60.0)); q.y += k * 0.16 * sin(uTimeV * 3.3 + iB.z * 40.0);
  vec3 p = root + (A * q.x + B * q.y + r * y * iB.w) * size, S = shSunColor() * shCloudShadow(root) * selfShadow(root + uSunDir * 2.0, r), t, a = shHaze(root, t); float dry = smoothstep(0.55, 0.85, 0.5 * fract(iB.z * 5.7) + 0.5 * shNoise(vec2(iA.x * 160.0, iA.y * 9.0)) + 0.12), to = max(dot(-V, uSunDir), 0.0);
  vec3 alb = mix(mix(vec3(0.082, 0.128, 0.050), vec3(0.118, 0.104, 0.060), dry), mix(vec3(0.178, 0.246, 0.098), vec3(0.390, 0.318, 0.190), dry), y); vC = alb * (S * (0.25 + 0.65 * max(dot(r, uSunDir), 0.0) + 1.8 * to * to * to * y) + (shAmbient(r) + 0.5 * shAmbient(V)) * mix(0.50, 1.10, y)) * t + a; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`, GRASS_F = 'varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }';

export function buildGrowth(radius, shadow, group, pieces, ctx = {}) {
  const Q = ctx.quality === 'low' ? 0 : ctx.quality === 'medium' ? 1 : 2, r = rng(5150), time = LIT_UNIFORMS.uTime, row = v => [v.a / L, v.t, v.h, v.size, v.turn, v.lean, v.seed, v.tall];
  const instances = (geo, list) => { const g = new THREE.InstancedBufferGeometry(), A = new Float32Array(list.length * 4), B = new Float32Array(list.length * 4); g.index = geo.index; for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]); list.forEach((v, i) => { const q = row(v); A.set(q.slice(0, 4), i * 4); B.set(q.slice(4), i * 4); }); g.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(B, 4)); g.instanceCount = list.length; return g; };
  // One mesh per clump (key), so clumps out of view or round the far side cost nothing. steps: distances at which the next lighter mesh takes over; end: gone.
  const spine = ctx.creature.spine, f = Spine.makeFrame(), sides = new THREE.Frustum(), sidesM = new THREE.Matrix4(), info = ctx.renderer?.info?.render; let seen = -1;
  // bare: from this level on another, simpler shader does. thin(d): the share of a clump still standing at a distance; its list is in the order in which pieces may go, last first.
  // cast: true, or which pieces throw a shadow; shade: the level that throws it (the lightest if not given). tiny: beyond this distance for every metre of its largest piece a clump takes the lightest mesh.
  const plant = (geo, list, vert, frag, { key = v => Math.floor(v.a / 45), cast = true, shade = -1, extra = {}, steps = [], tiny = 0, end = Infinity, bare = null, thin = null } = {}) => {
    if (!list.length) return; const make = (f, v = vert) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...LIT_UNIFORMS, uTimeV: time, tHide: CU.tHide, tMoss: CU.tMoss, ...extra }, vertexShader: v, fragmentShader: f }), mat = make(frag), plain = bare && make(bare[1], bare[2]), lod = geo.userData.lod || [[0, geo.index ? geo.index.count : geo.attributes.position.count]], bins = new Map(); geo.boundingSphere || geo.computeBoundingSphere(); const reach = geo.boundingSphere.center.length() + geo.boundingSphere.radius;
    for (const v of list) { const k = key(v); bins.has(k) ? bins.get(k).push(v) : bins.set(k, [v]); }
    let turnOver = 0; for (const part of bins.values()) {
      const g = instances(geo, part), mean = k => part.reduce((s, v) => s + v[k], 0) / part.length, a = mean('a'), c = mean('t'), h = mean('h'), R = Math.max(profile(a)[0], 3), wide = Math.max(...part.map(v => Math.hypot(v.a - a, (v.t - c) * R) + v.size)), turn = Math.min(0.95, wide / R + 0.12);
      // A ball that holds the clump however the body bends, stretches (1.2) and swells, measured on the straight body; and where its lightest mesh takes over.
      const ball = 1 + 1.45 * Math.max(...part.map(v => Math.hypot(v.a - a, v.h * Math.cos(v.t) - h * Math.cos(c), v.h * Math.sin(v.t) - h * Math.sin(c)) + 1.5 * reach * v.size * Math.max(1, v.tall))), tinyAt = tiny ? Math.max(steps[steps.length - 1] || 0, tiny * Math.max(...part.map(v => v.size))) : Infinity;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); g.userData = { s0: Math.min(...part.map(v => v.a)) / L, s1: Math.max(...part.map(v => v.a)) / L, pad: 72 }; const m = new THREE.Mesh(g, plain && turnOver++ & 1 ? plain : mat), s = a / L, co = Math.cos(c), si = Math.sin(c); // both shaders are on show in the warm-up
      m.userData.pick = cam => {
        spine.frame(s, f); const p = cam.position, nx = f.up.x * co + f.right.x * si, ny = f.up.y * co + f.right.y * si, nz = f.up.z * co + f.right.z * si, x = p.x - f.pos.x - nx * h, y = p.y - f.pos.y - ny * h, z = p.z - f.pos.z - nz * h, l = Math.hypot(x, y, z), d = Math.max(0, l - wide) * Math.tan(cam.fov * Math.PI / 360) / 0.55;
        if (seen !== (seen = info ? info.frame : NaN)) sides.setFromProjectionMatrix(sidesM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); // once a picture
        const e = h * (f.scale - 1), cx = p.x - x + nx * e, cy = p.y - y + ny * e, cz = p.z - z + nz * e; let beside = false; for (let i = 0; i < 4 && !beside; i++) { const w = sides.planes[i], o = w.normal; beside = o.x * cx + o.y * cy + o.z * cz + w.constant < -ball; } // left, right, bottom, top: the whole clump lies beside the picture
        let k = 0; while (k < steps.length && d > steps[k]) k++; if (d > tinyAt) k = lod.length - 1; const q = lod[Math.min(k, lod.length - 1)]; if (plain) m.material = k >= bare[0] ? plain : mat; if (thin) g.instanceCount = Math.ceil(part.length * thin(d)); g.setDrawRange(q[0], beside || d > end || (l > 2 * wide && x * nx + y * ny + z * nz < -turn * l) ? 0 : q[1]); m.visible = g.drawRange.count > 0;
      }; group.add(m); pieces.push(m); }
    const dark = cast === true ? list : cast ? list.filter(cast) : []; if (dark.length) { const g = instances(geo, dark), q = lod.at(shade); g.setDrawRange(q[0], q[1]); shadow.add(g, '#define SHADOW\n' + vert, { ...BASE_UNIFORMS, uTimeV: time, uCamPos: LIT_UNIFORMS.uCamPos }); }
  };
  const grown = placeShells(radius), { shells } = grown, { trees, scrub } = placeTrees(radius), shell = shellGeometry(), SV = GLSL_NOISE + SHELL_V;
  GROWN.tGrown.value = paint(grown, [...trees, ...scrub], Q ? 4096 : 2048, Q ? 1024 : 512); if (ctx.renderer) { ctx.renderer.initTexture(GROWN.tGrown.value); GROWN.tGrown.value.image.data = null; } // the graphics card has it now: no second 33 MB here
  const q = [0.3, 0.6, 1][Q], patch = v => v.c, specks = [3, SHELL_FAR_F, SHELL_FAR_V], size = (lo, hi) => shells.filter(v => v.size > lo && v.size <= hi);
  // Skin looks for its shadow 3.2 m off its own surface (common.js), so a shell that stands lower than about that darkens none of it: only the tall ones go into the shadow map.
  // tiny: a shell 2.1 sizes wide is 6.5 pixels wide on a screen 1080 high at 320 sizes, and there five sides are as round as eight.
  const tall = v => (0.985 * v.tall - 0.10) * v.size - 0.15 > 2.0;
  plant(shell, size(1.7, 99), SV, SHELL_F, { key: patch, cast: tall, shade: 3, steps: [26 * q, 110 * q, 420 * q], tiny: 320 * q, bare: specks }); plant(shell, size(0.8, 1.7), SV, SHELL_F, { key: patch, cast: false, steps: [5 * q, 34 * q, 150 * q], tiny: 320 * q, end: 1000 * q, bare: specks }); plant(shell, size(0, 0.8), SV, SHELL_F, { key: patch, cast: false, steps: [-1, 12 * q, 50 * q], tiny: 320 * q, end: 380 * q, bare: specks });
  const leaf = { tLeaf: { value: leafMap() } }, bare = [2, PLANT_F(true)], F = PLANT_F(false), far = v => Math.floor(v.a / 64), dead = v => v.seed < 0.06, live = trees.filter(v => !dead(v)), of = [0.40, 0.72, 1].map((e, i, all) => live.filter(v => { const q = (v.seed - 0.06) / 0.94; return q <= e && q > (all[i - 1] ?? -1); }));
  [tree(11), tree(29, { trunk: 0.44, clumps: 7, reach: 0.95, lift: 0.13, fat: 0.95 }), tree(71, { trunk: 0.74, clumps: 7, layers: true, flat: 0.42 })].forEach((g, i) => plant(g, of[i], PLANT_V, F, { key: far, steps: [80 * q, 230 * q, 620 * q], extra: leaf, bare }));
  plant(tree(57, { trunk: 0.62, dead: true }), trees.filter(dead), PLANT_V, F, { key: v => Math.floor(v.a / 200), steps: [80 * q, 230 * q, 620 * q], extra: leaf, bare }); plant(bush(5), scrub, PLANT_V, F, { key: far, cast: false, steps: [60 * q, 170 * q, 450 * q], end: 1500 * q, extra: leaf, bare });
  const blades = []; for (let i = 0; i < [5000, 12000, 26000][Q]; i++) { const a = 185 + 800 * r() ** 1.1, x = (r() + r() - 1) * 32, m = mossAt(a, x), k = r(), t = x / profile(a)[0]; if (m < 0.25 + 0.5 * k) continue; blades.push({ a, t, h: radius(a / L, t) - 0.06, size: (0.45 + 0.85 * r() * r()) * (0.6 + 0.5 * m), turn: (r() - 0.5) * 1.6, lean: 0.45, seed: r(), tall: 0.6 + r() * 0.5 }); } blades.sort((a, b) => b.seed - a.seed);
  plant(tuft(), blades, GRASS_V, GRASS_F, { cast: false, steps: [38 * q], end: GRASS_FAR[0] + GRASS_FAR[1], thin: d => clamp(1 - (d - GRASS_FAR[0]) / GRASS_FAR[1], 0.02, 1) });
  return { shells: shells.length, widest: Math.round(Math.max(...shells.map(s => s.size)) * 21) / 10, trees: trees.length, scrub: scrub.length, tufts: blades.length };
}
