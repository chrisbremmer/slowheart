// How the clouds remember the creature and the glider. A 4 km square field follows the player; each cell holds
//   tWakeA: r = top and g = bottom (metres) of the column the body cleared, b = how open it still is, a = bulge in metres
//   tWakeB: rg = how far the cloud was dragged sideways, b = groove depth cut by the glider, a = raggedness
// tBodyShade: r = top, g = -bottom of the creature's shadow, for the current pose only.
// Cells are addressed by world position modulo the field size, so moving the window never copies anything.
import * as THREE from 'three';
import { Pass, rt, val, HEAD, dummyCam } from './gpu.js';
import { U, SPINE_N, SUN_DIR } from '../core/shared.js';
import { CLOUD_TILE } from './lighting.js';

export const WAKE_SIZE = 4096; const N = 512;
export const WAKE_UNIFORMS = { tWakeA: val(null), tWakeB: val(null), tBodyShade: val(null), uWakeC: val(new THREE.Vector2()) };
export const GLSL_WAKE = /* glsl */`
uniform sampler2D tWakeA, tWakeB, tBodyShade; uniform vec2 uWakeC;
float wakeEdge(vec2 xz){ vec2 d = abs(xz - uWakeC) / ${(WAKE_SIZE / 2).toFixed(1)}; return 1.0 - smoothstep(0.92, 1.0, max(d.x, d.y)); }
`;
// One quad per spine segment, stretched over everything that segment can touch.
const VERT = HEAD + /* glsl */`
in vec3 position; uniform sampler2D uSpineTex, tRadius; uniform vec2 uC; uniform vec3 uSun; uniform int uKind;
flat out vec4 vA, vB; flat out vec3 vVel; out vec2 vP; const float R = ${(WAKE_SIZE / 2).toFixed(1)};
void main(){
  int i = gl_InstanceID; vec4 a = texelFetch(uSpineTex, ivec2(i, 0), 0), b = texelFetch(uSpineTex, ivec2(i + 1, 0), 0);
  a.w *= texelFetch(tRadius, ivec2(i, 0), 0).r; b.w *= texelFetch(tRadius, ivec2(i + 1, 0), 0).r; vA = a; vB = b; vVel = texelFetch(uSpineTex, ivec2(i, 3), 0).xyz;
  vec2 lo, hi, u, v; float r = max(a.w, b.w);
  if (uKind == 1) { u = -normalize(uSun.xz); v = vec2(-u.y, u.x); vec2 pa = vec2(dot(a.xz, u), dot(a.xz, v)), pb = vec2(dot(b.xz, u), dot(b.xz, v)); lo = min(pa, pb) - vec2(0.0, r); hi = max(pa, pb) + vec2(3200.0, r); }
  else { u = vec2(1, 0); v = vec2(0, 1); float m = r * 3.2 + 40.0; lo = min(a.xz, b.xz) - m; hi = max(a.xz, b.xz) + m; }
  vec2 q = mix(lo, hi, position.xy * 0.5 + 0.5); vP = u * q.x + v * q.y; gl_Position = vec4((vP - uC) / R, 0.0, 1.0);
}`;
const BODY = HEAD + /* glsl */`
flat in vec4 vA, vB; flat in vec3 vVel; in vec2 vP; uniform sampler2D tMap; layout(location = 0) out vec4 o;
void main(){
  vec2 ab = vB.xz - vA.xz; float k = clamp(dot(vP - vA.xz, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0); vec4 c = mix(vA, vB, k);
  float r = c.w, d = length(vP - c.xz), R = r * 1.45 + 5.0; if (r < 2.0) discard;
  float s = 1.0 - smoothstep(R * 0.72, R, d), h = sqrt(max(R * R - d * d, 0.0));
  float H = texture(tMap, vP * ${(1 / CLOUD_TILE).toFixed(10)}).r, D = H - (c.y + r), g = exp(-d * d / (r * r * 4.4 + 200.0));
  float rise = D > 0.0 ? exp(-D * D / 52000.0) : 1.0, over = smoothstep(120.0, 420.0, -D);
  o = vec4(s > 0.0 ? c.y + h + 3000.0 : 0.0, s > 0.0 ? 3000.0 - c.y + h : 0.0, s, g * rise * (1.0 - 0.8 * over) * min(r * 1.35, 80.0));
}`;
const FLOW = HEAD + /* glsl */`
flat in vec4 vA, vB; flat in vec3 vVel; in vec2 vP; layout(location = 0) out vec4 o;
void main(){
  vec2 ab = vB.xz - vA.xz; float k = clamp(dot(vP - vA.xz, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0); vec4 c = mix(vA, vB, k); vec2 e = vP - c.xz;
  float r = c.w, d = length(e), w = exp(-d * d / (r * r * 3.0 + 60.0)) * step(2.0, r) * smoothstep(-460.0, -200.0, c.y + r); vec2 v = vVel.xz / (length(vVel) + 1.0);
  o = vec4((v * 48.0 + e / (d + 20.0) * 34.0) * w, w, w * w);
}`;
const SHADOW = HEAD + /* glsl */`
flat in vec4 vA, vB; flat in vec3 vVel; in vec2 vP; uniform vec3 uSun; layout(location = 0) out vec4 o;
void main(){
  vec2 u = -normalize(uSun.xz), v = vec2(-u.y, u.x); float rise = uSun.y / length(uSun.xz);
  float av = dot(vA.xz, v), bv = dot(vB.xz, v), pv = dot(vP, v), k = clamp((pv - av) / (abs(bv - av) < 0.5 ? 0.5 : bv - av), 0.0, 1.0); vec4 c = mix(vA, vB, k);
  float dv = pv - dot(c.xz, v), t = dot(vP - c.xz, u), q = c.w * c.w - dv * dv; if (q < 1.0 || t < c.w * 0.8) discard;
  float h = sqrt(q), y = c.y - t * rise; o = vec4(y + h + 3000.0, 3000.0 - y + h, 0.0, 1.0);
}`;
const STEP = /* glsl */`
uniform sampler2D tA, tB, tBody, tFlow, tMap; uniform vec2 uC, uC0; uniform vec3 uG0, uG1; uniform float uDtW, uFresh; layout(location = 0) out vec4 oA; layout(location = 1) out vec4 oB;
const float S = ${WAKE_SIZE.toFixed(1)};
void main(){
  vec2 m = vUv * S, p = m + S * floor((uC - m) / S + 0.5), was = m + S * floor((uC0 - m) / S + 0.5);
  vec4 a = texture(tA, vUv), b = texture(tB, vUv);
  if (uFresh > 0.5 || distance(p, was) > 1.0) { a = vec4(-3000.0, 3000.0, 0.0, 0.0); b = vec4(0.0); }
  vec2 w = (p - uC) / S + 0.5; vec4 s = texture(tBody, w), f = texture(tFlow, w); float dt = uDtW;
  a.b = max(a.b - dt / 16.0, 0.0); if (a.b <= 0.0) { a.r = -3000.0; a.g = 3000.0; }
  // The cleared column slumps shut: its top sinks and its floor rises while it fades.
  a.r -= dt * 3.0; a.g += dt * 5.0;
  if (s.b > 0.02) { float top = s.r - 3000.0, bot = 3000.0 - s.g; a.r = a.b > 0.03 ? max(a.r, top) : top; a.g = a.b > 0.03 ? min(a.g, bot) : bot; a.b = max(a.b, s.b); }
  a.a += (s.a - a.a) * (1.0 - exp(-dt * (s.a > a.a ? 2.2 : 0.16)));
  b.rg *= exp(-dt / 11.0); b.a *= exp(-dt / 9.0); b.b *= exp(-dt / 5.0);
  if (f.b > 0.01) { float q = min(f.b, 1.0); b.rg += (f.rg / f.b * q - b.rg) * (1.0 - exp(-dt * 0.9 * q)); b.a = max(b.a, q); }
  // The glider: a narrow groove, only when it skims the top.
  vec2 ab = uG1.xz - uG0.xz; float k = clamp(dot(p - uG0.xz, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0); vec3 g = mix(uG0, uG1, k);
  float d = distance(p, g.xz), H = texture(tMap, p / ${CLOUD_TILE.toFixed(1)}).r, near = (1.0 - smoothstep(15.0, 75.0, g.y - H)) * smoothstep(-90.0, -20.0, g.y - H);
  b.b = max(b.b, near * exp(-d * d / 260.0) * 26.0); a.a = max(a.a, near * exp(-(d - 30.0) * (d - 30.0) / 160.0) * 7.0);
  oA = a; oB = b;
}`;

export class Wake {
  constructor(ctx, tMap) {
    this.ctx = ctx; const o = { filter: THREE.LinearFilter }, w = { count: 2, wrap: THREE.RepeatWrapping };
    this.body = rt(N, N, o); this.flow = rt(N, N, o); this.shade = rt(N, N, o); this.a = rt(N, N, w); this.b = rt(N, N, w);
    this.radius = new THREE.DataTexture(new Float32Array(SPINE_N), SPINE_N, 1, THREE.RedFormat, THREE.FloatType); this.radius.needsUpdate = true;
    this.c = new THREE.Vector2(); this.c0 = new THREE.Vector2(); this.g0 = new THREE.Vector3(); this.g1 = new THREE.Vector3(); this.fresh = true; this.known = false;
    const geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); geo.instanceCount = SPINE_N - 1;
    const mk = (fragmentShader, kind, eq) => { const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendEquation: eq, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { uSpineTex: U.uSpineTex, tRadius: val(this.radius), uC: val(this.c), uSun: val(SUN_DIR), uKind: val(kind), tMap: val(tMap) } }); const s = new THREE.Scene(), q = new THREE.Mesh(geo, m); q.frustumCulled = false; s.add(q); return s; };
    this.sBody = mk(BODY, 0, THREE.MaxEquation); this.sFlow = mk(FLOW, 0, THREE.AddEquation); this.sShade = mk(SHADOW, 1, THREE.MaxEquation);
    this.step = new Pass(STEP, { tA: val(null), tB: val(null), tBody: val(this.body.texture), tFlow: val(this.flow.texture), tMap: val(tMap), uC: val(this.c), uC0: val(this.c0), uG0: val(this.g0), uG1: val(this.g1), uDtW: val(0), uFresh: val(1) });
    WAKE_UNIFORMS.tBodyShade.value = this.shade.texture; WAKE_UNIFORMS.uWakeC.value = this.c; this.publish();
  }
  publish() { WAKE_UNIFORMS.tWakeA.value = this.a.textures[0]; WAKE_UNIFORMS.tWakeB.value = this.a.textures[1]; }
  reset() { this.fresh = true; }
  // The creature decides its own girth; read it once, when it exists.
  learn() {
    const c = this.ctx.creature; if (this.known || !c?.object?.children.length) return; this.known = true; const f = c.spine.frame(0);
    for (let i = 0; i < SPINE_N; i++) { const s = i / (SPINE_N - 1); c.spine.frame(s, f); let r = 0; for (const th of [0, Math.PI / 2]) r += c.surface(s, th).point.distanceTo(f.pos) / f.scale / 2; this.radius.image.data[i] = r; }
    this.radius.needsUpdate = true;
  }
  update(dt) {
    this.learn(); const r = this.ctx.renderer, p = this.ctx.flight.pos, q = WAKE_SIZE / N, s = this.step.u;
    this.c0.copy(this.c); this.c.set(Math.round(p.x / q) * q, Math.round(p.z / q) * q); if (this.fresh) { this.c0.copy(this.c); this.g1.copy(p); }
    this.g0.copy(this.g1); this.g1.copy(p); s.uFresh.value = this.fresh ? 1 : 0; s.uDtW.value = dt; this.fresh = false;
    for (const [t, sc] of [[this.body, this.sBody], [this.flow, this.sFlow], [this.shade, this.sShade]]) { r.setRenderTarget(t); r.clear(true, false, false); r.render(sc, dummyCam); }
    s.tA.value = this.a.textures[0]; s.tB.value = this.a.textures[1]; this.step.run(r, this.b); [this.a, this.b] = [this.b, this.a]; this.publish(); r.setRenderTarget(null);
  }
}
