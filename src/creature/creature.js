// BASELINE creature: a plain skinned tube. It shows the contract; creature builders replace this folder.
import * as THREE from 'three';
import { U, GLSL_SPINE, GLSL_NOISE } from '../core/shared.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { Spine } from '../core/spine.js';
import { Motion } from './motion.js';
const radius = s => 58 * Math.pow(Math.min(1, s / 0.12), 0.55) * Math.pow(Math.max(0, 1 - Math.max(0, s - 0.15) / 0.85), 0.8) + 0.5;
export class Creature {
  constructor(ctx) { this.ctx = ctx; this.object = new THREE.Group(); this.spine = new Spine(); this.motion = new Motion(this.spine); }
  async build(progress) {
    const S = 600, T = 96, pos = new Float32Array((S + 1) * (T + 1) * 3), idx = [];
    for (let i = 0; i <= S; i++) for (let j = 0; j <= T; j++) { const s = i / S, k = (i * (T + 1) + j) * 3; pos[k] = s; pos[k + 1] = (j / T) * Math.PI * 2 - Math.PI; pos[k + 2] = radius(s); }
    for (let i = 0; i < S; i++) for (let j = 0; j < T; j++) { const a = i * (T + 1) + j, b = a + T + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
    const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, uSpineTex: U.uSpineTex },
      vertexShader: GLSL_SPINE + `varying vec3 vW, vN; varying vec2 vST; void main(){ SpineFrame f = shSpine(position.x);
        vec3 r = f.up * cos(position.y) + f.right * sin(position.y); vN = r; vW = f.pos + r * position.z * f.scale; vST = position.xy;
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
      fragmentShader: GLSL_NOISE + GLSL_LIGHT + `varying vec3 vW, vN; varying vec2 vST; void main(){ vec3 n = normalize(vN);
        float k = shFbm(vST * vec2(900.0, 30.0)); vec3 alb = mix(vec3(0.05, 0.08, 0.12), vec3(0.16, 0.20, 0.25), k); vec3 v = normalize(uCamPos - vW);
        vec3 c = alb * (shSunColor() * max(dot(n, uSunDir), 0.0) * shCloudShadow(vW) + shAmbient(n));
        c += shSky(reflect(-v, n)) * (0.04 + 0.6 * pow(1.0 - max(dot(n, v), 0.0), 5.0));
        gl_FragColor = vec4(shAtmosphere(c, vW), 1.0); }` });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.object.add(this.mesh);
  }
  reset() { this.motion.reset(); }
  // Called once by the director. It must come up beside the player wherever they are flying.
  breach(playerPos, playerYaw) { this.motion.breach(playerPos, playerYaw); this.ctx.events.dispatchEvent(new Event('breach')); }
  step(dt) { this.motion.step(dt); }           // fixed-size simulation step: updates the spine
  update(dt) {}                                // once per frame: visuals only
  // Point on the resting skin. theta 0 = back, +PI/2 = its right side, PI = belly.
  surface(s, theta) {
    const f = this.spine.frame(s), n = f.up.clone().multiplyScalar(Math.cos(theta)).addScaledVector(f.right, Math.sin(theta));
    return { point: f.pos.clone().addScaledVector(n, radius(s) * f.scale), normal: n, tangent: f.tan.clone(), velocity: f.vel.clone() };
  }
  // Signed distance to the skin (negative inside), with where it is on the body.
  project(p) {
    const s = this.spine.nearest(p), f = this.spine.frame(s), d = p.clone().sub(f.pos), x = d.dot(f.right), y = d.dot(f.up);
    const theta = Math.atan2(x, y), h = this.surface(s, theta);
    return { distance: d.length() - radius(s) * f.scale, s, theta, normal: h.normal, velocity: h.velocity };
  }
}
