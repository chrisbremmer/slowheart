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
in vec4 iA, iB; in vec3 iC;                       // as in spray.js.  Kinds: 0 veil off the flank, 1 splash, 2 haze round the splash, 3 breath
uniform vec4 uBlow, uBlowAt; uniform vec2 uPix;
flat out vec4 vP; flat out vec3 vL; flat out vec3 vG; out vec4 vT; out vec3 vSun, vAmb, vHaze, vThru, vW; out float vWide;
void main() {
  float P = iC.z, n = floor(uNow / P + iA.w), age = (uNow / P + iA.w - n) * P, tb = uNow - age, kind = iA.z; vec3 r = shHash3(vec3(n * 1.3 + 7.0, iA.w * 733.0, iA.x * 77.0 + kind)), r2 = shHash3(r * 63.0 + 2.0) - 0.5;
  // k: drag at the root and at the tip of the sheet.  g: their share of the speed.  w0, w1: half width at birth, and how fast it opens.  dim: light left in the pit, and on the lee side
  vec3 p, v0, v, out_ = vec3(0.0); float amount, top, fade, w0, w1, h = 1.0, tile = 3.0, deck = -1e4, dim = 1.0; vec2 k, g = vec2(1.0);
  if (kind < 0.5) { Birth b = birthAt(iA.x, tb); vec3 N = b.right * iC.x + b.up * iC.y; amount = iB.w * pour(b.dry) * 0.85; p = b.pos + (b.right * iB.x + b.up * iB.y) * b.scale; v0 = b.vel * 0.85 + N * (3.0 + 11.0 * r.x) + r2 * 7.0;
    k = vec2(1.0 + r.z, 0.34); h = 0.55; w0 = 7.0 + 12.0 * r.y; w1 = 4.0 + 5.0 * r.x; top = b.top; fade = smoothstep(0.1, 1.1, age) * smoothstep(P, P * 0.35, age); }
  else if (kind < 2.5) { vec4 x = crossAt(0, tb), x1 = crossAt(1, tb); bool up = x.y > (x.y + x1.y) * r2.z + 0.5 * (x.y + x1.y); if (x.y + x1.y < 0.02) up = true; if (!up) x = x1; Birth b = birthAt(x.x, tb); float R = bulge(x.x), big = mix(0.62, 1.0, smoothstep(8.0, 62.0, R));
    float th = iA.y + r2.y * 0.6, burst = smoothstep(0.30, 0.68, shNoise(vec2(tb * 0.55 + (up ? 9.0 : 18.0), th * 1.1))), tall = (0.15 + 0.85 * r.y) * (0.45 + 0.75 * burst); out_ = vec3(cos(th), 0.0, sin(th));
    amount = x.y * smoothstep(15.0, 60.0, x.w) * (0.55 + 0.85 * burst) * (up ? 1.0 : 1.5 + smoothstep(0.16, 0.03, x.x)); deck = x.z;   // it goes through unevenly: here it slaps, there it slides
    float D = (up ? 1.0 : 0.0) * mix(92.0, 0.0, r.z); p = b.pos - b.tan * (D / max(abs(b.tan.y), 0.35)) * sign(b.tan.y);   // the cloud sinks to a bowl round the body: the water comes from its floor
    float ring = cut(R, b.tan, out_) + 1.0 + 12.0 * r.z, rise = 4.0; if (!up) { float S = R * 2.35, u = r.z * r.z; ring = mix(max(ring, S * 0.45), S * 1.05, 1.0 - u); rise = 82.0 * exp(-pow((ring - S) / (0.42 * S), 2.0)) * smoothstep(0.0, 0.03, x.x); }   // where it dives the cloud heaps up in a collar, and the water bursts from its crest
    p += out_ * ring; p.y = deck - D + rise; vec3 along = vec3(-out_.z, 0.0, out_.x);
    v0 = b.vel * (up ? 0.08 + 0.22 * tall : 0.0) + big * (out_ * (up ? 6.0 + 40.0 * r.x : 10.0 + 66.0 * r.x) + along * r2.x * 64.0 + vec3(0.0, up ? 52.0 + 118.0 * tall : 66.0 + 150.0 * tall, 0.0));
    k = vec2((up ? 0.48 : 0.56) + 0.22 * r2.y + 0.11); g = vec2(0.05 + 0.40 * r2.z * r2.z * 4.0 * r.x, 1.0); w0 = (11.0 + 12.0 * r.x) * big * (up ? 1.0 : 1.6); w1 = (5.0 + 7.0 * r.z) * big; top = p.y - 34.0; fade = smoothstep(0.0, 0.30, age) * smoothstep(P, P * 0.50, age); tile = floor(r.x * 2.999);
    dim = (0.80 + 0.35 * r.z) * mix(0.55, 1.0, smoothstep(-0.8, 0.5, dot(out_, normalize(vec3(uSunDir.x, 0.0, uSunDir.z)))));
    if (kind > 1.5) { amount *= 0.55; v0 *= 0.62; g = vec2(0.10, 0.9); w0 = 34.0 * big; w1 = 13.0; tile = 3.0; fade = smoothstep(0.2, 1.6, age) * smoothstep(P, P * 0.3, age); } }
  else { tb = uBlow.x + r.x * uBlow.y; age = uNow - tb; Birth b = birthAt(uBlow.z, tb); amount = step(0.0, age) * uBlow.w * 0.60; vec3 N = normalize(b.up + r2.x * 0.34 * b.right + r2.y * 0.24 * b.tan); p = b.pos + b.up * uBlowAt.y + b.right * uBlowAt.x; v0 = b.vel * 0.92 + N * (40.0 + 105.0 * r.y);
    k = vec2(1.6, 0.80 + 0.4 * r.z); w0 = 2.5; w1 = 9.0 + 9.0 * r.z; top = -500.0; fade = smoothstep(0.0, 0.25, age) * exp(-age * 0.55) * smoothstep(6.0, 3.5, age); }
  float y = position.y; vec3 a0 = p + fell(v0 * g.x, k.x, h, age, v), a1 = p + fell(v0 * g.y, k.y, h, age, v), c = p + fell(v0 * mix(g.x, g.y, y), mix(k.x, k.y, y), h, age, v), mid = (a0 + a1) * 0.5;
  float d = distance(mid, uCamPos), len = length(a1 - a0), wide = w0 + w1 * age * (kind > 2.5 ? 1.0 / (1.0 + 0.25 * age) : 1.0); vec3 z = (uCamPos - mid) / d, ax = (a1 - a0) / max(len, 0.1), side = cross(ax, z); float turn = length(side); side /= max(turn, 1e-3);
  amount *= fade * smoothstep(0.10, 0.40, turn) * smoothstep(70.0, 190.0, d);
  if (kind < 2.5) { float many = smoothstep(140.0, 420.0, d); amount *= mix(0.50, 1.0, many) * smoothstep(0.0, 0.08, mix(0.55, 1.08, many) - fract(iA.w * 57.31)); }   // close by there is less of it: it must not hide the glider or the leap
  if (amount < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float taper = tile > 2.5 ? 1.0 : mix(0.62, 1.40, y); vWide = taper; vW = c + side * position.x * wide * taper; dim *= mix(0.42, 1.0, smoothstep(deck - 85.0, deck + 45.0, vW.y));   // little sun gets down into the bowl
  vP = vec4(tile, clamp(age / P, 0.0, 1.0), r.x * 13.0 + iA.w * 7.0, kind); float flip = r2.x > 0.0 ? 1.0 : -1.0; vT = vec4(position.x * flip * taper, y, amount * smoothstep(top, top + 26.0, vW.y), wide); vL = vec3(dot(uSunDir, side) * flip, dot(uSunDir, ax), kind > 0.5 && kind < 1.5 ? 16.0 : 60.0);
  float o = log2(max(sqrt(wide * max(len, wide)) / (d * uPix.x * 400.0), 1e-3)); vG = vec3(exp2(floor(o)), fract(o), smoothstep(-0.2, 0.9, -dot(z, uSunDir))); Lit l = lightWater(vW, 1.1); vSun = l.sun * dim; vAmb = l.amb; vHaze = l.haze; vThru = l.thru; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const FRAG = GLSL_COVER + /* glsl */`
uniform sampler2D tTorn, tFall; flat in vec4 vP; flat in vec3 vL; flat in vec3 vG; in vec4 vT; in vec3 vSun, vAmb, vHaze, vThru, vW; in float vWide; layout(location = 0) out vec4 o;
void main() {
  if (vT.z < 0.01) discard; float x = vT.x / vWide, old = vP.y, tau, thick, hard = 0.0;   // divided here, not before: on a tapering strip a plain coordinate bends at every triangle
  vec2 q = clamp(vec2(x * 0.5 + 0.5, vT.y), 0.004, 0.996), cell = vec2(mod(vP.x, 2.0), floor(vP.x / 2.0)), at = (cell + q) * 0.5; float win = (1.0 - x * x) * (1.0 - x * x) * smoothstep(0.0, 0.25, vT.y) * smoothstep(1.0, 0.75, vT.y);
  if (vP.w > 1.5 && vP.w < 2.5) { thick = textureLod(tTorn, (cell + clamp(q, 0.04, 0.96)) * 0.5, 4.0).b; tau = vT.z * win * (0.25 + thick) * 0.8; thick *= 0.5; }   // haze: only the soft weight of it
  else { vec4 t = texture(tTorn, at, -0.4); if (t.r + t.g + t.b < 0.008) discard; bool torn = vP.x < 2.5;
    float n = texture(tFall, vec2(q.x * 0.21, q.y * 0.13) + vP.z).a, e = old * 0.80, open = smoothstep(e - 0.10, e + 0.22, t.b * 0.75 + (n - 0.5) * 0.9 + 0.12);   // the older, the more of it is torn away
    open *= mix(1.0, smoothstep(0.0, 0.55, q.y), smoothstep(0.08, 0.45, old));   // the root runs dry first
    tau = vT.z * (torn ? t.r * open * 2.4 + t.g * mix(0.8, 2.6, old) + t.b * open * mix(0.45, 0.22, old) : win * (t.r * 0.9 + t.g * 1.4 + t.b * 0.7));
    // Light has to come through the water: from the side it passes the threads nearer the sun, from behind all that lies in line.
    thick = mix(textureLod(tTorn, (cell + clamp(q + vL.xy * vec2(0.10, 0.06), 0.03, 0.97)) * 0.5, 4.5).b, textureLod(tTorn, (cell + clamp(q, 0.03, 0.97)) * 0.5, 3.5).b * 1.5, vG.z) * mix(0.6, 1.0, open);
    // Single drops, a few pixels wide from any distance. The pattern lies on the water and flies with it; as the sheet grows in the picture the next finer drops come in between.
    vec2 g = q * vec2(1.0, 2.0) * vG.x + vP.z * vec2(1.7, 3.1); float bead = max(texture(tFall, g, -1.0).b * smoothstep(1.0, 0.5, vG.y), texture(tFall, g * 2.0 + 0.37, -1.0).b * smoothstep(0.0, 0.5, vG.y));
    float w = min(vT.z * (torn ? t.b * open * 1.5 + t.g * 3.0 : win * (0.12 + t.b * 1.2)), 0.95); hard = smoothstep(0.98 - w, 1.20 - w, bead); tau = tau * 0.75 + hard * 1.8 * min(vT.z * 1.5, 1.0); }
  if (tau < 0.004) discard; float solid, touch = contact(vW, vL.z, solid); tau *= touch * cover(vW); float al = (1.0 - exp(-tau)) * mix(1.0, vP.w < 0.5 ? 0.5 : 0.85, solid); if (al < 0.004) discard;
  float lit = exp(-2.1 * thick * min(vT.z, 1.3)) * 0.88 + 0.12; vec3 col = vSun * (lit * 1.45 + hard * (0.35 + 0.9 * lit)) + vAmb * (0.55 + 0.45 * lit + 0.25 * hard); o = vec4((col * vThru + vHaze) * al, al);
}`;
export class Mist {
  constructor(ctx, skin, flow, tex, hist, rnd, shared, cover) {
    const A = [], B = [], C = [], K = ctx.quality === 'low' ? 0.6 : 1, one = (s, th, kind, x, amount, life) => { A.push(s, th, kind, rnd()); B.push(x[0], x[1], x[2], amount); C.push(x[3], x[4], life); };
    for (let n = 0, i = 0; n < 90 * K && i < 20000; i++) { const s = 0.01 + 0.9 * rnd() ** 1.15, th = (rnd() < 0.5 ? -1 : 1) * (1.6 + 1.5 * rnd()); if (rnd() > flow(s, th)) continue; n++; one(s, th, 0, skin.at(s, th), 1, 3.5 + 2 * rnd()); }
    for (let i = 0; i < 210 * K; i++) one(0, (rnd() * 2 - 1) * Math.PI, 1, [0, 0, 0, 0, 0], 1, 4.6 + 3.0 * rnd());   // each serves the crossing that is under way
    for (let i = 0; i < 34 * K; i++) one(0, (rnd() * 2 - 1) * Math.PI, 2, [0, 0, 0, 0, 0], 1, 6 + 3 * rnd());
    for (let i = 0; i < 46 * K; i++) one(rnd() * 0.01, 0, 3, [0, 0, 0, 0, 1], 1, 6);
    const S = 5, V = [], I = [], g = new THREE.InstancedBufferGeometry(); for (let j = 0; j <= S; j++) V.push(-1, j / S, 0, 1, j / S, 0); for (let j = 0; j < S; j++) { const a = j * 2; I.push(a, a + 1, a + 3, a, a + 3, a + 2); } g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); g.setIndex(I);
    for (const [k, a, n] of [['iA', A, 4], ['iB', B, 4], ['iC', C, 3]]) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(a), n)); g.instanceCount = A.length / 4;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, ...PREMUL, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...hist.uniforms, ...shared, ...cover.u, tTorn: { value: tex.torn }, tFall: { value: tex.fall } }, vertexShader: VERT, fragmentShader: FRAG })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20;
  }
}
