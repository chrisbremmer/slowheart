// Small tools shared by the flight and the camera. Every spring is solved exactly for its step, so the step size never shows.
export const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
export const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
// max(x, 0) with a round corner of width w.
export const softPlus = (x, w) => { const t = x / w; return t > 20 ? x : t < -20 ? 0 : w * Math.log1p(Math.exp(t)); };

// A mass on a spring. w is how fast (rad/s), z how damped (up to 1, no overshoot).
export class Spring {
  constructor(x = 0) { this.x = x; this.v = 0; }
  set(x) { this.x = x; this.v = 0; return x; }
  to(target, w, z, dt) {
    const d = this.x - target, e = Math.exp(-z * w * dt);
    if (z >= 1) { const c = this.v + w * d; this.x = target + e * (d + c * dt); this.v = e * (this.v - c * w * dt); return this.x; }
    const q = w * Math.sqrt(1 - z * z), s = Math.sin(q * dt), c = Math.cos(q * dt), v = this.v;
    this.x = target + e * (d * c + (v + z * w * d) / q * s);
    this.v = e * (v * c - (z * w * v + w * w * d) / q * s);
    return this.x;
  }
}

// Seeded gradient noise over time, about -1..1, smooth to the second derivative.
const grad = (i, seed) => { let h = Math.imul(i | 0, 374761393) + Math.imul(seed | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h & 0xffff) / 32767.5 - 1; };
export const noise = (t, seed) => { const i = Math.floor(t), f = t - i, u = f * f * f * (f * (f * 6 - 15) + 10), a = grad(i, seed) * f, b = grad(i + 1, seed) * (f - 1); return 2.1 * (a + (b - a) * u); };
