// Flies the opening for tests, critics and the attract mode. Writes the same state a player's hands would.
// It weaves over the clouds, dips to skim them, then slides in beside whatever part of the creature is up and ahead.
import * as THREE from 'three';
const clamp = (x, a, b) => Math.min(Math.max(x, a), b), smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
export class Autopilot {
  constructor(ctx) { this.ctx = ctx; this.aim = new THREE.Vector3(); this.reset(); }
  reset() { this.x = 0; this.y = 0; this.burst = false; this.mix = 0; this.heading = 0; this.aim.set(0, 0, 0); }
  step(dt) {
    const { flight: f, creature, env, time: t, input } = this.ctx, s = input.state, ground = Math.max(env.cloudHeight(f.pos.x, f.pos.z), -60);
    // Free line: a lazy weave, high, with a dip to the cloud tops now and then.
    const dip = smooth(5, 8, t) * smooth(13, 10.5, t) + (t > 60 ? smooth(0.45, 0.8, Math.sin(t * 0.16)) : 0);
    let yaw = this.heading + 0.22 * Math.sin(t * 0.42), y = ground + 80 - 68 * dip;
    // Beside the creature: find the piece of body that is out of the clouds and a little ahead, and hold off its near side.
    const d = creature.spine.data, fx = -Math.sin(f.yaw), fz = -Math.cos(f.yaw); let best = -1, cost = 1e9;
    for (let i = 2; i < 118; i += 2) { const o = i * 4, dx = d[o] - f.pos.x, dy = d[o + 1], dz = d[o + 2] - f.pos.z, ahead = dx * fx + dz * fz, far = Math.hypot(dx, dz); if (dy < 25 || far > 900 || ahead < 40) continue; const c = Math.abs(ahead - 190) + 0.5 * Math.abs(far - ahead) + 0.4 * Math.max(0, dy - 330); if (c < cost) { cost = c; best = i / 127; } }
    this.mix += ((best >= 0 ? 1 : 0) - this.mix) * (1 - Math.exp(-dt * 0.9));
    if (best >= 0) {
      const p = creature.project(f.pos), side = Math.abs(p.theta) < 0.35 ? 0.35 * (Math.sign(p.theta) || 1) : clamp(p.theta, -1.7, 1.7), h = creature.surface(best, side), off = 30 + 14 * Math.sin(t * 0.5), k = 1 - Math.exp(-dt * 2.5);
      const ax = h.point.x + h.normal.x * off, ay = h.point.y + h.normal.y * off, az = h.point.z + h.normal.z * off; if (this.aim.lengthSq() === 0) this.aim.set(ax, ay, az);
      this.aim.x += (ax - this.aim.x) * k; this.aim.y += (ay - this.aim.y) * k; this.aim.z += (az - this.aim.z) * k;
    }
    if (this.mix > 0.02 && this.aim.lengthSq() > 0) { const dx = this.aim.x - f.pos.x, dz = this.aim.z - f.pos.z; yaw += wrap(Math.atan2(-dx, -dz) - yaw) * this.mix; y += (Math.max(this.aim.y, ground + 12) - y) * this.mix; if (best >= 0) this.heading = yaw; }
    const e = wrap(yaw - f.yaw), wantX = clamp(-e * 2.1 + f.rate * 0.45, -1, 1), climb = Math.atan2(y - f.pos.y, 150) - f.pitch * 0.25, wantY = clamp(climb * 1.8, -0.9, 0.9), k = 1 - Math.exp(-dt * 6);
    this.x += (wantX - this.x) * k; this.y += (wantY - this.y) * k; s.x = this.x; s.y = this.y;
    if (this.burst ? f.boost < 0.03 : f.boost > 0.5 && best >= 0 && Math.hypot(this.aim.x - f.pos.x, this.aim.z - f.pos.z) > 60 && Math.abs(e) < 0.35 && Math.abs(this.x) < 0.5) this.burst = !this.burst;
    s.boost = this.burst; s.tether = false;
  }
}
