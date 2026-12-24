// The player's glider and the camera behind it. physics.js flies, camera.js films, this file is what the other parts see.
import * as THREE from 'three';
import { Body } from './physics.js';
import { ChaseCamera } from './camera.js';

export class Flight {
  constructor(ctx) {
    this.ctx = ctx; this.object = new THREE.Group(); this.body = new Body(ctx); this.cam = new ChaseCamera(ctx, this.body);
    this.pos = this.body.pos; this.vel = this.body.vel; this.quat = this.body.quat;
    ctx.events?.addEventListener('breach', () => this.cam.breach()); ctx.events?.addEventListener('splash', () => this.kick(0.4));
    this.body.reset(false); this.publish();
  }
  async build() {}
  reset() { this.body.reset(); this.cam.reset(); this.publish(); }
  step(dt) { this.body.step(dt); if (this.body.kickOut) this.cam.kick(this.body.kickOut); this.cam.step(dt); this.publish(); }
  publish() {
    const b = this.body; this.yaw = b.yaw; this.pitch = b.pitch; this.roll = b.roll; this.speed = b.speed; this.boost = b.boost; this.boosting = b.boosting;
    this.skim = b.skim; this.skimKind = b.skimKind; this.load = b.load; this.shake = this.cam.trauma || 0; this.object.position.copy(b.pos); this.object.quaternion.copy(b.quat);
  }
  kick(amount) { this.cam.kick(amount); }          // others ask for camera shake, 0..1
  updateCamera(camera) { this.cam.write(camera); } // once per frame, after the simulation
}
