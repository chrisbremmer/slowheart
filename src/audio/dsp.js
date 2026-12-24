// Small building blocks for sounds made in code. Everything is seeded: the same recipe always gives the same samples.
export const TAU = Math.PI * 2;
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const rng = seed => { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };

// Work is cut into blocks so that it can run in a worker in one go, or on the main thread a few milliseconds at a time.
const BLOCK = 4096;
export function* blocks(n, fn) { for (let i = 0; i < n; i += BLOCK) { fn(i, Math.min(n, i + BLOCK)); yield; } }

// Points [time, value, time, value, ...] joined by eased segments.
export const curve = (...p) => t => { if (t <= p[0]) return p[1]; for (let i = 2; i < p.length; i += 2) if (t < p[i]) return mix(p[i - 1], p[i + 1], smooth(p[i - 2], p[i], t)); return p[p.length - 1]; };

// State variable filter that stays stable while its frequency moves. bp peaks at 1 whatever the q.
export class Svf {
  constructor(sr, f = 1000, q = 0.707) { this.sr = sr; this.a = this.b = this.lp = this.bp = this.hp = 0; this.set(f, q); }
  set(f, q) { const g = Math.tan(Math.PI * clamp(f, 5, this.sr * 0.45) / this.sr), k = 1 / q; this.g = g; this.k = k; this.d = 1 / (1 + g * (g + k)); return this; }
  run(x) {
    const hp = (x - (this.g + this.k) * this.a - this.b) * this.d, u = this.g * hp, bp = u + this.a, w = this.g * bp, lp = w + this.b;
    this.a = bp + u; this.b = lp + w; this.hp = hp; this.bp = bp * this.k; return this.lp = lp;
  }
}
// One ringing mode: frequency, seconds to fall by 60 dB, gain.
export class Mode {
  constructor(sr, f, t60, gain) { const r = Math.exp(-6.91 / (t60 * sr)); this.c = 2 * r * Math.cos(TAU * f / sr); this.r2 = r * r; this.g = gain * Math.sin(TAU * f / sr); this.y = this.z = 0; }
  run(x) { const v = x * this.g + this.c * this.y - this.r2 * this.z; this.z = this.y; this.y = v; return v; }
}
export class Pink { // about -3 dB per octave
  constructor(r) { this.r = r; this.a = this.b = this.c = 0; }
  run() { const w = this.r() * 2 - 1; this.a = 0.99765 * this.a + w * 0.0990460; this.b = 0.96300 * this.b + w * 0.2965164; this.c = 0.57000 * this.c + w * 1.0526913; return (this.a + this.b + this.c + w * 0.1848) * 0.22; }
}
// Slow random wander, 0..1, with a new target `rate` times a second. v is the latest value.
export class Drift {
  constructor(r, rate, sr) { this.r = r; this.step = rate / sr; this.t = 0; this.a = this.v = r(); this.b = r(); }
  run() { this.t += this.step; if (this.t >= 1) { this.t -= 1; this.a = this.b; this.b = this.r(); } const t = this.t; return this.v = this.a + (this.b - this.a) * t * t * (3 - 2 * t); }
}
// Blends `extra` samples past the end into the start, so noise loops without a seam.
export function seam(long, n) { const x = long.length - n, out = long.slice(0, n); for (let i = 0; i < x; i++) { const t = (i + 0.5) / x * Math.PI / 2; out[i] = long[i] * Math.sin(t) + long[n + i] * Math.cos(t); } return out; }
// Removes offset, rounds the loudest moments (drive), sets the peak, and fades the ends to exactly zero so that nothing clicks.
export function* finish(chans, sr, { peak = 0.9, fadeIn = 0.004, fadeOut = 0.25, loop = false, drive = 0 } = {}) {
  let m = 0; const n = chans[0].length, a = fadeIn * sr | 0, b = fadeOut * sr | 0, k = Math.exp(-TAU * 14 / sr);
  for (const c of chans) {
    if (loop) { let d = 0; for (const x of c) d += x; d /= n; for (let i = 0; i < n; i++) c[i] -= d; yield; }
    else { let x1 = 0, y = 0; yield* blocks(n, (i, e) => { for (; i < e; i++) { const x = c[i]; y = k * (y + x - x1); x1 = x; c[i] = y; } }); for (let i = 0; i < a; i++) c[i] *= smooth(0, a, i); for (let i = 0; i < b; i++) c[n - 1 - i] *= smooth(0, b, i); }
    yield* blocks(n, (i, e) => { for (; i < e; i++) { const v = Math.abs(c[i]); if (v > m) m = v; } });
  }
  const g = 1 / (m || 1), t = drive ? peak / Math.tanh(drive) : peak;
  for (const c of chans) yield* blocks(n, (i, e) => { if (drive) for (; i < e; i++) c[i] = Math.tanh(c[i] * g * drive) * t; else for (; i < e; i++) c[i] *= g * t; });
  return chans;
}
