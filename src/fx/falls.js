// The long falls of the leap: curtains from belly and jaw, sheets off the trailing edges of fins and flukes, running until the tail is gone.
// Sheets and threads only, no beads. Each ribbon lies through all the water that left one place on the animal, one moment after another, so it
// hangs and trails as falling water does. Its pattern belongs to the water (place and moment of birth): nothing swims or twinkles between frames.
// The body's past comes from history.js. Where the fins were is written down here, in a ring of rows of its own that keeps step with it.
import * as THREE from 'three';
import { SPINE_N } from '../core/shared.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { FINS as KIND, FIN_NODES } from '../creature/motion.js';
import { HZ, ROWS, GLSL_HISTORY } from './history.js';
import { GLSL_COVER } from './cover.js';
import { GLSL_WATER, BODY, PREMUL } from './light.js';
import { GLSL_GRAIN } from './bake.js';

const FIN_N = 6, PTS = 8, FW = FIN_N * PTS * 2, FC = FW * 4, PARTS = 32, UNDER = -1, N = SPINE_N, LONGEST = 9;
const CHORD = [60 * 0.70, 36 * 0.72, 96 * 0.55];   // metres from the spar to the trailing edge at the root: pectorals, pelvics, flukes
const HEAD = 0.13, JAW = 1.95;                      // the head ends here; on it water leaves only below this angle, under the mouth line and the eye
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);

const VERT = '#define BALLS 4\n' + GLSL_LIGHT + GLSL_WATER + GLSL_HISTORY + GLSL_COVER + /* glsl */`
attribute vec4 aA, aB, aC;       // aA: place on the body (s, angle) or on a fin (number, way along its edge); 0 body, 2 fin; way along the ribbon 0..1.  aB: skin right, up, tangent; side, 1 thread or 2 veil.  aC: normal right, up; own number; life
uniform sampler2D tFall; uniform highp sampler2D tFin; uniform float uAgo[${PARTS}], uSide[${PARTS}], uFinAgo[${FIN_N}]; uniform vec2 uRes, uPix;
varying vec4 vCol, vT, vW, vC; varying vec3 vD;
float puff(vec2 q, float l) { return clamp(0.5 + 2.4 * (textureLod(tFall, q, l).a - 0.5), 0.0, 1.0); }
vec4 fx2(int c, ivec2 y, float e) { return mix(texelFetch(tFin, ivec2(c, y.x), 0), texelFetch(tFin, ivec2(c, y.y), 0), e); }
// A point on a fin's trailing edge as it was: p place and seconds in the air, v speed and the cloud top below it.
void finPast(float fin, float u, float tb, out vec4 p, out vec4 v) { float e; ivec2 y = hrow(max(tb, uSince), e); float f = clamp(u, 0.0, 0.999) * ${(PTS - 1).toFixed(1)}; int j = int(f), c = (int(fin) * ${PTS} + j) * 2; f -= float(j); p = mix(fx2(c, y, e), fx2(c + 2, y, e), f); v = mix(fx2(c + 1, y, e), fx2(c + 3, y, e), f); if (tb < uSince) p.w = -1.0; }
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vT = vW = vC = vec4(0.0); vD = vec3(0.0);
  float u = aA.w, sd = aC.z, life = aC.w, veil = abs(aB.w) - 1.0; bool fin = aA.z > 1.0; int part = int(clamp(aA.x * 32.6, 0.0, ${(PARTS - 1).toFixed(1)}));
  // A ribbon whose place has been under the cloud for longer than its water lives has nothing to show: all its corners leave here together.
  if ((fin ? uFinAgo[int(aA.x)] : uAgo[part]) > life + 0.3) return;
  float age = life * pow(u, 1.4), tb = uNow - age; vec2 at = aA.xy, nrm = aC.xy; vec3 off = aB.xyz;
  if (!fin && fract(sd * 37.0) < 0.75 && uSide[part] * off.x < 0.0) { off.x = -off.x; nrm.x = -nrm.x; at.y = -at.y; }   // most of what falls on the far side nobody would see: let it fall on this side
  vec3 p0, vel, out_ = vec3(0.0), tan_ = vec3(0.0); float dry, top;
  if (fin) { vec4 fp, fv; finPast(at.x, at.y, tb, fp, fv); p0 = fp.xyz; dry = fp.w; vel = fv.xyz; top = fv.w; }
  else { Birth b = birthAt(at.x, tb); out_ = b.right * nrm.x + b.up * nrm.y; tan_ = b.tan; p0 = b.pos + (b.right * off.x + b.up * off.y) * b.scale + b.tan * off.z; vel = b.vel; dry = b.dry; top = b.top; }
  // Gusts: the same for neighbours, so a curtain stays a curtain. g drag, f push outward, m how much.
  vec2 q = fin ? vec2(at.y * 1.3 + at.x * 0.37, tb * 0.11) : vec2(at.x * 4.7, tb * 0.085); float g = puff(q, 5.0), f = puff(q * 1.7 + 0.37, 5.0), m = puff(q * 1.31 + vec2(0.11, 0.05) * tb * 0.3 + 0.71, 4.5);
  float a = fract(sd * 57.31), b = fract(sd * 91.7), c = fract(sd * 173.3), k = fin ? mix(0.42, 0.80, g) * (0.9 + 0.3 * a) : mix(0.17, 0.36, g) * (0.92 + 0.25 * a) * (1.0 + 0.35 * veil);
  // The body goes on pouring through the whole leap, ever thinner. A fin sheds what it carried in a few seconds, and most where it is swung fastest.
  float amount = fin ? smoothstep(0.0, 0.3, dry) * (0.25 + 0.75 * exp(-dry / 7.0)) * smoothstep(0.15, 0.6, g) * smoothstep(8.0, 45.0, length(vel))
                     : smoothstep(0.0, 0.35, dry) * (0.62 * exp(-dry / 6.5) + 0.42 * exp(-dry / 28.0)) * (0.25 + 0.75 * smoothstep(0.24, 0.72, m));
  // Off the body the water keeps the body's speed and is pushed outward. Off a trailing edge it is left behind: it hangs where the fin went, and sinks.
  vec3 v0 = (fin ? vel * (0.22 + 0.2 * b) : vel * 0.97 + out_ * (1.0 + 6.0 * f + 5.0 * b * b * b) + tan_ * (g - 0.5) * 6.0) + (vec3(a, b, c) - 0.5) * 1.2, v;
  vec3 p = p0 + fell(v0, k, fin ? 1.0 : 0.45, age, v) + (vec3(g, m, f) - 0.5) * pow(age, 1.25) * vec3(3.4, 1.4, 3.4), way = v - vel + out_ * 0.5;   // way: along the ribbon, from younger to older water
  // A body that dives faster than water falls leaves its water above it. Long straight rays would stand over it like searchlights: only tufts stay.
  if (!fin) amount *= mix(1.0, exp(-age * 1.3), smoothstep(-2.0, 14.0, way.y));
  float d = distance(p, uCamPos), px = 1.0 / (d * uPix.x), foot = smoothstep(top + 70.0, top + 12.0, p.y); vec4 e = projectionMatrix * viewMatrix * vec4(p, 1.0), n = projectionMatrix * viewMatrix * vec4(p + way * 0.05, 1.0);
  vec2 dir = (n.xy / max(n.w, 1.0) - e.xy / max(e.w, 1.0)) * uRes; float run = length(dir) * 10.0; dir = run > 1e-2 ? normalize(dir) : vec2(0.0, 1.0);   // run: pixels that a second of water takes up
  // A thread is as thin as the eye can still part, from any distance. A veil is as wide as its water has spread, and spreads once more where it meets the deck.
  float born = fin ? 5.0 + 6.0 * c * c : 2.0 + 5.0 * c * c, grown = (born + (0.8 + 1.9 * b) * age) * (1.0 + 1.3 * foot), thread = (0.34 + 0.55 * c * c * c) * pow(500.0 / clamp(d, 80.0, 1500.0), 0.3) * uRes.y / 1080.0, wide = mix(thread, grown * px, veil), half_ = max(wide, mix(0.55, 2.0, veil)), x = sign(aB.w);
  amount = clamp(amount * 1.6 - 0.5 * a, 0.0, 1.0) * smoothstep(top - 40.0, top + 5.0, p.y) * min(wide / half_, 1.0) * smoothstep(0.0, 0.15 + 0.35 * veil, age) * smoothstep(1.0, 0.4, u);
  // Close to the eye threads would cross the picture as hairs on the lens and veils as panes: both give way there. Seen end on, a veil would be a blot.
  amount *= veil < 0.5 ? smoothstep(60.0, 180.0, d) * exp(-age * (0.10 + 0.4 * a)) * 0.62 : smoothstep(110.0, 380.0, d) * smoothstep(0.35, 1.7, run / half_) * 0.85 * mix(pow(born / grown, 0.5), 1.0, foot) * mix(1.0, 0.6, smoothstep(0.5, 4.0, age) * (1.0 - foot));
  Lit s = lightWater(p, mix(1.1, 0.8, veil)); vCol = vec4((s.sun * mix(1.15, 0.80, veil) + s.amb * 1.1) * s.thru + s.haze, amount); vC = before(p); vD = vec3(d, x * grown, foot);
  half_ += 1.0; vT = vec4(x * half_, half_, tb, age); vW = vec4(sd * 11.7, x * born / 96.0, veil, sd); e.xy += vec2(-dir.y, dir.x) * x * half_ * 2.0 / uRes * e.w; gl_Position = e;
}`;
const FRAG = GLSL_COVER + GLSL_GRAIN + /* glsl */`
uniform sampler2D tFall; uniform vec2 uPix; varying vec4 vCol, vT, vW, vC; varying vec3 vD;
void main() {
  if (vCol.a < 0.008) discard; float a, age = vT.w; vec2 q = vec2(vW.x, vT.z * 0.33);
  if (vW.z < 0.5) { float g = texture(tFall, q).g + 0.6 * texture(tFall, vec2(q.x * 3.0 + 0.4, q.y * 2.7)).g, tear = 0.30 + 0.42 * smoothstep(0.0, 2.6, age); a = smoothstep(tear, tear + 0.40, g) * (1.0 - smoothstep(vT.y - 1.55, vT.y - 0.45, abs(vT.x))); }   // a thread tears into dashes as it ages
  else {
    // A veil from far off: mist where the sheet has gone, streaks where it still holds. From near by the same water shows what it is made of: threads at the skin, then
    // drops, a few pixels wide from any distance (the grain of bake.js, laid on the water by its place and the moment it left).
    vec4 s = texture(tFall, q + vec2(vW.y, 0.0)), t = texture(tFall, vec2(q.x * 1.7 + vW.y * 2.6, q.y * 2.1)); float x = vT.x / vT.y + (t.a - 0.5) * 0.7, edge = max(1.0 - x * x, 0.0), old = smoothstep(0.3, 4.0, age), d = vD.x;
    float line = smoothstep(0.10, 0.85, s.g * 0.7 + t.g * 0.6), mist = smoothstep(0.30 + 0.12 * old, 0.72, s.a * 0.55 + t.a * 0.45), o = log2(max(d * uPix.x * 400.0, 4.0) / 100.0), wet = sqrt(min(vCol.a * (1.6 + 1.4 * vD.z), 1.0));
    vec3 g = grain(vec2((vD.y + vW.w * 1000.0) / 100.0, (vT.z + vW.w * 26.0) / 2.6) / exp2(floor(o)), fract(o)); float near = smoothstep(900.0, 250.0, d);
    float hard = max(smoothstep(0.78 - 0.26 * wet, 0.92 - 0.20 * wet, g.r) * smoothstep(0.85, 0.15, age) * (0.35 + 0.9 * g.g), smoothstep(0.98 - 0.72 * wet, 1.16 - 0.72 * wet, g.b) * mix(0.5, 1.0, old));
    a = edge * edge * ((mist * (0.22 + 0.30 * old) + line * mix(1.0, 0.35, old) * (0.4 + 0.6 * mist)) * mix(1.0, 0.55, near) + hard * edge * (0.35 + 0.65 * mist) * 1.3) * (1.0 + 2.2 * vD.z);
  }
  a *= vCol.a; if (a < 0.004) discard; a *= cover(vC); if (vW.z > 0.5) { float solid, touch = contact(vC, 8.0, solid); a *= touch * mix(1.0, 0.45, solid); }   // before the hide a veil stays thin, or the animal would look like glass
  if (a < 0.004) discard; gl_FragColor = vec4(vCol.rgb * a, a);
}`;

export class Falls {
  constructor(ctx, skin, flow, tex, hist, rnd, shared, cover) {
    this.ctx = ctx; this.hist = hist; this.data = new Float32Array(FC * ROWS); this.now = new Float32Array(FC); this.old = new Float32Array(FC); this.row = new Float32Array(FC); this.dry = new Float32Array(FIN_N * PTS); this.at = new Float32Array(FIN_N * PTS * 3);
    this.tex = new THREE.DataTexture(this.data, FW, ROWS, THREE.RGBAFormat, THREE.FloatType); this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; this.tex.needsUpdate = true; this.whole = false; this.tex.onUpdate = () => { this.whole = false; };
    this.u = { tFin: { value: this.tex }, uAgo: { value: new Float32Array(PARTS) }, uSide: { value: new Float32Array(PARTS) }, uFinAgo: { value: new Float32Array(FIN_N) } };
    const K = ctx.quality === 'low' ? 0.3 : ctx.quality === 'medium' ? 0.6 : 1, A = [], B = [], C = [], I = [], side = () => rnd() < 0.5 ? -1 : 1, some = (a, b) => a + (b - a) * rnd();
    const add = (at, kind, off, nrm, life, veil) => { const rows = veil ? 10 : 8, sd = rnd(), o = A.length / 4; for (let j = 0; j <= rows; j++) for (const e of [-1, 1]) { A.push(at[0], at[1], kind, j / rows); B.push(off[0], off[1], off[2], e * (veil ? 2 : 1)); C.push(nrm[0], nrm[1], sd, life); } for (let j = 0; j < rows; j++) { const p = o + j * 2; I.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); } };
    const body = (s, th, life, veil) => { const p = skin.at(s, th); add([s, th], 0, [p[0], p[1], p[2]], [p[3], p[4]], life, veil); }, O = [0, 0, 0];
    // The falls: some forty places on the lower flanks where most of the water runs together, few of them strong. On the head a third as many, and only under the mouth line.
    const F = Array.from({ length: 44 }, (_, i) => [0.03 + 0.90 * (i + 0.8 * rnd()) / 44, side() * (1.75 + 1.3 * rnd()), 0.25 + rnd() ** 2]), sum = F.reduce((n, f) => n + f[2], 0), w = () => rnd() + rnd() + rnd() - 1.5;
    const fall = () => { for (;;) { let x = rnd() * sum, i = 0; while (i < 43 && (x -= F[i][2]) > 0) i++; const f = F[i], s = clamp(f[0] + w() * (0.006 + 0.006 * f[2]), 0.01, 0.96); let th = f[1] + w() * 0.32; if (s < HEAD) { if (rnd() > 0.34) continue; th = Math.sign(th) * Math.max(Math.abs(th), JAW); } return [s, th]; } };
    const wide = () => { for (;;) { const s = HEAD + (0.95 - HEAD) * rnd() ** 1.1, th = side() * (0.9 + 2.24 * Math.sqrt(rnd())); if (rnd() < Math.max(flow(s, th), 0.3)) return [s, th]; } };
    const edge = () => { const r = rnd(), f = (r < 0.55 ? 4 : r < 0.90 ? 0 : 2) + (rnd() < 0.5 ? 1 : 0); return [f, Math.sqrt(rnd()) * 0.98]; };   // flukes most, then the great fins
    for (const veil of [true, false]) {   // veils first: threads lie over them
      const n = c => Math.round(c * K);
      for (let i = n(veil ? 150 : 240); i > 0; i--) body(...fall(), veil ? some(5, 9) : 2.5 + 6.5 * rnd() ** 1.5, veil);
      for (let i = n(veil ? 30 : 40); i > 0; i--) body(...wide(), some(3.5, 7.5), veil);
      for (let i = n(veil ? 8 : 45); i > 0; i--) body(0.015 + 0.105 * rnd(), side() * (veil ? some(2.6, Math.PI) : some(JAW, 2.35)), veil ? some(4, 7) : some(3, 6), veil);   // throat and jaw line
      for (let i = n(veil ? 36 : 60); i > 0; i--) { const e = edge(); add(e, 2, O, O, e[0] > 3.5 ? some(5, 8) : some(3, 5), veil); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(A.length / 4 * 3), 3)); for (const [n, a] of [['aA', A], ['aB', B], ['aC', C]]) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(a), 4)); g.setIndex(I);
    const m = this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...PREMUL, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...hist.uniforms, ...cover.u, ...this.u, uPix: shared.uPix, uRes: ctx.U.uRes, tFall: { value: tex.fall }, tGrain: { value: tex.grain } }, vertexShader: VERT, fragmentShader: FRAG }));
    m.frustumCulled = false; m.renderOrder = 21.5; this.meshes = [m];   // below 22.5, where the glider's thin bars are drawn
    // Which side of each stretch of the body the eye is on, for the camera that really draws (it may be placed after update()).
    m.onBeforeRender = (r, sc, camera) => {
      const d = ctx.creature.spine.data, e = camera.matrixWorld.elements, S = this.u.uSide.value;
      for (let i = 0; i < PARTS; i++) { const o = Math.min(Math.floor((i + 0.5) / 32.6 * (N - 1)), N - 2) * 4, q = N * 8 + o, tx = d[o] - d[o + 4], ty = d[o + 1] - d[o + 5], tz = d[o + 2] - d[o + 6]; S[i] = (e[12] - d[o]) * (ty * d[q + 2] - tz * d[q + 1]) + (e[13] - d[o + 1]) * (tz * d[q] - tx * d[q + 2]) + (e[14] - d[o + 2]) * (tx * d[q + 1] - ty * d[q]) < 0 ? -1 : 1; }
      m.material.uniformsNeedUpdate = true;
    };
    this.reset();
  }
  reset() { this.t = -1; this.k = -1; this.fresh = true; this.dry.fill(UNDER); this.u.uAgo.value.fill(100); this.u.uFinAgo.value.fill(100); this.u.uSide.value.fill(1); }
  // Trailing edges of the fins, from the joints and chord directions the creature draws them with: place and seconds in the air, speed and the cloud top below.
  snapshot(out, dt) {
    const M = this.ctx.creature.motion, E = M && M.extra, top = this.hist.top, k = dt > 0 ? 1 / dt : 0, p = this.at;
    for (let f = 0; f < FIN_N; f++) for (let j = 0; j < PTS; j++) {
      const n = f * PTS + j, o = n * 8; if (!E) { out[o + 3] = UNDER; continue; }
      const kind = f >> 1, u = 0.04 + 0.95 * j / (PTS - 1), v = u * (FIN_NODES - 1), i = Math.min(Math.floor(v), FIN_NODES - 2), g = v - i, a = ((2 + f * 2) * M.W + i) * 4, c = a + M.W * 4, back = CHORD[kind] * Math.pow(1 - u * u, 0.75), h = top[Math.round(N * KIND[kind].s)];
      const x = E[a] + (E[a + 4] - E[a]) * g + (E[c] + (E[c + 4] - E[c]) * g) * back, y = E[a + 1] + (E[a + 5] - E[a + 1]) * g + (E[c + 1] + (E[c + 5] - E[c + 1]) * g) * back, z = E[a + 2] + (E[a + 6] - E[a + 2]) * g + (E[c + 2] + (E[c + 6] - E[c + 2]) * g) * back;
      let q = this.dry[n]; q = y < h ? UNDER : q < 0 ? 0.001 : q + dt; this.dry[n] = q;
      out[o] = x; out[o + 1] = y; out[o + 2] = z; out[o + 3] = q; out[o + 4] = (x - p[n * 3]) * k; out[o + 5] = (y - p[n * 3 + 1]) * k; out[o + 6] = (z - p[n * 3 + 2]) * k; out[o + 7] = h; p[n * 3] = x; p[n * 3 + 1] = y; p[n * 3 + 2] = z;
    }
  }
  // As in history.js: while nothing is drawn three uploads nothing, so past a few rows they are sent by hand.
  put(k, src) { const o = (((k % ROWS) + ROWS) % ROWS) * FC, tex = this.tex; this.data.set(src, o); tex.needsUpdate = true; if (this.whole) return; tex.addUpdateRange(o, FC); if (tex.updateRanges.length > 8 && this.ctx.renderer) this.ctx.renderer.initTexture(tex); else if (tex.updateRanges.length > 8) { tex.clearUpdateRanges(); this.whole = true; } }
  // Call once a frame, after the history has been brought up to date.
  update(dt) {
    const t = this.ctx.time, h = 1 / HZ; if (this.t >= 0 && t < this.t) this.reset();
    // The rows keep step with those of history.js: same moments, the row still to come is the present pose carried on.
    const a = this.old, b = this.now; if (!this.fresh) a.set(b); this.snapshot(b, this.fresh ? 0 : dt);
    if (this.fresh) { this.fresh = false; this.t = t; this.k = Math.floor(t * HZ); this.put(this.k, b); }
    for (let k = this.k + 1; k * h <= t; k++) { const f = clamp((k * h - this.t) / Math.max(t - this.t, 1e-6), 0, 1), r = this.row; for (let i = 0; i < FC; i++) r[i] = a[i] + (b[i] - a[i]) * f; this.put(k, r); this.k = k; }
    const ahead = (this.k + 1) * h - t, r = this.row; r.set(b); for (let i = 0; i < FC; i += 8) { r[i] += b[i + 4] * ahead; r[i + 1] += b[i + 5] * ahead; r[i + 2] += b[i + 6] * ahead; } this.put(this.k + 1, r); this.t = t;
    // How long each stretch of the body and each fin has been under the cloud. Nothing is drawn while none of them has water in the air.
    const dry = this.hist.dry, ago = this.u.uAgo.value, fins = this.u.uFinAgo.value; let least = 100;
    for (let i = 0; i < PARTS; i++) { const j1 = Math.min(N - 1, Math.ceil((i + 1) / 32.6 * (N - 1))); let wet = false; for (let j = Math.floor(i / 32.6 * (N - 1)); j <= j1 && !wet; j++) wet = dry[j] >= 0 && dry[j] < 60; ago[i] = wet ? 0 : Math.min(ago[i] + dt, 100); if (ago[i] < least) least = ago[i]; }
    for (let f = 0; f < FIN_N; f++) { let wet = false; for (let j = 0; j < PTS && !wet; j++) wet = this.dry[f * PTS + j] >= 0; fins[f] = wet ? 0 : Math.min(fins[f] + dt, 100); if (fins[f] < least) least = fins[f]; }
    this.mesh.visible = t < 0.1 || least < LONGEST + 0.5;   // in the first moment it is drawn once, so that all is compiled and uploaded
  }
}
