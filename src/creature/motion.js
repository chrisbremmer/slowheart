// How it moves. The head lays down one smooth path and the whole mile of body runs along it, so nothing slides, pinches or
// jumps, and all of it passes through one hole in the clouds. On top of the path: a slow swimming wave that is almost
// nothing at the head and large in the tail, and an arch that sinks under its own weight while it hangs in the air, so the
// tail crests lower than the head did. Fins are chains whose joints each follow the one before, a little late.
// All state is plain numbers: the same steps always give the same result.
import * as THREE from 'three';
import { SPINE_N, BODY_LENGTH } from '../core/shared.js';
import { profile } from './shape.js';
import { Stage, PLACES, STEP, STEPS, WAYS } from './stage.js';

const Q = globalThis.TUNE = JSON.parse(globalThis.process?.env?.TUNE || '{}'); const tq = (n, d) => Q[n] ?? d;
const N = SPINE_N, L = BODY_LENGTH, SEG = L / (N - 1), DS = 4, PN = 4096, PM = PN - 1; // path points every 4 m, 16 km of them
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const smooth = x => { x = clamp(x, 0, 1); return x * x * x * (x * (x * 6 - 15) + 10); };
const mix = (a, b, t) => a + (b - a) * t;
// Rolling average whose reach may change from place to place; reach 1 leaves a point alone. Past the end it repeats the last value.
function blur(v, reach) {
  const n = v.length, out = new Float64Array(n);
  for (let i = 0; i < n; i++) { const h = reach(i), r = Math.min(Math.floor(h), i), q = 1 / (h * h); let a = v[i], w = 1; for (let j = 1; j <= r; j++) { let g = 1 - j * j * q; g *= g * g; a += g * (v[i - j] + v[i + j < n ? i + j : n - 1]); w += 2 * g; } out[i] = a / w; }
  return out;
}
const wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

export const FIN_NODES = 10;                               // joints in each fin chain
// Pectorals, pelvics, tail flukes. theta: root on the right side. fold, open, wide: angle between spar and straight back when
// shut, hanging in the air and spread for the dive. droop: how far it hangs in each. bow: bend along the whole length, back and down. tau: delay per joint.
export const FINS = [
  { s: 0.178, theta: 1.98, len: 232, fold: 0.34, open: 0.66, wide: 0.86, droop: [0.55, 0.80, 0.98], bow: [0.40, 0.30], beat: 0.13, tau: 0.17 },
  { s: 0.560, theta: 2.02, len: 84, fold: 0.30, open: 0.62, wide: 0.44, droop: [0.40, 0.70, 0.90], bow: [0.55, 0.32], beat: 0.13, tau: 0.12 },
  { s: 0.972, theta: 1.571, len: 160, fold: 0.42, open: 0.88, wide: 0.88, droop: [0.00, -0.04, -0.04], bow: [0.44, 0.14], beat: 0.24, tau: 0.075 },
];
const NF = FINS.length * 2, WIDE = FINS.filter((_, i) => i !== 1).map(F => ({ i: Math.round(F.s * 40), out: F.len * Math.sin(F.open) * Math.cos(F.droop[1]), down: F.len * Math.sin(F.open) * Math.sin(F.droop[1]), back: F.len * Math.cos(F.open), r: F.len > 200 ? 34 : 52 })); // about where the great fins stand in the air: out, down, back, and half a chord round that

// The staging in the player's frame at the moment of the call: r right, f forward, y up. The leap crosses the view from left to
// right some 800 m ahead, as near as the whole arch still fits the picture, while the player flies in under it. It may be laid mirrored.
const LAUNCH = Q.launch ?? { r: -535, f: 556, y: -170 }, SLANT = tq('slant', -0.1), DRIFT = tq('drift', 120); // it draws in at a slant, sideways by so much over the last seconds
const ARCH = Q.arch ?? [[-524, 711, 0], [-536, 845, 150], [-512, 1053, 262], [-437, 1323, 308], [-354, 1616, 278], [-270, 1878, 165], [-166, 2082, 0], [-21, 2254, -160], [164, 2407, -290], [408, 2573, -358], [692, 2760, -362]]; // right, forward, up of a player who flies straight on. It comes out crossing the view and curls away from the player as it falls, so that neither part ever hangs in the plane they look along. Much nearer, and the arch no longer fits the picture
// The same arch bent round toward the side the player is on, for one who does not get away: 0 as it is, 4 a circle of 900 m round them.
const ARCHES = [0, 1, 2, 3, 4].map(k => { let [r, f] = ARCH[0], d = 0; return ARCH.map((p, i) => { if (i) { const x = p[0] - ARCH[i - 1][0], y = p[1] - ARCH[i - 1][1], l = Math.hypot(x, y), a = k / 4 / tq('rr', 900) * Math.min(d + l / 2, 1900); d += l; r += x * Math.cos(a) + y * Math.sin(a); f += y * Math.cos(a) - x * Math.sin(a); } return [r, f, p[2]]; }); });
const LEAN = [[0, 0, 0], [0, 0, 60], [0, 0, 130], [80, 0, 0], [-80, 0, 0], [0, 100, 0], [0, -100, 0], [170, 0, 40], [-170, 0, 40], [0, 170, 40], [0, -170, 40], [130, 0, 130], [-130, 0, 130], [0, 130, 130], [0, -130, 130], [220, 0, -120], [-220, 0, -120], [220, 0, 200], [-220, 0, 200]]; // ways to drift off the player: right, forward, up
const I_TOP = 3, I_IN = 6, WINDUP_T = tq('wt', 4.6), SAG = tq('sag', 88), SLIDE = 40;
const IN = Math.atan2(ARCH[1][0] - ARCH[0][0], ARCH[1][1] - ARCH[0][1]), RUN = 335; // a leap laid from scratch: the way it comes at the hole, and from how far
const K0 = Math.PI * 2 / 1050, K1 = Math.PI * 2 / 760, SLIP = 28; // swimming wave: a kilometre long at the head, 760 m at the tail, running back a little faster than the body runs forward
const GIRTH = Array.from({ length: 41 }, (_, i) => Math.max(...profile(i / 40 * L).slice(0, 3))), RIB_H = b => 38 * smooth((b - 0.42) / 0.12) * (1 - smooth((b - 0.9) / 0.08)), SAFE = 64; // for the clearance check, metres
const TK = 67, TB = 41, RIBS = GIRTH.map((_, i) => RIB_H(i / 40)), SWAY = GIRTH.map((_, i) => 40 * (i / 40) ** 1.7), REACH = [0.35, 0.7, 1]; // the table: moments, places along the body; the ribbon's height, how far it may swim off its path, and three places along a fin
const CURLS = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2].map(k => k / 1000 * tq('ck', 1)); // bends to try in the air, per metre
const NOW = 24; // path steps before the surface from which there is no turning back
const FINE = 0.86, GOOD = 0.70, KEEP = 0.45, GIVE = 0.2; // what a leap must be worth to be laid early, to be laid when it is time, and to be kept. Every second after the call both give way by so much: a player who goes on turning sees a fair leap now better than a fine one later
const along = s => L * (K0 * s + (K1 - K0) * s * s * s / 3);

export class Motion {
  constructor(spine, ctx) {
    this.spine = spine; this.ctx = ctx; const f = n => new Float64Array(n);
    // path: position, up direction, how much it hangs in the air, when the nose passed
    this.px = f(PN); this.py = f(PN); this.pz = f(PN); this.ux = f(PN); this.uy = f(PN); this.uz = f(PN); this.pw = f(PN); this.pt = f(PN);
    this.X = f(N * 3); this.Xp = f(N * 3); this.V = f(N * 3); this.T = f(N * 3); this.Up = f(N * 3); this.R = f(N * 3); this.st = f(N); this.dry = f(N);
    this.fd = f(NF * FIN_NODES * 3); this.fc = f(NF * FIN_NODES * 3); this.rib = f(N * 6); this.opens = f(FINS.length); this.q = f(16);
    // rows 0..1 ribbon lean (mid, tip) + dryness; rows 2.. two per fin (right, left): joint position, chord direction
    this.W = N; this.HX = 2 + NF * 2; this.extra = new Float32Array(this.W * this.HX * 4);
    this.tex = new THREE.DataTexture(this.extra, this.W, this.HX, THREE.RGBAFormat, THREE.FloatType); this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter;
    this.stage = new Stage(ctx, ARCH, I_IN); this.reset();
  }

  reset() {
    this.t = 0; this.phase = 4.3; this.phase2 = 1.2; this.speed = 84; this.acc = 0; this.arch = null; this.windup = false; this.pending = null; this.sink = 0; this.vsink = 0; this.asink = 0; this.breath = 0; this.turn = 0; this.yaw0 = undefined; this.look = 0; this.mean = undefined; this.lean = this.off = 0; this.late = 0; this.called = false; this.give = [0, 0, 0]; this.vgive = [0, 0, 0]; this.agive = [0, 0, 0]; this.want = [0, 0, 0]; this.ask = 0; this.rest = 0; this.bent = 0; this.tries = 0; this.pause = 0; this.whirl = 0; this.jury = null;
    this.yawS = undefined; // taken from the player on the first step: the flight may reset after us
    // Start deep under the player's left, moving with them.
    this.stretch(LAUNCH.r + 160, -372, -(LAUNCH.f - 308), 0); this.settle();
  }
  put(k, x, y, z, ux, uy, uz, air, time) { k &= PM; this.px[k] = x; this.py[k] = y; this.pz[k] = z; this.ux[k] = ux; this.uy[k] = uy; this.uz[k] = uz; this.pw[k] = air; this.pt[k] = time; }

  // ---- the path ahead ----
  // Time until the director will call for a breach. Knowing it lets the creature gather itself; without it everything still works.
  timeToBreach() { const d = this.ctx?.director; return d && Number.isFinite(d.next) ? Math.max(0, d.next - this.ctx.time) : 40; }
  player() { const f = this.ctx?.flight; return f && f.pos ? f : this._none ||= { pos: { x: 0, y: 95, z: 0 }, yaw: 0, speed: 62 }; }
  // A weaving pilot has one course and many headings: plan on the course.
  course() { const y = this.player().yaw || 0; return this.yawS === undefined ? y : this.yawS + 0.35 * wrap(y - this.yawS); }
  station(tb, out) {
    const p = this.player(), yaw = this.course(), sn = Math.sin(yaw), cs = Math.cos(yaw), x = clamp((4 - tb) / 4, 0, 1);
    const run = 4 * ((1 - x * x * x) - (1 - x * x * x * x) / 2), t = Math.min(tb, 30), f = LAUNCH.f - 55 - 22 * t - 28 * run, r = LAUNCH.r - DRIFT * smooth((t + 3) / 15) + DRIFT * 0.058 + 260 * smooth((t - 12) / 14);
    out.x = p.pos.x - sn * f + cs * r; out.z = p.pos.z - cs * f - sn * r; out.yaw = yaw - SLANT * (1 - smooth((t - 3) / 9)); out.y = mix(tq('cy', -120), -350, smooth((tb - 8) / 9)); return out;
  }
  cruise(tb) {
    const c = this.cur, st = this.station(tb, this._st ||= {}), dx = st.x - c.x, dz = st.z - c.z, cy = this.course(), lat = dx * Math.cos(cy) - dz * Math.sin(cy);
    const yawT = st.yaw - clamp(lat * 0.0022, -0.6, 0.6) + 0.07 * Math.sin(this.kEnd * DS * 0.0041), pitT = clamp((st.y - c.y) * 0.0062, -0.38, 0.38);
    const flee = this.pending ? 1 : 0, kyT = clamp(wrap(yawT - c.yaw) / 230, -1 / 480, 1 / 480), kpT = clamp((pitT - (flee && c.y > -260 ? 0.4 : 0) - c.pitch) / 170, flee ? -1 / 190 : -1 / 460, 1 / 460), rate = DS / (flee ? 26000 : 90000);
    c.ky += clamp(kyT - c.ky, -rate, rate); c.kp += clamp(kpT - c.kp, -rate, rate); c.yaw += c.ky * DS; c.pitch += c.kp * DS;
    const cp = Math.cos(c.pitch), tx = -Math.sin(c.yaw) * cp, ty = Math.sin(c.pitch), tz = -Math.cos(c.yaw) * cp; c.x += tx * DS; c.y += ty * DS; c.z += tz * DS;
    // upright, leaning a little into its turns
    const roll = clamp(-c.ky * 130, -0.35, 0.35), h = Math.hypot(tx, tz), rx = -tz / h, rz = tx / h, vx = -rz * ty, vy = rz * tx - rx * tz, vz = rx * ty, a = Math.cos(roll), b = Math.sin(roll); let ux = vx * a + rx * b, uy = vy * a, uz = vz * a + rz * b;
    const k = this.kEnd & PM, w = 0.03; ux = mix(this.ux[k], ux, w); uy = mix(this.uy[k], uy, w); uz = mix(this.uz[k], uz, w); const l = 1 / Math.hypot(ux, uy, uz);
    this.kEnd++; this.put(this.kEnd, c.x, c.y, c.z, ux * l, uy * l, uz * l, 0, 1e9);
  }

  // A smooth curve through way points, starting just ahead of the nose with the direction it has. Even steps of DS.
  curve(points) {
    const k0 = Math.floor(this.h) + 3, a = k0 & PM, b = (k0 - 1) & PM, e = (k0 - 2) & PM, S = [this.px[a], this.py[a], this.pz[a]], t = [this.px, this.py, this.pz].map(v => 1.5 * v[a] - 2 * v[b] + 0.5 * v[e]), tl = Math.hypot(...t); // its direction there, bend included
    const P = [S, ...points], n = P.length, u = [0]; for (let i = 1; i < n; i++) u.push(u[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]) * 1.015);
    // C2 cubic spline: solve for the tangents, given at the start, straight at the end
    const al = [0], be = [t.map(v => v / tl)], D = [];
    for (let i = 1; i < n; i++) {
      const h0 = u[i] - u[i - 1]; if (i === n - 1) { const w = 1 / (2 - al[i - 1]); be.push([0, 1, 2].map(c => (3 * (P[i][c] - P[i - 1][c]) / h0 - be[i - 1][c]) * w)); al.push(0); break; }
      const h1 = u[i + 1] - u[i], A = 1 / h0, C = 1 / h1, w = 1 / (2 * (A + C) - A * al[i - 1]); al.push(C * w); be.push([0, 1, 2].map(c => (3 * ((P[i][c] - P[i - 1][c]) / (h0 * h0) + (P[i + 1][c] - P[i][c]) / (h1 * h1)) - A * be[i - 1][c]) * w));
    }
    D[n - 1] = be[n - 1]; for (let i = n - 2; i >= 0; i--) D[i] = i ? [0, 1, 2].map(c => be[i][c] - al[i] * D[i + 1][c]) : be[0];
    const X = [S[0]], Y = [S[1]], Z = [S[2]], marks = []; let lx = S[0], ly = S[1], lz = S[2], ox = lx, oy = ly, oz = lz, dp = 0;
    for (let i = 0; i < n - 1; i++) {
      const h = u[i + 1] - u[i], m = Math.ceil(h), A = P[i], B = P[i + 1], E = D[i], F = D[i + 1];
      for (let j = 1; j <= m; j++) {
        const t = j / m, t2 = t * t, t3 = t2 * t, a0 = 2 * t3 - 3 * t2 + 1, a1 = (t3 - 2 * t2 + t) * h, b0 = 1 - a0, b1 = (t3 - t2) * h, x = a0 * A[0] + a1 * E[0] + b0 * B[0] + b1 * F[0], y = a0 * A[1] + a1 * E[1] + b0 * B[1] + b1 * F[1], z = a0 * A[2] + a1 * E[2] + b0 * B[2] + b1 * F[2], d = Math.sqrt((x - lx) * (x - lx) + (y - ly) * (y - ly) + (z - lz) * (z - lz));
        // The even step ends between this sample and the last one: find it there, not on the long chord, which would leave a fine zigzag.
        if (d >= DS) { const q = d > dp ? (DS - dp) / (d - dp) : 1; X.push(lx = ox + (x - ox) * q); Y.push(ly = oy + (y - oy) * q); Z.push(lz = oz + (z - oz) * q); dp = Math.sqrt((x - lx) * (x - lx) + (y - ly) * (y - ly) + (z - lz) * (z - lz)); } else dp = d;
        ox = x; oy = y; oz = z;
      }
      marks.push(X.length - 1);
    }
    return { k0, X, Y, Z, marks };
  }
  // Round the curve off so its bend changes slowly, and leave the join with the bend it arrived with.
  soften(c) {
    const { k0 } = c, n = c.X.length, J = clamp(c.E - k0, 110, 180), reach = i => 1 + 27 * smooth(Math.min(i, n - 1 - i) / 190); for (const [key, old] of [['X', this.px], ['Y', this.py], ['Z', this.pz]]) {
      let v = c[key]; const g = j => old[(k0 + j) & PM], dk = (g(0) - 2 * g(-2) + g(-4)) / 4 - (v[5] - 2 * v[3] + v[1]) / 4; for (let i = 1; i < J && i < n; i++) v[i] += 0.5 * dk * i * i * (1 - i / J) ** 3;
      v = blur(blur(blur(v, reach), reach), reach);
      c[key] = v;
    }
    return c;
  }

  // Look ahead for the player as they fly now: their real heading and turn, not the steadied course the slow cruise follows.
  foresee() { const p = this.player(), yaw = p.heading ?? p.yaw ?? 0; this.stage.foresee(p.pos, p.speed || 62, yaw, p.rate ?? this.turn, this.mean ?? yaw, smooth((this.off - 1.5 * Math.abs(this.lean) - 0.03) / 0.1), this.dizzy()); }
  dizzy() { return Q.nodizzy ? 0 : smooth((Math.abs(this.whirl) - 2.8) / 1.5); } // has gone round and round
  // A place for the leap: o is one of PLACES, call the seconds until the moment the staging is written for, two before the nose is out.
  place(o, call, round = 0) {
    const g = this.stage, a = g.when(call, this._a ||= {}), b = g.when(call + 2, this._b ||= {}), x = a.x, z = a.z, yaw = b.yaw + o.turn, c = g.when(call + 13, this._b), run = -Math.sin(yaw) * (c.x - x) - Math.cos(yaw) * (c.z - z), rnd = Q.rd ?? round;
    return { x, z, yaw, o, turn: o.turn, round: rnd, arch: ARCHES[rnd], side: o.side, dr: o.dr, df: o.df + clamp(run - 62 * 13, -260, 520), lift: 1 + clamp((g.y - 130) * 1.05, 0, 560) / ARCH[I_TOP][2] };
  }
  // The curve of a leap at that place, from where the nose is now, and how clear it keeps of every future of the player.
  draft(q, call) {
    const sn = Math.sin(q.yaw), cs = Math.cos(q.yaw), i = (Math.floor(this.h) + 3) & PM, dx = this.px[i] - q.x, dz = this.pz[i] - q.z, f0 = -sn * dx - cs * dz, r0 = (cs * dx - sn * dz) * q.side, y0 = this.py[i], F = q.df;
    const arch = q.arch.map((p, j) => [p[0] + q.dr, p[1] + F * Math.min(1, 0.5 + j * 0.25), p[2] > 0 ? p[2] * q.lift : p[2]]);
    // Down first, then up in one wide sweep: the wider, the straighter the neck comes out of the cloud. From deep down there is no need to dive.
    const up0 = clamp((this.py[i] - this.py[(i - 1) & PM]) / DS, -0.3, 0.43), p0 = Math.asin(up0), a1 = tq('a1', 0.87), run = arch[0][1] - f0, way = Math.hypot(run, arch[0][0] - r0), sag = th => way * (2 * Math.cos(th) - Math.cos(p0) - Math.cos(a1)) / (2 * Math.sin(th) + Math.sin(p0) + Math.sin(a1)) + y0, legs = [];
    if (sag(0) > 0 && !Q.nodip) { let lo = Math.max(0, -p0), hi = 0.75; for (let n = 0; n < 24; n++) { const m = (lo + hi) / 2; if (sag(m) > 0) lo = m; else hi = m; } const th = lo, R = way / (2 * Math.sin(th) + Math.sin(p0) + Math.sin(a1)), x1 = R * (Math.sin(th) + Math.sin(p0)), y1 = y0 + R * (Math.cos(th) - Math.cos(p0)), x2 = x1 + R * Math.sin(th), y2 = y1 - R * (1 - Math.cos(th)); this.dbgR = R; // two arcs of one radius
      if (x1 > 60) legs.push([x1, y1]); legs.push([x2, y2], [x2 + R * Math.sin(a1 * 0.55), y2 + R * (1 - Math.cos(a1 * 0.55))]); }
    else { const glide = Math.max(0, way - 420), ys = clamp(y0 + up0 * glide * 0.4, -350, -95), a0 = p0 * (1 - smooth(glide / 260)), R = -ys / (Math.cos(a0) - Math.cos(a1)), w = Math.min(R * (Math.sin(a1) - Math.sin(a0)), way * 0.8), am = (a0 + a1) / 2; this.dbgR = R; legs.push([way - w, ys], [way - w + w * (Math.sin(am) - Math.sin(a0)) / (Math.sin(a1) - Math.sin(a0)), ys * (1 - (Math.cos(a0) - Math.cos(am)) / (Math.cos(a0) - Math.cos(a1)))]); }
    const j = (i - 1) & PM, vx = this.px[i] - this.px[j], vz = this.pz[i] - this.pz[j], m0 = clamp((cs * vx - sn * vz) * q.side / Math.max(1e-3, -sn * vx - cs * vz), -1.2, 1.2) * run, m1 = (arch[1][0] - arch[0][0]) / (arch[1][1] - arch[0][1]) * run, // sideways it goes on the way it is going, and arrives the way it leaves the cloud
      at = (d, y) => { const u = clamp(d / way, 0, 1), v = 1 - u; return [r0 * v * v * (1 + 2 * u) + m0 * u * v * v + arch[0][0] * u * u * (3 - 2 * u) - m1 * u * u * v, f0 + u * run, y]; }, pts = [...legs.map(l => at(...l)), ...arch], n0 = legs.length;
    const c = this.curve(pts.map(([r, f, y]) => [q.x - sn * f + cs * r * q.side, y, q.z - cs * f - sn * r * q.side])); c.E = c.k0 + c.marks[n0]; c.A = c.k0 + c.marks[n0 + I_TOP]; c.D = c.k0 + c.marks[n0 + I_IN]; c.side = q.side; c.dx = cs * 0.62 * q.side - sn * 0.78; c.dz = -sn * 0.62 * q.side - cs * 0.78;
    c.place = q; c.clear = this.clearance(c); return c;
  }
  take(c) { this.jury = null; this.bent = -c.place.side * c.place.round / 4 / tq('rr', 900); this.lay(this.soften(c)); this.arch = { E: c.E, A: c.A, D: c.D, dx: c.dx, dz: c.dz, clear: c.clear, place: c.place }; this.why = [Math.round(c.clear), c.place.side, Math.round(c.place.df), Math.round(c.place.dr)]; }
  // Seconds until the nose of the leap already laid is out.
  toBurst() { return Math.max(0, (this.arch.E - this.h) * DS / Math.max(this.speed, 90)); }
  // How much less it asks for by now.
  less() { return GIVE * Math.max(0, this.late - 0.3); }
  // Will the player still see the leap already laid, and does it still keep clear of them?
  holds() { if (this.late > 9) return true; this.foresee(); return (this.stage.worth(this.arch.place, this.toBurst()) > KEEP - this.less()) && this.passes(); } // by the likeliest future alone: the others are 15 s of guessing, and giving up costs the player 5 s of waiting
  // Would the leap already laid keep clear for the next 12 seconds, or 7 when it is all but out, leaning off the player if it must? What comes later it can still lean away from.
  passes() { const a = this.arch, till = this.toBurst() < 2 ? 14 : 24, sn = Math.sin(a.place.yaw), cs = Math.cos(a.place.yaw), c = this._c ||= {}; c.k0 = 0; c.X = null; c.E = a.E; c.A = a.A; c.D = a.D; c.dx = a.dx; c.dz = a.dz; this.table(c, till); for (const [r, f, y] of LEAN) if (this.room(1, cs * r - sn * f, y, -sn * r - cs * f, till) > (till < 20 ? 15 : 35)) return true; return false; }
  // ---- choosing a leap ----
  // First every place is judged by what a player would see of it, a few in each step. Then the best are laid out in full, one in each step, and the
  // one that keeps clear and makes the best picture wins. from: null to bend on from where the nose is, else it may start anywhere out of sight.
  convene(kind, call, least, clear) { this.foresee(); this.jury = { kind, moved: kind === 'moved', call, least, clear, n: 0, list: [], k: 0, best: null, top: -1e9 }; }
  deliberate() {
    const J = this.jury, all = PLACES.length * (J.moved ? 1 : 2);
    if (J.n < all) { for (let i = 0; i < 6 && J.n < all; J.n++) { const q = J.moved ? this.place(PLACES[J.n], J.call) : this.reach(PLACES[J.n >> 1], J.call, J.n & 1); if (!q) continue; i++; const v = this.stage.worth(q, J.moved ? J.call + 2 : Math.max(J.call + 2, 1)) - (J.moved ? 0.05 * Math.abs(q.turn) + (q.o.df ? 0.03 : 0) : 0) + (J.moved || q.turn || q.o.df || J.n & 1 ? 0 : 0.05); if (v >= J.least) J.list.push([v, q]); } if (J.n >= all) { J.list.sort((a, b) => b[0] - a[0]); J.list.length = Math.min(J.list.length, tq('jn', 5)); } return undefined; }
    if (J.k < J.list.length) { const [v, q] = J.list[J.k++]; this.foresee(); const c = this.paper(q, J); if (c) { const pic = this.picture(c), t = v + tq('jp', 1) * pic; if (t > J.top) { J.top = t; J.best = q; J.pic = pic; } if (globalThis.JURYLOG) console.log(this.ctx.time.toFixed(2), J.moved ? 'moved' : 'bend', JSON.stringify(q.o), 'worth', v.toFixed(2), 'pic', pic.toFixed(2), 'clear', c.clear.toFixed(0)); } return undefined; }
    this.jury = null; return J.best ? this.paper(J.best, J) : null;
  }
  // One leap laid out: null if it comes too near.
  paper(q, J) { if (J.moved && !this.start(q)) return null; const c = this.draft(q, J.call); return c.clear > J.clear || this.late > 9 ? c : null; }
  // A leap at that place that the nose can bend into from where it is, slid along to suit it in the second try; or null.
  reach(o, call, slid, round) {
    const q = this.place(o, call, round), i = (Math.floor(this.h) + 3) & PM, j = (i - 1) & PM, x = this.px[i], z = this.pz[i], way = Math.atan2(this.px[j] - x, this.pz[j] - z), sn = Math.sin(q.yaw), cs = Math.cos(q.yaw), dx = x - q.x, dz = z - q.z, f = -sn * dx - cs * dz - q.df * 0.4, r = (cs * dx - sn * dz) * q.side - q.dr; if (slid) q.df += clamp(f - LAUNCH.f + 200, -160, 160) * 2.5;
    const g = -sn * dx - cs * dz - q.df * 0.4; return g < LAUNCH.f - tq('gmin', 550) || g > LAUNCH.f - 60 || Math.abs(r - LAUNCH.r) > 60 + 0.45 * (LAUNCH.f - g) || Math.abs(wrap(way - q.yaw + q.side * SLANT)) > 0.6 ? null : q;
  }
  // Put the animal, out of sight, where the run-up to that leap begins. False if it would be seen there.
  start(q) {
    const sn = Math.sin(q.yaw), cs = Math.cos(q.yaw), r = (q.arch[0][0] + q.dr - RUN * Math.sin(IN)) * q.side, f = q.arch[0][1] + q.df * 0.5 - RUN * Math.cos(IN), x = q.x - sn * f + cs * r, z = q.z - cs * f - sn * r, yaw = q.yaw - q.side * IN, y = this.coveredAt(x, z, yaw, -264) ? -264 : -345;
    if (y < -300 && this.late < 9 && !this.coveredAt(x, z, yaw, y)) return false; this.relocate(x, z, yaw, y, 1.2); this.speed = 118; this.acc = 0; return true;
  }
  // Where every part of it will be, half a second apart: the path, and what the air does to it. All the questions below are answered from this.
  table(c, till = TK) {
    const T = this.tab ||= new Float32Array(TK * TB * 4), H = this.tabH ||= new Float64Array(TK), S = this.tabS ||= new Float64Array(TB), U = this.tabU ||= new Float64Array(TB), { px, py, pz } = this, n = c.X ? c.n ?? c.X.length : 0; let h = this.h, v = this.speed;
    for (let k = 0, o = 0; k < till; k++) {
      v += (this.pace(c, h) - v) * 0.4; h += v * STEP / DS; H[k] = h; const air = h > c.E - 60 && h - L / DS < c.D + 320; if (air) for (let i = 0; i < TB; i++) { const age = i / (TB - 1) * L / v; S[i] = 1 - Math.exp(-age * age / 95); U[i] = smooth(age / 11); }
      for (let i = 0; i < TB; i++, o += 4) {
        const q = h - i / (TB - 1) * L / DS, m = Math.round(q) - c.k0; let x, y, z; if (n && m >= 0) { const j = Math.min(m, n - 1); x = c.X[j]; y = c.Y ? c.Y[j] : py[(j + c.k0) & PM]; z = c.Z[j]; } else { const j = Math.round(q) & PM; x = px[j]; y = py[j]; z = pz[j]; }
        const w = air ? this.hang(c, q) * S[i] : 0; T[o] = x + c.dx * w * SLIDE; T[o + 1] = y - w * SAG; T[o + 2] = z + c.dz * w * SLIDE; T[o + 3] = air ? this.held(c, q) * U[i] : 0;
      }
    }
    this.tabK = till;
  }
  // How near any part of it (hide, ribbon, fins, flukes) comes to the player on any of their futures, at a slow and a fast glide, if it leans by so much.
  room(ways = WAYS, tx = 0, ty = 0, tz = 0, till = TK, from = null) {
    const g = this.stage, X = g.x, Z = g.z, H = g.a, py = g.y, T = this.tab; let best = 1e9;
    const near = (x, y, z, r, k) => { for (let w = 0, i = k; w < ways; w++, i += STEPS) { const s = Math.sin(H[i]) * k * STEP, c = Math.cos(H[i]) * k * STEP, a = x - X[i], b = z - Z[i], q = (y - py) * (y - py), R = best + r; for (let e = -4; e < 11; e += 14) { const u = a + s * e, v = b + c * e, d = u * u + q + v * v; if (d < R * R || R < 0) best = Math.min(best, Math.sqrt(d) - r); } } };
    for (let k = 1; k < till; k++) {
      const w1 = from ? smooth(k * STEP / 3.5) : 1, gx = from ? mix(from[0], tx, w1) : tx, gy = from ? mix(from[1], ty, w1) : ty, gz = from ? mix(from[2], tz, w1) : tz; let lx, ly, lz; // a lean takes seconds to come about
      for (let i = 0, o = (k - 1) * TB * 4; i < TB; i++, o += 4) {
        const b = i / (TB - 1), u = T[o + 3], x = T[o] + u * gx, y = T[o + 1] + u * gy, z = T[o + 2] + u * gz; near(x, y, z, GIRTH[i] + RIBS[i] * (py > y ? 1 : 0.8) + SWAY[i], k);
        for (const F of WIDE) if (i === F.i && i) { const m = 1 / Math.max(1e-3, Math.hypot(lx - x, lz - z)), rx = -(lz - z) * m, rz = (lx - x) * m; for (let sg = -1; sg < 2; sg += 2) for (let e = 0; e < 3; e++) { const q = REACH[e]; near(x + (rx * sg * F.out + (x - lx) * m * F.back) * q, y - q * F.down, z + (rz * sg * F.out + (z - lz) * m * F.back) * q, F.r, k); } }
        lx = x; ly = y; lz = z;
      }
    }
    return best;
  }
  clearance(c, ways = WAYS) { this.table(c); return this.room(ways); }
  // How good a film the leap in the table makes for the likeliest future, 0..1, a second at a time until the tail is under. The chase camera is
  // followed as it works: it looks at the head while that is up, then at the tail end and the hole; it walks round the glider, and opens its lens for
  // a wide animal. Good is the head from the side or coming, clear of its own body; an open curve that bends nowhere sharply; a dive at a slant, with
  // the flank or the back to the lens, not the throat; and all of it in the picture, large. Bad is a post, and a head that hangs straight down.
  picture(a, fade = 1e9) {
    const g = this.stage, T = this.tab, H = this.tabH, B = this._pb ||= new Float64Array(TB * 4), S = this._ps ||= new Float64Array(16); S.fill(0);
    for (let k = 1; k < TK; k += 2) {
      if (H[k] - L / DS > a.D - 10) break; const j = k + 1, by = g.a[j], gx = g.x[j], gz = g.z[j], gy = g.y, o = k * TB * 4, up = T[o + 5] > -10 && H[k] < a.D, late = clamp((H[k] - a.D) / 45, 0, 1), sb = Math.sin(by), cb = Math.cos(by); let qx = 0, qy = 0, qz = 0, sum = 0, edge = -1, m = 0;
      for (let i = 0; i < TB; i++) { // what the operator watches
        const q = o + i * 4, y = T[q + 1], b = i * 4; B[b] = 0; if (y < -60) continue; const x = T[q] - gx, z = T[q + 2] - gz, l = Math.hypot(x, y - gy, z) || 1, f = -(sb * x + cb * z) / l, u = i / (TB - 1), w = clamp((y + 90) / 90, 0, 1) * Math.exp(-l / 900) * clamp((f + 0.95) / 0.95, 0, 1) * mix(1, (0.15 + 2.2 * u * u) * clamp((f + 0.1) / 0.65, 0, 1), late);
        if (edge < 0) edge = q; m++; B[b] = w; B[b + 1] = Math.atan2(-x, -z); B[b + 2] = Math.asin((y - gy) / l); qx += x / l * w; qy += (y - gy) / l * w; qz += z / l * w; sum += w;
      }
      if (m < 3) continue; const add = (q, w) => { const x = T[q] - gx, y = T[q + 1] - gy, z = T[q + 2] - gz, l = w / (Math.hypot(x, y, z) || 1); qx += x * l; qy += y * l; qz += z * l; }; if (late) add(edge, 0.7 * late); const c = up ? 0.8 : 0, n = (1 - c) / (Math.hypot(qx, qy, qz) || 1); qx *= n; qy *= n; qz *= n; if (c) add(o + 4, c);
      const py = Math.atan2(-qx, -qz), pp = Math.atan2(qy, Math.hypot(qx, qz)), off = wrap(py - by); let far = 0; for (let i = 0; i < TB; i++) if (B[i * 4]) { const u = wrap(B[i * 4 + 1] - py) * 0.7, v = B[i * 4 + 2] - pp; far += B[i * 4] * (u * u + v * v); }
      const tv = Math.tan((63 + 17 * smooth((Math.sqrt(far / (sum || 1)) * 114.6 - 27) / 17)) * Math.PI / 360), walk = mix(0.7, 1.08, late), orbit = walk * Math.tanh(off * mix(0.66, 0.8, late) / walk), side = Math.atan(0.56 * 1.78 * tv), yaw = by + orbit + side * Math.tanh(0.87 * (off - orbit) / side), low = Math.atan(0.36 * tv), e = (pp + 0.32 - Math.atan(0.44 * tv) - low) / 0.05, pitch = -0.32 + clamp(low + 0.05 * (e > 30 ? e : Math.log(1 + Math.exp(e))), 0.09, Math.atan(0.6 * tv));
      const ex = gx + Math.sin(by + orbit) * 30, ey = gy + 10, ez = gz + Math.cos(by + orbit) * 30, sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch); let last = -9, from = 0, x0 = 9, x1 = -9, y0 = 9, y1 = -9, run = 0, post = 0, kink = 0, hid = 0, big = 0, all = 0, hx = 9, hy = 9, hd = 0, na = -1, nb = -1; m = 0;
      for (let i = 0; i < TB; i++) { // the picture: across, up, thickness, all in half heights of the frame
        const q = o + i * 4; if (T[q + 1] + GIRTH[i] * 0.4 < 0) { run = 0; continue; } all++; const x = T[q] - ex, y = T[q + 1] - ey, z = T[q + 2] - ez, h = -(sy * x + cy * z), f = h * cp + y * sp; if (f < 20) { run = 0; continue; } const u = (cy * x - sy * z) / f / tv, v = (y * cp - h * sp) / f / tv; if (Math.abs(u) > 1.8 || Math.abs(v) > 1.02) { run = 0; continue; }
        if (i !== last + 1) { from = m; run = 0; } const b = m * 4, r = GIRTH[i] / f / tv; B[b] = u; B[b + 1] = v; B[b + 2] = r; big = Math.max(big, r); if (i < 9) { if (na < 0) na = m; nb = m; } if (i === 1) { hx = u; hy = v; hd = f; } else if (i > 7 && hd && f < hd - 60) hid = Math.max(hid, clamp(1 - (Math.hypot(u - hx, v - hy) - r * 0.9) / 0.06, 0, 1));
        if (m > from) { const dx = Math.abs(u - B[b - 4]), dy = Math.abs(v - B[b - 3]); run = dx < 0.32 * dy ? run + dy : 0; post = Math.max(post, run); }
        if (m - from > 3) { const p = b - 8, d = b - 16, ax = B[p] - B[d], ay = B[p + 1] - B[d + 1], bx = u - B[p], bz = v - B[p + 1], la = Math.hypot(ax, ay), lb = Math.hypot(bx, bz); if (la > 0.02 && lb > 0.02) kink = Math.max(kink, clamp((3.4 - (la + lb) / 2 / Math.max(1e-3, Math.acos(clamp((ax * bx + ay * bz) / la / lb, -1, 1))) / B[p + 2]) / 1.6, 0, 1)); }
        last = i; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); m++;
      }
      const w = Math.exp(-k * STEP / fade); S[0] += w; S[1] += w * (m > 2 ? Math.min(1, (x1 - x0) / (0.8 * (y1 - y0) + 0.05)) : 0); S[2] += w * (1 - clamp((post - 0.4) / 0.6, 0, 1)); S[3] += w * (1 - kink); S[4] += w * m / Math.max(all, 1); S[5] += w * Math.min(1, big / 0.24); S[11] += w * (1 - clamp((Math.abs(off) - 0.45) / 0.75, 0, 1));
      if (T[o + 5] > 10 && H[k] < a.D + 12) { // the head
        const q = o + 8, x = T[o] - T[q], y = T[o + 1] - T[q + 1], z = T[o + 2] - T[q + 2], l = Math.hypot(x, y, z) || 1, sx = T[o + 4] - ex, sy = T[o + 5] - ey, sz = T[o + 6] - ez, d = (x * sx + y * sy + z * sz) / l / Math.hypot(sx, sy, sz); S[6] += w; S[7] += w * (d < 0 ? 1 : Math.min(1, Math.sqrt(1 - d * d) / 0.75)) * (hd ? 1 - hid : 0);
        if (y < -3) { S[8] += w; if (nb - na > 2) { const dx = Math.abs(B[na * 4] - B[nb * 4]), dy = B[nb * 4 + 1] - B[na * 4 + 1], r = Math.hypot(dx, dy); S[9] += w * (r < 0.03 ? 0 : dy < 0 ? 1 : 1 - clamp(1 - dx / r / 0.55, 0, 1)); } else S[9] += 0.6 * w;
          let u = 0; for (let i = 2; i < 9; i += 2) { const A = o + i * 4 - 4, C = A + 8, tx = T[A] - T[C], ty = T[A + 1] - T[C + 1], tz = T[A + 2] - T[C + 2], tl = 1 / (Math.hypot(tx, ty, tz) || 1), px = ex - T[A + 4], pz = ez - T[A + 6], pq = ey - T[A + 5], pl = 1 / Math.hypot(px, pq, pz), up = 1 / Math.sqrt(Math.max(1e-3, 1 - ty * ty * tl * tl)); u += (pq - (px * tx + pq * ty + pz * tz) * ty * tl * tl) * up * pl / 4; } S[10] += w * (1 - clamp((-u - 0.2) / 0.6, 0, 1)); }
      }
    }
    const of = (i, n, d) => S[n] > 0 ? S[i] / S[n] : d; const G = tq('pw', [0.07, 0.16, 0.16, 0.10, 0.12, 0.16, 0.10, 0.05, 0.08]); return G[0] * of(1, 0, 1) + G[1] * of(2, 0, 1) + G[2] * of(3, 0, 1) + G[3] * of(4, 0, 1) + G[4] * of(5, 0, 0.7) + G[5] * of(7, 6, 0.9) + G[6] * of(9, 8, 0.9) + G[7] * of(10, 8, 0.9) + G[8] * of(11, 0, 1);
  }
  // In the air its head may still curl aside. The way ahead of the nose keeps the length and height of every step and is only turned round the
  // upright, by an angle that grows from nothing: a bend of so much a metre, from a little ahead of the nose until it is back in the cloud.
  curled(bend) {
    const { px, pz } = this, a = this.arch, C = this._w ||= { X: new Float64Array(1100), Z: new Float64Array(1100), th: new Float64Array(1100), k0: 0, n: 0 }, k0 = C.k0 = Math.floor(this.h) + 4, n = C.n = Math.min(1099, this.kEnd - k0), { X, Z, th } = C; let x = X[0] = px[k0 & PM], z = Z[0] = pz[k0 & PM], t = th[0] = 0;
    for (let i = 1; i <= n; i++) { const p = (k0 + i - 1) & PM, q = (k0 + i) & PM, dx = px[q] - px[p], dz = pz[q] - pz[p]; t += bend * DS * smooth(i * DS / 260) * (1 - smooth((k0 + i - a.D) / 80)); const c = Math.cos(t), s = Math.sin(t); X[i] = x += c * dx + s * dz; Z[i] = z += c * dz - s * dx; th[i] = t; }
    return C;
  }
  curl(bend) {
    const C = this.curled(bend), { px, pz, ux, uy, uz } = this, { k0, n, X, Z, th } = C, q = this.cur; for (let i = 1; i <= n; i++) { const k = (k0 + i) & PM, c = Math.cos(th[i]), s = Math.sin(th[i]), x = ux[k], z = uz[k]; px[k] = X[i]; pz[k] = Z[i]; ux[k] = c * x + s * z; uz[k] = c * z - s * x; }
    q.x = X[n]; q.z = Z[n]; q.yaw += th[n]; this.bent += bend;
  }
  // Where to come down: every so often while the head is up, try a few curls and take the best for whoever is flying, if it is worth the change.
  swing(dt) {
    const a = this.arch; if (!a || this.h < a.E + tq('c0', 20) || this.h > a.D - tq('c1', 110)) { this.tries = 0; this.pause = 0; return; } if ((this.pause -= dt) > 0) return; const c = this._d ||= {}, n = this.tries++;
    if (!n) { this.foresee(); this._best = -1e9; this._with = 0; } const bend = CURLS[n]; if (Math.abs(this.bent + bend) > 1 / 700) { if (n === CURLS.length - 1) this.settleCurl(); return; }
    const C = this.curled(bend); c.E = a.E; c.A = a.A; c.D = a.D; c.dx = a.dx; c.dz = a.dz; c.k0 = C.k0; c.X = C.X; c.Z = C.Z; c.Y = null; c.n = C.n + 1; this.table(c); const g = this.give, room = Math.min(this.room(1, g[0], g[1], g[2]), 130), v = this.picture(a, tq('pt', 14)) - tq('rw', 0.003) * Math.max(0, tq('rn', 70) - room) - 0.05 * Math.min(1, Math.abs(bend) * 1000) - (bend ? tq('rb', 0.02) : 0); (this.dbg ||= []).push([bend, this.picture(a, tq('pt', 14)), room, v]);
    if (v > this._best) { this._best = v; this._with = bend; } if (n === CURLS.length - 1) this.settleCurl();
  }
  settleCurl() { if (globalThis.CURLOG) console.log(this.ctx.time.toFixed(2), 'curl', (this._with * 1000).toFixed(2), (this.dbg || []).map(d => `${(d[0] * 1000).toFixed(1)}: look ${(d[1] * 100).toFixed(0)} room ${d[2].toFixed(0)} = ${(d[3] * 100).toFixed(0)}`).join(' | ')); this.dbg = []; if (this._with) this.curl(this._with); this.tries = 0; this.pause = this._with ? 1.2 : 0.5; }
  // Seen from the glider, would what rises out of the cloud, or what goes back into it, stand there like a post? 0 no, 1 bolt upright.
  // The curve hangs in a plane; whoever flies along that plane sees it edge on. Judged from the likeliest future, a few seconds on.
  upright(c, gx, gy, gz) {
    const g = this.stage, v = this.pace(c, this.h), P = this._u ||= new Float64Array(18); let worst = 0;
    for (let e = 0; e < 2; e++) {
      const t = e ? 4.5 : 2.5, i = Math.round(t / STEP), h = this.h + v * t / DS, X = g.x[i] + Math.sin(g.a[i]) * 24, Z = g.z[i] + Math.cos(g.a[i]) * 24, Y = g.y + 9;
      for (let limb = 0; limb < 2; limb++) {
        const a = limb ? mix(c.A, c.D, 0.45) : Math.max(c.E + 8, h - L / DS), b = Math.min(h, limb ? c.D - 8 : mix(c.E, c.A, 0.55)); let m = 0; if (b - a < 30) continue; // the steep lower part, not the crest
        const o1 = Math.round((a + b) / 2) & PM, ax = this.px[o1] - X, az = this.pz[o1] - Z, al = 1 / Math.max(1, Math.hypot(ax, az)), sn = -ax * al, cs = -az * al; if (Math.sin(g.a[i]) * sn + Math.cos(g.a[i]) * cs < -0.3) continue; // the camera looks at the creature, not where the glider is heading
        for (let n = 0; n < 9; n++) { // the stretch of it that is in front of the lens
          const k = a + (b - a) * n / 8, j = Math.round(k) & PM, age = Math.max(0, h - k) * DS / v, s = this.hang(c, k) * (1 - Math.exp(-age * age / 95)), u = this.loose(c, k, age), x = this.px[j] + c.dx * s * SLIDE + u * gx - X, y = this.py[j] - s * SAG + u * gy - Y, z = this.pz[j] + c.dz * s * SLIDE + u * gz - Z, f = -sn * x - cs * z;
          if (f > 50 && Math.abs(cs * x - sn * z) < 1.2 * f && Math.abs(y) < 0.9 * f) { P[m * 2] = (cs * x - sn * z) / f; P[m++ * 2 + 1] = y / f; } else if (m) break;
        }
        if (m < 3) continue; const q = m - 1 << 1, o = q >> 2 << 1, dx = P[q] - P[0], dy = P[q + 1] - P[1], l = Math.hypot(dx, dy); if (l < 0.12) continue;
        const bow = Math.abs((P[o] - P[0]) * dy - (P[o + 1] - P[1]) * dx) / (l * l); worst = Math.max(worst, clamp(1 - (Math.abs(dx) / l + 1.5 * bow) / 0.55, 0, 1) * clamp((l - 0.12) / 0.2, 0, 1));
      }
    }
    return worst;
  }
  // In the air it can no longer choose its way, but it can lean: when the player flies in under it, what hangs there drifts off them, up or aside.
  shy(dt) {
    const a = this.arch, w = this.want, up = a && this.h > a.E - NOW && this.h < a.D + L / DS;
    if (!up) { if (!a || this.h > a.D + L / DS) for (let i = 0; i < 3; i++) w[i] = 0; this.ask = 0; }
    else if ((this.rest -= dt) < 0) {
      const n = this.ask % LEAN.length, c = this._c ||= {}, g = this.give, sn = Math.sin(a.place.yaw), cs = Math.cos(a.place.yaw); if (!n) { this.foresee(); c.k0 = 0; c.X = null; c.E = a.E; c.A = a.A; c.D = a.D; c.dx = a.dx; c.dz = a.dz; this.table(c); this._top = -1e9; }
      const [r, f, y] = LEAN[n], x = cs * r - sn * f, z = -sn * r - cs * f, room = Math.min(this.room(1, x, y, z, TK, g), 130), v = room - 2 * Math.max(0, 90 - room) - 120 * clamp((room - 60) / 30, 0, 1) * this.upright(c, x, y, z) - 0.07 * Math.hypot(x, y, z) - 0.12 * Math.hypot(x - g[0], y - g[1], z - g[2]); // the least drift that will do
      const b = this._g ||= [0, 0, 0]; this.ask++; this.rest = 0.012; /* one lean every other step */ if (!n && v >= 129.5) { this.ask = 0; this.rest = 0.2; w[0] = w[1] = w[2] = 0; } // clear without leaning: look again in a moment
      if (v > this._top) { this._top = v; b[0] = x; b[1] = y; b[2] = z; } if (n === LEAN.length - 1) for (let i = 0; i < 3; i++) w[i] = b[i];
    }
    for (let i = 0; i < 3; i++) { this.agive[i] += clamp(clamp(1.1 * (w[i] - this.give[i]) - 2.1 * this.vgive[i], -22, 22) - this.agive[i], -60 * dt, 60 * dt); this.vgive[i] += this.agive[i] * dt; this.give[i] += this.vgive[i] * dt; }
  }
  // How far a place on its way takes part in that, and how soon after the nose: over several hundred metres, or its neck would bend like a tap.
  loose(c, k, age) { return this.held(c, k) * smooth(age / 11); }
  held(c, k) { return smooth((k - c.E + 170) / 240) * (1 - smooth((k - c.D - 40) / 260)); }
  // How far a place on its way sags: a wide bell from hole to hole, which bends the arch nowhere sharply.
  hang(c, k) { return Q.oldhang ? smooth((k - c.E - 15) / (c.A - c.E + 30)) * (1 - smooth((k - c.D - 30) / 200)) : 0.5 - 0.5 * Math.cos(Math.PI * 2 * clamp((k - c.E + 30) / (c.D - c.E + 60), 0, 1)); }
  air(c, k) { return smooth((k - c.E - 5) / 70) * (1 - smooth((k - c.D + 20) / 90)); }
  // Gather, launch, hang, fall, coast: speed wanted when the nose is at k.
  pace(c, k) {
    const m = (k - c.E) * DS, top = (c.A - c.E) * DS, end = (c.D - c.E) * DS, K = this._K ||= Array.from({ length: 10 }, () => [0, 0]), set = (i, a, b) => { K[i][0] = a; K[i][1] = b; };
    const G = tq('pace', [130, 121, 92, 88, 120, 104, 122, 124, 116]); set(0, -380, 112); set(1, -60, G[0]); set(2, top * 0.5, G[1]); set(3, top + 20, G[2]); set(4, top + 260, G[3]); set(5, end - 40, G[4]); set(6, end + 260, G[5]); set(7, end + 700, G[6]); set(8, end + 1550, G[8]); set(9, end + 2100, 66);
    let w = K[0][1]; for (let i = 1; i < 10; i++) if (m > K[i - 1][0]) w = mix(K[i - 1][1], K[i][1], smooth((m - K[i - 1][0]) / (K[i][0] - K[i - 1][0]))); return w;
  }
  // How fast the back is rolling at a path point, radians a step: what is left of its turn once the bend is taken out.
  spin(k) {
    const { px, py, pz, ux, uy, uz } = this, at = i => { const a = (i + 1) & PM, b = (i - 1) & PM, x = px[a] - px[b], y = py[a] - py[b], z = pz[a] - pz[b], l = 1 / Math.hypot(x, y, z); return [x * l, y * l, z * l]; }, S = at(k - 4), T = at(k - 1);
    const a = (k - 4) & PM, b = (k - 1) & PM, d = (ux[a] * T[0] + uy[a] * T[1] + uz[a] * T[2]) / (1 + S[0] * T[0] + S[1] * T[1] + S[2] * T[2]), x = ux[a] - d * (S[0] + T[0]), y = uy[a] - d * (S[1] + T[1]), z = uz[a] - d * (S[2] + T[2]);
    return clamp(((T[1] * z - T[2] * y) * ux[b] + (T[2] * x - T[0] * z) * uy[b] + (T[0] * y - T[1] * x) * uz[b]) / 3, -0.0021 * DS, 0.0021 * DS);
  }
  // Write the curve into the path, with the way its back faces. The back is carried along without twisting and then eased
  // toward where it should face, so no part ever spins, however steep the climb.
  lay(c) {
    const { k0, X, Y, Z, E, A, D } = c, n = X.length, ang = new Float64Array(n), ref = []; let last = 0, j = k0 & PM, u = [this.ux[j], this.uy[j], this.uz[j]], hx = 0, hz = 0; const spin = this.spin(k0);
    const roll = k => c.side * (0.40 * smooth((k - E - 10) / (A - E)) * (1 - smooth((k - A - 30) / (D - A + 80))) - 0.14 * smooth((k - E + 120) / 110) * (1 - smooth((k - E) / 130)));
    const dirs = Array.from({ length: n }, (_, i) => { const a = Math.max(i - 1, 0), b = Math.min(i + 1, n - 1), x = X[b] - X[a], y = Y[b] - Y[a], z = Z[b] - Z[a], l = 1 / Math.sqrt(x * x + y * y + z * z); return [x * l, y * l, z * l]; }), T = i => dirs[i];
    for (let i = 0; i < n; i++) {
      const [tx, ty, tz] = T(i), d = u[0] * tx + u[1] * ty + u[2] * tz; u = [u[0] - d * tx, u[1] - d * ty, u[2] - d * tz]; const l = 1 / Math.hypot(...u); u = u.map(v => v * l); ref.push(u);
      hx = 0; hz = 0; for (let q = -45; q <= 45; q += 5) { const t = T(clamp(i + q, 0, n - 1)), w = 0.5 + 0.5 * Math.cos(q * Math.PI / 50); hx += t[0] * w; hz += t[2] * w; } // heading of a long stretch
      let rx = -hz, ry = 0, rz = hx; const e = rx * tx + rz * tz; rx -= tx * e; ry -= ty * e; rz -= tz * e; const m = 1 / Math.hypot(rx, ry, rz); rx *= m; ry *= m; rz *= m;
      const vx = ry * tz - rz * ty, vy = rz * tx - rx * tz, vz = rx * ty - ry * tx, r = roll(k0 + i), wx = vx * Math.cos(r) + rx * Math.sin(r), wy = vy * Math.cos(r) + ry * Math.sin(r), wz = vz * Math.cos(r) + rz * Math.sin(r);
      const cx = ty * u[2] - tz * u[1], cy = tz * u[0] - tx * u[2], cz = tx * u[1] - ty * u[0], a = Math.atan2(wx * cx + wy * cy + wz * cz, wx * u[0] + wy * u[1] + wz * u[2]); last = i ? last + wrap(a - last) : a; ang[i] = last * smooth(i / 130) + spin * i * (1 - smooth(i / 90));
    }
    const reach = i => 1 + 41 * smooth(i / 170), lim = 0.0021 * DS; let soft = blur(ang, reach); for (let i = 1; i < n; i++) soft[i] = soft[i - 1] + clamp(soft[i] - soft[i - 1], -lim, lim); soft = blur(blur(soft, reach), reach);
    const w0 = this.pw[k0 & PM]; for (let i = 1; i < n; i++) {
      const t = T(i), r = ref[i], a = soft[i], s = Math.sin(a), q = Math.cos(a), k = k0 + i;
      this.put(k, X[i], Y[i], Z[i], r[0] * q + (t[1] * r[2] - t[2] * r[1]) * s, r[1] * q + (t[2] * r[0] - t[0] * r[2]) * s, r[2] * q + (t[0] * r[1] - t[1] * r[0]) * s, this.hang(c, k) + w0 * (1 - smooth(i / 110)), 1e9);
    }
    this.kEnd = k0 + n - 1; const t = T(n - 1), q = this.cur; q.x = X[n - 1]; q.y = Y[n - 1]; q.z = Z[n - 1]; q.yaw = Math.atan2(-t[0], -t[2]); q.pitch = Math.asin(clamp(t[1], -1, 1)); q.ky = q.kp = 0;
  }

  breach() {
    // Already gathered for a leap that this player will see, and that keeps clear of them? Then nothing has to change.
    this.late = 0; this.called = true; const a = this.arch; if (this.pending || (a && (this.h > a.E - NOW || this.holds()))) return; if (a) this.cancel(); this.pending = { t: 0 };
  }
  // Give up a leap it has not begun: bend away into the deep from where the nose is.
  cancel() {
    const e = this.kEnd = Math.floor(this.h) + 6, i = e & PM, j = (e - 1) & PM, k = (e - 2) & PM, { px, py, pz, cur: c } = this, dir = (a, b) => [Math.atan2(px[b] - px[a], pz[b] - pz[a]), Math.asin(clamp((py[a] - py[b]) / DS, -1, 1))], [y1, p1] = dir(i, j), [y0, p0] = dir(j, k);
    this.arch = this.jury = null; c.x = px[i]; c.y = py[i]; c.z = pz[i]; c.yaw = y1; c.pitch = p1; c.ky = wrap(y1 - y0) / DS; c.kp = (p1 - p0) / DS;
  }
  headYaw() { return Math.atan2(-this.T[0], -this.T[2]); }
  // Put the whole animal somewhere else, stretched out level. Only ever called while all of it is deep out of sight.
  relocate(x, z, yaw, y = -345, climb = 0) { this.stretch(x, y, z, yaw, climb); this.sink = this.vsink = this.asink = 0; this.settle(); }
  stretch(x, y, z, yaw, climb = 0) { // climb: metres it rises in every step, all along; otherwise it lies almost level
    const n = 640, fx = -Math.sin(yaw), fz = -Math.cos(yaw); this.kEnd = n; this.h = n - 3; this.cur = { x, y, z, yaw, pitch: 0, ky: 0, kp: 0 };
    for (let j = 0; j < PN; j++) { const d = j <= n ? n - j : n; this.put(j, x - fx * d * DS, climb ? y - climb * d : y - 0.35 * d * d / (d + 60), z - fz * d * DS, 0, 1, 0, 0, -1e4); }
  }
  settle() { this.pose(0); this.Xp.set(this.X); this.dry.fill(99); this.opens.fill(0); this.trail(0); this.write(); }
  // Is all of it out of sight: deep, and with cloud above it wherever the deck is open, unless the player looks the other way?
  unseen() {
    if (this.top() > -190) return false; for (let i = 0; i < N; i += 3) if (!this.covered(this.X[i * 3], this.X[i * 3 + 1], this.X[i * 3 + 2])) return false; return true;
  }
  covered(x, y, z) { const env = this.ctx?.env, p = this.player(), yaw = p.heading ?? p.yaw ?? 0; return !env?.cloudHeight || y + 100 < env.cloudHeight(x, z) || -Math.sin(yaw) * (x - p.pos.x) - Math.cos(yaw) * (z - p.pos.z) < -40 || this.stage.sunk(x, y + 50, z, this.ctx.camera?.position || p.pos); }
  // The same for a body that relocate() would put there.
  coveredAt(x, z, yaw, y) { const fx = -Math.sin(yaw), fz = -Math.cos(yaw); for (let d = 0; d < L; d += 40) { const e = d / DS; if (!this.covered(x - fx * d, y - 0.35 * e * e / (e + 60), z - fz * d)) return false; } return true; }
  top() { let y = -1e9; for (let i = 0; i < N; i++) y = Math.max(y, this.X[i * 3 + 1] + 60); return y; }

  // Out of reach, or nothing to be seen from where it is: it has gone deep. Judge the places round the player, a few at every step, and
  // once a round is done lay the best leap that is clear of them. Not good enough yet? Look again; but every second makes it less choosy.
  search(dt, tb) {
    const w = this.pending; w.t += dt; if (tb < 20 && tb > 3.5) return; if (this.late < 10 && !this.unseen()) { this.jury = null; return; }
    if (this.jury?.kind !== 'moved') this.convene('moved', 1.4 + (tb < 4 ? Math.max(0, tb - 1.4) : 0), GOOD - this.less(), SAFE - 85 * smooth(this.late / 5));
    const c = this.deliberate(); if (c) { this.take(c); this.pending = null; this.windup = true; this.look = 0.4; }
  }

  // ---- one step ----
  step(dt) {
    this.t += dt; const pl = this.player(); if (this.yawS === undefined) this.yawS = pl.yaw || 0; this.yawS += wrap(pl.yaw - this.yawS) * Math.min(1, dt / 6); { const now = pl.heading ?? pl.yaw ?? 0, k = Math.min(1, dt / 5); if (this.mean === undefined) this.mean = now; const d = wrap(now - this.mean); this.mean += d * k; this.lean += (d - this.lean) * k; this.off += (Math.abs(d) - this.off) * k; } this.turn += (wrap((pl.yaw || 0) - (this.yaw0 ?? pl.yaw ?? 0)) / Math.max(dt, 1e-4) - this.turn) * Math.min(1, dt / 0.35); this.whirl += (this.turn - this.whirl / 12) * dt; this.yaw0 = pl.yaw || 0; const tb = this.timeToBreach(), a = this.arch; let want;
    if (a && this.h < a.D + 2100 / DS) want = this.pace(a, this.h);
    else {
      if (a && this.h > a.D + 2600 / DS) this.arch = null;
      const st = this.station(tb, this._s2 ||= {}), along = -(st.x - this.X[0]) * Math.sin(st.yaw) - (st.z - this.X[2]) * Math.cos(st.yaw); want = clamp((pl.speed || 62) + 22 + 28 * smooth((4 - tb) / 4) + along * 0.16, 30, 124);
    }
    this.acc += (clamp((want - this.speed) * 1.1, -15, 15) - this.acc) * (1 - Math.exp(-dt * 2.4)); this.speed += this.acc * dt; const h0 = this.h; this.h += this.speed * dt / DS;
    if (!this.pending && !this.arch && tb < WINDUP_T && tb > 0.5 && (this.look -= dt) < 0) { // gather for a leap that starts where the player will be, a little to this side or that of where the nose already is
      if (this.jury?.kind !== 'bend') this.convene('bend', tb, tb > 3.8 ? FINE : GOOD, 35); // what is short of SAFE it leans away
      const c = this.deliberate(); if (c) { this.take(c); this.windup = true; this.look = 0.4; } else if (c === null) { this.look = 0.15; if (tb < 3.4) this.pending = { t: 0 }; }
    }
    while (this.kEnd < this.h + 6) this.cruise(tb);
    for (let j = Math.floor(h0) + 1; j <= Math.floor(this.h); j++) this.pt[j & PM] = this.t - (this.h - j) * DS / this.speed;
    // Out of reach: let the whole animal sink, move it while nobody can see it, bring it back up on its mark.
    if (tb < 20 && tb > 1) { this.called = false; this.late = 0; } else if (this.called) this.late += dt;
    if (this.pending) this.search(dt, tb);
    else if (a && this.arch === a && this.h < a.E - NOW && (this.look -= dt) < 0) { // still inside the cloud: the player may have turned away from it, or under it
      if (this.jury?.kind === 'again') { const c = this.deliberate(); if (c) { this.take(c); this.look = 0.4; } else if (c === null) { this.cancel(); this.pending = { t: 0 }; } }
      else { this.look = 0.3; if (!this.holds()) { const left = this.toBurst(); if (left > 2 && this.h < a.E - 60) { this.convene('again', left - 2, KEEP - this.less(), 35); this.look = 0; } else { this.cancel(); this.pending = { t: 0 }; } } }
    } else if (!this.arch && tb < 17 && tb > 11 && this.top() < -190) { const st = this.station(tb, this._s3 ||= {}); if (Math.hypot(st.x - this.X[0], st.z - this.X[2]) > 420) this.relocate(st.x, st.z, st.yaw); }
    if (this.windup && !this.arch) this.windup = false;
    const sT = this.pending ? -420 : 0, wS = this.pending ? 0.9 : 1.5; const hidden = this.pending ? smooth((-95 - this.top()) / 80) : 0, most = mix(58, 340, hidden), slew = mix(110, 1500, hidden); // gently while its back still shows through the cloud, fast once it does not
    this.asink += clamp(clamp(wS * wS * (sT - this.sink) - 2 * wS * this.vsink, -most, most) - this.asink, -slew * dt, slew * dt); this.vsink += this.asink * dt; this.sink += this.vsink * dt;
    this.phase += K1 * (this.speed + SLIP) * dt; this.phase2 += K1 * 0.8 * (this.speed + SLIP) * dt; this.breath += dt * (0.55 + 0.004 * this.speed);
    if (!Q.nocurl) this.swing(dt); this.shy(dt); this.Xp.set(this.X); this.pose(dt); this.trail(dt); this.write(dt);
  }

  // Path at f steps, by uniform cubic B-spline: position, direction, up, hang, seconds since the nose was here.
  sample(f, q) {
    const i = Math.floor(f), t = f - i, u = 1 - t, a = u * u * u / 6, b = (3 * t * t * t - 6 * t * t + 4) / 6, c = (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6, d = t * t * t / 6;
    const da = -0.5 * u * u, db = 1.5 * t * t - 2 * t, dc = -1.5 * t * t + t + 0.5, dd = 0.5 * t * t, k0 = (i - 1) & PM, k1 = i & PM, k2 = (i + 1) & PM, k3 = (i + 2) & PM, { px, py, pz, ux, uy, uz, pw, pt, t: now } = this;
    q[0] = a * px[k0] + b * px[k1] + c * px[k2] + d * px[k3]; q[1] = a * py[k0] + b * py[k1] + c * py[k2] + d * py[k3]; q[2] = a * pz[k0] + b * pz[k1] + c * pz[k2] + d * pz[k3];
    q[3] = da * px[k0] + db * px[k1] + dc * px[k2] + dd * px[k3]; q[4] = da * py[k0] + db * py[k1] + dc * py[k2] + dd * py[k3]; q[5] = da * pz[k0] + db * pz[k1] + dc * pz[k2] + dd * pz[k3];
    q[6] = a * ux[k0] + b * ux[k1] + c * ux[k2] + d * ux[k3]; q[7] = a * uy[k0] + b * uy[k1] + c * uy[k2] + d * uy[k3]; q[8] = a * uz[k0] + b * uz[k1] + c * uz[k2] + d * uz[k3];
    q[9] = a * pw[k0] + b * pw[k1] + c * pw[k2] + d * pw[k3]; const p0 = now - pt[k0], p1 = now - pt[k1], p2 = now - pt[k2], p3 = now - pt[k3];
    q[10] = a * (p0 > 0 ? Math.min(p0, 60) : 0) + b * (p1 > 0 ? Math.min(p1, 60) : 0) + c * (p2 > 0 ? Math.min(p2, 60) : 0) + d * (p3 > 0 ? Math.min(p3, 60) : 0);
  }
  pose(dt) {
    const { X, Xp, V, T, Up, R, q, st, arch, give } = this; let back = 0, adv = SEG, grow = 1; const calm = 1 - 0.50 * smooth((this.speed - 100) / 42); // the faster it swims, the shorter the stroke
    const dx = arch ? arch.dx : 0, dz = arch ? arch.dz : 0;
    for (let i = 0; i < N; i++) {
      const s = i / (N - 1), j = i * 3; if (i) back += adv = SEG / grow; this.sample(this.h - back / DS, q);
      const tl = 1 / Math.hypot(q[3], q[4], q[5]), tx = q[3] * tl, ty = q[4] * tl, tz = q[5] * tl, e = q[6] * tx + q[7] * ty + q[8] * tz; let ux = q[6] - e * tx, uy = q[7] - e * ty, uz = q[8] - e * tz; const ul = 1 / Math.hypot(ux, uy, uz); ux *= ul; uy *= ul; uz *= ul;
      const rx = ty * uz - tz * uy, ry = tz * ux - tx * uz, rz = tx * uy - ty * ux;
      // The arch sinks and slides forward the longer it hangs in the air: the tail crests lower than the head did.
      const g = q[9] * (1 - Math.exp(-(q[10] * q[10]) / 95)), away = arch ? this.loose(arch, this.h - back / DS, q[10]) : 0, sag = g * SAG - away * give[1], slide = g * SLIDE;
      // Swimming: mostly up and down like a whale, with a sideways eel part a little out of step.
      const env = Math.pow(s, 1.7) * (0.85 + 0.70 * smooth((s - 0.36) / 0.3) - 1.10 * smooth((s - 0.68) / 0.4)), w = along(s), p1 = this.phase - w, p2 = this.phase2 - w * 0.8, nod = Math.exp(-s * 14), still = 1 - tq('still', 0.72) * (Q.oldhang ? q[9] : arch ? this.air(arch, this.h - back / DS) : 0), wu = 36 * calm * still * env * Math.sin(p1) + 2.0 * nod * Math.sin(this.phase * 0.8 - 0.5), wr = 43 * calm * still * env * Math.sin(p2) + 1.7 * nod * Math.sin(this.phase2 * 0.8 - 0.6);
      X[j] = q[0] + ux * wu + rx * wr + dx * slide + away * give[0]; X[j + 1] = q[1] + uy * wu + ry * wr - sag + this.sink; X[j + 2] = q[2] + uz * wu + rz * wr + dz * slide + away * give[2];
      if (i) grow = clamp(Math.hypot(X[j] - X[j - 3], X[j + 1] - X[j - 2], X[j + 2] - X[j - 1]) / adv, 0.7, 1.4); // waves and sag change its length: give it back
      Up[j] = ux; Up[j + 1] = uy; Up[j + 2] = uz; T[j] = tx; T[j + 1] = ty; T[j + 2] = tz; // for now, the path's own direction
    }
    for (let i = 0; i < N; i++) {
      const j = i * 3, a = Math.max(i - 1, 0) * 3, b = Math.min(i + 1, N - 1) * 3; let tx = X[a] - X[b], ty = X[a + 1] - X[b + 1], tz = X[a + 2] - X[b + 2]; const l = Math.hypot(tx, ty, tz); tx /= l; ty /= l; tz /= l; st[i] = l * 3 / ((b - a) * SEG);
      // the back turns with the body by the smallest turn there is, so bending never twists it
      const ox = T[j], oy = T[j + 1], oz = T[j + 2], d = (Up[j] * tx + Up[j + 1] * ty + Up[j + 2] * tz) / (1 + ox * tx + oy * ty + oz * tz); T[j] = tx; T[j + 1] = ty; T[j + 2] = tz; let ux = Up[j] - d * (ox + tx), uy = Up[j + 1] - d * (oy + ty), uz = Up[j + 2] - d * (oz + tz); const m = 1 / Math.hypot(ux, uy, uz); Up[j] = ux *= m; Up[j + 1] = uy *= m; Up[j + 2] = uz *= m; R[j] = ty * uz - tz * uy; R[j + 1] = tz * ux - tx * uz; R[j + 2] = tx * uy - ty * ux;
      if (dt > 0) for (let c = 0; c < 3; c++) V[j + c] = (X[j + c] - Xp[j + c]) / dt; else { V[j] = tx * this.speed; V[j + 1] = ty * this.speed; V[j + 2] = tz * this.speed; }
      this.dry[i] = X[j + 1] < -45 ? 0 : Math.min(99, this.dry[i] + dt);
    }
  }

  // Everything that hangs off the body and follows it late.
  trail(dt) {
    const { T, Up, R, V, X, rib, extra: E } = this, W4 = this.W * 4, snap = !(dt > 0), k1 = snap ? 1 : 1 - Math.exp(-dt / 0.5), k2 = snap ? 1 : 1 - Math.exp(-dt / 1.15);
    for (let i = 0; i < N; i++) { // ribbon: leans away from the way the body moves sideways, with slow folds running down it
      const a = i * 3, s = i / (N - 1), side = (V[a] * R[a] + V[a + 1] * R[a + 1] + V[a + 2] * R[a + 2]) / 34, rise = (V[a] * Up[a] + V[a + 1] * Up[a + 1] + V[a + 2] * Up[a + 2]) / 70;
      for (let j = 0; j < 2; j++) {
        const c = i * 6 + j * 3, lag = j ? 1 : 0.45, w = (0.16 + 0.46 * j) * Math.sin(this.phase * 1.55 - s * 34 - j * 1.0) + 0.16 * j * Math.sin(this.phase * 2.3 - s * 71) - lag * side * 0.8, back = 0.22 + 0.62 * j, up = 1 - 0.45 * lag * clamp(rise, -0.8, 0.8); let l = 0;
        for (let m = 0; m < 3; m++) { const tgt = Up[a + m] * up - T[a + m] * back + R[a + m] * w; rib[c + m] += (tgt - rib[c + m]) * (j ? k2 : k1); l += rib[c + m] ** 2; }
        l = 1 / Math.sqrt(l); const o = j * W4 + i * 4; E[o] = rib[c] * l; E[o + 1] = rib[c + 1] * l; E[o + 2] = rib[c + 2] * l; E[o + 3] = j ? 0 : this.dry[i];
      }
    }
    const f = this.frame ||= this.spine.constructor.makeFrame(), fd = this.fd, fc = this.fc, seg = 1 / (FIN_NODES - 1); this.toSpine();
    for (let fi = 0; fi < FINS.length; fi++) {
      const F = FINS[fi], a = this.arch, m = a ? (this.h - (fi === 1 ? F.s * L / DS * 0.8 : 0) - a.A) * DS : 0, dive = a ? smooth((m - 330) / ((a.D - a.A) * DS - 330)) : 0, level = a ? smooth((m + 200) / 520) : 0, brake = a ? smooth((m - 410) / 230) : 0; this.spine.frame(F.s, f); const { tan, up, right } = f;
      // Shut inside the clouds, opening once the root is out, wide and level by the dive.
      const out = smooth((f.pos.y + 10) / 260); this.opens[fi] += ((fi === 2 ? 0.45 + 0.55 * out : out) - this.opens[fi]) * (snap ? 1 : 1 - Math.exp(-dt / 1.5)); const open = this.opens[fi], k = snap ? 1 : 1 - Math.exp(-dt / F.tau), beatP = fi === 2 ? this.phase - along(F.s) - 1.1 : this.phase * 0.62 - F.s * 5;
      for (let sd = 0; sd < 2; sd++) {
        const sg = sd ? -1 : 1, id = fi * 2 + sd, row = (2 + id * 2) * W4, rR = (this.radiusAt ? this.radiusAt(F.s, sg * F.theta) * 0.80 : 20) * f.scale, ct = Math.cos(F.theta) * rR, sn = Math.sin(F.theta) * rR * sg, beat = Math.sin(beatP + (sd && fi < 2 ? 0.45 : 0));
        let px = f.pos.x + up.x * ct + right.x * sn, py = f.pos.y + up.y * ct + right.y * sn, pz = f.pos.z + up.z * ct + right.z * sn;
        const al = mix(mix(F.fold, F.open, open), F.wide, dive * open) + 0.06 * Math.sin(beatP - 1.1), dr = mix(mix(F.droop[0], F.droop[1], open), F.droop[2], level * open) + F.beat * beat, sa = Math.sin(al), ca = Math.cos(al), so = sa * Math.cos(dr) * sg, su = -sa * Math.sin(dr), bb = F.bow[0] * seg, bd = F.bow[1] * seg * (fi === 2 ? beat : 1);
        for (let n = 0; n < FIN_NODES; n++) {
          const o = (id * FIN_NODES + n) * 3; let dx, dy, dz, cx, cy, cz;
          if (!n) { // the shoulder: spar out and back, blade edge along the body, tipped to the wind
            dx = right.x * so + up.x * su - tan.x * ca; dy = right.y * so + up.y * su - tan.y * ca; dz = right.z * so + up.z * su - tan.z * ca; const tip = fi === 2 ? 0 : -0.10 - 0.12 * beat - (fi ? 0.1 : 0.22) * brake * open; /* held against the air in the dive, as a brake */ cx = -tan.x + up.x * tip; cy = -tan.y + up.y * tip; cz = -tan.z + up.z * tip;
          } else { // each joint aims where the one before it points now, bent a little further back and down
            const p = o - 3, ax = fd[p], ay = fd[p + 1], az = fd[p + 2], ex = fc[p], ey = fc[p + 1], ez = fc[p + 2], nx = (ay * ez - az * ey) * sg, ny = (az * ex - ax * ez) * sg, nz = (ax * ey - ay * ex) * sg;
            dx = ax + ex * bb + nx * bd; dy = ay + ey * bb + ny * bd; dz = az + ez * bb + nz * bd; cx = ex - ax * bb; cy = ey - ay * bb; cz = ez - az * bb;
          }
          const kn = n ? k : snap ? 1 : 1 - Math.exp(-dt / 0.12); dx = fd[o] += (dx - fd[o]) * kn; dy = fd[o + 1] += (dy - fd[o + 1]) * kn; dz = fd[o + 2] += (dz - fd[o + 2]) * kn; let l = 1 / Math.hypot(dx, dy, dz); fd[o] = dx *= l; fd[o + 1] = dy *= l; fd[o + 2] = dz *= l;
          cx = fc[o] + (cx - fc[o]) * kn; cy = fc[o + 1] + (cy - fc[o + 1]) * kn; cz = fc[o + 2] + (cz - fc[o + 2]) * kn; const q = cx * dx + cy * dy + cz * dz; cx -= q * dx; cy -= q * dy; cz -= q * dz; l = 1 / Math.max(1e-4, Math.hypot(cx, cy, cz)); fc[o] = cx *= l; fc[o + 1] = cy *= l; fc[o + 2] = cz *= l;
          if (n) { const h = F.len * seg, p = o - 3; px += (dx + fd[p]) * 0.5 * h; py += (dy + fd[p + 1]) * 0.5 * h; pz += (dz + fd[p + 2]) * 0.5 * h; }
          const x = row + n * 4; E[x] = px; E[x + 1] = py; E[x + 2] = pz; E[x + 3] = open; E[x + W4] = cx; E[x + W4 + 1] = cy; E[x + W4 + 2] = cz; E[x + W4 + 3] = this.dry[Math.round(F.s * (N - 1))];
        }
      }
    }
  }
  toSpine() {
    const { X, T, Up, V, st } = this; for (let i = 0; i < N; i++) { // chest breathes; stretched parts are thinner
      const j = i * 3, s = i / (N - 1), girth = (1 + 0.012 * Math.exp(-(((s - 0.17) / 0.10) ** 2)) * Math.sin(this.breath)) / Math.sqrt(clamp(st[i], 0.85, 1.2)); this.spine.set(i, X[j], X[j + 1], X[j + 2], girth, T[j], T[j + 1], T[j + 2], st[i], Up[j], Up[j + 1], Up[j + 2], V[j], V[j + 1], V[j + 2]);
    }
  }
  write() { this.spine.commit(); this.tex.needsUpdate = true; }
}
