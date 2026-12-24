// How it moves. The head swims a smooth path; every other point of the body passes through the same water later, so nothing can
// slide, gap or jump. A slow wave grows from behind the head to the tail. Speed follows the weight that is out of the clouds.
import * as THREE from 'three';
import { SPINE_N, BODY_LENGTH as L } from '../core/shared.js';

const DS = 4, CAP = 4096, SP = L / (SPINE_N - 1), TAU = Math.PI * 2;
export const EXT_N = 20, EXT_D = 16;             // frames beyond the tail tip, for the trailing tail fin
const clamp = (x, a, b) => Math.min(Math.max(x, a), b), smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * x * (x * (x * 6 - 15) + 10); };
const DEEP = -330, NEAR = -92;
const AHEAD = 585, LEFT = -300;                  // where it keeps its head, seen from the player, before a breach
const START = { back: -180, side: -40, y: -235, speed: 116 };
export const ARCH = { h: 400, left: -235, right: 420, lead: 640, reach: 770, v0: 126, g: 5.6 };

export class Motion {
  constructor(spine, ctx) {
    this.spine = spine; this.ctx = ctx; this.p = new Float64Array(CAP * 4);          // x y z roll by path distance
    this.pos = new Float64Array(SPINE_N * 3); this.old = new Float64Array(SPINE_N * 3); this.ext = new Float32Array(EXT_N * 8);
    this.q = [0, 0, 0, 0, 0, 0, 0]; this.pp = new THREE.Vector3(); this.reset();
  }
  reset() {
    this.t = 0; this.wave = 0; this.speed = START.speed; this.accel = 0; this.mode = 'cruise'; this.planEnd = 0; this.pp.set(0, 95, 0); this.pyaw = 0; this.pspeed = 62; this.breaches = 0; this.staged = 0; this.fresh = true;
    this.layStraight(START.side, START.y, -START.back, 0); this.write(0);
  }
  // A straight trail that ends at (x, y, z), heading by yaw as the glider does: forward is (-sin, 0, -cos).
  layStraight(x, y, z, yaw) {
    this.S = Math.max(this.S || 0, 0) + 0; this.S = 2400; this.last = Math.ceil((this.S + 20) / DS);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    for (let k = this.last; k > this.last - CAP + 1200; k--) { const d = k * DS - this.S; this.put(k, x + fx * d, y, z + fz * d, 0); }
    this.gyaw = yaw; this.gpitch = 0; this.ky = 0; this.kp = 0;
  }
  put(k, x, y, z, r) { const o = (((k % CAP) + CAP) % CAP) * 4, p = this.p; p[o] = x; p[o + 1] = y; p[o + 2] = z; p[o + 3] = r; }
  get(k, c) { return this.p[(((k % CAP) + CAP) % CAP) * 4 + c]; }
  // Position, roll and direction at path distance S: uniform cubic B-spline, so speed and curvature are continuous.
  at(S, q) {
    const f = S / DS, i = Math.floor(f), t = f - i, u = 1 - t, a = u * u * u / 6, b = (3 * t * t * t - 6 * t * t + 4) / 6, c = (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6, d = t * t * t / 6;
    const A = -u * u / 2, B = (3 * t * t - 4 * t) / 2, C = (-3 * t * t + 2 * t + 1) / 2, D = t * t / 2, p = this.p, o0 = (((i - 1) % CAP + CAP) % CAP) * 4, o1 = ((i % CAP + CAP) % CAP) * 4, o2 = (((i + 1) % CAP + CAP) % CAP) * 4, o3 = (((i + 2) % CAP + CAP) % CAP) * 4;
    for (let k = 0; k < 4; k++) q[k] = a * p[o0 + k] + b * p[o1 + k] + c * p[o2 + k] + d * p[o3 + k];
    for (let k = 0; k < 3; k++) q[4 + k] = (A * p[o0 + k] + B * p[o1 + k] + C * p[o2 + k] + D * p[o3 + k]) / DS;
  }
  nextBreach() { const d = this.ctx.director; return d && Number.isFinite(d.next) ? d.next - this.ctx.time : 99; }
  // Steers the head while it cruises: ease toward its station beside the player, with limits on how fast it may start to turn.
  extend() {
    while (this.last * DS < this.S + 16) {
      const k = this.last, x = this.get(k, 0), y = this.get(k, 1), z = this.get(k, 2), r = this.get(k, 3), P = this.pp, sy = Math.sin(this.pyaw), cy = Math.cos(this.pyaw);
      const rise = this.nextBreach() < 14.5 || this.breaches === 0, side = rise ? LEFT : -120, dx = x - P.x, dz = z - P.z;
      const right = dx * cy - dz * sy, want = Math.atan(clamp((side - right) / 430, -0.9, 0.9)); let e = this.pyaw - want - this.gyaw; e -= TAU * Math.round(e / TAU);
      const kw = clamp(e / 240, -1 / 430, 1 / 430), step = DS / (430 * 130); this.ky += clamp(kw - this.ky, -step, step); this.gyaw += this.ky * DS;
      const nb = this.nextBreach(), yw = rise ? (nb < 2.6 ? 80 : nb < 7 ? -160 : NEAR) : DEEP,        // gathers itself: sinks a little, then lifts its head
         pw = clamp((yw - y) / 330, -0.42, 0.42), kpw = clamp((pw - this.gpitch) / 150, -1 / 480, 1 / 480); this.kp += clamp(kpw - this.kp, -step, step); this.gpitch += this.kp * DS;
      const c = Math.cos(this.gpitch); this.put(k + 1, x - Math.sin(this.gyaw) * c * DS, y + Math.sin(this.gpitch) * DS, z - Math.cos(this.gyaw) * c * DS, r + (this.ky * 95 - r) * 0.02); this.last++;
    }
  }
  hidden(depth = -85) { let top = -1e9; for (let i = 0; i < SPINE_N; i++) top = Math.max(top, this.pos[i * 3 + 1]); return top < depth && this.pp.y > -20; }
  breach(P, yaw) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw), vp = clamp(this.pspeed, 58, 78), W = (r, f, y) => [P.x + rx * r + fx * f, y, P.z + rz * r + fz * f];
    const o = [0, 0, 0, 0, 0, 0, 0]; this.at(this.S, o); const want = W(LEFT, AHEAD, NEAR - 26);
    if (Math.hypot(o[0] - want[0], o[2] - want[2]) > 450 && this.hidden()) { this.layStraight(want[0], want[1], want[2], yaw); this.fresh = true; }
    // the path from here: turn up, one tall arch from left to right across the player's way, and down to the deep
    const k0 = this.last, a = [this.get(k0, 0), this.get(k0, 1), this.get(k0, 2)], b = [this.get(k0 - 1, 0), this.get(k0 - 1, 1), this.get(k0 - 1, 2)], dir = [0, 1, 2].map(i => (a[i] - b[i]) / DS), H = ARCH.h;
    let T = 2.9, B, E; const D = Math.hypot(ARCH.right - ARCH.left, ARCH.reach);
    for (let it = 0; it < 8; it++) { B = W(ARCH.left, vp * T + ARCH.lead, 0); const d = Math.hypot(B[0] - a[0], B[1] - a[1], B[2] - a[2]); T = clamp(d * 1.10 / 108 + 0.1 + Math.max(0, 325 - d) / vp, 2.4, 14); }
    E = W(ARCH.right, vp * T + ARCH.lead + ARCH.reach, 0);
    const cx = (E[0] - B[0]) / D, cz = (E[2] - B[2]) / D, pts = [];
    // quintic joins: position, direction and curvature all match, so the body bends smoothly through them
    const join = (p, m, h, q, n, g, cnt, roll) => { for (let i = 1; i <= cnt; i++) { const t = i / cnt, t3 = t * t * t, t4 = t3 * t, t5 = t4 * t, e0 = 1 - 10 * t3 + 15 * t4 - 6 * t5, e1 = t - 6 * t3 + 8 * t4 - 3 * t5, e2 = 0.5 * t * t - 1.5 * t3 + 1.5 * t4 - 0.5 * t5, f0 = 1 - e0, f1 = -4 * t3 + 7 * t4 - 3 * t5, f2 = 0.5 * t3 - t4 + 0.5 * t5;
      pts.push([0, 1, 2].map(c => e0 * p[c] + e1 * m[c] + e2 * h[c] + f0 * q[c] + f1 * n[c] + f2 * g[c]).concat(roll(t))); } };
    const slope = 4 * H / D, len = Math.hypot(1, slope), up = [cx / len, slope / len, cz / len], dn = [cx / len, -slope / len, cz / len], d1 = Math.hypot(B[0] - a[0], B[1] - a[1], B[2] - a[2]) * 0.98;
    const kap = 8 * H / (D * D) / len ** 3, sag = [cx * slope / len, -1 / len, cz * slope / len], hx = Math.cos(this.gyaw), hz = -Math.sin(this.gyaw);          // arch curvature at the clouds, and the turn it is in now
    join(a, dir.map(x => x * d1), [-hx * this.ky * d1 * d1, 0, -hz * this.ky * d1 * d1], B, up.map(x => x * d1), sag.map(x => x * kap * d1 * d1), Math.ceil(d1 / DS), t => this.get(k0, 3) * (1 - smooth(0, 1, t)) - 0.30 * smooth(0, 1, t));
    const n = Math.ceil(D * 1.32 / DS); for (let i = 1; i <= n; i++) { const w = i / n, s = Math.sin(Math.PI * w); pts.push([B[0] + cx * D * w - cz * s * 46, 4 * H * w * (1 - w), B[2] + cz * D * w + cx * s * 46, -0.30 + 0.34 * smooth(0.1, 0.52, w) + 0.95 * smooth(0.50, 1.06, w)]); }
    const X = [E[0] + cx * 620, DEEP - 90, E[2] + cz * 620]; join(E, dn.map(x => x * 800), [-cx * slope / len, -1 / len, -cz * slope / len].map(x => x * kap * 640000), X, [cx * 800, 0, cz * 800], [0, 0, 0], 200, t => 0.98 * (1 - smooth(0.08, 1, t)));
    for (let i = 1; i < 60; i++) pts.push([X[0] + cx * DS * i, X[1], X[2] + cz * DS * i, 0]);
    // relax the joins, then lay it down at equal spacing
    const src = [[...b, this.get(k0 - 1, 3)], [...a, this.get(k0, 3)], ...pts], M = src.length; let u = new Float64Array(M * 4), w2 = new Float64Array(M * 4); for (let i = 0; i < M; i++) for (let c = 0; c < 4; c++) u[i * 4 + c] = src[i][c];
    w2.set(u); for (let r = 0; r < 70; r++) { for (let i = 2; i < M - 2; i++) { const f = 0.5 * Math.min(1, (i - 1) / 14); for (let o = i * 4, e = o + 4; o < e; o++) w2[o] = u[o] + f * ((u[o - 4] + u[o + 4]) / 2 - u[o]); } const h = u; u = w2; w2 = h; }
    const cur = src.map((_, i) => Array.from(u.subarray(i * 4, i * 4 + 4)));
    let k = k0, acc = 0, prev = cur[1]; for (let i = 2; i < cur.length; i++) { let p = cur[i], g = Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]); while (acc + g >= DS) { const t = (DS - acc) / g; prev = prev.map((v, c) => v + (p[c] - v) * t); this.put(++k, ...prev); g = Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]); acc = 0; } acc += g; prev = p; }
    this.last = k; this.mode = 'breach'; this.planEnd = k * DS; this.breaches++; this.kp = 0; this.ky = 0;
  }
  step(dt) {
    const f = this.ctx.flight; if (f) { this.pp.copy(f.pos); this.pyaw = f.yaw || 0; this.pspeed = f.speed || 62; }
    this.t += dt; let want;
    // Before a later breach it starts its run from behind the player again. It only moves there while all of it is deep and out of sight.
    const nb = this.nextBreach(); if (nb < 17.2 && nb > 14 && this.breaches && this.mode === 'cruise' && this.staged !== this.breaches && this.hidden(-190)) { this.staged = this.breaches; const y = this.pyaw, sx = -Math.sin(y), cz = -Math.cos(y); this.layStraight(this.pp.x + sx * START.back + Math.cos(y) * START.side, START.y - 60, this.pp.z + cz * START.back - Math.sin(y) * START.side, y); this.speed = START.speed; this.accel = 0; this.fresh = true; }
    if (this.mode === 'breach') {
      let m = 0, w = 0; for (let i = 0; i < 62; i += 4) { const q = i < 36 ? 1 : 0.4; m += q * Math.max(this.pos[i * 3 + 1], -120); w += q; } m = m / w + 120;
      want = Math.sqrt(Math.max(ARCH.v0 * ARCH.v0 - 2 * ARCH.g * 1.25 * m, 60 * 60));
      if (this.S > this.planEnd - 120) { this.mode = 'cruise'; const k = this.last, x = this.get(k, 0) - this.get(k - 2, 0), y = this.get(k, 1) - this.get(k - 2, 1), z = this.get(k, 2) - this.get(k - 2, 2); this.gyaw = Math.atan2(-x, -z); this.gpitch = Math.atan2(y, Math.hypot(x, z)); }
    } else {
      const sy = Math.sin(this.pyaw), cy = Math.cos(this.pyaw), o = this.q; this.at(this.S, o); const ahead = -(o[0] - this.pp.x) * sy - (o[2] - this.pp.z) * cy;
      want = clamp(this.pspeed + (AHEAD - ahead) * 0.24, 46, 136); if (this.nextBreach() < 3) want = Math.max(want, 104);
    }
    const aw = clamp((want - this.speed) * 0.9, -13, 18); this.accel += clamp(aw - this.accel, -22 * dt, 22 * dt); this.speed += this.accel * dt;       // heavy: even its acceleration builds up slowly
    this.S += this.speed * dt; this.wave += (0.22 + this.speed * 0.0042) * dt; this.extend(); this.write(dt);
  }
  // Wave offsets for a body station s (may run past 1 for the tail fin).
  sway(s) { const g = clamp((s - 0.07) / 0.93, 0, 1.25), A = 33 * Math.pow(g, 1.45), ph = this.wave - s * TAU * 1.12; return [A * Math.sin(ph), A * 0.34 * Math.sin(ph * 0.83 + 1.7)]; }
  point(s, out, k) {
    const q = this.q; this.at(this.S - s * L, q); let tx = q[4], ty = q[5], tz = q[6]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    let hx = -tz, hz = tx; const hl = Math.hypot(hx, hz) || 1; hx /= hl; hz /= hl;                                                // level right-hand vector: tangent x up
    const ux = -hz * ty, uy = hz * tx - hx * tz, uz = hx * ty, w = this.sway(s);                                                 // right x tangent
    out[k] = q[0] + hx * w[0] + ux * w[1]; out[k + 1] = q[1] + uy * w[1]; out[k + 2] = q[2] + hz * w[0] + uz * w[1]; return q[3];
  }
  frame(tx, ty, tz, roll, o) { let hx = -tz, hz = tx; const hl = Math.hypot(hx, hz) || 1; hx /= hl; hz /= hl; const ux = -hz * ty, uy = hz * tx - hx * tz, uz = hx * ty, c = Math.cos(roll), s = Math.sin(roll); o[0] = ux * c + hx * s; o[1] = uy * c; o[2] = uz * c + hz * s; }
  write(dt) {
    const N = SPINE_N, p = this.pos, old = this.old, rolls = this.rolls ||= new Float64Array(N), u = this.u ||= [0, 0, 0], tmp = this.tmp ||= new Float64Array((EXT_N + 2) * 3), er = this.er ||= new Float64Array(EXT_N + 2);
    old.set(p); for (let i = 0; i < N; i++) rolls[i] = this.point(i / (N - 1), p, i * 3);
    const still = this.fresh || !dt; this.fresh = false;
    for (let i = 0; i < N; i++) {
      const a = Math.max(i - 1, 0) * 3, b = Math.min(i + 1, N - 1) * 3, o = i * 3; let tx = p[a] - p[b], ty = p[a + 1] - p[b + 1], tz = p[a + 2] - p[b + 2]; const l = Math.hypot(tx, ty, tz); tx /= l; ty /= l; tz /= l; this.frame(tx, ty, tz, rolls[i], u);
      const v = this.speed; this.spine.set(i, p[o], p[o + 1], p[o + 2], 1, tx, ty, tz, l / (SP * (b - a) / 3), u[0], u[1], u[2], still ? tx * v : (p[o] - old[o]) / dt, still ? ty * v : (p[o + 1] - old[o + 1]) / dt, still ? tz * v : (p[o + 2] - old[o + 2]) / dt);
    }
    for (let i = 0; i < EXT_N + 2; i++) er[i] = this.point(1 + (i - 1) * EXT_D / L, tmp, i * 3);
    for (let i = 0; i < EXT_N; i++) { const o = (i + 1) * 3; let tx = tmp[o - 3] - tmp[o + 3], ty = tmp[o - 2] - tmp[o + 4], tz = tmp[o - 1] - tmp[o + 5]; const l = Math.hypot(tx, ty, tz); this.frame(tx / l, ty / l, tz / l, er[i + 1], u); const e = this.ext, k = i * 8; e[k] = tmp[o]; e[k + 1] = tmp[o + 1]; e[k + 2] = tmp[o + 2]; e[k + 4] = u[0]; e[k + 5] = u[1]; e[k + 6] = u[2]; }
    this.spine.commit();
  }
}
