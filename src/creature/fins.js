// Fins. Four long side fins hang on simulated chains; a ribbon runs down the back and becomes the tail. All of them answer late.
import * as THREE from 'three';
import { U, GLSL_SPINE, SPINE_N } from '../core/shared.js';
import { GLSL_BAKE } from './glsl.js';
import { FINS, L, curve, gToU } from './anatomy.js';
import { EXT_N, EXT_D } from './motion.js';
import { SELF, GLSL_LIGHT, LIGHT_UNIFORMS, GLSL_SELF_SHADOW, GLSL_HIDE_LIGHT } from './shade.js';

const NODES = 14, W = SPINE_N, H = 12;           // state texture rows: 0-7 side fins (position, chord), 8 ribbon tip lag, 9-10 frames past the tail
// x repeats along the fin edge, y runs from root to edge. r rays, g veins, b distance to the torn edge, a thickness variation
const T_FIN = GLSL_BAKE + /* glsl */`varying vec2 vUv;
void main(){ vec2 p = vUv; float n = 10.0; float x = p.x + 0.055 * pfbm(vec2(p.x * 5.0, 0.5), ivec2(5, 3), 2, 2) + 0.012 * pfbm(vec2(p.x * 6.0, p.y * 3.0), ivec2(6, 1000003), 3, 1); float ray = 0.0, tip = 9.0;
  for (int k = 0; k < 3; k++) { float m = n * exp2(float(k)), on = k == 0 ? 1.0 : ss(0.28 + 0.27 * float(k - 1), 0.42 + 0.27 * float(k - 1), p.y); float f = fract(x * m) - 0.5, off = k == 0 ? 0.0 : 0.25 * (1.0 - on); f = abs(abs(f) - off); float w = (k == 0 ? 0.13 : 0.10) * (1.0 - 0.45 * p.y); ray = max(ray, on * ss(w, w * 0.25, f / 1.0) * (1.0 - 0.18 * float(k))); }
  vec2 q = p + 0.03 * vec2(pfbm(p * vec2(9, 5), ivec2(9, 1000003), 4, 5), pfbm(p * vec2(9, 5), ivec2(9, 1000003), 4, 15)); vec3 c1 = pcell(q * vec2(22, 9), ivec2(22, 1000003), 21), c2 = pcell(q * vec2(58, 26), ivec2(58, 1000003), 25); float ve = max(ss(0.10, 0.01, c1.y - c1.x), 0.55 * ss(0.10, 0.01, c2.y - c2.x));
  float seg = fract(x * n) - 0.5; float web = 0.055 * pow(abs(seg) * 2.0, 2.0); float id = floor(x * n); vec3 h = h3(ivec3(wrap(int(id), 10), 3, 9)); float tear = ss(0.10, 0.0, abs(seg - (h.x - 0.5) * 0.6)) * step(0.72, h.y) * 0.34 * h.z;
  float edge = 0.86 + web * 0.9 - tear * 0.8 + 0.16 * pfbm(vec2(p.x * 5.0, 0.5), ivec2(5, 7), 2, 37) + 0.05 * pfbm(vec2(p.x * 30.0, 0.5), ivec2(30, 7), 4, 33);
  float hole = 9.0; vec3 hc = pcell(p * vec2(13, 6), ivec2(13, 1000003), 40); if (hc.z > 0.90 && p.y > 0.35) hole = hc.x - 0.10 - 0.05 * pgn(p * vec2(60, 30), ivec2(60, 1000003), 44);
  gl_FragColor = vec4(ray, ve, clamp(min((edge - p.y) * 4.0, hole * 1.2) + 0.5, 0.0, 1.0), clamp(0.5 + 0.8 * pfbm(p * vec2(5, 3), ivec2(5, 1000003), 5, 50), 0.0, 1.0)); }`;

const COMMON = GLSL_SPINE + GLSL_LIGHT + GLSL_SELF_SHADOW + `
uniform highp sampler2D tFin; uniform highp sampler2D tRay; varying vec3 vW, vN, vQ; varying vec4 vF; varying float vSun;
vec4 fetch(int i, int row){ return texelFetch(tFin, ivec2(i, row), 0); }
vec3 cubic(float x, int row, int n){ x = clamp(x, 0.0, float(n - 1)); int i = min(int(x), n - 2); float t = x - float(i); vec3 b = fetch(i, row).xyz, c = fetch(i + 1, row).xyz, a = i == 0 ? 2.0 * b - c : fetch(i - 1, row).xyz, d = i == n - 2 ? 2.0 * c - b : fetch(i + 2, row).xyz; return 0.5 * (2.0 * b + (c - a) * t + (2.0 * a - 5.0 * b + 4.0 * c - d) * t * t + (3.0 * b - a - 3.0 * c + d) * t * t * t); }`;
// Side fin: position = (span 0..1, angle round the section, fin number)
const V_SIDE = COMMON + /* glsl */`
uniform vec4 uFin[4];
vec3 at(float p, float an, int k){ vec4 F = uFin[k]; vec3 c = cubic(p * ${(NODES - 1).toFixed(1)}, k * 2, ${NODES}), ch = normalize(cubic(p * ${(NODES - 1).toFixed(1)}, k * 2 + 1, ${NODES})), dir = normalize(cubic(min(p + 0.02, 1.0) * ${(NODES - 1).toFixed(1)}, k * 2, ${NODES}) - cubic(max(p - 0.02, 0.0) * ${(NODES - 1).toFixed(1)}, k * 2, ${NODES})), n = normalize(cross(dir, ch));
  float q = 0.5 - 0.5 * cos(an), sd = sin(an) >= 0.0 ? 1.0 : -1.0;                       // q 0 leading edge, 1 trailing edge
  float w = F.y * (0.24 + 0.92 * pow(1.0 - p, 0.75) + 0.22 * smoothstep(0.20, 0.0, p)) * sqrt(max(1.0 - pow(p, 7.0), 0.0)) + 0.4; float lead = 1.0 + 0.10 * sin(p * 43.0 + 1.5 * sin(p * 17.0)) * smoothstep(0.08, 0.3, p) * (1.0 - p);
  float th = F.y * 0.17 * pow(1.0 - p, 0.8) * (3.3 * sqrt(q) * pow(1.0 - q, 1.9)) + 0.10; float ripple = sin(p * 21.0 - uTime * 1.35) * q * q * F.y * 0.055 * smoothstep(0.1, 0.4, p) + sin(p * 9.0 - uTime * 0.8 + 2.0) * q * q * F.y * 0.05;
  return c + ch * ((0.36 - q) * w * (q < 0.36 ? lead : 1.0)) + n * (sd * th + ripple); }
void main(){ int k = int(position.z); float p = position.x, an = position.y; vec3 a = at(p, an, k), dp = at(p + 0.006, an, k) - at(p - 0.006, an, k), da = at(p, an + 0.05, k) - at(p, an - 0.05, k); vN = normalize(cross(da, dp)) ; vW = a;
  float q = 0.5 - 0.5 * cos(an); vF = vec4(p * uFin[k].x / 120.0 + q * 0.18, q, uFin[k].y * 0.34 * pow(1.0 - p, 0.8) * 3.3 * sqrt(q) * pow(1.0 - q, 1.9), smoothstep(0.30, 0.02, p)); vQ = vec3(p * uFin[k].x, (q - 0.36) * uFin[k].y, sin(an) >= 0.0 ? 0.0 : 20.0);
  vSun = selfShadow(a, -9.0) * shCloudShadow(a); gl_Position = projectionMatrix * viewMatrix * vec4(a, 1.0); }`;
// Ribbon and tail: position = (metres from the nose, 0..1 base to edge, +1 back / -1 belly), aEdge = (base, edge) distance from the axis
const V_RIB = COMMON + /* glsl */`
attribute vec2 aEdge;
void base(float a, out vec3 c, out vec3 u){ if (a <= 1609.0) { SpineFrame f = shSpine(a / 1609.0); c = f.pos; u = f.up; } else { float x = (a - 1609.0) / ${EXT_D.toFixed(1)}; c = cubic(x, 9, ${EXT_N}); u = normalize(cubic(x, 10, ${EXT_N})); } }
vec3 at(float a0, float y, float side){ float h = aEdge.y - aEdge.x, a = a0 + h * (0.55 * y + 0.35 * y * y); vec3 c, u, c2, u2; base(a, c, u); base(a + 3.0, c2, u2); vec3 rt = normalize(cross(c - c2, u));
  vec3 lag = cubic(min(a / 1609.0, 1.0) * ${(SPINE_N - 1).toFixed(1)}, 8, ${SPINE_N}); float amp = h * 0.075; vec3 d = u * side * mix(aEdge.x, aEdge.y, y) + lag * y * y * min(h / 26.0, 2.2);
  return c + d + rt * (y * y * amp * (sin(a0 * 0.055 - uTime * 1.5) + 0.5 * sin(a0 * 0.121 - uTime * 2.3 + 1.0))); }
void main(){ float a = position.x, y = position.y, s = position.z; vec3 p = at(a, y, s), da = at(a + 2.0, y, s) - at(a - 2.0, y, s), dy = at(a, y + 0.04, s) - at(a, y - 0.04, s); vN = normalize(cross(da, dy)); vW = p; float h = aEdge.y - aEdge.x;
  vF = vec4(a / 120.0 + (s < 0.0 ? 0.37 : 0.0), y, 1.6 * pow(1.0 - y, 2.0) + 0.05, smoothstep(0.32, 0.0, y)); vQ = vec3(a, y * h, 0.0); vSun = selfShadow(p + normalize(dy) * 6.0 * (1.0 - y), -9.0) * shCloudShadow(p); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`;
const FRAG = GLSL_LIGHT + GLSL_HIDE_LIGHT + /* glsl */`
uniform sampler2D tRay, tHide, tWater; uniform float uSolid; varying vec3 vW, vN, vQ; varying vec4 vF; varying float vSun;
void main(){
  vec4 r = texture(tRay, vF.xy); float mem = smoothstep(0.30, 0.55, vF.y); float e = (r.b - 0.5) / max(fwidth(r.b), 1e-4) + 0.5; if (vF.y > 0.28 && e < 0.02) discard;
  vec3 V = uCamPos - vW; float dist = length(V); V /= dist; vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n; vec3 g = n;
  // raised rays and leathery grain from screen-space slopes of the maps
  vec4 h1 = texture(tHide, vQ.xy / 15.0), h2 = texture(tHide, vQ.yx / 4.1); float hgt = r.r * 0.65 * (0.35 + 0.65 * mem) + r.g * 0.22 + h1.b * 0.32 + h2.b * 0.08;
  vec3 px = dFdx(vW), py = dFdy(vW); float dx = dFdx(hgt), dy = dFdy(hgt); vec3 r1 = cross(py, n), r2 = cross(n, px); float det = dot(px, r1); vec3 gr = sign(det) * (dx * r1 + dy * r2); n = normalize(abs(det) * n - gr * smoothstep(650.0, 90.0, dist));
  float root = vF.w, tau = vF.z * 0.70 + 0.62 + r.r * mix(0.4, 1.8, mem) + r.g * 0.38 + (r.a - 0.5) * 0.5 + root * 9.0; tau = max(tau, 0.12);
  vec3 alb = mix(vec3(0.019, 0.026, 0.034), vec3(0.050, 0.043, 0.045), mem * (1.0 - r.r * 0.5)) * (0.55 + 0.8 * h1.b) * (0.7 + 0.6 * r.a); alb *= 0.6 + 0.4 * h1.a; alb *= mix(1.0, 0.62, mem * (1.0 - r.r));
  float wr = texture(tWater, vQ.xy / 47.0).g, wet = clamp(0.35 + smoothstep(0.38, 0.6, wr), 0.0, 1.0), ao = 1.0 - 0.55 * root * root;
  vec3 c = hideLight(n, normalize(mix(g, n, 0.6)), V, alb, 0.62, wet * 0.9, 0.24 + 0.2 * (1.0 - wet), ao, vSun, 0.4 * mem * (1.0 - root));
  // light coming through: blood and membrane pass red, thin places orange
  float back = max(-dot(g, uSunDir), 0.0), side = dot(g, V) * dot(g, uSunDir) < 0.0 ? 1.0 : 0.0; vec3 T = exp(-tau * vec3(0.20, 1.85, 4.1)); float fwd = pow(max(dot(-V, uSunDir), 0.0), 5.0);
  c += shSunColor() * vSun * T * (0.34 * back + 0.07 * fwd + 0.30 * back * fwd) * side * vec3(1.0, 0.58, 0.36) + shAmbient(-g) * T * 0.22;
  gl_FragColor = vec4(shAtmosphere(max(c, 0.0), vW), clamp(vF.y > 0.28 ? e : 1.0, 0.0, 1.0));
}`;

const back = { b: curve([[360, 48], [700, 41], [1000, 29], [1300, 16], [1500, 6], [1590, 1.2], [1609, 0], [1660, 1], [1740, 26], [1900, 118]]), e: curve([[360, 48], [470, 60], [640, 64], [900, 60], [1150, 50], [1330, 44], [1450, 56], [1540, 92], [1609, 128], [1740, 140], [1900, 122]]) };
const under = { b: curve([[1080, 25], [1300, 15], [1500, 5.5], [1590, 1.2], [1609, 0], [1660, 1], [1740, 24], [1900, 96]]), e: curve([[1080, 25], [1250, 31], [1420, 38], [1540, 72], [1609, 98], [1740, 112], [1900, 100]]) };

export class Fins {
  constructor(ctx, spine, motion) { this.ctx = ctx; this.spine = spine; this.motion = motion; this.data = new Float32Array(W * H * 4); this.f = { pos: new THREE.Vector3(), tan: new THREE.Vector3(), up: new THREE.Vector3(), right: new THREE.Vector3(), vel: new THREE.Vector3(), scale: 1, stretch: 1 };
    this.want = new Float64Array(4 * NODES * 3); this.prev = new Float64Array(4 * NODES * 3); this.x = new Float64Array(4 * NODES * 3); this.v = new Float64Array(4 * NODES * 3); this.ch = new Float64Array(4 * NODES * 3); this.tw = new Float64Array(W * 3); this.tp = new Float64Array(W * 3); this.tx = new Float64Array(W * 3); this.tv = new Float64Array(W * 3); this.roots = FINS.map(f => [Math.sin(f.th) * 40, Math.cos(f.th) * 40]); }
  build(maps, tiles) {
    const tRay = maps.bake.target(2048, 1024, { wrapS: THREE.RepeatWrapping, mip: true, aniso: 8 }); tRay.texture.wrapT = THREE.ClampToEdgeWrapping; maps.bake.draw(tRay, T_FIN, {}); this.tex = new THREE.DataTexture(this.data, W, H, THREE.RGBAFormat, THREE.FloatType);
    FINS.forEach((f, i) => { const o = maps.sample(gToU(f.a), f.th / (Math.PI * 2) + 0.5, [0, 0, 0, 0]); this.roots[i] = [o[0] * 0.70, o[1] * 0.70]; });
    const un = { ...LIGHT_UNIFORMS, ...SELF, uSpineTex: U.uSpineTex, tFin: { value: this.tex }, tRay: { value: tRay.texture }, tHide: { value: tiles.hide }, tWater: { value: tiles.water }, uFin: { value: FINS.map(f => new THREE.Vector4(f.span, f.chord, 0, 0)) } }, group = new THREE.Group();
    const add = (g, vs, side) => { const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: FRAG, uniforms: un, side, alphaToCoverage: true })); m.frustumCulled = false; group.add(m); };
    const A = 110, B = 44, pos = [], idx = []; for (let k = 0; k < 4; k++) { const b0 = pos.length / 3; for (let i = 0; i <= A; i++) for (let j = 0; j <= B; j++) pos.push(i / A, (j + 0.001) / B * Math.PI * 2, k); for (let i = 0; i < A; i++) for (let j = 0; j < B; j++) { const a = b0 + i * (B + 1) + j, b = a + B + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); } }
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); add(g, V_SIDE, THREE.DoubleSide);
    const rp = [], re = [], ri = [], strip = (t, a0, a1, side) => { const n = Math.round((a1 - a0) / 3.2), m = 14, b0 = rp.length / 3; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, b = t.b(a) * 0.86, e = Math.max(t.e(a), b); for (let j = 0; j <= m; j++) { rp.push(a, j / m, side); re.push(b, e); } } for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = b0 + i * (m + 1) + j, b = a + m + 1; ri.push(a, b, a + 1, b, b + 1, a + 1); } };
    strip(back, 360, 1800, 1); strip(under, 1080, 1800, -1); g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); g.setAttribute('aEdge', new THREE.Float32BufferAttribute(re, 2)); g.setIndex(ri); add(g, V_RIB, THREE.DoubleSide);
    this.reset(); return group;
  }
  reset() { this.t = 0; this.cold = true; this.step(1 / 120); this.update(); }
  // Where each fin would be if it were weightless, then a damped spring that chases it, softer toward the tip.
  step(dt) {
    this.t += dt; const { want, prev, x, v, ch, f } = this; prev.set(want);
    for (let k = 0; k < 4; k++) {
      const F = FINS[k], r = this.roots[k]; this.spine.frame(F.a / L, f); const seg = F.span / (NODES - 1), beat = this.motion.wave * 0.9 + k * 0.35; let px = r[0], py = r[1], pz = 0;
      for (let n = 0; n < NODES; n++) {
        const o = (k * NODES + n) * 3, p = n / (NODES - 1), lift = (0.17 * Math.sin(beat - p * 1.5) + F.droop * p * 0.9) * (0.25 + p), sw = F.sweep * (0.45 + 1.0 * p), th = Math.abs(F.th) - lift, c = Math.cos(sw), dx = Math.sin(th) * F.side * c, dy = Math.cos(th) * c, dz = Math.sin(sw);
        want[o] = f.pos.x + f.right.x * px + f.up.x * py - f.tan.x * pz; want[o + 1] = f.pos.y + f.right.y * px + f.up.y * py - f.tan.y * pz; want[o + 2] = f.pos.z + f.right.z * px + f.up.z * py - f.tan.z * pz;
        // chord points at the head, kept square to the fin, with a little twist through the stroke
        const cx = dx * dz, cy = dy * dz + 0.22 * Math.cos(beat - p * 1.5) * p, cz = dz * dz - 1; ch[o] = f.right.x * cx + f.up.x * cy - f.tan.x * cz; ch[o + 1] = f.right.y * cx + f.up.y * cy - f.tan.y * cz; ch[o + 2] = f.right.z * cx + f.up.z * cy - f.tan.z * cz;
        px += dx * seg; py += dy * seg; pz += dz * seg;
      }
    }
    if (!this.cold && Math.abs(want[0] - prev[0]) + Math.abs(want[2] - prev[2]) > 60) this.cold = true; const cold = this.cold;
    if (cold) { x.set(want); prev.set(want); }
    for (let k = 0; k < 4; k++) for (let n = 0; n < NODES; n++) {
      const o = (k * NODES + n) * 3, p = n / (NODES - 1), w = 5.5 * (1 - p) * (1 - p) + 1.55, b = o - 3, seg = FINS[k].span / (NODES - 1);
      if (n === 0) { for (let c = 0; c < 3; c++) x[o + c] = want[o + c]; continue; }
      // bones resist: the further a fin is left behind its pose the harder it is pulled, so it sweeps and never hooks
      const lag = ((want[o] - x[o]) ** 2 + (want[o + 1] - x[o + 1]) ** 2 + (want[o + 2] - x[o + 2]) ** 2) / (0.13 * p * FINS[k].span) ** 2, stiff = 1 + Math.min(2.2 * lag, 40), damp = 1.5 * w * Math.sqrt(stiff);
      const ax = x[o], ay = x[o + 1], az = x[o + 2]; for (let c = 0; c < 3; c++) { const i = o + c, wv = (want[i] - prev[i]) / dt; if (cold) { v[i] = this.spine.data[W * 12 + 20 * 4 + c]; continue; } v[i] += (w * w * stiff * (want[i] - x[i]) + damp * (wv - v[i])) * dt; x[i] += v[i] * dt; }
      const dx = x[o] - x[b], dy = x[o + 1] - x[b + 1], dz = x[o + 2] - x[b + 2];
      const l = seg / Math.hypot(dx, dy, dz); x[o] = x[b] + dx * l; x[o + 1] = x[b + 1] + dy * l; x[o + 2] = x[b + 2] + dz * l;
      if (!cold) { v[o] = (x[o] - ax) / dt; v[o + 1] = (x[o + 1] - ay) / dt; v[o + 2] = (x[o + 2] - az) / dt; }          // keep speed true to the fixed length, or the tip jitters
    }
    // ribbon edge: one spring per spine sample
    const { tw, tp, tx, tv } = this, d = this.spine.data, U2 = W * 8, w = 1.7; tp.set(tw);
    for (let i = 0; i < W; i++) for (let c = 0; c < 3; c++) { const o = i * 3 + c; tw[o] = d[i * 4 + c] + d[U2 + i * 4 + c] * 26; if (cold) { tx[o] = tp[o] = tw[o]; tv[o] = d[W * 12 + i * 4 + c]; continue; } tv[o] += (w * w * (tw[o] - tx[o]) + 1.5 * w * ((tw[o] - tp[o]) / dt - tv[o])) * dt; tx[o] += tv[o] * dt; }
    this.cold = false;
  }
  update() {
    const d = this.data, { x, ch, tx, tw } = this; for (let k = 0; k < 4; k++) for (let n = 0; n < NODES; n++) { const o = (k * NODES + n) * 3, a = (k * 2 * W + n) * 4, b = a + W * 4; for (let c = 0; c < 3; c++) { d[a + c] = x[o + c]; d[b + c] = ch[o + c]; } }
    for (let i = 0; i < W; i++) { let a = tx[i * 3] - tw[i * 3], b = tx[i * 3 + 1] - tw[i * 3 + 1], c = tx[i * 3 + 2] - tw[i * 3 + 2]; const l = Math.hypot(a, b, c), k = l > 0 ? 24 * Math.tanh(l / 24) / l : 0, o = (8 * W + i) * 4; d[o] = a * k; d[o + 1] = b * k; d[o + 2] = c * k; }
    const e = this.motion.ext; for (let i = 0; i < EXT_N; i++) { const a = (9 * W + i) * 4, b = a + W * 4; for (let c = 0; c < 3; c++) { d[a + c] = e[i * 8 + c]; d[b + c] = e[i * 8 + 4 + c]; } }
    if (this.tex) this.tex.needsUpdate = true;
  }
}
