// Springs solved exactly over a step, so a long step and many short ones land in the same place.
export class Spring {
  constructor(x = 0) { this.x = x; this.v = 0; }
  set(x, v = 0) { this.x = x; this.v = v; return this; }
  // w: natural frequency in rad/s. z: damping ratio, 1 is critical. A target moving at a steady rate is followed 2z/w seconds late.
  to(target, w, z, dt) {
    const y = this.x - target, v = this.v, e = Math.exp(-z * w * dt);
    if (z >= 0.9999) { const k = v + w * y; this.x = target + e * (y + k * dt); this.v = e * (v - k * w * dt); }
    else { const d = w * Math.sqrt(1 - z * z), c = Math.cos(d * dt), s = Math.sin(d * dt) / d; this.x = target + e * (y * c + (v + z * w * y) * s); this.v = e * (v * c - (z * w * v + w * w * y) * s); }
    return this.x;
  }
  // The same for an angle: takes the short way round.
  toAngle(target, w, z, dt) { this.x += Math.round((target - this.x) / TAU) * TAU; return this.to(target, w, z, dt); }
}
export const TAU = Math.PI * 2, DEG = Math.PI / 180;
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const wrap = a => a - Math.round(a / TAU) * TAU;
export const soft = (x, m) => m * Math.tanh(x / m);                    // x near zero, never past m
export const softplus = (x, k) => x > 8 * k ? x : x < -8 * k ? 0 : k * Math.log(1 + Math.exp(x / k)); // max(x, 0) with a round corner
// Smooth repeatable wobble in about -1..1. A function of time only, so frame rate cannot change it.
export const wobble = (t, seed) => 0.5 * Math.sin(t * 1.00 + seed * 1.7) + 0.3 * Math.sin(t * 2.37 + seed * 4.1) + 0.2 * Math.sin(t * 4.83 + seed * 2.9);
