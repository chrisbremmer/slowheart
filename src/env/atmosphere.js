// Sky model, worked out once on the CPU: Rayleigh, Mie and ozone with an isotropic multiple-scattering term.
// The sun never moves, so the result is one small table plus a handful of constants for the ambient light.
import * as THREE from 'three';
import { SUN_DIR } from '../core/shared.js';

const RG = 6360, RT = 6460, CAM = 1.9;                       // km; the cloud tops sit about 1.4 km above the ocean
const BR = [5.802e-3, 13.558e-3, 33.1e-3], BMS = 4.6e-3, BME = 5.2e-3, BO = [0.650e-3, 1.881e-3, 0.085e-3], G = 0.78;
const SOLAR = [41.0, 45.0, 62.0];                            // white-balanced for dawn: low sun lands on cream-gold, shade on blue
const dens = h => [Math.exp(-h / 8), Math.exp(-h / 1.2), Math.max(0, 1 - Math.abs(h - 25) / 15)];
const toTop = (r, mu) => -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + RT * RT));
const hitsGround = (r, mu) => mu < 0 && r * r * (mu * mu - 1) + RG * RG >= 0;

const TW = 256, TH = 64, trans = new Float32Array(TW * TH * 3);
function bakeTransmittance() {
  for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
    const h = (j / (TH - 1)) ** 2 * (RT - RG), r = RG + h, mu = (i / (TW - 1)) * 1.3 - 0.3, L = toTop(r, mu), n = 40; let a = 0, b = 0, c = 0;
    for (let k = 0; k < n; k++) { const t = (k + 0.5) / n * L, hh = Math.max(0, Math.sqrt(r * r + t * t + 2 * r * mu * t) - RG), d = dens(hh); a += d[0]; b += d[1]; c += d[2]; }
    const blocked = hitsGround(r, mu) ? 0 : 1;
    for (let q = 0; q < 3; q++) trans[(j * TW + i) * 3 + q] = blocked * Math.exp(-(a * BR[q] + b * BME + c * BO[q]) * L / n);
  }
}
function T(h, mu, out) {
  const x = Math.min(Math.max((mu + 0.3) / 1.3, 0), 1) * (TW - 1), y = Math.sqrt(Math.min(Math.max(h / (RT - RG), 0), 1)) * (TH - 1);
  const i = Math.min(TW - 2, x | 0), j = Math.min(TH - 2, y | 0), fx = x - i, fy = y - j, o = (j * TW + i) * 3, w = TW * 3;
  for (let q = 0; q < 3; q++) out[q] = (trans[o + q] * (1 - fx) + trans[o + 3 + q] * fx) * (1 - fy) + (trans[o + w + q] * (1 - fx) + trans[o + w + 3 + q] * fx) * fy;
  return out;
}
const phR = c => 3 / (16 * Math.PI) * (1 + c * c), phM = c => 3 / (8 * Math.PI) * (1 - G * G) * (1 + c * c) / ((2 + G * G) * Math.pow(1 + G * G - 2 * G * c, 1.5));
const ts = [0, 0, 0];
// Second-order scattering, closed as a geometric series (isotropic).
const MN = 20, multi = new Float32Array(MN * MN * 3);
function bakeMulti() {
  for (let j = 0; j < MN; j++) for (let i = 0; i < MN; i++) {
    const h = (j / (MN - 1)) ** 2 * 60, mus = i / (MN - 1) * 1.2 - 0.2, r = RG + h, L2 = [0, 0, 0], F = [0, 0, 0], D = 48;
    for (let k = 0; k < D; k++) {
      const z = 1 - 2 * (k + 0.5) / D, ph = k * 2.39996323, sx = Math.sqrt(1 - z * z) * Math.cos(ph), ground = hitsGround(r, z);
      const len = ground ? -r * z - Math.sqrt(r * r * (z * z - 1) + RG * RG) : toTop(r, z), n = 14, th = [1, 1, 1];
      for (let s = 0; s < n; s++) {
        const t0 = (s / n) ** 2 * len, t1 = ((s + 1) / n) ** 2 * len, t = (t0 + t1) / 2, dt = t1 - t0, rr = Math.sqrt(r * r + t * t + 2 * r * z * t), hh = rr - RG, d = dens(hh);
        T(hh, (r * mus + t * (sx * Math.sqrt(1 - mus * mus) + z * mus)) / rr, ts);
        for (let q = 0; q < 3; q++) { const sc = d[0] * BR[q] + d[1] * BMS, ex = d[0] * BR[q] + d[1] * BME + d[2] * BO[q], st = Math.exp(-ex * dt), I = th[q] * (1 - st) / Math.max(ex, 1e-9) * sc; L2[q] += I * ts[q] / (4 * Math.PI) / D; F[q] += I / D; th[q] *= st; }
      }
      if (ground) { T(0.001, mus, ts); for (let q = 0; q < 3; q++) L2[q] += th[q] * ts[q] * Math.max(mus, 0) * 0.55 / Math.PI / D; }
    }
    for (let q = 0; q < 3; q++) multi[(j * MN + i) * 3 + q] = L2[q] / (1 - F[q]);
  }
}
function M(h, mu, out) {
  const x = Math.min(Math.max((mu + 0.2) / 1.2, 0), 1) * (MN - 1), y = Math.sqrt(Math.min(h / 60, 1)) * (MN - 1), i = Math.min(MN - 2, x | 0), j = Math.min(MN - 2, y | 0), fx = x - i, fy = y - j, o = (j * MN + i) * 3, w = MN * 3;
  for (let q = 0; q < 3; q++) out[q] = (multi[o + q] * (1 - fx) + multi[o + 3 + q] * fx) * (1 - fy) + (multi[o + w + q] * (1 - fx) + multi[o + w + 3 + q] * fx) * fy;
  return out;
}
const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
// The colours of a clear dawn that a thin model misses: gold low round the sun, rose to either side, and opposite the sun a pink
// belt over the blue shadow of the earth. y: sine of the elevation, ca: cosine of the azimuth away from the sun.
function dawn(y, ca, o) {
  const e = Math.asin(Math.min(1, y)) * 57.3, l = 0.30 * o[0] + 0.56 * o[1] + 0.14 * o[2], put = (c, k) => { for (let q = 0; q < 3; q++) o[q] += (c[q] * l - o[q]) * k; };
  const sunny = ss(-0.1, 0.95, ca), side = ss(-0.75, 0.0, ca) * (1 - 0.75 * ss(0.35, 0.95, ca)), anti = ss(0.25, -0.85, ca);
  put([1.78, 0.80, 0.26], 0.84 * sunny * Math.exp(-((e / 7) ** 1.5)));
  put([1.62, 0.83, 0.64], 0.72 * side * Math.exp(-(((e - 2.0) / 5.2) ** 2)));
  const belt = anti * Math.exp(-(((e - 6.6) / (e < 6.6 ? 3.6 : 6.2)) ** 2)); put([1.82, 0.83, 0.48], 0.72 * belt); for (let q = 0; q < 3; q++) o[q] *= 1 + 0.45 * belt;
  put([0.66, 1.00, 1.62], 0.72 * anti * ss(4.6, 1.0, e)); const dim = 1 - 0.30 * anti * ss(4.8, 0.6, e); for (let q = 0; q < 3; q++) o[q] *= dim;
}
const tm = [0, 0, 0];
function sky(dx, dy, dz, out) {
  const r = RG + CAM, L = toTop(r, dy), n = 36, c = dx * SUN_DIR.x + dy * SUN_DIR.y + dz * SUN_DIR.z, pr = phR(c), pm = phM(c), th = [1, 1, 1]; out[0] = out[1] = out[2] = 0;
  for (let s = 0; s < n; s++) {
    const t0 = (s / n) ** 2 * L, t1 = ((s + 1) / n) ** 2 * L, t = (t0 + t1) / 2, dt = t1 - t0, rr = Math.sqrt(r * r + t * t + 2 * r * dy * t), h = Math.max(0, rr - RG), d = dens(h), mus = (r * SUN_DIR.y + t * c) / rr;
    T(h, mus, ts); M(h, mus, tm);
    for (let q = 0; q < 3; q++) {
      const sr = d[0] * BR[q], sm = d[1] * BMS, ex = sr + d[1] * BME + d[2] * BO[q], st = Math.exp(-ex * dt);
      out[q] += th[q] * (1 - st) / Math.max(ex, 1e-9) * SOLAR[q] * (ts[q] * (sr * pr + sm * pm) + tm[q] * (sr + sm)); th[q] *= st;
    }
  }
  return out;
}

export const SKY_W = 96, SKY_H = 128;
// Returns { texture, sun, sh }. Table: u = sqrt(angle from the sun's azimuth / PI), v = sqrt(dir.y).
export function bakeSky() {
  bakeTransmittance(); bakeMulti();
  const T0 = T(CAM, SUN_DIR.y, [0, 0, 0]), sun = T0.map((x, q) => x * SOLAR[q] * [0.98, 1.05, 1.0][q] / Math.PI);   // radiance of a white card facing the sun
  const data = new Uint16Array(SKY_W * SKY_H * 4), hf = THREE.DataUtils.toHalfFloat, az0 = Math.atan2(SUN_DIR.z, SUN_DIR.x), o = [0, 0, 0];
  const sh = Array.from({ length: 4 }, () => new THREE.Vector3()); let up = [0, 0, 0];
  const lin = new Float32Array(SKY_W * SKY_H * 3);
  for (let j = 0; j < SKY_H; j++) for (let i = 0; i < SKY_W; i++) {
    const y = (j / (SKY_H - 1)) ** 2, a = az0 + (i / (SKY_W - 1)) ** 2 * Math.PI, c = Math.sqrt(Math.max(0, 1 - y * y));
    sky(Math.cos(a) * c, y, Math.sin(a) * c, o); dawn(y, Math.cos(a - az0), o); const k = (j * SKY_W + i); for (let q = 0; q < 3; q++) { lin[k * 3 + q] = o[q]; data[k * 4 + q] = hf(Math.min(o[q], 6e4)); } data[k * 4 + 3] = hf(1);
  }
  const read = (dx, dy, dz) => { const v = Math.round(Math.sqrt(Math.max(dy, 0)) * (SKY_H - 1)); let a = Math.abs(Math.atan2(dz, dx) - az0); if (a > Math.PI) a = 2 * Math.PI - a; return (v * SKY_W + Math.round(Math.sqrt(a / Math.PI) * (SKY_W - 1))) * 3; };
  // Order-1 harmonics of everything that is not the sun: sky above, sunlit cloud below.
  const N = 4000; for (let k = 0; k < N; k++) { const y = (k + 0.5) / N, ph = k * 2.39996323, c = Math.sqrt(1 - y * y), i = read(Math.cos(ph) * c, y, Math.sin(ph) * c); for (let q = 0; q < 3; q++) up[q] += lin[i + q] * y * 2 / N; }
  const deck = up.map((x, q) => 0.80 * (x * 0.8 + sun[q] * 0.33));
  for (let k = 0; k < N; k++) {
    const y = 1 - 2 * (k + 0.5) / N, ph = k * 2.39996323, c = Math.sqrt(1 - y * y), x = Math.cos(ph) * c, z = Math.sin(ph) * c, i = y > 0 ? read(x, y, z) : 0;
    const L = new THREE.Vector3(...(y > 0 ? [lin[i], lin[i + 1], lin[i + 2]] : deck.map((d, q) => d * (1 + 0.35 * (x * SUN_DIR.x + z * SUN_DIR.z) * (q === 2 ? -0.3 : 1)))));
    // irradiance / PI of a cosine lobe: c0 = mean radiance, c1 = 2 * mean(L * dir)
    sh[0].addScaledVector(L, 1 / N); sh[1].addScaledVector(L, 2 * x / N); sh[2].addScaledVector(L, 2 * y / N); sh[3].addScaledVector(L, 2 * z / N);
  }
  const texture = new THREE.DataTexture(data, SKY_W, SKY_H, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.needsUpdate = true;
  return { texture, sun: new THREE.Vector3(...sun), sh, deck: new THREE.Vector3(...deck), up: new THREE.Vector3(...up) };
}
