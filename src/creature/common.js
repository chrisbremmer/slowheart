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
uniform sampler2D tHide;
// Black skin, hardly any colour of its own: what looks slate is sky. v runs 0..1, from soaked to weathered.
vec3 skinAlbedo(float v) { return mix(vec3(0.0095, 0.0110, 0.0140), vec3(0.062, 0.068, 0.081), v * v * (3.0 - 2.0 * v)); }
// What wet skin mirrors: the sky above, and below the horizon the cloud deck, gold where the sun reaches it and blue between.
// A rough surface sees both at once near the horizon, so the two run into each other instead of meeting at a line.
vec3 mirror(vec3 r, float rough) {
  float k = 0.05 + 0.60 * rough, up = smoothstep(-k, k, r.y), toSun = 0.5 + 0.5 * dot(normalize(r.xz + 1e-4), normalize(uSunDir.xz)); vec3 sky = shSky(vec3(r.x, max(r.y, 0.0) + 0.32 * k, r.z)), shade = shAmbient(vec3(0.0, 1.0, 0.0));
  float lit = texture(tHide, r.xz / (0.34 + abs(r.y)) * vec2(0.115, 0.085) + 0.23).z, cloud = mix(smoothstep(0.50, 0.66, lit), 0.30, smoothstep(0.15, 0.55, rough)); // lit clouds stand all round; without them in it wet skin mirrors an empty sky and looks dry
  sky = mix(sky, uDeckCol * (0.40 + 0.75 * toSun), 0.80 * cloud * (1.0 - 0.55 * smoothstep(0.35, 0.95, r.y)));
  vec3 c = mix(mix(shade * vec3(0.90, 0.95, 1.0), uDeckCol, (0.10 + 0.55 * toSun * toSun) * (0.5 + cloud)) * mix(1.0, 0.70, smoothstep(0.0, -0.9, r.y)), sky, up); // looking down it sees its own shadow on the deck
  c = mix(c, shAmbient(r) * 1.1, 0.70 * smoothstep(0.12, 0.55, rough)); // a rough surface gathers the bright rim of the sky from every side
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722)) + 0.20 * smoothstep(-0.2, 0.5, r.y); /* the veil of lit high cloud */ return mix(l * vec3(1.04, 0.945, 1.435), c, 0.14) * (1.35 + 1.75 * toSun * toSun); // ridges too fine to see mix gold cloud with blue sky: on black skin that is slate. The haze round the sun lights that whole side, so every ridge has a bright flank and a dark one
}
// Share of light a wet surface mirrors, for a surface of this roughness under an open sky.
float gloss(float nv, float rough, float f0) { vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04); float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y; return f0 * (r.z - 1.04 * a) + 1.04 * a + r.w; }
// Everything that shines. N, rough: the skin. Nf, fr: the water on it. film: how much of the pixel lies under water. hz: how open it lies. One mirror ray serves both.
// clear: roughness for the sky, without what was added to keep the sun's highlight from sparkling; the sky is soft enough by itself.
vec3 shine(vec3 N, vec3 Nf, vec3 V, vec3 S, float rough, float fr, float film, float hz, float clear) {
  vec3 M = normalize(mix(N, Nf, film)), c = vec3(0.0); float q = mix(clear, 0.12, film);
  if (dot(S, S) > 1e-5) c = S * (sunSpec(N, V, uSunDir, rough, 0.040) * (1.0 - film) * vec3(0.55, 0.62, 0.72) + film * wetSpec(Nf, V, uSunDir, fr));
  return c * smoothstep(0.0, 0.5, hz) + mirror(normalize(reflect(-V, M) + M * 0.45 * q), q) * gloss(max(dot(M, V), 0.0), q, mix(0.11, 0.09, film)) * hz * 1.5; // dimmer seen straight on, brighter along the outline: that is what reads as wet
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

// The repeating close-up textures, painted by bake.js. In: u (0..1), x along the body and y round it. Out: h height in metres, k, j, l.
// Hide, 36 m: long, nearly parallel, slightly wavy ridges round the body in four sizes, with sharp-floored grooves that thin out and stop, and pores between them. k: slow tone, j: grooves and pores.
export const TILE_HIDE = /* glsl */`
  vec2 w = u + vec2(0.0160 * pf(u, vec2(4, 5)) + 0.0050 * pf(u + 0.37, vec2(13, 11)) + 0.0026 * gn(u * vec2(46, 40), vec2(46, 40)), 0.010 * pf(u + 0.1, vec2(6)));
  float r1 = gn(w * vec2(90, 9), vec2(90, 9)), r2 = gn(w * vec2(182, 26) + vec2(0.5 * r1, 0.0), vec2(182, 26)), r3 = gn(w * vec2(364, 64) + vec2(0.7 * r2, 0.0), vec2(364, 64)), b1 = smoothstep(-0.10, 0.25, gn(u * vec2(24, 13) + 5.0, vec2(24, 13))), b2 = smoothstep(-0.30, 0.15, gn(u * vec2(44, 26) + 9.0, vec2(44, 26)));
  float g1 = b1 * exp(-abs(r1) * 11.0), g2 = b2 * exp(-abs(r2) * 7.0), g3 = exp(-abs(r3) * 6.0);
  float am = mix(0.30, 1.35, smoothstep(-0.25, 0.30, gn(u * vec2(7, 5) + 2.0, vec2(7, 5)))), an = mix(0.45, 1.25, smoothstep(-0.20, 0.25, gn(u * vec2(15, 11) + 6.0, vec2(15, 11)))); h = 0.0110 * r1 - 0.0095 * g1 + (0.0185 * r2 - 0.0130 * g2) * am + (0.0125 * r3 - 0.0095 * g3) * an + 0.010 * pf(u + 0.21, vec2(7));
  vec3 p = vor(u * 128.0 + 0.4 * r2, vec2(128)), q = vor(u * 56.0 + 0.4 * r1, vec2(56)); float pore = step(0.76, p.z) * smoothstep(0.24, 0.08, p.x), pit = step(0.95, q.z) * smoothstep(0.22, 0.08, q.x), bead = step(p.z, 0.10) * smoothstep(0.20, 0.0, p.x);
  h += -0.012 * pore - 0.024 * pit + 0.020 * bead; k = 0.5 + 0.5 * pf(u + 0.4, vec2(9)); j = clamp(0.60 * g1 + 0.75 * g2 + 0.40 * g3 + 0.5 * pore + 0.7 * pit, 0.0, 1.0);`;
// Water, 24 m: runnels along v that wander, thicken, break and bead; a foam lace; a slow tone, longer than it is wide.
export const TILE_WATER = /* glsl */`
  vec2 w = u + vec2(0.055 * pn(vec2(u.x * 5.0, u.y * 5.0), vec2(5)) + 0.022 * pn(vec2(u.x * 13.0, u.y * 14.0), vec2(13, 14)) + 0.006 * pn(vec2(u.x * 34.0, u.y * 40.0), vec2(34, 40)), 0.0); float s = 0.0, am = 1.0;
  for (int i = 0; i < 3; i++) { float n = i == 0 ? 12.0 : i == 1 ? 26.0 : 62.0, m = i == 0 ? 3.0 : i == 1 ? 6.0 : 13.0, g = pn(vec2(w.x * n, u.y * m) + float(i) * 7.0, vec2(n, m)), wd = 0.09 + 0.10 * (0.5 + 0.5 * pn(u * vec2(n, m * 5.0) + 3.0, vec2(n, m * 5.0))); s = max(s, am * smoothstep(wd, wd * 0.3, abs(g - 0.12)) * smoothstep(-0.25, 0.35, pn(vec2(u.x * n * 0.5, u.y * m * 2.0) + 5.0, vec2(n * 0.5, m * 2.0)))); am *= 0.72; }
  vec3 v = vor(w * vec2(34, 14), vec2(34, 14)), v2 = vor(w * vec2(90, 40), vec2(90, 40)); j = max(1.0 - smoothstep(0.02, 0.20, v.y), 0.8 * (1.0 - smoothstep(0.03, 0.26, v2.y))) * smoothstep(-0.15, 0.35, pf(u, vec2(8, 3))); k = s; l = 0.5 + 0.5 * pf(u + 0.2, vec2(20, 5));
  h = 0.05 + 0.05 * pf(w + 0.55, vec2(7, 4));`;
// Moss, 9 m: cushions and blades, and round beads for the crust of tiny shells, crowded in some places and missing in others.
export const TILE_MOSS = /* glsl */`
  vec2 w = u + 0.010 * vec2(pn(u * 30.0, vec2(30)), pn(u * 30.0 + 9.0, vec2(30))); vec3 a = vor(w * 26.0, vec2(26)), b = vor(u * 70.0, vec2(70)); float bare = smoothstep(-0.35, 0.15, pf(u + 0.83, vec2(9)));
  h = 0.22 * (0.7 - a.x) + 0.05 * (0.6 - b.x) + 0.10 * pf(u, vec2(12)) + 0.05 * pf(u + 0.2, vec2(80)); k = clamp(0.5 + 0.55 * pf(u + 0.6, vec2(10)) + 0.30 * (a.z - 0.5), 0.0, 1.0); j = max(smoothstep(0.56, 0.18, a.x + 0.10 * pn(u * 110.0, vec2(110))) * (0.45 + 0.55 * a.z), 0.7 * smoothstep(0.52, 0.16, b.x)) * bare; l = 0.5 + 0.5 * pf(u + 0.6, vec2(6));`;
