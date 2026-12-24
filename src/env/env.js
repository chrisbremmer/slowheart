// Environment: sky, cloud sea, light, haze and the picture that reaches the screen. Parts: atmosphere (clear air), field (cloud shape),
// light (light volumes), wake (what bodies do to cloud), trace (drawing clouds), post (ocean, compositing, lens and film).
import * as THREE from 'three';
import { bakeSky, sunColor, ambientFrom } from './atmosphere.js';
import { bakeNoise, bakeMap, FIELD_UNIFORMS, MAP_N, MAP_SIZE, N1_SIZE, BASE_Y } from './field.js';
import { LIGHT_UNIFORMS } from './lighting.js';
import { LightVolumes } from './light.js';
import { Wake } from './wake.js';
import { CloudView } from './trace.js';
import { Post } from './post.js';
const nap = () => new Promise(r => setTimeout(r));
export class Env {
  constructor(ctx) { this.ctx = ctx; this.vp = new THREE.Matrix4(); this.inv = new THREE.Matrix4(); this.cut = true; this.since = 0; this.f = new THREE.Vector3(); }
  async build(progress = () => {}) {
    const r = this.ctx.renderer, g = r.getContext(); g.getExtension('EXT_color_buffer_float'); g.getExtension('OES_texture_float_linear'); g.getExtension('EXT_color_buffer_half_float');
    const S = sunColor(); this.sunRGB = S; LIGHT_UNIFORMS.uSunCol.value.set(...S); this.sky = bakeSky(r); LIGHT_UNIFORMS.uSkyTex.value = this.sky.texture; progress(0.15); await nap();
    // First guess at the light the cloud sea sends up, from its own sunlight and sky.
    const a0 = ambientFrom(r, this.sky, [0, 0, 0]).zenith, floor = [a0.x * 0.75 + S[0] * 0.075, a0.y * 0.75 + S[1] * 0.075, a0.z * 0.75 + S[2] * 0.075], amb = ambientFrom(r, this.sky, floor); amb.sh.forEach((v, i) => LIGHT_UNIFORMS.uAmb.value[i].copy(v));
    const n = bakeNoise(r); progress(0.5); await nap(); const m = bakeMap(r); this.map = m.cpu; progress(0.65); await nap();
    this.n1 = new Uint8Array(128 * 128 * 128 * 3); n.n1.read(r, 128, 128, 3, this.n1);
    FIELD_UNIFORMS.uMap.value = m.tex; FIELD_UNIFORMS.uN1.value = n.n1.tex; FIELD_UNIFORMS.uN2.value = n.n2.tex;
    this.wake = new Wake(r, m.tex); FIELD_UNIFORMS.uWakeC.value = this.wake.c; FIELD_UNIFORMS.uWake.value = this.wake.tex; progress(0.75); await nap();
    this.vol = new LightVolumes(r); this.vol.u.uBody.value = this.wake.body.texture; progress(0.85); await nap();
    const q = this.ctx.quality; this.view = new CloudView(r, this.vol, q === 'low' ? 4 : 3, q === 'low' ? 80 : 110); this.view.u.uCloudSky.value.copy(amb.zenith); console.info('sun', S, 'sky', amb.zenith.toArray()); this.post = new Post(r);
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.wake.clear(); progress(1);
  }
  resize(w, h) { this.rt.setSize(w, h); this.view.resize(w, h); this.post.resize(w, h); }
  // A cut of the camera drops the temporal history; going back to the start also smooths out every wake.
  reset() { this.cut = true; if (this.view) this.view.reset = true; if (this.ctx.time === 0 && this.wake) { this.wake.clear(); this.wake.measured = this.wake.measured || false; } }
  update(dt) {
    this.since += dt; if (this.since > 0.6) this.cut = true;                     // not drawn for a while: settle the light again
    const f = this.ctx.flight.pos; this.wake.update(dt, this.ctx, this.cloudHeight(f.x, f.z)); FIELD_UNIFORMS.uWake.value = this.wake.tex;
  }
  _map(x, z, c) { const u = (x / MAP_SIZE - Math.floor(x / MAP_SIZE)) * MAP_N - 0.5, v = (z / MAP_SIZE - Math.floor(z / MAP_SIZE)) * MAP_N - 0.5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, M = MAP_N - 1, m = this.map, g = (p, q) => m[((q & M) * MAP_N + (p & M)) * 4 + c]; return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b; }
  // Distance under the drawn surface in metres, positive inside: the same sum as baseD + disp in field.js, without wakes.
  _depth(x, y, z, h, inv, hard) {
    const s = 128 / N1_SIZE, X = (0.8 * x - 0.6 * z) * s - 0.5, Y = y * s - 0.5, Z = (0.6 * x + 0.8 * z) * s - 0.5, i = Math.floor(X), j = Math.floor(Y), k = Math.floor(Z), a = X - i, b = Y - j, c = Z - k, d = this.n1; let o = 0;
    for (let q = 0; q < 8; q++) { const w = (q & 1 ? a : 1 - a) * (q & 2 ? b : 1 - b) * (q & 4 ? c : 1 - c), t = ((((k + (q >> 2)) & 127) * 128 + ((j + ((q >> 1) & 1)) & 127)) * 128 + ((i + (q & 1)) & 127)) * 3; o += w * ((d[t] / 255 - 0.6) * 0.9 + (d[t + 1] / 255 - 0.6) * 0.72 + (d[t + 2] / 255 - 0.6) * 0.42); }
    return Math.min((h - y) * inv, (y - BASE_Y) * 0.75 + 30) + o * (46 + 79 * hard);
  }
  _slope(x, z) { const e = 24, gx = (this._map(x + e, z, 0) - this._map(x - e, z, 0)) / (2 * e), gz = (this._map(x, z + e, 0) - this._map(x, z - e, 0)) / (2 * e); return 1 / Math.sqrt(1 + gx * gx + gz * gz); }
  // Highest cloud above a point: walk down from above the smooth form until the lobes are met.
  cloudHeight(x, z) {
    if (!this.map) return 0; const h = this._map(x, z, 0), hard = this._map(x, z, 1), inv = this._slope(x, z), amp = 46 + 79 * hard; if (h < BASE_Y - 40) return BASE_Y - 100;
    let y = h + 0.85 * amp / inv, py = y, pd = -1e-3; for (let i = 0; i < 14; i++) { const d = this._depth(x, y, z, h, inv, hard); if (d > 0) return y + (py - y) * d / (d - pd); py = y; pd = d; y -= Math.max(-d * 0.8 , 6); } return y;
  }
  cloudDensity(p) { if (!this.map) return 0; if (p.y > 1000 || p.y < BASE_Y - 60) return 0; const h = this._map(p.x, p.z, 0), hard = this._map(p.x, p.z, 1); if (p.y > h + 120) return 0; const d = this._depth(p.x, p.y, p.z, h, this._slope(p.x, p.z), hard) / (34 - 21 * hard); return d <= 0 ? 0 : d >= 1 ? 1 : d * d * (3 - 2 * d); }
  render(scene, camera) {
    const r = this.ctx.renderer; this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.inv.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    this.vol.update(camera.position, this.cut); this.cut = false; this.since = 0;
    r.setRenderTarget(this.rt); r.setClearColor(0, 0); r.clear(); r.render(scene, camera);
    const s = this.ctx.creature.spine?.frame(0.4, this._fr ||= this.ctx.creature.spine.constructor.makeFrame()); if (s) this.view.u.uWakeOn.value.set(s.pos.x, s.pos.z, 1100, 0);
    this.view.draw(camera, this.vp, this.inv, this.rt.depthTexture);
    const sun = Math.max(0, camera.getWorldDirection(this.f).dot(LIGHT_UNIFORMS.uSunDir.value)); this.post.draw(this.rt, this.view, camera, this.inv, 0.62 * (1 - 0.30 * sun * sun));
  }
}
