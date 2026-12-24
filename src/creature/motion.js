// How it moves. The head lays down a rail; every point of the body follows the same rail behind it, so the skin never
// slides, bends never pinch and the whole mile passes through one hole in the clouds. On top of the rail runs a slow
// swimming wave that starts behind the head and grows toward the tail. Fins and ribbon are chains whose links turn
// toward their rest pose with a delay that grows toward the tip, so they trail.
import * as THREE from 'three';
import { SPINE_N, BODY_LENGTH } from '../core/shared.js';

const N = SPINE_N, L = BODY_LENGTH, H = 8, M = 4096;       // rail samples every 8 m, ring of 32 km
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const smooth = x => { x = clamp(x, 0, 1); return x * x * x * (x * (x * 6 - 15) + 10); };
const lerp = (a, b, t) => a + (b - a) * t;
const wrapPi = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
export const FIN_NODES = 10;                               // links in each fin chain
// root s, root theta (right side), length, and rest directions in body axes [toward tail, outward, up] at root and tip
export const FINS = [
  { s: 0.178, theta: 1.98, len: 232, root: [0.42, 0.88, -0.22], tip: [0.74, 0.46, -0.50], lag: 1.5, flap: 0.20 },
  { s: 0.560, theta: 2.02, len: 78, root: [0.62, 0.72, -0.30], tip: [0.88, 0.30, -0.30], lag: 1.0, flap: 0.16 },
  { s: 0.972, theta: 1.571, len: 128, root: [0.50, 0.86, 0.00], tip: [0.93, 0.36, 0.05], lag: 0.9, flap: 0.10 },
];
const NF = FINS.length * 2;

export class Motion {
  constructor(spine, ctx) {
    this.spine = spine; this.ctx = ctx;
    this.rx = new Float64Array(M); this.ry = new Float64Array(M); this.rz = new Float64Array(M); this.rr = new Float64Array(M);
    this.pos = new Float64Array(N * 3); this.prev = new Float64Array(N * 3); this.tan = new Float64Array(N * 3); this.up = new Float64Array(N * 3);
    this.dry = new Float32Array(N);                        // seconds since this part left the clouds
    // rows 0..1 ribbon lean (mid, tip) + dryness; rows 2.. two per fin: node position, chord direction
    this.W = N; this.HX = 2 + NF * 2; this.extra = new Float32Array(this.W * this.HX * 4);
    this.tex = new THREE.DataTexture(this.extra, this.W, this.HX, THREE.RGBAFormat, THREE.FloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter;
    this.rib = new Float64Array(N * 6); this.finDir = new Float64Array(NF * FIN_NODES * 3); this.finCh = new Float64Array(NF * FIN_NODES * 3);
    this.fr = Array.from({ length: 1 }, () => null); this.reset();
  }
  reset() {
    this.t = 0; this.S = 0; this.v = 86; this.acc = 0; this.phase = 0; this.plan = null; this.sink = null; this.sinkY = 0; this.open = 0.55; this.roll = 0;
    this.wantAlong = 700; this.wantSide = -205; this.fresh = true; this.sinceDive = 1e3; this.dry.fill(99); this.turn = 0; this.lastYaw = 0;
    // A gently winding tail of rail behind the start, deep under the clouds and behind the player.
    const n = Math.ceil(L / H) + 40; this.kf = 0; this.k0 = -n;
    for (let k = -n; k <= 0; k++) { const d = k * H; this.put(k, -225 + 38 * (Math.sin(d * 0.0042) - 0), -300 + 60 * smooth(-d / 900) * -1 + 20 * Math.sin(d * 0.0033 + 1), 110 - d, 0); }
    this.psi = 0; this.pit = 0; this.kp = 0; this.kq = 0; this.fromRail(); this.S = -3 * H;
    this.write(0);
  }
  put(k, x, y, z, r) { const i = ((k % M) + M) % M; this.rx[i] = x; this.ry[i] = y; this.rz[i] = z; this.rr[i] = r; this.kf = k; }
  fromRail() {
    const a = this.at(this.kf - 1), b = this.at(this.kf), dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    this.psi = Math.atan2(-dx, -dz); this.pit = Math.atan2(dy, Math.hypot(dx, dz));
  }
  at(k) { const i = ((k % M) + M) % M; return [this.rx[i], this.ry[i], this.rz[i], this.rr[i]]; }
  // Position (and direction, roll) on the rail at distance S: uniform cubic B-spline, so speed and bend are continuous.
  rail(S, o) {
    const f = S / H, k = Math.floor(f), t = f - k, i0 = ((k - 1) % M + M) % M, i1 = (i0 + 1) % M, i2 = (i0 + 2) % M, i3 = (i0 + 3) % M;
    const t2 = t * t, t3 = t2 * t, a = (1 - 3 * t + 3 * t2 - t3) / 6, b = (4 - 6 * t2 + 3 * t3) / 6, c = (1 + 3 * t + 3 * t2 - 3 * t3) / 6, d = t3 / 6;
    const da = -0.5 * (1 - t) * (1 - t), db = 1.5 * t2 - 2 * t, dc = -1.5 * t2 + t + 0.5, dd = 0.5 * t2, X = this.rx, Y = this.ry, Z = this.rz, R = this.rr;
    o.x = a * X[i0] + b * X[i1] + c * X[i2] + d * X[i3]; o.y = a * Y[i0] + b * Y[i1] + c * Y[i2] + d * Y[i3]; o.z = a * Z[i0] + b * Z[i1] + c * Z[i2] + d * Z[i3];
    let tx = da * X[i0] + db * X[i1] + dc * X[i2] + dd * X[i3], ty = da * Y[i0] + db * Y[i1] + dc * Y[i2] + dd * Y[i3], tz = da * Z[i0] + db * Z[i1] + dc * Z[i2] + dd * Z[i3];
    const l = 1 / Math.hypot(tx, ty, tz); o.tx = tx * l; o.ty = ty * l; o.tz = tz * l; o.r = a * R[i0] + b * R[i1] + c * R[i2] + d * R[i3];
    return o;
  }
  // Free swimming: steer the front of the rail toward a place beside the player, never tighter than the body can bend.
  grow() {
    const F = this.ctx.flight.pos, yaw = this.ctx.flight.yaw || 0, p = this.at(this.kf), fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const ahead = 560, along = (p[0] - F.x) * fx + (p[2] - F.z) * fz;
    const gx = F.x + fx * (along + ahead) + rx * this.wantSide, gz = F.z + fz * (along + ahead) + rz * this.wantSide;
    const want = wrapPi(Math.atan2(-(gx - p[0]), -(gz - p[2])) - this.psi), depth = this.depth();
    const kp = clamp(want / 300, -1 / 400, 1 / 400), kq = clamp((clamp((depth - p[1]) / 420, -0.42, 0.34) - this.pit) / 260, -1 / 460, 1 / 460);
    this.kp += (kp - this.kp) * (H / 110); this.kq += (kq - this.kq) * (H / 110); this.psi += this.kp * H; this.pit += this.kq * H;
    const c = Math.cos(this.pit);
    this.put(this.kf + 1, p[0] - Math.sin(this.psi) * c * H, p[1] + Math.sin(this.pit) * H, p[2] - Math.cos(this.psi) * c * H, p[3] * (1 - H / 260) - this.kp * 150 * (H / 260));
  }
  depth() { return this.t < 4 && this.sinceDive > 900 ? -300 : this.sinceDive < 26 ? -330 : -122; }

  breach(player, yaw) {
    const v = this.ctx.flight?.speed || 64;
    if (this.sink) return;
    let plan = null; const lead = clamp(this.turn * 2.6, -0.22, 0.22); // aim the arch where a turning player will be looking, if it still clears their present line
    for (const k of Math.abs(lead) > 0.03 ? [1, 0.5, 0] : [0]) { for (const [df, dr] of [[0, 0], [70, 0], [70, 70], [140, 40], [140, -60], [220, 0], [220, 110]]) { const p = this.layout(player, yaw + lead * k, clamp(v, 58, 78), df, dr, yaw); if (p.fit && p.clear > 75 && (!plan || p.R > plan.R)) plan = p; if (plan && plan.ok) break; } if (plan && plan.ok) break; }
    if (plan && plan.R > 150) this.commitPlan(plan);
    else this.sink = { t: 0, moved: false };                // too far off or facing the wrong way: go deep, come up beside them
  }
  // The arch, in the player's own frame: r right, f forward, y up.
  layout(player, yaw, v, df = 0, dr0 = 0, line = yaw) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const w = (r, f, y) => [player.x + rx * r + fx * f, y, player.z + rz * r + fz * f];
    const a = this.at(this.kf), b = this.at(this.kf - 1), hr = (a[0] - player.x) * rx + (a[2] - player.z) * rz, hf = (a[0] - player.x) * fx + (a[2] - player.z) * fz;
    const lift = clamp((player.y - 110) * 1.2, 0, 560), top = 362 + lift, y0 = 0, lead = (v - 62) * 9;
    const Bf = clamp(hf + 250, 640, 800) + df + lead * 0.3, dr = (a[0] - b[0]) / H * rx + (a[2] - b[2]) / H * rz, Br = clamp(hr - 40 + 290 * dr + dr0, -390, -200), Df = Bf + 1120 + lead, Dr = 335;
    const pts = [], raw = (p) => pts.push(p);
    // approach: from where the front of the rail is now, up to the burst point
    const B = w(Br, Bf, y0), d0 = [(a[0] - b[0]) / H, (a[1] - b[1]) / H, (a[2] - b[2]) / H], len = Math.hypot(B[0] - a[0], B[1] - a[1], B[2] - a[2]);
    const arch = u => { const q = 1 - u, c1 = [Br + 85 + 260 * clamp(dr, -0.4, 0.4), Bf + 425], c2 = [Dr - 175, Df - 390]; // plan view: forward, across, forward again
      const r = q * q * q * Br + 3 * q * q * u * c1[0] + 3 * q * u * u * c2[0] + u * u * u * Dr, f = q * q * q * Bf + 3 * q * q * u * c1[1] + 3 * q * u * u * c2[1] + u * u * u * Df;
      return w(r, f, y0 + top * 4 * u * (1 - u)); };
    const e = 0.004, A0 = arch(0), A1 = arch(e), m = Math.hypot(A1[0] - A0[0], A1[1] - A0[1], A1[2] - A0[2]), dB = [0, 1, 2].map(i => (A1[i] - A0[i]) / m);
    const herm = (p, d, q, g, l, n) => { for (let i = 1; i <= n; i++) { const t = i / n, t2 = t * t, t3 = t2 * t; raw([0, 1, 2].map(j => (2 * t3 - 3 * t2 + 1) * p[j] + (t3 - 2 * t2 + t) * l * d[j] + (3 * t2 - 2 * t3) * q[j] + (t3 - t2) * l * g[j])); } };
    raw([a[0], a[1], a[2]]); herm(a, d0, B, dB, len * 1.05, 40); const iB = pts.length - 1;
    for (let i = 1; i <= 200; i++) raw(arch(i / 200)); const iD = pts.length - 1;
    // exit: on down, then level out deep and head the way the player was going
    const D = arch(1), D0 = arch(1 - e), md = Math.hypot(D[0] - D0[0], D[1] - D0[1], D[2] - D0[2]), dD = [0, 1, 2].map(i => (D[i] - D0[i]) / md);
    const E = w(Dr + 150, Df + 560, y0 - 345); herm(D, dD, E, [fx * 0.985 + rx * 0.17, 0, fz * 0.985 + rz * 0.17], 690, 60);
    // even spacing, then round it off so bend changes slowly, leaving the first metres untouched
    let q = resample(pts, H), n = q.length;
    for (let pass = 0; pass < 2; pass++) {
      const s = q.map(p => p.slice());
      for (let i = 1; i < n - 1; i++) { const r = Math.min(9, i, n - 1 - i); let X = 0, Y = 0, Z = 0, W = 0;
        for (let j = -r; j <= r; j++) { const g = Math.exp(-3 * (j / (r + 1)) ** 2), p = q[i + j]; X += p[0] * g; Y += p[1] * g; Z += p[2] * g; W += g; } s[i] = [X / W, Y / W, Z / W]; }
      q = resample(s, H); n = q.length;
    }
    let R = 1e9, ib = 0, id = n - 1; const chain = [this.at(this.kf - 6).slice(0, 3), this.at(this.kf - 3).slice(0, 3), ...q];
    for (let i = 3; i < n; i++) { const a = chain[Math.max(0, i - 3)], b = chain[i], c = chain[Math.min(n + 1, i + 3)]; const r3 = radius3(a, b, c); if (r3 < R) { R = r3; this.whereR = [i * H, ib || iB, a.map(Math.round)]; } }
    for (let i = 1; i < n; i++) { if (!ib && q[i][1] > y0 && q[i - 1][1] <= y0) ib = i; if (ib && q[i][1] < y0 && q[i - 1][1] >= y0) { id = i; break; } }
    const S0 = this.kf * H, course = { S0: this.S, Sb: S0 + (ib || iB) * H, Sd: S0 + id * H, v0: this.v }, clear = this.clearance(course, q, player, line);
    const face = d0[0] * fx + d0[2] * fz;
    this.why = [R | 0, +face.toFixed(2), ib * H, hr | 0, hf | 0]; return { q, clear, iB: ib || iB, iD: id, R, fit: face > 0.72 && ib > 0 && ib * H < 560, ok: R > 185 && face > 0.72 && ib > 0 && ib * H < 560 };
  }
  // Closest the belly comes to a player who holds their present line at 60 to 75 m/s, over the whole breach.
  clearance(c, q, player, line) {
    let S = this.S, v = this.v, best = 1e9; const fx = -Math.sin(line), fz = -Math.cos(line), S0 = this.kf * H, o = {};
    for (let t = 0; t < 32; t += 0.4) {
      for (let k = 0; k < 4; k++) { v += clamp((this.course(c, S) - v) * 1.3, -11, 18) * 0.08; S += v * 0.1; }
      for (let b = 0; b < 1.0; b += 0.025) { const at = S - b * L; if (at >= S0) { const p = q[Math.min(q.length - 1, Math.round((at - S0) / H))]; o.x = p[0]; o.y = p[1]; o.z = p[2]; } else this.rail(at, o);
        if (o.y < -160) continue; const r = 62 * Math.min(1, 1.12 - b) + 9 + 18 * b; for (const w of [60, 75]) { const d = Math.hypot(o.x - player.x - fx * w * (t + 0.4), o.y - player.y, o.z - player.z - fz * w * (t + 0.4)) - r; if (d < best) best = d; } }
    }
    return best;
  }
  course(p, S) {
    const a = (S - p.S0) / (p.Sb - p.S0), u = (S - p.Sb) / (p.Sd - p.Sb), tail = (S - p.Sd) / (L + 60);
    return lerp(lerp(lerp(lerp(p.v0, 126, smooth(a / 0.75)), 85, smooth(u / 0.55)), 136, smooth((u - 0.55) / 0.55)), 82, smooth((tail - 0.75) / 0.6));
  }
  commitPlan(p) {
    const S0 = this.kf * H, n = p.q.length, r0 = this.at(this.kf)[3]; this.plan = { S0: this.S, Sb: S0 + p.iB * H, Sd: S0 + p.iD * H, v0: this.v, done: false }; this.minR = p.R;
    for (let i = 1; i < n; i++) { // roll: shows its throat to the player on the way up, levels over the top, leans into the dive
      const u = (i - p.iB) / (p.iD - p.iB), roll = r0 * (1 - smooth(i / 30)) + 0.30 * smooth((u + 0.18) / 0.3) * (1 - smooth((u - 0.30) / 0.42)) - 0.34 * smooth((u - 0.52) / 0.36) * (1 - smooth((u - 1.0) / 0.3));
      this.put(this.kf + 1, p.q[i][0], p.q[i][1], p.q[i][2], roll);
    }
    this.fromRail(); this.kp = this.kq = 0; this.sinceDive = 0; this.wantAlong = 420;
  }
  target() {
    const p = this.plan, F = this.ctx.flight;
    if (p) return this.course(p, this.S);
    if (!F) return 80; const yaw = F.yaw || 0, h = this.rail(this.S, this._h ||= {}), along = (h.x - F.pos.x) * -Math.sin(yaw) + (h.z - F.pos.z) * -Math.cos(yaw);
    return clamp((F.speed || 62) + (this.wantAlong - along) * 0.11, 55, (F.speed || 62) + 31);
  }
  step(dt) {
    this.t += dt; { const y = this.ctx.flight?.yaw || 0; this.turn += (wrapPi(y - this.lastYaw) / dt - this.turn) * (1 - Math.exp(-dt / 0.5)); this.lastYaw = y; }
    if (this.sink) { const s = this.sink; s.t += dt; this.sinkY = -620 * (s.moved ? 1 - smooth(s.t / 3.4) : smooth(s.t / 3.4));
      if (!s.moved && s.t >= 3.4) this.relocate(); else if (s.moved && s.t >= 3.4) { this.sink = null; this.sinkY = 0; } }
    const goal = clamp((this.target() - this.v) * 1.3, -11, 18); this.acc += (goal - this.acc) * (1 - Math.exp(-dt * 2.6)); this.v += this.acc * dt; this.S += this.v * dt;
    if (this.plan) { if (this.S > this.plan.Sd + L * 1.3) this.plan = null; } else this.sinceDive += dt;
    while (this.kf * H < this.S + 4 * H) this.grow();
    this.phase += dt * (0.35 + this.v * 0.0052);
    this.write(dt);
  }
  // Only ever called at the bottom of a sink, more than 600 m under the cloud tops.
  relocate() {
    const F = this.ctx.flight, yaw = F.yaw || 0, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw), n = Math.ceil(L / H) + 8;
    const k0 = this.kf + 10, f0 = 390; for (let i = -n; i <= 0; i++) { const d = i * H, side = this.wantSide + 14 * Math.sin(d * 0.004); this.put(k0 + n + i, F.pos.x + fx * (f0 + d) + rx * side, -122, F.pos.z + fz * (f0 + d) + rz * side, 0); }
    this.S = this.kf * H - 3 * H; this.fresh = true; this.fromRail(); this.kp = this.kq = 0; this.sink = { t: 0, moved: true }; this.dry.fill(99);
    const p = this.layout(F.pos, yaw, clamp(F.speed || 64, 58, 78)); this.commitPlan(p);
  }
  write(dt) {
    const P = this.pos, T = this.tan, U = this.up, o = this._o ||= {}, D = this.spine.data, inv = dt > 0 ? 1 / dt : 0, cruise = 1;
    for (let i = 0; i < N; i++) {
      const s = i / (N - 1); this.rail(this.S - s * L, o);
      // axes of the rail with its roll
      let ux = -o.ty * o.tx, uy = 1 - o.ty * o.ty, uz = -o.ty * o.tz, l = 1 / Math.hypot(ux, uy, uz); ux *= l; uy *= l; uz *= l;
      let rx = o.ty * uz - o.tz * uy, ry = o.tz * ux - o.tx * uz, rz = o.tx * uy - o.ty * ux; const c = Math.cos(o.r), q = Math.sin(o.r);
      const vx = ux * c + rx * q, vy = uy * c + ry * q, vz = uz * c + rz * q; rx = rx * c - ux * q; ry = ry * c - uy * q; rz = rz * c - uz * q;
      const g = smooth((s - 0.10) / 0.9), side = (2.5 + 30 * g) * smooth(s / 0.3) * Math.sin(this.phase - s * 7.2), lift = (2 + 17 * g) * smooth(s / 0.3) * Math.sin(this.phase * 0.83 - s * 6.1 + 1.3);
      const a = i * 3; P[a] = o.x + rx * side + vx * lift; P[a + 1] = o.y + ry * side + vy * lift + this.sinkY; P[a + 2] = o.z + rz * side + vz * lift; U[a] = vx; U[a + 1] = vy; U[a + 2] = vz;
    }
    const seg = L / (N - 1), R = N * 4; if (this.fresh || dt === 0) { this.prev.set(P); }
    for (let i = 0; i < N; i++) {
      const a = i * 3, h = Math.max(0, i - 1) * 3, b = Math.min(N - 1, i + 1) * 3, n = (b - h) / 3; let tx = P[h] - P[b], ty = P[h + 1] - P[b + 1], tz = P[h + 2] - P[b + 2]; const l = Math.hypot(tx, ty, tz); tx /= l; ty /= l; tz /= l;
      T[a] = tx; T[a + 1] = ty; T[a + 2] = tz; let ux = U[a], uy = U[a + 1], uz = U[a + 2], d = ux * tx + uy * ty + uz * tz; ux -= tx * d; uy -= ty * d; uz -= tz * d; d = 1 / Math.hypot(ux, uy, uz); U[a] = ux *= d; U[a + 1] = uy *= d; U[a + 2] = uz *= d;
      const s = i / (N - 1), breath = 1 + 0.010 * Math.sin(this.phase * 0.6 - s * 9), still = this.fresh || dt === 0, k = i * 4;
      const vx = still ? tx * this.v : (P[a] - this.prev[a]) * inv, vy = still ? ty * this.v : (P[a + 1] - this.prev[a + 1]) * inv, vz = still ? tz * this.v : (P[a + 2] - this.prev[a + 2]) * inv;
      D[k] = P[a]; D[k + 1] = P[a + 1]; D[k + 2] = P[a + 2]; D[k + 3] = breath; D[R + k] = tx; D[R + k + 1] = ty; D[R + k + 2] = tz; D[R + k + 3] = l / (seg * n);
      D[2 * R + k] = ux; D[2 * R + k + 1] = uy; D[2 * R + k + 2] = uz; D[2 * R + k + 3] = 0; D[3 * R + k] = vx; D[3 * R + k + 1] = vy; D[3 * R + k + 2] = vz; D[3 * R + k + 3] = 0;
      this.dry[i] = P[a + 1] < -45 ? 0 : Math.min(99, this.dry[i] + dt);
    }
    this.prev.set(P); this.spine.commit(); this.trail(dt); this.fresh = false;
  }
  // Ribbon and fins: every link turns toward its rest direction, the outer ones later than the inner ones.
  trail(dt) {
    const T = this.tan, U = this.up, D = this.spine.data, R3 = 3 * N * 4, X = this.extra, snap = this.fresh || dt === 0, W4 = this.W * 4;
    const k1 = snap ? 1 : 1 - Math.exp(-dt / 0.45), k2 = snap ? 1 : 1 - Math.exp(-dt / 1.1);
    for (let i = 0; i < N; i++) {
      const a = i * 3, b = i * 6, s = i / (N - 1), rx = T[a + 1] * U[a + 2] - T[a + 2] * U[a + 1], ry = T[a + 2] * U[a] - T[a] * U[a + 2], rz = T[a] * U[a + 1] - T[a + 1] * U[a];
      for (let j = 0; j < 2; j++) { // air drag leans it back, a slow ripple runs down it
        const back = 0.35 + 0.55 * j, w = (0.20 + 0.42 * j) * Math.sin(this.phase * 2.1 - s * 46 - j * 1.1) + 0.22 * j * Math.sin(this.phase * 3.3 - s * 97), k = j ? k2 : k1, c = b + j * 3; let l = 0;
        for (let m = 0; m < 3; m++) { const vv = D[R3 + i * 4 + m] / 110, tgt = U[a + m] - T[a + m] * back * 0.5 - vv * back * 0.45 + (m === 0 ? rx : m === 1 ? ry : rz) * w; this.rib[c + m] += (tgt - this.rib[c + m]) * k; l += this.rib[c + m] ** 2; }
        l = 1 / Math.sqrt(l); const o = j * W4 + i * 4; X[o] = this.rib[c] * l; X[o + 1] = this.rib[c + 1] * l; X[o + 2] = this.rib[c + 2] * l; X[o + 3] = j ? 0 : this.dry[i];
      }
    }
    // fins fold against the body in the clouds and open once their root is out
    const f = this.frame ||= this.spine.constructor.makeFrame();
    FINS.forEach((F, fi) => {
      this.spine.frame(F.s, f); const out = smooth((f.pos.y + 20) / 230); this.opens ||= []; if (snap) this.opens[fi] = 0.3; this.opens[fi] += ((0.3 + 0.7 * out) - this.opens[fi]) * (1 - Math.exp(-dt / 1.6)); const open = fi === 2 ? 0.6 + 0.4 * this.opens[fi] : this.opens[fi];
      for (let sd = 0; sd < 2; sd++) {
        const sg = sd ? -1 : 1, id = fi * 2 + sd, row = (2 + id * 2) * W4, rR = this.radiusAt ? this.radiusAt(F.s, sg * F.theta) * 0.80 : 20, ct = Math.cos(F.theta) * rR, st = Math.sin(F.theta) * rR * sg;
        let px = f.pos.x + f.up.x * ct + f.right.x * st, py = f.pos.y + f.up.y * ct + f.right.y * st, pz = f.pos.z + f.up.z * ct + f.right.z * st;
        for (let n = 0; n < FIN_NODES; n++) {
          const u = n / (FIN_NODES - 1), e = u * u * (3 - 2 * u), flap = F.flap * open * Math.sin(this.phase * 1.05 - u * 1.9 + fi * 1.7) * (0.35 + u), o = (id * FIN_NODES + n) * 3;
          const B = lerp(F.root[0], F.tip[0], e) + (1 - open) * 1.7, O = lerp(F.root[1], F.tip[1], e) * (0.25 + 0.75 * open), V = lerp(F.root[2], F.tip[2], e) + flap, tau = F.lag * (0.10 + 0.95 * u), k = snap ? 1 : 1 - Math.exp(-dt / tau); let l = 0, lc = 0;
          for (let m = 0; m < 3; m++) { const tm = m === 0 ? f.tan.x : m === 1 ? f.tan.y : f.tan.z, um = m === 0 ? f.up.x : m === 1 ? f.up.y : f.up.z, rm = m === 0 ? f.right.x : m === 1 ? f.right.y : f.right.z, vm = m === 0 ? f.vel.x : m === 1 ? f.vel.y : f.vel.z;
            const d = -tm * B + rm * sg * O + um * V - vm * 0.0016 * u, c = -tm * (1 - 0.35 * u) - rm * sg * 0.30 * (1 - u) + um * (0.10 - flap * 0.8 * u);
            this.finDir[o + m] += (d - this.finDir[o + m]) * k; this.finCh[o + m] += (c - this.finCh[o + m]) * k; l += this.finDir[o + m] ** 2; }
          l = 1 / Math.sqrt(l); const dx = this.finDir[o] * l, dy = this.finDir[o + 1] * l, dz = this.finDir[o + 2] * l; let cx = this.finCh[o], cy = this.finCh[o + 1], cz = this.finCh[o + 2]; const q = cx * dx + cy * dy + cz * dz; cx -= q * dx; cy -= q * dy; cz -= q * dz; lc = 1 / Math.max(1e-4, Math.hypot(cx, cy, cz));
          if (n) { const h = F.len / (FIN_NODES - 1); px += dx * h; py += dy * h; pz += dz * h; }
          const x = row + n * 4; X[x] = px; X[x + 1] = py; X[x + 2] = pz; X[x + 3] = open; X[x + W4] = cx * lc; X[x + W4 + 1] = cy * lc; X[x + W4 + 2] = cz * lc; X[x + W4 + 3] = this.dry[Math.round(F.s * (N - 1))];
        }
      }
    });
    this.tex.needsUpdate = true;
  }
}
function resample(p, h) {
  const out = [p[0].slice()]; let i = 0, a = p[0], left = h;
  while (i < p.length - 1) { const b = p[i + 1], d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); if (d >= left) { const t = left / d; a = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; out.push(a.slice()); left = h; } else { left -= d; a = b; i++; } }
  return out;
}
function radius3(a, b, c) { const A = Math.hypot(b[0] - c[0], b[1] - c[1], b[2] - c[2]), B = Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]), C = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), s = (A + B + C) / 2; return A * B * C / (4 * Math.sqrt(Math.max(1e-9, s * (s - A) * (s - B) * (s - C)))); }
