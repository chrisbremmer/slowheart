// Where to leap, so that whoever is flying sees it. A few futures of the player are laid out (they ease out of their turn, they keep
// turning, they come back to their course), and places for the leap are judged against them: is what stands above the clouds in front
// of the player, near, and not hidden behind a tower? The sky answers that itself, through env.cloudDensity and cloudHeight.
import { BODY_LENGTH as L } from '../core/shared.js';
const clamp = (x, a, b) => Math.min(Math.max(x, a), b), wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2)), ramp = (x, a, b) => clamp((x - a) / (b - a), 0, 1);

export const STEP = 0.5, STEPS = 80, WAYS = 3;               // futures: seconds between points, points, how many futures
const TIMES = [1, 3, 5.5, 8.5, 12, 16, 20], PACE = 116;       // moments after the nose is out, and its mean speed over the leap
const NEAR = 880, FAR = 890;                                  // metres: the head at the burst, and the nearest part later, should be no further than this
export const PLACES = []; for (const side of [1, -1]) for (const turn of [0, 0.3, -0.3, 0.6, -0.6]) for (const [df, dr] of [[0, 0], [160, 40], [-110, -60], [330, 60]]) PLACES.push({ side, turn, df, dr });

export class Stage {
  // arch: way points [right, forward, up] from where the nose comes out to where it goes in and on.
  constructor(ctx, arch, last) {
    this.ctx = ctx; this.x = new Float64Array(WAYS * STEPS); this.z = new Float64Array(WAYS * STEPS); this.a = new Float64Array(WAYS * STEPS); this.v = new Float64Array(STEPS); this.y = 95; this.p = { x: 0, y: 0, z: 0 };
    this.arch = arch.slice(0, last + 1); this.at = [0]; for (let i = 1; i <= last; i++) this.at.push(this.at[i - 1] + Math.hypot(...arch[i].map((v, c) => v - arch[i - 1][c])));
  }
  // yaw: the way they fly now. rate: how fast that turns. course: their mean course over the last seconds.
  // weave: 0 for a pilot who turns to go somewhere, 1 for one who swings about a course.
  // round: 1 for one who flies in circles, and so stays where they are and looks everywhere in turn.
  foresee(pos, speed, yaw, rate, course, weave = 0, round = 0) {
    const { x, z, a, v } = this, go = 1 - 0.8 * round; this.round = round; this.y = pos.y; for (let k = 0; k < STEPS; k++) v[k] = 66 + (speed - 66) * Math.exp(-k * STEP / 4.5);
    for (let w = 0; w < WAYS; w++) {
      let px = pos.x, pz = pos.z, back = wrap(course - yaw); const tau = w === 1 ? 3.2 : 1.1, held = clamp(rate, -0.9, 0.9);
      for (let k = 0, i = w * STEPS; k < STEPS; k++, i++) { const t = k * STEP, home = back * (1 - Math.exp(-t / 2.5)), on = clamp(held * tau * (1 - Math.exp(-t / tau)), -1.5, 1.5), h = yaw + (w === 2 ? home : on + (home - on) * weave); x[i] = px; z[i] = pz; a[i] = h; px -= Math.sin(h) * v[k] * STEP * go; pz -= Math.cos(h) * v[k] * STEP * go; }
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
  // What a leap is worth, at most 1. place: x, z, yaw, side, df, dr, lift. burst: seconds until the nose is out.
  worth(place, burst) {
    const { at, x, z, a } = this, arch = place.arch || this.arch, n = this.arch.length, dizzy = 0.8 * (this.round || 0), sn = Math.sin(place.yaw), cs = Math.cos(place.yaw), env = this.ctx?.env, end = at[n - 1]; let sum = 0, far = 0, first = 0;
    const P = this._q ||= [0, 0, 0], point = d => { let i = 1; while (i < n - 1 && at[i] < d) i++; const u = (d - at[i - 1]) / (at[i] - at[i - 1]), A = arch[i - 1], B = arch[i], r = (A[0] + (B[0] - A[0]) * u + place.dr) * place.side, f = A[1] + (B[1] - A[1]) * u + place.df * Math.min(1, 0.25 + (i + u) * 0.25); P[0] = place.x - sn * f + cs * r; P[1] = (A[2] + (B[2] - A[2]) * u) * place.lift; P[2] = place.z - cs * f - sn * r; };
    for (let j = 0; j < TIMES.length; j++) {
      const nose = TIMES[j] * PACE, k = clamp(Math.round((burst + TIMES[j]) / STEP), 0, STEPS - 1), lag = TIMES[j] > 9 ? 60 : 0; let out = 0, seen = 0; for (let w = 0; w < WAYS; w++) this['n' + w] = 1e9;
      for (let d = Math.min(nose, end - 20); d > Math.max(nose - L, 5); d -= 115) {
        point(d); const y = P[1] - lag * P[1] / 300; out += WAYS; let free = -1;
        for (let w = 0; w < WAYS; w++) {
          const i = w * STEPS + k, dx = P[0] - x[i], dz = P[2] - z[i], l = Math.hypot(dx, dz, y - this.y), off = Math.abs(wrap(Math.atan2(-dx, -dz) - a[i])), g = (dizzy + (1 - dizzy) * (1 - ramp(off, 0.85, 1.35))) * (1 - 0.5 * ramp((y - this.y) / Math.max(l, 1), 0.6, 0.9)); if (l < this['n' + w]) this['n' + w] = l; if (g <= 0) continue;
          if (free < 0) free = this.hidden(P[0], y, P[2], x[i], this.y + 10, z[i], 90) ? 0 : 1; // judged from the first future it is in front of: they are never far apart for long
          seen += g * free;
        }
      }
      if (!out) { sum += 1; continue; } sum += seen / out; for (let w = 0; w < WAYS; w++) { if (!j) first += this['n' + w] / WAYS; far += ramp(this['n' + w], FAR, FAR + 500) / (WAYS * TIMES.length); }
    }
    let s = sum / TIMES.length - 0.5 * ramp(first, NEAR, NEAR + 500) - 0.7 * far - 0.25 * ramp(first, 860, 560);
    if (env?.cloudHeight) for (const [i, w] of [[0, 0.5], [n - 1, 0.25]]) { point(at[i] || 1e-3); const h = env.cloudHeight(P[0], P[2]); s -= w * ramp(h, -70, -150) + w * ramp(h, 130, 260); } // it comes out of cloud and goes back into it, not through a hole and not out of a tower
    return s;
  }
}
