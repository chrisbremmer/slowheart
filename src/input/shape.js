// Shared maths for the controls. Every device ticks at one fixed rate, so feel never depends on the display.
export const TICK = 1 / 240;
export const clamp1 = v => v < -1 ? -1 : v > 1 ? 1 : v;
export const ease = tau => 1 - Math.exp(-TICK / tau); // share of the gap closed per tick
// Gentle slope through the middle, full authority at the ends. soft = slope at the centre.
export const curve = (v, soft) => { v = clamp1(v); return v * (soft + (1 - soft) * v * v); };
// Radial dead zone, rescaled so it starts from zero at its edge. Returns the factor to multiply both axes by.
export const deadZone = (x, y, inner, outer) => { const m = Math.hypot(x, y); return m <= inner ? 0 : Math.min(1, (m - inner) / (outer - inner)) / m; };

// One action (boost, tether) held by any number of sources on a device. A press made outside play stays masked until it is
// let go, so the click or key that starts or resumes the game never also boosts. A tap shorter than a frame still counts.
export class Action {
  constructor() { this.down = new Set(); this.masked = new Set(); this.latch = 0; }
  set(source, on, live) {
    if (!on) { this.down.delete(source); this.masked.delete(source); return; }
    if (this.down.has(source)) return;
    this.down.add(source); if (live) this.latch = 0.07; else this.masked.add(source);
  }
  tick() { if (this.latch > 0) this.latch -= TICK; }
  mask() { for (const s of this.down) this.masked.add(s); this.latch = 0; }
  release() { this.down.clear(); this.masked.clear(); this.latch = 0; }
  get on() { return this.latch > 0 || this.down.size > this.masked.size; }
}
