// Loose drops: thousands of short streaks as long as a drop moves while a shutter is open. Birth, flight and death are one formula of time.
import * as THREE from 'three';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { GLSL_NOISE } from '../core/shared.js';
import { GLSL_HISTORY } from './history.js';
import { GLSL_COVER } from './cover.js';
import { GLSL_WATER, BODY, PREMUL } from './light.js';
import { GLSL_GUSH } from './mist.js';

const VERT = '#define BALLS 2\n' + GLSL_LIGHT + GLSL_NOISE + GLSL_WATER + GLSL_HISTORY + GLSL_COVER + GLSL_GUSH + /* glsl */`
attribute vec4 iA, iB; attribute vec3 iC;       // iA: s or fin, theta or place on the fin, kind, seed.  iB: offset right, up, tan, amount.  iC: normal right, up; life
uniform vec4 uBlow, uBlowAt; uniform vec3 uCamVel; uniform vec2 uPix;
varying vec2 vQ; varying vec4 vCol;
void main() {
  float P = iC.z, n = floor(uNow / P + iA.w), age = (uNow / P + iA.w - n) * P, tb = uNow - age, kind = iA.z; vec3 r = shHash3(vec3(n * 1.7 + 3.0, iA.w * 911.0, iA.x * 57.0)), r2 = shHash3(r * 71.0 + 5.0) - 0.5;
  vec3 p, v0, v; float amount, k, size = 0.014 + 0.062 * r.z * r.z * r.z * r.z, top;
  if (kind < 0.5) { Birth b = birthAt(iA.x, tb); vec3 N = b.right * iC.x + b.up * iC.y; amount = iB.w * pour(b.dry) * smoothstep(0.42, 0.72, shNoise(vec2(iA.x * 150.0 + sign(iA.y) * 40.0, tb * 1.3))) * 1.5; p = b.pos + (b.right * iB.x + b.up * iB.y) * b.scale + b.tan * (iB.z + r2.x * 9.0); v0 = b.vel * (0.72 + 0.2 * r.x) + N * (2.0 + 13.0 * r.y * r.y) + r2 * 9.0; k = 0.30 + 0.9 * r.x; top = b.top; }
  else if (kind < 2.5) { bool rise = kind < 1.5; vec4 x = crossAt(rise ? 0 : 1, tb); Birth b = birthAt(x.x, tb); float th = iA.y + r2.y, R = bulge(x.x), big = mix(0.62, 1.0, smoothstep(8.0, 62.0, R)); vec3 N = vec3(cos(th), 0.0, sin(th)); float pulse = 0.12 + 0.95 * gush(tb, th, rise);
    amount = x.y * pulse * smoothstep(20.0, 60.0, x.w) * step(-0.5, x.x) * 1.1; float D = rise ? 90.0 * fract(iA.w * 91.7) : 0.0, up = pow(r.y, 1.8) * (0.45 + 0.62 * pulse), ring = cut(R, b.tan, N) + iB.x - 46.0 + 45.0 * r.z * r.z, hump = 10.0; if (!rise) { float S = R * 2.35; ring = mix(max(ring, S * 0.45), S * 1.1, fract(iA.w * 91.7)); hump = 82.0 * exp(-pow((ring - S) / (0.42 * S), 2.0)) * smoothstep(0.0, 0.03, x.x); }   // as in mist.js
    p = b.pos - b.tan * (D / max(abs(b.tan.y), 0.35)) * sign(b.tan.y) + N * ring; p.y = x.z - D + hump + 6.0 * r2.x;
    v0 = b.vel * (rise ? 0.12 + 0.42 * up : 0.0) + big * (N * (rise ? 5.0 + 34.0 * r.x * r.x : 12.0 + 66.0 * r.x * r.x) + vec3(0.0, rise ? 34.0 + 150.0 * up : 44.0 + 190.0 * up, 0.0)) + r2 * 14.0; k = 0.42 + 0.55 * r.x; top = x.z - D - 20.0; size *= 1.4; }
  else if (kind < 3.5) { tb = uBlow.x + r.x * uBlow.y; age = uNow - tb; Birth b = birthAt(uBlow.z, tb); amount = step(0.0, age) * step(age, 6.0) * uBlow.w; vec3 N = normalize(b.up + r2.x * 0.34 * b.right + r2.y * 0.24 * b.tan); p = b.pos + b.up * uBlowAt.y + b.right * uBlowAt.x; v0 = b.vel * 0.9 + N * (50.0 + 100.0 * r.y); k = 0.8 + 0.7 * r.z; top = -500.0; size *= 0.8; }
  else { vec3 fv; vec4 f = finAt(iA.x, iA.y, tb, fv); amount = f.w > 0.0 ? iB.w * (0.35 + 0.65 * exp(-f.w / 14.0)) * smoothstep(0.25, 0.55, shNoise(vec2(iA.y * 9.0 + iA.x * 31.0, tb * 0.7))) : 0.0; p = f.xyz + r2 * 0.8; v0 = fv * 0.8 + r2 * 4.0; k = 0.32 + 0.5 * r.x; top = -40.0; }
  vec3 go = fell(v0, k, kind < 0.5 ? 0.6 : 1.0, age, v); p += go + r2 * age * age * 0.9; float d = distance(p, uCamPos);
  float life = smoothstep(0.0, 0.10, age) * smoothstep(P, P * 0.55, age) * smoothstep(top - 20.0, top + 15.0, p.y) * smoothstep(2.0, 7.0, d); if (kind > 2.5 && kind < 3.5) life = smoothstep(6.0, 2.0, age);
  // Far off, single drops would be specks as large as the animal's eye: only a few of the heaviest stay, faint; the mist stands for the rest.
  float far = smoothstep(140.0, 520.0, d); if (kind < 2.5 || kind > 3.5) amount *= mix(1.0, 0.45, far);
  // Before the animal itself only a few of the drops that run off it are left: its skin carries its own, and head and flank must stay readable. The burst keeps all of its drops.
  vec4 was = before(p); if (kind < 0.5 || kind > 3.5) { float solid; contact(was, 1.0, solid); amount *= 1.0 - 0.75 * solid; }
  amount *= life; if (amount < 0.01 || r.y * 0.999 > amount * 1.6 + 0.25) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // A bunch of drops torn from the same rope stays wider than one drop; smaller than a pixel it only gets fainter.
  vec3 rel = v - uCamVel, view = (uCamPos - p) / d; float px = d * uPix.x, w = size * (1.0 + min(d, 900.0) / 420.0), wide = max(w, px * 0.50), len = max(length(rel - view * dot(rel, view)) * mix(0.009, 0.003, far), wide);
  vec3 ax = rel - view * dot(rel, view); ax = length(ax) > 0.05 ? normalize(ax) : vec3(0.0, 1.0, 0.0); vec3 side = cross(ax, view); vec2 c = position.xy;
  vQ = c; vec3 w0 = p + side * c.x * wide * 1.5 + ax * c.y * (len + wide * 1.5) ; Lit l = lightWater(p, 1.25);
  float al = clamp(amount * 2.2, 0.0, 1.0) * min(1.0, (w / wide) * mix(w / wide, 1.0, 0.45)) * mix(1.0, wide / len, 0.55) * cover(was);
  vCol = vec4(((l.sun * (1.15 + mix(2.2, 0.5, far) * step(0.90, r.x) + 1.1 * bow(-view)) + l.amb * 0.9) * l.thru + l.haze) * al, al); gl_Position = projectionMatrix * viewMatrix * vec4(w0, 1.0);
}`;
const FRAG = /* glsl */`varying vec2 vQ; varying vec4 vCol; void main() { vec2 q = abs(vQ); float a = exp(-2.6 * q.x * q.x - 2.2 * q.y * q.y * q.y * q.y) - 0.09; if (a < 0.01) discard; gl_FragColor = vCol * a; }`;
export function buildSpray(skin, flow, hist, rnd, shared, quality, fins, cover) {
  const K = quality === 'low' ? 0.4 : 1, kinds = [[], [], [], []], corner = new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3), one = (q, s, th, kind, x, amount, life) => kinds[q].push([s, th, kind, rnd(), x[0], x[1], x[2], amount, x[3], x[4], life]);
  for (let i = 0, n = 0; n < 9000 * K && i < 400000; i++) { const s = 0.004 + 0.95 * rnd() ** 1.25, th = (rnd() < 0.5 ? -1 : 1) * (1.25 + 1.85 * Math.sqrt(rnd())), f = flow(s, th); if (rnd() > f) continue; n++; one(0, s, th, 0, skin.at(s, th), 1, 3.0 + 3.5 * rnd()); }
  for (let i = 0; i < 7500 * K; i++) { const th = (rnd() * 2 - 1) * Math.PI; one(1, 0, th, i % 2 + 1, [46 + 16 * rnd(), 0, 0, 0, 0], 1, 3.4 + 3.2 * rnd()); }
  for (let i = 0; i < 1800 * K; i++) one(2, rnd() * 0.01, 0, 3, [0, 0, 0, 0, 1], 1, 6);
  if (fins) for (let i = 0; i < 5200 * K; i++) one(3, Math.floor(rnd() * 6), Math.sqrt(rnd()), 4, [0, 0, 0, 0, 0], 1, 3.0 + 3 * rnd());
  // One mesh for each kind, so that kinds which are not happening cost nothing: flanks, bursts, blow, fins.
  const mat = new THREE.ShaderMaterial({ ...PREMUL, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...hist.uniforms, ...shared, ...cover.u }, vertexShader: VERT, fragmentShader: FRAG });
  return kinds.map(L => { const g = new THREE.InstancedBufferGeometry(), pick = (a, n) => new THREE.InstancedBufferAttribute(Float32Array.from(L.flatMap(x => x.slice(a, a + n))), n); g.setAttribute('position', corner); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('iA', pick(0, 4)); g.setAttribute('iB', pick(4, 4)); g.setAttribute('iC', pick(8, 3)); g.instanceCount = L.length; const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 22; return m; });
}
