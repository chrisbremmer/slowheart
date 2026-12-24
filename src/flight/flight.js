// BASELINE flight and chase camera. Flight builders replace this folder.
import * as THREE from 'three';
const Y = new THREE.Vector3(0, 1, 0);
export class Flight {
  constructor(ctx) { this.ctx = ctx; this.object = new THREE.Group(); this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.quat = new THREE.Quaternion(); this.reset(); }
  async build() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -2.4, -5, 0.5, 1.2, 0, 0.25, 0.8, 0, 0, -2.4, 0, 0.25, 0.8, 5, 0.5, 1.2], 3)); g.computeVertexNormals();
    this.object.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x8a5a3a, side: THREE.DoubleSide })));
  }
  reset() { this.pos.set(0, 95, 0); this.yaw = 0; this.pitch = 0; this.roll = 0; this.speed = 62; this.boost = 0.3; this.skim = Infinity; this.boosting = false; this.camPos = null; this.place(); }
  place() { this.quat.setFromEuler(new THREE.Euler(this.pitch, this.yaw, this.roll, 'YXZ')); this.object.position.copy(this.pos); this.object.quaternion.copy(this.quat); }
  step(dt) {
    const i = this.ctx.input.state, k = 1 - Math.exp(-dt * 3);
    this.roll += (-i.x * 1.1 - this.roll) * k; this.pitch += (i.y * 0.6 - this.pitch) * k; this.yaw += this.roll * 0.75 * dt;
    this.vel.set(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')).multiplyScalar(this.speed); this.pos.addScaledVector(this.vel, dt); this.place();
  }
  // Once per frame, after the simulation. Writes the camera.
  updateCamera(camera, dt) {
    const back = new THREE.Vector3(0, 3.2, 13).applyAxisAngle(Y, this.yaw).add(this.pos);
    if (!this.camPos) this.camPos = back.clone(); else this.camPos.lerp(back, 1 - Math.exp(-dt * 9));
    camera.position.copy(this.camPos); camera.lookAt(this.pos.clone().addScaledVector(this.vel, 0.4)); camera.fov = 62; camera.updateProjectionMatrix();
  }
}
