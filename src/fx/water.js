// Falling water as streak surfaces: each mesh row holds all water of one age, each column all water from one place on the skin.
// The surface is therefore exactly the sheet a moving animal leaves behind it, and the pattern on it falls with the water.
import * as THREE from 'three';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { GLSL_HISTORY } from './history.js';
import { GLSL_WATER, BODY, PREMUL, NEAREST } from './light.js';

const LIFE = 5.5, VERT = '#define BALLS 2\n' + GLSL_LIGHT + GLSL_WATER + GLSL_HISTORY + /* glsl */`
attribute vec4 aA, aB; attribute vec3 aC;       // aA: s, age 0..1, along metres, seed.  aB: offset right, up, tan, amount.  aC: normal right, up; ring 0/1
uniform sampler2D tFall;
varying vec4 vI; varying vec4 vUv; varying vec3 vSun, vAmb, vHaze, vThru, vN, vP;
void main() {
  float age = ${LIFE.toFixed(1)} * pow(aA.y, 1.5), tb = uNow - age; bool fin = aC.z > 1.5; Birth b; if (fin) { vec3 fv; vec4 f = finAt(aB.x, aA.x, tb, fv), e = finAt(aB.x, aA.x + 0.05, tb, fv); f = finAt(aB.x, aA.x, tb, fv); b.pos = f.xyz; b.vel = fv; b.dry = f.w; b.tan = normalize(e.xyz - f.xyz + 1e-4); b.up = vec3(0, 1, 0); b.right = normalize(cross(b.tan, b.up) + 1e-4); b.top = -40.0; b.scale = 1.0; } else b = birthAt(aA.x, tb);
  float steep = abs(b.tan.y), amount = aB.w * pour(b.dry) * (fin ? 1.0 : aC.z > 0.5 ? smoothstep(0.30, 0.75, steep) : smoothstep(0.88, 0.55, steep));
  // Fold away only what is dry well before and after, or the triangles beside it would stretch across the picture.
  if (fin ? b.dry < 0.0 && dot(b.pos, b.pos) < 1.0 : b.dry <= 0.0 && dryAt(aA.x, tb + 0.7) < -0.3 && dryAt(aA.x, tb - 0.7) < -0.3 && dryAt(aA.x + 0.012, tb) < -0.3 && dryAt(aA.x - 0.012, tb) < -0.3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vI = vec4(0.0); vUv = vec4(0.0); vSun = vAmb = vHaze = vThru = vN = vP = vec3(0.0); return; }
  vec3 n = fin ? vec3(0.0) : b.right * aC.x + b.up * aC.y, p0 = b.pos + (fin ? vec3(0.0) : (b.right * aB.x + b.up * aB.y) * b.scale + b.tan * aB.z);
  // Gusts and folds: strands of different weight fall at different speeds.
  vec2 q = vec2(aA.z / 340.0, tb * 0.085) + aA.w; vec4 g = 0.5 + 1.7 * (textureLod(tFall, q, 6.0) - vec4(0.42, 0.3, 0.3, 0.5)), h = 0.5 + 1.5 * (textureLod(tFall, q * 1.7 + 0.37, 6.0) - vec4(0.42, 0.3, 0.3, 0.5));
  float k = mix(0.20, 0.42, clamp(g.a, 0.0, 1.0)), out_ = 1.5 + 6.0 * clamp(h.a, 0.0, 1.0);
  vec3 v, p = p0 + n * 0.25 + fell(b.vel * 0.96 + n * out_ + b.tan * (g.r - 0.5) * 5.0, k, 0.45, age, v);
  float sway = 0.55 * pow(age, 1.25); p += sway * (vec3(g.r, g.a, h.r) - 0.5) * vec3(3.4, 1.0, 3.4) + n * sway * (h.a - 0.5) * 2.0;
  float low = smoothstep(b.top - 45.0, b.top + 25.0, p.y);
  vI = vec4(amount * low * smoothstep(1.0, 0.72, aA.y) * smoothstep(0.0, aC.z > 0.5 ? 0.9 : 0.25, age), age, length(v - b.vel), aA.w); vUv = vec4(aA.z, tb, distance(p, uCamPos), dot(aC.z > 0.5 && !fin ? cross(b.tan, n) : b.tan, uSunDir)); vec3 along = aC.z > 0.5 && !fin ? cross(b.tan, n) : b.tan, rel = v - b.vel; vN = cross(along, rel) / max(length(rel), 1.0); vN = vec3(dot(normalize(vN + 1e-5), normalize(uCamPos - p)), 0.0, 0.0);
#ifndef BARE
  vP = p; Lit l = lightWater(p, 1.0); vSun = l.sun; vAmb = l.amb; vHaze = l.haze; vThru = l.thru;
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const FRAG = GLSL_LIGHT + GLSL_WATER + /* glsl */`
uniform sampler2D tFall;
varying vec4 vI; varying vec4 vUv; varying vec3 vSun, vAmb, vHaze, vThru, vN, vP;
void main() {
  if (vI.x < 0.004) discard;
  float age = vI.y, sd = vI.w, mid = smoothstep(0.2, 1.3, age), d = vUv.z, far = smoothstep(160.0, 520.0, d), edge = vI.x * smoothstep(0.04, 0.36, abs(vN.x)) * 1.06 * smoothstep(5.0, 1.6, age); if (edge < 0.02) discard;
  // Eddies tangle the threads the longer they fall; and it leaves the skin here sooner, there later.
  vec2 q = vUv.xy; vec4 w = texture(tFall, vec2(q.x / 90.0, q.y / 3.4) + sd * 2.9, 3.5); float tau = 0.0, shade = 0.95, glint = 0.0, veil = 0.0, off = smoothstep(w.a * 1.5 - 0.35, w.a * 1.5 + 0.35, age); q.x += (w.a - 0.5) * 7.0 * min(age * 0.55, 1.6);
  // On a mile of animal a thread of water is thinner than a pixel from anywhere but close by: far off only the soft weight of the fall is left, and it is mist before it has fallen a body's width.
  if (far > 0.0) { vec4 f0 = texture(tFall, vec2(vUv.x / 210.0 + sd * 2.3, q.y / 9.0 + sd), 2.5); veil = 0.42 * (0.25 + 1.1 * smoothstep(0.30, 0.62, f0.a)) * (0.55 + 0.9 * f0.r) * exp(-age * 0.75) * smoothstep(0.15, 0.9, age) * (1.0 - 0.18 * smoothstep(0.4, 2.4, age)); }
  if (far < 1.0) {   // the threads themselves: five more reads, spent only where they can be seen
    vec4 c = texture(tFall, vec2(q.x / 15.0, q.y / 0.62) + sd * 1.7); q.x += (c.a - 0.5) * 9.0 * min(age * 0.5, 1.5); vec4 a = texture(tFall, vec2(q.x / 52.0, q.y / 3.1) + sd);
    float sheet = smoothstep(0.40 + 0.12 * min(age, 1.6), 0.90, a.r * 0.62 + c.r * 0.38), fall = a.g * (0.12 + 1.45 * c.r * c.r) + 0.6 * a.g * c.g, gust = smoothstep(0.32, 0.64, a.a), old = smoothstep(2.2, 7.0, age);
    tau = mix(sheet * 1.0, fall * 2.6, mid) * mix(1.0, 0.25 + 1.2 * gust, mid * 0.8); tau = mix(tau, (a.g * 0.7 + a.a * 0.5) * gust, old * 0.8) * exp(-age * 0.24) * mix(1.0, 0.25 + 1.5 * smoothstep(0.34, 0.66, c.a), mid);
    // Ropes shade themselves: compare with the water a little nearer the sun.
    float nb = texture(tFall, vec2((q.x + 1.6 * sign(vUv.w)) / 52.0, q.y / 3.1 - 0.012) + sd, 1.0).g; shade = mix(clamp(1.0 + 0.9 * (a.g - nb) - 0.30 * a.g, 0.45, 1.5), shade, far);
    // Close by, a rope of water is a crowd of drops.
    float near = 1.0 - smoothstep(90.0, 480.0, d), w2 = texture(tFall, vec2(q.x / 19.0, q.y / 1.7) - sd * 2.3).b; tau *= mix(1.0, 0.30 + 2.6 * w2, smoothstep(0.4, 2.4, age) * 0.75);
    if (near > 0.0) { float w1 = texture(tFall, vec2(q.x / 5.3, q.y / 0.42) + sd * 3.1).b; tau *= mix(1.0, w1 * 2.9 + 0.12, near * (0.35 + 0.6 * mid)); glint = near * w1 * w1; }
  }
  tau = mix(tau, veil, far) * off * edge; tau -= 0.012; if (tau <= 0.0) discard;                      // most of a torn sheet is holes
  tau *= smoothstep(6.0, 40.0, d) * 1.25;
  float al = 1.0 - exp(-tau * 1.5); if (al < 0.003) discard;
  vec3 rd = normalize(vP - uCamPos), arc = dot(rd, uSunDir) < -0.55 ? 1.5 * mid * bow(rd) : vec3(0.0);
  vec3 col = vSun * (shade + 0.9 * glint + arc) + vAmb * (0.7 + 0.3 * shade); gl_FragColor = vec4((col * vThru + vHaze) * al, al);
}`;
// Distance only, for the stamp that tells the clouds where the water is (see mist.js).
const FLAT = 'varying vec4 vI; varying vec4 vUv; void main() { if (vI.x < 0.05) discard; gl_FragColor = vec4(vUv.z * 0.999); }';
export function buildWater(skin, flow, tex, hist, fins) {
  const A = [], B = [], C = [], I = [], J = [], add = (nx, ny, f) => { const o = A.length / 4; for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) f(i / nx, j / ny); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const a = o + i * (ny + 1) + j, b = a + ny + 1; I.push(a, b, a + 1, b, b + 1, a + 1); } // J: the same sheet in coarse steps, for distances only
    for (let i = 0; i < nx; i += 4) for (let j = 0; j < ny; j += 2) { const a = o + i * (ny + 1) + j, b = a + 4 * (ny + 1); J.push(a, b, a + 2, b, b + 2, a + 2); } };
  const L = 1609, put = (s, th, v, along, seed, amount, ring) => { const k = skin.at(s, th); A.push(s, v, along, seed); B.push(k[0], k[1], k[2], amount); C.push(k[3], k[4], ring); };
  // Lines along the body: three heights on each side and the keel.
  [[2.15, 0.30], [2.6, 1], [-2.15, 0.30], [-2.6, 1], [Math.PI, 0.9]].forEach(([th, w], q) => add(96, 16, (u, v) => {
    const s = 0.006 + 0.93 * u, t = th + 0.16 * Math.sin(s * 31 + q * 2.1) + 0.07 * Math.sin(s * 97 + q); put(s, t, v, s * L, q * 0.137, w * flow(s, t) * Math.min(1, u * 40, (1 - u) * 14), 0); }));
  // Rings round the body, for where it stands upright and the water runs down the hide.
  for (let q = 0; q < 9; q++) { const s0 = 0.02 + 0.088 * q; add(28, 8, (u, v) => { const th = (u * 2 - 1) * Math.PI, s = s0 + 0.004 * Math.sin(th * 5 + q) + 0.003 * Math.sin(th * 11 + q * 2); put(s, th, v * 0.72, u * 6.2832 * skin.radius(s), q * 0.237 + 0.05, 0.32 * flow(s, th), 1); }); }
  // Trailing edges of the fins, where the creature tells us where they are.
  if (fins) for (let f = 0; f < 6; f++) { const len = [230, 230, 80, 80, 130, 130][f]; add(24, 14, (u, v) => { A.push(u * 0.98, v * 0.9, u * len, f * 0.31 + 0.17); B.push(f, 0, 0, (0.5 + 0.35 * Math.sin(u * 23 + f)) * Math.min(1, u * 9, (1 - u) * 16)); C.push(0, 0, 2); }); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(A.length / 4 * 3), 3));
  g.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(A), 4)); g.setAttribute('aB', new THREE.BufferAttribute(new Float32Array(B), 4)); g.setAttribute('aC', new THREE.BufferAttribute(new Float32Array(C), 3)); g.setIndex(I); const h = new THREE.BufferGeometry(); for (const k in g.attributes) h.setAttribute(k, g.attributes[k]); h.setIndex(J);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...PREMUL, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...hist.uniforms, tFall: { value: tex.fall } }, vertexShader: VERT, fragmentShader: FRAG }));
  const f = new THREE.Mesh(h, new THREE.ShaderMaterial({ ...NEAREST, defines: { BARE: 1 }, uniforms: m.material.uniforms, vertexShader: VERT, fragmentShader: FLAT }));
  m.frustumCulled = f.frustumCulled = false; m.renderOrder = 21; return [m, f];
}
