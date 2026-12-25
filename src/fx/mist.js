// Torn water: the sheets, streaks and fine spray that a body of this size throws out of the clouds and drags after it, and its breath.
// One quad is one sheet. All of a sheet starts at one place, but each part of it at its own speed, so in the air it stretches along its
// flight, opens like a fan, tears and falls back: every point of the quad flies its own path, the picture on it is a real cast of drops (bake.js).
// They are drawn into the scene like any solid: whatever stands before them covers them, with clean edges.
import * as THREE from 'three';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { GLSL_NOISE } from '../core/shared.js';
import { GLSL_HISTORY } from './history.js';
import { GLSL_WATER, BODY, PREMUL } from './light.js';
import { GLSL_COVER } from './cover.js';

const VERT = '#define BALLS 2\n' + GLSL_LIGHT + GLSL_NOISE + GLSL_WATER + GLSL_HISTORY + /* glsl */`
in vec4 iA, iB; in vec3 iC;                       // as in spray.js
uniform vec4 uBlow, uBlowAt;
flat out vec4 vP; flat out vec3 vL; out vec4 vT; out vec3 vSun, vAmb, vHaze, vThru, vW;
void main() {
  float P = iC.z, n = floor(uNow / P + iA.w), age = (uNow / P + iA.w - n) * P, tb = uNow - age, kind = iA.z; vec3 r = shHash3(vec3(n * 1.3 + 7.0, iA.w * 733.0, iA.x * 77.0 + kind)), r2 = shHash3(r * 63.0 + 2.0) - 0.5;
  vec3 p, v0, v; float amount, top, fade, w0, w1; vec2 k, g = vec2(1.0); float h = 1.0;      // k: drag at the root and at the tip of the sheet.  g: their share of the speed.  w0, w1: half width at birth, and how fast it opens
  if (kind < 0.5) { Birth b = birthAt(iA.x, tb); vec3 N = b.right * iC.x + b.up * iC.y; amount = iB.w * pour(b.dry) * 0.60; p = b.pos + (b.right * iB.x + b.up * iB.y) * b.scale; v0 = b.vel * 0.85 + N * (3.0 + 9.0 * r.x); k = vec2(1.3 + r.z, 0.34); h = 0.55; w0 = 5.0 + 9.0 * r.y; w1 = 3.0 + 4.0 * r.x; top = b.top; fade = smoothstep(0.1, 0.9, age) * smoothstep(P, P * 0.4, age); }
  else if (kind < 2.5) { vec4 x = crossAt(0, tb), x1 = crossAt(1, tb); bool up = x.y > (x.y + x1.y) * r2.z + 0.5 * (x.y + x1.y); if (x.y + x1.y < 0.02) up = true; if (!up) x = x1; Birth b = birthAt(x.x, tb); float th = iA.y + r2.y * 0.6; vec3 out_ = vec3(cos(th), 0.0, sin(th));
    float burst = smoothstep(0.30, 0.68, shNoise(vec2(tb * 0.55 + (up ? 9.0 : 18.0), th * 1.1))), tall = (0.25 + 0.75 * r.y) * (0.45 + 0.75 * burst); amount = x.y * smoothstep(15.0, 60.0, x.w) * (0.45 + 0.75 * burst);   // it goes in unevenly: here it slaps, there it slides
    p = b.pos + out_ * (cut(bulge(x.x), b.tan, out_) + 1.0 + 12.0 * r.z * r.z); p.y = x.z + 4.0;   // the cloud heaps up round the entry: born lower, the splash would stay buried in it
    v0 = b.vel * (up ? 0.10 + 0.22 * tall : 0.0) + out_ * (up ? 8.0 + 22.0 * r.x : 16.0 + 60.0 * r.x) + vec3(0.0, up ? 20.0 + 55.0 * tall : 34.0 + 92.0 * tall, 0.0); k = vec2(0.36 + 0.24 * r.z); g = vec2(0.06, 1.0); w0 = 13.0 + 11.0 * r.x; w1 = 5.0 + 6.0 * r.z; top = x.z; fade = smoothstep(0.0, 0.30, age) * smoothstep(P, P * 0.55, age); }
  else { tb = uBlow.x + r.x * uBlow.y; age = uNow - tb; Birth b = birthAt(uBlow.z, tb); amount = step(0.0, age) * uBlow.w * 0.50; vec3 N = normalize(b.up + r2.x * 0.30 * b.right + r2.y * 0.20 * b.tan); p = b.pos + b.up * uBlowAt.y + b.right * uBlowAt.x; v0 = b.vel * 0.92 + N * (45.0 + 105.0 * r.y); k = vec2(1.5, 0.85 + 0.4 * r.z); g = vec2(1.0); w0 = 1.5; w1 = 5.0 + 6.0 * r.z; top = -500.0; fade = smoothstep(0.0, 0.2, age) * exp(-age * 0.6) * smoothstep(6.0, 4.0, age); }
  float y = position.y; vec3 a0 = p + fell(v0 * g.x, k.x, h, age, v), a1 = p + fell(v0 * g.y, k.y, h, age, v), c = p + fell(v0 * mix(g.x, g.y, y), mix(k.x, k.y, y), h, age, v), mid = (a0 + a1) * 0.5;
  float d = distance(mid, uCamPos), len = length(a1 - a0), wide = (w0 + w1 * age * (kind > 2.5 ? 1.0 / (1.0 + 0.25 * age) : 1.0)); vec3 z = (uCamPos - mid) / d, ax = (a1 - a0) / max(len, 0.1), side = cross(ax, z); float turn = length(side); side /= max(turn, 1e-3);
  amount *= fade * smoothstep(0.10, 0.40, turn) * smoothstep(70.0, 190.0, d); if (kind < 2.5) amount *= mix(0.35, 1.0, smoothstep(140.0, 420.0, d));   // close by it is thin: it must not hide the glider or the leap
  if (amount < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vW = c + side * position.x * wide * mix(0.75, 1.25, y); float tile = floor(r2.z * 4.0 + 2.0);
  vP = vec4(tile, clamp(age / P, 0.0, 1.0), r.x * 13.0 + iA.w * 7.0, kind); float flip = r2.x > 0.0 ? 1.0 : -1.0; vT = vec4(position.x * flip, y, amount * smoothstep(top - 16.0, top + 10.0, vW.y), wide); vL = vec3(dot(uSunDir, side) * flip, dot(uSunDir, ax) * (kind < 0.5 ? -1.0 : 1.0), kind > 0.5 && kind < 2.5 ? 16.0 : 60.0);
  Lit l = lightWater(vW, 1.1); vSun = l.sun; vAmb = l.amb; vHaze = l.haze; vThru = l.thru; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const FRAG = GLSL_COVER + /* glsl */`
uniform sampler2D tTorn, tFall; flat in vec4 vP; flat in vec3 vL; in vec4 vT; in vec3 vSun, vAmb, vHaze, vThru, vW; layout(location = 0) out vec4 o;
void main() {
  if (vT.z < 0.01) discard; vec2 q = clamp(vec2(vT.x * 0.5 + 0.5, vP.w < 0.5 ? 1.0 - vT.y : vT.y), 0.004, 0.996), at = (vec2(mod(vP.x, 2.0), floor(vP.x / 2.0)) + q) * 0.5; float old = vP.y;   // off the flank the heavy end flies ahead and the torn end trails
  vec4 t = texture(tTorn, at); if (t.r + t.g + t.b < 0.008) discard;
  float n = texture(tFall, vec2(q.x * 0.21, q.y * 0.13) + vP.z).a, e = old * 0.80, open = smoothstep(e - 0.10, e + 0.22, t.b * 0.75 + (n - 0.5) * 0.9 + 0.12);   // the older, the more of it is torn away
  if (vP.w < 0.5) t.rb *= 0.55 * smoothstep(0.02, 0.34, q.y);   // off the flank only rags: a blunt end would look like paper
  float tau = vT.z * (t.r * open * 2.4 + t.g * mix(0.8, 2.6, old) + t.b * open * mix(0.45, 0.22, old)); if (tau < 0.004) discard;
  float solid, touch = contact(vW, vL.z, solid); tau *= touch * cover(vW); float al = (1.0 - exp(-tau)) * mix(1.0, vP.w < 0.5 ? 0.5 : 0.85, solid); if (al < 0.004) discard;
  float thick = textureLod(tTorn, (floor(at * 2.0) + clamp(q + vL.xy * vec2(0.10, 0.06), 0.02, 0.98)) * 0.5, 3.5).b * vT.z * open, lit = exp(-1.3 * thick) * 0.85 + 0.15; vec3 col = vSun * lit * 1.5 + vAmb * (0.60 + 0.45 * lit); o = vec4((col * vThru + vHaze) * al, al);
}`;
export class Mist {
  constructor(ctx, skin, flow, tex, hist, rnd, shared, cover) {
    const A = [], B = [], C = [], K = ctx.quality === 'low' ? 0.6 : 1, one = (s, th, kind, x, amount, life) => { A.push(s, th, kind, rnd()); B.push(x[0], x[1], x[2], amount); C.push(x[3], x[4], life); };
    for (let n = 0, i = 0; n < 90 * K && i < 20000; i++) { const s = 0.01 + 0.9 * rnd() ** 1.15, th = (rnd() < 0.5 ? -1 : 1) * (1.6 + 1.5 * rnd()); if (rnd() > flow(s, th)) continue; n++; one(s, th, 0, skin.at(s, th), 1, 3.5 + 2 * rnd()); }
    for (let i = 0; i < 180 * K; i++) one(0, (rnd() * 2 - 1) * Math.PI, 1, [0, 0, 0, 0, 0], 1, 3.2 + 2.2 * rnd());   // each serves the crossing that is under way
    for (let i = 0; i < 46 * K; i++) one(rnd() * 0.01, 0, 3, [0, 0, 0, 0, 1], 1, 6);
    const S = 5, V = [], I = [], g = new THREE.InstancedBufferGeometry(); for (let j = 0; j <= S; j++) V.push(-1, j / S, 0, 1, j / S, 0); for (let j = 0; j < S; j++) { const a = j * 2; I.push(a, a + 1, a + 3, a, a + 3, a + 2); } g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); g.setIndex(I);
    for (const [k, a, n] of [['iA', A, 4], ['iB', B, 4], ['iC', C, 3]]) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(a), n)); g.instanceCount = A.length / 4;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, ...PREMUL, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...hist.uniforms, ...shared, ...cover.u, tTorn: { value: tex.torn }, tFall: { value: tex.fall } }, vertexShader: VERT, fragmentShader: FRAG })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20;
  }
}
