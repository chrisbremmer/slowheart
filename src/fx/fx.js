// Water and air: what the animal drags out of the clouds and what the wind makes of it. Parts: history (where the body was), water
// (falling sheets), spray (drops), mist (torn sheets of a splash), cover (the clouds and solids they meet), near (drops, wisps and speed close to the eye, drops on the lens).
import * as THREE from 'three';
import { SPINE_N } from '../core/shared.js';
import { History } from './history.js';
import { BODY, BODY_N } from './light.js';
import { bake } from './bake.js';
import { buildWater } from './water.js';
import { buildSpray } from './spray.js';
import { Mist } from './mist.js';
import { Near } from './near.js';
import { Foam } from './foam.js';
import { Cover } from './cover.js';

export const rng = a => () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const TAU = Math.PI * 2, wrap = a => a - TAU * Math.round(a / TAU), clamp = (x, a, b) => Math.min(Math.max(x, a), b);

// The resting skin in body axes, read once from creature.surface(): right, up, tangent offset and normal.
class Skin {
  constructor(creature) {
    this.S = 56; this.T = 36; this.d = new Float32Array((this.S + 1) * (this.T + 1) * 5); this.o = [0, 0, 0, 0, 0];
    for (let i = 0, k = 0; i <= this.S; i++) { const s = 0.003 + 0.994 * (i / this.S) ** 1.5, f = creature.spine.frame(s); for (let j = 0; j <= this.T; j++, k += 5) {
      const th = (j / this.T * 2 - 1) * Math.PI, q = creature.surface(s, th), p = q.point.clone().sub(f.pos), g = 1 / (f.scale || 1); let v = [p.dot(f.right) * g, p.dot(f.up) * g, p.dot(f.tan), q.normal.dot(f.right), q.normal.dot(f.up)];
      if (!v.every(Number.isFinite)) v = [40 * Math.sin(th), 40 * Math.cos(th), 0, Math.sin(th), Math.cos(th)]; this.d.set(v, k); } }
  }
  at(s, th) {
    const x = clamp(((s - 0.003) / 0.994) || 0, 0, 1) ** (1 / 1.5) * this.S, y = clamp((wrap(th) / Math.PI + 1) / 2, 0, 1) * this.T, i = Math.min(Math.floor(x), this.S - 1), j = Math.min(Math.floor(y), this.T - 1), a = x - i, b = y - j, W = (this.T + 1) * 5, o = this.o, d = this.d;
    for (let c = 0; c < 5; c++) { const k = i * W + j * 5 + c; o[c] = (d[k] * (1 - b) + d[k + 5] * b) * (1 - a) + (d[k + W] * (1 - b) + d[k + W + 5] * b) * a; } return o;
  }
  radius(s) { let r = 0; for (let j = 0; j < 8; j++) { const k = this.at(s, j / 8 * TAU - Math.PI); r += Math.hypot(k[0], k[1]) / 8; } return r; }
}

export class Fx {
  constructor(ctx) {
    this.ctx = ctx; this.object = new THREE.Group(); this.hist = new History(ctx); this.shared = { uBlow: { value: new THREE.Vector4(-100, 1.7, 0.07, 0) }, uBlowAt: { value: new THREE.Vector4(0, 50, 0, 0) }, uCamVel: { value: new THREE.Vector3() }, uPix: { value: new THREE.Vector2(0.001, 0) } };
    this.cam = new THREE.Vector3(); this.camSeen = false; this.top = 0; this.seen = new THREE.Matrix4(); this.skip = ctx.test ? new URLSearchParams(location.search).get('fxskip') || '' : '';
  }
  async build(progress = () => {}) {
    const ctx = this.ctx, t0 = performance.now(), rest = () => new Promise(r => setTimeout(r)), tex = bake(ctx.renderer); progress(0.4); await rest();
    const skin = this.skin = new Skin(ctx.creature), E = (ctx.creature.emitters || []).filter(e => e.kind !== 'blowhole'), L = 1609; this.radii = Float32Array.from({ length: BODY_N }, (_, i) => skin.radius((i + 0.5) / BODY_N * 0.98));
    // Share of the water leaving at each place: everywhere a little, most of it round the emitters.
    const flow = (s, th) => { let f = 0.17 + 0.11 * Math.sin(s * 83 + 1) * Math.sin(s * 37 + th); for (const e of E) { const a = (s - e.s) * L / (e.width * 0.55), b = wrap(th - e.theta) / 0.8, q = a * a + b * b; if (q < 9) f += (e.kind === 'spray' ? 0.35 : 1.0) * Math.exp(-q); } return Math.min(f, 1) * (1 - 0.45 * s); };
    const blow = (ctx.creature.emitters || []).find(e => e.kind === 'blowhole') || { s: 0.07, theta: 0 }, k = skin.at(blow.s, 0); this.shared.uBlow.value.z = blow.s; this.shared.uBlowAt.value.set(0, k[1], 0, 0); this.blowS = blow.s;
    const q = ctx.quality, cover = this.cover = new Cover(ctx); this.water = buildWater(skin, flow, tex, this.hist, !!ctx.creature.finEdges, cover, this.shared); progress(0.7); await rest(); this.spray = buildSpray(skin, flow, this.hist, rng(71), this.shared, q, !!ctx.creature.finEdges, cover); this.mist = new Mist(ctx, skin, flow, tex, this.hist, rng(19), this.shared, cover); this.near = new Near(ctx, skin, flow, tex, this.hist, rng(5), this.shared);
    this.foam = new Foam(ctx, this.hist, rng(43), this.shared, cover); this.object.add(this.water, ...this.spray, this.mist.mesh, this.foam.mesh, ...this.near.meshes); const sc = ctx.scene, was = sc.onBeforeRender;
    // A camera placed by hand after update() (critics' views, pictures of a frozen moment) looks at the clouds again just in time.
    sc.onBeforeRender = (r, s, camera, ...x) => { was.call(sc, r, s, camera, ...x); if (!this.ready || !this.seen.equals(camera.matrixWorld)) this.prepare(camera); this.ready = false; this.drawn = true; };
    if (ctx.creature.drips) ctx.creature.drips.visible = false; // the creature's own simple drips: this water takes their place
    this.reset(); progress(1); this.buildMs = performance.now() - t0; if (ctx.test) console.log('fx build ms', Math.round(this.buildMs));
  }
  prepare(camera) { this.shared.uPix.value.x = 2 * Math.tan(camera.fov * Math.PI / 360) / this.ctx.U.uRes.value.y; this.cover.draw(this.ctx.renderer, camera, this.water.visible); this.seen.copy(camera.matrixWorld); this.ready = true; }
  reset() { this.ready = this.drawn = false; this.lastCross = this.lastLie = -100; this.hist.reset(); this.shared.uBlow.value.x = -100; this.shared.uBlow.value.w = 0; this.blown = false; this.camSeen = false; this.shared.uCamVel.value.set(0, 0, 0); this.cover?.reset(); this.near?.reset(); }
  leaveOut() { const k = this.skip; if (k.includes('water')) this.water.visible = false; if (k.includes('spray')) for (const m of this.spray) m.visible = false; if (k.includes('mist')) this.mist.mesh.visible = false; if (k.includes('foam')) this.foam.mesh.visible = false; if (k.includes('near')) for (const m of this.near.meshes) m.visible = false; } // for measuring
  update(dt) {
    const { creature, camera, time } = this.ctx, d = creature.spine.data, b = BODY.uBody.value, N = SPINE_N; this.hist.update(dt);
    for (let i = 0; i < BODY_N; i++) { const f = (i + 0.5) / BODY_N * 0.98 * (N - 1), k = Math.floor(f), g = f - k, o = k * 4; b[i].set(d[o] + (d[o + 4] - d[o]) * g, d[o + 1] + (d[o + 5] - d[o + 1]) * g, d[o + 2] + (d[o + 6] - d[o + 2]) * g, this.radii[i] * d[o + 3]); }
    // It breathes out once, when the head is clear of the cloud and its climb is nearly spent.
    const i = Math.round(this.blowS * (N - 1)), dry = this.hist.dry[i], v = N * 12 + i * 4, climb = d[v + 1] / Math.max(Math.hypot(d[v], d[v + 1], d[v + 2]), 1); if (dry < 0) this.blown = false;
    if (!this.blown && dry > 1.5 && climb < 0.42) { this.blown = true; this.shared.uBlow.value.x = time; this.shared.uBlow.value.w = 1; }
    const c = camera.position, cv = this.shared.uCamVel.value; if (this.camSeen && dt > 0) { cv.subVectors(c, this.cam).divideScalar(dt); if (cv.length() > 400) cv.set(0, 0, 0); } else cv.set(0, 0, 0); this.cam.copy(c); this.camSeen = true;
    // Nothing wet in sight: draw nothing. In the first moment everything is drawn once, so that all is compiled and uploaded.
    const all = time < 0.1, h = this.hist; let wet = false; for (let j = 0; j < N && !wet; j += 4) wet = h.dry[j] >= 0; this.last = wet ? time : this.last > time ? -100 : this.last ?? -100; const on = all || wet || time - this.last < 10; this.water.visible = this.mist.mesh.visible = on;
    for (const x of h.cross) if (x.on > 0.05) this.lastCross = time; const [flank, burst, breath, fins] = this.spray; flank.visible = on; burst.visible = all || time - this.lastCross < 6;
    // The white water: round a crossing, and along a back that lies in the cloud top.
    for (let i = 2; i < BODY_N; i += 3) if (Math.abs(b[i].y - h.top[Math.floor((i + 0.5) / BODY_N * 0.98 * (N - 1))]) < b[i].w * 0.95) { this.lastLie = time; break; }
    this.foam.mesh.visible = all || time - this.lastCross < 9 || time - this.lastLie < 6; if (this.foam.mesh.visible) this.foam.sort(camera); breath.visible = all || time - this.shared.uBlow.value.x < 8; fins.visible = on && !!creature.finEdges;
    this.near.update(dt, on); if (this.skip) this.leaveOut();
    if (this.drawn) { this.drawn = false; camera.updateMatrixWorld(); this.ctx.U.uCamPos.value.copy(c); this.prepare(camera); }
  }
}
