// Flies the opening for tests, critics and the attract mode. Writes the same state a player's hands would.
// It weaves over the clouds, dips to skim them, then slides in beside whatever part of the creature is up and ahead.
import * as THREE from 'three';
const clamp = (x, a, b) => Math.min(Math.max(x, a), b), smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
export class Autopilot {
  constructor(ctx) { this.ctx = ctx; this.aim = new THREE.Vector3(); this.reset(); }
  reset() { this.x = 0; this.y = 0; this.burst = false; this.mix = 0; this.heading = 0; this.dodge = 0; this.side = 0; this.aim.set(0, 0, 0); }
  step(dt) {
    const { flight: f, creature, env, time: t, input } = this.ctx, s = input.state, fx = -Math.sin(f.yaw), fz = -Math.cos(f.yaw), px = f.pos.x, pz = f.pos.z;
    // The highest cloud on the way, and which side is lower when it is a tower.
    let ground = Math.max(env.cloudHeight(px, pz), -60); const reach = Math.max(1, f.speed / 75);
    for (let r = 90; r <= 270; r += 90) ground = Math.max(ground, env.cloudHeight(px + fx * r * reach, pz + fz * r * reach));
    const wall = env.cloudHeight(px + fx * 420 * reach, pz + fz * 420 * reach), tall = smooth(40, 160, Math.max(wall, ground) - f.pos.y); let turn = 0;
    if (tall > 0) { const R = 380 * reach, a = env.cloudHeight(px + (fx * 0.8 + fz * 0.6) * R, pz + (fz * 0.8 - fx * 0.6) * R), b = env.cloudHeight(px + (fx * 0.8 - fz * 0.6) * R, pz + (fz * 0.8 + fx * 0.6) * R); turn = a < b ? 0.8 : -0.8; if (this.dodge * turn < -0.05) turn = -turn; }
    this.dodge += (turn * tall - this.dodge) * (1 - Math.exp(-dt * 2));
    // Free line: a lazy weave, high, with a dip to the cloud tops now and then.
    const dip = smooth(5, 8, t) * smooth(13, 10.5, t) + (t > 60 ? smooth(0.45, 0.8, Math.sin(t * 0.16)) : 0);
    let yaw = this.heading + 0.22 * Math.sin(t * 0.42) + this.dodge, y = ground + 80 - 68 * dip;
    // Beside the creature: aim at a piece of body that is out of the clouds, best a little ahead, else come round to it. Hold off its near flank.
    const d = creature.spine.data; let best = -1, cost = 1e9;
    for (let i = 2; i < 118; i += 2) {
      const o = i * 4, dx = d[o] - px, dy = d[o + 1], dz = d[o + 2] - pz, ahead = dx * fx + dz * fz, far = Math.hypot(dx, dz); if (dy < 25 || far > 1100) continue;
      const c = Math.abs(ahead - 170) * (ahead < 40 ? 1.8 : 1) + 0.6 * Math.abs(far - Math.abs(ahead)) + 0.5 * Math.max(0, dy - 300); if (c < cost) { cost = c; best = i / 127; }
    }
    this.mix += ((best >= 0 ? 1 : 0) - this.mix) * (1 - Math.exp(-dt * 0.9)); let gap = 0;
    if (best >= 0) {
      const p = creature.project(f.pos); if (this.side === 0) this.side = p.theta < 0 ? -1 : 1; if (p.theta * this.side < -0.5 && Math.abs(p.theta) < 2.6) this.side = -this.side;
      const h = creature.surface(best, this.side * clamp(Math.abs(p.theta), 0.95, 1.8)), off = 44 + 16 * Math.sin(t * 0.5) + 130 * smooth(0.78, 0.92, best) + 45 * smooth(28, 6, f.hide), k = 1 - Math.exp(-dt * 2.5);
      const ax = h.point.x + h.normal.x * off, ay = h.point.y + h.normal.y * off, az = h.point.z + h.normal.z * off; if (this.aim.lengthSq() === 0) this.aim.set(ax, ay, az);
      this.aim.x += (ax - this.aim.x) * k; this.aim.y += (ay - this.aim.y) * k; this.aim.z += (az - this.aim.z) * k;
    } else this.side = 0;
    if (this.mix > 0.02 && this.aim.lengthSq() > 0) { const dx = this.aim.x - px, dz = this.aim.z - pz; gap = dx * fx + dz * fz; yaw += wrap(Math.atan2(-dx, -dz) - yaw) * this.mix; y += (Math.max(this.aim.y, ground + 12) - y) * this.mix; if (best >= 0) this.heading = yaw - this.dodge; }
    const e = wrap(yaw - f.yaw), wantX = clamp(-e * 1.7 + f.rate * 0.7, -0.8, 0.8), climb = Math.atan2(y - f.pos.y, 150) - f.pitch * 0.25, wantY = clamp(climb * 1.8, -0.9, 0.9), k = 1 - Math.exp(-dt * 5);
    this.x += (wantX - this.x) * k; this.y += (wantY - this.y) * k; s.x = this.x; s.y = this.y;
    // Boost only to catch up: the point of the flight is to stay beside it.
    if (this.burst ? f.boost < 0.03 || gap < 70 : f.boost > 0.45 && best > 0 && gap > 150 && Math.abs(e) < 0.35) this.burst = !this.burst;
    s.boost = this.burst; s.tether = false;
  }
}
