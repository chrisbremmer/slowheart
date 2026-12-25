// Falling water as streak surfaces: each mesh row holds all water of one age, each column all water from one place on the skin.
// The surface is therefore exactly the sheet a moving animal leaves behind it, and the pattern on it falls with the water.
import * as THREE from 'three';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { GLSL_HISTORY } from './history.js';
import { GLSL_COVER } from './cover.js';
import { GLSL_WATER, BODY, PREMUL } from './light.js';
import { GLSL_GRAIN } from './bake.js';

const LIFE = 5.5, VERT = '#define BALLS 2\n' + GLSL_LIGHT + GLSL_WATER + GLSL_HISTORY + GLSL_COVER + /* glsl */`
attribute vec4 aA, aB; attribute vec3 aC;       // aA: s, age 0..1, along metres, seed.  aB: offset right, up, tan, amount.  aC: normal right, up; ring 0/1
uniform sampler2D tFall;
varying vec4 vI, vUv, vC; varying vec3 vSun, vAmb, vHaze, vThru, vN, vP;
void main() {
  float age = ${LIFE.toFixed(1)} * pow(aA.y, 1.5), tb = uNow - age; bool fin = aC.z > 1.5; Birth b; if (fin) { vec3 fv; vec4 f = finAt(aB.x, aA.x, tb, fv), e = finAt(aB.x, aA.x + 0.05, tb, fv); f = finAt(aB.x, aA.x, tb, fv); b.pos = f.xyz; b.vel = fv; b.dry = f.w; b.tan = normalize(e.xyz - f.xyz + 1e-4); b.up = vec3(0, 1, 0); b.right = normalize(cross(b.tan, b.up) + 1e-4); b.top = -40.0; b.scale = 1.0; } else b = birthAt(aA.x, tb);
  float steep = abs(b.tan.y), amount = aB.w * pour(b.dry) * (fin ? 1.0 : aC.z > 0.5 ? smoothstep(0.30, 0.75, steep) : smoothstep(0.88, 0.55, steep));
  // Fold away only what is dry well before and after, or the triangles beside it would stretch across the picture.
  if (fin ? b.dry < 0.0 && dot(b.pos, b.pos) < 1.0 : b.dry <= 0.0 && dryAt(aA.x, tb + 0.7) < -0.3 && dryAt(aA.x, tb - 0.7) < -0.3 && dryAt(aA.x + 0.012, tb) < -0.3 && dryAt(aA.x - 0.012, tb) < -0.3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vI = vec4(0.0); vUv = vC = vec4(0.0); vSun = vAmb = vHaze = vThru = vN = vP = vec3(0.0); return; }
  vec3 n = fin ? vec3(0.0) : b.right * aC.x + b.up * aC.y, p0 = b.pos + (fin ? vec3(0.0) : (b.right * aB.x + b.up * aB.y) * b.scale + b.tan * aB.z);
  // Gusts and folds: strands of different weight fall at different speeds.
  vec2 q = vec2(aA.z / 340.0, tb * 0.085) + aA.w; vec4 g = 0.5 + 1.7 * (textureLod(tFall, q, 6.0) - vec4(0.42, 0.3, 0.3, 0.5)), h = 0.5 + 1.5 * (textureLod(tFall, q * 1.7 + 0.37, 6.0) - vec4(0.42, 0.3, 0.3, 0.5));
  float k = mix(0.20, 0.42, clamp(g.a, 0.0, 1.0)), out_ = 1.5 + 6.0 * clamp(h.a, 0.0, 1.0);
  vec3 v, p = p0 + n * 0.25 + fell(b.vel * 0.96 + n * out_ + b.tan * (g.r - 0.5) * 5.0, k, 0.45, age, v);
  float sway = 0.55 * pow(age, 1.25); p += sway * (vec3(g.r, g.a, h.r) - 0.5) * vec3(3.4, 1.0, 3.4) + n * sway * (h.a - 0.5) * 2.0;
  float low = smoothstep(b.top - 45.0, b.top + 25.0, p.y);
  vI = vec4(amount * low * smoothstep(1.0, 0.72, aA.y) * smoothstep(0.0, aC.z > 0.5 ? 0.9 : 0.25, age), age, length(v - b.vel), aA.w); vUv = vec4(aA.z, tb, distance(p, uCamPos), dot(aC.z > 0.5 && !fin ? cross(b.tan, n) : b.tan, uSunDir)); vec3 along = aC.z > 0.5 && !fin ? cross(b.tan, n) : b.tan, rel = v - b.vel; vN = cross(along, rel) / max(length(rel), 1.0); vN = vec3(dot(normalize(vN + 1e-5), normalize(uCamPos - p)), 0.0, 0.0);
  vP = p; Lit l = lightWater(p, 1.0); vSun = l.sun; vAmb = l.amb; vHaze = l.haze; vThru = l.thru; vC = before(p);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const FRAG = GLSL_LIGHT + GLSL_WATER + GLSL_COVER + GLSL_GRAIN + /* glsl */`
uniform sampler2D tFall; uniform vec2 uPix;
varying vec4 vI, vUv, vC; varying vec3 vSun, vAmb, vHaze, vThru, vN, vP;
void main() {
  if (vI.x < 0.004) discard;
  // Threads at the skin, beads and single drops further down, a few pixels wide from any distance: of all the threads on a mile of animal the eye picks out those it can still tell apart.
  // Threads only while the water still hangs on the skin: a second later it has torn into drops, and a thread drawn on along the path of the animal would show as a scratched pane under it.
  // The pattern lies on the water (place on the body, moment of birth) and falls with it; the next finer one comes in between as the distance shrinks.
  float age = vI.y, sd = vI.w, d = vUv.z, o = log2(max(d * uPix.x * 400.0, 4.0) / 100.0), k = exp2(floor(o)), f = fract(o), mid = smoothstep(0.35, 2.0, age);
  vec4 w = texture(tFall, vec2(vUv.x / 310.0, vUv.y / 9.0) + sd * 2.9, 3.0); vec2 q = vec2(vUv.x + (w.r - 0.42) * 16.0 * min(age * 0.5, 1.5), vUv.y);
  float rag = smoothstep(w.a * 1.7 - 0.45, w.a * 1.7 + 0.35, age), gust = smoothstep(0.40, 0.66, w.a + 0.35 * (w.g - 0.25));   // it leaves the skin here sooner, there later, and most of a torn sheet is holes
  float body = vI.x * rag * smoothstep(0.04, 0.36, abs(vN.x)) * smoothstep(5.2, 1.8, age) * smoothstep(6.0, 40.0, d) * (0.10 + 1.15 * gust) * mix(1.0, 0.55, mid); if (body < 0.008) discard; body *= cover(vC); if (body < 0.008) discard; float skin; contact(vC, 1.0, skin); float wet = sqrt(min(body * 1.6, 1.0)), few = wet * (1.0 - 0.8 * skin);   // before the animal itself no film and few drops: its skin carries its own, and must stay dark and whole behind the water   // when little is left it still runs in threads, only fewer of them
  vec3 g = grain((q + sd * vec2(1000.0, 26.0)) / vec2(100.0, 2.6) / k, f); float rope = g.g, thread = smoothstep(0.78 - 0.26 * wet, 0.92 - 0.20 * wet, g.r);
  float hard = max(thread * smoothstep(0.85, 0.15, age) * (0.35 + 0.9 * rope), smoothstep(0.98 - 0.72 * few, 1.16 - 0.72 * few, g.b) * mix(0.5, 1.0, mid));
  float tau = body * (0.05 + 0.17 * rope) * mix(1.0, 0.6, mid) * (1.0 - skin) + hard * min(wet * 1.9, 1.4), al = 1.0 - exp(-tau * 1.5); if (al < 0.004) discard;
  vec3 rd = normalize(vP - uCamPos), arc = dot(rd, uSunDir) < -0.55 ? 1.5 * mid * bow(rd) : vec3(0.0); float lit = 0.62 + 0.30 * rope;
  vec3 col = vSun * (lit + 1.05 * hard + arc) + vAmb * (0.72 + 0.35 * hard); gl_FragColor = vec4((col * vThru + vHaze) * al, al);
}`;
export function buildWater(skin, flow, tex, hist, fins, cover, shared) {
  const A = [], B = [], C = [], I = [], add = (nx, ny, f) => { const o = A.length / 4; for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) f(i / nx, j / ny); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const a = o + i * (ny + 1) + j, b = a + ny + 1; I.push(a, b, a + 1, b, b + 1, a + 1); } };
  const L = 1609, put = (s, th, v, along, seed, amount, ring) => { const k = skin.at(s, th); A.push(s, v, along, seed); B.push(k[0], k[1], k[2], amount); C.push(k[3], k[4], ring); };
  // Lines along the body: three heights on each side and the keel.
  [[2.15, 0.30], [2.6, 1], [-2.15, 0.30], [-2.6, 1], [Math.PI, 0.9]].forEach(([th, w], q) => add(120, 22, (u, v) => {
    const s = 0.006 + 0.93 * u, t = th + 0.16 * Math.sin(s * 31 + q * 2.1) + 0.07 * Math.sin(s * 97 + q); put(s, t, v, s * L, q * 0.137, w * flow(s, t) * Math.min(1, u * 40, (1 - u) * 14), 0); }));
  // Rings round the body, for where it stands upright and the water runs down the hide.
  for (let q = 0; q < 9; q++) { const s0 = 0.02 + 0.088 * q; add(32, 10, (u, v) => { const th = (u * 2 - 1) * Math.PI, s = s0 + 0.004 * Math.sin(th * 5 + q) + 0.003 * Math.sin(th * 11 + q * 2); put(s, th, v * 0.72, u * 6.2832 * skin.radius(s), q * 0.237 + 0.05, 0.32 * flow(s, th), 1); }); }
  // Trailing edges of the fins, where the creature tells us where they are.
  if (fins) for (let f = 0; f < 6; f++) { const len = [230, 230, 80, 80, 130, 130][f]; add(32, 18, (u, v) => { A.push(u * 0.98, v * 0.9, u * len, f * 0.31 + 0.17); B.push(f, 0, 0, (0.5 + 0.35 * Math.sin(u * 23 + f)) * Math.min(1, u * 9, (1 - u) * 16)); C.push(0, 0, 2); }); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(A.length / 4 * 3), 3));
  g.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(A), 4)); g.setAttribute('aB', new THREE.BufferAttribute(new Float32Array(B), 4)); g.setAttribute('aC', new THREE.BufferAttribute(new Float32Array(C), 3)); g.setIndex(I);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...PREMUL, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...hist.uniforms, ...cover.u, uPix: shared.uPix, tFall: { value: tex.fall }, tGrain: { value: tex.grain } }, vertexShader: VERT, fragmentShader: FRAG }));
  m.frustumCulled = false; m.renderOrder = 21; return m;
}
