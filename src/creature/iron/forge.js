// Shapes: stud links, rings, harpoons with barbs, bands, rivets and torn rope, and the puckered wound they stand in.
import * as THREE from 'three';
const TAU = Math.PI * 2, sm = (a, b, x) => { x = Math.min(Math.max((x - a) / (b - a), 0), 1); return x * x * (3 - 2 * x); };
export const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const hash = (x, y, z, k) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(k, 974634777); h = Math.imul(h ^ h >>> 13, 1103515245); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
export function noise3(x, y, z, k = 0) { // smooth, -1..1
  const i = Math.floor(x), j = Math.floor(y), l = Math.floor(z), f = t => t * t * (3 - 2 * t), u = f(x - i), v = f(y - j), w = f(z - l); let r = 0;
  for (let c = 0; c < 8; c++) r += hash(i + (c & 1), j + (c >> 1 & 1), l + (c >> 2), k) * (c & 1 ? u : 1 - u) * (c & 2 ? v : 1 - v) * (c & 4 ? w : 1 - w);
  return r * 2 - 1;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Collects swept surfaces. Attributes: position, normal, aTan (along the bar), uv, aMat (wear, joint, runs, ambient), aHang (rope only).
export class Forge {
  constructor(hang = false) { this.p = []; this.n = []; this.t = []; this.uv = []; this.m = []; this.h = hang ? [] : null; this.i = []; this.count = 0; }
  // at(a, b) -> { p, m: [wear, joint, runs, ao], u } on a grid; a along (0..na), b round (0..nb, seam doubled).
  grid(na, nb, at, { closed = false, flip = false } = {}) {
    const P = [], base = this.count, w = nb + 1;
    for (let a = 0; a <= na; a++) for (let b = 0; b <= nb; b++) P.push(at(a, b === nb ? 0 : b, b));
    const q = (a, b) => P[(closed ? (a + na) % na : Math.min(Math.max(a, 0), na)) * w + (b + nb) % nb].p, d1 = V(), d2 = V(), n = V();
    for (let a = 0; a <= na; a++) for (let b = 0; b <= nb; b++) {
      const g = P[a * w + b]; d1.subVectors(q(a + 1, b), q(a - 1, b)); d2.subVectors(q(a, b + 1), q(a, b - 1)); n.crossVectors(d2, d1).multiplyScalar(flip ? -1 : 1); if (n.lengthSq() < 1e-12) n.copy(d1); n.normalize(); d1.normalize();
      this.p.push(g.p.x, g.p.y, g.p.z); this.n.push(n.x, n.y, n.z); this.t.push(d1.x, d1.y, d1.z); this.uv.push(g.u, b / nb); this.m.push(...(g.m || [0, 0, 0, 1])); this.h?.push(0, 0, 0, 0);
    }
    for (let a = 0; a < na; a++) for (let b = 0; b < nb; b++) { const k = base + a * w + b, l = k + w; flip ? this.i.push(k, l, k + 1, l, l + 1, k + 1) : this.i.push(k, k + 1, l, l, k + 1, l + 1); }
    this.count += P.length; return base;
  }
  // Tube along path(t) -> { c: centre, T } with a side vector kept from twisting. radius(t, phi) -> metres.
  tube(na, nb, path, radius, mat, { closed = false, uLen = 1, side = V(0, 0, 1) } = {}) {
    let len = 0, last = null; const c = [], S = [], U = [], L = [];
    for (let a = 0; a <= na; a++) { const g = path(a / na); if (last) len += g.c.distanceTo(last); last = g.c; c.push(g.c); L.push(len); const s = (g.side || side).clone(); s.addScaledVector(g.T, -s.dot(g.T)).normalize(); S.push(s); U.push(V().crossVectors(g.T, s)); }
    const reps = closed ? Math.max(1, Math.round(len / uLen)) / len : 1 / uLen;
    return this.grid(na, nb, (a, b0, b) => { const f = b0 / nb * TAU, r = radius(a / na, f, L[a]), p = c[a].clone().addScaledVector(S[a], Math.cos(f) * r).addScaledVector(U[a], Math.sin(f) * r); return { p, u: L[a] * reps, m: mat ? mat(a / na, f, L[a], p) : [0, 0, 0, 1] }; }, { closed });
  }
  // Straight-sided forging: each side of the outline is its own grid, so edges stay crisp. outline(t) -> corner points, in order round the direction of travel.
  prism(na, outline, len, uLen, mat, nb = 2) {
    const rows = []; for (let a = 0; a <= na; a++) rows.push(outline(a / na)); const N = rows[0].length;
    for (let k = 0; k < N; k++) { const base = this.count, d1 = V(), d2 = V(), n = V(), P = (a, b) => rows[Math.min(Math.max(a, 0), na)][k].clone().lerp(rows[Math.min(Math.max(a, 0), na)][(k + 1) % N], b / nb), w = nb + 1;
      for (let a = 0; a <= na; a++) for (let b = 0; b <= nb; b++) { const p = P(a, b); d1.subVectors(P(a + 1, b), P(a - 1, b)); d2.subVectors(P(a, nb), P(a, 0)); if (d2.lengthSq() < 1e-10) d2.subVectors(P(Math.max(a - 2, 0), nb), P(Math.max(a - 2, 0), 0)); n.crossVectors(d2, d1).normalize(); d1.normalize(); this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.t.push(d1.x, d1.y, d1.z); this.uv.push(a / na * len / uLen, k * 0.37 + b / nb * P(a, 0).distanceTo(P(a, nb)) * 2 / uLen); this.m.push(...mat(a / na, b / nb, k, p)); this.h?.push(0, 0, 0, 0); }
      for (let a = 0; a < na; a++) for (let b = 0; b < nb; b++) { const q = base + a * w + b, l = q + w; this.i.push(q, q + 1, l, l, q + 1, l + 1); } this.count += (na + 1) * w; }
  }
  dome(c, n, r, h) { // rivet head
    const s = V(Math.abs(n.y) < 0.9 ? 0 : 1, Math.abs(n.y) < 0.9 ? 1 : 0, 0).cross(n).normalize(), t = V().crossVectors(n, s);
    this.grid(5, 9, (a, b) => { const e = a / 5 * 1.5, f = b / 9 * TAU, q = Math.cos(e) * r, z = Math.sin(e) * h; return { p: c.clone().addScaledVector(s, Math.cos(f) * q).addScaledVector(t, Math.sin(f) * q).addScaledVector(n, z - 0.02), u: a * 0.04, m: [a > 3 ? 0.45 : 0, a < 2 ? 0.9 : 0.1, 0, a === 0 ? 0.45 : 0.9] }; });
  }
  geometry() {
    const g = new THREE.BufferGeometry(), f = (n, a, s) => g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(a), s));
    f('position', this.p, 3); f('normal', this.n, 3); f('aTan', this.t, 3); f('uv', this.uv, 2); f('aMat', this.m, 4); if (this.h) f('aHang', this.h, 4); g.setIndex(this.i); g.computeBoundingSphere(); return g;
  }
}

// ---- Links, in units of the bar thickness: 6 long, 3.6 wide. X along the chain, Y across the link, Z through its hole.
export const LINK = { half: 1.2, rad: 1.3, pitch: 4 };
const linkSdf = (x, y, z, stud = true, H = LINK.half, R = LINK.rad) => { const qx = x - Math.min(Math.max(x, -H), H), d = Math.hypot(Math.hypot(qx, y) - R, z) - 0.5; return stud ? Math.min(d, Math.max(Math.hypot(x, z) - 0.36 - 0.2 * sm(0.55, 1.0, Math.abs(y)), Math.abs(y) - 1.3)) : d; };
// Open sky seen by a point on a link, blocked by the link itself and the two it is threaded through. ring: radius of a plain ring; alone: nothing is threaded through it.
function linkAo(p, n, rnd, ring, alone) {
  let hit = 0; const N = 40, d = V();
  for (let k = 0; k < N; k++) { const u = (k + rnd()) / N, f = k * 2.39996, r = Math.sqrt(1 - u * u); d.set(Math.cos(f) * r, Math.sin(f) * r, u); if (d.dot(n) < 0) d.negate(); const w = d.dot(n); let t = 0.12, s = 1;
    for (let q = 0; q < 9; q++) { const x = p.x + d.x * t, y = p.y + d.y * t, z = p.z + d.z * t; let e = ring ? linkSdf(x, y, z, false, 0, ring) : linkSdf(x, y, z, !alone); if (!alone) e = Math.min(e, linkSdf(x - 4, z, y), linkSdf(x + 4, z, y)); s = Math.min(s, 4 * e / t); if (e < 0.03) { s = 0; break; } t += Math.max(e, 0.08); if (t > 4) break; }
    hit += Math.max(s, 0) * w; }
  return Math.min(1, hit / N * 2);
}
export function linkGeometry(na, nb, { ring = 0, broken = false, ao = true, seed = 1 } = {}) {
  const g = new Forge(), rnd = mulberry(seed), H = ring ? 0 : LINK.half, R = ring || LINK.rad, arc = Math.PI * R, total = 4 * H + 2 * arc;
  // Few-sided links spend all their corners where the bar bends, the straight sides are one piece each. Fine ones are cut evenly, for the hammer marks.
  const cut = na > 30 || broken || ring ? t => t : t => { const i = Math.round(t * na) % na, k = na / 2 - 1, half = i > k ? 1 : 0, j = i - half * (k + 1); return ((half * (2 * H + arc) + H + j / k * arc) % total) / total; };
  const path = t => { // t from the middle of the lower side, round the +X end
    if (broken) t = 0.055 + t * 0.80; let l = (cut(t) * total + 0) % total, x, y, tx, ty;
    if (l < H) { x = l; y = -R; tx = 1; ty = 0; } else if ((l -= H) < arc) { const a = l / R - Math.PI / 2; x = H + Math.cos(a) * R; y = Math.sin(a) * R; tx = -Math.sin(a); ty = Math.cos(a); }
    else if ((l -= arc) < 2 * H) { x = H - l; y = R; tx = -1; ty = 0; } else if ((l -= 2 * H) < arc) { const a = l / R + Math.PI / 2; x = -H + Math.cos(a) * R; y = Math.sin(a) * R; tx = -Math.sin(a); ty = Math.cos(a); } else { x = -H + l - arc; y = -R; tx = 1; ty = 0; }
    return { c: V(x, y, 0), T: V(tx, ty, 0) }; };
  const bend = p => { if (broken) { const k = sm(-0.2, -2.6, p.x) * sm(0.4, -1.3, p.y); p.y -= k * 0.75; p.z += k * 0.7; p.x -= k * 0.25; } return p; };
  g.tube(na, nb, t => { const q = path(t); bend(q.c); return q; }, (t, f) => { const q = path(t).c, e = broken ? sm(0, 0.035, t) * sm(1, 0.965, t) : 1; // hammer marks and a slightly uneven bar
    return 0.5 * (1 + 0.035 * noise3(q.x * 1.3, q.y * 1.3 + Math.cos(f), Math.sin(f) * 1.2, seed) + 0.018 * noise3(q.x * 3.1, q.y * 3.1 + Math.cos(f) * 2, Math.sin(f) * 2, seed + 1)) * (0.35 + 0.65 * e); },
  (t, f, l, p) => { const c = Math.hypot(Math.abs(p.x) - (H + R - 0.5), p.y * 1.1, p.z * 0.9), stud = ring ? 9 : Math.hypot(p.x, Math.abs(p.y) - 0.85, p.z);
    const rub = sm(R + 0.18, R + 0.5, Math.hypot(p.x - Math.min(Math.max(p.x, -H), H), p.y)) * 0.34;
    return [Math.max(sm(0.95, 0.15, c), rub, broken ? sm(0.05, 0, Math.min(t, 1 - t)) : 0), sm(0.85, 0.3, stud), Math.max(sm(1.7, 0.6, stud), 0.6 * sm(1.6, 0.7, c)), 1]; }, { closed: !broken, uLen: TAU });
  if (!ring && !broken && na > 6) g.tube(na > 20 ? Math.max(4, na >> 3) : na > 10 ? 2 : 1, na > 20 ? Math.max(6, nb * 0.6 | 0) : nb, t => ({ c: V(0, (t * 2 - 1) * 1.15, 0), T: V(0, 1, 0) }), (t, f) => 0.33 + 0.27 * Math.pow(Math.abs(t * 2 - 1), 4) + 0.02 * noise3(Math.cos(f), t * 5, Math.sin(f), seed + 5), t => [0, 0.35 + 0.65 * sm(0.5, 0.95, Math.abs(t * 2 - 1)), 0.7, 1], { uLen: TAU });
  if (ao) { const p = V(), n = V(); for (let i = 0; i < g.count; i++) { p.fromArray(g.p, i * 3); n.fromArray(g.n, i * 3); const off = broken ? Math.min(1, 5 * sm(-0.2, -2.6, p.x) * sm(0.4, -1.3, p.y)) : 0; /* where a link is wrenched open it no longer has the shape this is worked out for */ g.m[i * 4 + 3] = linkAo(p, n, rnd, ring, !!ring || broken) * (1 - off) + 0.9 * off; } }
  return g.geometry();
}

// ---- One harpoon in metres. Y points out of the hide, the origin is where it enters, X is the plane of the barbs.
// low: a third of the detail for harpoons far away.
export function harpoonGeometry(o, low = false) {
  const g = new Forge(true), rnd = mulberry(o.seed), NR = low ? 12 : 40, { top, bend, r } = o, k = o.seed, uL = TAU * r * 2;
  // Centre line: straight through the hide, then bent by loads it has carried, with one sharper kink.
  const line = y => { const q = Math.max(y - o.kink, 0) / (top - o.kink), j = Math.max(q - 0.52, 0), a = bend[0] * q * q + bend[2] * j * 2, b = bend[1] * q * q * (1.6 - 0.6 * q); return V(a, y - (a * a + b * b) / (2.4 * top), b); };
  const T = y => line(y + 0.05).sub(line(y - 0.05)).normalize(), S = (y, f) => { const t = T(y), s = V(0, 0, 1).addScaledVector(t, -t.z).normalize(), u = V().crossVectors(t, s); return s.multiplyScalar(Math.cos(f)).addScaledVector(u, Math.sin(f)); };
  const sock = o.socket, bands = [[sock + 0.6, 1.0, 0.13], [sock + 5.6, 0.62, 0.11], [top - 6.4, 0.7, 0.12], [top - 1.7, 0.85, 0.14]];
  // Slim square-ish shank below, a cone where it is welded into the socket, then the heavy eight-sided shaft.
  const shank = y => r * (0.74 + 0.26 * sm(sock - 2.0, sock + 0.1, y)) * (1 - 0.13 * sm(sock + 6, top, y));
  const flat = f => { const q = ((f / TAU * 8) % 1 + 1) % 1 - 0.5; return 0.12 + 0.88 * Math.cos(Math.PI / 8) / Math.cos(q * TAU / 8); };
  const forged = (y, f) => 1 + 0.016 * noise3(Math.cos(f) * 1.6, y * 0.8, Math.sin(f) * 1.6, k) - 0.05 * Math.max(0, noise3(Math.cos(f) * 2.2, y * 0.7, Math.sin(f) * 2.2, k + 9) - 0.45);
  const below = y => { let j = 0, run = 0.3 * sm(5, 0, y); for (const [c, w] of bands) { const d = Math.abs(y - c) - w * 0.5; j = Math.max(j, sm(0.28, 0.0, d)); if (y < c) run = Math.max(run, sm(6.5, 0.2, c - y)); } return [j, run]; };
  const y0 = -5, na = Math.round((top - y0) * (low ? 0.7 : 2.6));
  g.tube(na, NR, t => { const y = y0 + (top - y0) * t; return { c: line(y), T: T(y) }; }, (t, f) => { const y = y0 + (top - y0) * t; return shank(y) * flat(f + 0.2) * forged(y, f); },
    (t, f) => { const y = y0 + (top - y0) * t, [j, run] = below(y), q = Math.abs(((f + 0.2) / TAU * 8 % 1 + 1) % 1 - 0.5) * 2; return [0.42 * sm(0.72, 0.98, q), j * 0.8, run, (1 - 0.45 * j) * (0.45 + 0.55 * sm(0.2, 5, y))]; }, { uLen: uL });
  // Shrunk-on bands: a bevelled hoop each, every face its own strip.
  for (const [c, w, h] of bands) { const R = Math.max(shank(c - w / 2), shank(c + w / 2)), e = 0.05, prof = [[-w / 2, R * 0.9], [-w / 2, R + h - e], [-w / 2 + e, R + h], [w / 2 - e, R + h], [w / 2, R + h - e], [w / 2, R * 0.9]];
    for (let q = 0; q < 5; q++) { const A = prof[q], B = prof[q + 1], m = q === 2 ? 3 : 1; g.grid(low ? 1 : m, NR, (a, b0, b) => { const t = a / (low ? 1 : m), y = c + A[0] + (B[0] - A[0]) * t, f = b0 / NR * TAU, rr = (A[1] + (B[1] - A[1]) * t) * (1 + 0.010 * noise3(Math.cos(f) * 2, c, Math.sin(f) * 2, k + 5)); return { p: line(y).addScaledVector(S(y, f), rr), u: y / uL + 0.31, m: [q === 1 || q === 3 ? 0.8 : 0.12, q === 0 || q === 4 ? 0.7 : 0, 0.45, q === 0 || q === 4 ? 0.6 : 1] }; }); }
    const n = 10; for (let q = 0; q < n; q++) { const f = (q + 0.5) / n * TAU, d = S(c, f); if (rnd() < 0.06 || low) continue; g.dome(line(c).addScaledVector(d, R + h - 0.01), d, r * 0.13, r * 0.085); } }
  // The eye: the shaft splits and closes again round a hole.
  const eyeR = o.eye, C = line(top).addScaledVector(T(top), eyeR + 0.10), ax = T(top), ex = S(top, Math.PI / 2), ez = V().crossVectors(ex, ax);
  g.tube(low ? 18 : 44, low ? 7 : 16, t => { const f = t * TAU - Math.PI / 2; return { c: C.clone().addScaledVector(ex, Math.cos(f) * eyeR).addScaledVector(ax, Math.sin(f) * eyeR), T: ex.clone().multiplyScalar(-Math.sin(f)).addScaledVector(ax, Math.cos(f)), side: ez }; }, (t, f) => { const low = Math.abs(((t + 0.5) % 1) - 0.5) * 2; return r * (0.46 + 0.26 * sm(0.45, 0, low)) * (1 + 0.05 * noise3(Math.cos(t * TAU) * 2, Math.sin(t * TAU) * 2, f, k + 31)); },
    (t, f, l, p) => { const q = p.clone().sub(C), up = q.dot(ax), rad = Math.hypot(up, q.dot(ex)); return [sm(eyeR, eyeR - r * 0.5, rad) * sm(-0.1, 0.9, up / eyeR), sm(-0.55, -1.0, up / eyeR) * 0.9, 0.5, 0.7 + 0.3 * sm(eyeR - 0.3, eyeR + 0.3, rad)]; }, { closed: true, uLen: TAU * r });
  const core = g.i.length;
  // Two long straps riveted up from the socket.
  for (const f0 of [Math.PI / 2, -Math.PI / 2]) { const ya = sock + 0.9, yb = sock + 5.6, W = r * 0.36, H = 0.10;
    g.prism(low ? 5 : 18, t => { const y = ya + (yb - ya) * t, d = S(y, f0), s = S(y, f0 + Math.PI / 2), R = shank(y) * 0.985, c = line(y), w = W; const P = (a, b) => c.clone().addScaledVector(s, a).addScaledVector(d, b); return [P(-w, R * 0.80), P(w, R * 0.80), P(w, R + H - 0.03), P(w - 0.04, R + H), P(-w + 0.04, R + H), P(-w, R + H - 0.03)].reverse(); }, yb - ya, uL, (t, b, q) => [q === 0 || q === 2 ? 0.75 : 0.1, q === 1 ? 0.05 : 0.45, 0.5, q === 1 ? 1 : 0.75]);
    for (let q = 0; q < 6 && !low; q++) { const y = ya + 0.65 + q * 0.72, d = S(y, f0); g.dome(line(y).addScaledVector(d, shank(y) + H - 0.02), d, r * 0.12, r * 0.08); } }
  // Barbs: plate blades with a ridge, ground edges and a cut shoulder, leaving the head deep in the flesh and standing back out through the hide.
  for (const [ang, len, sp] of o.barbs) {
    const dx = V(Math.cos(ang), 0, Math.sin(ang)), sd = V(-Math.sin(ang), 0, Math.cos(ang)), c = t => V(0, -4.6 + (len + 4.6) * t, 0).addScaledVector(dx, 0.2 + sp * (t + 0.05 * Math.sin(t * Math.PI))), L = Math.hypot(len + 4.6, sp);
    const outer = t => t < 0.90 ? 0.62 : 0.62 * (1 - (t - 0.90) / 0.10), inner = t => t < 0.62 ? 1.05 : t < 0.655 ? 1.05 - (t - 0.62) / 0.035 * 0.42 : 0.63 * Math.pow(1 - (t - 0.655) / 0.345, 0.85);
    g.prism(low ? 14 : 46, t => { const C = c(t), Tn = c(t + 0.01).sub(c(t - 0.01)).normalize(), O = V().crossVectors(sd, Tn).normalize(), chip = (f, z) => 1 - 0.30 * Math.max(0, noise3(t * f, z, len, k + 21) - 0.25);
      const wo = r * outer(t) * chip(17, 1) + 0.012, wi = r * inner(t) * chip(13, 5) + 0.012, th = r * (0.13 + 0.17 * (1 - t)) * sm(1.0, 0.95, t) + 0.012, P = (a, b) => C.clone().addScaledVector(O, a).addScaledVector(sd, b);
      return [P(wo, 0.02), P(wo * 0.45, th * 0.8), P(0, th), P(-wi * 0.62, th * 0.7), P(-wi, 0.02), P(-wi, -0.02), P(-wi * 0.62, -th * 0.7), P(0, -th), P(wo * 0.45, -th * 0.8), P(wo, -0.02)]; },
    L, uL, (t, b, q, p) => { const near = [1 - b, 0, 0, b, 1, 1 - b, 0, 0, b, 1][q]; return [Math.max(0.62 * sm(0.45, 1, near), 0.7 * sm(0.95, 1, t)), 0.35 * sm(0.5, 0.2, t), 0.15, 0.4 + 0.6 * sm(-0.5, 3, p.y)]; }, low ? 1 : 3);
  }
  // Rope: turns wound under a band, then torn ends that hang and stream (placed in the vertex shader from aHang).
  const rr = 0.155, turns = o.turns, ry = o.ropeAt, wob = f => ry + f / TAU * rr * 2.02 + 0.09 * noise3(f * 0.35, k, 0, 5);
  const rp = f => { const y = wob(f), s = S(y, f); return line(y).addScaledVector(s, shank(y) * 0.98 + rr * 0.72 + 0.03 * noise3(f, 1, k, 6)); };
  g.tube(turns * (low ? 9 : 26), low ? 4 : 7, t => { const f = t * turns * TAU; return { c: rp(f), T: rp(f + 0.03).sub(rp(f - 0.03)).normalize(), side: S(wob(f), f) }; }, () => rr, (t, f) => [-1, 0, 0, 0.35 + 0.65 * sm(-0.2, 0.9, Math.cos(f))], { uLen: TAU * rr });
  const strand = (root, len, rad, l0, spread, seg, seed, fibre) => {
    const base = g.count, nb = low ? 3 : 6; for (let a = 0; a <= seg; a++) for (let b = 0; b <= nb; b++) { const l = l0 + (len - l0) * a / seg, f = b / nb * TAU, taper = a === seg ? 0.15 : 1; g.p.push(root.x, root.y, root.z); g.n.push(Math.cos(f), Math.sin(f), rad * taper); g.t.push(fibre, 1, 0); g.uv.push(l / (TAU * rr), b / nb); g.m.push(-1, 0, 0, 0.9); g.h.push(l, spread, seed, l0); }
    for (let a = 0; a < seg; a++) for (let b = 0; b < nb; b++) { const q = base + a * (nb + 1) + b, w = q + nb + 1; g.i.push(q, q + 1, w, w, q + 1, w + 1); } g.count += (seg + 1) * (nb + 1); };
  for (let q = 0; q < o.ends.length; q++) { const len = o.ends[q], root = rp(q ? turns * TAU - 0.3 - q : 0.2), sd = rnd(); strand(root, len, rr, 0, 0, low ? 12 : 26, sd, 0); for (let j = 0; j < (low ? 5 : 20); j++) strand(root, len + 0.3 + rnd() * rnd() * 2.2, rr * (0.10 + 0.16 * rnd()), len - 0.5, 0.03 + rnd() * rnd() * 0.42, 6, sd, j * 2.4 + rnd()); }
  const geo = g.geometry(); geo.boundingSphere.radius += 14; geo.userData = { eye: C.addScaledVector(ax, 0), axis: ax.clone(), line, core }; return geo;
}

// ---- Puckered hide round an entry: a collar in resting (s, theta) space, so it bends with the body.
// Attributes: aRest (s, theta, radius, height), normal (along, out, round), aMat (ridge, raw flesh, cover, ambient), uv in metres.
export function woundGeometry(o, hide, bodyLen) {
  const na = 144, nr = 24, seed = o.seed, P = [], r0 = o.r * 0.78, big = o.size; hide.at(o.s, o.theta); const R0 = hide.R;
  const H = (x, z) => { // height over the hide at x along the body, z round it
    const a = Math.atan2(z, x * 0.72), d = Math.hypot(x * 0.72, z), ca = Math.cos(a), sa = Math.sin(a), n = noise3(ca * 2.2, sa * 2.2, 1.5, seed);
    // Fine drawn-in wrinkles that merge outward, over one low swollen mound.
    const wr = (f, w, kk) => { const q = 0.5 + 0.5 * Math.sin(a * f + w * noise3(ca * 1.6, sa * 1.6, d * 0.16, seed + kk)); return 1 - Math.pow(q, 2.2); }, f1 = wr(6, 8.5, 2), f2 = wr(17, 11, 3), far = sm(2.0, 5.5, d);
    // A thick, rounded lip of flesh that has swollen round the iron: level at its crest, falling away slowly outside and steeply into the hole.
    const lip = r0 + 0.95 + 0.35 * n, up = (0.85 + 0.6 * n) * o.lift, torn = 0.55 * sm(0.05, 0.6, noise3(ca * 1.9, sa * 1.9, 4, seed + 4)), rim = up + 0.75, out = Math.max(d - lip, 0);
    let h = d < lip ? 0.25 + (rim - 0.25) * sm(r0 * 0.55, lip, d) : rim * (0.55 * Math.exp(-((out / 1.5) ** 2)) + 0.45 / (1 + (out / 2.8) ** 2)); h -= torn * rim * Math.exp(-(((d - lip) / 1.2) ** 2));
    const some = 0.22 + 0.78 * sm(-0.05, 0.45, noise3(ca * 1.4, sa * 1.4, 7, seed + 9)), reach = some * sm(lip * 0.8, lip + 0.35, d) * Math.exp(-Math.max(0, d - lip) / (big * (0.10 + 0.12 * some))), fold = f1 * 0.7 + f2 * 0.3; h += (f1 - 0.6) * (0.20 + 0.14 * n) * reach + (f2 - 0.6) * 0.09 * reach * (0.4 + 0.6 * far); h += 0.17 * Math.sin(d * 2.1 + 3.4 * noise3(x * 0.42, z * 0.42, 5, seed + 11)) * sm(lip + 0.2, lip + 1.4, d) * Math.exp(-Math.max(0, d - lip) / 3.2); // swollen in rings h += 0.05 * noise3(x * 1.7, z * 1.7, 2, seed + 6) * reach;
    return { h, d, fold, lip, reach, torn }; };
  const g = new THREE.BufferGeometry(), rest = [], nrm = [], mat = [], uv = [], idx = [];
  for (let i = 0; i <= nr; i++) for (let j = 0; j <= na; j++) {
    const a = j / na * TAU, q = i / nr, d = r0 * 0.45 + (big - r0 * 0.45) * Math.pow(q, 1.75), wob = 1 + 0.16 * noise3(Math.cos(a) * 1.7, Math.sin(a) * 1.7, 9, seed) * q, x = Math.cos(a) * d * wob / 0.72, z = Math.sin(a) * d * wob, c = H(x, z), e = 0.06, hx = (H(x + e, z).h - H(x - e, z).h) / (2 * e), hz = (H(x, z + e).h - H(x, z - e).h) / (2 * e), l = Math.hypot(hx, hz, 1);
    const s = o.s - x / bodyLen, th = o.theta + z / R0; hide.at(s, th); rest.push(s, th, hide.R, c.h * sm(1, 0.8, q)); nrm.push(-hx / l, 1 / l, -hz / l); uv.push(x, z);
    const inside = sm(c.lip + 0.25, c.lip - 0.55, c.d); mat.push(c.fold * c.reach, Math.max(inside, c.torn * 1.3 * sm(1.5, 0, Math.abs(c.d - c.lip))), sm(1, 0.42, q), (1 - 0.85 * inside) * (1 - 0.6 * c.reach * (1 - c.fold)));
  }
  const weave = (di, dj) => { const n = idx.length; for (let i = 0; i < nr; i += di) for (let j = 0; j < na; j += dj) { const k = i * (na + 1) + j, l = k + di * (na + 1); idx.push(k, k + dj, l, l, k + dj, l + dj); } return idx.length - n; }; g.userData.cut = [weave(1, 1), weave(3, 4)]; // full, and a twelfth of it for far away
  g.setAttribute('position', new THREE.Float32BufferAttribute(rest.filter((_, i) => i % 4 < 3), 3)); g.setAttribute('aRest', new THREE.Float32BufferAttribute(rest, 4)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('aMat', new THREE.Float32BufferAttribute(mat, 4)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}
