// Slowheart: one mile of old animal. This file puts the parts together and answers questions about its surface.
import * as THREE from 'three';
import { BODY_LENGTH as L, SPINE_N } from '../core/shared.js';
import { Spine } from '../core/spine.js';
import { Motion } from './motion.js';
import { Body, EYE, fleshWeight, WOUNDS } from './shape.js';
import { Baker } from './bake.js';
import { HIDE_VERT, HIDE_FRAG, hideUniforms } from './hide.js';
import { buildLids, buildBalls } from './eye.js';
import { buildFins, FIN_BAKE } from './fins.js';
import { buildGrowth, colonies } from './growth.js';

const clamp = (x, a, b) => Math.min(Math.max(x, a), b), tick = () => new Promise(r => setTimeout(r));
export class Creature {
  constructor(ctx) {
    this.ctx = ctx; this.object = new THREE.Group(); this.spine = new Spine(); this.motion = new Motion(this.spine, ctx);
    this._f = Spine.makeFrame(); this._o = new Array(6).fill(0); this._v = new THREE.Vector3(); this._w = new THREE.Vector3(); this._d = new THREE.Vector3();
    this.gaze = [new THREE.Vector3(), new THREE.Vector3()]; this.gazeV = [new THREE.Vector3(), new THREE.Vector3()]; this.blink = 0; this.eyeT = 0; this.pupil = 0.5;
    // For the effects builder: where water leaves the body. width in metres.
    this.emitters = [
      { s: 0.064, theta: 0, kind: 'blowhole', width: 9 },
      { s: 0.012, theta: 3.14, kind: 'spray', width: 34 }, { s: 0.05, theta: 1.25, kind: 'spray', width: 26 }, { s: 0.05, theta: -1.25, kind: 'spray', width: 26 },
      { s: 0.088, theta: 2.25, kind: 'waterfall', width: 22 }, { s: 0.088, theta: -2.25, kind: 'waterfall', width: 22 },
      { s: 0.13, theta: 1.9, kind: 'waterfall', width: 30 }, { s: 0.13, theta: -1.9, kind: 'waterfall', width: 30 },
      { s: 0.18, theta: 2.0, kind: 'waterfall', width: 46 }, { s: 0.18, theta: -2.0, kind: 'waterfall', width: 46 },
      { s: 0.235, theta: 3.14, kind: 'waterfall', width: 60 }, { s: 0.262, theta: 1.55, kind: 'waterfall', width: 18 }, { s: 0.33, theta: 2.4, kind: 'waterfall', width: 40 }, { s: 0.42, theta: -2.4, kind: 'waterfall', width: 34 },
      { s: 0.50, theta: 2.15, kind: 'waterfall', width: 26 }, { s: 0.50, theta: -2.15, kind: 'waterfall', width: 26 }, { s: 0.62, theta: 3.14, kind: 'waterfall', width: 26 }, { s: 0.75, theta: 3.14, kind: 'waterfall', width: 18 },
      { s: 0.35, theta: 0, kind: 'spray', width: 30 }, { s: 0.6, theta: 0, kind: 'spray', width: 24 }, { s: 0.975, theta: 1.57, kind: 'spray', width: 60 }, { s: 0.975, theta: -1.57, kind: 'spray', width: 60 },
    ];
  }
  async build(progress = () => {}) {
    const r = this.ctx.renderer, cols = colonies(), aux = this.motion.auxTex; this.body = new Body(); progress(0.25); await tick();
    this.motion.rootAt = (s, th) => { this.body.at(s, th, this._o); return Math.hypot(this._o[0], this._o[1]) - 9 * clamp(1 - s * 1.0, 0.1, 1); };
    const bk = new Baker(r), tex = { leather: bk.leather(), folds: bk.folds(), crust: bk.crust(), fin: bk.run(1024, 512, FIN_BAKE, { wrapT: THREE.ClampToEdgeWrapping, aniso: 8 }) }; progress(0.4); await tick();
    [tex.a, tex.b] = bk.body(cols, this.ctx.quality === 'low' ? 4096 : 8192); progress(0.6); await tick();
    const u = this.uniforms = hideUniforms(tex, aux), b = this.body, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(b.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(b.nor, 3)); g.setAttribute('aST', new THREE.BufferAttribute(b.st, 2)); g.setIndex(new THREE.BufferAttribute(b.index, 1));
    const add = m => { m.frustumCulled = false; this.object.add(m); return m; };
    this.hide = add(new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, vertexShader: HIDE_VERT, fragmentShader: HIDE_FRAG }))); progress(0.7); await tick();
    const lids = buildLids(b); this.eyeCentre = lids.centre; add(new THREE.Mesh(lids.geometry, new THREE.ShaderMaterial({ uniforms: u, defines: { LID: 1 }, vertexShader: HIDE_VERT, fragmentShader: HIDE_FRAG })));
    this.balls = add(buildBalls(lids.centre, aux)); this.balls.material.uniforms.uGaze.value = this.gaze; 
    const [fins, rib] = buildFins(aux, tex); rib.userData.fill(b); add(fins); add(rib); progress(0.85); await tick();
    for (const m of buildGrowth(b, aux, tex, cols)) add(m);
    this.reset(); progress(1);
  }
  reset() { this.motion.reset(); this.blink = 0; this.eyeT = 0; this.pupil = 0.5; this.eyes(0); this.eyes(0); }
  breach(playerPos, playerYaw) { this.motion.breach(playerPos, playerYaw); this.ctx.events.dispatchEvent(new Event('breach')); }
  step(dt) { this.motion.step(dt); if (this.eyeT === 0) this.eyes(0); this.eyes(dt); }

  eyeAt(side, out) { const f = this.spine.frame(EYE.s, this._f), c = this.eyeCentre || [40, 4, 0], a = this.motion.aux, w = fleshWeight(c[0], c[1]), i = Math.round(EYE.s * (SPINE_N - 1)) * 4; return out.copy(f.pos).addScaledVector(f.right, c[0] * side * f.scale + a[i] * w).addScaledVector(f.up, c[1] * f.scale + a[i + 1] * w); }
  // The eye follows the player: slow, heavy, a little behind. It never leaves its socket.
  eyes(dt) {
    const p = this.ctx.flight && this.ctx.flight.pos; if (!p) return; const c = this.eyeCentre || [40, 4, 0], l = Math.hypot(c[0], c[1]);
    for (let k = 0; k < 2; k++) {
      const side = k ? -1 : 1, e = this.eyeAt(side, this._v), f = this._f, out = this._w.set(0, 0, 0).addScaledVector(f.right, c[0] * side / l).addScaledVector(f.up, c[1] / l), d = this._d.copy(p).sub(e).normalize(), co = d.dot(out), lim = 0.80;
      if (co < lim) { d.addScaledVector(out, -co); const m = d.length(); if (m > 1e-4) d.multiplyScalar(Math.sqrt(1 - lim * lim) / m); d.addScaledVector(out, lim); }
      const g = this.gaze[k], v = this.gazeV[k]; if (dt === 0) { g.copy(d); v.set(0, 0, 0); continue; }
      const w = 3.4; v.x += (w * w * (d.x - g.x) - 1.9 * w * v.x) * dt; v.y += (w * w * (d.y - g.y) - 1.9 * w * v.y) * dt; v.z += (w * w * (d.z - g.z) - 1.9 * w * v.z) * dt; g.addScaledVector(v, dt).normalize();
    }
    this.eyeT += dt; const T = this.eyeT % 11.5, q = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }; this.blink = T > 9.3 ? q((T - 9.3) / 0.55) * (1 - q((T - 10.0) / 0.95)) : 0; this.pupil += (0.42 + 0.2 * Math.sin(this.eyeT * 0.23) - this.pupil) * Math.min(1, dt);
  }
  update() {
    if (!this.uniforms) return; const t = this.motion.t, h = (t * 0.21) % 1, beat = Math.exp(-(((h - 0.12) / 0.07) ** 2)) + 0.6 * Math.exp(-(((h - 0.34) / 0.10) ** 2)); this.uniforms.uBeat.value = 0.22 + 0.55 * beat;
    const b = 0.04 + 0.96 * this.blink; this.uniforms.uBlink.value.set(b, b); this.balls.material.uniforms.uPupil.value = this.pupil;
  }

  // Point on the hide, with the same relief, girth and jiggle that is drawn.
  surface(s, theta) {
    const f = this.spine.frame(s), o = this.body ? this.body.at(s, theta, this._o) : [Math.sin(theta) * 50, Math.cos(theta) * 50, 0, Math.sin(theta), Math.cos(theta), 0];
    const fi = clamp(s, 0, 1) * (SPINE_N - 1), i = Math.min(Math.floor(fi), SPINE_N - 2), t = fi - i, a = this.motion.aux, l = Math.hypot(o[0], o[1]), w = fleshWeight(o[0], o[1]) * Math.min(1, l / 30), jr = (a[i * 4] * (1 - t) + a[i * 4 + 4] * t) * w, ju = (a[i * 4 + 1] * (1 - t) + a[i * 4 + 5] * t) * w;
    const point = f.pos.clone().addScaledVector(f.right, o[0] * f.scale + jr).addScaledVector(f.up, o[1] * f.scale + ju).addScaledVector(f.tan, o[2]);
    return { point, normal: new THREE.Vector3().addScaledVector(f.right, o[3]).addScaledVector(f.up, o[4]).addScaledVector(f.tan, o[5]).normalize(), tangent: f.tan.clone(), velocity: f.vel.clone() };
  }
  project(p) {
    const s = this.spine.nearest(p), f = this.spine.frame(s, this._f), d = this._v.copy(p).sub(f.pos), x = d.dot(f.right), y = d.dot(f.up), z = d.dot(f.tan), theta = Math.atan2(x, y), h = this.surface(s, theta), rad = Math.hypot(x, y);
    const skin = Math.hypot(this._w.copy(h.point).sub(this._f.pos).dot(this._f.right), this._w.dot(this._f.up));
    return { distance: s < 0.002 && z > 0 ? Math.hypot(Math.max(0, rad - skin), z) : rad - skin, s, theta, normal: h.normal, velocity: h.velocity };
  }
  // A critic's camera in front of the eye that is nearer the player.
  eyeView(dist = 70, fov = 40) {
    const p = this.ctx.flight.pos, a = this.eyeAt(1, new THREE.Vector3()), b = this.eyeAt(-1, new THREE.Vector3()), side = a.distanceTo(p) <= b.distanceTo(p) ? 1 : -1, e = side > 0 ? a : b, f = this.spine.frame(EYE.s);
    return { pos: e.clone().addScaledVector(f.right, side * dist * 0.90).addScaledVector(f.tan, dist * 0.38).addScaledVector(f.up, dist * 0.06), look: e, fov };
  }
}
