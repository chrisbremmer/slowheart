// The player as the creature sees them: where they are, how fast, and the course they are on, without every weave of the nose.
// The creature lays its leap to clear the line the player holds and gives it up when that line moves. A hand on the stick is never
// still, so with the bare heading it gave up again and again and never came. A real turn still moves the course, and it plans anew.
const wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const EASE = 1.2;      // seconds over which the heading is averaged
export const GATHER = 5;      // from this long before a breach until the tail is in, the course only follows a turn that goes past SLACK
const SLACK = 0.45;    // radians

export class Pilot {
  constructor(ctx) {
    this.ctx = ctx; const self = this;
    this.view = Object.create(ctx, { flight: { get: () => ctx.flight ? self : undefined } }); // ctx for the creature: all the same but this
    this.reset();
  }
  get pos() { return this.ctx.flight.pos; }
  get speed() { return this.ctx.flight.speed; }
  reset() { this.mean = this.yaw = undefined; this.slack = 0; }
  step(dt, gathering) {
    const now = this.ctx.flight.yaw; if (this.mean === undefined) { this.mean = this.yaw = now; return; }
    this.mean += wrap(now - this.mean) * Math.min(1, dt / EASE); const off = wrap(this.mean - this.yaw), slack = gathering ? SLACK : 0;
    this.slack = this.slack > slack ? Math.max(slack, this.slack - dt * 0.3) : slack; // given back slowly, so that the course never jumps
    if (Math.abs(off) > this.slack) this.yaw += off - Math.sign(off) * this.slack;
  }
}
