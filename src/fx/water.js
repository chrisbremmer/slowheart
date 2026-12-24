// Falling water as streak surfaces: each mesh row holds all water of one age, each column all water from one place on the skin.
// The surface is therefore exactly the sheet a moving animal leaves behind it, and the pattern on it falls with the water.
import * as THREE from 'three';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { GLSL_HISTORY } from './history.js';
import { GLSL_WATER, BODY, PREMUL } from './light.js';

const LIFE = 9, VERT = GLSL_LIGHT + GLSL_WATER + GLSL_HISTORY + /* glsl */`
attribute vec4 aA, aB; attribute vec3 aC;       // aA: s, age 0..1, along metres, seed.  aB: offset right, up, tan, amount.  aC: normal right, up; ring 0/1
uniform sampler2D tFall;
varying vec4 vI; varying vec4 vUv; varying vec3 vSun, vAmb, vHaze, vThru, vN;
void main() {
  float age = ${LIFE.toFixed(1)} * pow(aA.y, 1.7), tb = uNow - age; Birth b = birthAt(aA.x, tb);
  float steep = abs(b.tan.y), amount = aB.w * pour(b.dry) * (aC.z > 0.5 ? smoothstep(0.30, 0.75, steep) : smoothstep(0.88, 0.55, steep));
  if (amount < 0.004 && age > 0.0 && b.dry < -0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vI = vec4(0.0); vUv = vec4(0.0); vSun = vAmb = vHaze = vThru = vN = vec3(0.0); return; }
  vec3 n = b.right * aC.x + b.up * aC.y, p0 = b.pos + (b.right * aB.x + b.up * aB.y) * b.scale + b.tan * aB.z;
  // Gusts and folds: strands of different weight fall at different speeds.
  vec2 q = vec2(aA.z / 95.0, tb * 0.21) + aA.w; vec4 g = textureLod(tFall, q, 4.0), h = textureLod(tFall, q * vec2(2.7, 1.9) + 0.37, 3.0);
  float k = mix(0.20, 0.42, g.a), out_ = 1.5 + 6.0 * h.a;
  vec3 v, p = p0 + n * 0.25 + fell(b.vel * 0.96 + n * out_ + b.tan * (g.r - 0.5) * 5.0, k, 0.45, age, v);
  float sway = 1.1 * pow(age, 1.35); p += sway * (vec3(g.r, g.a, h.r) - vec3(0.42, 0.5, 0.42)) * vec3(3.4, 1.0, 3.4) + n * sway * (h.a - 0.5) * 2.0;
  float low = smoothstep(b.top - 45.0, b.top + 25.0, p.y);
  vI = vec4(amount * low * smoothstep(1.0, 0.72, aA.y) * smoothstep(0.0, aC.z > 0.5 ? 0.9 : 0.25, age), age, length(v - b.vel), aA.w); vUv = vec4(aA.z, tb, distance(p, uCamPos), dot(aC.z > 0.5 ? cross(b.tan, n) : b.tan, uSunDir)); vec3 along = aC.z > 0.5 ? cross(b.tan, n) : b.tan, rel = v - b.vel; vN = cross(along, rel) / max(length(rel), 1.0); vN = vec3(dot(normalize(vN + 1e-5), normalize(uCamPos - p)), 0.0, 0.0);
  Lit l = lightWater(p, 1.0); vSun = l.sun; vAmb = l.amb; vHaze = l.haze; vThru = l.thru;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const FRAG = /* glsl */`
uniform sampler2D tFall; uniform vec3 uCamPos;
varying vec4 vI; varying vec4 vUv; varying vec3 vSun, vAmb, vHaze, vThru, vN;
void main() {
  if (vI.x < 0.004) discard;
  float age = vI.y, sd = vI.w; vec2 q = vec2(vUv.x, vUv.y);
  vec4 a = texture(tFall, vec2(q.x / 52.0, q.y / 3.1) + sd), c = texture(tFall, vec2(q.x / 15.0, q.y / 1.15) + sd * 1.7);
  float sheet = smoothstep(0.40 + 0.12 * min(age, 1.6), 0.90, a.r * 0.62 + c.r * 0.38), fall = a.g * (0.30 + 1.1 * c.r * c.r) + 0.6 * a.g * c.g, mid = smoothstep(0.2, 1.3, age), gust = smoothstep(0.32, 0.64, a.a), old = smoothstep(2.2, 7.0, age);
  float tau = mix(sheet * 1.6, fall * 2.6, mid) * mix(1.0, 0.25 + 1.2 * gust, mid * 0.8); tau = mix(tau, (a.g * 0.7 + a.a * 0.5) * gust, old * 0.8) * exp(-age * 0.16);
  // Ropes shade themselves: compare with the water a little nearer the sun.
  float nb = texture(tFall, vec2((q.x + 1.6 * sign(vUv.w)) / 52.0, q.y / 3.1 - 0.012) + sd, 1.0).g, shade = clamp(1.0 + 0.9 * (a.g - nb) - 0.30 * a.g, 0.45, 1.5);
  // Close by, a rope of water is a crowd of drops.
  float d = vUv.z, near = 1.0 - smoothstep(70.0, 260.0, d); float glint = 0.0;
  if (near > 0.0) { float w1 = texture(tFall, vec2(q.x / 5.3, q.y / 0.42) + sd * 3.1).b, w2 = texture(tFall, vec2(q.x / 11.0, q.y / 0.95) - sd * 2.3).b; float dr = w1 * 0.9 + w2 * 0.8; tau *= mix(1.0, dr * 2.6 + 0.10, near * (0.35 + 0.6 * mid)); glint = near * w1 * w1; }
  // Seen along its own surface a sheet would show as a hard line: let it go instead.
  tau *= vI.x * smoothstep(0.0, 0.22, abs(vN.x)) * smoothstep(3.0, 14.0, d);
  float al = 1.0 - exp(-tau * 1.5); if (al < 0.003) discard;
  vec3 col = vSun * (shade + 0.9 * glint) + vAmb * (0.7 + 0.3 * shade); gl_FragColor = vec4((col * vThru + vHaze) * al, al);
}`;
export function buildWater(skin, flow, tex, hist) {
  const A = [], B = [], C = [], I = [], add = (nx, ny, f) => { const o = A.length / 4; for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) f(i / nx, j / ny); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const a = o + i * (ny + 1) + j, b = a + ny + 1; I.push(a, b, a + 1, b, b + 1, a + 1); } };
  const L = 1609, put = (s, th, v, along, seed, amount, ring) => { const k = skin.at(s, th); A.push(s, v, along, seed); B.push(k[0], k[1], k[2], amount); C.push(k[3], k[4], ring); };
  // Lines along the body: three heights on each side and the keel.
  [[1.78, 0.6], [2.3, 1], [-1.78, 0.6], [-2.3, 1], [Math.PI, 0.7]].forEach(([th, w], q) => add(230, 26, (u, v) => {
    const s = 0.006 + 0.93 * u, t = th + 0.16 * Math.sin(s * 31 + q * 2.1) + 0.07 * Math.sin(s * 97 + q); put(s, t, v, s * L, q * 0.137, w * flow(s, t) * Math.min(1, u * 40, (1 - u) * 14), 0); }));
  // Rings round the body, for where it stands upright and the water runs down the hide.
  for (let q = 0; q < 12; q++) { const s0 = 0.02 + 0.066 * q; add(40, 14, (u, v) => { const th = (u * 2 - 1) * Math.PI, s = s0 + 0.004 * Math.sin(th * 5 + q) + 0.003 * Math.sin(th * 11 + q * 2); put(s, th, v * 0.72, u * 6.2832 * skin.radius(s), q * 0.237 + 0.05, 0.45 * flow(s, th), 1); }); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(A.length / 4 * 3), 3));
  g.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(A), 4)); g.setAttribute('aB', new THREE.BufferAttribute(new Float32Array(B), 4)); g.setAttribute('aC', new THREE.BufferAttribute(new Float32Array(C), 3)); g.setIndex(I);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...PREMUL, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...hist.uniforms, tFall: { value: tex.fall } }, vertexShader: VERT, fragmentShader: FRAG }));
  m.frustumCulled = false; m.renderOrder = 21; return m;
}
