// Water pouring off it for some seconds after it leaves the clouds: strings and beads that fall free and are left behind.
import * as THREE from 'three';
import { L, rng, sectionRadius } from './shape.js';
import { FINS, FIN_NODES } from './motion.js';
import { LIT_UNIFORMS, GLSL_ATTACH, GLSL_LIT } from './common.js';
const VERT = GLSL_ATTACH + /* glsl */`
attribute vec4 iA, iB; uniform float uTimeV; uniform vec3 uCamPos; varying vec3 vW; varying vec4 vI; varying vec2 vU;
void main() { // iA: s (or fin row and place along it when w > 0.5), theta, radius.   iB: seed, life, width, length
  vec3 p, vel; float dry; if (iA.w > 0.5) { p = exRow(iA.y, int(iA.x), ${FIN_NODES}).xyz + normalize(exRow(iA.y, int(iA.x) + 1, ${FIN_NODES}).xyz) * iA.z; vel = shSpine(0.2).vel; dry = exRow(iA.y, int(iA.x) + 1, ${FIN_NODES}).w; }
  else { SpineFrame f = shSpine(iA.x); p = f.pos + (f.up * cos(iA.y) + f.right * sin(iA.y)) * iA.z * f.scale; vel = f.vel; dry = shDry(iA.x); }
  float u = fract(uTimeV / iB.y + iB.x), t = u * iB.y, born = dry - t, on = step(0.0, born) * step(dry, 60.0) * exp(-max(born, 0.0) / 5.5); vec3 drop = vec3(0.0, -4.2 * t * t, 0.0) - vel * (0.055 * t * t); vec3 fall = normalize(vec3(0.0, -8.4 * t - 2.5, 0.0) - vel * 0.11 * t);
  vec3 c = p + drop, side = normalize(cross(fall, uCamPos - c)); float len = iB.w * (0.35 + 1.6 * u), d = distance(uCamPos, c), w = iB.z * (0.5 + 1.8 * u) * max(1.0, d / 900.0); if (on < 0.03 || c.y < -30.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vW = c + side * position.x * w + fall * position.y * len; vU = position.xy; vI = vec4(on * smoothstep(0.0, 0.06, u) * (1.0 - u) * smoothstep(60.0, 220.0, d), iB.x, u, len); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const FRAG = GLSL_LIT + /* glsl */`varying vec3 vW; varying vec4 vI; varying vec2 vU;
void main() { vec2 q = vec2(vU.x * 2.2, vU.y * vI.w * 0.16) + vI.y * 91.0; float n = shNoise(vec2(q.x * 5.0, q.y * 0.30)) * 0.65 + shNoise(q * vec2(11.0, 1.6 + 5.0 * vI.z)) * 0.35, a = smoothstep(0.46 + 0.20 * vI.z, 0.74, n) * (1.0 - vU.x * vU.x) * (1.0 - pow(abs(vU.y), 3.0)) * vI.x * 0.42; if (a < 0.004) discard;
  vec3 V = normalize(uCamPos - vW); float f = pow(max(dot(-V, uSunDir), 0.0), 6.0); vec3 col = shSunColor() * shCloudShadow(vW) * (0.13 + 0.75 * f) + shAmbient(vec3(0.0, 1.0, 0.0)) * 0.55; col = shAtmosphere(col, vW); gl_FragColor = vec4(col * a, a); }`;
export function buildDrips(radius, group) {
  const r = rng(31337), A = [], B = [], add = (s, t, R, fin, w, l) => { A.push(s, t, R, fin); B.push(r(), 2.2 + r() * 1.8, w * (0.6 + r() * 0.8), l * (0.6 + r() * 0.9)); };
  for (let i = 0; i < 900; i++) { const a = 30 + 1250 * r() ** 1.35, side = r() < 0.5 ? 1 : -1, t = side * (1.5 + r() * r() * 1.5); add(a / L, t, radius(a / L, t) - 0.6, 0, 1.7, 15); }
  for (let i = 0; i < 150; i++) { const a = 24 + r() * 150, side = r() < 0.5 ? 1 : -1, y = -2 - r() * 6, t = side * Math.acos(Math.max(-1, Math.min(1, y / sectionRadius(a, side * 1.6)))); add(a / L, t, radius(a / L, t), 0, 2.4, 20); }
  FINS.forEach((F, k) => { for (let i = 0; i < [150, 40, 90][k]; i++) add(2 + (k * 2 + (r() < 0.5 ? 0 : 1)) * 2, 0.06 + r() * 0.9, [24, 11, 20][k] * (0.3 + r() * 0.7), 1, 1.0, 8); });
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(B), 4)); g.instanceCount = A.length / 4;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...LIT_UNIFORMS, uTimeV: LIT_UNIFORMS.uTime }, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));
  m.frustumCulled = false; group.add(m); return m;
}
