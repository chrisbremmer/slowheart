// How it moves. The head lays down one smooth path and the whole mile of body runs along it, so nothing slides, pinches or
// jumps, and all of it passes through one hole in the clouds. On top of the path: a slow swimming wave that is almost
// nothing at the head and large in the tail, and an arch that sinks under its own weight while it hangs in the air, so the
// tail crests lower than the head did. Fins are chains whose joints each follow the one before, a little late.
// All state is plain numbers: the same steps always give the same result.
import * as THREE from 'three';
import { SPINE_N, BODY_LENGTH } from '../core/shared.js';
import { profile } from './shape.js';
import { Stage, PLACES, STEP, STEPS, WAYS } from './stage.js';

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
const LAUNCH = { r: -520, f: 640, y: -170 };
const ARCH = [[-512, 935, 0], [-460, 1060, 150], [-330, 1220, 262], [-125, 1410, 308], [105, 1615, 278], [310, 1800, 165], [470, 1960, 0], [620, 2130, -160], [770, 2320, -290], [940, 2560, -358], [1120, 2850, -362]].map(([r, f, y]) => [r, f - 140, y]); // right, forward, up of a player who flies straight on. Much nearer, and the arch no longer fits the picture
const LEAN = [[0, 0, 0], [0, 0, 60], [0, 0, 130], [80, 0, 0], [-80, 0, 0], [0, 100, 0], [0, -100, 0], [170, 0, 40], [-170, 0, 40], [0, 170, 40], [0, -170, 40], [130, 0, 130], [-130, 0, 130], [0, 130, 130], [0, -130, 130]]; // ways to drift off the player: right, forward, up
const I_TOP = 3, I_IN = 6, WINDUP_T = 4.6, SAG = 88, SLIDE = 40;
const K0 = Math.PI * 2 / 1050, K1 = Math.PI * 2 / 760, SLIP = 28; // swimming wave: a kilometre long at the head, 760 m at the tail, running back a little faster than the body runs forward
const GIRTH = Array.from({ length: 41 }, (_, i) => Math.max(...profile(i / 40 * L).slice(0, 3))), RIB_H = b => 38 * smooth((b - 0.42) / 0.12) * (1 - smooth((b - 0.9) / 0.08)), SAFE = 64; // for the clearance check, metres
const RIBS = Array.from({ length: 41 }, (_, i) => RIB_H(i / 40)), STRAY = Array.from({ length: 41 }, (_, i) => 40 * (i / 40) ** 1.7); for (const F of WIDE) F.reach = Math.hypot(F.out, F.down, F.back) + 1e-6;
const ROLL_Y = -45, ROLL_A = 0.15, ROLL_K = 0.0057, ROLL_V = 35, ROLL_T = 9, ROLL_BACK = 560, ROLL_END = 6.6; // between two leaps it rolls along in the top of the deck ahead of the player, who slowly comes up with it: depth of the spine, slope and wave number of its rolling, how fast it falls back to them and for how long, how far behind its place it comes up, and how many seconds before the next call all of it sinks, to come up for the leap where the player will see it
const DUCK = 130, DUCK_AT = 310; // metres the rolling back sinks under a player who comes within so many metres of its spine as it would lie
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
    this.t = 0; this.phase = 4.3; this.phase2 = 1.2; this.speed = 84; this.acc = 0; this.arch = null; this.windup = false; this.pending = null; this.sink = 0; this.vsink = 0; this.asink = 0; this.breath = 0; this.turn = 0; this.yaw0 = undefined; this.look = 0; this.mean = undefined; this.lean = this.off = 0; this.late = 0; this.called = false; this.give = [0, 0, 0]; this.vgive = [0, 0, 0]; this.agive = [0, 0, 0]; this.want = [0, 0, 0]; this.ask = 0; this.rest = 0; this.roll = this.rise = false; this.peek = 0;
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
    const run = 4 * ((1 - x * x * x) - (1 - x * x * x * x) / 2), t = Math.min(tb, 30), far = this.rise ? clamp(t - 10, 0, ROLL_T) : 0, f = LAUNCH.f - 55 - 22 * (t - far) + ROLL_V * far - 28 * run, r = LAUNCH.r + 205 * (this.rise ? smooth((t - 11.5) / 9) : smooth((t - 4.5) / 13));
    out.x = p.pos.x - sn * f + cs * r; out.z = p.pos.z - cs * f - sn * r; out.yaw = yaw; out.rise = this.rise ? smooth((tb - 9) / 4) : 0; out.y = mix(mix(-120, -350, smooth((tb - 8) / 9)), ROLL_Y, out.rise); return out;
  }
  cruise(tb) {
    const c = this.cur, st = this.station(tb, this._st ||= {}), dx = st.x - c.x, dz = st.z - c.z, lat = dx * Math.cos(st.yaw) - dz * Math.sin(st.yaw);
    const yawT = st.yaw - clamp(lat * 0.0022, -0.6, 0.6) + 0.07 * Math.sin(this.kEnd * DS * 0.0041), pitT = clamp((st.y - c.y) * 0.0062, -0.38, 0.38) + ROLL_A * st.rise * Math.sin(this.kEnd * DS * ROLL_K);
    const flee = this.pending ? 1 : 0, kyT = clamp(wrap(yawT - c.yaw) / 230, -1 / 480, 1 / 480), kpT = clamp((pitT - (flee && c.y > -260 ? 0.4 : 0) - c.pitch) / 170, flee ? -1 / 190 : -1 / 460, 1 / 460), rate = DS / (flee ? 26000 : st.rise ? 30000 : 90000);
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
  foresee() { const p = this.player(), yaw = p.heading ?? p.yaw ?? 0; this.stage.foresee(p.pos, p.speed || 62, yaw, p.rate ?? this.turn, this.mean ?? yaw, smooth((this.off - 1.5 * Math.abs(this.lean) - 0.03) / 0.1)); }
  // A place for the leap: o is one of PLACES, call the seconds until the moment the staging is written for, two before the nose is out.
  place(o, call) {
    const g = this.stage, a = g.when(call, this._a ||= {}), b = g.when(call + 2, this._b ||= {}), x = a.x, z = a.z, yaw = b.yaw + o.turn, c = g.when(call + 13, this._b), run = -Math.sin(yaw) * (c.x - x) - Math.cos(yaw) * (c.z - z);
    return { x, z, yaw, side: o.side, dr: o.dr, df: o.df + clamp(run - 62 * 13, -260, 520), lift: 1 + clamp((g.y - 130) * 1.05, 0, 560) / ARCH[I_TOP][2] };
  }
  // The curve of a leap at that place, from where the nose is now, and how clear it keeps of every future of the player.
  draft(q, call) {
    const sn = Math.sin(q.yaw), cs = Math.cos(q.yaw), i = (Math.floor(this.h) + 3) & PM, dx = this.px[i] - q.x, dz = this.pz[i] - q.z, f0 = -sn * dx - cs * dz, r0 = (cs * dx - sn * dz) * q.side, y0 = this.py[i], F = q.df;
    const arch = ARCH.map((p, j) => [p[0] + q.dr, p[1] + F * Math.min(1, 0.5 + j * 0.25), p[2] > 0 ? p[2] * q.lift : p[2]]);
    // Up out of the depth it has in one round sweep, without dipping first: a circle from the way it is going now to the 50 degrees it leaves the cloud with.
    const up0 = clamp((this.py[i] - this.py[(i - 1) & PM]) / DS, -0.1, 0.43), glide = Math.max(0, arch[0][1] - f0 - 420), ys = clamp(y0 + up0 * glide * 0.4, -350, -95), a0 = Math.asin(up0) * (1 - smooth(glide / 260)), a1 = 0.87, R = -ys / (Math.cos(a0) - Math.cos(a1)), f1 = arch[0][1], run = f1 - f0, w = Math.min(R * (Math.sin(a1) - Math.sin(a0)), run * 0.8), fs = f1 - w;
    const am = (a0 + a1) / 2, fm = fs + w * (Math.sin(am) - Math.sin(a0)) / (Math.sin(a1) - Math.sin(a0)), ym = ys * (1 - (Math.cos(a0) - Math.cos(am)) / (Math.cos(a0) - Math.cos(a1))), at = (f, y) => [mix(r0, arch[0][0], smooth((f - f0) / run)), f, y], pts = [at(fs, ys), at(fm, ym), ...arch];
    const c = this.curve(pts.map(([r, f, y]) => [q.x - sn * f + cs * r * q.side, y, q.z - cs * f - sn * r * q.side])); c.E = c.k0 + c.marks[2]; c.A = c.k0 + c.marks[2 + I_TOP]; c.D = c.k0 + c.marks[2 + I_IN]; c.side = q.side; c.dx = cs * 0.62 * q.side - sn * 0.78; c.dz = -sn * 0.62 * q.side - cs * 0.78;
    c.place = q; c.clear = this.clearance(c); return c;
  }
  take(c) { this.roll = true; this.rise = false; this.lay(this.soften(c)); this.arch = { E: c.E, A: c.A, D: c.D, dx: c.dx, dz: c.dz, clear: c.clear, place: c.place }; this.why = [Math.round(c.clear), c.place.side, Math.round(c.place.df), Math.round(c.place.dr)]; }
  // Seconds until the nose of the leap already laid is out.
  toBurst() { return Math.max(0, (this.arch.E - this.h) * DS / Math.max(this.speed, 90)); }
  // How much less it asks for by now.
  less() { const l = GIVE * Math.max(0, this.late - 0.3); return this.late < 7 ? Math.min(l, 0.4) : l - 1; } // not below a place that is seen: for 7 s it holds out for one, then gives way again
  // Will the player still see the leap already laid, and does it still keep clear of them?
  holds() { if (this.late > 9) return true; this.foresee(); return (this.stage.worth(this.arch.place, this.toBurst()) > KEEP - this.less()) && this.passes(); } // by the likeliest future alone: the others are 15 s of guessing, and giving up costs the player 5 s of waiting
  // Would the leap already laid keep clear for the next 12 seconds, or 7 when it is all but out, leaning off the player if it must? What comes later it can still lean away from.
  passes() { const late = this.toBurst() < 2, c = { k0: 1e9, X: [], ...this.arch }, sn = Math.sin(c.place.yaw), cs = Math.cos(c.place.yaw); for (const [r, f, y] of LEAN) { const safe = late ? 15 : 35; if (this.clearance(c, 1, cs * r - sn * f, y, -sn * r - cs * f, late ? 14 : 24, safe + 1, safe) > safe) return true; } return false; }
  // The best leap that can be reached by bending on from where the nose is, or nothing. call: seconds until the moment the staging is written for.
  bend(call, least) {
    this.foresee(); let best = null, top = least; const i = (Math.floor(this.h) + 3) & PM, j = (i - 1) & PM, x = this.px[i], z = this.pz[i], way = Math.atan2(this.px[j] - x, this.pz[j] - z);
    for (const o of PLACES) for (let m = 0; m < 2; m++) {
      const q = this.place(o, call), sn = Math.sin(q.yaw), cs = Math.cos(q.yaw), dx = x - q.x, dz = z - q.z, f = -sn * dx - cs * dz - q.df * 0.4, r = (cs * dx - sn * dz) * q.side - q.dr; if (m) q.df += clamp(f - LAUNCH.f + 200, -160, 160) * 2.5; // slid along to suit the nose
      const g = -sn * dx - cs * dz - q.df * 0.4; if (g < LAUNCH.f - 550 || g > LAUNCH.f - 60 || Math.abs(r - LAUNCH.r) > 60 + 0.45 * (LAUNCH.f - g) || Math.abs(wrap(way - q.yaw)) > 0.6) continue;
      const w = this.stage.worth(q, Math.max(call + 2, 1)) + (o.turn || o.df || m ? 0 : 0.05); if (w > top) { top = w; best = q; }
    }
    const c = best && this.draft(best, call); return c && c.clear > 35 ? c : null; // what is short of SAFE it leans away
  }
  // How near any part of it (hide, ribbon, fins, flukes) comes to the player on any of their futures, at a slow and a fast glide.
  // most: nobody asks for more than this. least: at or below this the answer is not needed any more. Both only save work.
  clearance(c, ways = WAYS, gx = 0, gy = 0, gz = 0, till = 67, most = 1e9, least = -1e9) {
    const g = this.stage, X = g.x, Z = g.z, H = g.a, py = g.y, J = ways * 2, qx = this._qx ||= new Float64Array(WAYS * 2), qz = this._qz ||= new Float64Array(WAYS * 2), sx = this._sx ||= new Float64Array(WAYS * 2), sz = this._sz ||= new Float64Array(WAYS * 2), lean = gx !== 0 || gy !== 0 || gz !== 0, E = c.E + 15, K = c.X.length - 1;
    const near = (x, y, z) => { let m = 1e18; const v = (y - py) * (y - py); for (let j = 0; j < J; j++) { const a = x - qx[j] + sx[j], b = z - qz[j] + sz[j], d = a * a + v + b * b; if (d < m) m = d; } return Math.sqrt(m); };
    let h = this.h, v = this.speed, best = most;
    for (let k = 1; k < till; k++) {
      v += (this.pace(c, h) - v) * 0.4; h += v * STEP / DS; let lx, ly, lz;
      for (let w = 0, i = k, j = 0; w < ways; w++, i += STEPS) { const sn = Math.sin(H[i]), cs = Math.cos(H[i]); for (let s = -4; s < 11; s += 14, j++) { const e = s * k * STEP; qx[j] = X[i]; qz[j] = Z[i]; sx[j] = sn * e; sz[j] = cs * e; } }
      for (let i = 0; i <= 40; i++) {
        const b = i / 40, q = h - b * L / DS, n = Math.round(q - c.k0); let x, y, z; if (n >= 0) { const j = Math.min(n, K); x = c.X[j]; y = c.Y[j]; z = c.Z[j]; } else { const j = Math.round(q) & PM; x = this.px[j]; y = this.py[j]; z = this.pz[j]; }
        const age = b * L / v; if (q > E) { const s = this.hang(c, q) * (1 - Math.exp(-age * age / 95)); if (lean) { const u = this.loose(c, q, age); y += u * gy - s * SAG; x += c.dx * s * SLIDE + u * gx; z += c.dz * s * SLIDE + u * gz; } else { y -= s * SAG; x += c.dx * s * SLIDE; z += c.dz * s * SLIDE; } }
        else if (lean && q > c.E - 90) { const u = this.loose(c, q, age); y += u * gy; x += u * gx; z += u * gz; }
        const m = near(x, y, z), d = m - (GIRTH[i] + RIBS[i] * (py > y ? 1 : 0.8) + STRAY[i]); if (d < best) best = d; // the last term is how far it may swim off its path
        for (const F of WIDE) if (i === F.i && lx !== undefined && m - F.reach - F.r < best) { const m = 1 / Math.max(1e-3, Math.hypot(lx - x, lz - z)), rx = -(lz - z) * m, rz = (lx - x) * m; for (const sg of [-1, 1]) for (const u of [0.35, 0.7, 1]) { const e = near(x + (rx * sg * F.out + (x - lx) * m * F.back) * u, y - u * F.down, z + (rz * sg * F.out + (z - lz) * m * F.back) * u) - F.r; if (e < best) best = e; } }
        lx = x; ly = y; lz = z;
      }
      if (best <= least) return best;
    }
    return best;
  }
  // In the air it can no longer choose its way, but it can lean: when the player flies in under it, what hangs there drifts off them, up or aside.
  shy(dt) {
    const a = this.arch, w = this.want, up = a && this.h > a.E - NOW && this.h < a.D + L / DS;
    if (!up) { if (!a || this.h > a.D + L / DS) for (let i = 0; i < 3; i++) w[i] = 0; this.ask = 0; }
    else if ((this.rest -= dt) < 0) {
      const n = this.ask % LEAN.length, c = this._c ||= { k0: 1e9, X: [] }, g = this.give, sn = Math.sin(a.place.yaw), cs = Math.cos(a.place.yaw); if (!n) { this.foresee(); c.E = a.E; c.A = a.A; c.D = a.D; c.dx = a.dx; c.dz = a.dz; this._top = -1e9; }
      const [r, f, y] = LEAN[n], x = cs * r - sn * f, z = -sn * r - cs * f, cost = 0.07 * Math.hypot(x, y, z), way = 0.05 * Math.hypot(x - g[0], y - g[1], z - g[2]), v = this.clearance(c, 1, x, y, z, 67, 100, this._top + cost + way - 1e-6) - cost - way; // the least drift that will do
      const b = this._g ||= [0, 0, 0]; this.ask++; if (!n && v >= 99.5) { this.ask = 0; this.rest = 0.2; w[0] = w[1] = w[2] = 0; } // clear without leaning: look again in a moment
      if (v > this._top) { this._top = v; b[0] = x; b[1] = y; b[2] = z; } if (n === LEAN.length - 1) for (let i = 0; i < 3; i++) w[i] = b[i];
    }
    for (let i = 0; i < 3; i++) { const most = w[i] * this.give[i] >= 0 && Math.abs(w[i]) < Math.abs(this.give[i]) ? 18 : 24; this.agive[i] += clamp(clamp(1.1 * (w[i] - this.give[i]) - 2.1 * this.vgive[i], -most, most) - this.agive[i], -75 * dt, 75 * dt); this.vgive[i] += this.agive[i] * dt; this.give[i] += this.vgive[i] * dt; } // it leans off as hard as before and comes back more gently: the release, all along the body at once, was the largest jump of the whole leap
  }
  // How far a place on its way takes part in that, and how soon after the nose: over several hundred metres, or its neck would bend like a tap.
  loose(c, k, age) { return smooth((k - c.E + 90) / 130) * (1 - smooth((k - c.D - 40) / 260)) * smooth(age / 11); }
  hang(c, k) { return smooth((k - c.E - 15) / (c.A - c.E + 30)) * (1 - smooth((k - c.D - 30) / 200)); }
  // Gather, launch, hang, fall, coast: speed wanted when the nose is at k.
  pace(c, k) {
    const m = (k - c.E) * DS, top = (c.A - c.E) * DS, end = (c.D - c.E) * DS, K = this._K ||= Array.from({ length: 10 }, () => [0, 0]), set = (i, a, b) => { K[i][0] = a; K[i][1] = b; };
    set(0, -380, 112); set(1, -60, 156); set(2, top * 0.5, 150); set(3, top + 60, 116); set(4, top + 280, 114); set(5, end + 60, 136); set(6, end + 560, 134); set(7, end + 1000, 134); set(8, end + 1550, 116); set(9, end + 2100, 66);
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
    this.arch = null; c.x = px[i]; c.y = py[i]; c.z = pz[i]; c.yaw = y1; c.pitch = p1; c.ky = wrap(y1 - y0) / DS; c.kp = (p1 - p0) / DS;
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
  // How far the player is from its spine: the back in the deck ducks under whoever flies in over it.
  reach(p) { let m = 1e18; const X = this.X; for (let i = 0; i < N; i++) { const x = X[i * 3] - p.x, y = X[i * 3 + 1] - this.sink - p.y, z = X[i * 3 + 2] - p.z, d = x * x + y * y + z * z; if (d < m) m = d; } return Math.sqrt(m); }
  top() { let y = -1e9; for (let i = 0; i < N; i++) y = Math.max(y, this.X[i * 3 + 1] + 60); return y; }

  // Out of reach, or nothing to be seen from where it is: it has gone deep. Judge the places round the player, a few at every step, and
  // once a round is done lay the best leap that is clear of them. Not good enough yet? Look again; but every second makes it less choosy.
  search(dt, tb) {
    const w = this.pending; w.t += dt; if (tb < 20 && tb > 3.5) return; if (this.late < 10 && !this.unseen()) { w.n = 0; return; }
    const call = 1.4 + (tb < 4 ? Math.max(0, tb - 1.4) : 0); if (!w.n) { this.foresee(); w.n = 0; w.list = []; }
    for (let i = 0; i < 4 && w.n < PLACES.length; i++, w.n++) { const o = PLACES[w.n], q = this.place(o, call), v = this.stage.worth(q, call + 2) - 0.05 * Math.abs(o.turn) - (o.df ? 0.03 : 0); w.list.push([v, q]); }
    if (w.n < PLACES.length) return; w.n = 0; const need = GOOD - this.less(); w.list.sort((a, b) => b[0] - a[0]);
    for (const [v, q] of w.list.slice(0, 3)) {
      if (v < need) return; const sn = Math.sin(q.yaw), cs = Math.cos(q.yaw), r = (LAUNCH.r + q.dr) * q.side, f = LAUNCH.f + q.df * 0.4 - 170, x = q.x - sn * f + cs * r, z = q.z - cs * f - sn * r, y = this.coveredAt(x, z, q.yaw, -264) ? -264 : -345; if (y < -300 && this.late < 9 && !this.coveredAt(x, z, q.yaw, y)) continue;
      this.relocate(x, z, q.yaw, y, 1.2); this.speed = 118; this.acc = 0;
      const c = this.draft(q, call); if (c.clear > SAFE - 85 * smooth(this.late / 5) || this.late > 9) { this.take(c); this.pending = null; this.windup = true; this.look = 0.4; return; }
    }
  }

  // ---- one step ----
  step(dt) {
    this.t += dt; const pl = this.player(); if (this.yawS === undefined) this.yawS = pl.yaw || 0; this.yawS += wrap(pl.yaw - this.yawS) * Math.min(1, dt / 6); { const now = pl.heading ?? pl.yaw ?? 0, k = Math.min(1, dt / 5); if (this.mean === undefined) this.mean = now; const d = wrap(now - this.mean); this.mean += d * k; this.lean += (d - this.lean) * k; this.off += (Math.abs(d) - this.off) * k; } this.turn += (wrap((pl.yaw || 0) - (this.yaw0 ?? pl.yaw ?? 0)) / Math.max(dt, 1e-4) - this.turn) * Math.min(1, dt / 0.35); this.yaw0 = pl.yaw || 0; const tb = this.timeToBreach(), a = this.arch; let want;
    if (a && this.h < a.D + 2100 / DS) want = this.pace(a, this.h);
    else {
      if (a && this.h > a.D + 2600 / DS) this.arch = null;
      const st = this.station(tb, this._s2 ||= {}), along = -(st.x - this.X[0]) * Math.sin(st.yaw) - (st.z - this.X[2]) * Math.cos(st.yaw); want = clamp((pl.speed || 62) + 22 + 28 * smooth((4 - tb) / 4) + along * 0.16, 30, 124);
    }
    this.acc += (clamp((want - this.speed) * 1.1, -15, 15) - this.acc) * (1 - Math.exp(-dt * 2.4)); this.speed += this.acc * dt; const h0 = this.h; this.h += this.speed * dt / DS;
    if (!this.pending && !this.arch && tb < WINDUP_T && tb > 0.5 && (this.look -= dt) < 0) { // gather for a leap that starts where the player will be, a little to this side or that of where the nose already is
      this.look = 0.15; const c = this.bend(tb, tb > 3.8 ? FINE : GOOD); if (c) { this.take(c); this.windup = true; this.look = 0.4; } else if (tb < 3.4) this.pending = { t: 0 };
    }
    while (this.kEnd < this.h + 6) this.cruise(tb);
    for (let j = Math.floor(h0) + 1; j <= Math.floor(this.h); j++) this.pt[j & PM] = this.t - (this.h - j) * DS / this.speed;
    // Out of reach: let the whole animal sink, move it while nobody can see it, bring it back up on its mark.
    if (tb < 20 && tb > 1) { this.called = false; this.late = 0; } else if (this.called) this.late += dt;
    // After a leap, once the tail is under: wait until nobody can see it, come back deep beside the player's course and rise there, so its back rolls through the deck ahead of them long before the next leap. Never seen for 7 s? Then it rises where it is.
    if (this.rise && tb < ROLL_END && tb > 1 && !this.arch && !this.pending && this.top() > -190) this.pending = { t: 0 }; // from the deck it cannot bend into a leap in time: under, and up again on its mark
    if (this.roll && !this.rise && !this.pending && tb > ROLL_END && (!this.arch || this.h > this.arch.D + (L + 240) / DS)) {
      if (tb < 20.5) this.rise = true;
      else if (tb < 30 && (this.peek -= dt) < 0) {
        this.peek = 0.3; if (this.unseen()) { this.rise = true; const st = this.station(tb, this._s3 ||= {}), x = st.x + Math.sin(st.yaw) * ROLL_BACK, z = st.z + Math.cos(st.yaw) * ROLL_BACK; if (this.coveredAt(x, z, st.yaw, -250)) { this.relocate(x, z, st.yaw, -250, 1.2); this.cur.pitch = Math.atan(1.2 / DS); this.arch = null; this.speed = 112; this.acc = 0; } else this.rise = false; }
      }
    }
    if (this.pending) this.search(dt, tb);
    else if (a && this.arch === a && this.h < a.E - NOW && (this.look -= dt) < 0) { // still inside the cloud: the player may have turned away from it, or under it
      this.look = 0.3; if (!this.holds()) { const left = this.toBurst(), c = left > 2 && this.h < a.E - 60 ? this.bend(left - 2, KEEP - this.less()) : null; if (c) this.take(c); else { this.cancel(); this.pending = { t: 0 }; } }
    } else if (!this.arch && tb < 17 && tb > 11 && this.top() < -190) { const st = this.station(tb, this._s3 ||= {}); if (Math.hypot(st.x - this.X[0], st.z - this.X[2]) > 420) this.relocate(st.x, st.z, st.yaw); }
    if (this.windup && !this.arch) this.windup = false;
    const sT = this.pending ? -420 : this.rise && !this.arch ? -DUCK * smooth((DUCK_AT - this.reach(pl.pos)) / 120) : 0, wS = this.pending ? 0.9 : 1.5; const hidden = this.pending ? smooth((-95 - this.top()) / 80) : 0, most = mix(58, 340, hidden), slew = mix(110, 1500, hidden); // gently while its back still shows through the cloud, fast once it does not
    this.asink += clamp(clamp(wS * wS * (sT - this.sink) - 2 * wS * this.vsink, -most, most) - this.asink, -slew * dt, slew * dt); this.vsink += this.asink * dt; this.sink += this.vsink * dt;
    this.phase += K1 * (this.speed + SLIP) * dt; this.phase2 += K1 * 0.8 * (this.speed + SLIP) * dt; this.breath += dt * (0.55 + 0.004 * this.speed);
    this.shy(dt); this.Xp.set(this.X); this.pose(dt); this.trail(dt); this.write(dt);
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
    const { X, Xp, V, T, Up, R, q, st, arch, give } = this; let back = 0, adv = SEG, grow = 1; const calm = 1 - 0.42 * smooth((this.speed - 100) / 42); // the faster it swims, the shorter the stroke
    const dx = arch ? arch.dx : 0, dz = arch ? arch.dz : 0;
    for (let i = 0; i < N; i++) {
      const s = i / (N - 1), j = i * 3; if (i) back += adv = SEG / grow; this.sample(this.h - back / DS, q);
      const tl = 1 / Math.hypot(q[3], q[4], q[5]), tx = q[3] * tl, ty = q[4] * tl, tz = q[5] * tl, e = q[6] * tx + q[7] * ty + q[8] * tz; let ux = q[6] - e * tx, uy = q[7] - e * ty, uz = q[8] - e * tz; const ul = 1 / Math.hypot(ux, uy, uz); ux *= ul; uy *= ul; uz *= ul;
      const rx = ty * uz - tz * uy, ry = tz * ux - tx * uz, rz = tx * uy - ty * ux;
      // The arch sinks and slides forward the longer it hangs in the air: the tail crests lower than the head did.
      const g = q[9] * (1 - Math.exp(-(q[10] * q[10]) / 95)), away = arch ? this.loose(arch, this.h - back / DS, q[10]) : 0, sag = g * SAG - away * give[1], slide = g * SLIDE;
      // Swimming: mostly up and down like a whale, with a sideways eel part a little out of step.
      const env = Math.pow(s, 1.7) * (0.85 + 0.70 * smooth((s - 0.36) / 0.3) - 1.10 * smooth((s - 0.68) / 0.4)), w = along(s), p1 = this.phase - w, p2 = this.phase2 - w * 0.8, nod = Math.exp(-s * 14), still = 1 - 0.72 * q[9] * (1 - 0.05 * smooth((s - 0.66) / 0.30)), wu = 36 * calm * still * env * Math.sin(p1) + 2.0 * nod * Math.sin(this.phase * 0.8 - 0.5), wr = 43 * calm * still * env * Math.sin(p2) + 1.7 * nod * Math.sin(this.phase2 * 0.8 - 0.6);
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
