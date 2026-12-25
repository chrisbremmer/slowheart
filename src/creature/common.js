// What every material on the animal shares: the lagging fin and ribbon data, its own sun shadow map, and the wet-surface terms.
import * as THREE from 'three';
import { U, GLSL_SPINE, GLSL_NOISE, SPINE_N } from '../core/shared.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';

export const CU = { quality: 'high', uExtra: { value: null }, uShadow: { value: null }, uShadowM: { value: new THREE.Matrix4() }, uShadowOn: { value: 0 }, uHeart: { value: 0 }, tWater: { value: null }, tMoss: { value: null }, tHide: { value: null }, tSkin: { value: null } };
export const BASE_UNIFORMS = { ...LIGHT_UNIFORMS, uSpineTex: U.uSpineTex, uExtra: CU.uExtra };
export const LIT_UNIFORMS = { ...BASE_UNIFORMS, uShadow: CU.uShadow, uShadowM: CU.uShadowM, uShadowOn: CU.uShadowOn, tHide: CU.tHide };

export const GLSL_ATTACH = GLSL_SPINE + /* glsl */`
uniform highp sampler2D uExtra;
vec4 exRow(float s, int row, int n) { float f = clamp(s, 0.0, 1.0) * float(n - 1); int i = int(min(floor(f), float(n - 2))); float t = f - float(i);
  vec4 b = texelFetch(uExtra, ivec2(i, row), 0), c = texelFetch(uExtra, ivec2(i + 1, row), 0), a = i == 0 ? 2.0 * b - c : texelFetch(uExtra, ivec2(i - 1, row), 0), d = i == n - 2 ? 2.0 * c - b : texelFetch(uExtra, ivec2(i + 2, row), 0);
  return b + 0.5 * t * (c - a + t * (2.0 * a - 5.0 * b + 4.0 * c - d + t * (3.0 * (b - c) + d - a))); }
float shDry(float s) { float f = clamp(s, 0.0, 1.0) * ${(SPINE_N - 1).toFixed(1)}; int i = int(f); return mix(texelFetch(uExtra, ivec2(i, 0), 0).w, texelFetch(uExtra, ivec2(min(i + 1, ${SPINE_N - 1}), 0), 0).w, fract(f)); }
`;
export const GLSL_LIT = GLSL_NOISE + GLSL_LIGHT + /* glsl */`
uniform highp sampler2DShadow uShadow; uniform mat4 uShadowM; uniform float uShadowOn;
// Shadow the animal throws on itself (its bends, fins, trees). n pushes the lookup off the surface.
float selfShadow(vec3 p, vec3 n) {
  if (uShadowOn < 0.5) return 1.0; vec4 q = uShadowM * vec4(p + n * 3.2 + uSunDir * 3.0, 1.0); vec3 c = q.xyz * 0.5 + 0.5; if (any(lessThan(c, vec3(0.002))) || any(greaterThan(c, vec3(0.998)))) return 1.0;
  float px = 1.0 / 2048.0, r = 0.0; r += texture(uShadow, c + vec3(-0.9, -0.4, 0.0) * px); r += texture(uShadow, c + vec3(0.4, -0.9, 0.0) * px); r += texture(uShadow, c + vec3(0.9, 0.4, 0.0) * px); r += texture(uShadow, c + vec3(-0.4, 0.9, 0.0) * px); return r * 0.25;
}
float ggx(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (d * d); } // times pi, since sun colour is irradiance over pi
float sunSpec(vec3 n, vec3 v, vec3 l, float rough, float f0) {
  vec3 h = normalize(v + l); float nl = max(dot(n, l), 0.0), nv = max(dot(n, v), 0.02), nh = max(dot(n, h), 0.0), vh = max(dot(v, h), 0.0), a = max(rough * rough, 0.012), k = a * 0.5 + 0.02;
  return min(ggx(nh, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * nl / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)), 14.0);
}
// The same for open water, whose facets follow a bell curve: hot small glints and no wide golden skirt, which reads as bronze on black skin.
float wetSpec(vec3 n, vec3 v, vec3 l, float rough) {
  vec3 h = normalize(v + l); float nl = max(dot(n, l), 0.0), nv = max(dot(n, v), 0.05), nh = max(dot(n, h), 0.05), vh = max(dot(v, h), 0.0), a2 = max(rough * rough * rough * rough, 0.0004), c2 = nh * nh;
  return min(exp((c2 - 1.0) / (c2 * a2)) / (a2 * c2 * c2) * (0.02 + 0.98 * pow(1.0 - vh, 5.0)) * nl / (4.0 * max(nl, nv)), 9.0);
}
// Slopes too fine for the picture do not vanish, they spread the highlight: a rough value widened by lost slope variance.
float widen(float rough, float var) { return sqrt(sqrt(rough * rough * rough * rough + min(var, 0.35))); }
float fres(float nv, float f0, float rough) { return f0 + (max(1.0 - rough, f0) - f0) * pow(1.0 - clamp(nv, 0.0, 1.0), 5.0); }
`;

// ---- the one skin: hide, shoulders, arms and lids all use these, so they stay one animal ----
export const GLSL_SKIN = /* glsl */`
uniform sampler2D tHide;
// Wet black skin with a slate cast, paler where it has bleached. v runs 0..1. (Light sent back: 0.012 to 0.06.)
vec3 skinAlbedo(float v) { return mix(vec3(0.0080, 0.0115, 0.0190), vec3(0.031, 0.043, 0.069), smoothstep(0.05, 0.85, v)); }
// What a wet surface at p mirrors: the sky above, and below the horizon the cloud deck, gold where the sun reaches it and blue where towers shade it.
// A rough or rippled surface sees both at once near the horizon, so the two run into each other instead of meeting at a line.
vec3 mirror(vec3 p, vec3 r, float rough) {
  float k = 0.10 + 0.60 * rough, up = smoothstep(-k, k, r.y); vec3 c = vec3(0.0);
  if (up > 0.0) c += up * shSky(vec3(r.x, max(r.y, 0.0) + 0.30 * k, r.z));
  if (up < 1.0) { vec2 hit = p.xz + r.xz * min(max(p.y - 40.0, 0.0) / max(-r.y, 0.10), 3000.0); float lit = shCloudShadow(vec3(hit, 90.0).xzy); lit *= mix(smoothstep(0.30, 0.62, textureLod(tHide, hit / 5200.0, 2.0 + 5.0 * rough).z), 0.55, smoothstep(0.1, 0.6, rough));
    c += (1.0 - up) * mix(shAmbient(vec3(0.0, 1.0, 0.0)) * vec3(0.55, 0.66, 0.85), shSky(vec3(r.x, min(r.y, 0.0) - 0.16, r.z)) * vec3(0.62, 0.76, 1.00), 0.90 * lit); }
  c = mix(c, shAmbient(r) * mix(1.0, 0.60, smoothstep(0.3, -0.6, r.y)), clamp(rough * 1.2 - 0.18, 0.0, 0.6)); return mix(dot(c, vec3(0.2126, 0.7152, 0.0722)) * vec3(0.88, 0.98, 1.32), c, 0.60); // from below, half of it is the animal's own shaded side; ridges finer than a pixel gather blue sky and gold cloud into one slate grey
}
// Black skin sends blue back sooner than red, so its dull sheen is slate even beside gold light; clean water mirrors what is there. hz: how open it lies.
vec3 skinDull(vec3 p, vec3 N, vec3 V, vec3 S, float rough, float hz) {
  vec3 r = reflect(-V, N); return S * sunSpec(N, V, uSunDir, rough, 0.020) * vec3(0.16, 0.28, 0.44)
    + mirror(p, normalize(r + N * 0.35), rough) * mix(vec3(0.62, 0.72, 1.02), vec3(0.88, 0.91, 1.00), smoothstep(-0.45, 0.60, r.y)) * (0.215 + 0.66 * pow(1.0 - max(dot(N, V), 0.0), 2.6)) * hz;
}
// Skin under a broken film of water. N, rough: the skin; Nf, fr: the water on it; film: how much of the pixel is under water. One mirror ray serves both.
// px: metres of skin under a pixel. Far off, the glints of a broken film add up to very little.
vec3 skin(vec3 p, vec3 N, vec3 Nf, vec3 V, vec3 S, float rough, float fr, float hz, float px, float film, float keep, float glint) {
  vec3 M = normalize(mix(N, Nf, film)), r = reflect(-V, M), c = vec3(0.0); float g = 1.0 - max(dot(M, V), 0.0), far = mix(1.0, 0.46, smoothstep(0.12, 0.80, px)); // from afar the dents hide each other at the limb: it never becomes a full mirror, which looks like glass
  if (dot(S, S) > 1e-5) { if (film < 0.99) c = sunSpec(N, V, uSunDir, rough, 0.020) * vec3(0.16, 0.28, 0.44) * (1.0 - film); if (film > 0.01) c += film * glint * wetSpec(Nf, V, uSunDir, fr) * mix(vec3(1.0), vec3(0.50, 0.52, 0.56), smoothstep(0.04, 0.45, px)); }
  return keep * (S * c + mirror(p, normalize(r + M * 0.35 * (1.0 - film)), mix(rough, fr, film)) * mix(vec3(0.62, 0.72, 1.02), vec3(0.90, 0.92, 1.00), smoothstep(-0.45, 0.60, r.y)) * mix(0.070 + 0.85 * far * pow(g, 2.5), 0.120 + 1.40 * far * pow(g, 2.0), film) * hz); // bare skin between the sheets of water is nearly black
}
`;

// Depth of the animal seen from the sun, one snapped 2048 map over the whole body.
export class SelfShadow {
  constructor() {
    this.rt = new THREE.WebGLRenderTarget(2048, 2048, { depthTexture: new THREE.DepthTexture(2048, 2048, THREE.UnsignedIntType), type: THREE.UnsignedByteType, format: THREE.RedFormat });
    const d = this.rt.depthTexture; d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; CU.uShadow.value = d;
    this.scene = new THREE.Scene(); this.size = 1900; this.cam = new THREE.OrthographicCamera(-950, 950, 950, -950, 10, 4200); this.c = new THREE.Vector3(); this.x = new THREE.Vector3(); this.y = new THREE.Vector3();
  }
  add(geometry, vertexShader, uniforms, fragmentShader = 'void main(){ gl_FragColor = vec4(1.0); }') { const m = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide })); m.frustumCulled = false; this.scene.add(m); return m; }
  update(renderer, spine, sun) {
    const d = spine.data, N = SPINE_N; let ax = 1e9, ay = 1e9, az = 1e9, bx = -1e9, by = -1e9, bz = -1e9;
    this.x.set(-sun.z, 0, sun.x).normalize(); this.y.crossVectors(sun, this.x).normalize(); if (this.y.y < 0) this.y.negate();
    for (let i = 0; i < N; i++) { const X = d[i * 4], Y = Math.max(d[i * 4 + 1], -160), Z = d[i * 4 + 2], u = X * this.x.x + Y * this.x.y + Z * this.x.z, v = X * this.y.x + Y * this.y.y + Z * this.y.z, w = X * sun.x + Y * sun.y + Z * sun.z; ax = Math.min(ax, u); bx = Math.max(bx, u); ay = Math.min(ay, v); by = Math.max(by, v); az = Math.min(az, w); bz = Math.max(bz, w); }
    const px = this.size / 2048, u = Math.round((ax + bx) / 2 / px) * px, v = Math.round((ay + by) / 2 / px) * px, w = (az + bz) / 2;
    this.c.set(0, 0, 0).addScaledVector(this.x, u).addScaledVector(this.y, v).addScaledVector(sun, w); this.cam.position.copy(this.c).addScaledVector(sun, 2100); this.cam.up.copy(this.y); this.cam.lookAt(this.c); this.cam.updateMatrixWorld();
    CU.uShadowM.value.multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse); CU.uShadowOn.value = 1;
    const o = renderer.getRenderTarget(); renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(this.scene, this.cam); renderer.setRenderTarget(o);
  }
}

// Two of the repeating close-up textures, painted by bake.js. In: u (0..1). Out: h height in metres, k, j, l.
// Hide, 36 m: smooth rounded dents and swells, longer along the body than round it, as on a rubber skin with water running over it. Nothing
// here may be a thin crest or a polygon: crests read as fur and polygons as leather. A few beads and pores.
export const TILE_HIDE = /* glsl */`
  vec2 w = u + 0.020 * vec2(pf(u, vec2(5)), pf(u + 0.37, vec2(5))) + 0.004 * vec2(pf(u + 0.1, vec2(18)), pf(u + 0.7, vec2(18))); float calm = 0.35 + 0.65 * smoothstep(-0.30, 0.25, pf(u + 0.91, vec2(6)));
  float r0 = pn(w * vec2(9, 19) + 31.0, vec2(9, 19)), r1 = pn(w * vec2(20, 43) + 3.0, vec2(20, 43)), r2 = pn(w * vec2(51, 97) + 7.0, vec2(51, 97)), r3 = pn(w * vec2(118, 205) + 9.0, vec2(118, 205));
  h += (0.080 * r0 + 0.040 * r1 * (0.8 + 0.5 * r0) + 0.014 * r2 * (0.8 + 0.6 * r1) + 0.0045 * r3) * calm + 0.10 * pf(u + 0.21, vec2(11));
  vec3 p = vor(u * 70.0, vec2(70)); float bead = step(0.90, p.z) * smoothstep(0.02, 0.25, pf(u + 0.63, vec2(5))); h += 0.050 * bead * sqrt(max(0.0, 1.0 - pow(p.x / 0.27, 2.0)));
  vec3 q = vor(u * 150.0, vec2(150)); h -= 0.030 * step(0.86, q.z) * (1.0 - smoothstep(0.06, 0.24, q.x)); k = 0.5 + 0.5 * pf(u + 0.4, vec2(9)); j = 0.8 * smoothstep(0.10, -0.55, 0.45 * r1 + 0.45 * r2 + 0.35 * r0) * calm;`;
// Water, 24 m: runnels along v that wander, thicken, break and bead; a foam lace; a slow tone; and in l the pale rings old barnacles leave.
export const TILE_WATER = /* glsl */`
  vec2 w = u + vec2(0.030 * pn(vec2(u.x * 5.0, u.y * 5.0), vec2(5)) + 0.014 * pn(vec2(u.x * 13.0, u.y * 14.0), vec2(13, 14)), 0.0); float s = 0.0, am = 1.0;
  // each runnel keeps to its own column and only wavers, so none ever closes into a loop
  for (int i = 0; i < 3; i++) { float n = i == 0 ? 11.0 : i == 1 ? 25.0 : 58.0, m = i == 0 ? 5.0 : i == 1 ? 9.0 : 17.0, X = w.x * n + 0.60 * pn(vec2(w.x * n * 0.5, u.y * m) + float(i) * 7.0, vec2(n * 0.5, m)) + 0.12 * pn(vec2(w.x * n, u.y * m * 4.0), vec2(n, m * 4.0)), c = floor(X), id = h1(vec2(c, 3.0 + float(i)), vec2(n, 97.0));
    float wd = (0.05 + 0.13 * id) * (0.55 + 0.9 * h1(vec2(c, 9.0), vec2(n, 97.0)) * (0.5 + 0.5 * pn(vec2(c * 3.0, u.y * m * 3.0), vec2(n * 3.0, m * 3.0)))), on = step(0.35, id) * smoothstep(-0.30, 0.25, pn(vec2(c * 5.0 + 2.0, u.y * m), vec2(n * 5.0, m))); s = max(s, am * on * smoothstep(wd, wd * 0.35, abs(X - c - 0.5))); am *= 0.72; }
  vec3 v = vor(w * vec2(34, 14), vec2(34, 14)), v2 = vor(w * vec2(90, 40), vec2(90, 40)); j = max(1.0 - smoothstep(0.02, 0.20, v.y), 0.8 * (1.0 - smoothstep(0.03, 0.26, v2.y))) * smoothstep(-0.15, 0.35, pf(u, vec2(8, 3))); k = s; l = 0.5 + 0.5 * pf(u + 0.2, vec2(20, 5));
  float rg = 0.0; for (int o = 0; o < 2; o++) { float n = o == 0 ? 8.0 : 13.0; vec2 g = u * n + float(o) * 0.37 + 0.020 * vec2(pn(u * 22.0, vec2(22)), pn(u * 22.0 + 9.0, vec2(22))), c0 = floor(g);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 c = c0 + vec2(x, y); float id = h1(c + 17.0 * float(o + 1), vec2(n)); if (id < 0.66) continue; vec2 e = g - c - 0.5 - 0.40 * (vec2(h1(c + 5.0, vec2(n)), h1(c + 41.0, vec2(n))) * 2.0 - 1.0); float R = mix(0.09, 0.50, pow(h1(c + 63.0, vec2(n)), 2.2)), d = length(e * vec2(1.0, 1.0 + 0.25 * (id - 0.6))) / R, an = atan(e.y, e.x), st = 0.13 + 0.07 * h1(c + 23.0, vec2(n)), wob = 0.025 * pn(u * 90.0, vec2(90));
      float ring = smoothstep(st * 1.35, st * 0.55, abs(d - 0.86 + wob)) * (0.10 + 0.90 * smoothstep(-0.35, 0.25, pn(vec2(an * 1.5915 + id * 9.0, id * 7.0) , vec2(10, 7)))), tick = 0.40 * smoothstep(0.2, 0.9, sin(an * floor(9.0 + 8.0 * id))) * smoothstep(0.40, 0.75, d) * smoothstep(0.95, 0.85, d); rg = mix(rg, max(ring, tick + 0.10 * smoothstep(1.0, 0.8, d)) * (0.10 + 0.90 * h1(c + 87.0, vec2(n))), smoothstep(1.08, 0.98, d)); } }
  h = rg * 0.1;`;
