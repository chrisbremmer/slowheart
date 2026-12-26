// How the clouds feel the creature and the glider. A small volume follows the creature and remembers, for every cell, how far
// the cloud has been pushed (xyz) and how far away the hole is (w). Cloud flows round the body like water round a cylinder:
// it bulges above, parts at the sides, and relaxes back over 10 to 20 seconds with curls left behind.
import * as THREE from 'three';
import { SPINE_N, U } from '../core/shared.js';
import { LIGHT_UNIFORMS } from './lighting.js';
import { FIELD_UNIFORMS } from './cloudfield.js';
import { pass, draw, target } from './pass.js';

const G = 144, GY = 32, CELL = 22, YC = 28, YB = -430, TX = 8, TY = 4, SEG = 40;
const SN = [512, 256], SM = 4.2, FN = 256, FM = 5;           // body shadow map and glider trail map, metres per texel
const COVER = 55, SLOPE = 270;                               // top of the cloud that covers the body, metres below 0, and how it falls off to the sides
export const WAKE_UNIFORMS = {
  tWake: LIGHT_UNIFORMS.tWake, uWakeBox: LIGHT_UNIFORMS.uWakeBox, tBody: { value: null }, uBody: { value: new THREE.Vector4() }, uSunX: { value: new THREE.Vector3() }, uSunY: { value: new THREE.Vector3() },
  uShape: { value: 0 }, uCalm: { value: 0 }, uRise: { value: 0 }, tTrail: { value: null }, uTrail: { value: new THREE.Vector4() }, uWakeMin: { value: new THREE.Vector4() }, uWakeMax: { value: new THREE.Vector4() },
};
export const GLSL_WAKE = /* glsl */`
uniform highp sampler2D tWake, tBody, tTrail; uniform vec4 uWakeBox, uBody, uTrail, uWakeMin, uWakeMax; uniform vec3 uSunX, uSunY; uniform float uShape, uCalm, uRise;   // uShape: 1 while the whole body is under the cloud. uCalm: 1 once it has come up
// Inside the part of the world the creature has touched in the last seconds?
bool nearWake(vec3 p) { return all(greaterThan(p, uWakeMin.xyz)) && all(lessThan(p, uWakeMax.xyz)); }
vec4 wakeAt(vec3 p) {
  vec3 q = vec3((p.xz - uWakeBox.xy) / ${CELL.toFixed(1)}, (p.y - ${YB.toFixed(1)}) / ${YC.toFixed(1)});
  vec4 r = vec4(0.0, 0.0, 0.0, 400.0); vec2 e2 = min(q.xy, ${G.toFixed(1)} - q.xy); float e = min(e2.x, e2.y);
  if (nearWake(p) && e > 0.0 && q.z > 0.0 && q.z < ${GY.toFixed(1)}) {
    float z = clamp(q.z - 0.5, 0.0, ${(GY - 1.001).toFixed(3)}), k = floor(z); vec2 l = clamp(q.xy, 0.5, ${(G - 0.5).toFixed(1)}), s = vec2(${(G * TX).toFixed(1)}, ${(G * TY).toFixed(1)});
    vec2 a = vec2(mod(k, ${TX.toFixed(1)}), floor(k / ${TX.toFixed(1)})) * ${G.toFixed(1)}, b = vec2(mod(k + 1.0, ${TX.toFixed(1)}), floor((k + 1.0) / ${TX.toFixed(1)})) * ${G.toFixed(1)};
    r = mix(textureLod(tWake, (a + l) / s, 0.0), textureLod(tWake, (b + l) / s, 0.0), z - k); float f = smoothstep(0.0, 14.0, e); r.xyz *= f; r.w = mix(400.0, r.w, f);
  }
  vec2 g = (p.xz - uTrail.xy) / ${(FN * FM).toFixed(1)};
  if (uTrail.z > 0.0 && all(greaterThan(g, vec2(0.0))) && all(lessThan(g, vec2(1.0)))) { vec2 t = textureLod(tTrail, g, 0.0).rg; float h = p.y - t.g; r.y -= t.r * 13.0 * smoothstep(60.0, 10.0, abs(h)); }
  return r;
}
// Wherever the body lies or travels under the deck there is cloud over it: where the deck is torn open a bank wells up round it.
// D: distance to the deck as it is baked; k: what wakeAt found there.
float cover(float D, float y, vec4 k) {
  if (k.w > 280.0 || D < 12.0) return D; float w = max(k.w, 0.0), m = (max(y - k.y, y - 60.0) + ${COVER.toFixed(1)} + w * w / ${SLOPE.toFixed(1)}) / (1.0 + w * 0.0055), s = max(45.0 - abs(D - m), 0.0); return mix(D, min(D, m) - s * s / 180.0, smoothstep(12.0, 60.0, D));   // where the deck is whole it is left as it is
}
// Sunlight left after the creature has blocked some of it.
float bodyShadow(vec3 p) {
  vec2 q = (vec2(dot(p, uSunX), dot(p, uSunY)) - uBody.xy) / vec2(${(SN[0] * SM).toFixed(1)}, ${(SN[1] * SM).toFixed(1)}) + 0.5;
  if (any(lessThan(q, vec2(0.0))) || any(greaterThan(q, vec2(1.0)))) return 1.0;
  vec2 b = textureLod(tBody, q, 0.0).rg; float behind = b.r + uBody.z - dot(p, uSunDir);
  return 1.0 - 0.96 * b.g * smoothstep(20.0, 90.0, behind) * (1.0 - 0.75 * smoothstep(400.0, 4200.0, behind));
}
`;
const UPDATE = /* glsl */`
precision highp float; precision highp sampler3D; layout(location=0) out vec4 o;
uniform sampler2D tOld; uniform highp sampler3D tLobe; uniform vec4 uSeg[${SEG}]; uniform highp sampler2D uSpineTex; uniform vec2 uOrg, uShift; uniform float uDt, uT, uFresh; uniform vec4 uWakeMin, uWakeMax, uCross[4]; uniform vec2 uEye; uniform float uTop, uRise;   // where the body pierces the deck: x, z, cloud top, radius; then strength, age, up or down, rush
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy), tile = c / ${G}, l = c - tile * ${G}; int k = tile.y * ${TX} + tile.x;
  vec3 p = vec3(uOrg.x + (float(l.x) + 0.5) * ${CELL.toFixed(1)}, ${YB.toFixed(1)} + (float(k) + 0.5) * ${YC.toFixed(1)}, uOrg.y + (float(l.y) + 0.5) * ${CELL.toFixed(1)});
  if (any(lessThan(p, uWakeMin.xyz - 40.0)) || any(greaterThan(p, uWakeMax.xyz + 40.0))) { o = vec4(0.0, 0.0, 0.0, 400.0); return; }   // nothing has been here
  vec4 h = vec4(0.0, 0.0, 0.0, 400.0); ivec2 s = l + ivec2(uShift);
  if (uFresh < 0.5 && s.x >= 0 && s.y >= 0 && s.x < ${G} && s.y < ${G}) h = texelFetch(tOld, tile * ${G} + s, 0);
  float best = 1e9, rad = 1.0, at = 0.0; vec3 e = vec3(0.0, 1.0, 0.0);
  // Nearest piece of the body: every third joint first, then the pieces around the best one.
  int mid = 0; float bd = 1e9; for (int i = 1; i < ${SEG}; i += 3) { vec4 s4 = uSeg[i]; float d = distance(p, s4.xyz) - s4.w; if (d < bd) { bd = d; mid = i; } }
  int i0 = clamp(mid - 3, 0, ${SEG - 7});
  for (int i = i0; i < i0 + 6; i++) {
    vec3 a = uSeg[i].xyz, b = uSeg[i + 1].xyz - a, q = p - a; float t = clamp(dot(q, b) / max(dot(b, b), 1e-3), 0.0, 1.0); vec3 w = q - b * t; float r = mix(uSeg[i].w, uSeg[i + 1].w, t), d = length(w) - r;
    if (d < best) { best = d; e = w; rad = r; at = float(i) + t; }
  }
  vec3 v = texelFetch(uSpineTex, ivec2(int(at * ${((SPINE_N - 1) / (SEG - 1)).toFixed(5)} + 0.5), 3), 0).xyz;   // read once: a second uniform array inside the loop is very slow
  float r = length(e), R = rad * 1.10 + 7.0, m = r > R ? r - sqrt(max(r * r - R * R, 0.0)) : R;
  vec3 dir = e / max(r, 0.5); m *= (1.0 + 0.7 * max(dir.y, 0.0) * smoothstep(R * 1.02, R * 1.7, r)) * (1.0 - smoothstep(R * 3.0, R * 6.0, r));
  vec3 n = dir * m;
  // Moving skin drags cloud along: it is pulled up in a skirt where the body rises and sucked down where it dives.
  float near = exp(-max(best, 0.0) / (R * 0.9)); n += v * vec3(0.35, 0.95, 0.35) * near * smoothstep(-R, 0.0, best);
  // A body sliding along just under the cloud top is seen before it is seen: a long smooth swell stands over it, with a trough on either side,
  // and the cloud above is dragged after it. What the body leaves behind relaxes with everything else, so the swell trails off as a wake.
  float depth = uTop - (p.y - e.y);
  if (depth > -30.0 && depth < 345.0 && p.y > uTop - 300.0) {
    float lat = length(e.xz) / max(rad, 42.0), sw = smoothstep(345.0, 100.0, depth) * smoothstep(-30.0, 40.0, depth) * smoothstep(uTop - 300.0, uTop - 90.0, p.y);
    n.y += sw * (mix(84.0, 122.0, uRise) * exp(-lat * lat * 0.36) - 40.0 * exp(-(lat - 4.0) * (lat - 4.0) * 0.8)) * min(rad / 55.0, 1.1); n.xz += sw * v.xz * 0.30 * exp(-lat * lat * 0.22);
  }
  // What is left from before relaxes, while curls grow in the open wake.
  vec4 g = textureLod(tLobe, (p + vec3(0.0, uT * 6.0, 0.0)) / 520.0, 1.0), g2 = textureLod(tLobe, (p.zxy - vec3(uT * 5.0, 0.0, 0.0)) / 470.0, 1.0);
  float open = smoothstep(120.0, 10.0, h.w);
  vec3 curl = vec3(g.g - 0.5, (g2.g - 0.5) * 0.8 + 0.10, g.b - 0.5) + cross(normalize(vec3(g2.b - 0.5, 0.2, g2.r - 0.5)), dir) * 0.25;
  h.xyz = h.xyz * exp(-uDt / 6.5) + curl * open * uDt * 26.0; h.w = min(h.w + uDt * (2.5 + 5.0 * g.r), 400.0);
  float nn = dot(n, n), a = (1.0 - exp(-uDt * 14.0 * nn / (nn + dot(h.xyz, h.xyz) * 0.6 + 4.0))); if (uFresh > 0.5) a = 1.0;
  // Where the body goes through the deck the cloud is torn open. First a ragged collar is thrown up all round; then the middle is dragged down
  // into a bowl, the lip leans in after the body, its near side slumps so that the hollow shows, and a low swell runs outward.
  vec3 Y = vec3(0.0); float fill = 0.0, K = 0.0, hw = min(h.w, best - 5.0);
  for (int i = 0; i < 2; i++) { vec4 A = uCross[i * 2], B = uCross[i * 2 + 1]; if (B.x < 0.05) continue;
    vec2 away = p.xz - A.xy; float q = length(away), S = A.w * (B.z > 0.0 ? 2.1 : 2.5); if (q > S * 5.0) continue; away /= max(q, 1.0);
    vec4 na = textureLod(tLobe, vec3(p.x, p.z, uT * 7.0 + float(i) * 170.0 + 0.7 * p.y) / 620.0, 1.0), nb = textureLod(tLobe, vec3(p.z, uT * 6.0 + 1.3 * p.y, p.x) / 360.0, 1.0);
    float late = B.z > 0.0 ? 1.0 : smoothstep(2.5, 8.0, B.y), face = late * smoothstep(0.1, 0.95, dot(away, normalize(uEye - A.xy + 0.01)));
    float e0 = q * (1.0 - 0.22 * face) * (1.0 - 0.32 * smoothstep(0.0, 0.9, -dot(away, v.xz / max(length(v.xz), 1.0)))), e2 = e0 * (1.0 + 0.8 * (na.g - 0.5) + 0.4 * (nb.g - 0.5)), eh = e0 * (1.0 + 0.30 * (na.g - 0.5) + 0.15 * (nb.g - 0.5)),   // eh: the hole's own edge is calmer than the rim's, or the noise punches round pits beside the body
    low = smoothstep(A.z - 330.0, A.z - 60.0, p.y), high = smoothstep(A.z + 260.0, A.z + 90.0, p.y);
    float ur = (e2 - S * mix(1.0, 1.28, late)) / (S * 0.42), ug = (q - S - B.y * 30.0) / 75.0;   // squares written out: pow() of a negative number is not defined, and this pass feeds on itself
    float bowl = smoothstep(S * mix(0.85, 1.20, late), S * 0.25, e2), rim = exp(-ur * ur), ring = exp(-ug * ug) * exp(-B.y / 7.0);
    vec3 y = vec3(0.0, -135.0 * bowl * mix(0.25, 1.0, late) + (74.0 + 40.0 * exp(-B.y / 3.0) + 34.0 * smoothstep(2.0, 4.5, B.y) * B.w) * (1.0 - 0.70 * face) * rim * clamp(0.35 + 2.0 * (nb.r - 0.40), 0.1, 1.35) + 26.0 * ring, 0.0); y.xz -= away * 34.0 * rim * smoothstep(-0.2, 0.4, na.b - 0.35);
    float k = B.x * low * high * smoothstep(S * 2.9, S * 2.2, q) * max(max(bowl, min(rim * 1.6, 1.0)), min(ring * 1.5, 1.0)) * smoothstep(-2.0, 22.0, best);
    if (k > K) { K = k; Y = y; }
    if (B.z < 0.0) fill = max(fill, (1.0 - B.w) * low * smoothstep(S * 5.0, S * 3.0, q));   // once the tail is under, cloud pours back in and shuts the hole
    hw = min(hw, mix(400.0, eh - S * 0.60 + 60.0 * smoothstep(A.z - 40.0, A.z - 300.0, p.y), step(0.35, B.x * low * B.w * (B.z > 0.0 ? 1.0 : step(2.5, B.y)))));
  }
  h.xyz = mix(mix(h.xyz, n, a * (1.0 - 0.9 * K)), Y, K * (1.0 - exp(-uDt * 4.5)));   // 4.5, not 6: at 6 a finger of the collar could rise through the line of sight to the body within two frames, a pale bar that popped up on the fin
  o = vec4(h.xyz, min(hw + fill * uDt * 4.0, 400.0));
}`;
export class Wake {
  constructor(ctx) { this.ctx = ctx; this.org = new THREE.Vector2(); this.shift = new THREE.Vector2(); this.seg = Array.from({ length: SEG }, () => new THREE.Vector4()); this.vel = Array.from({ length: SEG }, () => new THREE.Vector4()); this.rad = null; this.i = 0; this.fresh = true; this.cross = [0, 1].map(() => ({ on: 0, age: 99, up: 1, live: false, p: new THREE.Vector4() })); this.crossU = Array.from({ length: 4 }, () => new THREE.Vector4()); this.gl = new THREE.Vector4(); this.last = new THREE.Vector3(); }
  build() {
    this.rt = [0, 1].map(() => target(G * TX, G * TY)); this.trail = [0, 1].map(() => target(FN, FN)); this.body = target(SN[0], SN[1]);
    this.m = pass({ tOld: { value: null }, tLobe: FIELD_UNIFORMS.tLobe, uSeg: { value: this.seg }, uSpineTex: U.uSpineTex, uOrg: { value: this.org }, uShift: { value: this.shift }, uDt: { value: 0 }, uT: U.uTime, uFresh: { value: 1 }, uCross: { value: this.crossU }, uEye: { value: new THREE.Vector2() }, uTop: { value: 0 }, uRise: WAKE_UNIFORMS.uRise, uWakeMin: WAKE_UNIFORMS.uWakeMin, uWakeMax: WAKE_UNIFORMS.uWakeMax }, UPDATE);
    this.mt = pass({ tOld: { value: null }, uOrg: { value: new THREE.Vector2() }, uShift: { value: new THREE.Vector2() }, uA: { value: new THREE.Vector4() }, uB: { value: new THREE.Vector4() }, uDt: { value: 0 }, uFresh: { value: 1 } }, `precision highp float; layout(location=0) out vec4 o; uniform sampler2D tOld; uniform vec2 uOrg, uShift; uniform vec4 uA, uB; uniform float uDt, uFresh;
      void main(){ ivec2 c = ivec2(gl_FragCoord.xy), s = c + ivec2(uShift); vec2 h = vec2(0., uB.y); if (uFresh < .5 && s.x >= 0 && s.y >= 0 && s.x < ${FN} && s.y < ${FN}) h = texelFetch(tOld, s, 0).rg;
      h.r *= exp(-uDt / 3.2); vec2 p = uOrg + gl_FragCoord.xy * ${FM.toFixed(1)}, a = uA.xz, b = uB.xz - a; float t = clamp(dot(p - a, b) / max(dot(b, b), 1e-4), 0., 1.), d = length(p - a - b * t), n = exp(-d * d / 90.) * uB.w;
      h.g = mix(h.g, uB.y, n > h.r ? 1. : 0.); o = vec4(max(h.r, n), h.g, 0., 1.); }`);
    // Body shadow: a ribbon along the spine, seen from the sun.
    const pos = [], idx = []; for (let i = 0; i < SEG; i++) for (let j = 0; j < 2; j++) pos.push(i, j * 2 - 1, 0); for (let i = 0; i < SEG - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); const W = WAKE_UNIFORMS;
    const mb = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      uniforms: { uSeg: { value: this.seg }, uBody: W.uBody, uSunX: W.uSunX, uSunY: W.uSunY, uSunDir: U.uSunDir },
      vertexShader: `uniform vec4 uSeg[${SEG}], uBody; uniform vec3 uSunX, uSunY, uSunDir; out float e; out float rr; out float dep; vec2 P(int i){ return vec2(dot(uSeg[i].xyz, uSunX), dot(uSeg[i].xyz, uSunY)); }
        void main(){ int i = int(position.x); vec2 a = P(max(i - 1, 0)), b = P(min(i + 1, ${SEG - 1})), t = normalize(b - a + 1e-4), n = vec2(-t.y, t.x); rr = uSeg[i].w; e = position.y * (rr + 14.0); dep = dot(uSeg[i].xyz, uSunDir) - uBody.z;
        gl_Position = vec4((P(i) + n * e - uBody.xy) / vec2(${(SN[0] * SM / 2).toFixed(1)}, ${(SN[1] * SM / 2).toFixed(1)}), 0.0, 1.0); }`,
      fragmentShader: 'precision highp float; in float e; in float rr; in float dep; layout(location=0) out vec4 o; void main(){ o = vec4(dep, smoothstep(rr + 12.0, rr - 12.0, abs(e)), 0.0, 1.0); }' });
    this.bs = new THREE.Scene(); const mesh = new THREE.Mesh(g, mb); mesh.frustumCulled = false; this.bs.add(mesh); this.cam = new THREE.Camera();
    W.uSunX.value.crossVectors(new THREE.Vector3(0, 1, 0), U.uSunDir.value).normalize(); W.uSunY.value.crossVectors(U.uSunDir.value, W.uSunX.value); W.tBody.value = this.body.texture;
    this.publish();
  }
  publish() { WAKE_UNIFORMS.tWake.value = this.rt[this.i].texture; WAKE_UNIFORMS.tTrail.value = this.trail[this.i].texture; }
  reset() { this.fresh = true; }
  // The real body radius, whatever creature is loaded: measured once from its resting surface.
  radii() {
    const c = this.ctx.creature; this.rad = [];
    for (let i = 0; i < SEG; i++) { const s = i / (SEG - 1), f = c.spine.frame(s); let r = 0; for (let k = 0; k < 8; k++) r += c.surface(s, k / 8 * 6.2832).point.distanceTo(f.pos) / 8; this.rad.push(r / Math.max(f.scale, 0.01)); }
  }
  // Metres from a point to the edge of the hole the body keeps open; negative inside.
  hole(p) {
    let best = 1e9; if (this.fresh) return best;
    for (let i = 0; i < SEG - 1; i++) {
      const a = this.seg[i], b = this.seg[i + 1], x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, t = Math.min(1, Math.max(0, ((p.x - a.x) * x + (p.y - a.y) * y + (p.z - a.z) * z) / Math.max(x * x + y * y + z * z, 1e-3)));
      best = Math.min(best, Math.hypot(p.x - a.x - x * t, p.y - a.y - y * t, p.z - a.z - z * t) - (a.w + (b.w - a.w) * t) - 5);
    }
    return best;
  }
  // Top of the cloud that covers the body at x, z, where the deck itself is open.
  cover(x, z) {
    let d = 320, s = null; if (this.fresh) return -1e9; for (let i = 0; i < SEG; i++) { const q = this.seg[i], e = Math.hypot(q.x - x, q.z - z); if (e < d && q.y < 0) { d = e; s = q; } } if (!s) return -1e9;
    let y = -COVER; for (let i = 0; i < 6; i++) { const w = Math.max(0, Math.hypot(d, y - s.y) - s.w); y += (-COVER - w * w / SLOPE - y) * 0.5; } return y;
  }
  // Follow the places where the body goes through the cloud top. Each opens in a second or two and lives on for a while after the tail is through.
  crossings(dt) {
    const S = this.seg, H = (x, z) => this.ctx.env.cloudHeight(x, z); if (this.fresh) for (const c of this.cross) { c.on = 0; c.age = 99; }
    for (const c of this.cross) c.live = false;
    for (let i = 0; i < SEG - 1; i++) {
      const a = S[i], b = S[i + 1]; if (Math.max(a.y, b.y) < -160 || Math.min(a.y, b.y) > 200) continue;
      const ha = a.y - H(a.x, a.z), hb = b.y - H(b.x, b.z); if (ha > 0 === hb > 0) continue;
      const t = ha / (ha - hb), x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, r = Math.max(...S.slice(Math.max(0, i - 2), i + 6).map(q => q.w)), vy = this.vel[i].y;
      let c = this.cross.find(c => c.on > 0.01 && Math.hypot(c.p.x - x, c.p.y - z) < 420); if (!c) { c = this.cross.reduce((m, q) => q.on < m.on ? q : m); if (c.live) continue; c.on = 0.011; c.age = 0; c.p.set(x, z, H(x, z), r); c.up = vy > 0 ? 1 : -1; }
      const k = 1 - Math.exp(-dt / 1.2); c.live = true; c.p.x += (x - c.p.x) * k; c.p.y += (z - c.p.y) * k; c.p.w += (Math.max(r, c.p.w * 0.97) - c.p.w) * k;
    }
    this.cross.forEach((c, i) => { c.age += dt; c.on = c.live ? c.on + (1 - c.on) * (1 - Math.exp(-dt / 0.6)) : c.on * Math.exp(-dt / 7); this.m.uniforms.uEye.value.set(this.ctx.flight.pos.x, this.ctx.flight.pos.z); this.crossU[i * 2].copy(c.p); this.crossU[i * 2 + 1].set(c.on, c.age, c.up, c.live ? 1 : 0); });
  }
  update(dt) {
    const c = this.ctx.creature, r = this.ctx.renderer, f = this.ctx.flight; if (!c?.spine) return; if (!this.rad) this.radii();
    const d = c.spine.data, row = SPINE_N * 4; let mx = 0, mz = 0, my = 0;
    for (let i = 0; i < SEG; i++) { const x = i / (SEG - 1) * (SPINE_N - 1), a = Math.min(SPINE_N - 2, x | 0), t = x - a, o = a * 4, L = q => d[o + q] * (1 - t) + d[o + 4 + q] * t; this.seg[i].set(L(0), L(1), L(2), this.rad[i] * L(3)); this.vel[i].set(L(3 * row), L(3 * row + 1), L(3 * row + 2), 0); mx += this.seg[i].x / SEG; my += this.seg[i].y / SEG; mz += this.seg[i].z / SEG; }
    this.crossings(dt);
    // The deck over the front of the body, and whether all of it is still under.
    let top = 0; for (let i = 2; i < 26; i += 4) top += Math.min(60, Math.max(-140, this.ctx.env.cloudHeight(this.seg[i].x, this.seg[i].z))) / 6; const ut = this.m.uniforms.uTop; ut.value = this.fresh ? top : ut.value + (top - ut.value) * (1 - Math.exp(-dt / 2)); const us = WAKE_UNIFORMS.uShape, want = Math.max(0, 1 - 3 * Math.max(this.cross[0].on, this.cross[1].on)); us.value = this.fresh ? want : us.value + (want - us.value) * (1 - Math.exp(-dt / 2.5)); const uc = WAKE_UNIFORMS.uCalm, up = uc.value > 0.02 || want < 0.5 ? 1 : 0; uc.value = this.fresh ? up * +(want < 0.5) : uc.value + (up - uc.value) * (1 - Math.exp(-dt / 4));
    // The last seconds before the head comes through: 0 to 1 over 3 s, so the swell can grow and crack open.
    let ttb = 1e9; if (want > 0.5) for (let i = 0; i < 6; i++) { const q = this.seg[i], vy = this.vel[i].y; if (vy > 4) ttb = Math.min(ttb, Math.max(0, this.ctx.env.cloudHeight(q.x, q.z) - q.y - q.w) / vy); }
    const ur = WAKE_UNIFORMS.uRise, rise = Math.min(1, Math.max(0, 1 - ttb / 3)); ur.value = this.fresh ? rise : ur.value + (rise - ur.value) * (1 - Math.exp(-dt / (rise > ur.value ? 0.4 : 1.2)));
    // Bounds of everything touched lately: they open at once and close over the life of the wake.
    const lo = WAKE_UNIFORMS.uWakeMin.value, hi = WAKE_UNIFORMS.uWakeMax.value, z = this.fresh ? 1 : 1 - Math.exp(-dt / 14); let R = 0, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const s of this.seg) { R = Math.max(R, s.w); x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y); z0 = Math.min(z0, s.z); z1 = Math.max(z1, s.z); } R = (R * 1.1 + 7) * 6;
    lo.set(Math.min(x0 - R, lo.x + (x0 - R - lo.x) * z), y0 - R, Math.min(z0 - R, lo.z + (z0 - R - lo.z) * z), 0); hi.set(Math.max(x1 + R, hi.x + (x1 + R - hi.x) * z), Math.max(y1 + R, hi.y + (y1 + R - hi.y) * z), Math.max(z1 + R, hi.z + (z1 + R - hi.z) * z), 0);
    for (const c of this.cross) if (c.on > 0.06) { const q = c.p.w * (c.live ? 6.5 : 4.5 + 2 * c.on); lo.x = Math.min(lo.x, c.p.x - q); hi.x = Math.max(hi.x, c.p.x + q); lo.z = Math.min(lo.z, c.p.y - q); hi.z = Math.max(hi.z, c.p.y + q); hi.y = Math.max(hi.y, c.p.z + 170); }
    // The window trails a little behind the body so the closing wake stays inside it.
    const v = this.vel[8], hx = mx - v.x * 4 - G * CELL / 2, hz = mz - v.z * 4 - G * CELL / 2, ox = Math.round(hx / CELL) * CELL, oz = Math.round(hz / CELL) * CELL;
    this.shift.set((ox - this.org.x) / CELL, (oz - this.org.y) / CELL); this.org.set(ox, oz);
    const u = this.m.uniforms, t = this.mt.uniforms, old = this.i; this.i ^= 1; u.tOld.value = this.rt[old].texture; u.uDt.value = dt; u.uFresh.value = this.fresh ? 1 : 0; draw(r, this.m, this.rt[this.i]);
    WAKE_UNIFORMS.uWakeBox.value.set(ox, oz, 0, 0);
    if (this.fresh) this.last.copy(f.pos); const tx = Math.round((f.pos.x - FN * FM / 2) / FM) * FM, tz = Math.round((f.pos.z - FN * FM / 2) / FM) * FM, T = WAKE_UNIFORMS.uTrail.value;
    t.uShift.value.set((tx - T.x) / FM, (tz - T.y) / FM); t.uOrg.value.set(tx, tz); const over = f.pos.y - this.ctx.env.cloudHeight(f.pos.x, f.pos.z), press = Math.min(1, Math.max(0, 1 - (over - 14) / 30));
    this.pressed = this.fresh ? press : Math.max(press, this.pressed * Math.exp(-dt / 3.2)); T.set(tx, tz, this.pressed > 0.01 ? 1 : 0, 0);   // no trail anywhere: nobody need look for one
    t.uA.value.set(this.last.x, this.last.y, this.last.z, 0); t.uB.value.set(f.pos.x, f.pos.y, f.pos.z, press); this.last.copy(f.pos);
    t.tOld.value = this.trail[old].texture; t.uDt.value = dt; t.uFresh.value = this.fresh ? 1 : 0; draw(r, this.mt, this.trail[this.i]);
    const B = WAKE_UNIFORMS, C = { x: mx, y: my, z: mz }; B.uBody.value.set(B.uSunX.value.dot(C), B.uSunY.value.dot(C), U.uSunDir.value.dot(C), 0);
    r.setRenderTarget(this.body); r.clear(); r.render(this.bs, this.cam); r.setRenderTarget(null);
    this.fresh = false; this.publish();
  }
}
