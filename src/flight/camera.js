// The chase camera. It hangs from the glider by springs in the glider's own space, so the glider never judders in frame.
// Framing is written in screen terms: how wide the glider is and how low it sits; distance follows from the lens.
import * as THREE from 'three';
import { T } from './tuning.js';
import { Spring, clamp, lerp, smooth, wrap, ease, wobble } from './springs.js';

const DEG = Math.PI / 180, Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ');
const dirOf = (yaw, pitch, out) => { const c = Math.cos(pitch); return out.set(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c); };

// Zero, then curving into a straight one-for-one push.
const bend = (u, w) => u <= 0 ? 0 : u < w ? u * u / (2 * w) : u - w / 2;

export class ChaseCamera {
  constructor(flight) {
    this.f = flight; this.pos = new THREE.Vector3(); this.off = new THREE.Vector3(); this.ideal = new THREE.Vector3(); this.probe = new THREE.Vector3(); this.a = new THREE.Vector3();
    this.shove = new THREE.Vector3(); this.want = new THREE.Vector3(); this.aspect = 16 / 9;
    for (const k of ['orbitYaw', 'orbitPitch', 'lead', 'leadPitch', 'bank', 'fov', 'pull', 'sideBias', 'upBias', 'lift', 'near']) this[k] = new Spring();
  }
  reset() {
    for (const k of ['orbitYaw', 'orbitPitch', 'lead', 'leadPitch', 'bank', 'pull', 'sideBias', 'upBias', 'lift', 'near']) this[k].set(0);
    this.fov.set(T.fovSlow); this.shove.set(0, 0, 0); this.homeTurn = 0; this.behind = 0; this.lookYaw = 0; this.lookPitch = 0; this.posed = false;
  }
  punch() { this.fov.v += 78; this.pull.v += 30; }

  // Where the creature is, as one soft point: the parts above the clouds, the head and the near parts counting most.
  findCreature(h) {
    const f = this.f, sp = f.ctx.creature.spine, p = f.pos; let w = 0, x = 0, y = 0, z = 0;
    if (sp) { const d = sp.data; for (let i = 0; i < 128; i += 4) {
      const o = i * 4, up = smooth(-70, 60, d[o + 1]); if (up <= 0) continue;
      const dx = d[o] - p.x, dy = d[o + 1] - p.y, dz = d[o + 2] - p.z, k = up * Math.exp(-i / 60) / (1 + (dx * dx + dy * dy + dz * dz) / 640000); w += k; x += k * dx; y += k * dy; z += k * dz;
    } }
    let side = 0, lift = 0, home = 0, back = 0; const seen = smooth(0.15, 1.6, w);
    if (w > 1e-4) {
      x /= w; y /= w; z /= w; const flat = Math.hypot(x, z), b = wrap(Math.atan2(-x, -z) - f.pathYaw), el = Math.atan2(y, flat), hush = smooth(20, 160, flat);
      side = 0.40 * Math.sin(b) * hush; lift = clamp(el * 0.34, -0.10, 0.23) * smooth(-0.35, 0.45, Math.cos(b)) * hush;
      back = smooth(0.1, -0.7, Math.cos(b)) * smooth(60, 240, flat);
      home = Math.sin(b) * smooth(0.6, 1.2, Math.abs(b)) * smooth(220, 520, flat);
    }
    const breach = f.ctx.director?.phase === 'breach' ? 1 : 0.7;
    this.homeTurn = home * seen; this.behind = back * seen; this.sideBias.step(side * seen * breach, 1.7, 1, h); this.upBias.step(lift * seen * breach, 1.7, 1, h);
  }

  step(h) {
    const f = this.f, env = f.ctx.env, fast = clamp((f.speed - T.cruise) / 96, 0, 1), ez = fast * fast * (1.6 - 0.6 * fast) * 0.4 + fast * 0.6; this.findCreature(h);
    this.orbitYaw.step(f.pathYaw, T.orbitW, 1, h); this.orbitPitch.step(f.pathPitch * 0.62, 3.6, 1, h);
    this.lead.step(clamp(f.rate * T.lead, -0.2, 0.2), 5, 1, h); this.leadPitch.step(clamp(f.pitchRate * 0.10, -0.09, 0.09), 5, 1, h);
    this.bank.step(clamp(f.roll * T.camRoll, -0.42, 0.42), 4.4, 1, h);
    this.fov.step(Math.min(T.fovFast, lerp(T.fovSlow, T.fovFast, ez) + (f.boosting ? 5 : 0)), 3.2, 0.9, h); this.pull.step(clamp(f.accel * 0.16, -4, 9), 3.4, 0.9, h);
    this.near.step(smooth(60, 8, -f.depth), 2.2, 1, h);
    this.pose(h);
  }
  // Where the camera is and what it looks at, from the springs.
  pose(h) {
    this.posed = true;
    const f = this.f, env = f.ctx.env, half = Math.tan(clamp(this.fov.x, 50, 90) * DEG / 2), quick = clamp((this.fov.x - T.fovSlow) / (T.fovFast - T.fovSlow), 0, 1);
    const dist = T.span / (2 * lerp(T.sizeSlow, T.sizeFast, quick) * half * clamp(this.aspect, 1.05, 16 / 9)) + this.pull.x;
    const yaw = this.orbitYaw.x + this.sideBias.x * 0.62, tilt = T.tilt - 0.025 * this.near.x, below = Math.atan(T.low * half);
    const toGlider = this.orbitPitch.x - tilt + this.upBias.x * 0.45; dirOf(yaw, clamp(toGlider, -1.2, 1.0), this.a);
    this.ideal.copy(f.pos).addScaledVector(this.a, -dist);
    // Over the clouds, brushing the tops, but never far above the glider.
    const top = env.cloudHeight(this.ideal.x, this.ideal.z), up = clamp(top + 9 - this.ideal.y, 0, 30), soft = up * smooth(0, 6, up);
    if (h) this.lift.step(soft, 5, 1, h); this.ideal.y += this.lift.x;
    // Clear of the hide: once at the camera, once half way to the glider so nothing comes between.
    const c = f.ctx.creature; this.want.set(0, 0, 0);
    if (f.hide < 170 && c.project) {
      const p = c.project(this.ideal); this.want.addScaledVector(p.normal, Math.min(bend(24 - p.distance, 20), 110));
      this.probe.copy(this.ideal).lerp(f.pos, 0.5); const m = c.project(this.probe); this.want.addScaledVector(m.normal, Math.min(bend(14 - m.distance, 12) * 1.6, 90));
    }
    if (h) { this.shove.lerp(this.want, ease(this.want.lengthSq() > this.shove.lengthSq() ? 9 : 2.6, h)); }
    this.pos.copy(this.ideal).add(this.shove);
    if (f.hide < 170 && c.project && this.shove.lengthSq() > 1) { const p = c.project(this.pos); if (p.distance < 5) this.pos.addScaledVector(p.normal, 5 - p.distance); }
    // Look: ahead of the glider and into the turn, with the glider held low in the frame wherever the camera was pushed to.
    this.a.copy(f.pos).sub(this.pos); const gy = Math.atan2(-this.a.x, -this.a.z), gp = Math.atan2(this.a.y, Math.hypot(this.a.x, this.a.z));
    this.lookYaw = gy + this.lead.x + this.sideBias.x * 0.38; this.lookPitch = clamp(gp, -1.0, 0.9) + below + this.leadPitch.x + this.upBias.x * 0.55;
  }
  write(camera) {
    const f = this.f, t = f.time, s = f.shake * f.shake, r = 0.05 * f.buffet + 0.05 * smooth(120, 170, f.speed) + 0.10 * smooth(60, 5, f.hide), k = s + r * 0.35;
    if (!this.posed || Math.abs(this.aspect - camera.aspect) > 1e-3) { this.aspect = camera.aspect; this.pose(0); }
    camera.position.copy(this.pos); camera.up.set(0, 1, 0);
    E.set(this.lookPitch + k * 0.022 * wobble(t, 11), this.lookYaw + k * 0.018 * wobble(t, 12), this.bank.x + k * 0.028 * wobble(t, 13)); camera.quaternion.setFromEuler(E);
    this.a.set(wobble(t, 14), wobble(t, 15), 0).applyQuaternion(camera.quaternion); camera.position.addScaledVector(this.a, k * 0.9);
    camera.fov = clamp(this.fov.x, 52, 88); camera.updateProjectionMatrix();
  }
}
