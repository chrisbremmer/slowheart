// Where to leap, so that whoever is flying sees it. A few futures of the player are laid out (they ease out of their turn, they keep
// turning, they come back to their course), and places for the leap are judged against them: is what stands above the clouds in front
// of the player, near, and not hidden behind a tower? The sky answers that itself, through env.cloudDensity and cloudHeight.
import { BODY_LENGTH as L } from '../core/shared.js';
const clamp = (x, a, b) => Math.min(Math.max(x, a), b), wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2)), ramp = (x, a, b) => clamp((x - a) / (b - a), 0, 1);

export const STEP = 0.5, STEPS = 80, WAYS = 3;               // futures: seconds between points, points, how many futures
const TIMES = [1, 3, 5.5, 8.5, 12, 16, 20, 24], NOSE = [118, 335, 575, 850, 1185, 1640, 2150, 2680]; // moments after the nose is out, and how far it is along the leap by then
const NEAR = 820, FAR = 800;                                  // metres: the head at the burst, and the nearest part later, should be no further than this
const TOWARD = 0.45;                                          // radians: how far a player turns toward it once they have seen it. Most do
export const PLACES = []; for (const side of [1, -1]) for (const turn of [0, 0.3, -0.3, 0.6, -0.6]) for (const [df, dr] of [[0, 0], [160, 40], [-110, -60], [330, 60]]) PLACES.push({ side, turn, df, dr });
export const share = i => Math.min(1, 0.5 + i * 0.17);        // how much of a place's shift ahead (df) each way point takes: half at the burst, all of it soon after
// How far across the view a part of the body lies: 1 from side to side, 0 straight away from the player, where a rising or falling part looks like a post and a level one like a stump.
const across = (dx, dz, ux, uz) => Math.abs(dx * uz - dz * ux) / (Math.sqrt((dx * dx + dz * dz) * (ux * ux + uz * uz)) + 1e-9), shows = c => 0.25 + 0.75 * ramp(c, 0.2, 0.72);

export class Stage {
  // arch: way points [right, forward, up] from where the nose comes out to where it goes in and on.
  constructor(ctx, arch, last) {
    this.ctx = ctx; this.x = new Float64Array(WAYS * STEPS); this.z = new Float64Array(WAYS * STEPS); this.a = new Float64Array(WAYS * STEPS); this.v = new Float64Array(STEPS); this.y = 95; this.p = { x: 0, y: 0, z: 0 };
    this.arch = arch.slice(0, last + 1); this.at = [0]; for (let i = 1; i <= last; i++) this.at.push(this.at[i - 1] + Math.hypot(...arch[i].map((v, c) => v - arch[i - 1][c])));
  }
  // yaw: the way they fly now. rate: how fast that turns. course: their mean course over the last seconds.
  // weave: 0 for a pilot who turns to go somewhere, 1 for one who swings about a course.
  foresee(pos, speed, yaw, rate, course, weave = 0) {
    const { x, z, a, v } = this; this.y = pos.y; for (let k = 0; k < STEPS; k++) v[k] = 66 + (speed - 66) * Math.exp(-k * STEP / 4.5);
    for (let w = 0; w < WAYS; w++) {
      let px = pos.x, pz = pos.z, back = wrap(course - yaw); const tau = w === 1 ? 3.2 : 1.1, held = clamp(rate, -0.9, 0.9);
      for (let k = 0, i = w * STEPS; k < STEPS; k++, i++) { const t = k * STEP, home = back * (1 - Math.exp(-t / 2.5)), on = clamp(held * tau * (1 - Math.exp(-t / tau)), -1.5, 1.5), h = yaw + (w === 2 ? home : on + (home - on) * weave); x[i] = px; z[i] = pz; a[i] = h; px -= Math.sin(h) * v[k] * STEP; pz -= Math.cos(h) * v[k] * STEP; }
    }
  }
  // Where the first future is after t seconds.
  when(t, out) { const f = clamp(t / STEP, 0, STEPS - 1.001), i = Math.floor(f), u = f - i, { x, z, a } = this; out.x = x[i] + (x[i + 1] - x[i]) * u; out.z = z[i] + (z[i + 1] - z[i]) * u; out.yaw = a[i] + (a[i + 1] - a[i]) * u; return out; }
  // Is there cloud between a player and a place on the body? About 40 m of it hides a thing.
  hidden(x, y, z, ex, ey, ez, skip) {
    const env = this.ctx?.env, p = this.p, dx = x - ex, dy = y - ey, dz = z - ez, l = Math.hypot(dx, dy, dz); let sum = 0;
    if (env?.blocked) { const e = this.e ||= { x: 0, y: 0, z: 0 }, u = Math.max(0, 1 - skip / l); e.x = ex; e.y = ey; e.z = ez; p.x = ex + dx * u; p.y = ey + dy * u; p.z = ez + dz * u; return env.blocked(e, p) > 0.5; } if (!env?.cloudDensity) return false;
    for (let d = 50; d < l - skip; d += 28) { const u = d / l; p.x = ex + dx * u; p.y = ey + dy * u; p.z = ez + dz * u; sum += env.cloudDensity(p); if (sum > 1.4) return true; } return false;
  }
  // Is it lost in the clouds, the deck counted too, for a player at e?
  sunk(x, y, z, e) {
    const env = this.ctx?.env, p = this.p, dx = x - e.x, dy = y - e.y - 12, dz = z - e.z, l = Math.hypot(dx, dy, dz); let sum = 0; if (!env?.cloudDensity) return true;
    for (let d = l - 24; d > 40; d -= 24) { const u = d / l; p.x = e.x + dx * u; p.y = e.y + 12 + dy * u; p.z = e.z + dz * u; if (p.y > 260) break; sum += env.cloudDensity(p); if (sum > 3) return true; } return false; // walked from the far end: the cover is there
  }
  // Where the arch of a place runs, d metres after the burst: position and level direction, written to P.
  point(q, d, P) {
    const { arch, at } = this, n = arch.length; let i = 1; while (i < n - 1 && at[i] < d) i++;
    const u = (d - at[i - 1]) / (at[i] - at[i - 1]), A = arch[i - 1], B = arch[i], a0 = q.df * share(i - 1), a1 = q.df * share(i), sn = Math.sin(q.yaw), cs = Math.cos(q.yaw), r = (A[0] + (B[0] - A[0]) * u + q.dr) * q.side, f = A[1] + a0 + (B[1] + a1 - A[1] - a0) * u, vr = (B[0] - A[0]) * q.side, vf = B[1] + a1 - A[1] - a0;
    P[0] = q.x - sn * f + cs * r; P[1] = (A[2] + (B[2] - A[2]) * u) * q.lift; P[2] = q.z - cs * f - sn * r; P[3] = cs * vr - sn * vf; P[4] = -sn * vr - cs * vf; return P;
  }
  // What a leap is worth, at most 1: how much of what is out stands in front of the player, free of cloud and across their view, neither far off nor on top of them.
  // q: a place { x, z, yaw, side, df, dr, lift }. burst: seconds until the nose is out.
  worth(q, burst) {
    const { x, z, a } = this, env = this.ctx?.env, end = this.at.at(-1), P = this._q ||= [0, 0, 0, 0, 0], F = this._f ||= [0, 0, 0], near = this._n ||= new Float64Array(WAYS + 1); let sum = 0, far = 0, first = 0, close = 0, inside = 0, count = 0;
    // The last future: they turn toward it a moment after it is out.
    const kb = clamp(Math.round((burst + 2.5) / STEP), 0, STEPS - 2); this.point(q, 1e-3, P); const te = clamp(wrap(Math.atan2(x[kb] - P[0], z[kb] - P[2]) - a[kb]), -TOWARD, TOWARD), tc = Math.cos(te), ts = Math.sin(te);
    const player = (w, k) => { const i = w * STEPS + k; if (w < WAYS) { F[0] = x[i]; F[1] = z[i]; F[2] = a[i]; return; } F[0] = x[k]; F[1] = z[k]; F[2] = a[k]; if (k <= kb) return; const vx = x[k] - x[kb], vz = z[k] - z[kb]; F[0] = x[kb] + vx * tc + vz * ts; F[1] = z[kb] + vz * tc - vx * ts; F[2] = a[k] + te; };
    for (let j = 0; j < TIMES.length; j++) {
      const nose = NOSE[j], k = clamp(Math.round((burst + TIMES[j]) / STEP), 0, STEPS - 1), lag = TIMES[j] > 9 ? 0.2 : 0; let out = 0, seen = 0; near.fill(1e9);
      for (let d = Math.min(nose, end - 20); d > Math.max(nose - L, 5); d -= 115) {
        this.point(q, d, P); const y = P[1] * (1 - lag); out += WAYS + 1; count++; let free = -1; if (env?.cloudHeight && y > 60 && env.cloudHeight(P[0], P[2]) > y - 30) { free = 0; inside++; } // a tower stands on its way
        for (let w = 0; w <= WAYS; w++) {
          player(w, k); const dx = P[0] - F[0], dz = P[2] - F[1], l = Math.hypot(dx, dz, y - this.y), off = Math.abs(wrap(Math.atan2(-dx, -dz) - F[2])), g = (1 - ramp(off, 0.85, 1.35)) * (1 - 0.6 * ramp((y - this.y) / Math.max(l, 1), 0.5, 0.75)); if (l < near[w]) near[w] = l; if (g <= 0) continue;
          if (free < 0) free = this.hidden(P[0], y, P[2], F[0], this.y + 10, F[1], 90) ? 0 : 1; // judged from the first future it is in front of: they are never far apart for long
          seen += g * free * shows(across(dx, dz, P[3], P[4]));
        }
      }
      if (!out) { sum += 1; continue; } sum += seen / out; for (let w = 0; w <= WAYS; w++) { if (!j) first += near[w] / (WAYS + 1); far += ramp(near[w], FAR, FAR + 500) / ((WAYS + 1) * TIMES.length); if (w < WAYS) close = Math.max(close, ramp(near[w], 190, 110)); }
    }
    let s = sum / TIMES.length - 0.5 * ramp(first, NEAR, NEAR + 500) - 0.7 * far - 0.2 * ramp(first, 480, 300) - 0.3 * close - 0.8 * inside / Math.max(1, count);
    if (env?.cloudHeight) for (const [d, w] of [[1e-3, 0.5], [end, 0.25]]) { this.point(q, d, P); const h = env.cloudHeight(P[0], P[2]); s -= w * ramp(h, -70, -150) + w * ramp(h, 130, 260); } // it comes out of cloud and goes back into it, not through a hole and not out of a tower
    return s;
  }
}
