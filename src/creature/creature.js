// The animal, put together. See anatomy.js for the body plan, sculpt.js for the bakes, motion.js for how it moves.
import * as THREE from 'three';
import { Spine } from '../core/spine.js';
import { Motion } from './motion.js';
import { sculpt } from './sculpt.js';
import { Skin, bakeTiles } from './skin.js';
import { SELF, SHADOW_N, ShadowMap } from './shade.js';
import { Eyes } from './eye.js';
import { Fins } from './fins.js';
import { Growth } from './growth.js';
import { gToU, EYE, L } from './anatomy.js';

const TAU = Math.PI * 2;
export class Creature {
  constructor(ctx) {
    this.ctx = ctx; this.object = new THREE.Group(); this.spine = new Spine(); this.motion = new Motion(this.spine, ctx); this.skin = new Skin(ctx, this.spine);
    this.eyes = new Eyes(ctx, this.spine); this.fins = new Fins(ctx, this.spine, this.motion); this.growth = new Growth(ctx, this.spine);
    // where water leaves the body, for the effects builder. width in metres along the body.
    this.emitters = [
      { s: 0.063, theta: 0.1, kind: 'blowhole', width: 9 }, { s: 0.063, theta: -0.1, kind: 'blowhole', width: 9 },
      ...[[0.03, 1.75, 34], [0.075, 1.95, 40], [0.12, 1.5, 46], [0.2, 1.7, 60], [0.3, 1.6, 70], [0.4, 1.65, 66], [0.52, 1.6, 60], [0.66, 1.6, 50]].flatMap(([s, theta, width]) => [{ s, theta, kind: 'waterfall', width }, { s, theta: -theta, kind: 'waterfall', width }]),
      ...[[0.01, Math.PI, 30], [0.16, 2.0, 50], [0.16, -2.0, 50], [0.35, 0, 60], [0.6, 0, 50], [0.8, 0, 40], [0.96, 0, 60]].map(([s, theta, width]) => ({ s, theta, kind: 'spray', width })),
    ]; this._f = Spine.makeFrame(); this._o = [0, 0, 0, 0]; this._a = [0, 0, 0, 0]; this._b = [0, 0, 0, 0];
    // detail follows whichever camera is about to draw, including the critics' fixed ones
    const g = this.object, base = g.updateMatrixWorld; g.updateMatrixWorld = force => { base.call(g, force); if (this.ready) { this.skin.select(ctx.camera); this.growth.select(ctx.camera, this.skin.fr); } };
  }
  async build(progress = () => {}) {
    const t0 = performance.now(), r = this.ctx.renderer, maps = this.maps = await sculpt(r, this.ctx.quality, x => progress(x * 0.7)), tiles = this.tiles = bakeTiles(maps.bake);
    for (let i = 0; i < SHADOW_N; i++) { const s = i / (SHADOW_N - 1); SELF.uRad.value[i] = (this.radius(s, 1.57) + this.radius(s, 0) + this.radius(s, 3.14)) / 3 * 0.97; }
    this.shadow = new ShadowMap(r, maps.rest); this.object.add(this.skin.build(maps, tiles), this.eyes.build(), this.fins.build(maps, tiles), this.growth.build(maps)); this.ready = true; this.buildMs = performance.now() - t0; if (this.ctx.test) console.log('creature build ms', Math.round(this.buildMs));
  }
  reset() { this.motion.reset(); this.eyes.reset(); this.fins.reset(); this.beat = 0; }
  breach(playerPos, playerYaw) { this.motion.breach(playerPos, playerYaw); this.ctx.events.dispatchEvent(new Event('breach')); }
  step(dt) { this.motion.step(dt); this.eyes.step(dt); this.fins.step(dt); this.beat += dt; }
  update(dt) {
    this.fins.update(); const t = this.beat % 4.6, k = x => Math.exp(-x * x); if (this.ready) this.shadow.draw(); if (this.ready) this.skin.uniforms.uHeart.value = 0.10 + 0.55 * k((t - 0.5) / 0.28) + 0.32 * k((t - 1.25) / 0.36);
  }
  // Texture coordinate of a body station: columns fan out at the head, so search along the column.
  uAt(s, v) { const a = s * L; if (a > 260) return gToU(a); let lo = 0, hi = gToU(300); for (let i = 0; i < 15; i++) { const m = (lo + hi) / 2; if (this.maps.sample(m, v, this._o)[2] < a) lo = m; else hi = m; } return (lo + hi) / 2; }
  radius(s, th) { const o = this.maps.sample(this.uAt(s, th / TAU + 0.5), th / TAU + 0.5, this._o); return Math.hypot(o[0], o[1]); }
  // Point on the skin. theta 0 = back, +PI/2 = its right side, PI = belly.
  surface(s, theta) {
    const v = theta / TAU + 0.5, u = this.uAt(s, v), S = (a, b, o) => this.maps.sample(Math.max(a, 0.002), b, o), p = S(u, v, this._o).slice(), f = this.spine.frame(s), e = 0.006;
    const a0 = S(u - e, v, [0, 0, 0, 0]), a1 = S(u + e, v, [0, 0, 0, 0]), b0 = S(u, v - e, [0, 0, 0, 0]), b1 = S(u, v + e, [0, 0, 0, 0]), n = new THREE.Vector3(a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]).cross(new THREE.Vector3(b1[0] - b0[0], b1[1] - b0[1], b1[2] - b0[2])).normalize();
    const w = (x, y, z) => new THREE.Vector3().addScaledVector(f.right, x).addScaledVector(f.up, y).addScaledVector(f.tan, -z);
    return { point: f.pos.clone().addScaledVector(f.right, p[0]).addScaledVector(f.up, p[1]), normal: w(n.x, n.y, n.z), tangent: f.tan.clone(), velocity: f.vel.clone() };
  }
  // Signed distance to the skin (negative inside), with where it is on the body.
  project(p) {
    const s = this.spine.nearest(p), f = this.spine.frame(s, this._f), dx = p.x - f.pos.x, dy = p.y - f.pos.y, dz = p.z - f.pos.z, x = dx * f.right.x + dy * f.right.y + dz * f.right.z, y = dx * f.up.x + dy * f.up.y + dz * f.up.z, theta = Math.atan2(x, y), h = this.surface(s, theta);
    const d = Math.hypot(dx, dy, dz) - this.radius(s, theta), along = Math.abs(h.normal.dot(p.clone().sub(h.point))); return { distance: Math.abs(d) < 60 ? Math.sign(d) * Math.min(Math.abs(d), Math.max(along, Math.abs(d) * 0.5)) : d, s, theta, normal: h.normal, velocity: h.velocity };
  }
  // One of the irons in its back, for the critic's camera.
  chainView(dist = 62, fov = 45) {
    const h = this.surface(496 / L, -0.5), c = h.point.clone().addScaledVector(h.normal, 14), side = h.tangent.clone().cross(h.normal).normalize();
    return { pos: c.clone().addScaledVector(h.normal, dist * 0.35).addScaledVector(side, -dist * 0.75).addScaledVector(h.tangent, dist * 0.55), look: c, fov };
  }
  eyeView(dist = 70, fov = 40) {
    const f = this.spine.frame(EYE.c.z / L), w = (x, y, z) => new THREE.Vector3().addScaledVector(f.right, x).addScaledVector(f.up, y).addScaledVector(f.tan, -z), c = f.pos.clone().add(w(EYE.c.x, EYE.c.y, 0)), o = w(EYE.axis.x + 0.1, EYE.axis.y + 0.02, EYE.axis.z - 0.12).normalize();
    return { pos: c.clone().addScaledVector(o, dist + EYE.r), look: c, fov };
  }
}
