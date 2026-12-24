// The body plan: proportions, landmark positions and the mapping between texture space and the resting body.
// Rest coordinates are metres: x to its right, y toward its back, a (GLSL .z) from the nose tip toward the tail.
import * as THREE from 'three';
import { BODY_LENGTH as L } from '../core/shared.js';

export { L };
// Texture u -> metres from the nose. The head gets almost three times the texel density of the body.
export const K = 0.35, FAN = 88;                 // FAN: skin ahead of this station is addressed by rays that fan out to the nose
export const uToG = u => L * u * (K + (1 - K) * u);
export const gToU = g => (-K + Math.sqrt(K * K + 4 * (1 - K) * Math.max(g, 0) / L)) / (2 * (1 - K));

export const EYE = { c: new THREE.Vector3(40.5, 5.5, 127), r: 9.2, shell: 12.6, axis: new THREE.Vector3(0.95, 0.10, -0.30).normalize() };
// Long side fins: a = root station, th = angle round the body, span and chord in metres.
export const FINS = [
  { a: 262, th: 2.02, span: 265, chord: 50, sweep: 0.50, droop: -0.30, side: 1 }, { a: 262, th: -2.02, span: 265, chord: 50, sweep: 0.50, droop: -0.30, side: -1 },
  { a: 742, th: 2.2, span: 96, chord: 25, sweep: 0.85, droop: -0.3, side: 1 }, { a: 742, th: -2.2, span: 96, chord: 25, sweep: 0.85, droop: -0.3, side: -1 },
];
export const WOUNDS = [ // a, theta, half length, half height, tilt, openness
  [452, 1.18, 21, 7.5, 0.30, 1.0], [610, -1.0, 17, 6.5, -0.35, 0.8], [350, 0.72, 10, 3.6, 0.6, 0.4],
];

// Seeded randomness.
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// Smooth monotone curve through [x, y] keys.
export function curve(keys) {
  const n = keys.length, x = keys.map(k => k[0]), y = keys.map(k => k[1]), d = [], m = [];
  for (let i = 0; i < n - 1; i++) d[i] = (y[i + 1] - y[i]) / (x[i + 1] - x[i]);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]);
  return v => {
    if (v <= x[0]) return y[0]; if (v >= x[n - 1]) return y[n - 1];
    let i = 0; while (v > x[i + 1]) i++;
    const h = x[i + 1] - x[i], t = (v - x[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * y[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}
// Upper body: half width, height above and below the axis. Lower jaw: lip line, half width, depth.
const P = {
  w:    curve([[0, 25], [30, 32], [60, 38.5], [90, 43], [120, 46.5], [150, 51.5], [195, 56], [245, 58.5], [300, 57.5], [400, 55], [520, 50.5], [660, 45], [800, 38.5], [960, 31], [1120, 23.5], [1280, 16.5], [1420, 10.5], [1530, 6], [1609, 1.6]]),
  top:  curve([[0, 15], [30, 20], [60, 26], [90, 33], [118, 39.5], [150, 42], [195, 45.5], [245, 50], [300, 52.5], [400, 53], [520, 51], [660, 47], [800, 42], [960, 36], [1120, 29], [1280, 21.5], [1420, 14], [1530, 8], [1609, 2]]),
  bot:  curve([[0, 12], [60, 27], [110, 43], [150, 54], [195, 57.5], [245, 58], [300, 57.5], [400, 55], [520, 50], [660, 45], [800, 40], [960, 34], [1120, 27], [1280, 20], [1420, 13.5], [1530, 7.5], [1609, 2]]),
  n:    curve([[0, 2.5], [90, 2.45], [180, 2.25], [300, 2.1], [700, 2.05], [1609, 2]]),
  lip:  curve([[0, -5], [25, -1.5], [50, 1.5], [75, 1], [98, -5], [118, -14], [138, -25], [160, -37], [190, -50], [240, -60]]),
  jw:   curve([[0, 27], [30, 37.5], [60, 45], [90, 49.5], [125, 52.5], [170, 53.5], [240, 50]]),
  jb:   curve([[0, 21], [30, 34], [60, 44], [90, 51], [125, 55.5], [180, 57], [240, 52]]),
};
export const PROFILE_N = 2048;
export function profileTexture() {
  const d = new Float32Array(PROFILE_N * 2 * 4);
  for (let i = 0; i < PROFILE_N; i++) {
    const a = uToG(i / (PROFILE_N - 1)), o = i * 4, q = o + PROFILE_N * 4;
    d[o] = P.w(a); d[o + 1] = P.top(a); d[o + 2] = P.bot(a); d[o + 3] = P.n(a);
    d[q] = P.lip(a); d[q + 1] = P.jw(a); d[q + 2] = P.jb(a);
  }
  const t = new THREE.DataTexture(d, PROFILE_N, 2, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t;
}

const f = x => x.toFixed(5), v3 = v => `vec3(${f(v.x)},${f(v.y)},${f(v.z)})`;
export const GLSL_ANATOMY = /* glsl */`
const float BL = ${f(L)}, KU = ${f(K)}, FAN = ${f(FAN)};
float uToG(float u){ return BL * u * (KU + (1.0 - KU) * u); }
float gToU(float g){ return (-KU + sqrt(KU * KU + 4.0 * (1.0 - KU) * max(g, 0.0) / BL)) / (2.0 * (1.0 - KU)); }
const vec3 EYE_C = ${v3(EYE.c)}, EYE_A = ${v3(EYE.axis)}; const float EYE_R = ${f(EYE.r)}, EYE_SHELL = ${f(EYE.shell)};
// Distance in metres to the edge of the lids, negative inside the opening. q is relative to the eye centre, on the right side of the head.
float eyeOpen(vec3 q){
  vec3 f = normalize(vec3(EYE_A.z, 0.0, -EYE_A.x)), u = cross(f, EYE_A); if (u.y < 0.0) u = -u;   // f points forward along the head
  vec3 d = normalize(q); float x = dot(d, f), y = dot(d, u) + x * 0.16, z = dot(d, EYE_A);
  float ax = x / 0.86, k = max(1.0 - ax * ax, 0.0);
  float up = 0.40 * pow(k, 0.75) - 0.02, lo = -0.40 * pow(k, 0.62) - 0.02;
  float e = max(y - up, lo - y); e = max(e, (abs(ax) - 1.0) * 0.8); if (z < 0.0) e = max(e, 0.5);
  return e * length(q);
}`;
