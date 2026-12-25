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
  float stock = iA.w < 0.5 && iA.x > 0.70 ? 1.0 : 0.0, lag = mix(0.055, 0.30, stock); // the stock dives fast: its water stays behind in the air and streams off it
  float u = fract(uTimeV / iB.y + iB.x), t = u * iB.y, born = dry - t, on = step(0.0, born) * step(dry, 60.0) * exp(-max(born, 0.0) / mix(5.5, 16.0, stock)); /* the stock drains longest: all the water above runs down it */ vec3 drop = vec3(0.0, -4.2 * t * t, 0.0) - vel * (lag * t * t); vec3 fall = normalize(vec3(0.0, -8.4 * t - 2.5, 0.0) - vel * 2.0 * lag * t);
  vec3 c = p + drop, side = normalize(cross(fall, uCamPos - c)); float len = iB.w * (0.30 + 0.9 * u), d = distance(uCamPos, c), w = iB.z * (0.5 + 1.8 * u) * max(1.0, d / 900.0); if (on < 0.03 || c.y < -30.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vW = c + side * (position.x * w + 0.5 * sin(iB.x * 80.0 + position.y * 2.0) * u * iB.z) + fall * position.y * len; vU = position.xy; vI = vec4(mix(1.0, 4.5 * smoothstep(0.15, 0.6, normalize(-vel).y), stock) * on * smoothstep(0.0, 0.06, u) * (1.0 - u) * smoothstep(60.0, 220.0, d), iB.x + 2.0 * stock, u, len); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const FRAG = GLSL_LIT + /* glsl */`varying vec3 vW; varying vec4 vI; varying vec2 vU;
void main() { // a sheet that necks into strings, then strings that pinch into drops
  float sheet = step(1.5, vI.y), y = vU.y * vI.w, bend = (shNoise(vec2(y * 0.22, vI.y * 57.0)) - 0.5) * 1.1 + (shNoise(vec2(y * 0.8, vI.y * 23.0)) - 0.5) * 0.5, x = vU.x + bend * (0.4 + vI.z), str = shNoise(vec2(x * 3.6 + vI.y * 91.0, y * 0.10)) * 0.6 + shNoise(vec2(x * 9.0, y * 0.35 + vI.y * 40.0)) * 0.4;
  float bead = shNoise(vec2(x * 4.0 + vI.y * 17.0, y * 1.3)), a = smoothstep(0.50 + 0.12 * vI.z - 0.20 * sheet, 0.78, str * 0.75 + bead * mix(0.18, 0.55, vI.z)) * max(0.0, 1.0 - x * x) * (1.0 - vU.x * vU.x) * (1.0 - vU.y * vU.y) * vI.x * 0.26; if (a < 0.004) discard;
  vec3 V = normalize(uCamPos - vW); float f = pow(max(dot(-V, uSunDir), 0.0), 6.0); vec3 col = shSunColor() * shCloudShadow(vW) * selfShadow(vW, vec3(0.0)) * (0.07 + 0.55 * f) + shAmbient(vec3(0.0, 1.0, 0.0)) * 0.55; col = shAtmosphere(col, vW); gl_FragColor = vec4(col * a, a); }`;
export function buildDrips(radius, group) {
  const r = rng(31337), A = [], B = [], add = (s, t, R, fin, w, l) => { A.push(s, t, R, fin); B.push(r(), 2.2 + r() * 1.8, w * (0.6 + r() * 0.8), l * (0.6 + r() * 0.9)); };
  for (let i = 0; i < 900; i++) { const a = 30 + 1250 * r() ** 1.35, side = r() < 0.5 ? 1 : -1, t = side * (1.5 + r() * r() * 1.5); add(a / L, t, radius(a / L, t) - 0.6, 0, 1.7, 15); }
  for (let i = 0; i < 150; i++) { const a = 24 + r() * 150, side = r() < 0.5 ? 1 : -1, y = -2 - r() * 6, t = side * Math.acos(Math.max(-1, Math.min(1, y / sectionRadius(a, side * 1.6)))); add(a / L, t, radius(a / L, t), 0, 2.4, 20); }
  for (let i = 0; i < 260; i++) { const a = 1150 + 420 * r(), t = (r() - 0.5) * 6.2; add(a / L, t, Math.max(radius(a / L, t) - 0.4, 1), 0, 7.0, 44); } // the last of the sea runs off the stock in sheets
  FINS.forEach((F, k) => { for (let i = 0; i < [150, 40, 90][k]; i++) add(2 + (k * 2 + (r() < 0.5 ? 0 : 1)) * 2, 0.06 + r() * 0.9, [24, 11, 20][k] * (0.3 + r() * 0.7), 1, 1.0, 8); });
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(B), 4)); g.instanceCount = A.length / 4;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...LIT_UNIFORMS, uTimeV: LIT_UNIFORMS.uTime }, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));
  m.frustumCulled = false; group.add(m); return m;
}
