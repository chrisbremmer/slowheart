// Light inside and between the clouds. Three nested 128 x 128 x 64 boxes follow the camera (3, 12 and 49 km wide), wrapped so nothing is moved.
// Each voxel looks a short way towards the sun and then reuses the stored answer there, so shadows many kilometres long cost four samples.
// r: optical depth to the sun, clouds only (for objects). g: the same with the creature. b: sunlight scattered many times. a: skylight that gets in.
import * as THREE from 'three';
import { Pass, Volume, layersMain } from './gpu.js';
import { VOL, LIGHT_UNIFORMS } from './lighting.js';
import { GLSL_FIELD, FIELD_UNIFORMS, WAKE_SIZE } from './field.js';
import { U } from '../core/shared.js';
const { N, NY, Y0, DY, DX } = VOL;
export const SIGMA = 0.075;
const FRAG = GLSL_FIELD + `
uniform sampler3D tPrev, tNext; uniform vec2 uC, uPC, uNC; uniform float uDX, uNDX, uLay, uHasNext; uniform vec3 uSunDir; uniform sampler2D uBody; uniform float uHyst;
const float N = ${N.toFixed(1)}, Y0 = ${Y0.toFixed(1)}, HY = ${(NY * DY).toFixed(1)}, DY = ${DY.toFixed(1)};
vec4 fetchV(sampler3D t, vec3 p, float dx){ return textureLod(t, vec3(p.xz / (dx * N), (p.y - Y0) / HY), 0.0); }
vec4 prevAt(vec3 p){ if (p.y > Y0 + HY) return vec4(0, 0, 0, 1);
  vec2 a = abs(p.xz - uPC); if (max(a.x, a.y) < uDX * (N * 0.5 - 2.0)) return fetchV(tPrev, p, uDX);
  if (uHasNext > 0.5) { a = abs(p.xz - uNC); if (max(a.x, a.y) < uNDX * (N * 0.5 - 1.0)) return fetchV(tNext, p, uNDX); }
  return vec4(0, 0, 0, 1); }
float dens(vec3 p){ vec4 m = mapAt(p.xz, max(0.0, log2(uDX / 24.0))), wk = uDX < 100.0 ? wakeAt(p.xz) : vec4(0); float amp = ampOf(m) * (1.0 + 0.55 * wk.y), d = baseD(p, m, wk.x); float s = max(12.0, uDX * 0.35);
  if (d < -0.85 * amp - s) return 0.0; d += disp(textureLod(uN1, n1p(p, wk), log2(uDX / 9.0)), amp); return smoothstep(-s, s + 14.0, d) * mix(1.0, 0.55, wk.y); }
float body(vec3 p){ if (uDX > 100.0) return 0.0; vec2 q = (p.xz - uWakeC) / ${WAKE_SIZE.toFixed(1)}; vec2 a = abs(q); if (max(a.x, a.y) > 0.49) return 0.0; vec4 b = textureLod(uBody, q + 0.5, 0.0); return smoothstep(-0.3 * uDX, 0.3 * uDX, min(b.x - p.y, p.y + b.y)); }
vec4 voxel(float iy){ vec2 ix = gl_FragCoord.xy - 0.5, base = floor(uC / uDX + 0.5) - N * 0.5, ab = ix - N * floor((ix - base) / N); vec3 p = vec3((ab.x + 0.5) * uDX, Y0 + (iy + 0.5) * DY, (ab.y + 0.5) * uDX);
  float k0 = dens(p), ds = uDX * ${SIGMA}, tc = 0.0, tb = 0.0;
  for (int i = 0; i < 4; i++) { vec3 q = p + uSunDir * uDX * (float(i) + 0.5); if (q.y < ${(1010).toFixed(1)}) { tc += dens(q) * ds; tb += body(q) * 9.0 * uDX / 96.0; } }
  vec4 f = prevAt(p + uSunDir * uDX * 4.0); tc += f.r; tb += max(f.g - f.r, 0.0) + tc;
  // Diffusion of light: gather what the neighbourhood held last time. Scattering is strongly forward, so the reduced density is what counts.
  float hop = uDX < 50.0 ? 46.0 : uDX < 200.0 ? 96.0 : 170.0, od = k0 * ${SIGMA} * 0.13 * hop, T = exp(-od); vec2 az = normalize(uSunDir.xz); float sky = 0.0, sun = 0.0;
  float vy = min(hop, 60.0);
  vec4 u0 = prevAt(p + vec3(0, vy, 0)); sky += 0.34 * u0.a; sun += 0.16 * u0.b;
  for (int j = 0; j < 3; j++) { float a = float(j) * 2.0944 + 0.3; vec2 c = vec2(cos(a), sin(a)); vec4 q = prevAt(p + vec3(c.x * hop * 0.8, vy * 0.62, c.y * hop * 0.8)); sky += 0.22 * q.a; sun += 0.13 * q.b;
    c = -c; q = prevAt(p + vec3(c.x * hop, -vy * 0.15, c.y * hop)); sun += 0.13 * q.b; }
  sun += 0.06 * prevAt(p - vec3(0, vy, 0)).b;
  float src = exp(-0.13 * tb) * (1.0 - T); 
  sky *= T + (1.0 - T) * 0.78; sun = sun * (T * 0.96 + (1.0 - T) * 0.985) + src;
  vec4 o = vec4(min(tc, 60.0), min(tb, 80.0), sun, sky); vec2 a = abs(p.xz - uPC); if (uHyst > 0.0 && max(a.x, a.y) < uDX * (N * 0.5 - 1.0)) o.ba = mix(o.ba, texelFetch(tPrev, ivec3(ivec2(ix), int(iy)), 0).ba, uHyst);
  return o; }
`;
export class LightVolumes {
  constructor(r) {
    this.r = r; this.cas = DX.map(dx => ({ dx, v: [0, 1].map(() => new Volume(r, N, N, NY, { half: true, clampR: true })), c: [new THREE.Vector2(), new THREE.Vector2()], cur: 0, at: 0, next: new THREE.Vector2() }));
    this.group = this.cas[0].v[0].group; this.parts = NY / this.group; this.turn = 0;
    this.u = { ...FIELD_UNIFORMS, uSunDir: U.uSunDir, tPrev: { value: null }, tNext: { value: null }, uC: { value: new THREE.Vector2() }, uPC: { value: new THREE.Vector2() }, uNC: { value: new THREE.Vector2() }, uDX: { value: 1 }, uNDX: { value: 1 }, uLay: { value: 0 }, uHasNext: { value: 0 }, uBody: { value: null }, uHyst: { value: 0 } };
    this.pass = new Pass(r, FRAG + layersMain(this.group, 'voxel(uLay + #.0)'), this.u, { outs: this.group });
    this.uni = { uV0: { value: null }, uV1: { value: null }, uV2: { value: null }, uVC: { value: [0, 1, 2].map(() => new THREE.Vector2()) } }; this.publish();
  }
  publish() { this.cas.forEach((c, i) => { this.uni['uV' + i].value = c.v[c.cur].tex; this.uni.uVC.value[i].copy(c.c[c.cur]); }); LIGHT_UNIFORMS.uLV0.value = this.uni.uV0.value; LIGHT_UNIFORMS.uLV1.value = this.uni.uV1.value; for (let i = 0; i < 2; i++) LIGHT_UNIFORMS.uLVC.value[i].set(this.uni.uVC.value[i].x, this.uni.uVC.value[i].y, 0, 0); }
  // Draws one group of layers of one box; when the last is done the box is swapped in whole.
  part(i, eye) {
    const c = this.cas[i], u = this.u, w = c.cur ^ 1; if (c.at === 0) c.next.set(Math.round(eye.x / c.dx) * c.dx, Math.round(eye.z / c.dx) * c.dx);
    u.tPrev.value = c.v[c.cur].tex; u.uPC.value.copy(c.c[c.cur]); u.uC.value.copy(c.next); u.uDX.value = c.dx; const n = this.cas[i + 1]; u.uHasNext.value = n ? 1 : 0;
    u.tNext.value = n ? n.v[n.cur].tex : c.v[c.cur].tex; if (n) { u.uNC.value.copy(n.c[n.cur]); u.uNDX.value = n.dx; }
    u.uLay.value = c.at * this.group; this.pass.draw(c.v[w].targets[c.at]);
    if (++c.at === this.parts) { c.at = 0; c.c[w].copy(c.next); c.cur = w; }
  }
  full(i, eye, n) { this.cas[i].at = 0; for (let k = 0; k < n * this.parts; k++) this.part(i, eye); }
  // After a cut everything is settled at once. Each box starts from the wider one around it, so few rounds are enough.
  settle(eye) { const z = new Float32Array([0, 0, 0, 1]), g = this.r.getContext(); for (const c of this.cas) for (const v of c.v) for (const t of v.targets) { this.r.setRenderTarget(t); for (let a = 0; a < this.group; a++) g.clearBufferfv(g.COLOR, a, z); }
    this.cas.forEach(c => { c.c[0].set(1e7, 0); c.c[1].set(1e7, 0); }); this.u.uHyst.value = 0; this.full(2, eye, 12); this.full(1, eye, 6); this.full(0, eye, 5); this.publish(); this.r.setRenderTarget(null); }
  // Per frame: a quarter of the near box, and an eighth of the middle or far one in turn (8 layers a group).
  update(eye, reset) {
    if (reset) return this.settle(eye); this.u.uHyst.value = 0.25; const e = Math.max(1, this.parts / 8);
    for (let k = 0; k < 2 * e; k++) this.part(0, eye); const t = this.turn++ % 4; for (let k = 0; k < e; k++) this.part(t === 3 ? 2 : 1, eye);
    this.publish(); this.r.setRenderTarget(null);
  }
}
export const GLSL_VOLUME = `
uniform sampler3D uV0, uV1, uV2; uniform vec2 uVC[3];
vec4 volAt(sampler3D t, vec3 p, float dx){ return textureLod(t, vec3(p.xz / (dx * ${N.toFixed(1)}), (p.y - ${Y0.toFixed(1)}) / ${(NY * DY).toFixed(1)}), 0.0); }
float inBox(vec3 p, vec2 c, float dx){ vec2 a = abs(p.xz - c) / (dx * ${(N / 2).toFixed(1)}); return 1.0 - smoothstep(0.78, 0.96, max(a.x, a.y)); }
vec4 lightAt(vec3 p){ if (p.y > ${(Y0 + NY * DY).toFixed(1)}) return vec4(0, 0, 0, 1);
  float a = inBox(p, uVC[0], ${DX[0].toFixed(1)}); vec4 v = vec4(0); if (a > 0.0) v = volAt(uV0, p, ${DX[0].toFixed(1)}) * a; if (a >= 1.0) return v;
  float b = inBox(p, uVC[1], ${DX[1].toFixed(1)}); if (b > 0.0) v += volAt(uV1, p, ${DX[1].toFixed(1)}) * b * (1.0 - a); if (b >= 1.0) return v;
  float c = inBox(p, uVC[2], ${DX[2].toFixed(1)}); return v + (1.0 - a) * (1.0 - b) * mix(vec4(0.6, 0.6, 0.3, 0.75), volAt(uV2, p, ${DX[2].toFixed(1)}), c); }
`;
