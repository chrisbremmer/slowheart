// Chase camera. Every spring runs in the fixed step and works in offsets from the glider, never on world positions, so the
// glider cannot judder against the camera at any frame rate. write() only copies the result once per frame.
import * as THREE from 'three';
import { Spring, DEG, clamp, mix, smooth, soft, softplus, wrap, wobble } from './spring.js';
const V3 = () => new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), SPAN = 10, CLEAR = 9, BETWEEN = [0.4, 0.7];
export class ChaseCamera {
  constructor(flight) {
    this.fl = flight; this.aspect = 16 / 9; this.pos = V3(); this.look = V3(); this.up = V3(); this.a = V3(); this.b = V3(); this.c = V3(); this.push = V3();
    this.s = {}; for (const k of ['yaw', 'pitch', 'roll', 'fov', 'orbit', 'pan', 'tilt', 'low', 'top', 'lift', 'vx', 'vy', 'vz', 'px', 'py', 'pz']) this.s[k] = new Spring(); this.trauma = this.tremor = 0;
  }
  reset() {
    const f = this.fl, s = this.s; for (const k in s) s[k].set(0);
    s.yaw.set(f.heading); s.fov.set(59); s.top.set(f.ctx.env.cloudHeight(f.pos.x, f.pos.z + 50)); s.vx.set(f.vel.x); s.vy.set(f.vel.y); s.vz.set(f.vel.z); this.trauma = this.tremor = 0; for (let i = 0; i < 90; i++) this.step(1 / 30); // settle
  }
  kick(amount) { this.trauma = Math.min(1, Math.max(this.trauma, amount) + amount * 0.15); }
  step(dt) {
    const f = this.fl, s = this.s, ctx = f.ctx, V = f.speed, heading = Math.atan2(f.vel.x, -f.vel.z), climb = Math.asin(clamp(f.vel.y / Math.max(V, 1), -1, 1));
    // Toward the creature: walk round the glider first, then turn the head a little. Less when the hands are busy.
    const bx = f.focus.x - f.pos.x, by = f.focus.y - f.pos.y, bz = f.focus.z - f.pos.z, flat = Math.hypot(bx, bz), off = wrap(Math.atan2(bx, -bz) - heading);
    const care = f.focusW * (1 - 0.45 * smooth(0.5, 1, Math.abs(f.handX.x))) * (1 - smooth(120 * DEG, 165 * DEG, Math.abs(off))) * smooth(20, 90, flat);
    s.orbit.to(soft(off * 0.62, 36 * DEG) * care, 1.3, 1, dt); s.pan.to(soft(off * 0.2, 9 * DEG) * care, 1.6, 1, dt);
    const rise = clamp(Math.atan2(by, Math.max(flat, 60)), -0.2, 0.9) * care; s.tilt.to(soft(rise * 0.5, 14 * DEG), 1.4, 1, dt); s.low.to(smooth(0.1, 0.6, rise), 1.2, 1, dt);
    s.yaw.toAngle(heading, 5.2, 1, dt); s.pitch.to(climb * 0.72, 4.2, 1, dt); s.roll.to(f.bank.x * 0.3, 4.5, 1, dt);
    s.vx.to(f.vel.x, 3.4, 1, dt); s.vy.to(f.vel.y, 3.4, 1, dt); s.vz.to(f.vel.z, 3.4, 1, dt);
    s.fov.to(mix(58, 84, smooth(48, 172, V)) + (f.boosting ? 3 : 0), 3.2, 1, dt);
    this.trauma *= Math.exp(-dt * 2.6); this.tremor += (this.trauma * this.trauma - this.tremor) * (1 - Math.exp(-dt * 28));

    const fov = s.fov.x, dir = s.yaw.x + s.orbit.x, size = mix(0.084, 0.072, smooth(60, 80, fov)), dist = SPAN / (size * 2 * Math.tan(fov * DEG / 2) * clamp(this.aspect, 1.25, 1.9));
    const cp = Math.cos(s.pitch.x), sp = Math.sin(s.pitch.x), fx = Math.sin(dir) * cp, fz = -Math.cos(dir) * cp;
    // Behind and above, plus the lag of a heavy camera: it is thrown outward in turns and left behind by a surge.
    const lag = this.c.set(s.vx.x - f.vel.x, s.vy.x - f.vel.y, s.vz.x - f.vel.z).multiplyScalar(0.33), L = lag.length(); if (L > 1e-3) lag.multiplyScalar(soft(L, 15) / L);
    const o = this.a.set(-fx * dist, -sp * dist + dist * mix(0.165, 0.13, s.low.x), -fz * dist).add(lag);
    // Stay on top of the cloud: the lens may touch the mist, never go under. The tops are read a fifth of a second ahead and
    // smoothed by the same time, so bumps do not reach the lens. A tower wall (much higher) is flown through, not climbed.
    const cx = f.pos.x + o.x + f.vel.x * 0.2, cz = f.pos.z + o.z + f.vel.z * 0.2, under = s.top.to(Math.min(ctx.env.cloudHeight(cx, cz), f.deck.x + 75), 10, 1, dt) + 5 - (f.pos.y + o.y);
    s.lift.to(soft(softplus(under, 3), 90) * (1 - smooth(80, 190, under)), 9, 1, dt); o.y += s.lift.x + soft(softplus(under - 4 - s.lift.x, 2), 14) * (1 - smooth(50, 170, under));
    // Off the hide: a soft push first, then a hard limit so it can never be inside.
    const p = this.pos.copy(f.pos).add(o); let tx = 0, ty = 0, tz = 0;
    if (f.hideDist < 190) { const h = ctx.creature.project(p), g = softplus(CLEAR + 5 - h.distance, 4); tx = h.normal.x * g; ty = h.normal.y * g; tz = h.normal.z * g;
      for (const u of BETWEEN) { const m = ctx.creature.project(this.b.lerpVectors(f.pos, p, u)), q = softplus(5 - m.distance, 2) * 0.9 / u; tx += m.normal.x * q; ty += m.normal.y * q; tz += m.normal.z * q; } } // nothing may come between camera and glider
    s.px.to(tx, 9, 1, dt); s.py.to(ty, 9, 1, dt); s.pz.to(tz, 9, 1, dt); p.x += s.px.x; p.y += s.py.x; p.z += s.pz.x;
    if (f.hideDist < 190) { const h = ctx.creature.project(p); if (h.distance < CLEAR) p.addScaledVector(h.normal, CLEAR - h.distance); }
    // Look where the path is going, tipped down so the glider sits under the horizon.
    const lead = wrap(heading - s.yaw.x) * 0.15, ya0 = dir + lead + s.pan.x, pa0 = s.pitch.x * 0.93 - 3.2 * DEG + s.tilt.x;
    // Whatever the camera had to dodge, the glider keeps its place in the lower middle: it may drift inside a soft box, not leave it.
    const gx = f.pos.x - p.x, gy = f.pos.y - p.y, gz = f.pos.z - p.z, half = fov * DEG / 2, wide = Math.atan(Math.tan(half) * clamp(this.aspect, 0.6, 1.9));
    const yg = Math.atan2(gx, -gz), pg = Math.atan2(gy, Math.hypot(gx, gz)), ya = yg - soft(wrap(yg - ya0), wide * 0.36), mid = -0.3 * half, pa = pg - mid - soft(pg - pa0 - mid, half * 0.27);
    // Shake: turned, not slid, and always a smooth curve in time.
    const T = f.time * 13, k = this.tremor, b = f.buffet * 0.0011 * smooth(50, 140, V), yaw = ya + wobble(T, 1) * (k * 0.045 + b), pit = pa + wobble(T * 1.13, 2) * (k * 0.05 + b);
    this.look.set(Math.sin(yaw) * Math.cos(pit), Math.sin(pit), -Math.cos(yaw) * Math.cos(pit));
    this.up.copy(Y).applyAxisAngle(this.look, s.roll.x + wobble(T * 0.87, 3) * k * 0.06);
  }
  write(camera) {
    this.aspect = camera.aspect; camera.position.copy(this.pos); camera.up.copy(this.up); camera.lookAt(this.a.copy(this.pos).add(this.look));
    if (Math.abs(camera.fov - this.s.fov.x) > 1e-4) { camera.fov = this.s.fov.x; camera.updateProjectionMatrix(); }
  }
}
