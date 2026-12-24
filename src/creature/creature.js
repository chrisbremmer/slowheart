// The creature: puts together the pose, the baked hide, and everything that grows on it.
import * as THREE from 'three';
import { SPINE_N } from '../core/shared.js';
import { Spine } from '../core/spine.js';
import { Motion, TAIL_N } from './motion.js';
import { L, FIN, prof, basePoint } from './shape.js';
import { bakeHide } from './bake.js';
import { CU, hideMaterial } from './hide.js';
import { Eyes } from './eye.js';
import { Fins } from './fins.js';
import { Growths } from './growths.js';
const half = THREE.DataUtils.toHalfFloat, TAU = Math.PI * 2;

// Where water leaves the body, for the effects: s, theta (0 back, +PI/2 right, PI belly), what it does, how wide in metres.
const both = (z, th, kind, width) => [1, -1].map(k => ({ s: z / L, theta: th * k, kind, width })), EMITTERS = [
  { s: 128 / L, theta: 0, kind: 'blowhole', width: 9 }, { s: 6 / L, theta: Math.PI, kind: 'spray', width: 30 },
  ...both(45, 2.0, 'waterfall', 26), ...both(120, 2.15, 'waterfall', 34), ...both(205, 2.3, 'waterfall', 40), ...both(FIN.z + 8, FIN.th, 'waterfall', 46), ...both(330, 2.45, 'waterfall', 52), ...both(460, 2.4, 'waterfall', 48), ...both(620, 2.5, 'waterfall', 44), ...both(800, 2.6, 'waterfall', 36),
  ...both(20, 1.5, 'spray', 24), ...both(300, 1.7, 'spray', 60), ...both(560, 1.7, 'spray', 55), { s: 1000 / L, theta: Math.PI, kind: 'waterfall', width: 30 }, { s: 1200 / L, theta: Math.PI, kind: 'waterfall', width: 24 }, { s: 1400 / L, theta: 0, kind: 'spray', width: 40 }, { s: 1540 / L, theta: 0, kind: 'spray', width: 70 }];

export class Creature {
  constructor(ctx) {
    this.ctx = ctx; this.object = new THREE.Group(); this.spine = new Spine(); this.motion = new Motion(this.spine, ctx); this.height = () => 0; this.parts = [];
    this.wet = new Float32Array(SPINE_N).fill(1); this.aux = new Uint16Array(SPINE_N * 4);
    this.auxTex = new THREE.DataTexture(this.aux, SPINE_N, 1, THREE.RGBAFormat, THREE.HalfFloatType); this.auxTex.minFilter = this.auxTex.magFilter = THREE.LinearFilter; CU.uAux.value = this.auxTex;
    this.tailTex = new THREE.DataTexture(this.motion.tail, TAIL_N + 1, 4, THREE.RGBAFormat, THREE.FloatType); this.tailTex.minFilter = this.tailTex.magFilter = THREE.NearestFilter; CU.uTail.value = this.tailTex;
    this.f1 = Spine.makeFrame(); this.b1 = new Float64Array(6); this.b2 = new Float64Array(6);
    this.emitters = EMITTERS.map(e => ({ ...e }));
  }
  async build(progress) {
    const t0 = performance.now(), maps = bakeHide(this.ctx.renderer, this.ctx.quality !== 'low'); this.height = maps.height;
    CU.uMapA.value = maps.mapA; CU.uMapB.value = maps.mapB; CU.uWrinkle.value = maps.wrinkle; CU.uPore.value = maps.pore; CU.uWater.value = maps.water; progress?.(0.4);
    this.object.add(this.body = this.buildBody()); progress?.(0.7);
    this.add(this.eyes = new Eyes(this)); this.add(this.fins = new Fins(this)); this.add(this.growths = new Growths(this));
    this.buildMs = performance.now() - t0;
  }
  add(part) { this.parts.push(part); this.object.add(part.object); }
  eyeView(dist = 70, fov = 40) { return this.eyes.view(dist, fov); }
  // Rings close together at the head, wider toward the tail; every vertex carries the baked relief.
  buildBody() {
    const zs = []; for (let i = 0; i < 40; i++) zs.push(12 * (i / 40) ** 2); let z = 12; while (z < L) { zs.push(z); z += z < 200 ? 0.95 : z < 900 ? 2.0 : 3.4; } zs.push(L);
    const S = zs.length, T = 180, n = S * (T + 1), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), st = new Float32Array(n * 2), la = new Float32Array(n * 2), idx = new Uint32Array((S - 1) * T * 6), o = this.b1;
    for (let i = 0, k = 0; i < S; i++) for (let j = 0; j <= T; j++, k++) { const th = (j / T - 0.5) * TAU, h = this.height(zs[i], th); basePoint(zs[i], th, o);
      pos[k * 3] = o[0] + o[3] * h; pos[k * 3 + 1] = o[1] + o[4] * h; pos[k * 3 + 2] = o[5] * h; nor[k * 3] = o[3]; nor[k * 3 + 1] = o[4]; nor[k * 3 + 2] = o[5]; st[k * 2] = zs[i] / L; st[k * 2 + 1] = th; la[k * 2] = prof(zs[i], 3); la[k * 2 + 1] = h; }
    for (let i = 0, q = 0; i < S - 1; i++) for (let j = 0; j < T; j++) { const a = i * (T + 1) + j, b = a + T + 1; idx[q++] = a; idx[q++] = b; idx[q++] = a + 1; idx[q++] = b; idx[q++] = b + 1; idx[q++] = a + 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('aST', new THREE.BufferAttribute(st, 2)); g.setAttribute('aLa', new THREE.BufferAttribute(la, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.Mesh(g, hideMaterial()); m.frustumCulled = false; return m;
  }
  reset() { this.motion.reset(); this.wet.fill(1); for (const p of this.parts) p.reset?.(); this.pose(); }
  breach(playerPos, playerYaw) { this.motion.breach(playerPos, playerYaw); this.ctx.events.dispatchEvent(new Event('breach')); }
  step(dt) {
    this.motion.step(dt); const d = this.spine.data;
    for (let i = 0; i < SPINE_N; i++) { const y = d[i * 4 + 1]; if (y < -10) this.wet[i] += (1 - this.wet[i]) * dt * 1.5; else this.wet[i] += (0.5 - this.wet[i]) * dt / 11; }
    for (const p of this.parts) p.step?.(dt);
  }
  pose() { const a = this.aux, m = this.motion; for (let i = 0; i < SPINE_N; i++) { a[i * 4] = half(m.kr[i]); a[i * 4 + 1] = half(m.ku[i]); a[i * 4 + 2] = half(this.wet[i]); a[i * 4 + 3] = 0; } this.auxTex.needsUpdate = this.tailTex.needsUpdate = true; }
  update(dt) { const b = this.motion.t * 0.62; CU.uHeart.value = 0.05 + 0.42 * (Math.exp(-8 * (b % 1)) + 0.6 * Math.exp(-8 * ((b + 0.72) % 1))); this.pose(); for (const p of this.parts) p.update?.(dt); }

  // A point on the hide as drawn, relief included. theta 0 = back, +PI/2 = its right side, PI = belly.
  surface(s, theta) {
    const f = this.spine.frame(s, this.f1), o = basePoint(s * L, theta, this.b1), h = this.height(s * L, theta), k = f.scale;
    const place = v => v.clone(), point = place(f.pos).addScaledVector(f.right, (o[0] + o[3] * h) * k).addScaledVector(f.up, (o[1] + o[4] * h) * k).addScaledVector(f.tan, o[5] * h);
    const normal = f.right.clone().multiplyScalar(o[3]).addScaledVector(f.up, o[4]).addScaledVector(f.tan, o[5]).normalize();
    return { point, normal, tangent: f.tan.clone().addScaledVector(normal, -normal.dot(f.tan)).normalize(), velocity: f.vel.clone() };
  }
  // Signed distance to the hide (negative inside) and where on the body that is.
  project(p) {
    let s = this.spine.nearest(p), theta = 0, h;
    for (let i = 0; i < 3; i++) { const f = this.spine.frame(s, this.f1), dx = p.x - f.pos.x, dy = p.y - f.pos.y, dz = p.z - f.pos.z, x = dx * f.right.x + dy * f.right.y + dz * f.right.z, y = dx * f.up.x + dy * f.up.y + dz * f.up.z;
      theta = Math.atan2(x / Math.max(prof(s * L, 0), 0.5), y / Math.max(prof(s * L, y > 0 ? 1 : 2), 0.5)); h = this.surface(s, theta); const off = (p.x - h.point.x) * h.tangent.x + (p.y - h.point.y) * h.tangent.y + (p.z - h.point.z) * h.tangent.z; s = Math.min(Math.max(s - off / L * 0.8, 0), 1); }
    h = this.surface(s, theta); const d = p.clone().sub(h.point), out = d.dot(h.normal);
    return { distance: out >= 0 ? Math.max(out, d.length() * 0.999) : out, s, theta, normal: h.normal, velocity: h.velocity };
  }
}
