// Flies the opening for tests, critics and the attract mode. Writes the same state a player's hands would: x banks, y asks for a climb angle.
const clamp = (x, m) => Math.max(-m, Math.min(m, x));
export class Autopilot {
  constructor(ctx) { this.ctx = ctx; }
  reset() {}
  step(dt) {
    const f = this.ctx.flight, s = this.ctx.input.state, t = this.ctx.time, top = this.ctx.env.cloudHeight(f.pos.x + f.vel.x * 1.5, f.pos.z + f.vel.z * 1.5);
    // A lazy weave, back to the first heading; keep a berth of about 80 m from the body.
    let x = Math.sin(t * 0.35) * 0.2 + f.yaw * 0.7; const d = f.hideDist ?? Infinity;
    if (d < 90) x += clamp(f.hideN.dot(f.right) * (90 - d) * 0.02, 0.8);
    // Down to brush the cloud tops, up again before the breach.
    const dip = t > 6 && t < 12.5 ? 1 : 0, want = top + 80 - 58 * dip;
    s.x = clamp(x, 1); s.y = clamp((want - f.pos.y) * 0.022 - f.vel.y * 0.012, 0.6); s.boost = false;
  }
}
