// What every material on the animal shares: the lagging fin and ribbon data, its own sun shadow map, and the wet-surface terms.
import * as THREE from 'three';
import { U, GLSL_SPINE, GLSL_NOISE, SPINE_N } from '../core/shared.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';

export const CU = { quality: 'high', uExtra: { value: null }, uShadow: { value: null }, uShadowM: { value: new THREE.Matrix4() }, uShadowOn: { value: 0 }, uHeart: { value: 0 }, tWater: { value: null }, tMoss: { value: null }, tHide: { value: null }, tSkin: { value: null }, tMark: { value: null } };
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
#define AIR_K 1.8
uniform highp sampler2DShadow uShadow; uniform mat4 uShadowM; uniform float uShadowOn;
// Shadow the animal throws on itself (its bends, fins, trees). n pushes the lookup off the surface.
float selfShadow(vec3 p, vec3 n) {
  if (uShadowOn < 0.5) return 1.0; vec4 q = uShadowM * vec4(p + n * 3.2 + uSunDir * 3.0, 1.0); vec3 c = q.xyz * 0.5 + 0.5; if (any(lessThan(c, vec3(0.002))) || any(greaterThan(c, vec3(0.998)))) return 1.0;
  float px = 1.0 / 2048.0, r = 0.0; r += texture(uShadow, c + vec3(-0.9, -0.4, 0.0) * px); r += texture(uShadow, c + vec3(0.4, -0.9, 0.0) * px); r += texture(uShadow, c + vec3(0.9, 0.4, 0.0) * px); r += texture(uShadow, c + vec3(-0.4, 0.9, 0.0) * px); return r * 0.25;
}
float ggx(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (d * d); } // times pi, since sun colour is irradiance over pi
float sunSpec(vec3 n, vec3 v, vec3 l, float rough, float f0) {
  vec3 h = normalize(v + l); float nl = max(dot(n, l), 0.0), nv = max(dot(n, v), 0.02), nh = max(dot(n, h), 0.0), vh = max(dot(v, h), 0.0), a = max(rough * rough, 0.012), k = a * 0.5 + 0.02;
  return min(ggx(nh, a) * (f0 + (1.0 - f0) * pow(max(1.0 - vh, 0.0), 5.0)) * nl / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)), 14.0);
}
// The same for open water, whose facets follow a bell curve: hot small glints and no wide golden skirt, which reads as bronze on black skin.
float wetSpec(vec3 n, vec3 v, vec3 l, float rough) {
  vec3 h = normalize(v + l); float nl = max(dot(n, l), 0.0), nv = max(dot(n, v), 0.05), nh = max(dot(n, h), 0.05), vh = max(dot(v, h), 0.0), a2 = max(rough * rough * rough * rough, 0.0004), c2 = nh * nh;
  return min(exp((c2 - 1.0) / (c2 * a2)) / (a2 * c2 * c2) * (0.02 + 0.98 * pow(max(1.0 - vh, 0.0), 5.0)) * nl / (4.0 * max(nl, nv)), 9.0);
}
// Slopes too fine for the picture do not vanish, they spread the highlight: a rough value widened by lost slope variance.
float widen(float rough, float var) { return sqrt(sqrt(rough * rough * rough * rough + min(var, 0.35))); }
float fres(float nv, float f0, float rough) { return f0 + (max(1.0 - rough, f0) - f0) * pow(1.0 - clamp(nv, 0.0, 1.0), 5.0); }
// The animal is a mile long, and the air has to say so: seen from near its head the tail is paler and bluer. Every part of it passes through the same air, thickened along the ground
// with the distance, so hide, fins, eyes and growths fade together.
vec3 crAir(vec3 col, vec3 wp) { vec3 v = wp - uCamPos; float d = length(v), c = max(dot(v, uSunDir) / max(d, 1.0), 0.0), k = 1.0 + AIR_K * smoothstep(200.0, 1600.0, d) * (1.0 - c * c); /* not toward the sun: the air there is gold, and more of it turns a far head to sand */ return shAtmosphere(col, uCamPos + vec3(v.x * k, v.y, v.z * k)); }
#define shAtmosphere crAir
`;

// ---- the one skin: hide, shoulders, arms and lids all use these, so they stay one animal ----
export const GLSL_SKIN = /* glsl */`
uniform sampler2D tHide;
// Wet black skin with a slate cast, paler where it has bleached. v runs 0..1. (Light sent back: 0.012 to 0.06.)
vec3 skinAlbedo(float v) { return mix(vec3(0.0080, 0.0115, 0.0190), vec3(0.031, 0.043, 0.069), smoothstep(0.05, 0.85, v)); }
// What a wet surface at p mirrors: the sky above, sheets of high cloud and towers that burn where they face the sun, and below the horizon the cloud deck in lumps of gold light and blue shade.
// rough: 0 a clean sheet of water, which keeps every outline; rough skin gathers all of it into one slate tone. far: 0 near by, 1 where a pixel holds most of a metre of skin: there the
// outlines are dropped as well, or a round tail draws the lit clouds out into long beige streaks like driftwood.
vec3 mirror(vec3 p, vec3 r, float rough, float far) {
  float k = 0.06 + 0.60 * rough, up = smoothstep(-k, k, r.y), soft = max(far, smoothstep(0.10, 0.45, rough)), e = mix(0.17, 0.30, soft), ca = dot(r.xz, uSunDir.xz) / (length(uSunDir.xz) * max(length(r.xz), 1e-3)); vec3 c = vec3(0.0), shade = uSH[0] * vec3(0.36, 0.47, 0.68);
  if (up > 0.0) { float y = max(r.y, 0.0); vec3 s = shSky(vec3(r.x, y + 0.30 * k, r.z)); vec2 q = r.xz / (y + 0.32);
    float b = textureLod(tHide, vec2(q.x * 0.115 + q.y * 0.06, q.y * 0.19 - q.x * 0.08) + 0.27, 3.0 + 4.0 * soft).z, low = smoothstep(0.42, 0.10, y), in0 = smoothstep(0.47 - e, 0.47 + e, b + 0.10 * low);
    s = mix(s, mix(shade * 1.7, uSunCol * mix(vec3(0.34, 0.41, 0.60), vec3(0.42, 0.48, 0.66), low) * mix(1.0, 0.55, far), smoothstep(0.52 - e, 0.52 + 2.0 * e, b + 0.10 * low) * mix(0.80, 0.30 + 0.70 * (0.5 - 0.5 * ca), low)), in0 * mix(0.85, 1.0, low)); c += up * s; }
  if (up < 1.0) { vec2 q = r.xz / max(-r.y, 0.12); float n = textureLod(tHide, q * 0.150 + 0.61, 2.5 + 4.5 * soft).z, lit = mix(smoothstep(0.50 - e, 0.50 + e, n), 0.42, 0.85 * soft);
    c += (1.0 - up) * mix(shade, uDeckCol * (1.0 - 0.3 * ca) * vec3(0.32, 0.42, 0.64), lit); } // the deck, seen from the animal: half of what lies below it is its own shadow and its own shaded side
  c = mix(c, shAmbient(r) * mix(1.0, 0.60, smoothstep(0.3, -0.6, r.y)), clamp(rough * 1.2 - 0.18, 0.0, 0.6)); return mix(dot(c, vec3(0.2126, 0.7152, 0.0722)) * vec3(0.86, 0.98, 1.30), c, mix(0.28, 0.22, soft)); // ridges finer than a pixel gather blue sky and gold cloud into one slate grey; a sheet keeps most of each
}
vec3 mirror(vec3 p, vec3 r, float rough) { return mirror(p, r, rough, 0.0); }
// Share of light sent back at this slant: least head on, nearly all of it along the skin. The climb between the two is what reads as wet; a high floor everywhere reads as grey paint.
float glaze(float c, float f0, float f1) { c = 1.0 - clamp(c, 0.0, 1.0); return f0 + (f1 - f0) * c * c * c; }
// Black skin sends blue back sooner than red, so its dull sheen is slate even beside gold light; clean water mirrors what is there. hz: how open it lies.
vec3 skinDull(vec3 p, vec3 N, vec3 V, vec3 S, float rough, float hz) {
  vec3 r = reflect(-V, N); return S * sunSpec(N, V, uSunDir, rough, 0.020) * vec3(0.16, 0.28, 0.44)
    + mirror(p, normalize(r + N * 0.35), rough) * mix(vec3(0.62, 0.72, 1.02), vec3(0.88, 0.91, 1.00), smoothstep(-0.45, 0.60, r.y)) * (0.215 + 0.66 * pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 2.6)) * hz;
}
// Skin that is damp, with sheets of water lying on it. N, rough: the skin; Nf, fr: the water; film: how much of the pixel lies under a sheet. One mirror ray serves both.
// px: metres of skin under a pixel. glint: how much of the sun's own image the water may throw (drops and facets are the caller's business).
// Head on, real water sends back a fiftieth. Here a sheet close by sends back a fifth and damp skin a twelfth, as a photographer opens up for a black animal: the sky is dim beside the sunlit
// clouds, and without that the hide is a hole in the picture. A sheet keeps the outlines of what it mirrors, so it stays glass, not paint. Far off both fall toward plain water,
// or the whole animal turns to grey cloth.
vec3 skin(vec3 p, vec3 N, vec3 Nf, vec3 V, vec3 S, float rough, float fr, float hz, float px, float film, float keep, float glint) {
  vec3 M = normalize(mix(N, Nf, film)), r = reflect(-V, M), c = vec3(0.0); float far = smoothstep(0.20, 0.80, px), ro = mix(rough, fr, film);
  float cg = 1.0 - clamp(dot(M, V), 0.0, 1.0), f0 = mix(mix(0.170, 0.060, far), mix(0.420, 0.150, far), film), f1 = mix(mix(1.25, 0.48, far), mix(1.90, 0.70, far), film), F = f0 + (f1 - f0) * cg * mix(sqrt(cg), cg * cg, far); // a broad sheen that climbs all the way round the flank, opened up as a photographer would for a black animal: the grazing ray on the shaded side ends in the bright horizon
  if (dot(S, S) > 1e-5) { c = sunSpec(N, V, uSunDir, rough, 0.020) * vec3(0.30, 0.36, 0.44) * (1.0 - 0.5 * film); if (film * glint > 0.01) c += film * glint * wetSpec(Nf, V, uSunDir, fr) * mix(vec3(1.0), vec3(0.62, 0.64, 0.68), smoothstep(0.04, 0.45, px)); }
  return keep * (S * c + mirror(p, normalize(r + M * 0.35 * (1.0 - film)), ro, far) * mix(vec3(0.80, 0.87, 1.03), vec3(0.84, 0.91, 1.06), film) * mix(vec3(0.40, 0.50, 0.74), vec3(1.0), smoothstep(-0.50, 0.25, r.y)) * F * hz); // what lies below is the lit deck, and thrown back at full strength it paints a head seen against the light the colour of sand
}
`;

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

// Two of the repeating close-up textures, painted by bake.js. In: u (0..1). Out: h height in metres, k, j, l.
// Hide, 36 m: long wavering ridges, nearly parallel to the body, broad on top with narrow valleys, as on the back of a real whale. Every size of ridge has
// the same steepness, so that some of them are always 2 to 4 pixels apart and break up the mirrored sky, near or far. They belong to the shape alone; painted on they turn to fur.
export const TILE_HIDE = /* glsl */`
  vec2 w = u + vec2(0.012, 0.016) * vec2(pf(u, vec2(4)), pf(u + 0.37, vec2(4))) + vec2(0.0, 0.0030) * pf(u + 0.7, vec2(17, 9)); float calm = 0.35 + 0.65 * smoothstep(-0.25, 0.25, pf(u + 0.91, vec2(5)));
  float r0 = pn(w * vec2(6, 13) + 31.0, vec2(6, 13)), r1 = pn(w * vec2(12, 61) + 3.0, vec2(12, 61)), r2 = pn(w * vec2(25, 149) + 7.0, vec2(25, 149)), r3 = pn(w * vec2(53, 331) + 9.0, vec2(53, 331)); r1 -= 0.45 * r1 * r1; r2 -= 0.45 * r2 * r2; r3 -= 0.45 * r3 * r3;
  h += 0.060 * r0 + (0.046 * r1 * (0.8 + 0.5 * r0) + 0.0210 * r2 * (0.8 + 0.4 * r1) + 0.0095 * r3) * calm + 0.05 * pf(u + 0.21, vec2(9));
  vec3 p = vor(u * 110.0, vec2(110)); float bead = step(0.93, p.z) * smoothstep(0.16, 0.34, pf(u + 0.63, vec2(3))); h += (0.006 + 0.012 * fract(p.z * 53.0)) * bead * sqrt(max(0.0, 1.0 - pow(p.x / (0.12 + 0.12 * fract(p.z * 91.0)), 2.0))); // warts in a few patches and of many sizes: sown evenly and alike they are goose bumps
  vec3 o = vor(u * vec2(34, 44), vec2(34, 44)); float pit = step(0.86, o.z) * smoothstep(0.075 + 0.07 * o.z, 0.03, o.x) * smoothstep(0.0, 0.22, pf(u + 0.17, vec2(4))); h -= 0.018 * pit;
  k = 0.5 + 0.5 * pf(u + 0.4, vec2(9)); j = max(0.75 * smoothstep(-0.25, -0.95, 0.55 * r1 + 0.50 * r2 + 0.25 * r3) * calm, 0.5 * pit);`;
// Marks, 30 m: in h the pale rings old barnacles leave, in k thin scratches and rakes, in j specks, in l smoke: pigment as if blown on, with a fine grain.
export const TILE_MARK = /* glsl */`
  float rg = 0.0; for (int o = 0; o < 3; o++) { float n = o == 0 ? 9.0 : o == 1 ? 15.0 : 27.0; vec2 g = u * n + float(o) * 0.37 + 0.012 * vec2(pn(u * 40.0, vec2(40)), pn(u * 40.0 + 9.0, vec2(40))), c0 = floor(g); float dens = 0.42 + 0.50 * smoothstep(-0.10, 0.35, pf(u + 0.13 * float(o), vec2(4)));
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 c = c0 + vec2(x, y); float id = h1(c + 17.0 * float(o + 1), vec2(n)); if (id > dens) continue; vec2 e = g - c - 0.5 - 0.42 * (vec2(h1(c + 5.0, vec2(n)), h1(c + 41.0, vec2(n))) * 2.0 - 1.0); float R = mix(0.20, 0.46, h1(c + 63.0, vec2(n))), an = atan(e.y, e.x), b = id / dens, d = length(e) / R * (1.0 + 0.05 * sin(an * 3.0 + b * 40.0)), st = 0.10 + 0.05 * h1(c + 23.0, vec2(n));
      float ring = smoothstep(st * 1.5, st * 0.5, abs(d - 0.84)) * (0.45 + 0.55 * smoothstep(-0.55, 0.1, pn(vec2(an * 1.5915 + b * 9.0, b * 7.0), vec2(10, 7)))), tick = 0.55 * smoothstep(0.55, 0.95, sin(an * floor(10.0 + 9.0 * b))) * smoothstep(0.35, 0.75, d) * smoothstep(0.95, 0.85, d); rg = max(rg * smoothstep(0.90, 1.0, d), max(ring, tick + 0.16 * smoothstep(1.0, 0.8, d)) * (0.25 + 0.75 * h1(c + 87.0, vec2(n)))); } }
  h = rg * 0.1;
  for (int o = 0; o < 3; o++) { float n = o == 0 ? 3.0 : o == 1 ? 6.0 : 11.0; vec2 g = u * n + 0.21 * float(o), c0 = floor(g); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 c = c0 + vec2(x, y); float id = h1(c + 7.0 * float(o + 1), vec2(n)); if (id > 0.62) continue;
      vec2 d = (g - c - 0.5 - 0.5 * (vec2(h1(c + 4.0, vec2(n)), h1(c + 8.0, vec2(n))) - 0.5)) * 30.0 / n; float an = (h1(c + 2.0, vec2(n)) - 0.5) * 2.2, l = 30.0 / n * (0.22 + 0.44 * h1(c + 6.0, vec2(n))), U = d.x * cos(an) + d.y * sin(an), v = d.y * cos(an) - d.x * sin(an) + 0.014 * U * U * (id - 0.3), wd = 0.030 + 0.045 * h1(c + 9.0, vec2(n));
      float sets = id < 0.14 ? 0.42 : 9.0, q = id < 0.14 ? v - sets * clamp(floor(v / sets + 0.5), -1.0, 2.0) : v; k = max(k, exp(-q * q / (wd * wd)) * smoothstep(l, l * 0.35, abs(U)) * (0.35 + 0.65 * h1(c + 12.0, vec2(n))) * (0.55 + 0.45 * pn(vec2(u.x * 80.0, u.y * 80.0), vec2(80)))); } }
  // Specks: a few strong ones, that stay as pale flecks in the skin, among many faint ones, that only show where they hold water and catch the light.
  vec3 a = vor(u * vec2(64, 84), vec2(64, 84)), b = vor(u * vec2(150, 190), vec2(150, 190)); float some = 0.20 + 0.80 * smoothstep(-0.02, 0.34, pf(u + 0.55, vec2(6, 9)));
  j = some * max(step(0.45, a.z) * smoothstep(0.07 + 0.13 * fract(a.z * 71.0), 0.03, a.x) * (a.z > 0.86 ? 1.0 : 0.45), step(0.66, b.z) * smoothstep(0.30, 0.12, b.x) * (b.z > 0.95 ? 0.8 : 0.45));
  vec2 q = u + 0.05 * vec2(pf(u + 0.3, vec2(5)), pf(u + 0.8, vec2(5))); l = clamp(0.5 + 0.62 * pf(q, vec2(6, 9)) + 0.10 * pn(u * vec2(190, 260), vec2(190, 260)) + 0.06 * pn(u * vec2(410, 480), vec2(410, 480)), 0.0, 1.0);`;
// Water, 24 m: runnels along v that wander, thicken, break and bead; a foam lace; where sheets of water gather; specks for the drops.
export const TILE_WATER = /* glsl */`
  vec2 w = u + vec2(0.030 * pn(vec2(u.x * 5.0, u.y * 5.0), vec2(5)) + 0.014 * pn(vec2(u.x * 13.0, u.y * 14.0), vec2(13, 14)), 0.0); float s = 0.0, am = 1.0;
  // each runnel keeps to its own column and only wavers, so none ever closes into a loop
  for (int i = 0; i < 3; i++) { float n = i == 0 ? 11.0 : i == 1 ? 25.0 : 58.0, m = i == 0 ? 5.0 : i == 1 ? 9.0 : 17.0, X = w.x * n + 0.60 * pn(vec2(w.x * n * 0.5, u.y * m) + float(i) * 7.0, vec2(n * 0.5, m)) + 0.12 * pn(vec2(w.x * n, u.y * m * 4.0), vec2(n, m * 4.0)), c = floor(X), id = h1(vec2(c, 3.0 + float(i)), vec2(n, 97.0));
    float wd = (0.05 + 0.13 * id) * (0.55 + 0.9 * h1(vec2(c, 9.0), vec2(n, 97.0)) * (0.5 + 0.5 * pn(vec2(c * 3.0, u.y * m * 3.0), vec2(n * 3.0, m * 3.0)))), on = step(0.35, id) * smoothstep(-0.30, 0.25, pn(vec2(c * 5.0 + 2.0, u.y * m), vec2(n * 5.0, m))); s = max(s, am * on * smoothstep(wd, wd * 0.35, abs(X - c - 0.5))); am *= 0.72; }
  vec3 v = vor(w * vec2(34, 14), vec2(34, 14)), v2 = vor(w * vec2(90, 40), vec2(90, 40)); j = max(1.0 - smoothstep(0.02, 0.20, v.y), 0.8 * (1.0 - smoothstep(0.03, 0.26, v2.y))) * smoothstep(-0.15, 0.35, pf(u, vec2(8, 3))); k = s;
  // l: how gladly water gathers into a sheet. Three smooth sizes and nothing finer, so that its shore is a smooth line, as surface tension draws it.
  { vec2 fw = u + 0.030 * vec2(pn(u * 4.0, vec2(4)), pn(u * 4.0 + 5.0, vec2(4))); l = 0.5 + 0.5 * (0.60 * pn(fw * vec2(5, 4) + 0.3, vec2(5, 4)) + 0.38 * pn(fw * vec2(11, 9) + 5.0, vec2(11, 9)) + 0.16 * pn(fw * vec2(27, 23) + 2.0, vec2(27, 23))); }
  // The fourth channel was empty. It now holds the same specks as the marks tile, so that drops need no texture of their own: a shoulder, which is fin and hide at once, binds sixteen without it, and that is all many cards have.
  { vec3 sa = vor(u * vec2(64, 84), vec2(64, 84)), sb = vor(u * vec2(150, 190), vec2(150, 190)); float some = 0.20 + 0.80 * smoothstep(-0.02, 0.34, pf(u + 0.55, vec2(6, 9)));
    h = 0.1 * some * max(step(0.45, sa.z) * smoothstep(0.07 + 0.13 * fract(sa.z * 71.0), 0.03, sa.x) * (sa.z > 0.86 ? 1.0 : 0.45), step(0.66, sb.z) * smoothstep(0.30, 0.12, sb.x) * (sb.z > 0.95 ? 0.8 : 0.45)); }`;
