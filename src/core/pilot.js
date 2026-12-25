// The player as the creature sees them: where they are, how fast, and the course they are on, without every weave of the nose.
// The creature lays its leap to clear the line the player holds and gives it up when that line moves. A hand on the stick is never
// still, so with the bare heading it gave up again and again and never came. A real turn still moves the course, and it plans anew.
const wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const EASE = 1.2;      // seconds over which the heading is averaged
const GATHER = 5;      // from this long before a breach until the tail is in, the course only follows a turn that goes past SLACK
const SLACK = 0.45;    // radians
const SETTLE = 2;    // seconds: until the breach is called the course still eases to the true one inside the slack, or the rest of a turn just flown would stay as an error and the leap would pass wide
const LATE = 5, LOOSER = 0.3; // a breach that has not shown this long after its call: every second more, this much more slack, until it comes even to a player who circles

export class Pilot {
  constructor(ctx) {
    this.ctx = ctx; const self = this;
    this.view = Object.create(ctx, { flight: { get: () => ctx.flight ? self : undefined } }); // ctx for the creature: all the same but this
    this.reset();
  }
  get pos() { return this.ctx.flight.pos; }
  get speed() { return this.ctx.flight.speed; }
  // The bare truth, for the moment the leap is placed: the way they move now, and how fast that turns, radians a second.
  get heading() { return this.now; }
  reset() { this.mean = this.yaw = this.now = undefined; this.rate = 0; this.slack = 0; }
  // left: seconds to the next breach. since: seconds from the call of one that is still to show, 0 when it is out, less than 0 when none is under way.
  step(dt, left, since) {
    const f = this.ctx.flight, v = f.vel, now = f.yaw, way = v && Math.hypot(v.x, v.z) > 5 ? Math.atan2(-v.x, -v.z) : now; if (this.now === undefined) this.now = way; else if (dt > 0) { this.rate += (Math.max(-2, Math.min(2, wrap(way - this.now) / dt)) - this.rate) * Math.min(1, dt / 0.3); this.now = way; }
    if (this.mean === undefined) { this.mean = this.yaw = now; return; }
    this.mean += wrap(now - this.mean) * Math.min(1, dt / EASE); const off = wrap(this.mean - this.yaw), slack = since > 0 ? SLACK + LOOSER * Math.max(0, since - LATE) : since === 0 || left < GATHER ? SLACK : 0;
    this.slack = this.slack > slack ? Math.max(slack, this.slack - dt * 0.3) : slack; // given back slowly, so that the course never jumps
    if (Math.abs(off) > this.slack) this.yaw += off - Math.sign(off) * this.slack;
    else if (since < 0) this.yaw += off * Math.min(1, dt / SETTLE);
  }
}
