// Clear-air scattering: Rayleigh, Mie and ozone with a multiple-scattering estimate, integrated once at start-up for the fixed sun.
// Radiance unit: a white matte card facing the sun outside the atmosphere has radiance SUN_POWER.
import * as THREE from 'three';
import { SUN_DIR, GLSL_NOISE } from '../core/shared.js';
import { Pass, target } from './gpu.js';
export const SUN_POWER = 10, ALT0 = 1.4;           // ALT0: km above the ocean at y = 0
const R0 = 6360, RT = 6460;
// Light is scattered as if the sun stood a little lower than it is drawn: deeper gold and longer blue, same shadows.
const EL = 5.6 * Math.PI / 180, az0 = Math.hypot(SUN_DIR.x, SUN_DIR.z), SUN = new THREE.Vector3(SUN_DIR.x / az0 * Math.cos(EL), Math.sin(EL), SUN_DIR.z / az0 * Math.cos(EL));
const RAY = [5.802e-3, 13.558e-3, 33.1e-3], MIE_S = 3.2e-3, MIE_E = 3.5e-3, OZ = [0.65e-3 * 1.35, 1.881e-3 * 1.35, 0.085e-3 * 1.35];

// Sun colour reaching height y (km above ocean), on the CPU.
export function sunColor(alt = ALT0 + 0.2) {
  const mu = SUN.y, o = [0, 0, 0], N = 400; let r = R0 + alt;
  const L = -r * mu + Math.sqrt(r * r * mu * mu - r * r + RT * RT), ds = L / N;
  for (let i = 0; i < N; i++) { const t = (i + 0.5) * ds, h = Math.sqrt(r * r + t * t + 2 * r * t * mu) - R0;
    for (let c = 0; c < 3; c++) o[c] += ds * (RAY[c] * Math.exp(-h / 8) + MIE_E * Math.exp(-h / 1.2) + OZ[c] * Math.max(0, 1 - Math.abs(h - 25) / 15)); }
  return o.map(x => SUN_POWER * Math.exp(-x));
}
const v3 = a => `vec3(${a.map(x => x.toFixed(6)).join(',')})`;
const COMMON = `
const float R0 = ${R0.toFixed(1)}, RT = ${RT.toFixed(1)}, PI = 3.14159265; const vec3 RAY = ${v3(RAY)}, OZ = ${v3(OZ)}; const float MS = ${MIE_S}, ME = ${MIE_E};
const vec3 SUND = ${v3(SUN_DIR.toArray())}, SUN = ${v3(SUN.toArray())};
float top(float r, float mu){ return -r * mu + sqrt(max(r * r * (mu * mu - 1.0) + RT * RT, 0.0)); }
float gnd(float r, float mu){ float d = r * r * (mu * mu - 1.0) + R0 * R0; return (d < 0.0 || mu > 0.0) ? -1.0 : -r * mu - sqrt(d); }
void med(float h, out vec3 sr, out float sm, out vec3 ext){ sr = RAY * exp(-h / 8.0); float m = exp(-h / 1.2); sm = MS * m; ext = sr + ME * m + OZ * max(0.0, 1.0 - abs(h - 25.0) / 15.0); }
vec3 trans(float r, float mu){ if (gnd(r, mu) > 0.0) return vec3(0); float L = top(r, mu), ds = L / 40.0; vec3 o = vec3(0), sr, e; float sm;
  for (int i = 0; i < 40; i++) { float t = (float(i) + 0.5) * ds; med(sqrt(r * r + t * t + 2.0 * r * t * mu) - R0, sr, sm, e); o += e * ds; } return exp(-o); }
float phR(float m){ return 0.0596831 * (1.0 + m * m); }
float phM(float m){ const float g = 0.78; return 0.0795775 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * m, 1.5) ; }`;

export function bakeSky(renderer) {
  // Multiple scattering per height and sun height, isotropic after the first bounce.
  const ms = target(32, 32), sky = target(1024, 512, { wrap: THREE.ClampToEdgeWrapping, mips: false }); sky.texture.wrapS = THREE.RepeatWrapping;
  new Pass(renderer, COMMON + `
  void main(){ float r = R0 + 0.02 + vUv.y * vUv.y * 90.0, ms = vUv.x * 2.0 - 1.0; vec3 s = vec3(sqrt(max(0.0, 1.0 - ms * ms)), ms, 0.0), L2 = vec3(0), F = vec3(0);
    for (int i = 0; i < 64; i++) { float a = (float(i) + 0.5) / 64.0, y = 1.0 - 2.0 * a, p = float(i) * 2.399963; vec3 d = vec3(sqrt(1.0 - y * y) * vec2(cos(p), sin(p)), y).xzy;
      float g = gnd(r, d.y), len = g > 0.0 ? g : top(r, d.y), ds = len / 20.0; vec3 T = vec3(1);
      for (int k = 0; k < 20; k++) { float t = (float(k) + 0.5) * ds; vec3 q = vec3(0, r, 0) + d * t; float rr = length(q); vec3 sr, e; float sm; med(rr - R0, sr, sm, e);
        vec3 st = exp(-e * ds), sc = sr + sm, w = T * (1.0 - st) / max(e, 1e-6); L2 += w * sc * trans(rr, dot(q / rr, s)) * 0.0795775; F += w * sc; T *= st; }
      if (g > 0.0) { vec3 q = normalize(vec3(0, r, 0) + d * len); L2 += T * trans(R0 + 0.01, dot(q, s)) * max(dot(q, s), 0.0) * 0.5 / PI; } }
    L2 /= 64.0; F /= 64.0; o0 = vec4(L2 / (1.0 - F), 1.0); }`, {}).draw(ms);
  // Panorama. u: azimuth round the world, v: 0 straight down, 0.5 horizon, 1 zenith, packed towards the horizon.
  // Below the horizon it holds the haze seen over the dark ocean. High ice cloud is painted in, lit by the same light.
  new Pass(renderer, COMMON + GLSL_NOISE + `uniform sampler2D tMS;
  vec3 msc(float r, float mu){ return texture(tMS, vec2(mu * 0.5 + 0.5, sqrt((r - R0) / 90.0))).rgb; }
  float cirrus(vec2 p){ vec2 q = mat2(0.86, 0.5, -0.5, 0.86) * p; vec2 w = vec2(shFbm(q * 0.05 + 3.0), shFbm(q * 0.05 + 9.0)) - 0.5;
    float a = shFbm(q * vec2(0.045, 0.16) + w * 3.4 + 20.0), b = shFbm(q * vec2(0.22, 1.1) + w * 9.0), c = shFbm(q * 0.028 + 41.0);
    return smoothstep(0.42, 0.75, a * 0.7 + b * 0.42) * smoothstep(0.46, 0.66, c); }
  void main(){ float e = (vUv.y - 0.5) * 2.0; e = sign(e) * e * e * 1.5707963; float az = vUv.x * 6.2831853; vec3 d = vec3(cos(e) * sin(az), sin(e), cos(e) * cos(az));
    float r = R0 + ${ALT0.toFixed(2)} + 0.15, m = dot(d, SUND), g = gnd(r, d.y), len = g > 0.0 ? g : top(r, d.y); vec3 T = vec3(1), L = vec3(0);
    float tc = d.y > 0.0 ? (-(r) * d.y + sqrt(r * r * d.y * d.y - r * r + (R0 + 9.5) * (R0 + 9.5))) : 1e9; bool done = false;
    const int N = 160; float prev = 0.0;
    for (int k = 0; k < N; k++) { float x = (float(k) + 1.0) / float(N), t1 = len * x * x, ds = t1 - prev, t = 0.5 * (t1 + prev); prev = t1;
      vec3 q = vec3(0, r, 0) + d * t; float rr = length(q), mu = dot(q / rr, SUN); vec3 sr, ex; float sm; med(rr - R0, sr, sm, ex);
      vec3 st = exp(-ex * ds), src = trans(rr, mu) * (sr * phR(m) + sm * phM(m)) + msc(rr, mu) * (sr + sm);
      if (!done && t > tc) { done = true; vec3 cp = d * tc; float c = cirrus(cp.xz) * smoothstep(0.02, 0.13, d.y) * 0.20; float back = pow(max(m, 0.0), 8.0);
        vec3 lit = trans(R0 + 9.5, mu) * (0.16 + 0.5 * back) + msc(rr, mu) * 9.0; L += T * c * lit; T *= 1.0 - c * 0.7; }
      L += T * src * (1.0 - st) / max(ex, vec3(1e-7)); T *= st; }
    o0 = vec4(L * PI * ${SUN_POWER.toFixed(1)}, 1.0); }`, { tMS: { value: ms.texture } }).draw(sky);
  return sky;
}
// Cosine-weighted light on a surface: sky above, sunlit cloud sea below, stored as a constant and a direction (4 colours).
export function ambientFrom(renderer, sky, floor) {
  const w = 1024, h = 512, px = new Uint16Array(w * h * 4); renderer.readRenderTargetPixels(sky, 0, 0, w, h, px);
  const f = THREE.DataUtils.fromHalfFloat, A = [0, 1, 2, 3].map(() => new THREE.Vector3()), up = new THREE.Vector3(); let hemi = 0;
  for (let j = 0; j < h; j += 4) for (let i = 0; i < w; i += 8) {
    let e = ((j + 0.5) / h - 0.5) * 2; const de = Math.abs(e) * 2 * 1.5708 * (8 / h); e = Math.sign(e) * e * e * 1.5707963; const az = (i + 0.5) / w * 2 * Math.PI, c = Math.cos(e);
    const d = [c * Math.sin(az), Math.sin(e), c * Math.cos(az)], dw = c * de * (2 * Math.PI * 8 / w), k = (j * w + i) * 4;
    const L = d[1] > 0 ? [f(px[k]), f(px[k + 1]), f(px[k + 2])] : floor;
    if (d[1] > 0) { const q = dw * d[1]; up.x += L[0] * q; up.y += L[1] * q; up.z += L[2] * q; hemi += q; }
    const add = (v, s) => { v.x += L[0] * dw * s; v.y += L[1] * dw * s; v.z += L[2] * dw * s; };
    add(A[0], 0.25 / Math.PI); add(A[1], 0.5 * d[0] / Math.PI); add(A[2], 0.5 * d[1] / Math.PI); add(A[3], 0.5 * d[2] / Math.PI);
  }
  return { sh: A, zenith: up.multiplyScalar(1 / hemi) };
}
