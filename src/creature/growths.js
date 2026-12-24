// What lives on the back: house-size barnacles, grass, small trees bent by a lifetime of wind, and old harpoons.
// Every piece is an instance rooted at a resting point of the hide, carried by the spine.
import * as THREE from 'three';
import { GLSL_NOISE } from '../core/shared.js';
import { LIGHT_UNIFORMS } from '../env/lighting.js';
import { L, rng, prof, basePoint } from './shape.js';
import { COLONIES } from './bake.js';
import { CU, GLSL_BODY, GLSL_WET } from './hide.js';
const TAU = Math.PI * 2;

const ROOT_V = GLSL_BODY + /* glsl */`
attribute vec4 aP, aN; attribute vec4 aS; // rest point + s, rest normal + spin, size xyz + seed
varying vec3 vW, vNw, vL; varying vec4 vK;
SpineFrame F; mat3 B; vec3 root;
void place(float lean) { F = crFrame(aP.w); vec3 n = crDir(F, normalize(aN.xyz)), t = normalize(F.tan - n * dot(F.tan, n)); vec3 b = cross(t, n); root = crWorld(F, aP.xyz); float c = cos(aN.w), s = sin(aN.w); B = mat3(b * c + t * s, n, t * c - b * s); }
`;
function instanced(geo, list) { // list of { z, th, sink, size: [x, y, z], spin, seed }
  const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
  const n = list.length, P = new Float32Array(n * 4), N = new Float32Array(n * 4), S = new Float32Array(n * 4), o = new Float64Array(6);
  list.forEach((q, i) => { basePoint(q.z, q.th, o); const h = q.h - q.sink; P.set([o[0] + o[3] * h, o[1] + o[4] * h, o[5] * h, q.z / L], i * 4); N.set([o[3], o[4], o[5], q.spin], i * 4); S.set([...q.size, q.seed], i * 4); });
  g.setAttribute('aP', new THREE.InstancedBufferAttribute(P, 4)); g.setAttribute('aN', new THREE.InstancedBufferAttribute(N, 4)); g.setAttribute('aS', new THREE.InstancedBufferAttribute(S, 4)); g.instanceCount = n; return g;
}

// ---- barnacles: six overlapping plates round a hollow, two beaks closing it ---------------------------------
function shell(A, detail) {
  const prof_ = detail ? [[0.98, -0.30], [1.05, 0.02], [1.08, 0.26], [1.02, 0.52], [0.88, 0.76], [0.68, 0.94], [0.52, 1.0], [0.42, 0.95], [0.36, 0.74], [0.24, 0.72], [0.0, 0.86]] : [[1.0, -0.3], [1.08, 0.25], [0.86, 0.76], [0.50, 1.0], [0.34, 0.72]];
  const R = prof_.length, pos = [], idx = []; for (let j = 0; j < R; j++) for (let i = 0; i <= A; i++) { const a = i / A * TAU, [r, y] = prof_[j]; pos.push(Math.cos(a) * r, y, Math.sin(a) * r); }
  for (let j = 0; j < R - 1; j++) for (let i = 0; i < A; i++) { const a = j * (A + 1) + i, b = a + A + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g;
}
const SHELL_V = GLSL_NOISE + ROOT_V + /* glsl */`
vec3 shape(vec3 p) { float a = atan(p.z, p.x), r = length(p.xz), sd = aS.w * 40.0, out_ = smoothstep(0.38, 0.5, r); float pl = a * 6.0 / 6.2832 + aS.w, f = fract(pl) - 0.5; float seam = smoothstep(0.5, 0.36, abs(f));
  float fan = smoothstep(0.36, 0.26, abs(f) + 0.10 * p.y), rib = fan * (0.5 + 0.5 * cos(f * 44.0)), k = 1.0 + out_ * (0.055 * fan + 0.075 * rib + 0.20 * (shNoise(vec2(cos(a), sin(a)) * 1.3 + sd) - 0.5)); vec3 q = vec3(p.x * k, p.y, p.z * k);
  q.y *= 1.0 + 0.26 * (shNoise(vec2(cos(a), sin(a)) * 0.9 + sd + 5.0) - 0.5) * smoothstep(0.3, 1.0, p.y) + 0.045 * seam * smoothstep(0.6, 1.0, p.y); q.xz += vec2(0.9, 0.6) * (vec2(aS.w, fract(aS.w * 7.3)) - 0.5) * q.y * q.y; if (r < 0.02) q.y += 0.0; return q; }
void main() { place(0.0); vec3 q = shape(position); float a = atan(position.z, position.x), r = length(position.xz); vec3 ta = vec3(-sin(a), 0.0, cos(a)); vec3 q1 = shape(position + ta * 0.04 * max(r, 0.05)), q2 = shape(position + vec3(cos(a) * -0.045, 0.06, sin(a) * -0.045) * (r > 0.44 ? 1.0 : r > 0.30 ? -1.0 : 0.6));
  vec3 n = normalize(cross(q1 - q, q2 - q) + 1e-6); if (r > 0.44 && dot(n, vec3(cos(a), 0.35, sin(a))) < 0.0) n = -n; if (r <= 0.44 && dot(n, vec3(-cos(a), 0.8, -sin(a))) < 0.0) n = -n;
  vL = q; vK = vec4(aS.w, smoothstep(0.52, 0.40, r) * smoothstep(1.0, 0.55, position.y), r, crAux(aP.w).z); vW = root + B * (q * aS.xyz); vNw = B * normalize(n / aS.xyz); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const SHELL_F = GLSL_NOISE + GLSL_WET + /* glsl */`uniform sampler2D uPore, uWrinkle; varying vec3 vW, vNw, vL; varying vec4 vK;
void main() { vec3 V = normalize(uCamPos - vW), n0 = normalize(vNw); if (dot(n0, V) < 0.0) n0 = normalize(n0 - V * dot(n0, V) * 1.05); float a = atan(vL.z, vL.x), hollow = clamp(vK.y, 0.0, 1.0); vec2 uv = vec2(a * 0.55 + vK.x * 7.0, vL.y * 0.42 + vK.x);
  vec4 p = texture2D(uPore, uv), w = texture2D(uWrinkle, uv.yx * vec2(1.9, 0.6)); vec3 up = normalize(cross(n0, vec3(0.31, 0.17, 0.93))), sd = cross(up, n0); vec3 n = normalize(n0 - (up * (p.r - 0.5) + sd * (p.g - 0.5)) * 1.1 - (sd * (w.r - 0.5) + up * (w.g - 0.5)) * 1.2 - up * cos(vL.y * 21.0 + 9.0 * w.b) * 0.10);
  if (dot(n, V) < 0.02) n = normalize(n + V * (0.02 - dot(n, V))); float grow = 0.5 + 0.5 * sin(vL.y * 21.0 + 9.0 * w.b + 7.0 * shNoise(vec2(a * 3.0, vK.x * 9.0))), chalk = shNoise(vL * 2.3 + vK.x * 30.0);
  vec3 alb = mix(vec3(0.13, 0.12, 0.10), vec3(0.36, 0.34, 0.30), smoothstep(0.2, 0.9, chalk * 0.7 + 0.3 * p.b)) * mix(0.82, 1.04, grow) * mix(0.6, 1.25, fract(vK.x * 5.7)); alb = mix(alb, vec3(0.055, 0.060, 0.030), smoothstep(0.55, 0.1, vL.y + 0.5 * (chalk - 0.5)) * 0.75); alb = mix(alb, vec3(0.16, 0.085, 0.06), smoothstep(0.6, 0.9, vL.y) * 0.35 * vK.x); float f = abs(fract(a * 6.0 / 6.2832 + vK.x) - 0.5), fan = smoothstep(0.36, 0.26, f + 0.10 * vL.y); alb *= mix(1.0, 0.45 + 0.55 * (0.5 + 0.5 * cos(f * 44.0)), fan * 0.8 * (1.0 - hollow)); alb *= mix(1.0, 0.35, smoothstep(0.02, 0.0, abs(f - 0.33 + 0.10 * vL.y)) * (1.0 - hollow)); alb = mix(alb, mix(vec3(0.045, 0.018, 0.010), vec3(0.22, 0.085, 0.040), smoothstep(0.30, 0.0, vK.z)), hollow);
  float ao = mix(1.0, 0.22, hollow) * mix(0.35, 1.0, smoothstep(-0.15, 0.45, vL.y + hollow)) * mix(0.75, 1.0, w.b); vec3 c = crShade(alb, n, normalize(mix(n, n0, 0.5)), n0, V, vW, crCalm(n, 0.72), crCalm(n, 0.28), clamp(vK.w * 0.65 * w.b + 0.25 * hollow, 0.0, 0.7), ao, 0.3); gl_FragColor = vec4(shAtmosphere(c, vW), 1.0); }`;

// ---- trees and grass ----------------------------------------------------------------------------------------
// Built once per variant: a trunk that leans with the wind, a few limbs, and leaf sprays streaming downwind (+z is upwind).
function tree(seed) {
  const R = rng(seed), pos = [], nor = [], tone = [], idx = []; const v = (x, y, z, nx, ny, nz, t, w) => { pos.push(x, y, z); nor.push(nx, ny, nz); tone.push(t, w); return pos.length / 3 - 1; };
  const limb = (p, d, r, len, seg, sides, bend) => { const pts = [], q = p.slice(); let dir = d.slice(); for (let i = 0; i <= seg; i++) { pts.push(q.slice()); const f = i / seg; for (let k = 0; k < 3; k++) q[k] += dir[k] * len / seg; dir[2] -= bend * (0.5 + f) / seg; dir[0] += (R() - 0.5) * 0.35; dir[1] += (R() - 0.45) * 0.22; const l = Math.hypot(...dir); dir = dir.map(x => x / l); }
    let last = -1; for (let i = 0; i <= seg; i++) { const f = i / seg, rr = r * (1 - 0.82 * f) * (i === 0 ? 1.7 : 1), base = pos.length / 3; for (let j = 0; j <= sides; j++) { const a = j / sides * TAU; v(pts[i][0] + Math.cos(a) * rr, pts[i][1], pts[i][2] + Math.sin(a) * rr, Math.cos(a), 0.15, Math.sin(a), 0, pts[i][1]); } if (last >= 0) for (let j = 0; j < sides; j++) idx.push(last + j, base + j, last + j + 1, base + j, base + j + 1, last + j + 1); last = base; } return pts; };
  const trunk = limb([0, -0.08, 0], [0.05, 1, 0.16], 0.040, 0.86, 7, 6, 1.15), sprays = (c, rad, n) => { for (let i = 0; i < n; i++) { let x, y, z; do { x = R() * 2 - 1; y = R() * 2 - 1; z = R() * 2 - 1; } while (x * x + y * y + z * z > 1); const px = c[0] + x * rad, py = c[1] + y * rad * 0.42, pz = c[2] + z * rad * 1.25, s = 0.030 + R() * 0.032, a = (R() - 0.5) * 2.4, up = (R() - 0.35) * 0.9, dx = Math.sin(a) * 0.6, dz = -Math.cos(a), l = Math.hypot(dx, up, dz), ox = dz / l, oz = -dx / l; let nx = x * 0.7, ny = 0.65 + y * 0.6, nz = z * 0.5; const nl = Math.hypot(nx, ny, nz), t = 0.45 + 0.4 * (y * 0.5 + 0.5) + 0.15 * R();
    const A = v(px - ox * s * 0.42, py, pz - oz * s * 0.42, nx / nl, ny / nl, nz / nl, t, py), B = v(px + ox * s * 0.42, py + s * 0.12, pz + oz * s * 0.42, nx / nl, ny / nl, nz / nl, t, py), C = v(px + dx / l * s * 1.7, py + up / l * s * 1.4, pz + dz / l * s * 1.7, nx / nl, ny / nl, nz / nl, t, py); idx.push(A, B, C); } };
  for (let i = 0; i < 6; i++) { const p = trunk[2 + (i % 5) + (i > 4 ? 1 : 0)], a = i * 2.4 + R(), q = limb(p, [Math.cos(a) * 0.75, 0.42, Math.sin(a) * 0.4 - 0.30], 0.016, 0.22 + R() * 0.17, 3, 3, 0.9); sprays(q[3], 0.115 + R() * 0.055, 44); } sprays(trunk[7], 0.17, 62); sprays(trunk[6], 0.13, 30);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(tone, 2)); g.setIndex(idx); return g;
}
function tuft(seed) { const R = rng(seed), pos = [], nor = [], tone = [], idx = []; for (let i = 0; i < 8; i++) { const a = R() * TAU, r = Math.sqrt(R()) * 0.55, x = Math.cos(a) * r, z = Math.sin(a) * r, h = 0.55 + R() * 0.6, b = R() * TAU, w = 0.030 + R() * 0.025, wx = Math.cos(b) * w, wz = Math.sin(b) * w, lx = (R() - 0.5) * 0.35, lz = -0.30 - R() * 0.45, k = pos.length / 3;
    pos.push(x - wx, -0.1, z - wz, x + wx, -0.1, z + wz, x + lx * 0.35 - wx * 0.7, h * 0.6, z + lz * 0.35 - wz * 0.7, x + lx * 0.35 + wx * 0.7, h * 0.6, z + lz * 0.35 + wz * 0.7, x + lx, h, z + lz); for (let j = 0; j < 5; j++) { nor.push(lx * 0.4, 0.9, 0.25); tone.push(0.25 + 0.7 * (j / 4) + R() * 0.1, j < 2 ? 0 : h); } idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(tone, 2)); g.setIndex(idx); return g; }
const LEAF_V = ROOT_V + /* glsl */`attribute vec2 aT; uniform float uTime;
void main() { place(0.0); vec3 q = position * aS.xyz; float h = max(aT.y, 0.0), gust = sin(uTime * 2.3 + aP.w * 210.0 + aP.x * 0.2) * 0.6 + sin(uTime * 5.1 + aP.w * 640.0 + position.x * 9.0) * 0.25; q.z -= h * h * aS.y * (0.05 * gust + 0.05); q.x += h * h * aS.y * 0.025 * gust; q += normal * 0.004 * aS.y * sin(uTime * 9.0 + position.x * 60.0 + aP.w * 900.0) * step(0.1, aT.x);
  // Trees reach for the sky, not straight out of a sloping flank.
  vec3 up = normalize(mix(B[1], F.up, 0.55)), t = normalize(F.tan - up * dot(F.tan, up)); float c = cos(aN.w), s = sin(aN.w); vec3 b = cross(t, up); mat3 M = mat3(b * c + t * s, up, t * c - b * s); vW = root + M * q; vNw = M * normalize(normal); vL = position; vK = vec4(aT.x, aS.w, h, crAux(aP.w).z); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const LEAF_F = GLSL_NOISE + GLSL_WET + /* glsl */`varying vec3 vW, vNw, vL; varying vec4 vK; void main() { vec3 V = normalize(uCamPos - vW), n = normalize(vNw); float bark = step(vK.x, 0.01), sh = shCloudShadow(vW); vec3 alb = mix(vec3(0.020, 0.030, 0.010), vec3(0.055, 0.066, 0.022), vK.y); alb = mix(alb, vec3(0.13, 0.075, 0.022), smoothstep(0.72, 0.95, vK.y) * 0.8) * (0.35 + 0.9 * vK.x); alb = mix(alb, vec3(0.050, 0.042, 0.036) * (0.6 + 0.8 * shNoise(vL * vec3(60.0, 14.0, 60.0))), bark);
  float ao = mix(0.35 + 0.65 * vK.x, 0.65, bark), nl = dot(n, uSunDir); vec3 sun = shSunColor() * sh; vec3 c = alb * (sun * max(mix(nl * 0.6 + 0.4, nl, bark), 0.0) * ao + shAmbient(n) * ao); float back = pow(max(dot(-V, uSunDir), 0.0), 3.0); c += (1.0 - bark) * alb * vec3(1.2, 1.15, 0.4) * sun * (0.12 + back * 0.8) * vK.x; vec3 h = normalize(V + uSunDir); c += sun * pow(max(dot(n, h), 0.0), 24.0) * 0.03 * vK.w; gl_FragColor = vec4(shAtmosphere(c, vW), 1.0); }`;

// ---- harpoons: plain stand-ins, another builder makes the real ones ------------------------------------------
function harpoon() { const pts = [[0.62, -0.2], [0.60, 0.10], [0.56, 0.35], [0.50, 0.62], [0.47, 0.84], [0.78, 0.855], [0.80, 0.885], [0.46, 0.90], [0.42, 0.985], [0.0, 1.0]].map(p => new THREE.Vector2(p[0], p[1])); return new THREE.LatheGeometry(pts, 18); }
const IRON_V = ROOT_V + /* glsl */`void main() { place(0.0); vec3 q = vec3(position.x, 0.0, position.z) * aS.x + vec3(0.0, position.y * aS.y, 0.0); q.x += position.y * position.y * aS.z; vec3 up = normalize(B[1] + F.tan * -0.55 + F.right * (aS.w - 0.5) * 0.8), t = normalize(F.tan - up * dot(F.tan, up)); mat3 M = mat3(cross(t, up), up, t); vW = root + M * q; vNw = M * normal; vL = vec3(position.x, position.y * aS.y / 6.0, position.z); vK = vec4(aS.w, position.y, 0.0, crAux(aP.w).z); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const IRON_F = GLSL_NOISE + GLSL_WET + /* glsl */`uniform sampler2D uPore; varying vec3 vW, vNw, vL; varying vec4 vK; void main() { vec3 V = normalize(uCamPos - vW), n0 = normalize(vNw); if (dot(n0, V) < 0.0) n0 = -n0; float a = atan(vL.z, vL.x); vec4 p = texture2D(uPore, vec2(a * 0.32, vL.y * 0.35)); vec3 e = normalize(cross(n0, vec3(0.2, 0.9, 0.3))); vec3 n = normalize(n0 - (e * (p.r - 0.5) + cross(n0, e) * (p.g - 0.5)) * 1.5); float r = shFbm(vec3(vL.xz * 1.5, vL.y * 0.9) + vK.x * 9.0), flake = smoothstep(0.48, 0.62, r + 0.2 * (p.b - 0.5));
  vec3 alb = mix(vec3(0.030, 0.022, 0.020), mix(vec3(0.060, 0.022, 0.010), vec3(0.14, 0.050, 0.018), p.b), flake); alb = mix(alb, vec3(0.03, 0.04, 0.02), smoothstep(0.16, 0.0, vK.y)); vec3 c = crShade(alb, n, n0, n0, V, vW, crCalm(n, mix(0.45, 0.8, flake)), crCalm(n0, 0.25), 0.35 * vK.w * (1.0 - flake), mix(0.4, 1.0, smoothstep(0.0, 0.08, vK.y)) * mix(0.6, 1.0, p.b), 0.0); gl_FragColor = vec4(shAtmosphere(c, vW), 1.0); }`;

export const HARPOONS = [[548, 0.42, 44, 0.3], [571, -0.55, 38, -0.2], [655, 0.10, 52, 0.4], [702, 0.68, 36, -0.35], [842, -0.30, 41, 0.2], [505, -0.95, 34, 0.25]];
export class Growths {
  constructor(c) {
    this.c = c; this.object = new THREE.Group(); const H = c.height, R = rng(4242), g3 = () => (R() + R() + R()) / 1.5 - 1; const mesh = (geo, v, f, side = THREE.DoubleSide) => { const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ side, uniforms: { ...LIGHT_UNIFORMS, ...CU }, vertexShader: v, fragmentShader: f })); m.frustumCulled = false; this.object.add(m); return m; };
    const big = [], small = []; for (const k of COLONIES) for (let i = 0; i < k.n * 0.95; i++) { const r = k.rad * Math.pow(R(), 0.62) * (R() < 0.12 ? 1.5 : 1), a = R() * TAU, z = k.z + Math.cos(a) * r, th = k.th + Math.sin(a) * r / Math.max(prof(k.z, 0), 8); if (z < 9) continue; const near = 1 - Math.min(r / (k.rad * 1.5), 1), s = (0.5 + 2.7 * Math.pow(R(), 3.2) * (0.3 + near)) * (0.65 + 0.55 * k.big), tall = 0.62 + R() * 0.62;
      (s > 2.0 ? big : small).push({ z, th, h: H(z, th), sink: s * 0.12, size: [s * 1.25, s * tall * 1.3, s * 1.25], spin: R() * TAU, seed: R() }); }
    this.shells = [mesh(instanced(shell(26, true), big), SHELL_V, SHELL_F), mesh(instanced(shell(10, false), small), SHELL_V, SHELL_F)]; this.counts = { big: big.length, small: small.length };
    const moss = (z, th) => Math.abs(th) * prof(z, 0) < 22; const trees = [[], [], []]; for (let i = 0; i < 132; i++) { const cl = i % 5 ? 0 : 1; if (cl) { this.cz = 205 + Math.pow(R(), 0.9) * 690; this.ct = g3() * 13; } const z = this.cz + g3() * 17, w = Math.max(prof(z, 0), 20), th = (this.ct + g3() * 9) / w; if (!moss(z, th)) continue; const s = 5.5 + 9.5 * Math.pow(R(), 1.6); trees[i % 3].push({ z, th, h: H(z, th), sink: 0.2, size: [s * 1.12, s, s * 1.12], spin: g3() * 0.35, seed: R() }); }
    this.trees = trees.map((l, i) => mesh(instanced(tree(11 + i * 7), l), LEAF_V, LEAF_F));
    const grass = []; for (let i = 0; i < 3200; i++) { const z = 180 + R() * 760, w = Math.max(prof(z, 0), 20), th = g3() * 21 / w; const s = 0.7 + R() * 1.5; grass.push({ z, th, h: H(z, th), sink: 0.05, size: [s * 1.3, s, s * 1.3], spin: g3() * 0.6, seed: R() * 0.9 }); } this.grass = mesh(instanced(tuft(5), grass), LEAF_V, LEAF_F);
    this.iron = mesh(instanced(harpoon(), HARPOONS.map(([z, th, len, bend], i) => ({ z, th, h: H(z, th), sink: 2.5, size: [2.1, len, bend * 9], spin: 0, seed: (i * 0.37) % 1 }))), IRON_V, IRON_F);
  }
  // Pieces too small to see from here are not sent to the graphics card at all.
  update() { const c = this.c, p = c.ctx.camera.position, d = c.spine.data; let near = 1e9; for (let i = 0; i < 100; i += 3) near = Math.min(near, Math.hypot(d[i * 4] - p.x, d[i * 4 + 1] - p.y, d[i * 4 + 2] - p.z)); this.shells[1].visible = near < 1500; this.grass.visible = near < 420; }
}
