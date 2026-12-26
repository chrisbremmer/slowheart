// Flies the opening for tests, critics and the attract mode. Writes the same state a player's hands would.
// It weaves over the clouds, dips to skim them, then holds its line while the creature leaps beside it, as the leap is staged
// for someone who does. After that it picks a sunlit, open course for the next one. It leans off the flank when that comes close, and climbs a little for the view.
import * as THREE from 'three';
import { SUN_DIR } from './shared.js';
const A = new THREE.Vector3(), B = new THREE.Vector3();
const BERTH = 110; // metres of clear air it likes between itself and the hide: outside the reach of most of what grows and hangs there
const clamp = (x, a, b) => Math.min(Math.max(x, a), b), smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
export class Autopilot {
  constructor(ctx) { this.ctx = ctx; this.reset(); }
  reset() { this.x = 0; this.y = 0; this.mix = 0; this.heading = 0; this.dodge = 0; this.off = 0; this.burst = false; this.show = false; }
  // The course, up to 63 degrees to either side, whose stretch from 1400 to 3000 m ahead has most sun, cloud below and no towers. A small price for turning.
  brightest() {
    const { env, flight: f } = this.ctx; if (!env.blocked) return this.heading; let best = -1e9, at = this.heading;
    for (let i = -5; i <= 5; i++) {
      const yaw = this.heading + i * 0.22, sx = -Math.sin(yaw), cz = -Math.cos(yaw); let sum = -0.25 * Math.abs(i);
      for (let d = 200; d <= 3000; d += 200) { const x = f.pos.x + sx * d, z = f.pos.z + cz * d, h = env.cloudHeight(x, z); if (h > 110) sum -= 1.2; if (d < 1400) continue; if (h < -90) sum -= 0.7; A.set(x, 160, z); B.copy(A).addScaledVector(SUN_DIR, 5000); sum += 1 - env.blocked(A, B); }
      if (sum > best) { best = sum; at = yaw; }
    }
    return at;
  }
  step(dt) {
    const { flight: f, creature, env, time: t, input, director } = this.ctx, s = input.state, k = r => 1 - Math.exp(-dt * r), px = f.pos.x, pz = f.pos.z;
    const top = (a, d) => Math.max(env.cloudHeight(px - Math.sin(f.yaw + a) * d, pz - Math.cos(f.yaw + a) * d), -60), reach = Math.max(1, f.speed / 75);
    // The highest cloud on the way, and which side is lower when it is a tower.
    const ground = Math.max(top(0, 0), top(0, 90 * reach), top(0, 180 * reach), top(0, 270 * reach)), tall = smooth(40, 160, Math.max(top(0, 420 * reach), ground) - f.pos.y); let turn = 0;
    if (tall > 0) { turn = top(-0.64, 380 * reach) < top(0.64, 380 * reach) ? -0.8 : 0.8; if (this.dodge * turn < -0.05) turn = -turn; }
    this.dodge += (turn * tall - this.dodge) * k(2);
    // A lazy weave, high, with a dip to the cloud tops now and then. Steadier while there is something to look at.
    const p = creature.project(f.pos), d = p.distance, n = p.normal, body = f.pos.y - n.y * d, up = director.phase === 'breach' && t > 12 && d < 900 && body > -90;
    if (up && d < 500) this.show = true; else if (this.show && director.phase !== 'breach') { this.show = false; this.heading = f.seek?.known ? f.yaw : this.brightest(); }
    // Once the tail is under it follows the animal: toward the nearest part of its back, so that the quiet stretch is flown over it and not a mile away.
    const sk = f.seek; if (!up && !this.show && director.phase === 'free' && t > 17 && sk?.known) this.heading += wrap(f.yaw + sk.bearing - this.heading) * k(0.35) * smooth(300, 700, sk.distance);
    this.mix += ((up ? 1 : 0) - this.mix) * k(0.6); const free = 1 - this.mix, dip = (smooth(3.5, 7.5, t) * smooth(11.5, 9, t) + (t > 60 ? smooth(0.45, 0.8, Math.sin(t * 0.16)) : 0)) * free;
    // Near the flank: turn off it, or go under or over when it hangs above or below.
    const close = body > -90 ? smooth(BERTH + 40, BERTH - 50, d) : 0, side = n.x * Math.cos(f.yaw) - n.z * Math.sin(f.yaw); this.off += (clamp(side * 1.4, -1, 1) * close - this.off) * k(1.5);
    const yaw = this.heading + 0.2 * Math.sin(t * 0.42) * (0.35 + 0.65 * free) + this.dodge - 0.6 * this.off, y = ground + 80 - 60 * dip + 45 * this.mix * (1 - close * smooth(0.2, -0.4, n.y));
    const wantX = clamp(-wrap(yaw - f.yaw) * 1.7 + f.rate * 0.7, -0.8, 0.8), climb = Math.atan2(y - f.pos.y, 170) - f.pitch * 0.3; this.x += (wantX - this.x) * k(5); this.y += (clamp(climb * 1.6, -0.8, 0.8) - this.y) * k(5);
    // Between breaches: a burst over the cloud tops when there is charge to spend.
    if (this.burst) { if (f.boost < 0.04 || up) this.burst = false; } else if (t > 60 && this.mix < 0.05 && dip > 0.9 && f.boost > 0.8) this.burst = true;
    s.x = this.x; s.y = this.y; s.boost = this.burst; s.tether = false;
  }
}
