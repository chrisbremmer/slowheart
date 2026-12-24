// The chase camera: an operator with a heavy rig, not a stick on the tail. Four habits, each on its own spring:
//   boom    where the rig hangs behind the glider; late in turns, so it swings wide and shows the wing
//   mass    acceleration leaves it behind: boost pulls away from it, hard turns throw it outward
//   lens    opens with speed while the rig closes in, so the glider keeps its size and the world stretches
//   eye     composes the glider low in the frame, and gives the creature the rest of it when there is something to see
// It runs in the fixed simulation steps with the glider, so the two never drift apart by a part of a frame.
import * as THREE from 'three';
import { clamp, lerp, smooth, wrap, ease, softPlus, Spring, noise } from './maths.js';

const DEG = Math.PI / 180, SPAN = 10;
const LENS = [58, 81], SIZE = [0.086, 0.073];       // field of view, and share of the frame width the span fills, at cruise and flat out
const TILT = 0.29, LOW = 0.36;                      // the rig looks down on the glider by this much, and holds it this far below centre
const EYES = 14;                                    // points along the body the operator watches

export class ChaseCamera {
  constructor(ctx, body) {
    this.ctx = ctx; this.b = body; this.steady = false; // steady: no shake, for tests and for players who ask for less motion
    this.pos = new THREE.Vector3(); this.quat = new THREE.Quaternion(); this.e = new THREE.Euler(0, 0, 0, 'YXZ');
    this.d = new THREE.Vector3(); this.m = new THREE.Vector3(); this.poi = new THREE.Vector3(); this.want = new THREE.Vector3();
    const S = () => new Spring(); this.boomYaw = S(); this.boomPitch = S(); this.fov = S(); this.dist = S(); this.tilt = S(); this.roll = S(); this.lead = S();
    this.mass = [S(), S(), S()]; this.push = [S(), S(), S()]; this.watch = S(); this.poiYaw = S(); this.poiPitch = S(); this.lookYaw = S(); this.lookPitch = S(); this.orbit = S(); this.floor = S(); this.lift = S();
  }
  reset() {
    for (const k in this) if (this[k] instanceof Spring) this[k].set(0);
    for (const s of [...this.mass, ...this.push]) s.set(0);
    this.t = 0; this.trauma = 0; this.felt = 0; this.rumble = 0; this.excite = 0; this.seen = 0;
    this.boomYaw.set(this.b.yaw); this.fov.set(LENS[0]); this.tilt.set(TILT); this.dist.set(this.reach(LENS[0], SIZE[0]));
    this.lookPitch.set(Math.atan(LOW * Math.tan(LENS[0] * DEG / 2))); this.floor.set(this.b.deck.x);
    this.step(1e-6);
  }
  // Distance at which the span fills this share of the frame.
  reach(fov, share) { return SPAN / (2 * Math.tan(fov * DEG / 2) * this.aspect() * share); }
  aspect() { return clamp(this.ctx.camera?.aspect || 16 / 9, 1.25, 2.4); }
  kick(a) { this.trauma = clamp(Math.max(this.trauma, a) + 0.2 * Math.min(this.trauma, a), 0, 1); }
  breach() { this.excite = 1; }

  step(dt) {
    const b = this.b, G = b.pos, v = b.speed, path = b.path, P = this.pos, d = this.d; this.t += dt;
    const fast = smooth(60, 165, v);
    // Lens first, since the distance hangs on it.
    const fov = clamp(this.fov.to(lerp(LENS[0], LENS[1], fast) + 5 * this.watch.x * (1 - fast) + 3 * b.surge, 2.7, 0.8, dt), 54, 86);
    const tanV = Math.tan(fov * DEG / 2), tanH = tanV * this.aspect();
    const dist = this.dist.to(this.reach(fov, lerp(SIZE[0], SIZE[1], fast) - 0.004 * this.watch.x) * (1 + 0.07 * b.surge), 3.2, 1, dt);

    // Boom.
    const heading = b.yaw + wrap(Math.atan2(-path.x, -path.z) - b.yaw) * smooth(0.05, 0.3, Math.hypot(path.x, path.z));
    const by = this.boomYaw.to(heading, 4.1, 0.95, dt), bp = this.boomPitch.to(Math.asin(clamp(path.y, -1, 1)) * (path.y > 0 ? lerp(0.62, 0.35, this.watch.x) : 0.92), 3.1, 1, dt);
    const orbit = this.orbit.to(clamp(0.34 * this.poiYaw.x, -0.44, 0.44) * this.watch.x, 0.9, 1, dt);
    const tilt = this.tilt.to(lerp(TILT, 0.215, this.watch.x) + 0.13 * smooth(-0.1, -0.6, path.y), 1.8, 1, dt);
    const yaw = by + orbit, pitch = clamp(bp - tilt, -1.3, 0.6), cp = Math.cos(pitch);
    d.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);

    // Mass. Along the path it is heavy, across it lighter.
    const a = b.accel, al = clamp(a.dot(path), -60, 60), w = 2.5; let i = 0;
    for (const k of ['x', 'y', 'z']) this.mass[i].to(-(0.45 * clamp(a[k] - path[k] * al, -90, 90) + 0.85 * al * path[k]) / (w * w), w, 0.92, dt), i++;
    P.copy(G).addScaledVector(d, -dist); P.x += this.mass[0].x; P.y += this.mass[1].x; P.z += this.mass[2].x;
    this.keepClear(dt); this.keepAbove(dt);

    // Eye: from where the rig ended up, turn until the glider sits where the picture wants it.
    d.copy(G).sub(P); const far = d.length() || 1, gy = Math.atan2(-d.x, -d.z), gp = Math.asin(clamp(d.y / far, -1, 1));
    this.observe(gy, gp, dt);
    const see = this.watch.x, side = Math.atan(0.36 * tanH), low = Math.atan(LOW * tanV), lower = Math.atan(0.64 * tanV);
    const tp = this.poiPitch.x, lead = this.lead.to(b.turn * 0.17, 3, 1, dt);
    const ly = this.lookYaw.to(clamp(0.5 * this.poiYaw.x, -side, side) * see, 1.25, 1, dt), lp = this.lookPitch.to(low + (clamp(low + 0.36 * Math.max(0, tp - 0.2) + 0.5 * Math.min(0, tp + 0.1), 0.09, lower) - low) * see, 1.6, 1, dt);
    const roll = this.roll.to(b.roll * lerp(0.3, 0.2, see), 3.4, 0.9, dt);

    // Hands: slow breathing always, a tremble with speed and closeness, and the shake others ask for.
    this.trauma *= Math.exp(-dt * 0.9); this.trauma = Math.max(0, this.trauma - 0.42 * dt);
    this.felt += (this.trauma - this.felt) * ease(28, dt);
    this.rumble += (Math.max(0.55 * b.buffet, 0.35 * smooth(95, 170, v), 0.4 * b.surge, 0.4 * this.watch.x * smooth(170, 30, b.hide ? b.hide.distance : 1e4)) - this.rumble) * ease(5, dt);
    const T = this.t, k = this.steady ? 0 : this.felt ** 1.6 + 0.11 * this.rumble, h = 0.0032;
    this.e.set(gp + lp + h * noise(T * 0.31, 11) + 0.021 * k * noise(T * 8.3, 12) + 0.012 * k * noise(T * 3.1, 15),
      gy + ly + lead + h * noise(T * 0.27, 13) + 0.018 * k * noise(T * 7.4, 14), roll + 0.8 * h * noise(T * 0.23, 16) + 0.026 * k * noise(T * 6.1, 17));
    this.quat.setFromEuler(this.e); this.lens = fov;
  }

  // Where is the creature, and is it worth a look? A weighted middle of whatever stands out of the clouds, the head first.
  observe(gy, gp, dt) {
    const s = this.ctx.creature.spine, P = this.pos, q = this.poi.set(0, 0, 0), D = s.data, n = D.length / 16; let sum = 0, all = 0, ax = 0, az = 0, al = 0;
    for (let i = 0; i < EYES; i++) {
      const j = Math.round((0.01 + 0.8 * i / (EYES - 1)) * (n - 1)) * 4, x = D[j] - P.x, y = D[j + 1] - P.y, z = D[j + 2] - P.z, l = Math.hypot(x, y, z) || 1;
      const ahead = smooth(-0.85, 0.1, (-Math.sin(gy) * x - Math.cos(gy) * z) / l), out = smooth(-45 - 70 * this.excite, 60, D[j + 1] - this.floor.x);
      const u = out * Math.exp(-l / 750) * (1.5 - i / EYES), w = u * ahead; all += u; ax += x * u; az += z * u; al += l * u; sum += w; q.x += x / l * w; q.y += y / l * w; q.z += z / l * w;
    }
    const e = this.b.sight; e.worth = 1 - Math.exp(-all * 2); if (all > 1e-3) { e.bearing = Math.atan2(-ax, -az); e.distance = al / all; }
    this.excite *= Math.exp(-dt / 40);
    const worth = (1 - Math.exp(-sum * 1.5)) * lerp(0.55, 1, this.excite) * (1 - 0.25 * Math.min(1, Math.abs(this.b.sx.x))) * (1 - 0.5 * smooth(90, 170, this.b.speed));
    if (sum > 1e-3) { const ty = wrap(Math.atan2(-q.x, -q.z) - gy), tp = Math.asin(clamp(q.y / (q.length() || 1), -1, 1)) - gp; if (this.seen < 0.02) { this.poiYaw.set(ty); this.poiPitch.set(tp); } this.poiYaw.to(ty, 1.8, 1, dt); this.poiPitch.to(tp, 1.8, 1, dt); }
    this.seen = worth; this.watch.to(worth, 0.95, 1, dt);
  }
  // Never inside the hide, and never with the hide between lens and glider.
  keepClear(dt) {
    const b = this.b, P = this.pos, want = this.want.set(0, 0, 0), c = this.ctx.creature;
    if (b.hide && b.hide.distance < this.dist.x * 2.2 + 40) {
      const a = c.project(P); want.addScaledVector(a.normal, 9 + softPlus(a.distance - 9, 3) - a.distance);
      const h = c.project(this.m.copy(P).add(want).lerp(b.pos, 0.45)); want.addScaledVector(h.normal, 2 * (6 + softPlus(h.distance - 6, 2) - h.distance));
    }
    P.x += this.push[0].to(want.x, 9, 1, dt); P.y += this.push[1].to(want.y, 9, 1, dt); P.z += this.push[2].to(want.z, 9, 1, dt);
    if (b.hide && b.hide.distance < this.dist.x * 2.2 + 40) { const a = c.project(P); if (a.distance < 4) P.addScaledVector(a.normal, 4 - a.distance); }
  }
  // Skims the tops but stays above them. In a tower taller than the glider it stays with the glider instead.
  keepAbove(dt) {
    const P = this.pos, top = this.b.top(P.x, P.z), f = this.floor.to(top, 5, 1, dt) + 4, g = this.b.pos.y + 8, y = f - softPlus(f - g, 6);
    P.y += this.lift.to(y + softPlus(P.y - y, 5) - P.y, 4.5, 1, dt);
  }
  write(camera) { camera.position.copy(this.pos); camera.quaternion.copy(this.quat); if (Math.abs(camera.fov - this.lens) > 1e-4) { camera.fov = this.lens; camera.updateProjectionMatrix(); } }
}
