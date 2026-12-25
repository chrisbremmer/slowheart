// What every material on the animal shares: the lagging fin and ribbon data, its own sun shadow map, and the wet-surface terms.
import * as THREE from 'three';
import { U, GLSL_SPINE, GLSL_NOISE, SPINE_N } from '../core/shared.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';

export const CU = { quality: 'high', uExtra: { value: null }, uShadow: { value: null }, uShadowM: { value: new THREE.Matrix4() }, uShadowOn: { value: 0 }, uHeart: { value: 0 }, tWater: { value: null }, tMoss: { value: null }, tHide: { value: null }, tSkin: { value: null }, tFilm: { value: null }, tMirror: { value: null } };
export const BASE_UNIFORMS = { ...LIGHT_UNIFORMS, uSpineTex: U.uSpineTex, uExtra: CU.uExtra };
export const LIT_UNIFORMS = { ...BASE_UNIFORMS, uShadow: CU.uShadow, uShadowM: CU.uShadowM, uShadowOn: CU.uShadowOn, tHide: CU.tHide, tMirror: CU.tMirror };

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
// Air between the eye and the animal. It steams, and it is a mile long: the parts far off lie in more of that air than their distance alone would give.
vec3 bodyAir(vec3 col, vec3 p) { vec3 v = p - uCamPos; return shAtmosphere(col, uCamPos + v * (1.0 + 1.3 * smoothstep(250.0, 1500.0, length(v)))); }
float ggx(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (d * d); } // times pi, since sun colour is irradiance over pi
float sunSpec(vec3 n, vec3 v, vec3 l, float rough, float f0) {
  vec3 h = normalize(v + l); float nl = max(dot(n, l), 0.0), nv = max(dot(n, v), 0.02), nh = max(dot(n, h), 0.0), vh = clamp(dot(v, h), 0.0, 1.0), a = max(rough * rough, 0.012), k = a * 0.5 + 0.02;
  return min(ggx(nh, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * nl / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)), 14.0);
}
// The same for open water, whose facets follow a bell curve: hot small glints and no wide golden skirt, which reads as bronze on black skin.
float wetSpec(vec3 n, vec3 v, vec3 l, float rough) {
  vec3 h = normalize(v + l); float nl = max(dot(n, l), 0.0), nv = max(dot(n, v), 0.05), nh = max(dot(n, h), 0.05), vh = clamp(dot(v, h), 0.0, 1.0), a2 = max(rough * rough * rough * rough, 0.0004), c2 = nh * nh;
  return min(exp((c2 - 1.0) / (c2 * a2)) / (a2 * c2 * c2) * (0.02 + 0.98 * pow(1.0 - vh, 5.0)) * nl / (4.0 * max(nl, nv)), 9.0);
}
// Slopes too fine for the picture do not vanish, they spread the highlight: a rough value widened by lost slope variance.
float widen(float rough, float var) { return sqrt(sqrt(rough * rough * rough * rough + min(var, 0.35))); }
float fres(float nv, float f0, float rough) { return f0 + (max(1.0 - rough, f0) - f0) * pow(1.0 - clamp(nv, 0.0, 1.0), 5.0); }
`;

// ---- the one skin: hide, shoulders, arms and lids all use these, so they stay one animal ----
export const GLSL_SKIN = /* glsl */`
uniform sampler2D tHide; uniform samplerCube tMirror;
// Wet black skin sends back 0.004 to 0.02 of the light. Whatever colour it seems to have is the sky, the clouds and the sun lying on it.
vec3 skinAlbedo(float v) { return mix(vec3(0.0040, 0.0047, 0.0068), vec3(0.0150, 0.0180, 0.0250), smoothstep(0.05, 0.85, v)); }
// What lies in the direction r, seen by a surface at p: sky, towers and cloud deck, painted once from the shared light (MIRROR below). blur: spread of the ray in radians.
vec3 mirror(vec3 p, vec3 r, float blur) {
  vec3 c = textureLod(tMirror, r, log2(1.0 + blur * 300.0)).rgb;
  return mix(dot(c, vec3(0.2126, 0.7152, 0.0722)) * vec3(0.80, 0.97, 1.42), c, mix(0.62, 0.30, smoothstep(0.04, 0.22, blur))); // the countless small slopes of rough skin gather gold cloud and blue sky into slate; smooth water keeps most of each
}
// Share of light sent back at this slant: almost nothing head on, nearly all of it along the skin. Head on, real water gives 0.02; lifted a little, as a photographer opens up for a black animal.
// It is this climb from black to mirror that makes skin read as wet: a floor much above 0.07 turns the animal grey and matte.
float glaze(float c, float f0, float f1, float k) { return f0 + (f1 - f0) * pow(1.0 - clamp(c, 0.0, 1.0), k); }
float glazeSkin(float c) { return glaze(c, 0.045, 0.90, 3.0); }   // skin that is only damp
float glazeFilm(float c) { return glaze(c, 0.065, 1.00, 3.0); }   // a standing film of water
// Sun on a surface whose small slopes follow a bell curve, wider one way (A) than the other (B). v: variance of the slopes. On fine ridges the light stretches into a band across them.
float sunSheen(vec3 N, vec3 A, vec3 B, vec3 V, vec2 v, float f0) {
  vec3 h = normalize(V + uSunDir); float nh = dot(N, h), nl = dot(N, uSunDir), nv = dot(N, V); if (nh < 0.05 || nl <= 0.0) return 0.0; vec2 s = vec2(dot(h, A), dot(h, B)) / nh; float n2 = nh * nh;
  return (f0 + (1.0 - f0) * pow(1.0 - clamp(dot(V, h), 0.0, 1.0), 5.0)) * exp(-0.5 * (s.x * s.x / v.x + s.y * s.y / v.y)) / (8.0 * sqrt(v.x * v.y) * n2 * n2) * nl / max(nl, max(nv, 0.05));
}
// The dull sheen alone, for lids: skin without a film of water.
vec3 skinDull(vec3 p, vec3 N, vec3 V, vec3 S, float rough, float hz) {
  float v = max(0.5 * rough * rough * rough * rough, 0.002); vec3 A = normalize(cross(N, vec3(0.31, 0.2, 0.93))); return S * min(sunSheen(N, A, cross(N, A), V, vec2(v), 0.03), 6.0) + mirror(p, reflect(-V, N), 2.0 * sqrt(v)) * glaze(dot(N, V), 0.105, 0.80, 3.0) * hz;
}
`;
// The surroundings as the skin mirrors them, for one direction d, made of nothing but the shared light: the sky; a ring of cloud towers, burning where they face the sun and slate where they stand before it;
// below, the deck in lumps of light and shade. The hard outlines of the towers are what draws flat bright islands in smooth water.
export const MIRROR = /* glsl */`
float mfb(vec3 p) { float r = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { r += a * shNoise(p); p = p * 2.03 + 7.1; a *= 0.5; } return r; }
vec3 surroundings(vec3 d) {
  float e = d.y; vec2 z = normalize(d.xz + 1e-5), sz = normalize(uSunDir.xz); float ca = dot(z, sz); vec3 c = shSky(vec3(d.x, max(e, 0.004), d.z)), shade = uSH[0] * vec3(0.30, 0.42, 0.62), glow = shSky(vec3(z.x, 0.03, z.y));
  if (e > 0.0) { vec2 q = d.xz / (0.22 + e); q = vec2(dot(q, vec2(0.8, 0.6)), dot(q, vec2(-0.6, 0.8))); float veil = smoothstep(0.40, 0.62, 0.60 * mfb(vec3(q * vec2(0.8, 2.2), 21.0)) + 0.40 * mfb(vec3(q * vec2(2.4, 9.0) + 3.0 * mfb(vec3(q * 1.3, 4.0)), 33.0))); c += veil * smoothstep(0.03, 0.22, e) * (shSunColor() * vec3(0.24, 0.26, 0.34) * (1.0 + 0.6 * max(ca, 0.0)) + shade * 0.5); } // high thin cloud, still in the sun
  float lumps = mfb(vec3(z * 5.0, e * 7.0) + 11.0), top = 0.018 + 0.42 * pow(smoothstep(0.40, 0.86, mfb(vec3(z * 1.35 + 3.7, 2.0))), 1.4) + 0.085 * (lumps - 0.5), in0 = smoothstep(-0.004, 0.004, top - e);
  float lit = smoothstep(0.28, 0.62, 0.34 - 0.42 * ca + 0.85 * (lumps - 0.45) + 0.30 * (mfb(vec3(z * 14.0, e * 17.0)) - 0.5)), rim = smoothstep(0.022, 0.0, top - e) * smoothstep(0.2, 0.95, ca);
  c = mix(c, mix(shade * 0.80 + shSunColor() * (0.46 * lit + 0.55 * rim), glow, 0.18 + 0.40 * exp(-14.0 * max(e, 0.0))), in0);
  if (e < 0.0) { vec2 q = d.xz / (0.05 - e); float n = 0.65 * mfb(vec3(q * 1.1, 5.0)) + 0.35 * mfb(vec3(q * 3.7, 9.0)), far = smoothstep(0.20, 0.02, -e); vec3 deck = mix(shade, uDeckCol * (1.0 - 0.3 * ca) * 1.15, mix(smoothstep(0.47, 0.66, n), 0.34, far)); c = mix(c, deck, smoothstep(0.0, 0.03, -e)); }
  return c;
}`;

// Depth of the animal seen from the sun, one snapped 2048 map over the whole body.
export class SelfShadow {
  constructor() {
    this.rt = new THREE.WebGLRenderTarget(2048, 2048, { depthTexture: new THREE.DepthTexture(2048, 2048, THREE.UnsignedIntType), type: THREE.UnsignedByteType, format: THREE.RedFormat });
    const d = this.rt.depthTexture; d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; CU.uShadow.value = d;
    this.scene = new THREE.Scene(); this.size = 1900; this.cam = new THREE.OrthographicCamera(-950, 950, 950, -950, 10, 4200); this.c = new THREE.Vector3(); this.x = new THREE.Vector3(); this.y = new THREE.Vector3();
  }
  add(geometry, vertexShader, uniforms, fragmentShader = 'void main(){ gl_FragColor = vec4(1.0); }') { const m = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide, colorWrite: false })); m.frustumCulled = false; this.scene.add(m); return m; }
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

// Three of the repeating close-up textures, painted by bake.js. In: u (0..1), along the body and round it. Out: h height in metres, k, j, l.
// Hide, 36 m: short, staggered wavelets that lie round the body as on a real whale's back, twice as long as wide, from 1 m to 0.1 m from crest to crest, the small ones steepest; broad crowns, narrow troughs, and soft dark hollows a few metres long. In k a slow tone, in j the troughs.
export const TILE_HIDE = /* glsl */`
  vec2 w = u + vec2(0.016 * pf(u, vec2(4)), 0.014 * pf(u + 0.37, vec2(5))), w1 = w + vec2(0.0024 * pn(u * vec2(13, 17) + 2.0, vec2(13, 17)) + 0.0012 * pn(u * vec2(29, 37) + 5.0, vec2(29, 37)), 0.0), w2 = w + vec2(0.0019 * pn(u * vec2(19, 23) + 7.0, vec2(19, 23)) + 0.0006 * pn(u * vec2(67, 71) + 1.0, vec2(67, 71)), 0.0);
  float calm = 0.62 + 0.38 * smoothstep(-0.28, 0.22, pf(u + 0.91, vec2(5))), a = gn(w1 * vec2(61, 26), vec2(61, 26)), b = 0.8 * gn(w2 * vec2(131, 57) + 7.0, vec2(131, 57)) + 0.64 * gn(w2 * vec2(109, 68) + 10.0, vec2(109, 68)), c = 0.8 * gn(w1 * vec2(263, 119) + 14.0, vec2(263, 119)) + 0.64 * gn(w1 * vec2(218, 143) + 17.0, vec2(218, 143)), d = gn(w2 * vec2(540, 270) + 21.0, vec2(540, 270)), lo = max(gn(w1 * vec2(52, 13) + 40.0, vec2(52, 13)) - 0.25, 0.0);
  a -= 0.4 * a * a; b -= 0.4 * b * b; c -= 0.4 * c * c; d -= 0.4 * d * d;
  h += (0.010 * a + 0.0100 * b + (0.0100 * c + 0.0052 * d) * (0.65 + 0.7 * smoothstep(-0.35, 0.35, pf(u + 0.34, vec2(7))))) * calm - 0.022 * lo + 0.05 * pf(u + 0.21, vec2(7)); k = 0.5 + 0.5 * pf(u + 0.4, vec2(9)); j = clamp(0.9 * smoothstep(0.10, 1.00, -0.20 * a - 0.45 * b - 0.60 * c) * calm + 1.2 * lo, 0.0, 1.0);`;
// The film of water, 32 m: long smooth swells with small ones on them, and in k how thick it lies. Where it lies thick it stands a little proud, with a rounded rim. In j the pale rings old barnacles leave.
export const TILE_FILM = /* glsl */`
  vec2 w = u + 0.028 * vec2(pf(u, vec2(4)), pf(u + 0.37, vec2(4))) + 0.0040 * vec2(pf(u + 0.1, vec2(23)), pf(u + 0.6, vec2(23))); k = 0.5 + 0.40 * (0.62 * gn(w * vec2(7, 5), vec2(7, 5)) + 0.40 * gn(w * vec2(16, 12) + 5.0, vec2(16, 12)) + 0.13 * gn(w * vec2(41, 31) + 2.0, vec2(41, 31))); // its shore is a smooth line, as surface tension draws it
  h = 0.130 * gn(w * vec2(6, 8), vec2(6, 8)) + 0.046 * gn(w * vec2(14, 20) + 3.0, vec2(14, 20)) + 0.014 * gn(w * vec2(34, 49) + 9.0, vec2(34, 49)) + 0.0035 * gn(u * vec2(90, 120), vec2(90, 120)) + 0.030 * smoothstep(0.44, 0.58, k); j = rings(u, 11.0, 17.0);`;
// Rings of white skin where barnacles sat: broken, of every size, some with the marks of the plates still in them.
export const RINGS = /* glsl */`
float rings(vec2 u, float n0, float n1) {
  float rg = 0.0; for (int o = 0; o < 2; o++) { float n = o == 0 ? n0 : n1; vec2 g = u * n + float(o) * 0.37 + 0.045 * vec2(pn(u * 22.0, vec2(22)), pn(u * 22.0 + 9.0, vec2(22))), c0 = floor(g);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 c = c0 + vec2(x, y); float id = h1(c + 17.0 * float(o + 1), vec2(n)); if (id < 0.45) continue; vec2 e = g - c - 0.5 - 0.40 * (vec2(h1(c + 5.0, vec2(n)), h1(c + 41.0, vec2(n))) * 2.0 - 1.0); float R = mix(0.09, 0.50, pow(h1(c + 63.0, vec2(n)), 2.2)), d = length(e * vec2(1.0, 1.0 + 0.25 * (id - 0.6))) / R, an = atan(e.y, e.x), st = 0.13 + 0.07 * h1(c + 23.0, vec2(n)), wob = 0.05 * pn(u * 90.0, vec2(90));
      float ring = smoothstep(st * 1.35, st * 0.55, abs(d - 0.86 + wob)) * (0.10 + 0.90 * smoothstep(-0.35, 0.25, pn(vec2(an * 1.5915 + id * 9.0, id * 7.0) , vec2(10, 7)))), tick = 0.12 * smoothstep(0.2, 0.9, sin(an * floor(9.0 + 8.0 * id))) * smoothstep(0.40, 0.75, d) * smoothstep(0.95, 0.85, d); rg = mix(rg, max(ring, tick + 0.10 * smoothstep(1.0, 0.8, d)) * (0.10 + 0.90 * h1(c + 87.0, vec2(n))), smoothstep(1.08, 0.98, d)); } }
  return rg;
}`;
// Water, 24 m: runnels along v that wander, thicken, break and bead; a foam lace; a slow tone; and in l the pale rings old barnacles leave.
export const TILE_WATER = /* glsl */`
  vec2 w = u + vec2(0.055 * pn(vec2(u.x * 5.0, u.y * 5.0), vec2(5)) + 0.022 * pn(vec2(u.x * 13.0, u.y * 14.0), vec2(13, 14)) + 0.006 * pn(vec2(u.x * 34.0, u.y * 40.0), vec2(34, 40)), 0.0); float s = 0.0, am = 1.0;
  for (int i = 0; i < 3; i++) { float n = i == 0 ? 12.0 : i == 1 ? 26.0 : 62.0, m = i == 0 ? 3.0 : i == 1 ? 6.0 : 13.0, g = pn(vec2(w.x * n, u.y * m) + float(i) * 7.0, vec2(n, m)), wd = 0.09 + 0.10 * (0.5 + 0.5 * pn(u * vec2(n, m * 5.0) + 3.0, vec2(n, m * 5.0))); s = max(s, am * smoothstep(wd, wd * 0.3, abs(g - 0.12)) * smoothstep(-0.25, 0.35, pn(vec2(u.x * n * 0.5, u.y * m * 2.0) + 5.0, vec2(n * 0.5, m * 2.0)))); am *= 0.72; }
  vec3 v = vor(w * vec2(34, 14), vec2(34, 14)), v2 = vor(w * vec2(90, 40), vec2(90, 40)); j = max(1.0 - smoothstep(0.02, 0.20, v.y), 0.8 * (1.0 - smoothstep(0.03, 0.26, v2.y))) * smoothstep(-0.15, 0.35, pf(u, vec2(8, 3))); k = s; l = 0.5 + 0.5 * pf(u + 0.2, vec2(20, 5));
  h = 0.1 * rings(u, 8.0, 13.0);`;
