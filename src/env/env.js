// The world around the player: sky, light, volumetric clouds, sea, haze and the camera's response.
// Order of a drawn frame: objects into an HDR target with depth, clouds (traced sparsely, built up over frames),
// everything composed at full resolution, bloom, film curve.
import * as THREE from 'three';
import { LIGHT_UNIFORMS } from './lighting.js';
import { bakeSky } from './sky.js';
import { bakeNoise } from './noise.js';
import { bakeWeather } from './weather.js';
import { Wake } from './wake.js';
import { Clouds, BASE, T1, T2, AMP, DECK, REACH, BOIL } from './clouds.js';
import { Post } from './post.js';

export class Env {
  constructor(ctx) { this.ctx = ctx; this.w = [0, 1, 0]; }
  async build(progress = () => {}) {
    const r = this.ctx.renderer, L = LIGHT_UNIFORMS, nap = () => new Promise(ok => setTimeout(ok)), t0 = performance.now();
    const sky = bakeSky(); L.tShSky.value = sky.tex; L.uShSun.value.copy(sky.sun); sky.SH.forEach((v, i) => L.uShSH.value[i].copy(v)); this.sky = sky; progress(0.25); await nap();
    this.noise = bakeNoise(r); progress(0.5); await nap();
    this.weather = bakeWeather(r); L.tShShade.value = this.weather.shade; progress(0.75); await nap();
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.wake = new Wake(this.ctx, this.weather.map); this.clouds = new Clouds(this.noise, this.weather); this.post = new Post(this.rt, this.clouds);
    this.buildMs = Math.round(performance.now() - t0); progress(1);
  }
  resize(w, h) { this.rt.setSize(w, h); this.clouds.resize(w, h); this.post.resize(w, h); }
  reset() { this.clouds.reset(); this.post.reset(); if (this.ctx.time === 0) this.wake.reset(); }  // camera cut or time jump: drop temporal history
  update(dt) { this.wake.update(dt); }                                                             // once per simulated frame, drawn or not
  _shape(x, y, z, k, t) { // nearest texel of the noise the shader reads
    const N = this.noise.N, m = N - 1, i = Math.floor(x / t * N) & m, j = Math.floor(y / t * N) & m, l = Math.floor(z / t * N) & m; return this.noise.cpu[(l * N * N + j * N + i) * 4 + k] / 255;
  }
  // Metres inside (+) or outside (-) the drawn cloud, without its finest detail or the wake. Follows macro() and field() in clouds.js.
  _field(x, y, z, noise = true) {
    const w = this.weather.sample(x, z, this.w), v = Math.min(Math.max(y / w[1], 0), 1.4), s = Math.min(v / 0.42, 1), a0 = w[0] - y;
    const t = Math.min(w[2] - 0.62 * w[1] * Math.pow(v, 2.6) - 120 * (1 - s * s * (3 - 2 * s)), w[1] * 1.04 - y), e = Math.min(Math.max((w[0] + 190) / 140, 0), 1), tw = Math.max(Math.min(Math.max(0.5 + (t - a0) / 180, 0), 1), 0.95 * (1 - e * e * (3 - 2 * e))), k = Math.max(60 - Math.abs(t - a0), 0) / 60;
    let d = Math.max(t, a0) + k * k * 15; const amp = DECK + (1 - DECK) * tw, q = y - this.ctx.time * BOIL, M = this.noise.mean;
    if (!noise) return d; if (d < -REACH * amp) return d + REACH * amp;
    const a = 0.37 * T2, ux = x * 0.8 + z * 0.6 + a, uy = q * 1.1 + a, uz = z * 0.8 - x * 0.6 + a;
    d += amp * (AMP[0] * (this._shape(x, q, z, 0, T1) - M.x) + AMP[1] * (this._shape(x, q, z, 1, T1) - M.y) + AMP[3] * (this._shape(ux, uy, uz, 1, T2) - M.y) + AMP[4] * (this._shape(ux, uy, uz, 2, T2) - M.z));
    return Math.min(d, (y - BASE - 55) * 0.6);
  }
  // Approximate cloud-top height, for play and particles. Falls to the base where the deck is open.
  cloudHeight(x, z) {
    let hi = 1250, lo = BASE; for (let i = 0; i < 9; i++) { const y = (hi + lo) / 2; if (this._field(x, y, z, false) > 0) lo = y; else hi = y; }
    let y = lo; for (let i = 0; i < 4; i++) y += Math.max(-60, Math.min(60, this._field(x, y, z) * 0.7)); return Math.max(y, BASE);
  }
  // Approximate 0..1, for wind, mist on the lens and skim charge.
  cloudDensity(p) { return Math.min(Math.max(this._field(p.x, p.y, p.z) / 30, 0), 1); }
  render(scene, camera) {
    const r = this.ctx.renderer;
    r.setRenderTarget(this.rt); r.clear(); r.render(scene, camera);
    this.clouds.render(r, camera); this.post.render(r, camera);
  }
}
