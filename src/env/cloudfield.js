// The cloudscape as a sculpted solid: a periodic distance field, baked on the GPU in build().
// Towers are grown on the CPU as spheres budding from spheres and splatted into the field with a smooth union; the deck is a
// bumpy height field with canyons. Out of that solid come a far-distance volume (big safe steps), a sunlight volume
// (optical depth toward the sun) and a sky-openness volume, so the renderer never needs long light marches.
import * as THREE from 'three';
import { SUN_DIR } from '../core/shared.js';
import { TILE, Y0, Y1 } from './lighting.js';
import { pass, draw, target, volume, mipmap, rng, GLSL_TILE_NOISE } from './pass.js';

const NX = 1024, NY = 80, K = 13, PAD = 112;                  // field: 16 m x 18 m voxels
const FX = 256, FY = 40, FLAT = 8;                           // far-distance volume: 64 m x 36 m. g: heights count FLAT-fold, for level rays
const LX = 512, LY = 48;                                     // light volume: 32 m x 30 m
export const D_LO = -72, D_HI = 120, LOBE_MEAN = 0.56;
export const SIGMA = 0.10;                                  // extinction inside solid cloud, per metre

// ---- towers -------------------------------------------------------------------------------------------------------------
function growTower(out, r, X, Z, R, H, lean) {
  const turrets = 3 + Math.round(R / 130), la = r() * 6.283, lx = Math.cos(la) * lean, lz = Math.sin(la) * lean;
  for (let i = 0; i < turrets; i++) {
    const a = i * 2.4 + r() * 1.2, off = i ? R * (0.3 + 0.62 * Math.sqrt(i / turrets)) * (0.8 + 0.4 * r()) : 0, top = i ? H * (1 - 0.72 * off / R) * (0.62 + 0.5 * r()) : H, rb = R * (0.27 + 0.13 * r()) * (i ? 1 : 1.12);
    let y = -160, wx = 0, wz = 0; const cx = X + Math.cos(a) * off, cz = Z + Math.sin(a) * off;
    for (let g = 0; g < 14; g++) {
      const t = Math.min(1, Math.max(0, y / Math.max(top, 1))), q = rb * (1.05 - 0.42 * t) * (0.82 + 0.4 * r());
      if (y + q > top) { if (g) y = Math.max(-160, top - q); }
      const s = [cx + wx + lx * Math.max(y, 0), y, cz + wz + lz * Math.max(y, 0), q]; out.push(s); bud(out, r, s, 0);
      if (y + q >= top - 1) break;
      y += q * 0.85; wx += (r() - 0.5) * q * 0.7; wz += (r() - 0.5) * q * 0.7;
    }
  }
}
function bud(out, r, s, gen) {
  const n = gen ? 5 : 11;
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + r() * 1.5, up = -0.25 + 1.25 * Math.sqrt((i + r()) / n), c = Math.sqrt(Math.max(0, 1 - up * up)), q = s[3] * (gen ? 0.36 + 0.2 * r() : 0.34 + 0.24 * r());
    if (q < 24) continue; const d = s[3] * (0.82 + 0.16 * r());
    const b = [s[0] + Math.cos(a) * c * d, s[1] + up * d, s[2] + Math.sin(a) * c * d, q]; if (b[1] + b[3] < -120) continue;
    out.push(b); if (gen < 1) bud(out, r, b, gen + 1);
  }
}
// Placement is directed near the start, where the opening plays, and random but spaced everywhere else.
export function growTowers() {
  const r = rng(9041), out = [], list = [
    [-3300, -4300, 1000, 780], [-1500, -8000, 900, 660], [1350, -7300, 620, 520], [3300, -3700, 560, 400], [6300, -5200, 950, 740],
    [-4300, 1900, 1100, 770], [-2300, -1500, 430, 330], [-1900, 5200, 800, 640], [2500, 2700, 520, 360], [5900, 700, 700, 560], [-6200, -900, 800, 700], [7600, -2500, 500, 470],
  ];
  const near = (x, z, a, b) => { let dx = Math.abs(x - a), dz = Math.abs(z - b); dx = Math.min(dx, TILE - dx); dz = Math.min(dz, TILE - dz); return Math.hypot(dx, dz); };
  const slope = SUN_DIR.y / Math.hypot(SUN_DIR.x, SUN_DIR.z), sx = SUN_DIR.x / Math.hypot(SUN_DIR.x, SUN_DIR.z), sz = SUN_DIR.z / Math.hypot(SUN_DIR.x, SUN_DIR.z);
  const ok = (x, z, R, H) => {
    if (list.some(t => near(x, z, t[0], t[1]) < (R + t[2]) * 1.15)) return false;
    for (let c = 600; c > -5200; c -= 300) { const dx = x + 90, dz = z - c; if (Math.hypot(dx, dz) < R + 650) return false; const along = dx * sx + dz * sz, side = Math.abs(dx * sz - dz * sx); if (along > 0 && side < R + 300 && H - along * slope > 60) return false; }
    return true;
  };
  for (let i = 0; i < 900 && list.length < 46; i++) { const big = r() < 0.4, x = (r() - 0.5) * TILE, z = (r() - 0.5) * TILE, R = big ? 550 + 500 * r() : 260 + 260 * r(), H = big ? 400 + 380 * r() : 160 + 260 * r(); if (ok(x, z, R, H)) list.push([x, z, R, H]); }
  for (let i = 0, n = 0; i < 1500 && n < 130; i++) { const x = (r() - 0.5) * TILE, z = (r() - 0.5) * TILE, R = 130 + 170 * r(), H = 60 + 150 * r(); if (Math.abs(x + 90) < 420 && z < 700 && z > -5000) continue; list.push([x, z, R, H]); n++; }
  for (const [x, z, R, H] of list) growTower(out, r, x, z, R, H, 0.12 + 0.2 * r());
  return out;
}

// ---- shaders shared with the renderer -----------------------------------------------------------------------------------
export const FIELD_UNIFORMS = { tMac: { value: null }, tFar: { value: null }, tLobe: { value: null } };
export const GLSL_FIELD = /* glsl */`
uniform highp sampler3D tMac, tFar, tLobe;
const float SIGMA = ${SIGMA.toFixed(4)};
float macro(vec3 p) { return textureLod(tMac, shVolUv(p), 0.0).r * ${(D_HI - D_LO).toFixed(1)} + ${D_LO.toFixed(1)}; }
const mat3 LR = mat3(0.36, 0.48, -0.80, -0.80, 0.60, 0.0, 0.48, 0.64, 0.60);
`;
const NOISE = GLSL_TILE_NOISE;
const HEAD = 'precision highp float; precision highp sampler3D; layout(location=0) out vec4 o;\n';
const uvw = `const float TILE = ${TILE.toFixed(1)}, Y0 = ${Y0.toFixed(1)}, YH = ${(Y1 - Y0).toFixed(1)};\n`;

export function bakeField(renderer) {
  // Deck height, periodic. r height, g base height, b metres inside the edge of an opening (negative outside).
  const deck = target(1024, 1024, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  const mDeck = pass({}, HEAD + NOISE + `void main(){ vec2 p = vUv;
    vec2 w = p + 0.010 * vec2(tNoise2(p * 7., 7, 3), tNoise2(p * 7., 7, 4)) + 0.0035 * vec2(tNoise2(p * 31., 31, 5), tNoise2(p * 31., 31, 6));
    float rough = smoothstep(-0.35, 0.35, tNoise2(p * 6., 6, 8));
    // Calmer along the flight line of the opening, so the glider starts in clear air.
    vec2 m = (p - .5) * 16384. - vec2(0., -2300.); float calm = 1. - .6 * smoothstep(1.35, .7, length(m / vec2(1100., 3600.)));
    float h = 150. * tNoise2(p * 5., 5, 1) + 110. * tNoise2(w * 12., 12, 2), roll = smoothstep(-.05, .3, tNoise2(p * 4., 4, 41));
    h += 34. * roll * sin(6.2831853 * dot(w, vec2(19., -14.)) + 2.2 * tNoise2(w * 8., 8, 42));
    h += mix(45., 120., rough) * (tBump2(w * 13., 13, 11) - .5) + mix(40., 85., rough) * (tBump2(w * 29., 29, 12) - .5); h *= calm;
    h += mix(24., 52., rough) * (tBump2(w * 61., 61, 13) - .5) + mix(14., 32., rough) * (tBump2(w * 127., 127, 14) - .5) - 42.;
    float c = tNoise2(w * 9., 9, 21) + 0.35 * tNoise2(w * 23., 23, 22), open = smoothstep(0.05, 0.32, tNoise2(p * 5., 5, 23));
    float gap = max(min((.055 - abs(c)) * 1300., (open - .6) * 420.), (-.60 - c) * 900.);
    // Two openings beside the first minute's flight, for a look down at the sea.
    vec2 q = (w - .5) * 16384.; q += 420. * vec2(tNoise2(p * 26., 26, 51), tNoise2(p * 26., 26, 52)) + 230. * vec2(tNoise2(p * 61., 61, 53), tNoise2(p * 61., 61, 54)) + 110. * vec2(tNoise2(p * 137., 137, 55), tNoise2(p * 137., 137, 56));
    float ra = length((q - vec2(-360., -1050.)) / vec2(230., 520.)), rb = length((q - vec2(780., -2700.)) / vec2(330., 800.));
    gap = max(gap, max((1. - ra) * 260., (1. - rb) * 340.));
    o = vec4(h, -330. + 70. * tNoise2(w * 17., 17, 31), gap, 1.); }`);
  draw(renderer, mDeck, deck);

  // Sphere splats: each writes exp(-distance / K), summed, for a smooth union of any number of spheres.
  const base = growTowers(), all = [];
  for (const s of base) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const x = s[0] + i * TILE, z = s[2] + j * TILE, e = s[3] + PAD; if (x + e > -TILE / 2 && x - e < TILE / 2 && z + e > -TILE / 2 && z - e < TILE / 2) all.push([x, s[1], z, s[3]]); }
  all.sort((a, b) => a[1] - a[3] - b[1] + b[3]);
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aS', new THREE.InstancedBufferAttribute(new Float32Array(all.flat()), 4)); g.instanceCount = all.length;
  const mSplat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { uY: { value: 0 } }, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
    vertexShader: `in vec4 aS; uniform float uY; out vec3 q; flat out float r; void main(){ float dy = uY - aS.y, e = aS.w + ${PAD.toFixed(1)}, h = sqrt(max(e * e - dy * dy, 0.0)); q = vec3(position.xy * h, dy); r = aS.w;
      gl_Position = h > 0.0 ? vec4((aS.xz + position.xy * h) / ${(TILE / 2).toFixed(1)}, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: `precision highp float; in vec3 q; flat in float r; layout(location=0) out vec4 o; void main(){ float d = length(q) - r; o = vec4(d > ${PAD.toFixed(1)} ? 0.0 : exp(-max(d, -${(6.5 * K).toFixed(1)}) / ${K.toFixed(1)})); }` });
  const sm = new THREE.Mesh(g, mSplat), ss = new THREE.Scene(), cam = new THREE.Camera(); sm.frustumCulled = false; ss.add(sm);
  const layer = target(NX, NX, { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const mac = volume(NX, NX, NY, { format: THREE.RedFormat });
  const mRes = pass({ tE: { value: layer.texture }, tDeck: { value: deck.texture }, uY: { value: 0 } }, HEAD + NOISE + `uniform sampler2D tE, tDeck; uniform float uY;
    void main(){ vec2 e = vec2(1. / 1024., 0.); vec4 k = texture(tDeck, vUv); float h = k.r;
      vec2 g = vec2(texture(tDeck, vUv + e.xy).r - texture(tDeck, vUv - e.xy).r, texture(tDeck, vUv + e.yx).r - texture(tDeck, vUv - e.yx).r) / 32.;
      float d = (uY - h) / sqrt(1. + min(dot(g, g), 9.));
      if (k.b > -190.) {   // openings in the deck (towers stay whole): ragged walls, wider at the top, with ledges
        vec3 q = vec3(vUv, uY / 16384.); float w = k.b + clamp(uY + 170., -200., 260.) * .42 + 95. * tNoise(q * 67., 67, 71) + 46. * tNoise(q * 151., 151, 72) - 34. * (tBump(q * 97., 97, 73) - .5);
        w *= .85; float u = clamp(.5 + .5 * (w - d) / 34., 0., 1.); d = mix(d, w, u) + 34. * u * (1. - u); }
      float E = texture(tE, vUv).r + exp(-clamp(d, -80., 200.) / ${K.toFixed(1)}); d = -${K.toFixed(1)} * log(max(E, 1e-6));
      float b = k.g - uY, s = clamp(.5 + .5 * (d - b) / 60., 0., 1.); d = mix(b, d, s) + 60. * s * (1. - s);
      o = vec4((d - (${D_LO.toFixed(1)})) / ${(D_HI - D_LO).toFixed(1)}); }`);
  for (let i = 0; i < NY; i++) {
    const y = Y0 + (i + 0.5) / NY * (Y1 - Y0); mSplat.uniforms.uY.value = mRes.uniforms.uY.value = y;
    renderer.setRenderTarget(layer); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(ss, cam); draw(renderer, mRes, mac, i);
  }

  // Far distances: relax a coarse volume so empty space can be crossed in a few long steps.
  let a = volume(FX, FX, FY, { type: THREE.HalfFloatType }), b = volume(FX, FX, FY, { type: THREE.HalfFloatType });
  const mF0 = pass({ t: { value: mac.texture }, uZ: { value: 0 } }, HEAD + NOISE + uvw + `uniform sampler3D t; uniform float uZ; void main(){ float m = 1.; for (int k = 0; k < 27; k++) { vec3 q = vec3(k % 3, (k / 3) % 3, k / 9) - 1.; m = min(m, textureLod(t, vec3(vUv, uZ) + q * vec3(1. / ${FX}., 1. / ${FX}., 1. / ${FY}.) * 0.4, 0.).r); }
    m = m * ${(D_HI - D_LO).toFixed(1)} + ${D_LO.toFixed(1)}; // b: how smooth and veiled the cloud is here. Towers are always crisp; the deck drifts between lumpy and silky over kilometres.
    vec2 p = vUv; float s = .5 + 1.5 * tNoise2(p * 11., 11, 61) + .7 * tNoise2(p * 27., 27, 62); s = smoothstep(.55, 1.05, s) * smoothstep(170., 60., Y0 + uZ * YH);
    o = m > 108. ? vec4(3000., 9000., s, 0.) : vec4(m, m, s, 0.); }`);
  const mF1 = pass({ t: { value: null }, uZ: { value: 0 }, uS: { value: 1 } }, HEAD + `uniform sampler3D t; uniform float uZ, uS; void main(){ vec2 m = vec2(1e9); ivec3 c = ivec3(ivec2(gl_FragCoord.xy), int(uZ));
    for (int k = 0; k < 27; k++) { ivec3 q = (ivec3(k % 3, (k / 3) % 3, k / 9) - 1) * int(uS), n = c + q; if (n.z < 0 || n.z >= ${FY}) continue; n.xy = (n.xy + ${FX * 4}) % ${FX}; vec3 l = vec3(q) * vec3(${TILE / FX}., ${TILE / FX}., ${(Y1 - Y0) / FY}.); m = min(m, texelFetch(t, n, 0).rg + vec2(length(l), length(l * vec3(1., 1., ${FLAT}.)))); } o = vec4(m, texelFetch(t, c, 0).b, 0.); }`);
  for (let z = 0; z < FY; z++) { mF0.uniforms.uZ.value = (z + 0.5) / FY; draw(renderer, mF0, a, z); }
  for (const s of [32, 16, 8, 4, 2, 1, 1]) { mF1.uniforms.t.value = a.texture; mF1.uniforms.uS.value = s; for (let z = 0; z < FY; z++) { mF1.uniforms.uZ.value = z; draw(renderer, mF1, b, z); } [a, b] = [b, a]; }
  b.dispose();

  // Optical depth along a direction by doubling: depth over 2L is depth over L here plus depth over L one stride further on.
  const f16 = { format: THREE.RedFormat, type: THREE.HalfFloatType }; let p = volume(LX, LX, LY, f16), q = volume(LX, LX, LY, f16), sum = volume(LX, LX, LY, f16), sum2 = volume(LX, LX, LY, f16), sun = volume(LX, LX, LY);
  const mT0 = pass({ t: { value: mac.texture }, uZ: { value: 0 }, uD: { value: new THREE.Vector3() } }, HEAD + uvw + `uniform sampler3D t; uniform float uZ; uniform vec3 uD; void main(){ float s = 0.; for (int k = 0; k < 3; k++) { vec3 c = vec3(vUv, uZ) + uD.xzy / vec3(TILE, TILE, YH) * (float(k) + .5) / 3.; s += c.z > 1. ? 0. : smoothstep(6., -26., textureLod(t, c, 0.).r * ${(D_HI - D_LO).toFixed(1)} + ${D_LO.toFixed(1)}); } o = vec4(s / 3. * length(uD) * ${SIGMA}); }`);
  const mT1 = pass({ t: { value: null }, uZ: { value: 0 }, uD: { value: new THREE.Vector3() } }, HEAD + uvw + `uniform sampler3D t; uniform float uZ; uniform vec3 uD; void main(){ vec3 c = vec3(vUv, uZ), n = c + uD.xzy / vec3(TILE, TILE, YH); o = vec4(textureLod(t, c, 0.).r + (n.z > 1. ? 0. : textureLod(t, n, 0.).r)); }`);
  const mAdd = pass({ t: { value: null }, tS: { value: null }, uZ: { value: 0 }, uW: { value: 1 } }, HEAD + `uniform sampler3D t, tS; uniform float uZ, uW; void main(){ vec3 c = vec3(vUv, uZ); o = vec4(textureLod(tS, c, 0.).r + uW * exp(-.30 * textureLod(t, c, 0.).r)); }`);
  const each = (m, rt) => { for (let z = 0; z < LY; z++) { m.uniforms.uZ.value = (z + 0.5) / LY; draw(renderer, m, rt, z); } };
  const depth = (dir, len, passes) => { mT0.uniforms.uD.value.copy(dir).multiplyScalar(len); each(mT0, p); for (let i = 0; i < passes; i++) { mT1.uniforms.t.value = p.texture; mT1.uniforms.uD.value.copy(dir).multiplyScalar(len * 2 ** i); each(mT1, q); [p, q] = [q, p]; } };
  for (let z = 0; z < LY; z++) { renderer.setRenderTarget(sum, z); renderer.clear(); }
  const dirs = [[0, 1, 0, 0.3], [0.8, 0.6, 0, 0.175], [-0.8, 0.6, 0, 0.175], [0, 0.6, 0.8, 0.175], [0, 0.6, -0.8, 0.175]];
  for (const [x, y, z, w] of dirs) { depth(new THREE.Vector3(x, y, z).normalize(), 36, 4); mAdd.uniforms.t.value = p.texture; mAdd.uniforms.tS.value = sum.texture; mAdd.uniforms.uW.value = w; each(mAdd, sum2); [sum, sum2] = [sum2, sum]; }
  depth(SUN_DIR, 32, 8);
  const mPack = pass({ t: { value: p.texture }, tS: { value: sum.texture }, uZ: { value: 0 } }, HEAD + `uniform sampler3D t, tS; uniform float uZ; void main(){ vec3 c = vec3(vUv, uZ); float d = textureLod(t, c, 0.).r; o = vec4(exp(-.25 * d), textureLod(tS, c, 0.).r, 0., 1.); }`);
  each(mPack, sun);
  // Lobes: three octaves of packed round bumps (r), wisps (g), slow variation (b).
  const lobe = volume(128, 128, 128, { minFilter: THREE.LinearMipmapLinearFilter }, THREE.RepeatWrapping);
  const mLobe = pass({ uZ: { value: 0 } }, HEAD + NOISE + `uniform float uZ; void main(){ vec3 p = vec3(vUv, uZ);
    vec3 w = p + .035 * vec3(tNoise(p * 5., 5, 1), tNoise(p * 5., 5, 2), tNoise(p * 5., 5, 3)) + .012 * vec3(tNoise(p * 13., 13, 4), tNoise(p * 13., 13, 5), tNoise(p * 13., 13, 6));
    float b = .56 * tBump(w * 4., 4, 7) + .29 * tBump(w * 9., 9, 8) + .15 * tBump(w * 19., 19, 9);
    float f = .5 + .55 * tNoise(w * 6., 6, 14) + .4 * tNoise(w * 13., 13, 15) + .25 * tNoise(w * 27., 27, 16);
    o = vec4(b, f, .5 + .9 * tNoise(p * 2., 2, 17) + .4 * tNoise(p * 5., 5, 18), 1.); }`);
  for (let z = 0; z < 128; z++) { mLobe.uniforms.uZ.value = (z + 0.5) / 128; draw(renderer, mLobe, lobe, z); }
  mipmap(renderer, lobe);
  // Height of the cloud tops for play: read back once.
  const HN = 512, top = target(HN, HN, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const mTop = pass({ t: { value: mac.texture }, tL: { value: lobe.texture } }, HEAD + uvw + `uniform sampler3D t, tL; const mat3 LR = mat3(0.36, 0.48, -0.80, -0.80, 0.60, 0.0, 0.48, 0.64, 0.60);
    float D(float v){ float d = textureLod(t, vec3(vUv, v), 0.).r * ${(D_HI - D_LO).toFixed(1)} + ${D_LO.toFixed(1)}; if (d > 45.) return d; vec3 p = vec3((vUv.x - .5) * TILE, Y0 + v * YH, (vUv.y - .5) * TILE); vec4 n = textureLod(tL, LR * p / 384., 2.5); return d - 52. * (.55 + .75 * n.b) * (n.r - ${LOBE_MEAN}) - 8.; }   // with the big lobes, and a little margin for the small ones
    void main(){ float v = 1., a = 1.; for (int k = 0; k < 90; k++) { v = 1. - (float(k) + .5) / 90.; if (D(v) < 0.) break; a = v; } for (int k = 0; k < 5; k++) { float m = (a + v) * .5; if (D(m) < 0.) v = m; else a = m; } o = vec4(Y0 + v * YH, 0., 0., 1.); }`);
  draw(renderer, mTop, top); const px = new Float32Array(HN * HN * 4); renderer.readRenderTargetPixels(top, 0, 0, HN, HN, px);
  const height = new Float32Array(HN * HN); for (let i = 0; i < height.length; i++) height[i] = px[i * 4];
  renderer.setRenderTarget(null); [layer, p, q, sum, sum2, top, deck].forEach(t => t.dispose()); [mDeck, mSplat, mRes, mF0, mF1, mT0, mT1, mAdd, mPack, mLobe, mTop].forEach(m => m.dispose()); g.dispose();
  return { mac: mac.texture, far: a.texture, sun: sun.texture, lobe: lobe.texture, height, HN, spheres: all.length };
}
