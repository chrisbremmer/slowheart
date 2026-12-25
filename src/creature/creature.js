// Slowheart itself: a mile of old, wet, overgrown animal. This file builds the parts and hangs them all from the one spine.
import * as THREE from 'three';
import { SPINE_N, U, GLSL_NOISE } from '../core/shared.js';
import { Spine } from '../core/spine.js';
import { Motion } from './motion.js';
import { Baker } from './bake.js';
import { CU, BASE_UNIFORMS, SelfShadow } from './common.js';
import { L } from './shape.js';
import { buildFins } from './fins.js';
import { Eyes } from './eye.js';
import { buildGrowth } from './growth.js';
import { buildIron } from './iron/iron.js';
import { buildDrips } from './drips.js';
import { S, T, buildBody, eyePatch, EYE_WIN, HIDE_VERT, radiusFrom } from './hide.js';

// Places where water leaves the body, for the effects builder. width is in metres along the body.
const emitters = () => [
  ...[[0.045, 1.72, 60], [0.085, 1.80, 60], [0.045, -1.72, 60], [0.085, -1.80, 60], [0.075, 0.95, 40], [0.075, -0.95, 40]].map(([s, theta, width]) => ({ s, theta, width, kind: 'waterfall' })), // jaw line and brow
  ...[0.20, 0.30, 0.42, 0.55, 0.70].flatMap(s => [2.1, -2.1].map(theta => ({ s, theta, width: 90 * (1.1 - s), kind: 'waterfall' }))),
  ...[0.02, 0.14, 0.178, 0.35, 0.56, 0.80, 0.972].flatMap(s => [1.6, -1.6].map(theta => ({ s, theta, width: 70 * (1.1 - s * 0.8), kind: 'spray' }))),
  { s: 118 / L, theta: 0.11, width: 5, kind: 'blowhole' }, { s: 118 / L, theta: -0.11, width: 5, kind: 'blowhole' },
];
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const tick = () => new Promise(r => setTimeout(r));
export class Creature {
  constructor(ctx) { this.ctx = ctx; this.object = new THREE.Group(); this.spine = new Spine(); this.motion = new Motion(this.spine, ctx); CU.uExtra.value = this.motion.tex; CU.quality = ctx.quality; this.radius = () => 50; this.emitters = []; this.parts = []; this._f = Spine.makeFrame(); }
  async build(progress = () => {}) {
    const r = this.ctx.renderer, t0 = performance.now(), log = (...a) => { if (this.ctx.test) console.log('creature', ...a, Math.round(performance.now() - t0), 'ms'); };
    const b = new Baker(r); const maps = b.hide(4096, 1024); const grid = b.grid(S + 1, T); log('body maps'); progress(0.3); await tick();
    CU.tHide.value = b.tile(0, 2048, 36); CU.tSkin.value = b.tile(1, 1024, 5); CU.tWater.value = b.tile(2, 1024, 24); CU.tMoss.value = b.tile(3, 1024, 9); log('tiles'); progress(0.45); await tick();
    this.shadow = new SelfShadow(); const body = buildBody(grid, maps, this.object); this.chunks = body.chunks; this.radius = radiusFrom(body.rad); this.motion.radiusAt = this.radius; this.shadow.add(body.shadowGeometry, HIDE_VERT, BASE_UNIFORMS); log('body');
    this.patches = [1, -1].map(side => { const w = EYE_WIN(side), m = eyePatch(b.grid(200, 170, w), 200, 170, w, b.hide(1024, 896, w)); m.userData.s = (w[0] + w[2]) / 2 / L; m.userData.side = side; m.userData.out = new THREE.Vector3(); this.object.add(m); return m; }); log('eye skin'); progress(0.6); await tick();
    buildFins(b, GLSL_NOISE, this.radius, this.shadow, this.object, this.ctx.quality, maps, this.chunks); log('fins'); progress(0.75); await tick();
    this.eyes = new Eyes(this, this.object); this.parts.push(this.eyes); log('eyes', JSON.stringify(buildGrowth(this.radius, this.shadow, this.object, this.chunks, this.ctx))); progress(0.9); await tick();
    this.drips = buildDrips(this.radius, this.object); this.emitters = emitters();
    this.motion.reset(); this.iron = buildIron(this.ctx, this); this.object.add(this.iron.object); this.parts.push(this.iron); log('iron');
    // Which clumps show and how finely, settled before three.js walks the scene, so hidden ones cost no draw call.
    const clumps = this.chunks.filter(m => m.userData.pick); this.ctx.scene.onBeforeRender = (r, s, cam) => { if (cam === this.ctx.camera) for (const m of clumps) { if (m.frustumCulled) m.userData.pick(cam); else m.visible = true; } }; // not culled: the warm-up, which must upload them all
    b.dispose(); progress(1); this.reset(); log('done');
  }
  reset() { this.motion.reset(); this.heart = 0; for (const p of this.parts) p.reset?.(); this.place(); }
  // Called once by the director. It comes up beside the player wherever they are flying.
  breach(playerPos, playerYaw) { this.motion.breach(playerPos, playerYaw); this.ctx.events.dispatchEvent(new Event('breach')); }
  step(dt) { this.motion.step(dt); this.heart = (this.heart + dt / 5.2) % 1; for (const p of this.parts) p.step?.(dt); }
  update(dt) {
    const h = this.heart, beat = x => Math.exp(-((h - x) ** 2) * 260); CU.uHeart.value = 0.35 + 1.0 * beat(0.2) + 0.65 * beat(0.34); this.place(); for (const p of this.parts) p.update?.(dt); this.eyes?.pose();
    if (this.shadow) this.shadow.update(this.ctx.renderer, this.spine, U.uSunDir.value);
  }
  // Where each piece is now, so that pieces out of view are skipped.
  place() {
    if (!this.chunks) return; const d = this.spine.data, set = (sp, s0, s1, pad) => { const i0 = Math.floor(s0 * (SPINE_N - 1)), i1 = Math.min(SPINE_N - 1, Math.ceil(s1 * (SPINE_N - 1))); let x = 0, y = 0, z = 0, n = 0; for (let i = i0; i <= i1; i++) { x += d[i * 4]; y += d[i * 4 + 1]; z += d[i * 4 + 2]; n++; } x /= n; y /= n; z /= n; let r = 0; for (let i = i0; i <= i1; i++) r = Math.max(r, Math.hypot(d[i * 4] - x, d[i * 4 + 1] - y, d[i * 4 + 2] - z)); sp.center.set(x, y, z); sp.radius = r + pad; };
    this.bound ||= set; for (const c of this.chunks) set(c.geometry.boundingSphere, c.geometry.userData.s0, c.geometry.userData.s1, c.geometry.userData.pad || 75); for (const p of this.patches) { set(p.geometry.boundingSphere, p.userData.s, p.userData.s, 85); const k = Math.round(p.userData.s * (SPINE_N - 1)) * 4, a = SPINE_N * 4 + k, b = SPINE_N * 8 + k; p.userData.out.set(d[a + 1] * d[b + 2] - d[a + 2] * d[b + 1], d[a + 2] * d[b] - d[a] * d[b + 2], d[a] * d[b + 1] - d[a + 1] * d[b]).multiplyScalar(p.userData.side); }
  }
  chainView() { return this.iron.chainView(); }
  eyeView(dist = 70, fov = 40) { return this.eyes.view(dist, fov); }
  // Point on the skin. theta 0 = back, +PI/2 = its right side, PI = belly. The normal follows the large shape.
  surface(s, theta) {
    const f = this.spine.frame(s), at = (s, t) => this.radius(Math.min(Math.max(s, 0), 1), t), R = at(s, theta), e = 5 / L, q = 5 / Math.max(R, 4), ga = (at(s + e, theta) - at(s - e, theta)) / (Math.min(s + e, 1) - Math.max(s - e, 0)) / L, gt = (at(s, theta + q) - at(s, theta - q)) / (2 * q * Math.max(R, 1));
    const rad = f.up.clone().multiplyScalar(Math.cos(theta)).addScaledVector(f.right, Math.sin(theta)), aro = f.right.clone().multiplyScalar(Math.cos(theta)).addScaledVector(f.up, -Math.sin(theta));
    return { point: f.pos.clone().addScaledVector(rad, R * f.scale), normal: rad.clone().addScaledVector(f.tan, ga).addScaledVector(aro, -gt).normalize(), tangent: f.tan.clone(), velocity: f.vel.clone() };
  }
  // Signed distance to the skin (negative inside), with where it is on the body. Close in, the slope of the skin gives it; further
  // off, a short search over the skin finds the true nearest point, which beside the face is far from where the middle line is nearest.
  project(p) {
    const f = this._f, B = this._b ||= { s: 0, t: 0, x: 0, y: 0, z: 0 }, s0 = this.spine.nearest(p); let s = s0; this.spine.frame(s, f);
    let dx = p.x - f.pos.x, dy = p.y - f.pos.y, dz = p.z - f.pos.z; const x = dx * f.right.x + dy * f.right.y + dz * f.right.z, y = dx * f.up.x + dy * f.up.y + dz * f.up.z; let theta = Math.atan2(x, y); const R = this.radius(s, theta) * f.scale, side = Math.hypot(x, y) - R, end = s < 0.002 ? dx * f.tan.x + dy * f.tan.y + dz * f.tan.z : s > 0.998 ? -(dx * f.tan.x + dy * f.tan.y + dz * f.tan.z) : 0;
    const at = (u, v) => { this.spine.frame(u, f); const r = this.radius(u, v) * f.scale, c = Math.cos(v) * r, q = Math.sin(v) * r; B.x = p.x - f.pos.x - f.up.x * c - f.right.x * q; B.y = p.y - f.pos.y - f.up.y * c - f.right.y * q; B.z = p.z - f.pos.z - f.up.z * c - f.right.z * q; return B.x * B.x + B.y * B.y + B.z * B.z; };
    let d = side; if (side > 0 || end > 0) {
      let best = at(s, theta), hs = clamp(0.35 * Math.max(side, end) / L, 0.002, 0.03), ht = 0.30; for (let k = 0; k < 60 && (hs > 4e-5 || ht > 6e-4); k++) {
        let hit = false; for (let j = 0; j < 4; j++) { const u = j < 2 ? clamp(s + (j ? -hs : hs), 0, 1) : s, v = j < 2 ? theta : theta + (j === 2 ? ht : -ht), q = at(u, v); if (q < best - 1e-9) { best = q; s = u; theta = v; hit = true; break; } }
        if (!hit) { hs *= 0.5; ht *= 0.5; }
      }
      d = Math.sqrt(best); if (theta > Math.PI) theta -= 2 * Math.PI; else if (theta < -Math.PI) theta += 2 * Math.PI;
    }
    const h = this.surface(s, theta); if (d > 0) { at(s, theta); const k = clamp((d - 1) / 6, 0, 1), l = 1 / Math.max(d, 1e-6); h.normal.multiplyScalar(1 - k); h.normal.x += B.x * l * k; h.normal.y += B.y * l * k; h.normal.z += B.z * l * k; h.normal.normalize(); }
    else { this.spine.frame(s, f); const c = h.normal.x * (f.up.x * Math.cos(theta) + f.right.x * Math.sin(theta)) + h.normal.y * (f.up.y * Math.cos(theta) + f.right.y * Math.sin(theta)) + h.normal.z * (f.up.z * Math.cos(theta) + f.right.z * Math.sin(theta)); d *= Math.max(0.35, c); }
    return { distance: d, s, theta, normal: h.normal, velocity: h.velocity };
  }
}
