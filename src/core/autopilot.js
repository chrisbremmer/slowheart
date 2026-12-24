// Flies the opening for tests, critics and the attract mode. Writes the same state a player's hands would.
export class Autopilot {
  constructor(ctx) { this.ctx = ctx; }
  reset() {}
  step(dt) { const f = this.ctx.flight, s = this.ctx.input.state, want = 80 + this.ctx.env.cloudHeight(f.pos.x, f.pos.z); s.x = Math.sin(this.ctx.time * 0.35) * 0.18 + f.yaw * 0.6; s.y = Math.max(-0.6, Math.min(0.6, (want - f.pos.y) * 0.02)); s.boost = false; }
}
