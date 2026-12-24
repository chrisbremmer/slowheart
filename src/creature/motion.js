// How the creature moves. The head lays down one smooth path; every body point runs along that same path behind it, so there
// are no gaps and nothing pinches. On top of the path: a travelling swimming wave that starts behind the head, strain that
// runs down the body when it speeds up or slows down, an arch that sinks under its own weight, flesh that lags behind the
// bones on damped springs, and fins on their own softer springs. All state is plain numbers: same steps, same result.
import * as THREE from 'three';
import { SPINE_N, BODY_LENGTH } from '../core/shared.js';

const N = SPINE_N, L = BODY_LENGTH, DS = 4, PN = 4096, PM = PN - 1, SEG = L / (N - 1);
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const smooth = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const smoother = x => { x = clamp(x, 0, 1); return x * x * x * (x * (x * 6 - 15) + 10); };
const mix = (a, b, t) => a + (b - a) * t;
const wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

export const AUX_W = N, AUX_H = 24, FIN_NODES = 16;
// s, theta: where the root sits. len: spar length. open: angle from straight back when spread. soft: lower is lazier.
export const FINS = [
  { s: 0.17, theta: 1.98, len: 345, fold: 0.42, open: 1.22, droop: 0.30, root: 3.4, tip: 0.95, kind: 0 },
  { s: 0.17, theta: -1.98, len: 345, fold: 0.42, open: 1.22, droop: 0.30, root: 3.4, tip: 0.95, kind: 0 },
  { s: 0.50, theta: 2.15, len: 120, fold: 0.35, open: 0.95, droop: 0.2, root: 3.6, tip: 1.3, kind: 1 },
  { s: 0.50, theta: -2.15, len: 120, fold: 0.35, open: 0.95, droop: 0.2, root: 3.6, tip: 1.3, kind: 1 },
  { s: 0.972, theta: 1.57, len: 270, fold: 0.45, open: 0.88, droop: 0, root: 3.0, tip: 0.8, kind: 2 },
  { s: 0.972, theta: -1.57, len: 270, fold: 0.45, open: 0.88, droop: 0, root: 3.0, tip: 0.8, kind: 2 },
];

// The staging in the player's frame when breach() is called: r right, f forward, y up.
const LAUNCH = { r: -300, f: 700, y: -150 };
const ARCH = [[-290, 890, 0], [-245, 1060, 188], [-138, 1285, 338], [40, 1550, 396], [235, 1805, 342], [430, 2005, 188], [560, 2150, 0], [660, 2262, -185], [800, 2440, -318], [1000, 2690, -365], [1220, 2960, -360]];
const WINDUP_T = 4.6;

export class Motion {
  constructor(spine, ctx) {
    this.spine = spine; this.ctx = ctx;
    const f = n => new Float64Array(n);
    this.px = f(PN); this.py = f(PN); this.pz = f(PN); this.pr = f(PN); this.pw = f(PN); this.pt = f(PN);
    this.X = f(N * 3); this.Xp = f(N * 3); this.V = f(N * 3); this.Vp = f(N * 3); this.T = f(N * 3); this.Up = f(N * 3); this.R = f(N * 3); this.R0 = f(N * 3); this.U0 = f(N * 3);
    this.effort = f(N); this.strain = f(N); this.roll = f(N); this.pulse = f(N); this.wet = f(N); this.air = f(N);
    this.jr = f(N); this.ju = f(N); this.vjr = f(N); this.vju = f(N); this.ar = f(N); this.au = f(N); this.at = f(N);
    this.lean = f(N); this.vlean = f(N); this.kU = f(N); this.kR = f(N); this.st = f(N);
    this.finX = FINS.map(() => f(FIN_NODES * 3)); this.finS = FINS.map(() => f(FIN_NODES * 3)); this.finV = FINS.map(() => f(FIN_NODES * 3)); this.finC = FINS.map(() => f(FIN_NODES * 3)); this.finRoot = FINS.map(() => f(6));
    this.aux = new Float32Array(AUX_W * AUX_H * 4);
    this.auxTex = new THREE.DataTexture(this.aux, AUX_W, AUX_H, THREE.RGBAFormat, THREE.FloatType);
    this.auxTex.minFilter = this.auxTex.magFilter = THREE.NearestFilter; this.auxTex.needsUpdate = true;
    this.q = new Float64Array(16); this.rootAt = null; this.reset();
  }

  reset() {
    this.t = 0; this.phase = 0.6; this.phase2 = 2.1; this.speed = 84; this.acc = 0; this.arch = null; this.windup = false; this.pending = null; this.sink = 0; this.vsink = 0; this.spread = 0.25; this.breath = 0; this.beat = 0; this.yawS = undefined; // taken from the player on the first step: the flight may reset after us
    // Start deep under the player's left, moving with them.
    const x = -150, y = -372, z = -262, n = 640;
    for (let k = 0; k < PN; k++) { this.px[k] = x; this.py[k] = y; this.pz[k] = z; this.pr[k] = 0; this.pw[k] = 0; this.pt[k] = -1e4; }
    for (let k = 0; k <= n; k++) this.put(k, x, y - 0.35 * (n - k) * (n - k) / (n - k + 60), z + (n - k) * DS, 0, 0, -1e4);
    this.kEnd = n; this.h = n - 3; this.cur = { x, y, z, yaw: 0, pitch: 0.0, ky: 0, kp: 0 };
    for (const a of [this.effort, this.strain, this.roll, this.pulse, this.air, this.jr, this.ju, this.vjr, this.vju, this.lean, this.vlean, this.ar, this.au, this.at]) a.fill(0);
    this.effort.fill(0.7); this.wet.fill(1);
    this.pose(0); this.Xp.set(this.X); this.pose(0); this.finsReset(); this.write();
  }

  put(k, x, y, z, roll, air, time) { k &= PM; this.px[k] = x; this.py[k] = y; this.pz[k] = z; this.pr[k] = roll; this.pw[k] = air; this.pt[k] = time; }

  // ---- the path ahead ----
  // Time until the director will call for a breach. Knowing it lets the creature gather itself; without it everything still works.
  timeToBreach() { const d = this.ctx?.director; return d && Number.isFinite(d.next) ? Math.max(0, d.next - this.ctx.time) : 40; }
  player() { const f = this.ctx?.flight; return f && f.pos ? f : { pos: { x: 0, y: 95, z: 0 }, vel: { x: 0, y: 0, z: -62 }, yaw: 0, speed: 62 }; }

  // A weaving pilot has one course and many headings: plan on the course.
  course() { const y = this.player().yaw || 0; return this.yawS === undefined ? y : this.yawS + 0.35 * wrap(y - this.yawS); }
  station(tb, out) {
    const p = this.player(), yaw = this.course(), sn = Math.sin(yaw), cs = Math.cos(yaw), x = clamp((4 - tb) / 4, 0, 1);
    const run = 4 * ((1 - x * x * x) - (1 - x * x * x * x) / 2), t = Math.min(tb, 30);
    const f = LAUNCH.f - 22 * t - 28 * run, r = LAUNCH.r + 215 * smooth((t - 4.5) / 11);
    // Forward at yaw 0 is -Z, right is +X.
    out.x = p.pos.x - sn * f + cs * r; out.z = p.pos.z - cs * f - sn * r; out.yaw = yaw;
    out.y = mix(-88, -350, smooth((tb - 9.5) / 7)); return out;
  }

  extendCruise(tb) {
    const c = this.cur, st = this.station(tb, this._st ||= {}), dx = st.x - c.x, dz = st.z - c.z;
    const lat = dx * Math.cos(st.yaw) - dz * Math.sin(st.yaw), lead = this.windup ? 0 : 1;
    const yawT = st.yaw - clamp(lat * 0.0022, -0.6, 0.6) * lead + 0.07 * Math.sin(this.kEnd * DS * 0.0041);
    const pitT = clamp((st.y - c.y) * 0.0062, -0.38, 0.38);
    const kyT = clamp(wrap(yawT - c.yaw) / 230, -1 / 480, 1 / 480), kpT = clamp((pitT - c.pitch) / 170, -1 / 460, 1 / 460), rate = DS / 90000;
    c.ky += clamp(kyT - c.ky, -rate, rate); c.kp += clamp(kpT - c.kp, -rate, rate);
    c.yaw += c.ky * DS; c.pitch += c.kp * DS;
    const cp = Math.cos(c.pitch); c.x += -Math.sin(c.yaw) * cp * DS; c.z += -Math.cos(c.yaw) * cp * DS; c.y += Math.sin(c.pitch) * DS;
    this.kEnd++; this.put(this.kEnd, c.x, c.y, c.z, clamp(-c.ky * 130, -0.35, 0.35), 0, 1e9);
  }

  // Lay a curvature-continuous curve through way points, starting from just ahead of the nose with the present direction.
  lay(points, meta) {
    const k0 = Math.floor(this.h) + 3, a = k0 & PM, b = (k0 - 1) & PM;
    const sx = this.px[a], sy = this.py[a], sz = this.pz[a]; let tx = sx - this.px[b], ty = sy - this.py[b], tz = sz - this.pz[b]; const tl = Math.hypot(tx, ty, tz); tx /= tl; ty /= tl; tz /= tl;
    const P = [[sx, sy, sz], ...points], n = P.length, u = [0];
    for (let i = 1; i < n; i++) u.push(u[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]) * 1.015);
    const M = [[tx, ty, tz]], D = P.map(() => [0, 0, 0]);
    // Clamped at the start, straight at the end: solve for the tangents (C2 cubic spline).
    const al = [0], be = [M[0]];
    for (let i = 1; i < n; i++) {
      if (i === n - 1) { const h = u[i] - u[i - 1], w = 1 / (2 + -al[i - 1] * 1); be.push([0, 1, 2].map(c => (3 * (P[i][c] - P[i - 1][c]) / h - be[i - 1][c]) * w)); al.push(0); break; }
      const h0 = u[i] - u[i - 1], h1 = u[i + 1] - u[i], A = 1 / h0, C = 1 / h1, B = 2 * (A + C), w = 1 / (B - A * al[i - 1]);
      al.push(C * w); be.push([0, 1, 2].map(c => (3 * ((P[i][c] - P[i - 1][c]) / (h0 * h0) + (P[i + 1][c] - P[i][c]) / (h1 * h1)) - A * be[i - 1][c]) * w));
    }
    D[n - 1] = be[n - 1]; for (let i = n - 2; i >= 0; i--) D[i] = i === 0 ? M[0] : [0, 1, 2].map(c => be[i][c] - al[i] * D[i + 1][c]);
    // Fine samples, then even steps of DS.
    let k = k0, lx = sx, ly = sy, lz = sz, need = DS, marks = [];
    for (let i = 0; i < n - 1; i++) {
      const h = u[i + 1] - u[i], m = Math.ceil(h / 0.5);
      for (let j = 1; j <= m; j++) {
        const t = j / m, t2 = t * t, t3 = t2 * t, a0 = 2 * t3 - 3 * t2 + 1, a1 = (t3 - 2 * t2 + t) * h, b0 = -2 * t3 + 3 * t2, b1 = (t3 - t2) * h, A = P[i], B = P[i + 1], Da = D[i], Db = D[i + 1];
        const x = a0 * A[0] + a1 * Da[0] + b0 * B[0] + b1 * Db[0], y = a0 * A[1] + a1 * Da[1] + b0 * B[1] + b1 * Db[1], z = a0 * A[2] + a1 * Da[2] + b0 * B[2] + b1 * Db[2];
        const d = Math.hypot(x - lx, y - ly, z - lz);
        if (d >= need) { const q = need / d; lx += (x - lx) * q; ly += (y - ly) * q; lz += (z - lz) * q; k++; this.put(k, lx, ly, lz, 0, 0, 1e9); }
      }
      marks.push(k);
    }
    this.kEnd = k;
    // Leave the join with the bend it arrived with, and hand over to the new curve during the next 320 m.
    for (const v of [this.px, this.py, this.pz]) { const g = j => v[(k0 + j) & PM], dk = (g(0) - 2 * g(-2) + g(-4)) / 4 - (g(5) - 2 * g(3) + g(1)) / 4; for (let n = 1; n < 80 && k0 + n <= k; n++) v[(k0 + n) & PM] += 0.5 * dk * n * n * (1 - n / 80) ** 3; }
    // Melt the join: diffusion that never touches points the body already uses.
    const { px, py, pz } = this;
    for (let it = 0; it < 50; it++) for (const v of [px, py, pz]) { let prev = v[k0 & PM]; for (let j = k0 + 1; j < Math.min(k, k0 + 150); j++) { const now = v[j & PM], w = 0.25 * smooth((k0 + 150 - j) / 60) * smooth((j - k0 - 1) / 24); v[j & PM] = now + w * (prev - 2 * now + v[(j + 1) & PM]); prev = now; } }
    const e = this.kEnd, c = this.cur, i1 = e & PM, i0 = (e - 1) & PM, ex = px[i1] - px[i0], ey = py[i1] - py[i0], ez = pz[i1] - pz[i0];
    c.x = px[i1]; c.y = py[i1]; c.z = pz[i1]; c.yaw = Math.atan2(-ex, -ez); c.pitch = Math.asin(clamp(ey / Math.hypot(ex, ey, ez), -1, 1)); c.ky = c.kp = 0;
    return { k0, marks, ...meta };
  }

  toWorld(list, p, yaw) { const sn = Math.sin(yaw), cs = Math.cos(yaw); return list.map(([r, f, y]) => [p.x - sn * f + cs * r, y, p.z - cs * f - sn * r]); }

  layArch(pos, yaw, withWindup) {
    // Where the nose is now, in the player's frame. The curve starts from there and eases onto the ideal arch.
    const sn = Math.sin(yaw), cs = Math.cos(yaw), i = (Math.floor(this.h) + 3) & PM, dx = this.px[i] - pos.x, dz = this.pz[i] - pos.z, f0 = -sn * dx - cs * dz, r0 = cs * dx - sn * dz, y0 = this.py[i];
    const off = withWindup ? 0 : clamp(r0 - LAUNCH.r, -120, 120), arch = ARCH.map((p, j) => [p[0] + off * Math.max(0, 0.8 - j * 0.25), p[1], p[2]]);
    const pts = withWindup ? [[mix(r0, LAUNCH.r, 0.55), mix(f0, LAUNCH.f, 0.58), Math.min(y0, -90) * 0.4 - 112], [LAUNCH.r, LAUNCH.f, LAUNCH.y], ...arch] : arch, plan = this.lay(this.toWorld(pts, pos, yaw), {}), o = withWindup ? 2 : 0;
    const E = plan.marks[o], A = plan.marks[o + 3], D = plan.marks[o + 6];
    const k0 = plan.k0, air = k => smooth((k - E - 50) / (A - E - 20)) * (1 - smooth((k - D - 70) / 190));
    // Roll its right side, and the eye, down toward the small thing below, then level out for the dive.
    const roll = k => 0.50 * smooth((k - E - 20) / (A - E)) * (1 - smooth((k - A - 40) / (D - A + 60))) - 0.16 * smooth((k - E + 120) / 110) * (1 - smooth((k - E) / 120));
    // Carry the bank it already had across the join, value and slope, and let it fade: a step here would twitch down the whole body.
    const r1 = this.pr[k0 & PM], r2 = this.pr[(k0 - 1) & PM], d0 = r1 - roll(k0), d1 = r1 - r2 - (roll(k0) - roll(k0 - 1)), w0 = this.pw[k0 & PM] - air(k0);
    for (let k = k0 + 1; k <= this.kEnd; k++) { const n = k - k0, fade = 1 - smooth(n / 110); this.pw[k & PM] = air(k) + w0 * fade; this.pr[k & PM] = roll(k) + (d0 + d1 * n * Math.exp(-n / 14)) * fade; }
    this.arch = { E, A, D, yaw, dx: Math.cos(yaw) * 0.62 - Math.sin(yaw) * 0.78, dz: -Math.sin(yaw) * 0.62 - Math.cos(yaw) * 0.78 };
  }

  breach(p, facing) {
    const c0 = this.yawS ?? facing, yaw = c0 + 0.35 * wrap(facing - c0);
    // Is the nose where it can reach the launch point in one clean sweep?
    const sn = Math.sin(yaw), cs = Math.cos(yaw), k = Math.floor(this.h) + 3, x = this.px[k & PM] - p.x, y = this.py[k & PM], z = this.pz[k & PM] - p.z;
    const f = -sn * x - cs * z, r = cs * x - sn * z, head = wrap(this.headYaw() - yaw);
    if (f > 380 && f < 860 && Math.abs(r - LAUNCH.r) < 240 && Math.abs(head) < 0.7 && y < -70 && y > -330) { this.windup = false; this.layArch(p, yaw, false); }
    else this.pending = { t: 0 };
  }
  headYaw() { const a = this.X, x = a[0] - a[3], z = a[2] - a[5]; return Math.atan2(-x, -z); }

  // Move the whole pose, history included, so the nose sits at a new place. Only ever called while all of it is deep.
  relocate(x, y, z, yaw) {
    const k = Math.floor(this.h), a = k & PM, ox = this.px[a], oy = this.py[a], oz = this.pz[a], d = yaw - this.headYaw(), sn = Math.sin(d), cs = Math.cos(d);
    const rot = (A, i, dy, isDir) => { const vx = A[0][i[0]] - (isDir ? 0 : ox), vz = A[2][i[2]] - (isDir ? 0 : oz); A[0][i[0]] = cs * vx + sn * vz + (isDir ? 0 : x); A[2][i[2]] = -sn * vx + cs * vz + (isDir ? 0 : z); if (!isDir) A[1][i[1]] += dy; };
    for (let j = 0; j < PN; j++) rot([this.px, this.py, this.pz], [j, j, j], 0, false);
    for (const [A, isDir] of [[this.X, 0], [this.Xp, 0], [this.V, 1], [this.Vp, 1], [this.R, 1], [this.Up, 1], [this.T, 1], ...this.finX.map(v => [v, 0]), ...this.finS.map(v => [v, 0]), ...this.finV.map(v => [v, 1]), ...this.finC.map(v => [v, 1])]) for (let j = 0; j < A.length; j += 3) rot([A, A, A], [j, j + 1, j + 2], 0, !!isDir);
    const c = this.cur, i = this.kEnd & PM; c.x = this.px[i]; c.y = this.py[i]; c.z = this.pz[i]; c.yaw = wrap(c.yaw + d);
  }
  top() { let y = -1e9; for (let i = 0; i < N; i++) y = Math.max(y, this.X[i * 3 + 1] + 60); return y; }

  // ---- one step ----
  step(dt) {
    this.t += dt; const pl = this.player(); if (this.yawS === undefined) this.yawS = pl.yaw || 0; this.yawS += wrap(pl.yaw - this.yawS) * Math.min(1, dt / 6); const tb = this.timeToBreach(), k = this.h, a = this.arch;
    // Speed: gather, launch, hang, fall, coast.
    let want;
    if (a && k < a.D + 2100 / DS) {
      const m = (k - a.E) * DS, top = (a.A - a.E) * DS, end = (a.D - a.E) * DS;
      const K = [[-330, 112], [-120, 134], [180, 153], [top * 0.55, 146], [top * 0.95, 116], [top + 260, 90], [top + 560, 90], [end - 120, 112], [end + 260, 138], [end + 1000, 146], [end + 1550, 120], [end + 2100, 62]];
      want = K[0][1]; for (let i = 1; i < K.length; i++) if (m > K[i - 1][0]) want = mix(K[i - 1][1], K[i][1], smooth((m - K[i - 1][0]) / (K[i][0] - K[i - 1][0])));
    } else {
      this.arch = a && k < a.D + 2600 / DS ? a : null;
      const st = this.station(tb, this._s2 ||= {}), x = this.X[0], z = this.X[2], along = -(st.x - x) * Math.sin(st.yaw) - (st.z - z) * Math.cos(st.yaw), p = this.player();
      want = clamp((p.speed || 62) + 22 + 28 * smooth((4 - tb) / 4) + along * 0.16, 30, 124);
    }
    const aT = clamp((want - this.speed) * 1.1, -17, 17); this.acc += (aT - this.acc) * Math.min(1, dt * 3.2); this.speed += this.acc * dt;
    const h0 = this.h; this.h += this.speed * dt / DS;
    // Keep the path ahead of the nose.
    if (!this.windup && !this.arch && !this.pending && tb < WINDUP_T && tb > 1.5) {
      const p = this.player(), yaw = this.course(), sp = p.speed || 62, P = { x: p.pos.x - Math.sin(yaw) * sp * tb, z: p.pos.z - Math.cos(yaw) * sp * tb };
      const sn = Math.sin(yaw), cs = Math.cos(yaw), i = this.kEnd & PM, dx = this.px[i] - P.x, dz = this.pz[i] - P.z, f = -sn * dx - cs * dz, r = cs * dx - sn * dz;
      if (f > 60 && f < 420 && Math.abs(r - LAUNCH.r) < 260 && Math.abs(wrap(this.cur.yaw - yaw)) < 0.6) { this.windup = true; this.layArch(P, yaw, true); }
    }
    while (this.kEnd < this.h + 6) this.extendCruise(tb);
    for (let j = Math.floor(h0) + 1; j <= Math.floor(this.h); j++) this.pt[j & PM] = this.t - (this.h - j) * DS / this.speed;
    // Out of reach: let the whole animal sink, move it while nobody can see it, bring it back up on its mark.
    if (this.pending) { this.pending.t += dt; if (this.top() < -190 || this.pending.t > 9) { const p = this.player(), W = this.toWorld([[LAUNCH.r, 330, 0]], p.pos, p.yaw)[0]; this.yawS = p.yaw; this.relocate(W[0], 0, W[2], p.yaw); this.pending = null; this.windup = true; this.arch = null; const sp = p.speed || 62, q = { x: p.pos.x - Math.sin(p.yaw) * sp * 1.6, z: p.pos.z - Math.cos(p.yaw) * sp * 1.6 }; this.layArch(q, p.yaw, true); } }
    else if (!this.arch && tb < 17 && tb > 11 && this.top() < -190) { const st = this.station(tb, this._s3 ||= {}), dx = st.x - this.X[0], dz = st.z - this.X[2]; if (Math.hypot(dx, dz) > 420) this.relocate(st.x, 0, st.z, st.yaw); }
    const sT = this.pending ? -420 : 0, wS = this.pending ? 0.9 : 1.5; this.vsink += (wS * wS * (sT - this.sink) - 2 * wS * this.vsink) * dt; this.sink += this.vsink * dt;
    if (this.windup && !this.arch) this.windup = false;

    // Signals enter behind the head and run to the tail, spreading as they go.
    const underArch = this.arch && this.h > this.arch.E, headAir = smooth((this.X[1] + 40) / 160);
    const push = this.arch ? (this.h < this.arch.E + 40 ? 1.25 : headAir > 0.3 ? 0.42 : 0.95) : 0.72, run = Math.min(0.9, dt * 235 / SEG);
    this.effort[0] += (push - this.effort[0]) * Math.min(1, dt * 1.1);
    this.strain[0] += (clamp(this.acc / 15, -1, 1) - this.strain[0]) * Math.min(1, dt * 2.2);
    this.beat += dt * (0.085 + 0.0006 * this.speed); const beat = Math.pow(0.5 + 0.5 * Math.sin(this.beat * Math.PI * 2), 3);
    this.pulse[0] += (beat * this.effort[0] - this.pulse[0]) * Math.min(1, dt * 3);
    for (let i = N - 1; i > 0; i--) { this.effort[i] += (this.effort[i - 1] - this.effort[i]) * run; this.strain[i] += (this.strain[i - 1] - this.strain[i]) * run; this.pulse[i] += (this.pulse[i - 1] - this.pulse[i]) * run * 0.8; }
    const kw = Math.PI * 2 * 1.1 / L; this.phase += kw * (this.speed * 1.18 + 14) * dt; this.phase2 += kw * 0.8 * (this.speed * 1.1 + 10) * dt;
    this.breath += dt * (0.55 + 0.004 * this.speed);
    const open = underArch ? mix(0.12, 1, smooth((this.h - this.arch.E - 110) / 150)) * (1 - 0.72 * smooth((this.h - this.arch.D + 60) / 110)) : 0.35; this.spread += (open - this.spread) * Math.min(1, dt * 0.9);
    this.Xp.set(this.X); this.Vp.set(this.V); this.pose(dt); this.flesh(dt); this.fins(dt); this.write();
  }

  sample(f, q) {
    const i = Math.floor(f), t = f - i, u = 1 - t, a = u * u * u / 6, b = (3 * t * t * t - 6 * t * t + 4) / 6, c = (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6, d = t * t * t / 6;
    const da = -0.5 * u * u, db = 1.5 * t * t - 2 * t, dc = -1.5 * t * t + t + 0.5, dd = 0.5 * t * t, k0 = (i - 1) & PM, k1 = i & PM, k2 = (i + 1) & PM, k3 = (i + 2) & PM;
    const { px, py, pz, pr, pw, pt } = this, now = this.t;
    q[0] = a * px[k0] + b * px[k1] + c * px[k2] + d * px[k3]; q[1] = a * py[k0] + b * py[k1] + c * py[k2] + d * py[k3]; q[2] = a * pz[k0] + b * pz[k1] + c * pz[k2] + d * pz[k3];
    q[3] = da * px[k0] + db * px[k1] + dc * px[k2] + dd * px[k3]; q[4] = da * py[k0] + db * py[k1] + dc * py[k2] + dd * py[k3]; q[5] = da * pz[k0] + db * pz[k1] + dc * pz[k2] + dd * pz[k3];
    q[6] = a * pr[k0] + b * pr[k1] + c * pr[k2] + d * pr[k3]; q[7] = a * pw[k0] + b * pw[k1] + c * pw[k2] + d * pw[k3];
    const g = k => { const v = now - pt[k]; return v > 0 ? Math.min(v, 60) : 0; }; q[8] = a * g(k0) + b * g(k1) + c * g(k2) + d * g(k3);
  }

  pose(dt) {
    const { X, Xp, V, T, Up, R, R0, U0, q, st, arch } = this; let back = 0, grow = 1, adv = 0;
    const dx = arch ? arch.dx : 0, dz = arch ? arch.dz : 0;
    for (let i = 0; i < N; i++) {
      const s = i / (N - 1); if (i) back += adv = SEG * (1 + 0.045 * this.strain[i] * smooth(s * 6) - 0.012 * (this.pulse[i] - 0.25)) / grow;
      this.sample(this.h - back / DS, q);
      const tl = Math.hypot(q[3], q[4], q[5]), tx = q[3] / tl, ty = q[4] / tl, tz = q[5] / tl;
      let rx = -tz, rz = tx; const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl; const ux = -rz * ty, uy = rz * tx - rx * tz, uz = rx * ty; // up = right x tangent
      // The arch sinks and slides forward the longer it hangs in the air: the tail crests lower than the head did.
      const g = 1 - Math.exp(-(q[8] * q[8]) / 95), sag = q[7] * g * 100, slide = q[7] * g * 45;
      // Swimming wave: mostly up and down like a whale, with a sideways eel part. Almost nothing at the head.
      const env = Math.pow(s, 1.75), e = this.effort[i], ph = this.phase - s * Math.PI * 2 * 1.1, ph2 = this.phase2 - s * Math.PI * 2 * 0.8;
      const wu = e * (43 * env * Math.sin(ph) + 2.2 * Math.exp(-s * 14) * Math.sin(this.phase - 0.5)), wr = e * (30 * env * Math.sin(ph2) + 1.8 * Math.exp(-s * 14) * Math.sin(this.phase2 - 0.6));
      const j = i * 3; X[j] = q[0] + ux * wu + rx * wr + dx * slide; X[j + 1] = q[1] + uy * wu - sag + this.sink; X[j + 2] = q[2] + uz * wu + rz * wr + dz * slide;
      if (i) grow = clamp(Math.hypot(X[j] - X[j - 3], X[j + 1] - X[j - 2], X[j + 2] - X[j - 1]) / adv, 0.6, 1.6); // sag and wave change the length: give it back
      this.roll[i] = q[6] + 0.10 * e * s * Math.sin(ph2 - 0.8); this.air[i] = q[7];
    }
    for (let i = 0; i < N; i++) {
      const j = i * 3, a = Math.max(i - 1, 0) * 3, b = Math.min(i + 1, N - 1) * 3, m = i === 0 || i === N - 1 ? 1 : 2;
      let tx = X[a] - X[b], ty = X[a + 1] - X[b + 1], tz = X[a + 2] - X[b + 2]; const l = Math.hypot(tx, ty, tz); tx /= l; ty /= l; tz /= l; st[i] = l / (m * SEG);
      T[j] = tx; T[j + 1] = ty; T[j + 2] = tz;
      if (dt > 0) { V[j] = (X[j] - Xp[j]) / dt; V[j + 1] = (X[j + 1] - Xp[j + 1]) / dt; V[j + 2] = (X[j + 2] - Xp[j + 2]) / dt; } else { V[j] = tx * this.speed; V[j + 1] = ty * this.speed; V[j + 2] = tz * this.speed; }
    }
    // Which way is right: the heading of a long stretch of body, not of one point, so a steep climb cannot spin the skin.
    const W = 14;
    for (let i = 0; i < N; i++) {
      const j = i * 3, tx = T[j], ty = T[j + 1], tz = T[j + 2]; let hx = 0, hz = 0;
      for (let k = -W; k <= W; k++) { const m = clamp(i + k, 0, N - 1) * 3, w = 0.5 + 0.5 * Math.cos(k * Math.PI / (W + 1)); hx += T[m] * w; hz += T[m + 2] * w; }
      let rx = -hz, ry = 0, rz = hx; const d = rx * tx + rz * tz; rx -= tx * d; ry -= ty * d; rz -= tz * d; const l = Math.hypot(rx, ry, rz) || 1; rx /= l; ry /= l; rz /= l;
      const ux = ry * tz - rz * ty, uy = rz * tx - rx * tz, uz = rx * ty - ry * tx, c = Math.cos(this.roll[i]), sn = Math.sin(this.roll[i]);
      Up[j] = ux * c + rx * sn; Up[j + 1] = uy * c + ry * sn; Up[j + 2] = uz * c + rz * sn; R[j] = rx * c - ux * sn; R[j + 1] = ry * c - uy * sn; R[j + 2] = rz * c - uz * sn;
    }
    // Bend of the centreline along up and right, 1/m. Positive: the body curls toward that side.
    for (let i = 0; i < N; i++) { const k = clamp(i, 1, N - 2) * 3, j = i * 3; let u = 0, r = 0; for (let c = 0; c < 3; c++) { const d2 = (X[k - 3 + c] - 2 * X[k + c] + X[k + 3 + c]) / (SEG * SEG); u += d2 * Up[j + c]; r += d2 * R[j + c]; } this.kU[i] = u; this.kR[i] = r; }
  }

  // Blubber on bone: each slice of flesh hangs on a slow, lightly damped spring and is coupled to its neighbours.
  flesh(dt) {
    const { V, Vp, Up, R, T, jr, ju, vjr, vju, lean, vlean, ar, au, at } = this, w = 2.35, z = 0.16, lp = Math.min(1, dt * 7), first = !this.ran; this.ran = true;
    for (let i = 0; i < N; i++) {
      const j = i * 3; let r = 0, u = 0, t = 0; if (!first) for (let c = 0; c < 3; c++) { const a = clamp((V[j + c] - Vp[j + c]) / dt, -60, 60); r += a * R[j + c]; u += a * Up[j + c]; t += a * T[j + c]; }
      ar[i] += (r - ar[i]) * lp; au[i] += (u - au[i]) * lp; at[i] += (t - at[i]) * lp;
      const s = i / (N - 1), a = Math.max(i - 1, 0), b = Math.min(i + 1, N - 1), g = 3.0 * Math.sin(Math.min(1, s * 5) * Math.PI / 2), hang = -g * Math.max(0, Up[j + 1]);
      vjr[i] += (-w * w * jr[i] - 2 * z * w * vjr[i] - ar[i] * 0.75 + 26 * (jr[a] - 2 * jr[i] + jr[b])) * dt;
      vju[i] += (-w * w * ju[i] - 2 * z * w * vju[i] - au[i] * 0.75 + hang + 26 * (ju[a] - 2 * ju[i] + ju[b])) * dt;
      vlean[i] += (-5.2 * lean[i] - 1.5 * vlean[i] - ar[i] * 0.055 - (V[j] * R[j] + V[j + 1] * R[j + 1] + V[j + 2] * R[j + 2]) * 0.05 + 30 * (lean[a] - 2 * lean[i] + lean[b])) * dt;
    }
    const wf = Math.min(1, dt * 0.9), wd = Math.min(1, dt * 0.055);
    for (let i = 0; i < N; i++) { jr[i] += vjr[i] * dt; ju[i] += vju[i] * dt; lean[i] = clamp(lean[i] + vlean[i] * dt, -1.1, 1.1); const wetT = this.X[i * 3 + 1] < 15 ? 1 : 0.42; this.wet[i] += (wetT - this.wet[i]) * (wetT > this.wet[i] ? wf : wd); }
  }

  finTarget(n, out) {
    const F = FINS[n], fi = F.s * (N - 1), i = Math.min(Math.floor(fi), N - 2), t = fi - i, A = i * 3, B = A + 3, m = (V, c) => V[A + c] + (V[B + c] - V[A + c]) * t, sg = Math.sign(F.theta);
    const rf = this.rootAt ? this.rootAt(F.s, F.theta) : 40 * (1 - F.s * 0.9), sn = Math.sin(F.theta), cs = Math.cos(F.theta);
    const spread = F.kind === 0 ? this.spread : 0.35 + 0.65 * this.spread, flap = (F.kind === 2 ? 0.34 * this.effort[i] * Math.sin(this.phase - F.s * Math.PI * 2.2 - 1.0) : 0.20 * Math.sin(this.phase * 1.35 - 0.9) * this.effort[i] + 0.26 * (this.spread - 0.4)) - F.droop * (1 - 0.6 * this.spread);
    const cf = Math.cos(flap), sf = Math.sin(flap), dir = this._dir ||= new Float64Array(9);
    for (let c = 0; c < 3; c++) { const R = m(this.R, c) * sg, U = m(this.Up, c), T = m(this.T, c); dir[c] = R * cf + U * sf; dir[3 + c] = -T; dir[6 + c] = U * cf - R * sf; out[c] = m(this.X, c) + (m(this.R, c) * sn + U * cs) * rf; this.finRoot[n][c] = m(this.V, c); }
    const seg = F.len / (FIN_NODES - 1), al = mix(F.fold, F.open, spread);
    for (let k = 1; k < FIN_NODES; k++) { const u = (k - 0.5) / (FIN_NODES - 1), a = al * (1.08 - 0.55 * u * u), ca = Math.cos(a), sa = Math.sin(a), up = 0.10 * Math.sin(u * 2.6); for (let c = 0; c < 3; c++) out[k * 3 + c] = out[k * 3 - 3 + c] + seg * (dir[c] * sa + dir[3 + c] * ca + dir[6 + c] * up); }
    return dir;
  }
  finsReset() { const t = this._tg ||= new Float64Array(FIN_NODES * 3); this.ran = false; for (let n = 0; n < FINS.length; n++) { const d = this.finTarget(n, t); this.finX[n].set(t); this.finS[n].set(t); for (let k = 0; k < FIN_NODES; k++) for (let c = 0; c < 3; c++) { this.finV[n][k * 3 + c] = this.finRoot[n][c]; this.finC[n][k * 3 + c] = d[3 + c]; } this.finFrame(n, d, 1); } }
  // Each point of a spar hangs on its own spring, softer toward the tip, with air drag sweeping it back. The drawn spar takes
  // its directions from those points and its length from the bone, so it lags and whips but never stretches or buckles.
  fins(dt) {
    const tg = this._tg;
    for (let n = 0; n < FINS.length; n++) {
      const F = FINS[n], d = this.finTarget(n, tg), S = this.finS[n], X = this.finX[n], V = this.finV[n], v0 = this.finRoot[n], seg = F.len / (FIN_NODES - 1);
      for (let k = 0; k < FIN_NODES; k++) {
        const u = k / (FIN_NODES - 1), w = mix(F.root, F.tip, Math.sqrt(u)) * (k < 2 ? 3 : 1), j = k * 3;
        if (k === 0) { for (let c = 0; c < 3; c++) { S[c] = X[c] = tg[c]; V[c] = v0[c]; } continue; }
        for (let c = 0; c < 3; c++) { V[j + c] += (w * w * (tg[j + c] - S[j + c]) - 1.25 * w * (V[j + c] - v0[c]) - 0.10 * u * V[j + c] - (c === 1 ? 2.2 * u : 0)) * dt; S[j + c] += V[j + c] * dt; }
        const x = S[j] - S[j - 3], y = S[j + 1] - S[j - 2], z = S[j + 2] - S[j - 1], l = seg / (Math.hypot(x, y, z) || 1);
        X[j] = X[j - 3] + x * l; X[j + 1] = X[j - 2] + y * l; X[j + 2] = X[j - 1] + z * l;
      }
      this.finFrame(n, d, dt * 1.9);
    }
  }
  // The blade direction across the spar, also lagging.
  finFrame(n, d, rate) {
    const X = this.finX[n], C = this.finC[n];
    for (let k = 0; k < FIN_NODES; k++) {
      const a = Math.max(k - 1, 0) * 3, b = Math.min(k + 1, FIN_NODES - 1) * 3, j = k * 3; let x = X[b] - X[a], y = X[b + 1] - X[a + 1], z = X[b + 2] - X[a + 2]; const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
      const w = Math.min(1, rate * mix(3, 1, k / (FIN_NODES - 1))); let cx = C[j] + (d[3] - C[j]) * w, cy = C[j + 1] + (d[4] - C[j + 1]) * w, cz = C[j + 2] + (d[5] - C[j + 2]) * w;
      const p = cx * x + cy * y + cz * z; cx -= p * x; cy -= p * y; cz -= p * z; const m = Math.hypot(cx, cy, cz) || 1; C[j] = cx / m; C[j + 1] = cy / m; C[j + 2] = cz / m;
    }
  }

  girth(i) { const s = i / (N - 1), b = Math.exp(-(((s - 0.17) / 0.10) ** 2)); return (1 + 0.014 * b * Math.sin(this.breath) + 0.022 * (this.pulse[i] - 0.25) * smooth(s * 7)) / Math.sqrt(clamp(this.st[i], 0.8, 1.25)); }
  write() {
    const { X, T, Up, V, st, aux } = this, W = AUX_W * 4;
    for (let i = 0; i < N; i++) { const j = i * 3; this.spine.set(i, X[j], X[j + 1], X[j + 2], this.girth(i), T[j], T[j + 1], T[j + 2], st[i], Up[j], Up[j + 1], Up[j + 2], V[j], V[j + 1], V[j + 2]); }
    this.spine.commit();
    for (let i = 0; i < N; i++) { const a = i * 4; const g = 6 / (6 + Math.hypot(this.jr[i], this.ju[i])); aux[a] = this.jr[i] * g; aux[a + 1] = this.ju[i] * g; aux[a + 2] = this.pulse[i]; aux[a + 3] = this.wet[i]; aux[W + a] = this.kU[i]; aux[W + a + 1] = this.kR[i]; aux[W + a + 2] = this.lean[i]; aux[W + a + 3] = this.effort[i]; }
    for (let n = 0; n < FINS.length; n++) for (let k = 0; k < FIN_NODES; k++) { const j = k * 3, a = (2 + n * 2) * W + k * 4, b = a + W; for (let c = 0; c < 3; c++) { aux[a + c] = this.finX[n][j + c]; aux[b + c] = this.finC[n][j + c]; } }
    this.auxTex.needsUpdate = true;
  }
}
