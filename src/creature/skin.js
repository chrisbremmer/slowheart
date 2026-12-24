// The hide: a patch grid that refines itself near the camera, posed by the spine, shaded from the sculpted maps.
import * as THREE from 'three';
import { U, GLSL_SPINE } from '../core/shared.js';
import { GLSL_BAKE } from './glsl.js';
import { GLSL_ANATOMY, uToG, L } from './anatomy.js';
import { REST_W, REST_H } from './sculpt.js';
import { SELF, GLSL_LIGHT, LIGHT_UNIFORMS, GLSL_SELF_SHADOW, GLSL_HIDE_LIGHT } from './shade.js';

const CELLS = 32, LEVELS = 6, MAX = 900;
// ---------------------------------------------------------------- close-up detail, repeating tiles
const T_HIDE_H = GLSL_BAKE + /* glsl */`varying vec2 vUv;
void main(){ vec2 p = vUv, w = p + 0.018 * vec2(pfbm(p * 6.0, ivec2(6), 3, 1), pfbm(p * 6.0, ivec2(6), 3, 9));
  vec3 a = pcell(w * vec2(9, 13), ivec2(9, 13), 3), b = pcell(w * vec2(26, 34), ivec2(26, 34), 5), d = pcell(p * 46.0, ivec2(46), 11);
  float k = 0.25 + 0.75 * ss(-0.25, 0.3, pfbm(p * 4.0, ivec2(4), 3, 21));
  // fine wavy ridges that run with the body and stretch the highlights, a few plates and creases, pores
  float r1 = p.y * 30.0 + 2.4 * pfbm(p * vec2(3, 6), ivec2(3, 6), 4, 31) + 0.6 * pfbm(p * vec2(14, 20), ivec2(14, 20), 3, 35), r2 = p.y * 73.0 + 3.6 * pfbm(p * vec2(4, 9), ivec2(4, 9), 4, 41) + 0.8 * pfbm(p * vec2(20, 40), ivec2(20, 40), 2, 45);
  float on1 = ss(-0.30, 0.25, pfbm(p * vec2(5, 9), ivec2(5, 9), 3, 51)), on2 = ss(-0.25, 0.25, pfbm(p * vec2(7, 12), ivec2(7, 12), 3, 55));
  float h = 0.45 + 0.115 * on1 * cos(6.28318 * r1) + 0.045 * on2 * cos(6.28318 * r2) - 0.11 * k * ss(0.12, 0.0, a.y - a.x) * ss(0.1, 0.4, a.z) - 0.05 * k * ss(0.10, 0.0, b.y - b.x);
  h += 0.26 * pfbm(p * 7.0, ivec2(7), 5, 61) - 0.12 * ss(0.17, 0.05, d.x) * step(0.7, d.z);
  gl_FragColor = vec4(h, a.z, b.z, 1.0); }`;
const T_HIDE = /* glsl */`varying vec2 vUv; uniform sampler2D t; uniform float uGain; void main(){ vec2 e = 1.0 / vec2(textureSize(t, 0)); float h = textureLod(t, vUv, 0.0).r;
  float x = textureLod(t, vUv + vec2(e.x, 0), 0.0).r - textureLod(t, vUv - vec2(e.x, 0), 0.0).r, y = textureLod(t, vUv + vec2(0, e.y), 0.0).r - textureLod(t, vUv - vec2(0, e.y), 0.0).r;
  float cav = 0.0; for (int i = 1; i < 6; i++) cav += clamp(textureLod(t, vUv, float(i)).r - h, -0.1, 0.25); 
  gl_FragColor = vec4(vec2(x, y) * uGain * 0.5 + 0.5, clamp(h, 0.0, 1.0), clamp(1.0 - cav * 1.7, 0.0, 1.0)); }`;
// r runnels (x across, y down), g film break-up, b wrinkle slope, a slow blotches
const T_WATER = GLSL_BAKE + /* glsl */`varying vec2 vUv;
float run(vec2 p, float n, int s){ float x = p.x + 0.035 * pfbm(vec2(p.x * 4.0, p.y * 3.0), ivec2(4, 3), 3, s); vec3 c = pcell(vec2(x * n, p.y * 2.0), ivec2(int(n), 2), s + 3); return ss(0.30, 0.06, abs(c.x)) * ss(0.35, 0.6, c.z); }
float wr(vec2 p){ float x = p.x * 15.0 + 1.6 * pfbm(p * vec2(4, 7), ivec2(4, 7), 4, 60); float f = abs(fract(x) - 0.5) * 2.0; float y = p.x * 37.0 + 2.2 * pfbm(p * vec2(6, 9), ivec2(6, 9), 4, 70), g = abs(fract(y) - 0.5) * 2.0; return pow(f, 0.6) * (0.7 + 0.5 * pfbm(p * 5.0, ivec2(5), 3, 75)) + 0.35 * pow(g, 0.7); }
void main(){ vec2 p = vUv; float ln = 0.0; for (int i = 0; i < 3; i++) { float n = 11.0 + float(i) * 14.0; float x = p.x * n + 0.55 * pfbm(vec2(p.x * 3.0, p.y * 5.0), ivec2(3, 5), 4, 90 + i * 7); float id = floor(x), f = fract(x) - 0.5; float on = ss(-0.12, 0.25, pgn(vec2(id + 0.5, p.y * 3.0), ivec2(int(n), 3), 130 + i)); ln = max(ln, on * exp(-f * f * 60.0) * (1.0 - 0.2 * float(i))); }
  float e = 1.0 / 1024.0; float br = pfbm(p * vec2(18, 9), ivec2(18, 9), 6, 200) + 0.45 * (0.5 - pcell(p * vec2(40, 24), ivec2(40, 24), 210).x);
  gl_FragColor = vec4(ln, clamp(br * 0.9 + 0.5, 0.0, 1.0), clamp((wr(p + vec2(e, 0)) - wr(p - vec2(e, 0))) * 6.0 + 0.5, 0.0, 1.0), clamp(pfbm(p * 4.0, ivec2(4), 5, 220) + 0.5, 0.0, 1.0)); }`;
export function bakeTiles(b) {
  const o = { wrapS: THREE.RepeatWrapping, mip: true }, h = b.target(1024, 1024, { ...o, type: THREE.HalfFloatType }), hide = b.target(1024, 1024, { ...o, aniso: 8 }), water = b.target(1024, 1024, { ...o, aniso: 8 });
  b.draw(h, T_HIDE_H, {}); b.draw(hide, T_HIDE, { t: h.texture, uGain: 5 }); b.draw(water, T_WATER, {}); h.dispose(); return { hide: hide.texture, water: water.texture };
}

// ---------------------------------------------------------------- material
const VERT = GLSL_SPINE + GLSL_LIGHT + GLSL_SELF_SHADOW + /* glsl */`
attribute vec3 aNode; uniform sampler2D tRest; uniform float uRange;
varying vec3 vP, vW, vR, vU, vT; varying vec2 vUv; varying vec3 vK;
vec4 rest(vec2 c){ return texelFetch(tRest, ivec2(clamp(int(c.x), 0, ${REST_W - 1}), int(c.y) & ${REST_H - 1}), 0); }
void main(){
  float st = exp2(aNode.z); vec2 g = position.xy, c = aNode.xy + g * st, odd = mod(g, 2.0), c2 = c - odd * st;
  vec3 p = rest(c).xyz, p2 = rest(c2).xyz;
  SpineFrame f = shSpine(p.z / 1609.0); vec3 w = f.pos + f.right * p.x + f.up * p.y;
  float r = uRange * st, k = smoothstep(0.70, 0.97, distance(w, uCamPos) / r); k = aNode.z > ${(LEVELS - 1.5).toFixed(1)} ? 0.0 : k;
  vec3 q = mix(p, p2, k); w += f.right * (q.x - p.x) + f.up * (q.y - p.y) - f.tan * (q.z - p.z);
  vec2 cc = mix(c, c2, k); vUv = (cc + 0.5) / vec2(${REST_W}.0, ${REST_H}.0); vP = q; vW = w; vR = f.right; vU = f.up; vT = f.tan;
  vec3 dT = (shSpineRow(p.z / 1609.0 + 0.012, 1).xyz - shSpineRow(p.z / 1609.0 - 0.012, 1).xyz) / (0.024 * 1609.0);
  float lam = 1.0 + dot(f.right * q.x + f.up * q.y, dT); vK = vec3(lam * f.stretch, selfShadow(w, p.z / 1609.0), shCloudShadow(w));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const FRAG = GLSL_ANATOMY + GLSL_LIGHT + GLSL_HIDE_LIGHT + /* glsl */`
uniform sampler2D tSlope, tColour, tMask, tNormal, tHide, tWater; uniform float uHeart, uWet; uniform vec4 uEyeUp; uniform float uDbg;
varying vec3 vP, vW, vR, vU, vT; varying vec2 vUv; varying vec3 vK;
void main(){
  vec3 V = uCamPos - vW; float dist = length(V); V /= dist;
  vec4 N4 = texture(tNormal, vUv); vec3 n0 = normalize(N4.xyz), B = normalize(cross(n0, vec3(0, 0, 1)) + vec3(1e-6)), T = cross(B, n0);
  vec2 sl = texture(tSlope, vUv).xy; vec4 col = texture(tColour, vUv), M = texture(tMask, vUv); vec3 alb = col.rgb * col.rgb * 0.5; float rough = col.a, ao = M.g, plant = smoothstep(0.75, 1.0, M.b), dry = M.b, flesh = M.a;
  // two flat projections of the resting body carry the fine tiles, so nothing swims or stretches
  vec2 w = abs(n0.xy); w = w * w * w * w + 1e-4; w /= w.x + w.y; vec2 pa = vec2(vP.z - 0.8 * abs(vP.x), vP.y), pb = vec2(vP.z - 0.8 * abs(vP.y), vP.x) + 7.3;
  vec4 a1 = texture(tHide, pa / 23.0), b1 = texture(tHide, pb / 23.0), a2 = texture(tHide, pa / 5.3 + 0.37), b2 = texture(tHide, pb / 5.3 + 0.37), wa = texture(tWater, vec2(pa.x / 38.0, pa.y / 61.0 + uTime * 0.035)), wb = texture(tWater, pb / 43.0), wr = texture(tWater, vec2(vP.z / 27.0, atan(vP.x, vP.y) * 1.9 + vP.z * 0.004));
  vec2 g1a = a1.rg - 0.5, g1b = b1.rg - 0.5, g2a = (a2.rg - 0.5), g2b = (b2.rg - 0.5);
  vec2 da = (g1a * 0.75 + g2a * 0.60) * w.x, db = (g1b * 0.75 + g2b * 0.60) * w.y; vec2 ti = (a1.ba * w.x + b1.ba * w.y), tj = (a2.ba * w.x + b2.ba * w.y);
  float hideOn = (1.0 - plant) * (1.0 - 0.6 * flesh);
  // wrinkles bite where the body bends inward and are pulled flat where it stretches
  float squeeze = clamp((1.0 - vK.x) * 5.0 + 0.05, 0.0, 1.0) * hideOn; float ws = (wr.b - 0.5) * squeeze;
  vec3 D = vec3(db.y, da.y, da.x + db.x) * hideOn;
  vec3 n = normalize(n0 - T * (sl.x + ws * 1.5) - B * sl.y - D), film = normalize(n0 - T * (sl.x * 0.8 + ws * 0.7) - B * sl.y * 0.8 - D * 0.22);
  float cav = mix(1.0, ti.y * (0.55 + 0.45 * tj.y), hideOn); ao *= mix(1.0, cav, 0.75) * (1.0 - 0.35 * squeeze * abs(ws) * 2.0);
  alb *= mix(1.0, (0.70 + 0.62 * ti.x) * (0.80 + 0.42 * tj.x) * (0.5 + 0.5 * cav), hideOn);
  // water: a film that tears into patches, thicker in runnels
  float runnel = wa.r * w.x * smoothstep(0.35, 0.8, w.x), brk = wa.g * w.x + wb.g * w.y, blot = wa.a * w.x + wb.a * w.y;
  // sheet water lies in flat islands with hard edges; between them the hide is only damp
  float isl = smoothstep(0.565, 0.62, brk + 0.55 * (blot - 0.5) + 0.10 * runnel); isl = max(isl, runnel * 0.8); float wet = uWet * (1.0 - 0.95 * dry) * mix(0.30, 1.0, isl), fr = mix(0.30, 0.085, isl); fr = sqrt(fr * fr + 0.035 * smoothstep(80.0, 900.0, dist)) + 0.10 * (1.0 - cav); film = normalize(mix(film, n0 - T * sl.x * 0.7 - B * sl.y * 0.7, isl * 0.6));
  // posed
  n.z /= clamp(vK.x, 0.6, 1.6); film.z /= clamp(vK.x, 0.6, 1.6); vec3 R = normalize(vR), Up = normalize(vU), Bk = -normalize(vT);
  vec3 L3 = vec3(dot(uSunDir, R), dot(uSunDir, Up), dot(uSunDir, Bk)); vec3 N = normalize(R * n.x + Up * n.y + Bk * n.z), Fm = normalize(R * film.x + Up * film.y + Bk * film.z);
  // relief throws short shadows: march the height map toward the sun
  float sun = vK.y * vK.z; vec2 ld = vec2(dot(L3, T), dot(L3, B)); float ll = max(length(ld), 1e-3), rise = dot(L3, n0) / ll; float lod = max(0.0, log2(dist * 0.0011 / 0.33));
  if (rise > -0.25 && rise < 1.6 && sun > 0.0) { ld /= ll; vec2 pm = vec2(1.0 / (1609.0 * (KU + 2.0 * (1.0 - KU) * vUv.x)), 1.0 / (6.2832 * max(length(vP.xy), 2.0))); if (vP.z < FAN) pm.x *= FAN / (1.5708 * max(length(vP - vec3(0, 0, FAN)), 5.0));
    float h0 = M.r * 14.0, oc = 0.0, t = 0.8; for (int i = 0; i < 5; i++) { float h = textureLod(tMask, vUv + ld * t * pm, lod + float(i) * 0.4).r * 14.0; oc = max(oc, (h - h0 - 0.06 - t * max(rise, 0.0)) / (0.12 + t * 0.10)); t *= 1.85; } sun *= 1.0 - clamp(oc, 0.0, 1.0) * 0.96; }
  alb *= 1.0 - 0.28 * wet * (1.0 - flesh);
  float edge = plant * 0.4 + flesh * 0.9 + 0.35;
  if (uDbg == 1.0) { gl_FragColor = vec4(alb * 8.0, 1.0); return; } if (uDbg == 2.0) { gl_FragColor = vec4(vec3(sun), 1.0); return; } if (uDbg == 3.0) { gl_FragColor = vec4(N * 0.5 + 0.5, 1.0); return; } if (uDbg == 4.0) { gl_FragColor = vec4(Fm * 0.5 + 0.5, 1.0); return; } if (uDbg == 5.0) { gl_FragColor = vec4(wet, fr, ao, 1.0); return; }
  if (uDbg == 6.0) wet = 0.0;
  vec3 c = hideLight(N, normalize(mix(Fm, N, 0.25)), V, alb, rough, wet, clamp(fr, 0.08, 0.9), ao, sun, edge);
  // light scattering through turf seen against the sun
  c += plant * alb * shSunColor() * sun * pow(max(dot(-V, uSunDir), 0.0), 3.0) * 0.9;
  // the heart, far down behind the ribs
  c += flesh * (1.0 - smoothstep(0.55, 0.8, flesh) * 0.95) * vec3(1.0, 0.16, 0.035) * uHeart * (0.35 + 0.65 * ti.x);
  gl_FragColor = vec4(shAtmosphere(max(c, 0.0), vW), 1.0);
}`;

export class Skin {
  constructor(ctx, spine) { this.ctx = ctx; this.spine = spine; }
  build(maps, tiles) {
    const g = new THREE.InstancedBufferGeometry(), n = CELLS + 1, pos = new Float32Array(n * n * 3), idx = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { pos[(j * n + i) * 3] = i; pos[(j * n + i) * 3 + 1] = j; }
    for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; if ((i + j) & 1) idx.push(a, b, d, a, d, c); else idx.push(a, b, c, b, d, c); }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); this.nodes = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3); this.nodes.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aNode', this.nodes); g.instanceCount = 1; this.geo = g;
    this.uniforms = { ...LIGHT_UNIFORMS, ...SELF, uSpineTex: U.uSpineTex, tRest: { value: maps.rest }, uRange: { value: 78 }, tSlope: { value: maps.slope }, tColour: { value: maps.colour }, tMask: { value: maps.mask }, tNormal: { value: maps.normal }, tHide: { value: tiles.hide }, tWater: { value: tiles.water }, uHeart: { value: 0 }, uWet: { value: 1 }, uDbg: { value: 0 } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms })); this.mesh.frustumCulled = false;
    // resting centre and radius of every patch, for choosing detail
    this.tree = []; const o = [0, 0, 0, 0];
    for (let l = 0; l < LEVELS; l++) { const sz = CELLS << l, nu = REST_W / sz, nv = REST_H / sz, d = new Float32Array(nu * nv * 4); for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { let x = 0, y = 0, z = 0; const pt = []; for (let a = 0; a <= 4; a++) for (let b = 0; b <= 4; b++) { maps.sample((u + a / 4) * sz / REST_W, (v + b / 4) * sz / REST_H, o); pt.push(o.slice(0, 3)); x += o[0]; y += o[1]; z += o[2]; } x /= 25; y /= 25; z /= 25; let r = 0; for (const p of pt) r = Math.max(r, Math.hypot(p[0] - x, p[1] - y, p[2] - z)); d.set([x, y, z, r * 1.12 + 2], (v * nu + u) * 4); } this.tree.push({ sz, nu, nv, d }); }
    this.f = { pos: new THREE.Vector3(), tan: new THREE.Vector3(), up: new THREE.Vector3(), right: new THREE.Vector3(), vel: new THREE.Vector3(), scale: 1, stretch: 1 }; this.fr = new THREE.Frustum(); this.m = new THREE.Matrix4(); this.sph = new THREE.Sphere(); this.vis = new Uint8Array(1);
    return this.mesh;
  }
  // Pick patches for this camera. Runs whenever the scene is about to be drawn.
  select(cam) {
    this.fr.setFromProjectionMatrix(this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); this.count = 0; this.cam = cam.position; this.scale = 64 * Math.min(1.6, 0.52 / Math.tan(cam.fov * Math.PI / 360)); this.uniforms.uRange.value = this.scale;
    const t = this.tree[LEVELS - 1]; for (let v = 0; v < t.nv; v++) for (let u = 0; u < t.nu; u++) this.visit(LEVELS - 1, u, v); this.geo.instanceCount = this.count; this.nodes.needsUpdate = true;
  }
  visit(l, u, v) {
    const t = this.tree[l], k = (v * t.nu + u) * 4, d = t.d, f = this.f, c = this.sph.center; this.spine.frame(d[k + 2] / L, f); c.copy(f.pos).addScaledVector(f.right, d[k]).addScaledVector(f.up, d[k + 1]); this.sph.radius = d[k + 3];
    if (l < 4 && !this.fr.intersectsSphere(this.sph)) return;
    if (l > 0 && c.distanceTo(this.cam) - d[k + 3] < this.scale * (1 << (l - 1))) { for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) this.visit(l - 1, u * 2 + a, v * 2 + b); return; }
    if (this.count >= MAX || !this.fr.intersectsSphere(this.sph)) return; const o = this.count++ * 3, A = this.nodes.array; A[o] = u * t.sz; A[o + 1] = v * t.sz; A[o + 2] = l;
  }
}
