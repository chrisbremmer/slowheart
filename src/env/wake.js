// What bodies do to the cloud: a map around the player with height change, tearing and sideways drag, kept alive between frames.
// x: surface height change (m), y: tearing 0..1, zw: how far the cloud texture has been dragged (m).
import * as THREE from 'three';
import { SPINE_N, U } from '../core/shared.js';
import { Pass, target } from './gpu.js';
import { WAKE_SIZE, MAP_SIZE, BASE_Y } from './field.js';
const N = 512, TX = WAKE_SIZE / N;
const STAMP_V = `precision highp float; precision highp int; in vec3 position; in float aR; uniform highp sampler2D uSpineTex; uniform vec2 uC; out vec2 vP; flat out vec4 vA, vB; flat out vec2 vR; flat out vec3 vV;
void main(){ int i = int(position.x); vec4 a = texelFetch(uSpineTex, ivec2(i, 0), 0), b = texelFetch(uSpineTex, ivec2(i + 1, 0), 0); vec2 u = b.xz - a.xz; float l = length(u); u = l > 0.01 ? u / l : vec2(1, 0); vec2 n = vec2(-u.y, u.x);
  float R = max(aR * max(a.w, b.w), 1.0), e = R * 4.2 + 8.0; vec2 p = mix(a.xz, b.xz, position.y * 0.5 + 0.5) + u * position.y * e + n * position.z * e;
  vP = p; vA = vec4(a.xyz, 0); vB = vec4(b.xyz, 0); vR = vec2(R); vV = texelFetch(uSpineTex, ivec2(i, 3), 0).xyz; gl_Position = vec4((p - uC) / ${(WAKE_SIZE / 2).toFixed(1)}, 0.0, 1.0); }`;
const STAMP_F = add => `precision highp float; in vec2 vP; flat in vec4 vA, vB; flat in vec2 vR; flat in vec3 vV; layout(location = 0) out vec4 o0;
void main(){ vec2 a = vA.xz, ab = vB.xz - a; float k = clamp(dot(vP - a, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0), d = length(vP - a - ab * k), y = mix(vA.y, vB.y, k), R = vR.x;
  float w = clamp(1.0 - d / (4.0 * R), 0.0, 1.0); if (w <= 0.0) discard; float hh = sqrt(max(R * R - d * d, 0.0));
  o0 = ${add ? 'vec4(y, vV.xz, 1.0) * w * w * w' : 'vec4(d < R ? y + hh : -9000.0, d < R ? hh - y : -9000.0, w, R)'}; }`;
export class Wake {
  constructor(r, mapTex) {
    this.r = r; this.c = new THREE.Vector2(); this.old = new THREE.Vector2(); this.g = new THREE.Vector2(NaN, 0); this.k = 0; this.active = new THREE.Vector4(0, 0, 0, 0);
    this.rt = [target(N, N), target(N, N)]; this.body = target(N, N); this.sum = target(N, N, { filter: THREE.NearestFilter });
    const v = [], n = SPINE_N - 1; for (let i = 0; i < n; i++) for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) v.push(i, a, b);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); this.rad = new THREE.Float32BufferAttribute(new Float32Array(n * 6), 1); geo.setAttribute('aR', this.rad);
    const u = { uSpineTex: U.uSpineTex, uC: { value: this.c } }, mk = add => { const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: u, vertexShader: STAMP_V, fragmentShader: STAMP_F(add), depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendEquation: add ? THREE.AddEquation : THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }); const s = new THREE.Scene(), q = new THREE.Mesh(geo, m); q.frustumCulled = false; s.add(q); return s; };
    this.stampMax = mk(false); this.stampAdd = mk(true); this.cam = new THREE.Camera();
    this.step = new Pass(r, `uniform sampler2D tP, tB, tS, uMap; uniform vec2 uShift, uC; uniform float uDt; uniform vec4 uG; uniform float uGs;
    void main(){ vec2 q = vUv + uShift; vec2 p = (vUv - 0.5) * ${WAKE_SIZE.toFixed(1)} + uC; vec4 w = vec4(0); const float e = ${(1 / N).toFixed(8)};
      if (all(greaterThan(q, vec2(0))) && all(lessThan(q, vec2(1)))) { w = texture(tP, q); vec4 av = 0.25 * (texture(tP, q + vec2(e, 0)) + texture(tP, q - vec2(e, 0)) + texture(tP, q + vec2(0, e)) + texture(tP, q - vec2(0, e))); w = mix(w, av, 1.0 - exp(-uDt * 3.0)); }
      vec4 b = texture(tB, vUv), s = texture(tS, vUv); float act = 0.0, con = 0.0;
      if (s.w > 1e-5) { float y = s.x / s.w, R = b.w, x = (1.0 - b.z) * 4.0, H = max(textureLod(uMap, p / ${MAP_SIZE.toFixed(1)}, 1.0).r, ${(BASE_Y).toFixed(1)}); vec2 v = s.yz / s.w; float rel = (y - H) / R;
        float rise = smoothstep(-6.0, -0.9, rel); con = smoothstep(-0.95, 0.1, rel) * (1.0 - smoothstep(1.1, 2.6, rel));
        float tgt = R * 1.05 * exp(-x * x * 0.30) * rise * rise * (1.0 - smoothstep(-0.7, 0.3, rel)) + con * R * (0.85 * exp(-(x - 2.55) * (x - 2.55) * 2.6) - 2.0 * smoothstep(2.05, 1.15, x));
        act = max(rise * rise, con) * (1.0 - smoothstep(1.1, 2.6, rel)) * smoothstep(0.0, 0.3, b.z); w.x += (tgt - w.x) * (1.0 - exp(-uDt * 4.0 * act));
        vec2 gr = vec2(texture(tB, vUv + vec2(2.0 * e, 0)).z - texture(tB, vUv - vec2(2.0 * e, 0)).z, texture(tB, vUv + vec2(0, 2.0 * e)).z - texture(tB, vUv - vec2(0, 2.0 * e)).z); float gl = length(gr); gr = gl > 1e-4 ? gr / gl : vec2(0);
        float ring = smoothstep(3.9, 1.6, x), side = dot(vec2(-gr.y, gr.x), v) / (length(v) + 1.0); w.zw += uDt * con * ring * (v * 0.14 - gr * 4.0 + vec2(-gr.y, gr.x) * 6.0 * side); }
      w.y = max(w.y * exp(-uDt / 9.0), con * smoothstep(0.02, 0.45, b.z)); w.x *= exp(-uDt / 8.0 * (1.0 - act)); w.zw *= exp(-uDt / 11.0); float dl = length(w.zw); if (dl > 190.0) w.zw *= 190.0 / dl;
      if (uGs > 0.0) { vec2 ab = uG.zw - uG.xy; float k = clamp(dot(p - uG.xy, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0), d = length(p - uG.xy - ab * k), g = exp(-d * d / 60.0) * uGs; w.x += (-13.0 - w.x) * g * step(-13.0, w.x) + 3.0 * uGs * exp(-(d - 17.0) * (d - 17.0) / 40.0) * min(uDt * 8.0, 1.0); w.y = max(w.y, 0.8 * g); }
      o0 = w; }`, { tP: { value: null }, tB: { value: this.body.texture }, tS: { value: this.sum.texture }, uMap: { value: mapTex }, uShift: { value: new THREE.Vector2() }, uC: { value: this.c }, uDt: { value: 0 }, uG: { value: new THREE.Vector4() }, uGs: { value: 0 } });
  }
  get tex() { return this.rt[this.k].texture; }
  // The creature does not publish its girth, so measure it once from its own surface query.
  measure(creature) { const s = creature.spine, a = this.rad.array; for (let i = 0; i < SPINE_N - 1; i++) { const q = (i + 0.5) / (SPINE_N - 1), f = s.frame(q); let R = 0; for (const th of [0, 1.57, 3.14, -1.57]) R = Math.max(R, creature.surface(q, th).point.distanceTo(f.pos)); R = Number.isFinite(R) ? R / Math.max(f.scale, 1e-3) : 30; for (let k = 0; k < 6; k++) a[i * 6 + k] = R; } this.rad.needsUpdate = true; this.measured = true; }
  clear() { const r = this.r; for (const t of [...this.rt, this.body, this.sum]) { r.setRenderTarget(t); r.clear(true, false, false); } r.setRenderTarget(null); this.g.set(NaN, 0); }
  update(dt, ctx, skim) {
    const r = this.r, f = ctx.flight.pos, c = ctx.creature; if (!this.measured) this.measure(c);
    this.old.copy(this.c); this.c.set(Math.round(f.x / TX) * TX, Math.round(f.z / TX) * TX);
    r.setRenderTarget(this.body); r.setClearColor(0, 0); r.clear(true, false, false); this.clearLow(); r.render(this.stampMax, this.cam);
    r.setRenderTarget(this.sum); r.clear(true, false, false); r.render(this.stampAdd, this.cam);
    const u = this.step.u, first = Number.isNaN(this.g.x) || Math.hypot(f.x - this.g.x, f.z - this.g.y) > 60;
    u.tP.value = this.rt[this.k].texture; u.uShift.value.set((this.c.x - this.old.x) / WAKE_SIZE, (this.c.y - this.old.y) / WAKE_SIZE); u.uDt.value = dt;
    u.uG.value.set(first ? f.x : this.g.x, first ? f.z : this.g.y, f.x, f.z); this.g.set(f.x, f.z); const h = f.y - skim; u.uGs.value = h < 22 && h > -60 ? Math.min(1, (22 - h) / 14) : 0;
    this.k ^= 1; this.step.draw(this.rt[this.k]); r.setRenderTarget(null);
  }
  clearLow() { const g = this.r.getContext(); this._low ||= new Float32Array([-9000, -9000, 0, 0]); g.clearBufferfv(g.COLOR, 0, this._low); }
}
