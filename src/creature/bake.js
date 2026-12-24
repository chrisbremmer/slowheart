// Draws the whole hide once, on the graphics card, into maps laid out in resting (s, theta) space:
//   splats  scars, ring scars, bumps and barnacles stamped one by one (additive)
//   height  every relief layer in metres, 32-bit; also read back so that mesh and collision use the same relief
//   mapA    slope along, slope round, cavity, slope variance  (mips of slope + variance keep far highlights honest)
//   mapB    pale scar tissue, barnacle crust, moss, open wound
// plus three seamless detail tiles: wrinkles (36 m), pores (5 m) and running water.
import * as THREE from 'three';
import { GLSL_NOISE } from '../core/shared.js';
import { L, rng, prof, profTex, sOfU, uOfS, GLSL_SHAPE, EYE, WOUNDS, FIN, mouthTheta } from './shape.js';
const f = (x, d = 4) => Number(x).toFixed(d), PI = Math.PI;
const FULL = 'out vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// ---- stamps -------------------------------------------------------------------------------------------------
export const COLONIES = (() => { // barnacle colonies: jaw line, brow, fin roots, back, belly, flanks
  const R = rng(77), out = [];
  const add = (z, th, rad, n, big) => out.push({ z, th, rad, n, big });
  for (const side of [1, -1]) { for (let i = 0; i < 7; i++) { const z = 12 + i * 17 + R() * 8; add(z, side * (mouthTheta(z) + 0.24 + R() * 0.12), 5 + R() * 5, 26, 0.55); } add(56, side * 0.95, 10, 40, 0.8); add(74, side * 0.62, 12, 60, 1); add(212, side * 1.86, 15, 80, 1.1); add(252, side * 1.72, 9, 40, 0.8); add(140, side * 1.2, 7, 26, 0.7); }
  add(17, 0.12, 9, 46, 0.7); add(38, -0.3, 8, 34, 0.7);
  for (let i = 0; i < 34; i++) { const z = 190 + Math.pow(R(), 1.25) * 1150, th = (R() * 2 - 1) * PI, k = R(); add(z, th, 6 + k * k * 22, 14 + (k * k * 90 | 0), 0.55 + k * 0.8); }
  add(412, 0.72, 17, 100, 1.25); add(404, 1.12, 9, 34, 0.9); add(336, 1.42, 9, 34, 0.8);
  return out;
})();

function stamps() {
  const R = rng(1234), P = [], g = () => (R() + R() + R()) / 1.5 - 1; // z th halfLen halfWid | rot type seed curve
  const put = (z, th, a, b, rot, type, curve = 0) => { const seed = R(); for (const w of [-1, 0, 1]) if (Math.abs(th + w * 2 * PI) < PI + 1.2) P.push(z, th + w * 2 * PI, a, b, rot, type, seed, curve); };
  const rake = (z, th, len, wid, rot, n, gap) => { for (let i = 0; i < n; i++) { const o = (i - (n - 1) / 2) * gap * (0.8 + R() * 0.4); put(z - Math.sin(rot) * o + g() * len * 0.2, th + Math.cos(rot) * o / Math.max(prof(z, 0), 8), len * (0.55 + R() * 0.6), wid * (0.6 + R() * 0.7), rot + g() * 0.06, 0, g() * 0.0022); } };
  // The brow carries the worst of it.
  for (let i = 0; i < 26; i++) rake(22 + R() * 105, g() * 1.0, 8 + R() * 24, 0.45 + R() * 0.8, g() * 1.3, 1 + (R() * 3 | 0), 3 + R() * 2);
  rake(66, 0.42, 38, 1.7, 0.5, 3, 7); rake(80, -0.55, 32, 1.5, -0.7, 2, 6);
  // Rope burns, teeth and hulls along the flanks: mostly lengthwise, in parallel groups.
  for (let i = 0; i < 120; i++) { const z = 130 + Math.pow(R(), 1.2) * 1250; rake(z, (R() * 2 - 1) * 2.6, 9 + Math.pow(R(), 2.2) * 75, 0.35 + Math.pow(R(), 2) * 1.5, (R() < 0.7 ? g() * 0.55 : g() * 1.5), 1 + (Math.pow(R(), 1.6) * 5 | 0), 2.2 + R() * 3.6); }
  rake(368, 1.05, 60, 1.9, 0.22, 4, 6.5); rake(430, 0.7, 48, 1.5, -0.35, 3, 5); rake(330, 1.75, 40, 1.3, 0.8, 3, 5);
  // Ring scars where barnacles have dropped off, and old round bites.
  for (let i = 0; i < 2900; i++) { const c = R() < 0.72 ? COLONIES[R() * COLONIES.length | 0] : null, z = c ? c.z + g() * c.rad * 3.2 : 15 + R() * 1450, th = c ? c.th + g() * c.rad * 3.2 / Math.max(prof(z, 0), 8) : (R() * 2 - 1) * PI; if (z < 6) continue; const s = 0.75 + Math.pow(R(), 2.2) * 2.1, k = R() < 0.35 ? 1 + (R() * 4 | 0) : 1; for (let j = 0; j < k; j++) { const a = R() * 6.28, d = j ? s * 1.9 : 0; put(z + Math.cos(a) * d, th + Math.sin(a) * d / Math.max(prof(z, 0), 8), s * (0.75 + R() * 0.5), s * (0.7 + R() * 0.5), R() * 3, 1); } }
  // Bumps on brow and chin, each with a pit where a bristle once grew.
  for (const side of [1, -1]) for (let row = 0; row < 4; row++) for (let i = 0; i < 9; i++) { const z = 15 + i * 9.2 + g() * 2.4; put(z, side * (0.16 + row * 0.33 + g() * 0.05), 2.1 + R() * 1.5, 2.0 + R() * 1.2, R() * 3, 2); }
  for (const side of [1, -1]) for (let row = 0; row < 2; row++) for (let i = 0; i < 12; i++) { const z = 9 + i * 8.6 + g() * 2; put(z, side * (mouthTheta(z) + 0.16 + row * 0.15 + g() * 0.03), 1.6 + R() * 1.2, 1.6 + R(), R() * 3, 2); }
  // Colonies: a crust, then the smaller shells as relief (the house-size ones are real meshes).
  for (const c of COLONIES) {
    for (let i = 0; i < 5; i++) put(c.z + g() * c.rad * 0.7, c.th + g() * c.rad * 0.7 / Math.max(prof(c.z, 0), 8), c.rad * (0.6 + R() * 0.5), c.rad * (0.45 + R() * 0.4), R() * 3, 3);
    for (let i = 0; i < c.n * 4; i++) { const a = R() * 2 * PI, d = c.rad * 1.5 * Math.sqrt(R()) * (0.4 + 0.6 * R()), s = 0.55 + Math.pow(R(), 2) * 1.5; put(c.z + Math.cos(a) * d, c.th + Math.sin(a) * d / Math.max(prof(c.z, 0), 8), s, s, R() * 6, 4); }
  }
  return new Float32Array(P);
}
const SPLAT_V = GLSL_SHAPE + /* glsl */`
in vec4 aA, aB; out vec2 vQ; flat out vec4 vI; flat out vec2 vH;
void main() { float pad = aB.y < 0.5 ? 3.2 : 1.9, bend = abs(aB.w) * aA.z * aA.z; vec2 half_ = vec2(aA.z * 1.05, aA.w * pad + bend + (aB.y < 0.5 ? 1.0 : 0.0)); if (aB.y > 0.5) half_ = aA.zw * pad;
  vQ = position.xy * half_; float c = cos(aB.x), s = sin(aB.x); vec2 m = vec2(vQ.x * c - vQ.y * s, vQ.x * s + vQ.y * c);
  float z = max(aA.x + m.x, 0.0), r = max(shProf(max(aA.x, 1.0)).x, 2.0); vI = aB; vH = aA.zw;
  gl_Position = vec4(uOfS(min(z / ${f(L, 1)}, 1.0)) * 2.0 - 1.0, (aA.y + m.y / r) / ${f(PI)} , 0.0, 1.0); }`;
const SPLAT_F = GLSL_NOISE + /* glsl */`
in vec2 vQ; flat in vec4 vI; flat in vec2 vH; out vec4 o;
void main() { float sd = vI.z * 91.0; o = vec4(0.0);
  if (vI.y < 0.5) { // healed gash: sunken bed, raised pale lips, stitched across
    float t = vQ.x / vH.x, w = vH.y * pow(max(0.0, 1.0 - t * t), 0.6) * (0.55 + 0.9 * shNoise(vec2(vQ.x * 0.22, sd)));
    float y = vQ.y - vI.w * vQ.x * vQ.x - (shNoise(vec2(vQ.x * 0.07, sd + 7.0)) - 0.5) * 2.2 - (shNoise(vec2(vQ.x * 0.6, sd + 3.0)) - 0.5) * 0.35, d = abs(y) / max(w, 0.05);
    float bed = exp(-d * d * 1.3), lip = exp(-pow((d - 1.55) / 0.55, 2.0)), on = smoothstep(0.03, 0.25, w), deep = min(0.34 * vH.y, 0.46);
    float stitch = pow(abs(sin(vQ.x * 2.1 / max(vH.y, 0.4) + 3.0 * shNoise(vec2(vQ.x * 0.5, sd + 1.0)))), 6.0);
    o.r = on * (-deep * bed + deep * 0.42 * lip - 0.12 * deep * stitch * bed); o.g = on * (lip * 0.95 + bed * 0.75 * step(0.3, vI.z) + stitch * bed * 0.25) * (0.45 + 0.55 * shNoise(vQ * vec2(0.5, 1.6) + sd)); o.a = on * bed * 0.6;
  } else if (vI.y < 1.5) { // ring scar
    float d = length(vQ / vH), a = atan(vQ.y, vQ.x), k = 0.75 + 0.5 * shNoise(vec2(a * 2.0 + 9.0, sd)); d *= mix(1.0, 1.15, shNoise(vec2(cos(a), sin(a)) * 2.0 + sd)); float ring = smoothstep(0.62, 0.74, d) * smoothstep(1.0, 0.90, d), tick = pow(abs(sin(a * 9.0 + sd)), 5.0) * smoothstep(0.3, 0.7, d) * step(d, 0.8);
    o.r = (0.13 * ring - 0.10 * exp(-d * d * 3.0)) * min(vH.x, 1.6); o.g = (ring * 1.05 * k + 0.35 * tick + 0.10 * exp(-d * d * 4.0)) * (0.30 + 0.70 * vI.z); o.a = 0.3 * exp(-d * d * 3.0);
  } else if (vI.y < 2.5) { // bump
    float d = length(vQ / vH) + 0.12 * (shNoise(vQ * 0.9 + sd) - 0.5); o.r = 1.35 * exp(-d * d * 1.9) - 0.5 * exp(-d * d * 60.0); o.g = 0.22 * exp(-d * d * 5.0);
  } else if (vI.y < 3.5) { // crust
    float d = length(vQ / vH) + 0.75 * (shFbm(vQ * 0.28 + sd) - 0.5); float m = 1.0 - smoothstep(0.55, 1.0, d); o.b = m * 0.8; o.r = m * (0.18 + 0.35 * shNoise(vQ * 1.1 + sd));
  } else { // small shell: ridged cone with a hollow
    float d = length(vQ / vH), a = atan(vQ.y, vQ.x), rib = 0.8 + 0.2 * sin(a * 7.0 + sd * 9.0); float cone = clamp((1.12 - d) / 0.62, 0.0, 1.0), hole = 1.0 - smoothstep(0.22, 0.36, d);
    o.r = vH.x * (0.30 * cone * rib - 0.12 * hole); o.b = smoothstep(1.2, 0.95, d); o.a = hole * 0.9; o.g = -0.15 * hole;
  } }`;

// ---- relief -------------------------------------------------------------------------------------------------
const RELIEF = /* glsl */`
struct Skin { float z, th, r, side, bel; vec3 p; };
Skin skinAt(vec2 uv) { Skin k; k.z = sOfU(uv.x) * ${f(L, 1)}; k.th = (uv.y * 2.0 - 1.0) * ${f(PI, 6)}; vec4 pr = shProf(k.z); float c = cos(k.th), s = sin(k.th), h = c > 0.0 ? pr.y : pr.z;
  k.r = max(length(vec2(pr.x * c, h * s)), 0.4); k.p = vec3(pr.x * s, h * c, k.z); k.side = k.th < 0.0 ? -1.0 : 1.0; k.bel = ${f(PI, 6)} - abs(k.th); return k; }
float crease(vec3 q, float w) { float n = abs(2.0 * shNoise(q) - 1.0); return exp(-n * n / (w * w)); }
float gauss(float x, float w) { x /= w; return exp(-x * x); }
float mouth(float z) { float t = min(z / 140.0, 1.1); return 1.60 - 0.13 * sin(min(t, 1.0) * 3.1) + 0.62 * smoothstep(0.38, 1.02, t); }
float wound(Skin k, int i, out float rib) { vec4 w = i == 0 ? vec4(${WOUNDS.slice(0, 1).map(w => [w.z, w.th, w.a, w.b].map(x => f(x)).join())}) : vec4(${WOUNDS.slice(1, 2).map(w => [w.z, w.th, w.a, w.b].map(x => f(x)).join())});
  vec2 q = vec2(k.z - w.x, (k.th - w.y) * k.r); rib = 0.0; if (abs(q.x) > w.z * 1.8 || abs(q.y) > w.w * 2.0) return 9.0; float e = length(q / w.zw) + 0.34 * (shNoise(k.p * 0.13) - 0.5) + 0.16 * (shNoise(k.p * 0.5) - 0.5);
  float x = q.x + 0.014 * q.y * q.y + 1.6 * (shNoise(vec2(q.y * 0.1, 3.0)) - 0.5); rib = gauss((fract(x / 9.0) - 0.5) * 9.0, 1.75); return e; }
float mossAt(Skin k) { float a = abs(k.th * k.r), n = shFbm(k.p * vec3(0.05, 0.05, 0.028)), n2 = shFbm(k.p * vec3(0.22, 0.22, 0.13) + 5.0); float reach = 27.0 * smoothstep(165.0, 300.0, k.z) * (1.0 - smoothstep(820.0, 1130.0, k.z));
  return step(cos(k.th), 9.0) * smoothstep(0.0, 0.30, (reach - a) / 34.0 + (n - 0.5) * 2.3 + (n2 - 0.5) * 0.9 - 0.06) * smoothstep(0.0, 8.0, reach) * smoothstep(-0.1, 0.45, cos(k.th)); }
float pleatEnv(Skin k) { float reach = 1.02 * smoothstep(8.0, 34.0, k.z) + 0.16 * smoothstep(230.0, 330.0, k.z); reach *= 1.0 - 0.62 * smoothstep(420.0, 660.0, k.z); float lip = k.z < 150.0 ? smoothstep(6.0, 13.0, (abs(k.th) - mouth(k.z)) * k.r) : 1.0;
  return smoothstep(reach, reach - 0.13, k.bel) * lip * (1.0 - smoothstep(520.0, 690.0, k.z + 70.0 * shNoise(vec2(k.th * 6.0, 2.0)))) * smoothstep(7.0, 22.0, k.z); }
float pleatGroove(Skin k) { float x = k.bel * 11.6 + 0.8 * (shNoise(vec2(k.z * 0.011, k.bel * 2.0 + k.side * 4.0)) - 0.5) + 0.16 * (shNoise(vec2(k.z * 0.06, k.bel * 9.0)) - 0.5), id = floor(x + 0.5), d = abs(x - id) * k.r / 11.6;
  float odd = mod(id, 2.0), h = shHash(vec2(id, k.side * 3.0 + 8.0)), keep = mix(1.0, smoothstep(40.0 + 90.0 * h, 110.0 + 110.0 * h, k.z) * (1.0 - smoothstep(330.0 + 160.0 * h, 420.0 + 160.0 * h, k.z)), odd);
  float w = 0.75; return keep * exp(-d * d / (w * w)) * 0.8 + keep * 0.35 * exp(-d * d / 5.0); }
float relief(Skin k, vec4 spl) {
  vec3 p = k.p; float z = k.z, H = 0.0, a = abs(k.th), head = 1.0 - smoothstep(120.0, 190.0, z), grow = smoothstep(4.0, 60.0, z), slim = smoothstep(4.0, 30.0, k.r);
  vec3 wp = p + 9.0 * (vec3(shNoise(p * 0.045), shNoise(p * 0.045 + 31.0), shNoise(p * 0.045 + 57.0)) - 0.5);
  // Uneven flesh, so no outline is ever a clean curve.
  H += (4.4 * (shNoise(p * 0.0165 + 3.0) - 0.5) + 2.2 * (shNoise(p * 0.041) - 0.5)) * grow * slim + 0.9 * (shNoise(p * 0.11) - 0.5) * slim;
  // Backbone, and the V-shaped muscle bands of an eel behind the ribs.
  H += 2.8 * gauss(k.th * k.r, 7.5) * pow(0.5 + 0.5 * cos(6.2832 * (z / 23.0 + 0.5 * shNoise(vec2(z * 0.03, 1.0)))), 1.4) * smoothstep(190.0, 300.0, z) * slim;
  float mus = sin(6.2832 * (z + 15.0 * sin(a * 3.3 + 0.4) + 7.0 * shNoise(p * 0.03)) / 27.0); H += 0.75 * mus * abs(mus) * smoothstep(430.0, 720.0, z) * slim * (0.4 + shNoise(p * 0.02 + 8.0));
  // Folds: heavy at neck and armpits, lighter elsewhere.
  float neck = gauss(z - 178.0, 46.0), pit = gauss(z - 282.0, 34.0) * gauss(a - 2.0, 0.6), f1 = 0.45 + 1.1 * neck + 1.5 * pit;
  H -= f1 * 0.95 * crease(wp * vec3(0.014, 0.014, 0.042), 0.12) * grow * slim * smoothstep(0.35, 0.62, shNoise(p * 0.013 + 11.0) + 0.35 * neck);
  H -= f1 * 0.30 * crease(wp * vec3(0.035, 0.035, 0.11) + 9.0, 0.17) * grow * slim * smoothstep(0.42, 0.72, 0.5 * neck + 0.5 * pit + shNoise(p * 0.021 + 4.0));
  H -= 0.10 * crease(wp * vec3(0.10, 0.10, 0.27) + 21.0, 0.2) * smoothstep(0.45, 0.75, shNoise(p * 0.03 + 14.0) + 0.5 * neck); H += 0.34 * (shNoise(p * vec3(0.23, 0.23, 0.17) + 2.0) - 0.5) * slim + 0.12 * (shNoise(p * 0.62 + 12.0) - 0.5);
  // Throat pleats.
  float pe = pleatEnv(k); H += pe * (0.5 - 2.7 * pleatGroove(k) * smoothstep(3.0, 26.0, k.r) * mix(0.6, 1.0, smoothstep(30.0, 120.0, z)));
  // Head: brow, rostral ridge, blowhole guard, jaw line and lips.
  float q = (a - mouth(z)) * k.r, jaw = 1.0 - smoothstep(122.0, 146.0, z), jin = smoothstep(0.0, 9.0, z);
  H += jaw * mix(0.45, 1.0, jin) * (-3.4 * gauss(q + 0.3 * sin(z * 0.5), 1.15) + 2.3 * gauss(q - 5.5, 4.2) + 1.5 * gauss(q + 4.6, 3.4)) + jaw * jin * 2.4 * smoothstep(2.0, 16.0, q) * smoothstep(60.0, 22.0, q);
  H -= 1.9 * gauss(length(vec2(z - 147.0 - 0.02 * q * q, max(abs(q - 6.0) - 11.0, 0.0) * 0.6)), 2.0) ;                          // corner fold
  H += head * (4.2 * gauss(z - 84.0, 27.0) * gauss(a - 0.98, 0.26) + 2.6 * gauss(z - 62.0, 40.0) * gauss(k.th, 0.5) + 1.7 * gauss(k.th * k.r, 3.4) * smoothstep(14.0, 34.0, z) * (1.0 - smoothstep(92.0, 112.0, z)));
  H += 3.6 * gauss(length(vec2(z - 119.0, k.th * k.r * 0.8)), 8.5); H -= 3.4 * gauss(length(vec2((z - 127.0) * 0.22, a * k.r - 2.6 - 0.12 * (z - 127.0))), 0.95);
  // Eye: the socket, and folds of loose skin round it.
  vec2 e = vec2(z - ${f(EYE.z)}, (a - ${f(EYE.th)}) * k.r); float er = length(e), ea = atan(e.y, e.x), wob = 2.2 * (shNoise(vec3(cos(ea), sin(ea), k.side) * 1.7) - 0.5);
  H -= 8.0 * (1.0 - smoothstep(0.45, 1.0, length(e / vec2(12.6, 11.4)))); float ring = (er + wob - 17.5) / 3.7; ring += 0.55 * sin(ea + 0.8) + 0.25 * sin(ea * 2.0 + 2.0); H += (0.95 * sin(ring * 6.2832) * smoothstep(0.38, 0.66, shNoise(vec3(cos(ea) * 1.5, sin(ea) * 1.5, floor(ring) * 3.7 + k.side))) * (0.35 + 0.65 * abs(sin(ea))) + 0.9) * smoothstep(17.2, 19.4, er) * (1.0 - smoothstep(1.6, 3.4, ring));
  // Shoulder over the fin root.
  H += 4.2 * gauss(z - ${f(FIN.z)}, 27.0) * gauss((a - ${f(FIN.th - 0.05)}) * k.r, 13.0);
  float moss = mossAt(k); H += moss * (0.25 + 1.0 * shNoise(p * 0.42) * shNoise(p * 0.9 + 3.0) + 0.9 * (shNoise(p * 0.17) - 0.3));
  H += spl.r * (1.0 - 0.8 * moss);
  float rib; for (int i = 0; i < 2; i++) { float w = wound(k, i, rib); if (w < 8.0) { float in_ = 1.0 - smoothstep(0.74, 1.0, w); H = mix(H, (i == 0 ? -6.5 : -5.0) + 4.0 * rib + 0.8 * (shNoise(p * 0.45) - 0.5), in_) + 1.5 * gauss(w - 1.12, 0.13) * (0.6 + 0.8 * shNoise(p * 0.35)); } }
  return H * smoothstep(0.0, 5.0, z) * smoothstep(1609.0, 1590.0, z);
}`;
const HEAD = GLSL_NOISE + GLSL_SHAPE + RELIEF + 'in vec2 vUv; uniform sampler2D tSpl;';
const HEIGHT_F = HEAD + 'out vec4 o; void main(){ o = vec4(relief(skinAt(vUv), texture(tSpl, vUv)), 0.0, 0.0, 1.0); }';
const MAPA_F = HEAD + /* glsl */`uniform sampler2D tH; out vec4 o; 
#define S textureSize(tH, 0)
float at(ivec2 i) { i.x = clamp(i.x, 0, S.x - 1); i.y = (i.y + S.y * 4) % S.y; return texelFetch(tH, i, 0).r; }
void main() { ivec2 i = ivec2(gl_FragCoord.xy); vec2 px = 1.0 / vec2(S); float s0 = sOfU(vUv.x - px.x), s1 = sOfU(vUv.x + px.x), z = sOfU(vUv.x) * ${f(L, 1)};
  Skin k = skinAt(vUv); vec4 pa = shProf(s0 * ${f(L, 1)}), pb = shProf(s1 * ${f(L, 1)}); float lz = max(length(vec2(pb.x - pa.x, (s1 - s0) * ${f(L, 1)})), 0.02), lt = k.r * 2.0 * px.y * ${f(2 * PI, 6)};
  vec2 g = vec2(at(i + ivec2(1, 0)) - at(i - ivec2(1, 0)), at(i + ivec2(0, 1)) - at(i - ivec2(0, 1))) / vec2(lz, lt); g *= smoothstep(1.0, 9.0, z); float gl = length(g); g *= min(1.0, 1.55 / max(gl, 1e-4));
  // Cavity: how much of the sky the neighbourhood hides, at three sizes.
  float h0 = at(i), occ = 0.0; for (int r = 0; r < 3; r++) { float R = r == 0 ? 0.9 : r == 1 ? 2.6 : 7.0; for (int a = 0; a < 8; a++) { float t = (float(a) + 0.5 * float(r)) * 0.7854; vec2 d = vec2(cos(t), sin(t)) * R; ivec2 q = ivec2(round(d / vec2(lz * 0.5, lt * 0.5))); q = clamp(q, ivec2(-200), ivec2(200)); occ += clamp((at(i + q) - h0) / R, -0.15, 1.6) * (r == 0 ? 0.8 : 1.0); } }
  float ao = 1.0 / (1.0 + 2.6 * max(occ / 24.0 - 0.01, 0.0) * 3.0); o = vec4(g / 3.2 + 0.5, ao, min(dot(g, g) * 0.25, 1.0)); }`;
const MAPB_F = HEAD + /* glsl */`out vec4 o; void main() { Skin k = skinAt(vUv); vec4 s = texture(tSpl, vUv); vec3 p = k.p; float slim = smoothstep(2.0, 14.0, k.r);
  float mot = shFbm(p * 0.034 + 2.0), mot2 = shFbm(p * vec3(0.16, 0.16, 0.09)), under = smoothstep(1.35, 0.55, k.bel + (mot - 0.5) * 1.7) * (1.0 - smoothstep(560.0, 900.0, k.z));
  float torn = shFbm(p * vec3(0.55, 0.55, 0.22) + 7.0), white = smoothstep(0.47, 0.53, 0.62 * mot + 0.30 * torn + 0.16 * mot2 + 0.34 * under - 0.25), pe = pleatEnv(k), pale = s.g + white * under * (0.62 + 0.3 * torn) + 0.45 * smoothstep(0.60, 0.66, 0.5 * mot2 + 0.5 * torn) * smoothstep(0.50, 0.62, mot);
  pale *= 1.0 - 0.95 * pe * smoothstep(0.12, 0.45, pleatGroove(k)); float moss = mossAt(k), rib, r2, w = min(wound(k, 0, rib), wound(k, 1, r2)); rib = max(rib, r2); float in_ = 1.0 - smoothstep(0.78, 0.97, w); pale += 0.7 * gauss(w - 1.14, 0.12);
  o = vec4(clamp(pale, 0.0, 1.0), clamp(s.b - 0.0 * s.a, 0.0, 1.0) * (1.0 - 0.7 * s.a), clamp(moss * (1.0 - s.b), 0.0, 1.0), in_ * mix(0.5, 1.0, smoothstep(0.35, 0.8, rib))); }`;

// ---- tiles --------------------------------------------------------------------------------------------------
const TILE = GLSL_NOISE + /* glsl */`in vec2 vUv; out vec4 o; uniform int uKind;
float ph(vec2 i, vec2 per, float s) { return shHash(mod(i, per) + s * 17.31); }
float pn(vec2 p, vec2 per, float s) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); return mix(mix(ph(i, per, s), ph(i + vec2(1, 0), per, s), f.x), mix(ph(i + vec2(0, 1), per, s), ph(i + vec2(1, 1), per, s), f.x), f.y); }
vec3 cells(vec2 p, vec2 per, float s) { vec2 i = floor(p), f = fract(p); float a = 9.0, b = 9.0, id = 0.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), c = i + g; vec2 q = g + 0.12 + 0.76 * vec2(ph(c, per, s), ph(c, per, s + 1.0)) - f; float d = dot(q, q); if (d < a) { b = a; a = d; id = ph(c, per, s + 2.0); } else b = min(b, d); } return vec3(sqrt(a), sqrt(b), id); }
float line(float n, float w) { n = abs(2.0 * n - 1.0); return exp(-n * n / (w * w)); }
float hWrinkle(vec2 u) { vec2 w = u + 0.012 * vec2(pn(u * 9.0, vec2(9), 1.0), pn(u * 9.0, vec2(9), 2.0)); float m = pn(u * 5.0, vec2(5), 3.0), h = 0.0;
  h -= 0.13 * line(pn(w * vec2(17, 6), vec2(17, 6), 4.0), 0.15) * smoothstep(0.35, 0.75, m); { float ph_ = 6.2832 * (78.0 * u.x + 3.4 * pn(u * vec2(6, 9), vec2(6, 9), 31.0) + 1.1 * pn(u * vec2(21, 15), vec2(21, 15), 32.0)), br = pn(u * vec2(34, 13), vec2(34, 13), 33.0); h += 0.020 * sin(ph_) * smoothstep(0.25, 0.7, br) + 0.010 * sin(ph_ * 2.0 + 9.0 * br) * smoothstep(0.7, 0.3, br); }
  h -= 0.05 * line(pn(vec2(32.0 * w.x + 16.0 * w.y, 32.0 * w.y - 16.0 * w.x), vec2(16), 6.0), 0.2) + 0.05 * line(pn(vec2(32.0 * w.x - 16.0 * w.y, 32.0 * w.y + 16.0 * w.x), vec2(16), 7.0), 0.2);
  vec3 c = cells(w * vec2(44, 30), vec2(44, 30), 8.0); h -= 0.032 * (1.0 - smoothstep(0.0, 0.25, c.y - c.x)) * smoothstep(0.3, 0.7, pn(u * 7.0, vec2(7), 21.0));
  vec3 d = cells(u * 17.0, vec2(17), 12.0); h -= 0.09 * step(0.72, d.z) * exp(-d.x * d.x * 26.0); h += 0.22 * (pn(u * 12.0, vec2(12), 14.0) - 0.5) + 0.10 * (pn(u * 29.0, vec2(29), 15.0) - 0.5) + 0.030 * (pn(u * 73.0, vec2(73), 16.0) - 0.5); return h; }
float hPore(vec2 u) { vec2 w = u + 0.01 * vec2(pn(u * 13.0, vec2(13), 1.0), pn(u * 13.0, vec2(13), 2.0)); float h = 0.0; vec3 c = cells(w * 30.0, vec2(30), 3.0); h -= 0.020 * (1.0 - smoothstep(0.0, 0.2, c.y - c.x)) - 0.010 * c.z;
  vec3 d = cells(u * 21.0, vec2(21), 6.0); h -= 0.030 * step(0.35, d.z) * exp(-d.x * d.x * 38.0); h -= 0.020 * line(pn(w * vec2(34, 9), vec2(34, 9), 9.0), 0.2); h += 0.016 * (pn(u * 64.0, vec2(64), 10.0) - 0.5) + 0.008 * (pn(u * 150.0, vec2(150), 11.0) - 0.5); return h; }
// Water: x across the streams, y down them.
float hWater(vec2 u) { float bend = 0.03 * pn(u * vec2(4, 5), vec2(4, 5), 1.0) + 0.010 * pn(u * vec2(14, 11), vec2(14, 11), 2.0); vec2 w = vec2(u.x + bend, u.y); float a = pn(w * vec2(13, 2), vec2(13, 2), 3.0), b = pn(w * vec2(31, 4), vec2(31, 4), 4.0), c = pn(u * vec2(9, 6), vec2(9, 6), 5.0);
  return smoothstep(0.42, 0.92, a * 0.72 + b * 0.36 * (0.6 + 0.7 * c)) * 0.92 + 0.08 * pn(w * vec2(40, 14), vec2(40, 14), 6.0); }
float hAt(vec2 u) { return uKind == 0 ? hWrinkle(u) : uKind == 1 ? hPore(u) : hWater(u); }
void main() { float size = uKind == 0 ? 36.0 : uKind == 1 ? 5.0 : 44.0, e = 0.6 / 1024.0; float h = hAt(vUv); vec2 g = vec2(hAt(vUv + vec2(e, 0)) - hAt(vUv - vec2(e, 0)), hAt(vUv + vec2(0, e)) - hAt(vUv - vec2(0, e))) / (2.0 * e * size); float gl = length(g); g *= min(1.0, 1.2 / max(gl, 1e-4));
  float b = uKind == 0 ? h * 2.2 + 0.75 : uKind == 1 ? h * 11.0 + 0.7 : h; o = vec4(g / 2.5 + 0.5, clamp(b, 0.0, 1.0), min(dot(g, g), 1.0)); }`;

export function bakeHide(renderer, full = true) {
  const cap = renderer.capabilities, W = Math.min(full ? 8192 : 4096, cap.maxTextureSize), H = W / 4, uni = { uProf: { value: profTex }, tSpl: { value: null }, tH: { value: null }, uKind: { value: 0 } };
  const cam = new THREE.Camera(), tri = new THREE.PlaneGeometry(2, 2), old = renderer.getRenderTarget(), trash = [tri];
  const target = (w, h, type, format, mip) => { const t = new THREE.WebGLRenderTarget(w, h, { type, format, depthBuffer: false, generateMipmaps: mip, minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter, magFilter: mip ? THREE.LinearFilter : THREE.NearestFilter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.RepeatWrapping, anisotropy: mip ? Math.min(8, cap.getMaxAnisotropy()) : 1 }); return t; };
  const mat = (vertexShader, fragmentShader, extra) => { const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: uni, vertexShader, fragmentShader, depthTest: false, depthWrite: false, ...extra }); trash.push(m); return m; };
  const draw = (rt, m, g = tri) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; renderer.setRenderTarget(rt); renderer.render(o, cam); };
  // stamps
  const spl = target(W, H, THREE.HalfFloatType, THREE.RGBAFormat, false); spl.texture.minFilter = spl.texture.magFilter = THREE.LinearFilter; trash.push(spl);
  const g = new THREE.InstancedBufferGeometry(), data = new THREE.InstancedInterleavedBuffer(stamps(), 8); g.setAttribute('position', tri.attributes.position); g.index = tri.index; g.setAttribute('aA', new THREE.InterleavedBufferAttribute(data, 4, 0)); g.setAttribute('aB', new THREE.InterleavedBufferAttribute(data, 4, 4)); g.instanceCount = data.count;
  renderer.setRenderTarget(spl); renderer.clear(true, false, false);
  draw(spl, mat(SPLAT_V, SPLAT_F, { side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor }), g); uni.tSpl.value = spl.texture;
  // relief, full size and a small copy for the processor
  const high = target(W, H, THREE.FloatType, THREE.RedFormat, false), TW = 2048, TH = 512, low = target(TW, TH, THREE.FloatType, THREE.RGBAFormat, false); trash.push(high, low);
  draw(high, mat(FULL, HEIGHT_F)); uni.tH.value = high.texture;
  draw(low, mat(FULL, 'in vec2 vUv; uniform highp sampler2D tH; out vec4 o; void main(){ ivec2 S = textureSize(tH, 0), k = S / ivec2(' + TW + ',' + TH + '), b = ivec2(gl_FragCoord.xy) * k; float a = 0.0; for (int y = 0; y < k.y; y++) for (int x = 0; x < k.x; x++) a += texelFetch(tH, b + ivec2(x, y), 0).r; o = vec4(a / float(k.x * k.y)); }'));
  const px = new Float32Array(TW * TH * 4), table = new Float32Array(TW * TH); renderer.readRenderTargetPixels(low, 0, 0, TW, TH, px); for (let i = 0; i < table.length; i++) table[i] = px[i * 4];
  const mapA = target(W, H, THREE.UnsignedByteType, THREE.RGBAFormat, true), mapB = target(W, H, THREE.UnsignedByteType, THREE.RGBAFormat, true); draw(mapA, mat(FULL, MAPA_F)); draw(mapB, mat(FULL, MAPB_F));
  const tiles = [0, 1, 2].map(k => { const t = target(1024, 1024, THREE.UnsignedByteType, THREE.RGBAFormat, true); t.texture.wrapS = THREE.RepeatWrapping; uni.uKind.value = k; draw(t, mat(FULL, TILE)); return t.texture; });
  renderer.setRenderTarget(old); for (const t of trash) t.dispose();
  // Relief at a resting point, in metres: the same numbers the maps were made from.
  const height = (z, th) => { let x = uOfS(Math.min(Math.max(z / L, 0), 1)) * TW - 0.5, y = (th / (2 * PI) + 0.5) * TH - 0.5; x = Math.min(Math.max(x, 0), TW - 1.001); const i = x | 0, j = Math.floor(y), a = x - i, b = y - j, j0 = ((j % TH) + TH) % TH * TW, j1 = (((j + 1) % TH) + TH) % TH * TW;
    return (table[j0 + i] * (1 - a) + table[j0 + i + 1] * a) * (1 - b) + (table[j1 + i] * (1 - a) + table[j1 + i + 1] * a) * b; };
  return { mapA: mapA.texture, mapB: mapB.texture, wrinkle: tiles[0], pore: tiles[1], water: tiles[2], height };
}
