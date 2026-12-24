// The clear sky. Rayleigh, Mie and ozone, single scattering plus an isotropic estimate of all higher orders,
// integrated once on the CPU into a small table over (angle from the sun's azimuth, elevation).
// The sun never moves, so one table is the whole sky; its harmonics give the ambient light.
import * as THREE from 'three';
import { SUN_DIR } from '../core/shared.js';

export const SKY_W = 160, SKY_H = 192;
const RG = 6360e3, RT = 6460e3, H0 = 2000;                            // cloud tops sit about 2 km up
const BR = [5.802e-6, 13.558e-6, 33.1e-6], BM = 1.7e-5, BMX = 1.85e-5; // scattering, Mie extinction
const BO = [0.650e-6, 1.881e-6, 0.085e-6], G = 0.78;
const SUN_E = [46, 45, 49];                                           // irradiance above the air, seen by a camera balanced for morning light

const dens = h => [Math.exp(-h / 8000), Math.exp(-h / 1500), Math.max(0, 1 - Math.abs(h - 25000) / 15000)];
function exitDist(r, mu) { return -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + RT * RT)); }
function sunT(h, mu, out) {
  const r = RG + h, L = exitDist(r, mu), n = 24; let a = 0, b = 0, c = 0, prev = 0;
  for (let i = 1; i <= n; i++) {
    const t = L * (i / n) ** 2, m = (t + prev) / 2, dt = t - prev, y = Math.sqrt(r * r + m * m + 2 * r * mu * m) - RG, d = dens(Math.max(y, 0));
    a += d[0] * dt; b += d[1] * dt; c += d[2] * dt; prev = t;
  }
  for (let k = 0; k < 3; k++) out[k] = Math.exp(-(BR[k] * a + BMX * b + BO[k] * c));
  return out;
}

export function bakeSky() {
  const sy = SUN_DIR.y, NH = 40, table = new Float32Array(NH * 3), ms = new Float32Array(NH * 3), tmp = [0, 0, 0];
  const hAt = i => 60000 * (i / (NH - 1)) ** 2, idx = h => Math.min(NH - 1.001, Math.sqrt(Math.max(h, 0) / 60000) * (NH - 1));
  for (let i = 0; i < NH; i++) { sunT(hAt(i), sy, tmp); table.set(tmp, i * 3); }
  const look = (arr, h, k) => { const f = idx(h), i = Math.floor(f), t = f - i; return arr[i * 3 + k] * (1 - t) + arr[i * 3 + 3 + k] * t; };
  // March one view ray. withPhase=false gathers isotropic light for the higher-order estimate.
  const march = (h0, mu, cosT, out, f, withPhase) => {
    const r = RG + h0, disc = r * r * (mu * mu - 1) + RG * RG, ground = mu < 0 && disc > 0;
    const L = ground ? -r * mu - Math.sqrt(disc) : exitDist(r, mu), n = 32, T = [1, 1, 1]; let prev = 0;
    const pr = withPhase ? 3 / (16 * Math.PI) * (1 + cosT * cosT) : 1 / (4 * Math.PI);
    const pm = withPhase ? (1 - G * G) / (4 * Math.PI * Math.pow(1 + G * G - 2 * G * cosT, 1.5)) : 1 / (4 * Math.PI);
    out[0] = out[1] = out[2] = 0; if (f) f[0] = f[1] = f[2] = 0;
    for (let i = 1; i <= n; i++) {
      const t = L * (i / n) ** 2, m = (t + prev) / 2, dt = t - prev; prev = t;
      const y = Math.max(0, Math.sqrt(r * r + m * m + 2 * r * mu * m) - RG), d = dens(y);
      for (let k = 0; k < 3; k++) {
        const sr = BR[k] * d[0], sm = BM * d[1], ext = sr + BMX * d[1] + BO[k] * d[2], tr = Math.exp(-ext * dt), w = T[k] * (1 - tr) / Math.max(ext, 1e-12);
        out[k] += w * ((sr * pr + sm * pm) * look(table, y, k) * SUN_E[k] + (withPhase ? (sr + sm) * look(ms, y, k) : 0));
        if (f) f[k] += w * (sr + sm); T[k] *= tr;
      }
    }
    if (ground) for (let k = 0; k < 3; k++) out[k] += T[k] * 0.55 / Math.PI * Math.max(sy, 0) * SUN_E[k] * table[k] * (withPhase ? 0 : 1);
    return T;
  };
  const o = [0, 0, 0], f = [0, 0, 0];
  for (let i = 0; i < NH; i++) {
    const L2 = [0, 0, 0], F = [0, 0, 0], N = 24;
    for (let j = 0; j < N; j++) { march(hAt(i), 1 - 2 * (j + 0.5) / N, 0, o, f, false); for (let k = 0; k < 3; k++) { L2[k] += o[k] / N; F[k] += f[k] / N; } }
    for (let k = 0; k < 3; k++) ms[i * 3 + k] = L2[k] / (1 - Math.min(F[k], 0.9));
  }
  // Sun colour at our height, as shaded by materials (radiance of a white surface facing it).
  sunT(H0, sy, tmp); const sun = [0, 1, 2].map(k => tmp[k] * SUN_E[k] / Math.PI);
  const lut = new Float32Array(SKY_W * SKY_H * 4), sh = Math.hypot(SUN_DIR.x, SUN_DIR.z);
  const elev = j => { const v = j / (SKY_H - 1) * 2 - 1; return Math.sign(v) * v * v; };
  for (let j = SKY_H - 1; j >= 0; j--) for (let i = 0; i < SKY_W; i++) {
    const y = Math.max(elev(j), 0), c = Math.sqrt(1 - y * y), ca = Math.cos(Math.PI * i / (SKY_W - 1)), a = (j * SKY_W + i) * 4;
    if (elev(j) >= 0) { march(H0, y + 0.0015, c * sh * ca + y * sy, o, null, true); 
      // Colour timing of the low sky: gold toward the sun, rose away from it. The zenith keeps its computed blue.
      const lo = Math.exp(-y * 7), s = (0.5 + 0.5 * ca) ** 2.5, g = lo * s, v = lo * (1 - s) * 0.9; lut[a] = o[0] * (1 + 0.42 * g + 0.16 * v); lut[a + 1] = o[1] * (1 + 0.02 * g - 0.10 * v); lut[a + 2] = o[2] * (1 - 0.34 * g); }
    lut[a + 3] = 1;
  }
  // Below the horizon: the average look of the sunlit cloud sea, fading into the horizon haze.
  const up = [0, 0, 0]; let wsum = 0;
  for (let j = SKY_H / 2; j < SKY_H; j++) for (let i = 0; i < SKY_W; i++) { const y = elev(j), dy = (elev(Math.min(j + 1, SKY_H - 1)) - elev(j - 1)) / 2, w = y * dy; wsum += w; for (let k = 0; k < 3; k++) up[k] += lut[(j * SKY_W + i) * 4 + k] * w; }
  for (let k = 0; k < 3; k++) up[k] /= wsum;
  const j0 = Math.ceil((SKY_H - 1) / 2);
  for (let j = 0; j < SKY_H; j++) { const y = elev(j); if (y >= 0) continue; const hz = Math.exp(-0.02 / Math.max(-y, 1e-4) * 1.3);
    for (let i = 0; i < SKY_W; i++) { const ca = Math.cos(Math.PI * i / (SKY_W - 1)), a = (j * SKY_W + i) * 4, h = (j0 * SKY_W + i) * 4;
      for (let k = 0; k < 3; k++) { const deck = 0.8 * (sun[k] * (0.16 + 0.10 * ca * ca + 0.06 * ca) + up[k] * 0.8); lut[a + k] = lut[h + k] * (1 - hz) + deck * hz; } } }
  // Second-order harmonics of the whole sphere, in the world frame, already convolved with the cosine lobe and divided by pi.
  const SH = Array.from({ length: 9 }, () => new THREE.Vector3()), ax = SUN_DIR.x / sh, az = SUN_DIR.z / sh, C = [1, 2 / 3, 2 / 3, 2 / 3, 1 / 4, 1 / 4, 1 / 4, 1 / 4, 1 / 4]; let area = 0;
  for (let j = 0; j < SKY_H; j++) for (let i = 0; i < SKY_W; i++) for (const side of [-1, 1]) {
    const y = elev(j), dy = (elev(Math.min(j + 1, SKY_H - 1)) - elev(Math.max(j - 1, 0))) / 2, w = dy * (Math.PI / (SKY_W - 1)) * (i === 0 || i === SKY_W - 1 ? 0.5 : 1), c = Math.sqrt(1 - y * y), ph = Math.PI * i / (SKY_W - 1) * side;
    const dx = c * (Math.cos(ph) * ax - Math.sin(ph) * az), dz = c * (Math.cos(ph) * az + Math.sin(ph) * ax), a = (j * SKY_W + i) * 4;
    const b = [0.282095, 0.488603 * y, 0.488603 * dz, 0.488603 * dx, 1.092548 * dx * y, 1.092548 * y * dz, 0.315392 * (3 * dz * dz - 1), 1.092548 * dx * dz, 0.546274 * (dx * dx - y * y)];
    area += w; for (let q = 0; q < 9; q++) { const s = b[q] * w * C[q]; SH[q].x += lut[a] * s; SH[q].y += lut[a + 1] * s; SH[q].z += lut[a + 2] * s; }
  }
  const half = new Uint16Array(lut.length); for (let i = 0; i < lut.length; i++) half[i] = THREE.DataUtils.toHalfFloat(lut[i]);
  const tex = new THREE.DataTexture(half, SKY_W, SKY_H, THREE.RGBAFormat, THREE.HalfFloatType); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  return { tex, sun: new THREE.Vector3(...sun), SH, up: new THREE.Vector3(...up), lut };
}
