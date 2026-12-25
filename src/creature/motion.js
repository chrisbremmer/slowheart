// How it moves. The head lays down one smooth path and the whole mile of body runs along it, so nothing slides, pinches or
// jumps, and all of it passes through one hole in the clouds. On top of the path: a slow swimming wave that is almost
// nothing at the head and large in the tail, and an arch that sinks under its own weight while it hangs in the air, so the
// tail crests lower than the head did. Fins are chains whose joints each follow the one before, a little late.
// All state is plain numbers: the same steps always give the same result.
import * as THREE from 'three';
import { SPINE_N, BODY_LENGTH } from '../core/shared.js';
import { profile } from './shape.js';
import { Stage, PLACES, STEP, STEPS, WAYS, share } from './stage.js';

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

// The staging in the player's frame at the moment of the call: r right, f forward, y up. The nose comes out ahead and to the left, swings round in one wide
// curve seen from its inner side, so that the body lies across the view all the way, and goes in in front of the player, who flies in under it. It may be laid mirrored.
// START: right and forward at the burst. WAY: how it heads, in radians to the right of the player's course, at the burst, at one and two thirds of the way and where it
// goes in. The height is that of a thrown stone: SPAN metres from the burst to the dive, HIGH metres high, the top at that share (TOP) of the way.
const [START, WAY, SPAN, HIGH, TOP] = [[-501, 737], [0.10, -0.10, 0.52, 1.26], 1449, 328, 0.54];
function makeArch(psi = WAY, X = SPAN, h = HIGH, top = TOP) {
  const out = [], n = psi.length - 1, head = u => { u = clamp(u, 0, 1) * n; const i = Math.min(Math.floor(u), n - 1), t = u - i, a = psi[Math.max(i - 1, 0)], b = psi[i], c = psi[i + 1], d = psi[Math.min(i + 2, n)]; return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); };
  let [x, z] = START, u = 0; for (const at of [0, 0.1, 0.22, 0.36, 0.5, 0.64, 0.78, 0.9, 1, 1.11, 1.26, 1.47, 1.8]) {
    while (u < at - 1e-9) { const a = head(u + 0.0025); x += Math.sin(a) * X * 0.005; z += Math.cos(a) * X * 0.005; u += 0.005; }
    const v = at < top ? 1 - at / top : (at - top) / (1 - top), d = (at - 1) * X; out.push([Math.round(x), Math.round(z), Math.round(at <= 1 ? h * (1 - v ** (at < top ? 2.1 : 2)) : -362 * (1 - Math.exp(-d * 2 * h / (1 - top) / X / 362)))]);
  }
  return out;
}
const ARCH = makeArch();
const COME = Math.atan2(ARCH[1][0] - ARCH[0][0], ARCH[1][1] - ARCH[0][1]) - 0.06, BEND = 700; // the way it heads at the burst, and over how many metres it turns that way from the player's course
// The way up to the burst as it is meant to be: where the nose is d metres before it, seen from above.
const before = (d, o) => { const a = COME, q = Math.max(0, 1 - d / BEND); o.r = ARCH[0][0] - BEND * (Math.cos(a * q) - Math.cos(a)) / a; o.f = ARCH[0][1] - BEND * (Math.sin(a) - Math.sin(a * q)) / a - Math.max(0, d - BEND); return o; };
const LEAN = [[0, 0, 0], [0, 0, 60], [0, 0, 130], [80, 0, 0], [-80, 0, 0], [0, 100, 0], [0, -100, 0], [170, 0, 40], [-170, 0, 40], [0, 170, 40], [0, -170, 40], [130, 0, 130], [-130, 0, 130], [0, 130, 130], [0, -130, 130]]; // ways to drift off the player: right, forward, up
const I_TOP = 4, I_IN = 8, WINDUP_T = 4.8, SAG = 88;                    // way points at the top and where it goes in; seconds before the call at which it gathers; how far the arch sinks while it hangs
const HANG = 87, PULL = { up: 9.8, down: 11.4 };           // speed over the top, m/s, and what climbing costs and falling gives, m/s2
const ROLL = { see: 1.32, most: 0.8 };                     // the player should stand so far round from its back, radians, and no further; and the most it rolls for that
const K0 = Math.PI * 2 / 1050, K1 = Math.PI * 2 / 760, SLIP = 28; // swimming wave: a kilometre long at the head, 760 m at the tail, running back a little faster than the body runs forward
const GIRTH = Array.from({ length: 41 }, (_, i) => Math.max(...profile(i / 40 * L).slice(0, 3))), RIB_H = b => 38 * smooth((b - 0.42) / 0.12) * (1 - smooth((b - 0.9) / 0.08)), SAFE = 64; // for the clearance check, metres
const REACH = GIRTH.map((r, i) => r + RIB_H(i / 40) + 40 * (i / 40) ** 1.7), BELOW = GIRTH.map((r, i) => r + 0.8 * RIB_H(i / 40) + 40 * (i / 40) ** 1.7); // hide, ribbon and how far it may swim off its path, for a player above and below it
const EASE = 58;                                           // metres: nearer than this to the player, what hangs in the air leans away
const NOW = 24; // path steps before the surface from which there is no turning back
const FINE = 0.62, GOOD = 0.52, KEEP = 0.32, GIVE = 0.15; // what a leap must be worth to be laid early, to be laid when it is time, and to be kept. Every second after the call all give way by so much: a player who goes on turning sees a fair leap now better than a fine one later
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
    this.t = 0; this.phase = 4.3; this.phase2 = 1.2; this.speed = 84; this.acc = 0; this.arch = this.list = this.pending = null; this.bad = false; this.jobs = []; this.round = { n: 0, call: 0, list: [] }; this.sink = 0; this.vsink = 0; this.asink = 0; this.breath = 0; this.turn = 0; this.yaw0 = undefined; this.look = 0; this.mean = undefined; this.lean = this.off = 0; this.late = 0; this.called = false; this.give = [0, 0, 0]; this.vgive = [0, 0, 0]; this.agive = [0, 0, 0]; this.want = [0, 0, 0]; this.ask = this.lookAt = 0; this.rest = 0;
    this.yawS = undefined; // taken from the player on the first step: the flight may reset after us
    // Start deep under the player's left, moving with them.
    this.stretch(-360, -372, -472, 0); this.settle();
  }
  put(k, x, y, z, ux, uy, uz, air, time) { k &= PM; this.px[k] = x; this.py[k] = y; this.pz[k] = z; this.ux[k] = ux; this.uy[k] = uy; this.uz[k] = uz; this.pw[k] = air; this.pt[k] = time; }

  // ---- the path ahead ----
  // Time until the director will call for a breach. Knowing it lets the creature gather itself; without it everything still works.
  timeToBreach() { const d = this.ctx?.director; return d && Number.isFinite(d.next) ? Math.max(0, d.next - this.ctx.time) : 40; }
  player() { const f = this.ctx?.flight; return f && f.pos ? f : this._none ||= { pos: { x: 0, y: 95, z: 0 }, yaw: 0, speed: 62 }; }
  // A weaving pilot has one course and many headings: plan on the course.
  course() { const y = this.player().yaw || 0; return this.yawS === undefined ? y : this.yawS + 0.35 * wrap(y - this.yawS); }
  // Where the nose should be tb seconds before the call: on its way up to the burst, a little behind so that it never has to wait.
  station(tb, out) {
    const p = this.player(), yaw = this.course(), sn = Math.sin(yaw), cs = Math.cos(yaw), x = clamp((4 - tb) / 4, 0, 1), t = Math.min(tb, 30), run = 4 * ((1 - x * x * x) - (1 - x * x * x * x) / 2);
    before(280 + 84 * t + 28 * run, out); const f = out.f + 62 * t, r = out.r - 66 * smooth((t - 4.5) / 13);
    out.x = p.pos.x - sn * f + cs * r; out.z = p.pos.z - cs * f - sn * r; out.yaw = yaw; out.y = mix(-120, -350, smooth((tb - 8) / 9)); return out;
  }
  cruise(tb) {
    const c = this.cur, st = this.station(tb, this._st ||= {}), dx = st.x - c.x, dz = st.z - c.z, lat = dx * Math.cos(st.yaw) - dz * Math.sin(st.yaw);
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
  // Round one axis of the curve off so its bend changes slowly, and leave the join with the bend it arrived with.
  soften(c, key, old) {
    const { k0 } = c, n = c.X.length, J = clamp(c.E - k0, 110, 180), reach = i => 1 + 27 * smooth(Math.min(i, n - 1 - i) / 190), v = c[key], g = j => old[(k0 + j) & PM], dk = (g(0) - 2 * g(-2) + g(-4)) / 4 - (v[5] - 2 * v[3] + v[1]) / 4;
    for (let i = 1; i < J && i < n; i++) v[i] += 0.5 * dk * i * i * (1 - i / J) ** 3; c[key] = blur(blur(blur(v, reach), reach), reach);
  }

  // Look ahead for the player as they fly now: their real heading and turn, not the steadied course the slow cruise follows.
  foresee() { const p = this.player(), yaw = p.heading ?? p.yaw ?? 0; this.stage.foresee(p.pos, p.speed || 62, yaw, p.rate ?? this.turn, this.mean ?? yaw, smooth((this.off - 1.5 * Math.abs(this.lean) - 0.03) / 0.1)); }
  // A place for the leap: o is one of PLACES, call the seconds until the moment the staging is written for, two before the nose is out.
  place(o, call) {
    const g = this.stage, a = g.when(call, this._a ||= {}), b = g.when(call + 2, this._b ||= {}), x = a.x, z = a.z, yaw = b.yaw + o.turn, c = g.when(call + 13, this._b), run = -Math.sin(yaw) * (c.x - x) - Math.cos(yaw) * (c.z - z);
    return { x, z, yaw, side: o.side, dr: o.dr, df: o.df + clamp(run - 62 * 13, -260, 520), lift: 1 + clamp((g.y - 130) * 1.05, 0, 560) / ARCH[I_TOP][2] };
  }
  // The nose now, and how it heads, in the frame of a place: right, forward, up, and how much of each way it goes.
  nose(q, o) {
    const i = (Math.floor(this.h) + 3) & PM, j = (i - 1) & PM, sn = Math.sin(q.yaw), cs = Math.cos(q.yaw), dx = this.px[i] - q.x, dz = this.pz[i] - q.z, ex = this.px[i] - this.px[j], ez = this.pz[i] - this.pz[j], l = 1 / Math.max(1e-6, Math.hypot(ex, ez));
    o.r = (cs * dx - sn * dz) * q.side; o.f = -sn * dx - cs * dz; o.y = this.py[i]; o.vr = (cs * ex - sn * ez) * q.side * l; o.vf = (-sn * ex - cs * ez) * l; o.vy = (this.py[i] - this.py[j]) / DS; return o;
  }
  // The way points of the arch at a place, and the way it heads at the burst.
  arc(q) {
    const P = ARCH.map((p, j) => [p[0] + q.dr, p[1] + q.df * share(j), p[2] > 0 ? p[2] * q.lift : p[2]]), a = Math.atan2(P[1][0] - P[0][0], P[1][1] - P[0][1]), b = Math.atan2(P[2][0] - P[1][0], P[2][1] - P[1][1]), h = a + 0.45 * wrap(a - b); P.vr = Math.sin(h); P.vf = Math.cos(h); return P;
  }
  // Can the nose swim to a place from where it is, in one easy bend? Then: in how many seconds it would burst out there. Otherwise 0.
  reach(q) {
    const n = this.nose(q, this._n ||= {}), P = this.arc(q), dr = P[0][0] - n.r, df = P[0][1] - n.f, S = Math.hypot(dr, df); if (S < 230 || S > 900) return 0;
    const chord = Math.atan2(dr, df), a = wrap(Math.atan2(n.vr, n.vf) - chord), b = wrap(Math.atan2(P.vr, P.vf) - chord); if (Math.max(Math.abs(4 * a + 2 * b), Math.abs(2 * a + 4 * b)) > S / 360) return 0;
    return Math.hypot(S, n.y) * 1.03 / 113 + Math.max(0, 113 - this.speed) / 113;
  }
  // The curve of a leap at that place, from where the nose is now, and how clear it keeps of every future of the player.
  draft(q) {
    const n = this.nose(q, this._n ||= {}), arch = this.arc(q), [r1, f1] = arch[0], S = Math.hypot(r1 - n.r, f1 - n.f), sn = Math.sin(q.yaw), cs = Math.cos(q.yaw);
    // From above: one bend from the way it goes now to the way the arch sets off. u runs from 0 at the nose to 1 at the burst.
    const at = (u, y) => { const u2 = u * u, u3 = u2 * u, a = 2 * u3 - 3 * u2 + 1, b = (u3 - 2 * u2 + u) * S, c = 1 - a, d = (u3 - u2) * S; return [a * n.r + b * n.vr + c * r1 + d * arch.vr, a * n.f + b * n.vf + c * f1 + d * arch.vf, y]; };
    // From the side: up out of the depth in one round sweep, without dipping first: a circle from the way it is going now to the slope it leaves the cloud with.
    const up = clamp(n.vy, -0.1, 0.43), glide = Math.max(0, S - 420), ys = clamp(n.y + up * glide * 0.4, -350, -95), a0 = Math.asin(up) * (1 - smooth(glide / 260)), a1 = 0.80, R = -ys / (Math.cos(a0) - Math.cos(a1)), w = Math.min(R * (Math.sin(a1) - Math.sin(a0)), S * 0.8);
    const am = (a0 + a1) / 2, wm = w * (1 - (Math.sin(am) - Math.sin(a0)) / (Math.sin(a1) - Math.sin(a0))), ym = ys * (1 - (Math.cos(a0) - Math.cos(am)) / (Math.cos(a0) - Math.cos(a1))), pts = [at(1 - w / S, ys), at(1 - wm / S, ym), ...arch];
    const c = this.curve(pts.map(([r, f, y]) => [q.x - sn * f + cs * r * q.side, y, q.z - cs * f - sn * r * q.side])); c.E = c.k0 + c.marks[2]; c.A = c.k0 + c.marks[2 + I_TOP]; c.D = c.k0 + c.marks[2 + I_IN]; c.place = q; return c;
  }
  // Heavy work is cut into pieces, one at every step, so that no frame pays for all of it.
  // How clear a leap would keep: of all their futures for 15 seconds, and of the likeliest one until the tail is in. From what the player does later it leans away.
  room(c) { return Math.min(this.clearance(c), this.clearance(c, 1, 0, 0, 0, 67, -3, 4)); }
  take(c) { this.jobs.push(() => this.soften(c, 'X', this.px), () => this.soften(c, 'Y', this.py), () => this.soften(c, 'Z', this.pz), () => { this.lay(c); this.arch = { E: c.E, A: c.A, D: c.D, K: c.K ||= this.marks(c), clear: c.clear, place: c.place }; this.bad = false; this.look = 0.4; this.why = [Math.round(c.clear), c.place.side, Math.round(c.place.df), Math.round(c.place.dr)]; }); }
  // Seconds until the nose of the leap already laid is out.
  toBurst() { return Math.max(0, (this.arch.E - this.h) * DS / Math.max(this.speed, 90)); }
  // How much less it asks for by now, and how much less of one already laid for a player who goes round and round: they will look away from any, and back.
  less() { return Math.min(GIVE * Math.max(0, this.late - 0.3), this.late < 7 ? 0.4 : 9); }
  keep() { return KEEP - this.less() - 0.5 * smooth((this.off - 0.35) / 0.5); }
  // Judge the places round the player, a few at every step. near: only those the nose can swim to from where it is, each for the moment it would be there. Once through: the best few, best first.
  judge(call, near) {
    const w = this.round; if (!w.n) { this.foresee(); w.call = call; w.list = []; }
    for (let i = 0; i < 4 && w.n < PLACES.length; i++, w.n++) {
      const o = PLACES[w.n]; let q = this.place(o, w.call), out = w.call + 2, late = 0;
      if (near) { for (let k = 0; k < 3 && out; k++) if ((out = this.reach(q))) q = this.place(o, out - 2); if (!out || out < 2.4) continue; late = 0.05 * Math.abs(out - w.call - 2); }
      const v = this.stage.worth(q, out) - 0.05 * Math.abs(o.turn) - (o.df ? 0.03 : 0) - late; w.list.push([v, q]);
    }
    if (w.n < PLACES.length) return null; w.n = 0; return w.list.sort((a, b) => b[0] - a[0]).slice(0, 3);
  }
  // Would the leap already laid keep clear for the next 12 seconds, or 7 when it is all but out, leaning off the player if it must? What comes later it can still lean away from. One way of leaning at every step; null while it is not known.
  passes() {
    const a = this.arch, late = this.toBurst() < 2, c = this._p ||= { k0: 1e9, X: [] }, sn = Math.sin(a.place.yaw), cs = Math.cos(a.place.yaw), [r, f, y] = LEAN[this.ask]; c.E = a.E; c.A = a.A; c.D = a.D; c.K = a.K; if (!this.ask) this.foresee();
    if (this.clearance(c, 1, cs * r - sn * f, y, -sn * r - cs * f, late ? 14 : 24) > (late ? 15 : 35)) { this.ask = 0; return true; } this.ask = (this.ask + 1) % LEAN.length; return this.ask ? null : false;
  }
  // The leap ahead: choose it while there is time, look at it again until the nose is all but out, and choose another when the player has turned away from it or under it.
  plan(dt, tb) {
    if (this.jobs.length) return this.jobs.shift()(); const a = this.arch;
    if (this.pending) return this.search(dt, tb);
    if (!a && !(tb < WINDUP_T && tb > 0.5)) return; if (a && this.h > a.E - NOW) return;
    if (a && !this.bad) { // is it still worth it?
      if (this.ask) { if (this.passes() === false) this.bad = true; return; } if ((this.look -= dt) > 0 || this.late > 9) return; this.look = 0.3; this.foresee();
      if (this.stage.worth(a.place, this.toBurst()) < this.keep() || this.passes() === false) this.bad = true; if (this.bad) this.list = null; return; // by the likeliest futures alone: giving up costs the player some seconds of waiting
    }
    const left = a ? this.toBurst() : tb + 2; if (a && (left < 2.4 || this.h > a.E - 60)) return this.giveUp();
    if (!this.list) { this.list = this.judge(left - 2, true); return; } // choose among those it can still swim to
    const need = a ? this.keep() : tb > 3.8 ? FINE : GOOD, best = this.list.shift();
    if (best && best[0] > need) { const c = this.draft(best[1]); c.clear = this.room(c); if (c.clear > 35) { this.list = null; this.take(c); } return; } // what is short of SAFE it leans away
    this.list = null; if (a) this.giveUp(); else if (tb < 3.4) this.pending = { t: 0 };
  }
  giveUp() { this.cancel(); this.pending = { t: 0 }; }
  // How near any part of it (hide, ribbon, fins, flukes) comes to the player on their first futures (ways), at a slow and a fast glide, in the coming till half seconds, leaning by gx, gy, gz.
  clearance(c, ways = WAYS, gx = 0, gy = 0, gz = 0, till = 30, slow = -4, fast = 10) {
    const g = this.stage, X = g.x, Z = g.z, H = g.a, py = g.y; let best = 1e9, far = 1e18, k = 0; // far: best plus the reach of what is tested, squared
    const near = (x, y, z, r) => { far = (best + r) * (best + r); const v = (y - py) * (y - py); if (v > far) return; for (let w = 0, i = k; w < ways; w++, i += STEPS) for (let s = slow; s <= fast; s += fast - slow) { const e = s * k * STEP, a = x - X[i] + Math.sin(H[i]) * e, b = z - Z[i] + Math.cos(H[i]) * e, d = a * a + v + b * b; if (d < far) { best = Math.sqrt(d) - r; far = d; } } };
    let h = this.h, v = this.speed;
    for (k = 1; k < till; k++) {
      v += (this.pace(c, h) - v) * 0.4; h += v * STEP / DS; let lx, ly, lz;
      for (let i = 0; i <= 40; i++) {
        const b = i / 40, q = h - b * L / DS, n = Math.round(q - c.k0); let x, y, z; if (n >= 0) { const j = Math.min(n, c.X.length - 1); x = c.X[j]; y = c.Y[j]; z = c.Z[j]; } else { const j = Math.round(q) & PM; x = this.px[j]; y = this.py[j]; z = this.pz[j]; }
        const w = this.hang(c, q), age = b * L / v, u = gx || gy || gz ? this.loose(c, q, age) : 0; y += u * gy - w * (1 - Math.exp(-age * age / 95)) * SAG; x += u * gx; z += u * gz;
        near(x, y, z, py > y ? REACH[i] : BELOW[i]);
        for (const F of WIDE) if (i === F.i && lx !== undefined) { const m = 1 / Math.max(1e-3, Math.hypot(lx - x, lz - z)), rx = -(lz - z) * m, rz = (lx - x) * m; for (const sg of [-1, 1]) for (const u of [0.35, 0.7, 1]) near(x + (rx * sg * F.out + (x - lx) * m * F.back) * u, y - u * F.down, z + (rz * sg * F.out + (z - lz) * m * F.back) * u, F.r); }
        lx = x; ly = y; lz = z;
      }
    }
    return best;
  }
  // In the air it can no longer choose its way, but it can lean: when the player flies in under it, what hangs there drifts off them, up or aside.
  shy(dt) {
    const a = this.arch, w = this.want, up = a && this.h > a.E - NOW && this.h < a.D + L / DS;
    if (!up) { if (!a || this.h > a.D + L / DS) for (let i = 0; i < 3; i++) w[i] = 0; this.lookAt = 0; }
    else if ((this.rest -= dt) < 0) {
      const n = this.lookAt % LEAN.length, c = this._c ||= { k0: 1e9, X: [] }, g = this.give, sn = Math.sin(a.place.yaw), cs = Math.cos(a.place.yaw); if (!n) { this.foresee(); c.E = a.E; c.A = a.A; c.D = a.D; c.K = a.K; this._top = -1e9; }
      const [r, f, y] = LEAN[n], x = cs * r - sn * f, z = -sn * r - cs * f, v = Math.min(this.clearance(c, 1, x, y, z, 28, -3, 5), EASE) - 0.1 * Math.hypot(x, y * 1.3, z) - 0.05 * Math.hypot(x - g[0], y - g[1], z - g[2]); // the least drift that will do
      const b = this._g ||= [0, 0, 0]; this.lookAt++; if (!n && v > EASE - 0.5 - 0.05 * Math.hypot(...g)) { this.lookAt = 0; this.rest = 0.2; w[0] = w[1] = w[2] = 0; } // clear without leaning: look again in a moment
      if (v > this._top) { this._top = v; b[0] = x; b[1] = y; b[2] = z; } if (n === LEAN.length - 1) for (let i = 0; i < 3; i++) w[i] = b[i];
    }
    for (let i = 0; i < 3; i++) { this.agive[i] += clamp(clamp(1.1 * (w[i] - this.give[i]) - 2.1 * this.vgive[i], -24, 24) - this.agive[i], -75 * dt, 75 * dt); this.vgive[i] += this.agive[i] * dt; this.give[i] += this.vgive[i] * dt; }
  }
  // How far a place on its way takes part in that, and how soon after the nose: over several hundred metres, or its neck would bend like a tap.
  loose(c, k, age) { return smooth((k - c.E + 90) / 130) * (1 - smooth((k - c.D - 40) / 260)) * smooth(age / 11); }
  hang(c, k) { return smooth((k - c.E - 15) / (c.A - c.E + 30)) * (1 - smooth((k - c.D - 30) / 200)); }
  // Speed wanted when the nose is at k. It gathers slowly, and once the nose is out it is a thing thrown: every metre it climbs costs it speed, it hangs a moment at the
  // top, and every metre it falls gives speed back, a little more than it cost, for by then a mile of body hangs over the edge and pulls. Then the drag of the deep.
  pace(c, k) { const K = c.K ||= this.marks(c), i = clamp((k - K.k0) * 0.25 + 8, 0, K.v.length - 1.001), j = Math.floor(i); return K.v[j] + (K.v[j + 1] - K.v[j]) * (i - j); } // taken 130 m ahead, for it answers late
  marks(c) {
    const n = Math.ceil(c.Y.length / 4), v = new Float64Array(n), Y = c.Y, y = k => Y[clamp(Math.round(k - c.k0), 0, Y.length - 1)], top = y(c.A), at = k => Math.sqrt(HANG * HANG + 2 * (k < c.A ? PULL.up : PULL.down) * Math.max(0, top - y(k))), out = at(c.E), end = at(c.D);
    for (let i = 0; i < n; i++) { const k = c.k0 + i * 4, d = (k - c.D) * DS; v[i] = k < c.E ? mix(out, 106, smooth((c.E - k) * DS / 480)) : k < c.D ? at(k) : mix(mix(end, 138, smooth(d / 420)), 66, smooth((d - 950) / 1150)); }
    return { k0: c.k0, v };
  }
  // How fast the back is rolling at a path point, radians a step: what is left of its turn once the bend is taken out.
  spin(k) {
    const { px, py, pz, ux, uy, uz } = this, at = i => { const a = (i + 1) & PM, b = (i - 1) & PM, x = px[a] - px[b], y = py[a] - py[b], z = pz[a] - pz[b], l = 1 / Math.hypot(x, y, z); return [x * l, y * l, z * l]; }, S = at(k - 4), T = at(k - 1);
    const a = (k - 4) & PM, b = (k - 1) & PM, d = (ux[a] * T[0] + uy[a] * T[1] + uz[a] * T[2]) / (1 + S[0] * T[0] + S[1] * T[1] + S[2] * T[2]), x = ux[a] - d * (S[0] + T[0]), y = uy[a] - d * (S[1] + T[1]), z = uz[a] - d * (S[2] + T[2]);
    return clamp(((T[1] * z - T[2] * y) * ux[b] + (T[2] * x - T[0] * z) * uy[b] + (T[0] * y - T[1] * x) * uz[b]) / 3, -0.0021 * DS, 0.0021 * DS);
  }
  // Write the curve into the path, with the way its back faces. The back is carried along without twisting and then eased toward where it should face,
  // so no part ever spins, however steep the climb. In the air it rolls toward the player, as a breaching whale rolls: they look at the flank and
  // the eye with the back leaning over to them, never at the throat.
  lay(c) {
    const { k0, X, Y, Z, E, A, D } = c, n = X.length, f = () => new Float64Array(n), tx = f(), ty = f(), tz = f(), ax = f(), ay = f(), az = f(), vx = f(), vy = f(), vz = f(), rx = f(), ry = f(), rz = f(), ang = f(), g = this.stage, eye = this._a ||= {};
    for (let i = 0; i < n; i++) { const a = Math.max(i - 1, 0), b = Math.min(i + 1, n - 1), x = X[b] - X[a], y = Y[b] - Y[a], z = Z[b] - Z[a], l = 1 / Math.sqrt(x * x + y * y + z * z); tx[i] = x * l; ty[i] = y * l; tz[i] = z * l; }
    let ux = this.ux[k0 & PM], uy = this.uy[k0 & PM], uz = this.uz[k0 & PM]; for (let i = 0; i < n; i++) {
      const x = tx[i], y = ty[i], z = tz[i], d = ux * x + uy * y + uz * z; ux -= d * x; uy -= d * y; uz -= d * z; let l = 1 / Math.hypot(ux, uy, uz); ax[i] = ux *= l; ay[i] = uy *= l; az[i] = uz *= l; // the back, carried along
      let hx = 0, hz = 0; for (let q = -45; q <= 45; q += 5) { const k = clamp(i + q, 0, n - 1), w = 0.5 + 0.5 * Math.cos(q * Math.PI / 50); hx += tx[k] * w; hz += tz[k] * w; } // heading of a long stretch
      const e = -hz * x + hx * z, a = -hz - x * e, b = -y * e, q = hx - z * e; l = 1 / Math.hypot(a, b, q); rx[i] = a * l; ry[i] = b * l; rz[i] = q * l; vx[i] = ry[i] * z - rz[i] * y; vy[i] = rz[i] * x - rx[i] * z; vz[i] = rx[i] * y - ry[i] * x; // its right side and its upright back
    }
    const seen = (i, t) => { g.when(t, eye); const x = eye.x - X[i], y = g.y - Y[i], z = eye.z - Z[i]; eye.r = x * rx[i] + y * ry[i] + z * rz[i]; eye.v = x * vx[i] + y * vy[i] + z * vz[i]; }, top = clamp(A - k0, 0, n - 1); // where the player stands round the body, some seconds after the nose has passed
    seen(top, (A - this.h) * DS / 118 + 3); const sg = eye.r < 0 ? -1 : 1, spin = this.spin(k0); let last = 0, t = 0, v = this.speed; for (let i = 0; i < n; i++) {
      const k = k0 + i, up = smooth((k - E + 20) / 90) * (1 - smooth((k - D + 10) / 110)); v += (this.pace(c, k) - v) * 0.06; t += DS / v; let roll = -0.12 * sg * smooth((k - E + 120) / 110) * (1 - smooth((k - E) / 130)); // against it first, as one swings an arm back
      if (up > 0) { seen(i, t + 3.5); const at = Math.atan2(eye.r * sg, eye.v); roll += sg * up * (at > 0 ? clamp(at - ROLL.see, 0, ROLL.most) : 0); }
      const co = Math.cos(roll), si = Math.sin(roll), wx = vx[i] * co + rx[i] * si, wy = vy[i] * co + ry[i] * si, wz = vz[i] * co + rz[i] * si, cx = ty[i] * az[i] - tz[i] * ay[i], cy = tz[i] * ax[i] - tx[i] * az[i], cz = tx[i] * ay[i] - ty[i] * ax[i], a = Math.atan2(wx * cx + wy * cy + wz * cz, wx * ax[i] + wy * ay[i] + wz * az[i]);
      last = i ? last + wrap(a - last) : a; ang[i] = last * smooth(i / 130) + spin * i * (1 - smooth(i / 90));
    }
    const reach = i => 1 + 41 * smooth(i / 170), lim = 0.0021 * DS; let soft = blur(ang, reach); for (let i = 1; i < n; i++) soft[i] = soft[i - 1] + clamp(soft[i] - soft[i - 1], -lim, lim); soft = blur(blur(soft, reach), reach);
    const w0 = this.pw[k0 & PM]; for (let i = 1; i < n; i++) {
      const si = Math.sin(soft[i]), co = Math.cos(soft[i]), k = k0 + i; this.put(k, X[i], Y[i], Z[i], ax[i] * co + (ty[i] * az[i] - tz[i] * ay[i]) * si, ay[i] * co + (tz[i] * ax[i] - tx[i] * az[i]) * si, az[i] * co + (tx[i] * ay[i] - ty[i] * ax[i]) * si, this.hang(c, k) + w0 * (1 - smooth(i / 110)), 1e9);
    }
    this.kEnd = k0 + n - 1; const q = this.cur, m = n - 1; q.x = X[m]; q.y = Y[m]; q.z = Z[m]; q.yaw = Math.atan2(-tx[m], -tz[m]); q.pitch = Math.asin(clamp(ty[m], -1, 1)); q.ky = q.kp = 0;
  }

  // The call. Already gathered for a leap that this player will see, or choosing one? Then nothing has to change.
  breach() { this.late = 0; this.called = true; if (!this.pending && !this.arch && !this.jobs.length) this.pending = { t: 0 }; }
  // Give up a leap it has not begun: bend away into the deep from where the nose is.
  cancel() {
    const e = this.kEnd = Math.floor(this.h) + 6, i = e & PM, j = (e - 1) & PM, k = (e - 2) & PM, { px, py, pz, cur: c } = this, dir = (a, b) => [Math.atan2(px[b] - px[a], pz[b] - pz[a]), Math.asin(clamp((py[a] - py[b]) / DS, -1, 1))], [y1, p1] = dir(i, j), [y0, p0] = dir(j, k);
    this.arch = this.list = null; this.bad = false; this.ask = this.round.n = 0; c.x = px[i]; c.y = py[i]; c.z = pz[i]; c.yaw = y1; c.pitch = p1; c.ky = wrap(y1 - y0) / DS; c.kp = (p1 - p0) / DS;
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

  // Out of reach, or nothing to be seen from where it is: it has gone deep. Judge the places round the player, and once a round is done
  // lay the best leap that is clear of them. Not good enough yet? Look again; but every second makes it less choosy.
  search(dt, tb) {
    const w = this.pending; w.t += dt; if (tb < 20 && tb > 3.5) return; if (this.late < 10 && !this.unseen()) { this.round.n = 0; this.list = null; return; }
    const call = 1.75 + (tb < 4 ? Math.max(0, tb - 1.75) : 0); if (!this.list) { this.list = this.judge(call, false); return; }
    const best = this.list.shift(); if (!best || best[0] < GOOD - this.less()) { this.list = null; return; }
    // Behind the burst, on the way the arch sets off, as far back as it needs to be there in time.
    const q = best[1], P = this.arc(q), sn = Math.sin(q.yaw), cs = Math.cos(q.yaw), d = 330 + (this.round.call - 1.75) * 100, r = (P[0][0] - P.vr * d) * q.side, f = P[0][1] - P.vf * d, x = q.x - sn * f + cs * r, z = q.z - cs * f - sn * r, yaw = q.yaw - Math.atan2(P.vr, P.vf) * q.side, y = this.coveredAt(x, z, yaw, -264) ? -264 : -345;
    if (y < -300 && this.late < 9 && !this.coveredAt(x, z, yaw, y)) return; this.relocate(x, z, yaw, y, 1.2); this.speed = 118; this.acc = 0;
    const c = this.draft(q); c.clear = this.room(c); if (c.clear > SAFE - 85 * smooth(this.late / 5) || this.late > 9) { this.list = this.pending = null; this.take(c); }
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
    while (this.kEnd < this.h + 6) this.cruise(tb);
    for (let j = Math.floor(h0) + 1; j <= Math.floor(this.h); j++) this.pt[j & PM] = this.t - (this.h - j) * DS / this.speed;
    // Out of reach: let the whole animal sink, move it while nobody can see it, bring it back up on its mark.
    if (tb < 20 && tb > 1) { this.called = false; this.late = 0; } else if (this.called) this.late += dt;
    this.plan(dt, tb);
    if (!this.pending && !this.arch && !this.jobs.length && tb < 17 && tb > 11 && this.top() < -190) { const st = this.station(tb, this._s3 ||= {}); if (Math.hypot(st.x - this.X[0], st.z - this.X[2]) > 420) this.relocate(st.x, st.z, st.yaw); }
    const sT = this.pending ? -420 : 0, wS = this.pending ? 0.9 : 1.5; const hidden = this.pending ? smooth((-95 - this.top()) / 80) : 0, most = mix(58, 340, hidden), slew = mix(110, 1500, hidden); // gently while its back still shows through the cloud, fast once it does not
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
    for (let i = 0; i < N; i++) {
      const s = i / (N - 1), j = i * 3; if (i) back += adv = SEG / grow; this.sample(this.h - back / DS, q);
      const tl = 1 / Math.hypot(q[3], q[4], q[5]), tx = q[3] * tl, ty = q[4] * tl, tz = q[5] * tl, e = q[6] * tx + q[7] * ty + q[8] * tz; let ux = q[6] - e * tx, uy = q[7] - e * ty, uz = q[8] - e * tz; const ul = 1 / Math.hypot(ux, uy, uz); ux *= ul; uy *= ul; uz *= ul;
      const rx = ty * uz - tz * uy, ry = tz * ux - tx * uz, rz = tx * uy - ty * ux;
      // The arch sinks the longer it hangs in the air: the tail crests lower than the head did.
      const g = q[9] * (1 - Math.exp(-(q[10] * q[10]) / 95)), away = arch ? this.loose(arch, this.h - back / DS, q[10]) : 0, sag = g * SAG - away * give[1];
      // Swimming: mostly up and down like a whale, with a sideways eel part a little out of step.
      const env = Math.pow(s, 1.7) * (0.85 + 0.70 * smooth((s - 0.36) / 0.3) - 1.10 * smooth((s - 0.68) / 0.4)), w = along(s), p1 = this.phase - w, p2 = this.phase2 - w * 0.8, nod = Math.exp(-s * 14), still = 1 - 0.72 * q[9] * (1 - 0.05 * smooth((s - 0.66) / 0.30)), wu = 36 * calm * still * env * Math.sin(p1) + 2.0 * nod * Math.sin(this.phase * 0.8 - 0.5), wr = 43 * calm * still * env * Math.sin(p2) + 1.7 * nod * Math.sin(this.phase2 * 0.8 - 0.6);
      X[j] = q[0] + ux * wu + rx * wr + away * give[0]; X[j + 1] = q[1] + uy * wu + ry * wr - sag + this.sink; X[j + 2] = q[2] + uz * wu + rz * wr + away * give[2];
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
