// The resting body: a straight animal, nose at z = 0, tail tip at z = L. x is its right, y its back, both in metres.
// This file holds only the smooth sweep. All relief on top of it comes from the baked height map (bake.js).
import * as THREE from 'three';
import { BODY_LENGTH } from '../core/shared.js';
export const L = BODY_LENGTH;
export const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const sstep = (a, b, x) => { x = Math.min(Math.max((x - a) / (b - a), 0), 1); return x * x * (3 - 2 * x); };

// z, half width, height above and below the centreline
const KEYS = [
  [0, 0, 0, 0], [3, 11, 7.5, 8.5], [10, 20.5, 13.5, 16], [25, 30.5, 20, 26], [50, 39.5, 27.5, 36], [80, 45.5, 35.5, 43], [110, 49, 41, 47], [150, 51, 44.5, 50.5],
  [200, 54.5, 50, 55], [270, 57.5, 56, 57.5], [350, 57, 57, 56], [450, 53, 55, 51.5], [600, 45, 49, 43.5], [800, 35, 40.5, 34], [1000, 26, 32, 26], [1200, 17.5, 23, 18.5], [1400, 9.5, 13.5, 11], [1530, 4.4, 6.6, 5.4], [1609, 1.2, 1.6, 1.4]];
const PN = 2048, tab = new Float32Array(PN * 4); // w, top, bottom, arc length; stepped evenly in sqrt(z / L)
(() => { // monotone cubic through the keys, in sqrt(z) so the nose comes out round
  const x = KEYS.map(k => Math.sqrt(k[0] / L)), n = x.length;
  for (let c = 0; c < 3; c++) {
    const y = KEYS.map(k => k[c + 1]), d = [], m = []; for (let i = 0; i < n - 1; i++) d.push((y[i + 1] - y[i]) / (x[i + 1] - x[i]));
    m[0] = d[0]; m[n - 1] = d[n - 2]; for (let i = 1; i < n - 1; i++) { const h0 = x[i] - x[i - 1], h1 = x[i + 1] - x[i], a = 2 * h1 + h0, b = h1 + 2 * h0; m[i] = d[i - 1] * d[i] <= 0 ? 0 : (a + b) / (a / d[i - 1] + b / d[i]); }
    let i = 0; for (let k = 0; k < PN; k++) { const u = k / (PN - 1); while (i < n - 2 && u > x[i + 1]) i++; const h = x[i + 1] - x[i], t = (u - x[i]) / h, t2 = t * t, t3 = t2 * t;
      tab[k * 4 + c] = y[i] * (2 * t3 - 3 * t2 + 1) + m[i] * h * (t3 - 2 * t2 + t) + y[i + 1] * (3 * t2 - 2 * t3) + m[i + 1] * h * (t3 - t2); }
  }
  let a = 0; for (let k = 1; k < PN; k++) { const z0 = ((k - 1) / (PN - 1)) ** 2 * L, z1 = (k / (PN - 1)) ** 2 * L; a += Math.hypot(z1 - z0, tab[k * 4] - tab[k * 4 - 4]); tab[k * 4 + 3] = a; }
})();
export const profTex = new THREE.DataTexture(tab, PN, 1, THREE.RGBAFormat, THREE.FloatType); profTex.minFilter = profTex.magFilter = THREE.NearestFilter; profTex.needsUpdate = true;
export function prof(z, c) { const f = Math.sqrt(Math.min(Math.max(z, 0), L) / L) * (PN - 1), i = Math.min(f | 0, PN - 2), t = f - i; return tab[i * 4 + c] * (1 - t) + tab[i * 4 + 4 + c] * t; }

// Smooth-body point and outward normal: [x, y, z] with n = [right, up, toward the head]. Writes six numbers.
export function basePoint(z, th, o) {
  const w = prof(z, 0), sn = Math.sin(th), cs = Math.cos(th), c = cs > 0 ? 1 : 2, h = prof(z, c), e = Math.max(0.05, z * 0.01), dz = Math.min(z + e, L) - Math.max(z - e, 0);
  const dw = (prof(z + e, 0) - prof(z - e, 0)) / dz, dh = (prof(z + e, c) - prof(z - e, c)) / dz;
  let nx = Math.max(h, 1e-3) * sn, ny = Math.max(w, 1e-3) * cs, na = nx * dw * sn + ny * dh * cs; const l = Math.hypot(nx, ny, na) || 1;
  o[0] = w * sn; o[1] = h * cs; o[2] = z; o[3] = nx / l; o[4] = ny / l; o[5] = na / l; return o;
}
// Texture space: more texels at the head, fewer at the tail.
export const uOfS = s => s * (1.6 - 0.6 * s), sOfU = u => (1.6 - Math.sqrt(Math.max(0, 2.56 - 2.4 * u))) / 1.2;

export const GLSL_SHAPE = /* glsl */`
uniform highp sampler2D uProf;
vec4 shProf(float z) { float f = sqrt(clamp(z, 0.0, ${L.toFixed(1)}) / ${L.toFixed(1)}) * ${(PN - 1).toFixed(1)}; int i = int(min(f, ${(PN - 2).toFixed(1)})); return mix(texelFetch(uProf, ivec2(i, 0), 0), texelFetch(uProf, ivec2(i + 1, 0), 0), f - float(i)); }
float uOfS(float s) { return s * (1.6 - 0.6 * s); }
float sOfU(float u) { return (1.6 - sqrt(max(0.0, 2.56 - 2.4 * u))) / 1.2; }
`;

// Where things sit. One list, used by the baked maps, the meshes and the effects.
export const EYE = { z: 99, th: 1.37, r: 17 };
export const WOUNDS = [ { z: 452, th: 1.62, a: 27, b: 12.5, d: 6.5 }, { z: 318, th: -1.35, a: 17, b: 8, d: 5 } ];
export const FIN = { z: 236, th: 2.02 };
export const mouthTheta = z => { const t = Math.min(z / 140, 1.1); return 1.60 - 0.13 * Math.sin(Math.min(t, 1) * 3.1) + 0.62 * sstep(0.38, 1.02, t); };
