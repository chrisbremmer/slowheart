// Springs solved exactly over a step, so the feel does not change with the frame rate. No allocation.
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
export const ease = (rate, h) => 1 - Math.exp(-rate * h);          // share of the gap closed in h seconds

export class Spring {
  constructor(x = 0) { this.x = x; this.v = 0; }
  set(x) { this.x = x; this.v = 0; return this; }
  // w: natural frequency (rad/s), z: damping ratio (1 = no overshoot), target held for the step.
  step(target, w, z, h) {
    const d = this.x - target, v = this.v;
    if (z >= 0.999) { const c = v + w * d, e = Math.exp(-w * h); this.x = target + (d + c * h) * e; this.v = (v - c * w * h) * e; }
    else { const a = z * w, q = w * Math.sqrt(1 - z * z), e = Math.exp(-a * h), s = Math.sin(q * h), c = Math.cos(q * h), b = (v + a * d) / q; this.x = target + e * (d * c + b * s); this.v = e * (v * c - (a * v + w * w * d) / q * s); }
    return this.x;
  }
}
// Smooth seeded wobble in -1..1 made of a few unrelated sines. Nothing faster than about 9 Hz, so it stays fluid at 60 Hz.
export const wobble = (t, k) => 0.5 * Math.sin(t * 23.1 + k * 1.7) + 0.3 * Math.sin(t * 37.7 + k * 4.1) + 0.2 * Math.sin(t * 54.3 + k * 9.2);
export const sway = (t, k) => 0.6 * Math.sin(t * 0.83 + k * 2.3) + 0.4 * Math.sin(t * 1.37 + k * 5.1);
