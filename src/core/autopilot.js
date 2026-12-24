// Flies the opening for tests, critics and the attract mode. Writes the same state a player's hands would.
// It weaves over the cloud sea, drops to skim the tops, then keeps the creature beside it and boosts once to stay with the head.
const clamp = (x, a, b) => Math.min(Math.max(x, a), b), wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
export class Autopilot {
  constructor(ctx) { this.ctx = ctx; this.reset(); }
  reset() { this.x = 0; this.y = 0; }
  step(dt) {
    const { ctx } = this, f = ctx.flight, s = ctx.input.state, t = ctx.time, top = (a, d) => Math.max(ctx.env.cloudHeight(f.pos.x - Math.sin(f.yaw + a) * d, f.pos.z - Math.cos(f.yaw + a) * d), -70);
    const deck = Math.max(top(0, 0), top(0, 130), 0.7 * top(0, 260)), side = clamp((top(0.4, 330) - top(-0.4, 330)) / 160, -1, 1); // cloud tops here and ahead, and the lower way round a tower
    const low = t > 7 && t < 14.5, phase = ctx.director.phase;
    let course = 0.16 * Math.sin(t * 0.42), want = deck + (low ? 27 : 74), x, boost = false;
    const near = ctx.creature.project(f.pos), body = near.normal.y * -near.distance + f.pos.y, v = near.velocity, moving = Math.hypot(v.x, v.z);
    if ((phase === 'breach' || phase === 'free') && body > -60 && moving > 15 && near.distance < 1500) {
      const along = Math.atan2(-v.x, -v.z), toward = Math.atan2(near.normal.x, near.normal.z);
      course = along + wrap(toward - along) * clamp((near.distance - 120) / 260, -0.6, 0.6);
      want = Math.max(want, Math.min(body + 25, deck + 260)); boost = f.boosting ? f.boost > 0.02 : f.boost > 0.35 && (near.s > 0.35 && body > 60 || t > 33) && near.distance < 400;
    }
    x = clamp(-wrap(course - f.yaw) * 1.5 + 0.55 * side * (Math.max(top(0.2, 330), top(-0.2, 330)) > f.pos.y ? 1 : 0), -0.6, 0.6);
    const y = clamp((want - f.pos.y) * 0.014 - f.vel.y * 0.012, -0.6, 0.75), k = 1 - Math.exp(-dt * 2.5);
    this.x += (x - this.x) * k; this.y += (y - this.y) * k; s.x = this.x; s.y = this.y; s.boost = boost;
  }
}
