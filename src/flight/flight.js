// The player's glider and the camera behind it. physics.js flies, camera.js films, this file is what the other parts see.
import * as THREE from 'three';
import { steps } from '../core/shared.js';
import { Body } from './physics.js';
import { ChaseCamera } from './camera.js';

export class Flight {
  constructor(ctx) {
    this.ctx = ctx; this.object = new THREE.Group(); this.body = new Body(ctx); this.cam = new ChaseCamera(ctx, this.body);
    this.pos = this.body.pos; this.vel = this.body.vel; this.quat = this.body.quat;
    ctx.events?.addEventListener('breach', () => this.cam.breach()); ctx.events?.addEventListener('splash', () => this.kick(0.35));
    this.body.reset(false); this.cam.reset(); this.publish();
  }
  async build() {}
  reset() { this.body.reset(); this.cam.reset(); this.publish(); }
  // Any step will do: none at all, a long one after a stall (cut up, and never more than a quarter of a second), or nonsense.
  step(dt) {
    if (!(dt > 1e-7)) return; dt = Math.min(dt, 0.25); const n = steps(dt), h = dt / n;
    for (let i = 0; i < n; i++) { this.body.step(h); if (this.body.kickOut) this.cam.kick(this.body.kickOut); this.cam.step(h); }
    this.publish();
  }
  publish() {
    const b = this.body; this.yaw = b.yaw; this.pitch = b.pitch; this.roll = b.roll; this.speed = b.speed; this.boost = b.boost; this.boosting = b.boosting; this.full = b.full; this.gain = b.gain; this.gainKind = b.gainKind; this.seek = b.seek; this.lump = b.lump; this.lumps = b.lumps; this.rate = b.turn; this.hide = b.gap;
    this.skim = b.skim; this.skimKind = b.skimKind; this.load = b.load; this.spills = b.spills; this.buffet = b.buffet; this.shake = this.cam.trauma; this.object.position.copy(b.pos); this.object.quaternion.copy(b.quat);
  }
  kick(amount) { this.cam.kick(amount); }          // others ask for camera shake, 0..1
  updateCamera(camera) { this.cam.write(camera); } // once per frame, after the simulation
}
