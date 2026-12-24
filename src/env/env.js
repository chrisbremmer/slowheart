// The environment: sky, clouds, light, exposure and colour. Owns the whole frame from the scene pass to the screen.
import * as THREE from 'three';
import { LIGHT_UNIFORMS, TILE } from './lighting.js';
import { bakeSky } from './atmosphere.js';
import { bakeField, FIELD_UNIFORMS } from './cloudfield.js';
import { Wake } from './wake.js';
import { Clouds } from './clouds.js';
import { Post } from './post.js';
const SCALE = { high: 0.43, medium: 0.38, low: 0.33 };
export class Env {
  constructor(ctx) { this.ctx = ctx; this.wake = new Wake(ctx); this.clouds = new Clouds(ctx, SCALE[ctx.quality] || SCALE.high); this.post = new Post(ctx); }
  async build(progress = () => {}) {
    const r = this.ctx.renderer, sky = bakeSky(), L = LIGHT_UNIFORMS;
    L.uSunCol.value.copy(sky.sun); sky.sh.forEach((v, i) => L.uSH.value[i].copy(v)); L.uDeckCol.value.copy(sky.deck); L.tSkyLut.value = sky.texture;
    progress(0.1); await new Promise(ok => setTimeout(ok));
    const f = this.field = bakeField(r); L.tSunVol.value = f.sun; FIELD_UNIFORMS.tMac.value = f.mac; FIELD_UNIFORMS.tFar.value = f.far; FIELD_UNIFORMS.tLobe.value = f.lobe;
    progress(0.8); await new Promise(ok => setTimeout(ok));
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.rt.depthTexture.minFilter = this.rt.depthTexture.magFilter = THREE.NearestFilter;
    this.wake.build(); this.clouds.build(this.rt.depthTexture); this.post.build(this.rt, this.clouds); r.setRenderTarget(null);
  }
  resize(w, h) { this.rt.setSize(w, h); this.clouds.resize(w, h); this.post.resize(w, h); }
  reset() { this.clouds.reset(); this.wake.reset(); }
  update(dt) { this.wake.update(dt); }
  // Height of the cloud tops, from the same field that is drawn.
  cloudHeight(x, z) {
    const f = this.field; if (!f) return 0; const n = f.HN, u = (x / TILE + 0.5 - Math.floor(x / TILE + 0.5)) * n - 0.5, v = (z / TILE + 0.5 - Math.floor(z / TILE + 0.5)) * n - 0.5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, h = f.height, w = n - 1;
    return (h[(j & w) * n + (i & w)] * (1 - a) + h[(j & w) * n + ((i + 1) & w)] * a) * (1 - b) + (h[((j + 1) & w) * n + (i & w)] * (1 - a) + h[((j + 1) & w) * n + ((i + 1) & w)] * a) * b;
  }
  // 0 in clear air, 1 inside cloud, with the hole round the creature left out.
  cloudDensity(p) {
    if (p.y < -340) return 0; const d = (this.cloudHeight(p.x, p.z) - p.y) / 30 + 0.2; if (d <= 0) return 0;
    return Math.max(0, Math.min(1, d, this.wake.hole(p) / 20));
  }
  render(scene, camera) {
    const r = this.ctx.renderer; this.clouds.prepare(camera); r.setRenderTarget(this.rt); r.setClearColor(0, 0); r.clear(); r.render(scene, camera);
    this.post.render(this.clouds.render(camera), camera);
  }
}
