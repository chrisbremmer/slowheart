// Small modelling kit: everything on the glider is swept, turned or cut from these, into one merged buffer.
// Per vertex: position, normal, uv in metres (along, around), info = material, rig group, occlusion, seed.
import * as THREE from 'three';
export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const clamp = (x, a, b) => Math.min(Math.max(x, a), b), mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const MAT = { WOOD: 0, BRASS: 1, JACKET: 2, TAN: 3, FLEECE: 4, WOOL: 5, CORD: 6, SKIN: 7, GLASS: 8, IRON: 9, BLANKET: 10, SCARF: 11, HELMET: 12, DARK: 13 };
export const RIG = { FIXED: 0, WING: 1, TAIL: 2, PILOT: 3, BAR: 4 };
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// Catmull-Rom through values at integer steps; ends extrapolate.
export function crAt(a, u) {
  const n = a.length, i = clamp(Math.floor(u), 0, n - 2), t = u - i, b = a[i], c = a[i + 1], p = i ? a[i - 1] : 2 * b - c, q = i + 2 < n ? a[i + 2] : 2 * c - b;
  return 0.5 * (2 * b + (c - p) * t + (2 * p - 5 * b + 4 * c - q) * t * t + (3 * b - p - 3 * c + q) * t * t * t);
}
export const curve = (pts, n) => { const x = pts.map(p => p.x), y = pts.map(p => p.y), z = pts.map(p => p.z), o = []; for (let i = 0; i <= n; i++) { const u = i / n * (pts.length - 1); o.push(V(crAt(x, u), crAt(y, u), crAt(z, u))); } return o; };
export const line = (a, b, n) => { const o = []; for (let i = 0; i <= n; i++) o.push(a.clone().lerp(b, i / n)); return o; };

const FINE = 0.84; // one dial for how round the round things are
const thin = p => { const o = []; for (let i = 0; i < p.length - 1; i += 3) o.push(p[i]); if (o.length < 2) o.splice(0, 9, p[0]); o.push(p.at(-1)); return o; };
export class Kit {
  // lite: the craft as the chase camera sees it, a few pixels per bar. Few-sided bars, open ends, no small fittings.
  constructor(lite = false) { this.lite = lite; this.p = []; this.n = []; this.t = []; this.f = []; this.i = []; this.j = []; this.far = []; this.near = []; this.rods = []; this.seed = 1; }
  // Small parts are drawn but do not go into the shadow map: they move from list i to list j.
  small(from) { for (const k of this.i.splice(from)) this.j.push(k); return this; }
  get count() { return this.p.length / 3; }
  vert(x, y, z, nx, ny, nz, u, v, m, g, ao = 1, s = this.seed) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.t.push(u, v); this.f.push(m, g, ao, s); return this.p.length / 3 - 1; }
  grid(o, rows, cols, flip) { for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const a = o + i * (cols + 1) + j, b = a + cols + 1; if (flip) this.i.push(a, a + 1, b, b, a + 1, b + 1); else this.i.push(a, b, a + 1, b, b + 1, a + 1); } }
  next() { this.seed = (this.seed * 1.61803 + 0.317) % 1; return this.seed; }

  // A bar swept along a path. r(t) gives half sizes [across, along up]; e < 1 squares the section off with soft corners.
  tube(path, { r, sides = 8, e = 1, mat = MAT.WOOD, rig = RIG.FIXED, up = V(0, 1, 0), ao = 1, round = 0.7, u0 = 0, under = false }) { // under: lies against cloth, whose own shader draws its shadow
    this.next(); const from = this.i.length; if (this.lite) { this.rod(path, r, mat, rig, ao); const n = path.length - 1; path = n > 3 ? thin(path) : [path[0], path[n]]; sides = Math.min(sides, 4); } else if (sides > 6) sides = Math.max(6, Math.round(sides * FINE)); const N = path.length - 1, size = typeof r === 'function' ? r : () => Array.isArray(r) ? r : [r, r], rings = [];
    let len = u0; const T = V(), S = V(), Uv = V(), Q = V();
    for (let i = 0; i <= N; i++) { if (i) len += path[i].distanceTo(path[i - 1]); T.copy(path[Math.min(i + 1, N)]).sub(path[Math.max(i - 1, 0)]).normalize(); rings.push({ p: path[i], t: T.clone(), r: size(i / N), l: len, k: 1, d: 0 }); }
    const a = rings[0], b = rings[N], ra = Math.min(...a.r) * round, rb = Math.min(...b.r) * round, cap = (q, s, h) => [0.01, 0.62, 0.9].map((k, j) => ({ ...q, k, d: s * h * (1 - [0, 0.22, 0.6][j]), nz: s * [1, 0.8, 0.4][j] }));
    const all = this.lite ? rings : [...cap(a, -1, ra), { ...a, nz: 0 }, ...rings.slice(1, N), { ...b, nz: 0 }, ...cap(b, 1, rb).reverse()], o = this.count;
    for (const q of all) {
      S.crossVectors(up, q.t); if (S.lengthSq() < 1e-6) S.set(1, 0, 0); S.normalize(); Uv.crossVectors(q.t, S).normalize();
      const nz = q.nz || 0, nr = Math.sqrt(1 - nz * nz);
      for (let j = 0; j <= sides; j++) {
        const th = j / sides * Math.PI * 2 + Math.PI / sides, c = Math.cos(th), s = Math.sin(th), pc = Math.sign(c) * Math.abs(c) ** e, ps = Math.sign(s) * Math.abs(s) ** e;
        const g = 2 / e - 1, nx = Math.sign(c) * Math.abs(pc) ** g / q.r[0], ny = Math.sign(s) * Math.abs(ps) ** g / q.r[1], l = Math.hypot(nx, ny) || 1;
        Q.copy(q.p).addScaledVector(q.t, q.d).addScaledVector(S, pc * q.r[0] * q.k).addScaledVector(Uv, ps * q.r[1] * q.k);
        const a = nx / l * nr, b = ny / l * nr;
        this.vert(Q.x, Q.y, Q.z, S.x * a + Uv.x * b + q.t.x * nz, S.y * a + Uv.y * b + q.t.y * nz, S.z * a + Uv.z * b + q.t.z * nz, q.l + q.d, j / sides * 4 * (q.r[0] + q.r[1]), mat, rig, ao);
      }
    }
    this.grid(o, all.length - 1, sides, true); if (this.lite) for (const k of this.i.splice(from)) if (!under) this.far.push(k); return this; // from the chase camera a bar only throws its shadow as a mesh
  }
  // The same bar as the chase camera draws it, one or two pixels wide: a line of points with a radius, turned into a soft-edged strip by the shader.
  rod(path, r, mat, rig, ao) {
    const n = path.length - 1, m = Math.min(n, 16), at = t => typeof r === 'function' ? r(t) : Array.isArray(r) ? r : [r, r], o = [];
    for (let i = 0; i <= m; i++) { const k = Math.round(i / m * n), q = at(k / n); o.push({ p: path[k], t: path[Math.min(k + 1, n)].clone().sub(path[Math.max(k - 1, 0)]).normalize(), r: (q[0] + q[1]) / 2 }); }
    this.rods.push({ o, rig, ao, seed: this.seed, mat });
  }
  // A turned part. profile = [[radius, height], ...]; corners sharper than 35 degrees stay crisp.
  turn(at, axis, profile, { sides = 12, mat = MAT.BRASS, rig = RIG.FIXED, ao = 1 } = {}) {
    this.next(); if (this.lite) { let r = 0, h = 0; for (const q of profile) { r = Math.max(r, q[0]); h = Math.max(h, q[1]); } if (r < 0.034 || h < 0.03) return this; profile = [[r * 0.9, profile[0][1]], [r * 0.9, h]]; sides = 5; }
    const from = this.i.length; if (sides > 6) sides = Math.max(6, Math.round(sides * FINE)); const A = axis.clone().normalize(), S = V(Math.abs(A.y) < 0.9 ? 0 : 1, Math.abs(A.y) < 0.9 ? 1 : 0, 0).cross(A).normalize(), B = V().crossVectors(A, S), n = profile.length;
    const seg = []; for (let i = 0; i < n - 1; i++) { const dr = profile[i + 1][0] - profile[i][0], dh = profile[i + 1][1] - profile[i][1], l = Math.hypot(dr, dh) || 1; seg.push([dh / l, -dr / l]); }
    const rows = []; for (let i = 0; i < n; i++) { const a = seg[Math.max(i - 1, 0)], b = seg[Math.min(i, n - 2)], soft = a[0] * b[0] + a[1] * b[1] > 0.82; if (soft) { const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y); rows.push([i, x / l, y / l, 1]); } else { rows.push([i, a[0], a[1], 1]); rows.push([i, b[0], b[1], 0]); } }
    const o = this.count;
    for (const [i, nr, nh] of rows) for (let j = 0; j <= sides; j++) {
      const th = j / sides * Math.PI * 2, c = Math.cos(th), s = Math.sin(th), [r, h] = profile[i], x = S.x * c + B.x * s, y = S.y * c + B.y * s, z = S.z * c + B.z * s;
      this.vert(at.x + x * r + A.x * h, at.y + y * r + A.y * h, at.z + z * r + A.z * h, x * nr + A.x * nh, y * nr + A.y * nh, z * nr + A.z * nh, h, th * r, mat, rig, ao);
    }
    for (let k = 0; k < rows.length - 1; k++) { if (rows[k][0] === rows[k + 1][0]) continue; for (let j = 0; j < sides; j++) { const a = o + k * (sides + 1) + j, b = a + sides + 1; this.i.push(a, a + 1, b, b, a + 1, b + 1); } }
    return this.small(from);
  }
  rivet(at, n, r = 0.007, rig = 0, mat = MAT.BRASS) { return this.lite ? this : this.turn(at, n, [[r * 1.05, -r * 0.3], [r, r * 0.18], [r * 0.72, r * 0.52], [0.0002, r * 0.68]], { sides: 5, rig, mat }); }
  // A flat cut plate with a bevelled rim: outline in the plane of (ax, ay), thickness along their cross product.
  plate(at, ax, ay, outline, th, { mat = MAT.BRASS, rig = 0, bevel = 0.003, rivets = [], rr = 0.007 } = {}) {
    if (this.lite) return this;
    const from = this.i.length; this.next(); const X = ax.clone().normalize(), Z = V().crossVectors(X, ay).normalize(), Y = V().crossVectors(Z, X), n = outline.length, P = V(), N = V();
    const ring = (inset, h, nh) => { const o = this.count; for (let j = 0; j <= n; j++) { const a = outline[(j + n - 1) % n], c = outline[j % n], b = outline[(j + 1) % n]; let ex = b[0] - a[0], ey = b[1] - a[1]; const l = Math.hypot(ex, ey) || 1; ex /= l; ey /= l; const nx = ey, ny = -ex, k = Math.sqrt(1 - nh * nh);
      P.copy(at).addScaledVector(X, c[0] - nx * inset).addScaledVector(Y, c[1] - ny * inset).addScaledVector(Z, h); N.set(0, 0, 0).addScaledVector(X, nx * k).addScaledVector(Y, ny * k).addScaledVector(Z, nh); this.vert(P.x, P.y, P.z, N.x, N.y, N.z, c[0], c[1], mat, rig); } return o; };
    const cap = (h, s) => { const o = ring(bevel, h, s), c = this.count; P.copy(at).addScaledVector(Z, h); this.vert(P.x, P.y, P.z, Z.x * s, Z.y * s, Z.z * s, 0, 0, mat, rig); for (let j = 0; j < n; j++) if (s > 0) this.i.push(c, o + j, o + j + 1); else this.i.push(c, o + j + 1, o + j); };
    const h = th / 2, rows = [ring(bevel, -h, -0.7), ring(0, -h + bevel, -0.2), ring(0, h - bevel, 0.2), ring(bevel, h, 0.7)];
    for (let k = 0; k < 3; k++) for (let j = 0; j < n; j++) { const a = rows[k] + j, b = rows[k + 1] + j; this.i.push(a, a + 1, b, b, a + 1, b + 1); }
    cap(h, 1); cap(-h, -1);
    for (const [x, y] of rivets) { P.copy(at).addScaledVector(X, x).addScaledVector(Y, y); this.rivet(P.clone().addScaledVector(Z, h), Z, rr, rig); this.rivet(P.clone().addScaledVector(Z, -h), Z.clone().negate(), rr, rig); }
    return this.small(from);
  }
  // Cord wound round a bar: a tight coil.
  whip(a, b, r, { turns = 9, cord = 0.0035, rig = 0, mat = MAT.CORD } = {}) {
    if (this.lite) return this;
    const T = b.clone().sub(a), L = T.length(); T.normalize(); const S = V(Math.abs(T.y) < 0.9 ? 0 : 1, Math.abs(T.y) < 0.9 ? 1 : 0, 0).cross(T).normalize(), B = V().crossVectors(T, S), n = turns * 7, path = [];
    for (let i = 0; i <= n; i++) { const th = i / 7 * Math.PI * 2; path.push(a.clone().addScaledVector(T, L * i / n).addScaledVector(S, Math.cos(th) * r).addScaledVector(B, Math.sin(th) * r)); }
    const from = this.i.length; return this.tube(path, { r: cord, sides: 3, mat, rig, up: T }).small(from);
  }
  // Join a mesh made elsewhere: {p, n, i, info(k) -> [mat, rig, ao, seed]}
  add(m, list = this.i) { const o = this.count; for (let k = 0; k < m.p.length / 3; k++) { const f = m.info(k); this.vert(m.p[k * 3], m.p[k * 3 + 1], m.p[k * 3 + 2], m.n[k * 3], m.n[k * 3 + 1], m.n[k * 3 + 2], m.p[k * 3 + 2], m.p[k * 3], ...f); } for (const i of m.i) list.push(o + i); return this; }
  // chase: a second kit whose parts go into the same buffers as one more stretch of the index list.
  // The chase mesh by itself, for as long as no camera has come close: the same triangles in the same order as the tail of geometry()'s list.
  alone() { const g = new THREE.BufferGeometry(), a = (n, d, s) => g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(d), s)), f = this.far.length; a('position', this.p, 3); a('normal', this.n, 3); a('uv', this.t, 2); a('aInfo', this.f, 4); g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.far.concat(this.i, this.j)), 1)); g.userData = { chase: [f, this.i.length + this.j.length], chaseCasters: [0, f + this.i.length] }; return g; }
  geometry(chase) {
    const own = this.far.length + this.i.length + this.j.length + this.near.length, extra = []; if (chase) { const o = this.count; for (const k of ['p', 'n', 't', 'f']) for (const x of chase[k]) this[k].push(x); for (const k of chase.far) extra.push(k + o); for (const k of chase.i) extra.push(k + o); for (const k of chase.j) extra.push(k + o); }
    const g = new THREE.BufferGeometry(), a = (n, d, s) => g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(d), s));
    a('position', this.p, 3); a('normal', this.n, 3); a('uv', this.t, 2); a('aInfo', this.f, 4); g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.far.concat(this.i, this.j, this.near, extra)), 1));
    // One index list, three uses, each an unbroken stretch: what throws a shadow, what is drawn from afar, what is drawn close up.
    const f = this.far.length, c = f + this.i.length, s = c + this.j.length; g.userData = { casters: c, afar: [0, s], close: [f, s - f + this.near.length], chase: chase ? [own + chase.far.length, extra.length - chase.far.length] : [own, 0], chaseCasters: [own, chase ? chase.far.length + chase.i.length : 0] }; return g;
  }
}
