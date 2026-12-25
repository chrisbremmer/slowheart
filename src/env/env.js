// The environment: sky, clouds, light, exposure and colour. Owns the whole frame from the scene pass to the screen.
import * as THREE from 'three';
import { LIGHT_UNIFORMS, TILE, Y0, Y1, volV } from './lighting.js';
import { bakeSky } from './atmosphere.js';
import { bakeField, fieldKit, FIELD_UNIFORMS } from './cloudfield.js';
import { Wake } from './wake.js';
import { Clouds } from './clouds.js';
import { Post } from './post.js';
import { quality } from './quality.js';
export class Env {
  constructor(ctx) { this.ctx = ctx; const Q = this.Q = quality(ctx.quality); this.wake = new Wake(ctx); this.clouds = new Clouds(ctx, Q); this.post = new Post(ctx, Q); this.clouds.off = ctx.quality === 'noclouds'; }
  early() { this.kit = fieldKit(this.ctx.renderer); }
  async build(progress = () => {}) {
    const r = this.ctx.renderer, sky = bakeSky(), L = LIGHT_UNIFORMS;
    L.uSunCol.value.copy(sky.sun); sky.sh.forEach((v, i) => L.uSH.value[i].copy(v)); L.uDeckCol.value.copy(sky.deck); L.tSkyLut.value = sky.texture;
    progress(0.1); await new Promise(ok => setTimeout(ok));
    const f = this.field = bakeField(r, this.Q, this.kit); L.tSunVol.value = f.sun; FIELD_UNIFORMS.tMac.value = f.mac; FIELD_UNIFORMS.tFar.value = f.far; FIELD_UNIFORMS.tLobe.value = f.lobe; FIELD_UNIFORMS.tVeil.value = f.veil;
    progress(0.8); await new Promise(ok => setTimeout(ok));
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.Q.msaa, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.rt.depthTexture.minFilter = this.rt.depthTexture.magFilter = THREE.NearestFilter;
    this.wake.build(); this.post.build(this.rt, this.clouds); this.clouds.build(this.rt, this.post.cirrus.texture); r.setRenderTarget(null);
  }
  // Depth of the solid scene, resolved at the end of each scene pass: while the scene is being drawn this is the last frame's.
  get depthTexture() { return this.rt.depthTexture; }
  resize(w, h) { this.rt.setSize(w, h); this.clouds.resize(w, h); this.post.resize(w, h); }
  reset() { this.clouds.reset(); this.wake.reset(); }
  update(dt) { this.wake.update(dt); }
  // Height of the cloud tops, from the same field that is drawn.
  cloudHeight(x, z) {
    const f = this.field; if (!f) return 0; const n = f.HN, u = (x / TILE + 0.5 - Math.floor(x / TILE + 0.5)) * n - 0.5, v = (z / TILE + 0.5 - Math.floor(z / TILE + 0.5)) * n - 0.5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, h = f.height, w = n - 1;
    const y = (h[(j & w) * n + (i & w)] * (1 - a) + h[(j & w) * n + ((i + 1) & w)] * a) * (1 - b) + (h[((j + 1) & w) * n + (i & w)] * (1 - a) + h[((j + 1) & w) * n + ((i + 1) & w)] * a) * b;
    return y < -60 && this.wake.cover ? Math.max(y, this.wake.cover(x, z)) : y;   // a rift is closed where the body lies in it
  }
  // 0 in clear air, 1 inside cloud, with the hole round the creature left out. Knows overhangs and anvils.
  cloudDensity(p) {
    const f = this.field; if (!f || p.y < Y0 + 60 || p.y > Y1) return 0; const n = f.HN, w = n - 1, u = (p.x / TILE + 0.5 - Math.floor(p.x / TILE + 0.5)) * n - 0.5, v = (p.z / TILE + 0.5 - Math.floor(p.z / TILE + 0.5)) * n - 0.5, k = volV(p.y) * f.HY - 0.5, i = Math.floor(u), j = Math.floor(v), z = Math.min(Math.max(Math.floor(k), 0), f.HY - 2), a = u - i, b = v - j, c = Math.min(Math.max(k - z, 0), 1), s = f.solid;
    const L = q => { const o = q * n * n, r = o + (j & w) * n, t = o + ((j + 1) & w) * n; return (s[r + (i & w)] * (1 - a) + s[r + ((i + 1) & w)] * a) * (1 - b) + (s[t + (i & w)] * (1 - a) + s[t + ((i + 1) & w)] * a) * b; };
    const d = ((L(z) * (1 - c) + L(z + 1) * c) / 255 - 0.5) * 128 / 30 + 0.2; return d <= 0 ? 0 : Math.max(0, Math.min(1, d, this.wake.hole(p) / 20));
  }
  // How much of the straight line from a to b is hidden by towers, banks and ledges: 0 clear, 1 out of sight. The deck does not count.
  // Walks the solid that cloudDensity uses, in strides as long as its stored distance allows. A few microseconds, no allocation.
  blocked(a, b) {
    const f = this.field; if (!f) return 0; const n = f.HN, w = n - 1, s = f.solid, H = f.height, k = n / TILE, dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L = Math.sqrt(dx * dx + dy * dy + dz * dz), DECK = 190; let sum = 0;
    for (let t = 0; t < L;) {
      const q = t / L, y = a.y + dy * q; if (y >= Y1) { if (dy >= 0) break; t += 60; continue; } if (y <= Y0) { t += 60; continue; }
      const i = (Math.floor(((a.z + dz * q) * k + n / 2)) & w) * n + (Math.floor(((a.x + dx * q) * k + n / 2)) & w), v = s[Math.min(f.HY - 1, Math.floor(volV(y) * f.HY)) * n * n + i], step = v < 96 ? 26 + (96 - v) * 0.4 : 26;   // v: 128 at the surface, half a metre a count, more inside
      if (v > 112 && (y > DECK || H[i] > DECK)) { sum += Math.min(1, (v - 112) / 32) * step; if (sum >= 70) return 1; }
      t += step;
    }
    return sum / 70;
  }
  render(scene, camera) {
    const r = this.ctx.renderer; this.clouds.prepare(camera); r.setRenderTarget(this.rt); r.setClearColor(0, 0); r.clear(); r.render(scene, camera);
    this.post.render(this.clouds.render(camera), camera);
  }
}
