// BASELINE motion: the whole body threads one arc through the clouds. Creature builders replace this.
import * as THREE from 'three';
import { SPINE_N, BODY_LENGTH } from '../core/shared.js';
const smooth = x => { x = Math.min(Math.max(x, 0), 1); return x * x * (3 - 2 * x); };
export class Motion {
  constructor(spine) { this.spine = spine; this.o = new THREE.Vector3(); this.yaw = 0; this.reset(); }
  reset() { this.S = -900; this.speed = 70; this.t = 0; this.breaching = false; this.o.set(-190, 0, -300); this.arcAt = 1e6; this.yaw = 0; this.write(0); }
  breach(playerPos, yaw) { this.breaching = true; this.speed = 95; this.arcAt = this.S + 120; this.o.set(playerPos.x - 230, 0, playerPos.z - 40 + this.S); }
  // Path by distance travelled: a level cruise with one tall arc.
  point(S, out) {
    const u = (S - this.arcAt) / 1500, h = u > 0 && u < 1 ? Math.sin(Math.PI * u) ** 2 : 0;
    const x = Math.sin(S * 0.0021) * 40 + 170 * smooth((S - this.arcAt) / 1500);
    return out.set(this.o.x + x, -330 + h * 640, this.o.z - S);
  }
  step(dt) { this.t += dt; this.S += this.speed * dt; this.write(dt); }
  write() {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), t = new THREE.Vector3(), up = new THREE.Vector3(), r = new THREE.Vector3();
    for (let i = 0; i < SPINE_N; i++) {
      const s = i / (SPINE_N - 1), S = this.S - s * BODY_LENGTH, w = s * s * 26 * Math.sin(this.t * 0.9 - s * 7);
      this.point(S, a); this.point(S + 4, t); t.sub(a).normalize();
      r.set(-t.z, 0, t.x).normalize(); up.crossVectors(r, t).normalize(); a.addScaledVector(r, w);
      this.spine.set(i, a.x, a.y, a.z, 1, t.x, t.y, t.z, 1, up.x, up.y, up.z, t.x * this.speed, t.y * this.speed, t.z * this.speed);
    }
    this.spine.commit();
  }
}
