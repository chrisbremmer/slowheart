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
import { GLSL_GRAIN } from './bake.js';

// How hard the water bursts out at this moment on this side: a few plumes, with gaps between. Sheets and drops share it.
export const GLSL_GUSH = /* glsl */`float gush(float tb, float th, bool up) { return smoothstep(0.30, 0.70, shNoise(vec2(tb * 0.55 + (up ? 9.0 : 18.0), th * 1.1))); }
`;
const VERT = '#define BALLS 2\n' + GLSL_LIGHT + GLSL_NOISE + GLSL_WATER + GLSL_HISTORY + GLSL_GUSH + GLSL_COVER + /* glsl */`
in vec4 iA, iB; in vec3 iC;                       // as in spray.js.  Kinds: 0 veil off the flank, 0.25 spray flung off the skin all round, 1 splash, 2 haze round the splash, 3 breath
uniform vec4 uBlow, uBlowAt; uniform vec2 uPix;
flat out vec4 vP, vG; flat out vec3 vL; out vec4 vT, vC; out vec3 vSun, vAmb, vHaze, vThru; out float vWide;
void main() {
  float P = iC.z, n = floor(uNow / P + iA.w), age = (uNow / P + iA.w - n) * P, tb = uNow - age, kind = iA.z; vec3 r = shHash3(vec3(n * 1.3 + 7.0, iA.w * 733.0, iA.x * 77.0 + kind)), r2 = shHash3(r * 63.0 + 2.0) - 0.5;
  // k: drag at the root and at the tip of the sheet.  g: their share of the speed.  w0, w1: half width at birth, and how fast it opens.  dim: light left in the pit, and on the lee side
  vec3 p, v0, v, out_ = vec3(0.0); float amount, top, fade, w0, w1, h = 1.0, tile = 3.0, deck = -1e4, dim = 1.0; vec2 k, g = vec2(1.0);
  if (kind < 0.5) { Birth b = birthAt(iA.x, tb); vec3 N = b.right * iC.x + b.up * iC.y; bool flung = kind > 0.1; amount = iB.w * (flung ? smoothstep(0.0, 0.5, b.dry) * exp(-b.dry / 7.0) * smoothstep(0.30, 0.62, shNoise(vec2(iA.x * 23.0 + iA.y, tb * 0.7))) : pour(b.dry) * 0.85); p = b.pos + (b.right * iB.x + b.up * iB.y) * b.scale; v0 = b.vel * (flung ? 0.70 + 0.2 * r.z : 0.85) + N * (flung ? 7.0 + 27.0 * r.x * r.x : 3.0 + 11.0 * r.x) + r2 * 7.0;
    k = vec2(1.0 + r.z, 0.34); h = 0.55; w0 = 7.0 + 12.0 * r.y; w1 = 4.0 + 5.0 * r.x; top = b.top; fade = smoothstep(0.1, 1.1, age) * smoothstep(P, P * 0.35, age); }
  else if (kind < 2.5) { vec4 x = crossAt(0, tb), x1 = crossAt(1, tb); bool up = x.y > (x.y + x1.y) * r2.z + 0.5 * (x.y + x1.y); if (x.y + x1.y < 0.02) up = true; if (!up) x = x1; Birth b = birthAt(x.x, tb); float R = bulge(x.x), big = mix(0.62, 1.0, smoothstep(8.0, 62.0, R));
    float th = iA.y + r2.y * 0.6, burst = gush(tb, th, up), tall = (0.15 + 0.85 * r.y) * (0.28 + 0.97 * burst * burst); out_ = vec3(cos(th), 0.0, sin(th));
    amount = x.y * smoothstep(15.0, 60.0, x.w) * (0.35 + 1.05 * burst) * smoothstep(0.06, 0.28, burst) * (up ? 1.4 - 0.45 * dot(out_, normalize(vec3(b.vel.x, 0.0, b.vel.z) + 1e-3)) : 1.5 + smoothstep(0.16, 0.03, x.x)); deck = x.z;   // it goes through unevenly: here it slaps, there it slides
    float D = (up ? 1.0 : 0.0) * mix(30.0, 0.0, r.z); p = b.pos - b.tan * (D / max(abs(b.tan.y), 0.35)) * sign(b.tan.y);   // the cloud sinks to a bowl round the body: the water comes from its floor
    float ring = cut(R, b.tan, out_) + 1.0 + 12.0 * r.z, rise = 4.0; if (!up) { float S = R * 2.35, u = r.z * r.z; ring = mix(max(ring, S * 0.45), S * 1.05, 1.0 - u); rise = 82.0 * exp(-pow((ring - S) / (0.42 * S), 2.0)) * smoothstep(0.0, 0.03, x.x); }   // where it dives the cloud heaps up in a collar, and the water bursts from its crest
    p += out_ * ring; p.y = deck - D + rise; vec3 along = vec3(-out_.z, 0.0, out_.x);
    v0 = b.vel * (up ? 0.08 + 0.22 * tall : 0.0) + big * (out_ * (up ? 6.0 + 40.0 * r.x : 10.0 + 66.0 * r.x) + along * r2.x * 64.0 + vec3(0.0, up ? 52.0 + 118.0 * tall : 66.0 + 150.0 * tall, 0.0));
    k = vec2((up ? 0.48 : 0.56) + 0.22 * r2.y + 0.11); g = vec2(0.05 + 0.40 * r2.z * r2.z * 4.0 * r.x, 1.0); w0 = (11.0 + 12.0 * r.x) * big * 1.6; w1 = (4.0 + 6.0 * r.z) * big; top = p.y - 34.0; fade = smoothstep(0.0, 0.30, age) * smoothstep(P, P * 0.50, age); tile = floor(r.x * 2.999);
    dim = (0.80 + 0.35 * r.z) * mix(0.55, 1.0, smoothstep(-0.8, 0.5, dot(out_, normalize(vec3(uSunDir.x, 0.0, uSunDir.z)))));
    if (kind > 1.5) { amount *= 0.80; v0 *= 0.62; g = vec2(0.10, 0.9); w0 = 34.0 * big; w1 = 13.0; tile = 3.0; fade = smoothstep(0.2, 1.6, age) * smoothstep(P, P * 0.3, age); } }
  else { tb = uBlow.x + r.x * uBlow.y; age = uNow - tb; Birth b = birthAt(uBlow.z, tb); amount = step(0.0, age) * uBlow.w * 0.60; vec3 N = normalize(b.up + r2.x * 0.34 * b.right + r2.y * 0.24 * b.tan); p = b.pos + b.up * uBlowAt.y + b.right * uBlowAt.x; v0 = b.vel * 0.92 + N * (40.0 + 105.0 * r.y);
    k = vec2(1.6, 0.80 + 0.4 * r.z); w0 = 2.5; w1 = 9.0 + 9.0 * r.z; top = -500.0; fade = smoothstep(0.0, 0.25, age) * exp(-age * 0.55) * smoothstep(6.0, 3.5, age); }
  float y = position.y; vec3 a0 = p + fell(v0 * g.x, k.x, h, age, v), a1 = p + fell(v0 * g.y, k.y, h, age, v), c = p + fell(v0 * mix(g.x, g.y, y), mix(k.x, k.y, y), h, age, v), mid = (a0 + a1) * 0.5;
  float d = distance(mid, uCamPos), len = length(a1 - a0), wide = w0 + w1 * age * (kind > 2.5 ? 1.0 / (1.0 + 0.25 * age) : 1.0); vec3 z = (uCamPos - mid) / d, ax = (a1 - a0) / max(len, 0.1), side = cross(ax, z); float turn = length(side); side /= max(turn, 1e-3);
  amount *= fade * smoothstep(0.10, 0.40, turn) * smoothstep(70.0, 190.0, d);
  if (kind < 2.5) amount *= mix(0.55, 1.0, smoothstep(140.0, 420.0, d));   // close by it is thinner: it must not hide the glider or the leap
  if (amount < 0.04) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float taper = tile > 2.5 ? 1.0 : mix(0.62, 1.40, y); vWide = taper; vec3 at = c + side * position.x * wide * taper; vC = before(at); dim *= mix(0.70, 1.0, smoothstep(deck - 40.0, deck + 30.0, at.y));   // little sun gets down into the bowl
  vP = vec4(tile, clamp(age / P, 0.0, 1.0), r.x * 13.0 + iA.w * 7.0, kind); float flip = r2.x > 0.0 ? 1.0 : -1.0; vT = vec4(position.x * flip * taper, y, amount * smoothstep(top, top + 26.0, at.y), wide); vL = vec3(dot(uSunDir, side) * flip, dot(uSunDir, ax), (kind > 0.5 && kind < 1.5 ? 16.0 : kind > 0.1 && kind < 0.5 ? 30.0 : 60.0) * (r2.z > 0.0 ? 1.0 : -1.0));
  // The grain on it: x how many tiles across, y which of its two levels, w how many more lengthwise, from the shape the sheet will have after two seconds, so that drops stay round and never change their place on it.
  float o = log2(max(2.0 * wide / (d * uPix.x * 218.0), 1e-3)), tall_ = length(fell(v0 * g.y, k.y, h, 2.0, v) - fell(v0 * g.x, k.x, h, 2.0, v)); vG = vec4(exp2(floor(o)), 1.0 - fract(o), smoothstep(-0.2, 0.9, -dot(z, uSunDir)), clamp(tall_ / (2.0 * w0 + 4.0 * w1), 0.4, 6.0)); Lit l = lightWater(at, 1.1); vSun = (kind > 0.5 && kind < 2.5 ? mix(l.sun, vec3(dot(l.sun, vec3(0.333))), 0.4) : l.sun) * dim;   // the burst is white water: light that has passed many drops has lost some of its colour vAmb = l.amb; vHaze = l.haze; vThru = l.thru; gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`;
const FRAG = GLSL_COVER + GLSL_GRAIN + /* glsl */`
uniform sampler2D tTorn; flat in vec4 vP, vG; flat in vec3 vL; in vec4 vT, vC; in vec3 vSun, vAmb, vHaze, vThru; in float vWide; layout(location = 0) out vec4 o;
void main() { // the sheets lie many deep: what is empty, torn away or behind a cloud must go before the dear part begins
  if (vT.z < 0.01) discard; float x = vT.x / vWide, old = vP.y, tau, thick, hard = 0.0, seen;   // divided here, not before: on a tapering strip a plain coordinate bends at every triangle
  vec2 q = clamp(vec2(x * 0.5 + 0.5, vT.y), 0.004, 0.996), cell = vec2(mod(vP.x, 2.0), floor(vP.x / 2.0)); float win = (1.0 - x * x) * (1.0 - x * x) * smoothstep(0.0, 0.25, vT.y) * smoothstep(1.0, 0.75, vT.y);
  if (vP.w > 1.5 && vP.w < 2.5) { tau = vT.z * win; if (tau < 0.02) discard; seen = cover(vC); thick = textureLod(tTorn, (cell + clamp(q, 0.04, 0.96)) * 0.5, 4.0).b; tau *= (0.25 + thick) * 0.8; thick *= 0.5; }   // haze: only the soft weight of it
  else { vec4 t = texture(tTorn, (cell + q) * 0.5, -0.4); bool torn = vP.x < 2.5;
    bool pour_ = vP.w < 0.1; float n = vL.z > 0.0 ? t.a : 1.0 - t.a, e = old * 0.80, root = 1.0;   // water that pours off the flank keeps its strands; what is thrown up tears into patches. The root stays: its jets are the white water at the foot of the splash
    float open = smoothstep(e - 0.10, e + 0.22, pour_ ? t.b * 0.75 + (n - 0.5) * 0.9 + 0.12 : t.b * 0.30 + (n - 0.5) * 1.25 + 0.50) * mix(1.0, smoothstep(0.0, 0.55, q.y), smoothstep(0.08, 0.45, old)) * root;   // the older, the more of it is torn away; the root runs dry first
    tau = vT.z * (torn ? t.r * open * 2.4 + t.g * mix(0.8, 2.6, old) + t.b * open * mix(0.45, 0.22, old) : win * (t.r * 0.9 + t.g * 1.4 + t.b * 0.7) * (vP.w > 0.1 && vP.w < 0.5 ? 0.35 : 1.0));   // flung spray is drops with clear air between: the dark skin stays dark
    float w = min(vT.z * (torn ? t.b * (pour_ ? open : mix(open, root, 0.30)) * 1.5 + t.g * 3.0 : win * (0.12 + t.b * 1.2)), torn && !pour_ ? 0.60 : 0.95); if (torn ? tau < 0.06 && w < 0.22 : tau < 0.022 && w < 0.13) discard; seen = cover(vC); if (seen < 0.02) discard;   // drops outlive the veil they came from
    // Light has to come through the water: from the side it passes the threads nearer the sun, from behind all that lies in line.
    thick = textureLod(tTorn, (cell + clamp(q + vL.xy * vec2(0.10, 0.06) * (1.0 - vG.z), 0.03, 0.97)) * 0.5, 4.0).b * (1.0 + 0.5 * vG.z) * mix(0.6, 1.0, open);   // read coarsely: a single jet does not shade itself, or the white water at the foot of the splash goes dull
    // Single drops. The pattern lies on the water and flies with it.
    float bead = grain((q + vP.z) * vec2(1.0, vG.w) * vG.x, vG.y).b; hard = smoothstep(0.98 - w, 1.20 - w, bead) * mix(0.35, 1.0, smoothstep(0.36, 1.0, bead)); tau = tau * 0.75 + hard * 1.8 * min(vT.z * 1.5, 1.0); }   // no two drops alike: a few glint, most are dim
  float solid, touch = contact(vC, abs(vL.z), solid); tau *= touch * seen * (vP.w < 0.5 ? 1.0 - solid : 1.0); float al = (1.0 - exp(-tau)) * mix(1.0, 0.85, solid); if (al < 0.004) discard;   // what pours off the flank does not veil the animal it came from
  float lit = exp(-2.1 * thick * min(vT.z, 1.3)) * 0.88 + 0.12; vec3 col = vSun * (lit * 1.45 + hard * (0.35 + 0.9 * lit)) + vAmb * (0.55 + 0.45 * lit + 0.25 * hard); o = vec4((col * vThru + vHaze) * al, al);
}`;
export class Mist {
  constructor(ctx, skin, flow, tex, hist, rnd, shared, cover) {
    const A = [], B = [], C = [], K = ctx.quality === 'low' ? 0.6 : 1, one = (s, th, kind, x, amount, life) => { A.push(s, th, kind, rnd()); B.push(x[0], x[1], x[2], amount); C.push(x[3], x[4], life); };
    for (let n = 0, i = 0; n < 90 * K && i < 20000; i++) { const s = 0.01 + 0.9 * rnd() ** 1.15, th = (rnd() < 0.5 ? -1 : 1) * (1.6 + 1.5 * rnd()); if (rnd() > flow(s, th)) continue; n++; one(s, th, 0, skin.at(s, th), 1, 3.5 + 2 * rnd()); }
    for (let i = 0; i < 64 * K; i++) { const s = 0.015 + 0.80 * rnd() ** 1.2, th = (rnd() * 2 - 1) * Math.PI; one(s, th, 0.25, skin.at(s, th), 1, 3.2 + 1.8 * rnd()); }
    for (let i = 0; i < 110 * K; i++) one(0, (rnd() * 2 - 1) * Math.PI, 1, [0, 0, 0, 0, 0], 1, 3.6 + 2.4 * rnd());   // each serves the crossing that is under way
    for (let i = 0; i < 16 * K; i++) one(0, (rnd() * 2 - 1) * Math.PI, 2, [0, 0, 0, 0, 0], 1, 6 + 3 * rnd());
    for (let i = 0; i < 46 * K; i++) one(rnd() * 0.01, 0, 3, [0, 0, 0, 0, 1], 1, 6);
    const S = 5, V = [], I = [], g = new THREE.InstancedBufferGeometry(); for (let j = 0; j <= S; j++) V.push(-1, j / S, 0, 1, j / S, 0); for (let j = 0; j < S; j++) { const a = j * 2; I.push(a, a + 1, a + 3, a, a + 3, a + 2); } g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); g.setIndex(I);
    for (const [k, a, n] of [['iA', A, 4], ['iB', B, 4], ['iC', C, 3]]) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(a), n)); g.instanceCount = A.length / 4;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, ...PREMUL, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...hist.uniforms, ...shared, ...cover.u, tTorn: { value: tex.torn }, tGrain: { value: tex.grain } }, vertexShader: VERT, fragmentShader: FRAG })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20;
  }
}
