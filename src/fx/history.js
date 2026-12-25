// Where the body has been. Water leaves a moving animal, so every drop must start where the skin was when the drop was born.
// The pose is written down HZ times a second into a ring of rows; shaders look the past up and work the fall out in closed form.
// Nothing is simulated step by step, so there is nothing to upload but one small row, and reset() leaves nothing behind.
import * as THREE from 'three';
import { SPINE_N } from '../core/shared.js';
import { FINS as KIND, FIN_NODES } from '../creature/motion.js';

export const HZ = 20, ROWS = 256, FINS = 6, FIN_PTS = 8, W = SPINE_N * 3 + 2 + FINS * FIN_PTS * 2;   // rows cover 12.8 s
const N = SPINE_N, C = W * 4, COL_V = N * 2, COL_X = N * 3, COL_F = COL_X + 2, UNDER = -1;
const CHORD = [60 * 0.70, 36 * 0.72, 96 * 0.55];   // metres from the spar to the trailing edge at the root, by kind
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);

export class History {
  constructor(ctx) {
    this.ctx = ctx; this.data = new Float32Array(C * ROWS); this.now = new Float32Array(C); this.old = new Float32Array(C); this.row = new Float32Array(C);
    this.tex = new THREE.DataTexture(this.data, W, ROWS, THREE.RGBAFormat, THREE.FloatType); this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; this.tex.needsUpdate = true; this.whole = false; this.tex.onUpdate = () => { this.whole = false; };
    this.uniforms = { uHist: { value: this.tex }, uNow: { value: 0 }, uSince: { value: 0 }, uBegan: { value: new THREE.Vector2(1e6, 1e6) } }; this.dry = new Float32Array(N); this.top = new Float32Array(N);
    this.fin = new Float32Array(FINS * FIN_PTS * 3); this.finDry = new Float32Array(FINS * FIN_PTS); this.cross = [{}, {}]; this.reset();
  }
  reset() {
    this.t = -1; this.k = -1; this.dry.fill(UNDER); this.finDry.fill(UNDER); this.fresh = true; this.uniforms.uNow.value = 0; this.uniforms.uSince.value = 0; this.top.fill(0);
    for (const c of this.cross) { c.s = 0; c.on = 0; c.y = 0; c.speed = 0; c.last = -100; } this.uniforms.uBegan.value.set(1e6, 1e6);
  }
  // Copies the pose into one flat row: position + seconds since surfacing, up + body scale, velocity + height of the cloud top.
  snapshot(out, dt) {
    const d = this.ctx.creature.spine.data, r = N * 4;
    for (let i = 0; i < N; i++) {
      const a = i * 4, y = d[a + 1], under = y < this.top[i]; let q = this.dry[i]; q = under ? Math.max(UNDER, Math.min(q, 0) - dt) : q < 0 ? Math.min(q + dt * 4, 0.001) : q + dt; this.dry[i] = q;
      out[a] = d[a]; out[a + 1] = y; out[a + 2] = d[a + 2]; out[a + 3] = q;
      out[r + a] = d[2 * r + a]; out[r + a + 1] = d[2 * r + a + 1]; out[r + a + 2] = d[2 * r + a + 2]; out[r + a + 3] = d[a + 3];
      out[2 * r + a] = d[3 * r + a]; out[2 * r + a + 1] = d[3 * r + a + 1]; out[2 * r + a + 2] = d[3 * r + a + 2]; out[2 * r + a + 3] = this.top[i];
    }
    // Where the body goes through the cloud top: on the way up (0) and on the way back down (1).
    for (let w = 0; w < 2; w++) {
      const c = this.cross[w]; let hit = -1;
      for (let i = 0; i < N - 1 && hit < 0; i++) { const a = d[i * 4 + 1] - this.top[i], b = d[i * 4 + 5] - this.top[i + 1], v = d[3 * r + i * 4 + 1]; if (w ? a <= 0 && b > 0 && v < -4 : a > 0 && b <= 0 && v > 4) hit = i + a / (a - b); }
      let want = hit < 0 ? 0 : 1; const first = want && this.ctx.time - c.last > 3; if (want) { c.last = this.ctx.time; c.s = hit / (N - 1); const i = Math.min(Math.round(hit), N - 1); c.y = this.top[i]; c.speed = Math.hypot(d[3 * r + i * 4], d[3 * r + i * 4 + 1], d[3 * r + i * 4 + 2]); want = clamp((c.y + 170) / 80, 0, 1); }   // no splash in a gap where the cloud lies far below
      c.on += (want - c.on) * Math.min(1, dt * 9); const o = (COL_X + w) * 4; out[o] = c.s; out[o + 1] = c.on; out[o + 2] = c.y; out[o + 3] = c.speed;
      if (first) { const a = this.old; a[o] = c.s; a[o + 1] = 0; a[o + 2] = c.y; a[o + 3] = c.speed; this.uniforms.uBegan.value.setComponent(w, this.ctx.time); }
    }
    // Trailing edges of the fins, from the joints and chord directions the creature draws them with (as in flight/fins.js).
    const M = this.ctx.creature.motion, E = M?.extra, k = this.fresh || dt <= 0 ? 0 : 1 / dt, p = this.fin;
    for (let f = 0; f < FINS; f++) for (let j = 0; j < FIN_PTS; j++) {
      const n = f * FIN_PTS + j, o = (COL_F + n * 2) * 4; if (!E) { out[o + 3] = UNDER; continue; }
      const kind = f >> 1, u = 0.04 + 0.95 * j / (FIN_PTS - 1), v = u * (FIN_NODES - 1), i = Math.min(Math.floor(v), FIN_NODES - 2), g = v - i, A = ((2 + f * 2) * M.W + i) * 4, C0 = A + M.W * 4, back = CHORD[kind] * Math.pow(1 - u * u, 0.75);
      const x = E[A] + (E[A + 4] - E[A]) * g + (E[C0] + (E[C0 + 4] - E[C0]) * g) * back, y = E[A + 1] + (E[A + 5] - E[A + 1]) * g + (E[C0 + 1] + (E[C0 + 5] - E[C0 + 1]) * g) * back, z = E[A + 2] + (E[A + 6] - E[A + 2]) * g + (E[C0 + 2] + (E[C0 + 6] - E[C0 + 2]) * g) * back;
      let q = this.finDry[n]; q = y < this.top[Math.round(N * KIND[kind].s)] ? UNDER : q < 0 ? 0.001 : q + dt; this.finDry[n] = q;
      out[o] = x; out[o + 1] = y; out[o + 2] = z; out[o + 3] = q; out[o + 4] = (x - p[n * 3]) * k; out[o + 5] = (y - p[n * 3 + 1]) * k; out[o + 6] = (z - p[n * 3 + 2]) * k; out[o + 7] = 0; p[n * 3] = x; p[n * 3 + 1] = y; p[n * 3 + 2] = z;
    }
  }
  tops(dt) { // cloud tops under the body, read at every eighth sample
    const env = this.ctx.env, d = this.ctx.creature.spine.data, k = 1 - Math.pow(0.65, dt * 60); let last = 0;
    for (let i = 0; i < N; i += 8) { const y = d[i * 4 + 1]; let h = this.top[i]; if (Math.abs(y) < 320) h = clamp(env.cloudHeight(d[i * 4], d[i * 4 + 2]), -200, 140); h = this.fresh ? h : this.top[i] + (h - this.top[i]) * k; if (i) for (let j = i - 7; j < i; j++) this.top[j] = last + (h - last) * (j - i + 8) / 8; this.top[i] = last = h; }
    for (let i = N - 7; i < N; i++) this.top[i] = last;
  }
  // While no water is drawn three uploads nothing and the rows would pile up into one large upload at the very moment the leap begins.
  // So past a few they are sent by hand. Without a renderer (tests) the whole texture is marked instead.
  put(k, src) { const o = (((k % ROWS) + ROWS) % ROWS) * C, tex = this.tex; this.data.set(src, o); tex.needsUpdate = true; if (this.whole) return; tex.addUpdateRange(o, C); if (tex.updateRanges.length > 8 && this.ctx.renderer) this.ctx.renderer.initTexture(tex); else if (tex.updateRanges.length > 8) { tex.clearUpdateRanges(); this.whole = true; } }
  update(dt) {
    const t = this.ctx.time, h = 1 / HZ; if (this.t >= 0 && t < this.t) this.reset();
    this.tops(dt); const a = this.old, b = this.now; if (!this.fresh) a.set(b); this.snapshot(b, this.fresh ? 0 : dt);
    if (this.fresh) { this.fresh = false; this.t = t; this.k = Math.floor(t * HZ); this.uniforms.uSince.value = t; this.put(this.k, b); }
    // Finished rows lie between the last pose and this one.
    for (let k = this.k + 1; k * h <= t; k++) { const f = clamp((k * h - this.t) / Math.max(t - this.t, 1e-6), 0, 1), r = this.row; for (let i = 0; i < C; i++) r[i] = a[i] + (b[i] - a[i]) * f; this.put(k, r); this.k = k; }
    // The row still to come is the present pose carried on, so that births right now are exact.
    const ahead = (this.k + 1) * h - t, r = this.row; r.set(b); for (let i = 0; i < N; i++) { const p = i * 4, v = COL_V * 4 + p; r[p] += b[v] * ahead; r[p + 1] += b[v + 1] * ahead; r[p + 2] += b[v + 2] * ahead; }
    for (let i = COL_F * 4; i < C; i += 8) { r[i] += b[i + 4] * ahead; r[i + 1] += b[i + 5] * ahead; r[i + 2] += b[i + 6] * ahead; } this.put(this.k + 1, r);
    this.t = t; this.uniforms.uNow.value = t;
  }
  // The same lookup on the CPU: centre line position, velocity and dryness at body place s, time tb.
  at(s, tb, o) {
    const f = clamp(s, 0, 1) * (N - 1), i = Math.min(Math.floor(f), N - 2), g = f - i, q = tb * HZ, r0 = Math.floor(q), e = q - r0, d = this.data, A = (((r0 % ROWS) + ROWS) % ROWS) * C + i * 4, B = ((((r0 + 1) % ROWS) + ROWS) % ROWS) * C + i * 4, a = (1 - g) * (1 - e), b = g * (1 - e), c = (1 - g) * e, h = g * e;
    for (let k = 0; k < 8; k++) { const x = k < 4 ? k : COL_V * 4 + k - 4; o[k] = d[A + x] * a + d[A + x + 4] * b + d[B + x] * c + d[B + x + 4] * h; } return o;
  }
}
export const GLSL_HISTORY = /* glsl */`
uniform highp sampler2D uHist; uniform float uNow, uSince; uniform vec2 uBegan;
struct Birth { vec3 pos, tan, up, right, vel; float dry, top, scale; };
vec4 hx(int c, ivec2 y, float e) { return mix(texelFetch(uHist, ivec2(c, y.x), 0), texelFetch(uHist, ivec2(c, y.y), 0), e); }
ivec2 hrow(float tb, out float e) { float q = tb * ${HZ.toFixed(1)}, r = floor(q); e = q - r; int a = int(r) % ${ROWS}; return ivec2(a, (a + 1) % ${ROWS}); }
Birth birthAt(float s, float tb) {
  float e; ivec2 y = hrow(max(tb, uSince), e); float f = clamp(s, 0.0, 1.0) * ${(N - 1).toFixed(1)}; int i = int(min(floor(f), ${(N - 2).toFixed(1)})); f -= float(i);
  vec4 a = hx(i, y, e), b = hx(i + 1, y, e), u = mix(hx(i + ${N}, y, e), hx(i + ${N + 1}, y, e), f), v = mix(hx(i + ${COL_V}, y, e), hx(i + ${COL_V + 1}, y, e), f), p = mix(a, b, f);
  Birth o; o.pos = p.xyz; o.dry = tb < uSince ? -1.0 : p.w; o.tan = normalize(a.xyz - b.xyz); o.up = normalize(u.xyz - o.tan * dot(u.xyz, o.tan)); o.right = cross(o.tan, o.up); o.scale = u.w; o.vel = v.xyz; o.top = v.w; return o;
}
// Crossing of the cloud top: x place on the body, y strength, z height, w speed. Before it began: as at its beginning, but without strength,
// so that a jet thins out towards its tip instead of folding back to the ground.
float began(int which) { return which == 0 ? uBegan.x : uBegan.y; }
vec4 crossAt(int which, float tb) { float e, t0 = began(which); ivec2 y = hrow(max(tb, max(uSince, t0 + 0.06)), e); vec4 x = hx(${COL_X} + which, y, e); x.y *= smoothstep(t0, t0 + 0.45, tb); return x; }
// The same dryness as birthAt gives, for a fraction of its cost.
float dryBetween(float s, float tb) { if (tb < uSince) return -1.0; float e; ivec2 y = hrow(tb, e); float f = clamp(s, 0.0, 1.0) * ${(N - 1).toFixed(1)}; int i = int(min(floor(f), ${(N - 2).toFixed(1)})); return mix(hx(i, y, e).w, hx(i + 1, y, e).w, f - float(i)); }
float dryAt(float s, float tb) { float e; ivec2 y = hrow(max(tb, uSince), e); return tb < uSince ? -1.0 : hx(int(clamp(s, 0.0, 1.0) * ${(N - 1).toFixed(1)}), y, e).w; }
vec4 finAt(float fin, float u, float tb, out vec3 vel) { float e; ivec2 y = hrow(max(tb, uSince), e); float f = clamp(u, 0.0, 0.999) * ${(FIN_PTS - 1).toFixed(1)}; int j = int(f), c = ${COL_F} + (int(fin) * ${FIN_PTS} + j) * 2; f -= float(j); vel = mix(hx(c + 1, y, e), hx(c + 3, y, e), f).xyz; vec4 p = mix(hx(c, y, e), hx(c + 2, y, e), f); if (tb < uSince) p.w = -1.0; return p; }
// How hard it pours, by seconds since that part came out of the cloud.
float pour(float dry) { return smoothstep(0.0, 0.30, dry) * (0.90 * exp(-dry / 5.5) + 0.20 * exp(-dry / 18.0)); }
// Way travelled after a seconds with drag k, from velocity v0. Heavy water keeps its forward speed longer than its fall would
// suggest (it drags the air along), so the drag along the flight is a share h of k. That keeps falls hanging under the animal.
const vec3 AIR = vec3(1.6, 0.0, -0.9);
vec3 fell(vec3 v0, float k, float h, float a, out vec3 v) { vec3 q = vec3(k * h, k, k * h), end = AIR + vec3(0.0, -9.81 / k, 0.0), x = exp(-q * a); v = end + (v0 - end) * x; return end * a + (v0 - end) * (1.0 - x) / q; }
`;
