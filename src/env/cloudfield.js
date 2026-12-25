// The cloudscape as a sculpted solid: a periodic distance field, baked on the GPU in build().
// Towers are grown on the CPU as spheres budding from spheres and splatted into the field with a smooth union; the deck is a
// bumpy height field with canyons. Out of that solid come a far-distance volume (big safe steps), a sunlight volume
// (optical depth toward the sun) and a sky-openness volume, so the renderer never needs long light marches.
import * as THREE from 'three';
import { TILE, Y0, Y1, LIGHT_DIR, GLSL_CAST, GLSL_WARP, volY } from './lighting.js';
import { pass, ahead, settle, draw, target, volume, floatType, mipmap, rng, GLSL_TILE_NOISE } from './pass.js';

const K = 12, PAD = 112;                                     // smoothing of the union, reach of a lump, metres
const FX = 256, FY = 64, FLAT = 8;                           // far-distance volume: 64 m. g: heights count FLAT-fold, for level rays
export const D_LO = -72, D_HI = 120, LOBE_MEAN = 0.56;
export const SIGMA = 0.10;                                  // extinction inside solid cloud, per metre

// ---- towers -------------------------------------------------------------------------------------------------------------
// Every lump is [x, y, z, radius, squash, softness]. Turrets of rising bubbles, wide at the foot and domed at the crown, stand so
// close that they fuse into one mass; each is covered in lobes, each lobe in smaller lobes.
const BASE = -170;
function turret(out, r, X, Z, R, top, lx, lz) {
  if (top < R * 1.6) { for (const [k, y] of [[1, top - R], [1.45, top - R * 1.95], [1.9, top - R * 2.9]]) { const s = [X + (r() - 0.5) * R * 0.5, y, Z + (r() - 0.5) * R * 0.5, R * k, 1, 0]; out.push(s); bud(out, r, s, 0); } return; }   // a low heap: a dome on a broad foot, never a ball on a sheet
  let y = BASE, wx = 0, wz = 0; const span = Math.max(top - BASE, 1), wob = r() * 6.28;
  for (let g = 0; g < 24; g++) {
    const t = Math.min(1, (y - BASE) / span), q = R * (1.34 - 0.78 * t + 0.16 * Math.sin(t * 9 + wob) * t) * (0.80 + 0.40 * r()), last = y + q * 1.25 > top; if (last) y = Math.max(y - q, top - q);
    const h = Math.max(y, 0) * (0.55 + 0.45 * t), s = [X + wx + lx * h, y, Z + wz + lz * h, q, 1, 0]; out.push(s); bud(out, r, s, 0);
    if (last) break;
    y += q * 0.60; wx += (r() - 0.5) * q * 0.75; wz += (r() - 0.5) * q * 0.75;
  }
}
function bud(out, r, s, gen) {
  const n = gen ? 6 : 13;
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + r() * 1.7, up = -0.45 + 1.43 * Math.sqrt((i + r()) / n), c = Math.sqrt(Math.max(0, 1 - up * up)), q = s[3] * (gen ? 0.30 + 0.24 * r() : 0.20 + 0.42 * r() * r() * r() + 0.14 * r());
    if (q < 21) continue; const d = s[3] * (0.84 + 0.20 * r());
    const b = [s[0] + Math.cos(a) * c * d, s[1] + up * d, s[2] + Math.sin(a) * c * d, q, 1, 0]; if (b[1] + b[3] < -130) continue;
    out.push(b); if (gen < 1) bud(out, r, b, gen + 1);
  }
}
// The air the opening is flown in: from the start to beyond the breach, wider on the side the creature dives to.
// Shelves of cloud that rain on the deck: x, z, radius of the curtain, height of the shelf. They hang between the towers, off the flight path.
// The last one is passed on the left during the breach, near enough to see the rain fall.
export const RAIN = [[4250, -8700, 680, 560], [-3300, -7000, 460, 560], [-1600, -4130, 330, 540]];
function growShelf(out, r, [X, Z, R, H]) {
  for (let i = 0; i < 30; i++) { const a = r() * 6.28, f = Math.sqrt(r()), q = 150 + 130 * r(); out.push([X + Math.cos(a) * f * R * 1.05, H + q * 0.45 + 60 * r(), Z + Math.sin(a) * f * R * 1.2, q * (1.2 - 0.5 * f), 1.4, 0]); }
  for (let i = 0; i < 7; i++) { const a = i * 2.4 + r(), f = Math.sqrt(i / 7), top = (1 - 0.8 * f) * (0.7 + 0.6 * r()) * R * 0.6; let x = X + Math.cos(a) * f * R * 0.9, z = Z + Math.sin(a) * f * R, q = R * (0.42 - 0.14 * f); for (let y = H + q * 0.8; ; y += q * 0.6) { const s = [x, y, z, q, 1, 0]; out.push(s); bud(out, r, s, 0); if (y > H + top) break; x += (r() - 0.3) * q * 0.6; z += (r() - 0.5) * q * 0.6; q *= 0.86; } }
}
// A flat-based ledge that grows out of a tower's flank, thinning toward its end, with a few turrets on its back.
function growLedge(out, r, [x0, z0], [x1, z1], H) {
  for (let i = 0; i < 64; i++) { const f = Math.pow(r(), 0.8), q = (215 - 115 * f) * (0.65 + 0.6 * r()), sq = 1.7; const s = [x0 + (x1 - x0) * f, H + q / sq + 26 * r(), z0 + (z1 - z0) * f + (r() - 0.5) * (640 - 380 * f), q, sq, 0]; out.push(s); if (i % 3 === 0) bud(out, r, [s[0], s[1] + 30, s[2], q * 0.8, 1, 0], 1); }
  for (const [f, h, q0] of [[0.12, 520, 210], [0.36, 330, 165], [0.58, 200, 130], [0.78, 90, 90]]) { let x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f, q = q0; for (let y = H + q * 0.7; ; y += q * 0.6) { const s = [x, y, z, q, 1, 0]; out.push(s); bud(out, r, s, 0); if (y > H + h) break; x += (r() - 0.35) * q * 0.6; z += (r() - 0.5) * q * 0.6; q *= 0.88; } }
}
const inLane = (x, z, m) => x > -640 - m && x < 1250 + m && z < 1000 + m && z > -5600 - m;
// A tower is one connected mass: crowns of unequal height over a broad body, spilling down on one side, with a skirt of low domes.
function growTower(out, r, X, Z, R, H, o = {}) {
  const la = o.lean ?? (0.6 + r() * 0.9), sh = o.shear ?? (0.10 + 0.22 * r()), lx = Math.cos(la) * sh, lz = Math.sin(la) * sh, n = 7 + Math.round(R / 110), spill = r() * 6.28;
  turret(out, r, X, Z, R * 0.44, H, lx, lz);
  for (let y = BASE; y < H * 0.62; y += R * 0.24) { const q = R * (0.74 - 0.52 * y / H), h = Math.max(y, 0) * 0.8, s = [X + lx * h + (r() - 0.5) * R * 0.2, y, Z + lz * h + (r() - 0.5) * R * 0.2, q, 1, 0]; out.push(s); bud(out, r, s, 0); }   // a solid heart, so no sky shows through
  for (let i = 1; i < n; i++) {
    const a = i * 2.4 + r() * 0.9, f = Math.sqrt(i / n), side = 0.5 + 0.5 * Math.cos(a - spill), off = R * f * (0.62 + 0.55 * side), top = H * Math.max(0.08, (1 - 0.86 * Math.pow(f, 0.8 + 0.5 * side)) * (0.60 + 0.52 * r()));
    turret(out, r, X + Math.cos(a) * off, Z + Math.sin(a) * off, R * (0.42 - 0.16 * f) * (0.75 + 0.5 * r()), top, lx, lz);
  }
  const m = 14 + Math.round(R / 40);
  for (let i = 0; i < m; i++) { const a = r() * 6.28, f = 0.8 + 1.1 * r() * r(), q = (60 + 120 * r()) * (1.25 - 0.3 * f); if (inLane(X + Math.cos(a) * R * f, Z + Math.sin(a) * R * f, q * 2.2)) continue; turret(out, r, X + Math.cos(a) * R * f, Z + Math.sin(a) * R * f, q, q * (0.15 + 0.45 * r()) + 12, lx, lz); }
  // Scraps: torn and soft, low on the shaded flank, where they cannot throw round shadows on the sunlit face.
  const k = 1 + Math.round(R / 300), away = Math.atan2(-LIGHT_DIR.z, -LIGHT_DIR.x);
  for (let i = 0; i < k; i++) { const a = away + (r() - 0.5) * 2.2, off = R * (0.75 + 0.3 * r()), y = 60 + r() * H * 0.25; let x = X + Math.cos(a) * off + lx * y, z = Z + Math.sin(a) * off + lz * y, yy = y; for (let j = 0; j < 8; j++) { out.push([x, yy, z, 30 + 60 * r(), 1.8 + 1.8 * r(), 1]); x += (r() - 0.3) * 120; z += (r() - 0.5) * 90; yy += (r() - 0.45) * 60; } }
}
// Placement is directed near the start, where the opening plays, and elsewhere gathered in families with open sky between them.
const PLACED = [
  [-1750, -7450, 1250, 2620, { anvil: 1, wind: 0.25, shear: 0.10 }], [-3900, -5900, 780, 1350, {}], [-1350, -3050, 480, 1020, { lean: 0.5, shear: 0.26 }], [-2300, -4000, 600, 760, {}],
  [2450, -8000, 850, 1700, { shear: 0.22 }], [2300, -6600, 420, 760, {}], [450, -9300, 560, 1250, {}],
  [-4000, 900, 1150, 2600, { anvil: 1, wind: 2.2, lean: 2.6, shear: 0.08 }], [-2750, 1750, 560, 1150, {}], [-5200, 200, 560, 1300, {}], [-4300, 2300, 480, 820, {}], [-2600, -1300, 330, 520, {}],
  [2300, 2500, 620, 1400, { shear: 0.24 }], [3300, 1700, 460, 850, {}],
];
export function growTowers() {
  const r = rng(9043), out = [], list = [...PLACED];
  const near = (x, z, a, b) => { let dx = Math.abs(x - a), dz = Math.abs(z - b); dx = Math.min(dx, TILE - dx); dz = Math.min(dz, TILE - dz); return Math.hypot(dx, dz); };
  const hl = Math.hypot(LIGHT_DIR.x, LIGHT_DIR.z), slope = LIGHT_DIR.y / hl, sx = LIGHT_DIR.x / hl, sz = LIGHT_DIR.z / hl;
  // Keep the flight path clear, and most of the lane between it and the sun.
  const ok = (x, z, R, H) => {
    if (list.some(t => near(x, z, t[0], t[1]) < (R + t[2]) * 0.92)) return false;
    for (let c = 600; c > -5400; c -= 300) { const dx = x + 90, dz = z - c; if (Math.hypot(dx, dz) < R * 1.5 + 700) return false; const along = dx * sx + dz * sz, side = Math.abs(dx * sz - dz * sx); if (along > 0 && side < R + 250 && H - along * 0.05 > 30) return false; }
    return true;
  };
  for (let f = 0; f < 60 && list.length < 44; f++) {
    const cx = (r() - 0.5) * TILE, cz = (r() - 0.5) * TILE, big = 0.45 + 0.55 * r(); if (list.some(t => near(cx, cz, t[0], t[1]) < 1700)) continue;
    for (let i = 0, n = 3 + Math.floor(r() * 4); i < n; i++) { const a = r() * 6.28, d = i ? 500 + 1100 * r() : 0, k = big * (i ? 0.35 + 0.5 * r() : 1), H = 350 + 1900 * k * k, R = 260 + 820 * k, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; if (ok(x, z, R, H)) list.push([x, z, R, H, {}]); }
  }
  for (const [x, z, R, H, o] of list) growTower(out, r, x, z, R, H, o);
  growShelf(out, r, RAIN[0]); growShelf(out, r, RAIN[1]); growLedge(out, rng(77), [-2300, -3990], [-1330, -4190], RAIN[2][3]);
  // Low heaps in patches, so the deck itself is never one even sheet.
  for (let f = 0; f < 34; f++) { const cx = (r() - 0.5) * TILE, cz = (r() - 0.5) * TILE; for (let i = 0; i < 6; i++) { const x = cx + (r() - 0.5) * 1500, z = cz + (r() - 0.5) * 1500, R = 70 + 150 * r(), H = R * (0.10 + 0.30 * r()) + 10; if (inLane(x, z, R * 2.2)) continue; turret(out, r, x, z, R, H, 0.2, 0.12); } }
  return { out, anvils: list.filter(t => t[4].anvil).map(([x, z, R, H, o]) => [x, z, R, o.wind]) };
}

// ---- shaders shared with the renderer -----------------------------------------------------------------------------------
export const FIELD_UNIFORMS = { tMac: { value: null }, tFar: { value: null }, tLobe: { value: null }, tVeil: { value: null } };
export const GLSL_FIELD = /* glsl */`
uniform highp sampler3D tMac, tFar, tLobe; uniform highp sampler2D tVeil;
const float SIGMA = ${SIGMA.toFixed(4)};
float macro(vec3 p) { return textureLod(tMac, shVolUv(p), 0.0).r * ${(D_HI - D_LO).toFixed(1)} + ${D_LO.toFixed(1)}; }
const mat3 LR = mat3(0.36, 0.48, -0.80, -0.80, 0.60, 0.0, 0.48, 0.64, 0.60);
`;
const NOISE = GLSL_TILE_NOISE;
const HEAD = 'precision highp float; precision highp sampler3D; layout(location=0) out vec4 o;\n';
const uvw = `const float TILE = ${TILE.toFixed(1)};\n` + GLSL_WARP;

// Every material the field is baked with, linked side by side. Env.early() has this done before anything is built; without it the bake
// asks for one program after another and waits for each.
export function fieldKit(renderer) {
  const F = floatType(renderer), DEEP = F === THREE.FloatType ? 6.5 : 4.4;   // half floats overflow deeper down
  const mDeck = pass({}, HEAD + NOISE + `void main(){ vec2 p = vUv;
    vec2 w = p + 0.010 * vec2(tNoise2(p * 7., 7, 3), tNoise2(p * 7., 7, 4)) + 0.0035 * vec2(tNoise2(p * 31., 31, 5), tNoise2(p * 31., 31, 6));
    // Weather of the deck, kilometres wide: billowing country, smooth lanes, combed rolls, broken fields.
    float rough = smoothstep(-0.22, 0.30, tNoise2(p * 5., 5, 8) + .35 * tNoise2(p * 13., 13, 9)), lane = smoothstep(.10, .34, tNoise2(p * 4., 4, 44) + .3 * tNoise2(p * 11., 11, 45)); rough *= 1. - .85 * lane;
    // Calmer along the flight line of the opening, so the glider starts in clear air.
    vec2 m = (p - .5) * 16384. - vec2(0., -2300.); float calm = 1. - .62 * smoothstep(1.35, .7, length(m / vec2(1100., 3600.)));
    // Behind the start the deck heaps up again, so that looking away from the sun shows crests and hollows.
    float hind = smoothstep(2130., 2450., m.y) * smoothstep(7600., 6000., m.y) * smoothstep(6500., 5000., abs(m.x + 1500.)); 
    float h = (170. * tNoise2(p * 5., 5, 1) + 120. * tNoise2(w * 12., 12, 2)) * calm + 58. * tNoise2(w * 10., 10, 46) * (1. - calm) * 1.6, street = tNoise2(vec2(24. * p.x - 16. * p.y, 8. * p.x + 8. * p.y) + .8 * tNoise2(p * 13., 13, 64), 8, 63), roll = smoothstep(-.12, .22, tNoise2(p * 4., 4, 41));
    h += 40. * street; h += (20. + 30. * roll) * roll * sin(6.2831853 * dot(w, vec2(19., -14.)) + 2.6 * tNoise2(w * 8., 8, 42));
    h += mix(26., 150., rough) * calm * (tBump2(w * 13., 13, 11) - .5) + mix(14., 104., rough) * (tBump2(w * 29., 29, 12) - .5) * calm;
    h += mix(8., 62., rough) * (tBump2(w * 61. + 1.5 * tNoise2(w * 23., 23, 15), 61, 13) - .5) + mix(5., 34., rough) * (tBump2(w * 127., 127, 14) - .5) - 42.;
    h += hind * (95. * (tBump2(w * 31., 31, 17) - .60) + 70. * (tBump2(w * 71., 71, 18) - .55) + 34. * (tBump2(w * 149., 149, 19) - .5));
    float c = tNoise2(w * 9., 9, 21) + 0.35 * tNoise2(w * 23., 23, 22), open = smoothstep(-0.02, 0.26, tNoise2(p * 5., 5, 23));
    float gap = max(min((.075 - abs(c)) * 1300. + 95. * open, (open - .4) * 520.), (-.50 - c) * 900.);
    // Broken fields: the sheet falls apart into islands with dark sea between them.
    float bk = smoothstep(.12, .34, tNoise2(p * 4., 4, 61)); vec2 bq = (p - .5) * 16384. + 900. * vec2(tNoise2(p * 9., 9, 64), tNoise2(p * 9., 9, 65)); bk = max(bk, smoothstep(1.25, .6, min(length((bq - vec2(-1700., -1100.)) / vec2(800., 1000.)), length((bq - vec2(2500., -3300.)) / vec2(1300., 1500.))))); gap = max(gap, min((tNoise2(w * 21., 21, 62) + .5 * tNoise2(w * 47., 47, 63) + .8 * bk - .56) * 620., (bk - .3) * 700.));
    // An opening beside the first minute's flight, for a look down at the sea.
    vec2 q = (w - .5) * 16384.; q += 420. * vec2(tNoise2(p * 26., 26, 51), tNoise2(p * 26., 26, 52)) + 230. * vec2(tNoise2(p * 61., 61, 53), tNoise2(p * 61., 61, 54)) + 60. * vec2(tNoise2(p * 137., 137, 55), tNoise2(p * 137., 137, 56));
    vec2 z2 = (q - vec2(1380., -2750.)) / vec2(400., 900.);
    vec2 pw = (w - .5) * 16384.; float keep = smoothstep(1.25, .8, length((pw - vec2(-40., -2300.)) / vec2(420., 3300.)));   // no accidental holes right under the start
    gap = mix(gap, min(gap, -260.), keep); gap = max(gap, (1. - length(z2)) * 380.);
    // Where the creature goes back in (it leaps where the player is heading, so this is a wide patch) there must be cloud to dive into.
    float dive = smoothstep(1.3, .75, length((pw - vec2(340., -3190.)) / vec2(540., 600.))); gap = mix(gap, min(gap, -420.), dive);
    h -= 105. * smoothstep(-420., 60., gap);   // the sheet sags toward its openings
    // Behind the start: a sunken, wandering valley between the banks, a lower floor that the low sun never reaches.
    vec2 vq = pw + 330. * vec2(tNoise2(p * 17., 17, 111), tNoise2(p * 17., 17, 112)) + 120. * vec2(tNoise2(p * 47., 47, 113), tNoise2(p * 47., 47, 114)); vec2 vs = vec2(dot(vq, vec2(-.667, .741)), dot(vq, vec2(.741, .667)));
    float vale = max(smoothstep(1.2, .55, length((vs - vec2(1500., -160.)) / vec2(520., 1500.))), smoothstep(1.2, .5, length((vs - vec2(820., 520.)) / vec2(700., 300.)))); h = mix(h, .55 * h - 210., vale * smoothstep(-200., 200., pw.y));
    h = mix(h, .65 * h - 42., dive);   // kept at the height of the deck around it
    o = vec4(h, -330. + 70. * tNoise2(w * 17., 17, 31), gap, 1.); }`);
  const mSplat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { uY: { value: 0 } }, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
    vertexShader: `in vec4 aS; in vec2 aT; uniform float uY; out vec3 q; flat out vec3 r; void main(){ float dy = (uY - aS.y) * mix(aT.x, 1.0, smoothstep(0.0, ${PAD.toFixed(1)}, abs(uY - aS.y) - aS.w / aT.x)), e = aS.w + ${PAD.toFixed(1)}, h = sqrt(max(e * e - dy * dy, 0.0)); q = vec3(position.xy * h, uY - aS.y); r = vec3(aS.w, aT);
      gl_Position = h > 0.0 ? vec4((aS.xz + position.xy * h) / ${(TILE / 2).toFixed(1)}, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: `precision highp float; in vec3 q; flat in vec3 r; layout(location=0) out vec4 o; void main(){ float d = length(q) - r.x;
      if (r.y > 1.01) { vec3 a = q * vec3(1.0, 1.0, r.y) / r.x, b = a * vec3(1.0, 1.0, r.y) / r.x; float k = length(a); d = k * (k - 1.0) / max(length(b), 1e-5); }
      float e = d > ${PAD.toFixed(1)} ? 0.0 : exp(-max(d, -${(DEEP * K).toFixed(1)}) / ${K.toFixed(1)}); o = vec4(e, e * r.z, 0.0, 1.0); }` });
  const mRes = pass({ tE: { value: null }, tDeck: { value: null }, uY: { value: 0 } }, HEAD + NOISE + `uniform sampler2D tE, tDeck; uniform float uY;
    void main(){ vec2 e = vec2(1. / 1024., 0.); vec4 k = texture(tDeck, vUv); float h = k.r;
      vec2 g = vec2(texture(tDeck, vUv + e.xy).r - texture(tDeck, vUv - e.xy).r, texture(tDeck, vUv + e.yx).r - texture(tDeck, vUv - e.yx).r) / 32.;
      float d = (uY - h) / sqrt(1. + min(dot(g, g), 9.));
      if (k.b > -560.) {   // openings in the deck (towers stay whole): ragged walls, wider at the top, with ledges
        vec3 q = vec3(vUv, uY / 16384.); float nz = tNoise(q * 37., 37, 74), up = clamp(uY + 175. + 70. * nz, -170., 330.), st = up / 82.; up = 82. * (floor(st) + smoothstep(.15, .95, fract(st)) * .75 + .25 * fract(st));
        float w = k.b + up * mix(.75, 1.5, smoothstep(-.3, .3, nz)) + 130. * tNoise(q * 67., 67, 71) + 74. * tNoise(q * 151., 151, 72) - 58. * (tBump(q * 97., 97, 73) - .5) - 26. * (tBump(q * 211., 211, 75) - .5);
        w *= .62; float u = clamp(.5 + .5 * (w - d) / 34., 0., 1.); d = mix(d, w, u) + 34. * u * (1. - u); }
      float E = texture(tE, vUv).r + exp(-clamp(d, -80., 200.) / ${K.toFixed(1)}); d = -${K.toFixed(1)} * log(max(E, 1e-6));
      float b = k.g - uY, s = clamp(.5 + .5 * (d - b) / 60., 0., 1.); d = mix(b, d, s) + 60. * s * (1. - s);
      o = vec4((d - (${D_LO.toFixed(1)})) / ${(D_HI - D_LO).toFixed(1)}); }`);
  const mF0 = pass({ t: { value: null }, tS: { value: null }, uZ: { value: 0 } }, HEAD + NOISE + uvw + `uniform sampler3D t; uniform sampler2D tS; uniform float uZ; void main(){ float m = 1.; for (int k = 0; k < 27; k++) { vec3 q = vec3(k % 3, (k / 3) % 3, k / 9) - 1.; m = min(m, textureLod(t, vec3(vUv, uZ) + q * vec3(1. / ${FX}., 1. / ${FX}., 1. / ${FY}.) * 0.4, 0.).r); }
    m = m * ${(D_HI - D_LO).toFixed(1)} + ${D_LO.toFixed(1)}; // b: how smooth and veiled the cloud is here. Towers are always crisp; the deck drifts between lumpy and silky over kilometres.
    vec2 p = vUv; float lane = tNoise2(vec2(24. * p.x - 16. * p.y, 8. * p.x + 8. * p.y) + .8 * tNoise2(p * 13., 13, 64), 8, 63), s = .5 + 1.5 * lane + 1.5 * tNoise2(p * 11., 11, 61) + .7 * tNoise2(p * 27., 27, 62); s = smoothstep(.42, .95, s) * mix(.42, .85, smoothstep(190., 60., volY(uZ))); vec2 e = texture(tS, vUv).rg; s = max(s, e.g / max(e.r, 1e-5) * smoothstep(.0005, .01, e.r));
    o = m > 108. ? vec4(3000., 9000., s, 0.) : vec4(m, m, s, 0.); }`);
  const mF1 = pass({ t: { value: null }, uZ: { value: 0 }, uS: { value: 1 } }, HEAD + uvw + `uniform sampler3D t; uniform float uZ, uS; void main(){ vec2 m = vec2(1e9); ivec3 c = ivec3(ivec2(gl_FragCoord.xy), int(uZ));
    for (int k = 0; k < 27; k++) { ivec3 q = (ivec3(k % 3, (k / 3) % 3, k / 9) - 1) * int(uS), n = c + q; if (n.z < 0 || n.z >= ${FY}) continue; n.xy = (n.xy + ${FX * 4}) % ${FX}; vec3 l = vec3(q) * vec3(${TILE / FX}., ${TILE / FX}., 1.); l.z = volY((float(n.z) + .5) / ${FY}.) - volY((float(c.z) + .5) / ${FY}.); m = min(m, texelFetch(t, n, 0).rg + vec2(length(l), length(l * vec3(1., 1., ${FLAT}.)))); } o = vec4(m, texelFetch(t, c, 0).b, 0.); }`);
  const mT0 = pass({ t: { value: null }, uZ: { value: 0 }, uD: { value: new THREE.Vector3() } }, HEAD + uvw + `uniform sampler3D t; uniform float uZ; uniform vec3 uD; void main(){ float s = 0.; for (int k = 0; k < 3; k++) { vec3 e = uD * (float(k) + .5) / 3., c = vec3(vUv + e.xz / TILE, volV(volY(uZ) + e.y)); s += c.z > 1. ? 0. : smoothstep(6., -26., textureLod(t, c, 0.).r * ${(D_HI - D_LO).toFixed(1)} + ${D_LO.toFixed(1)}); } o = vec4(s / 3. * length(uD) * ${SIGMA}); }`);
  const mT1 = pass({ t: { value: null }, uZ: { value: 0 }, uD: { value: new THREE.Vector3() } }, HEAD + uvw + `uniform sampler3D t; uniform float uZ; uniform vec3 uD; void main(){ vec3 c = vec3(vUv, uZ), n = vec3(vUv + uD.xz / TILE, volV(volY(uZ) + uD.y)); o = vec4(textureLod(t, c, 0.).r + (n.z > 1. ? 0. : textureLod(t, n, 0.).r)); }`);
  const mAdd = pass({ t: { value: null }, tS: { value: null }, uZ: { value: 0 }, uW: { value: 1 } }, HEAD + `uniform sampler3D t, tS; uniform float uZ, uW; void main(){ vec3 c = vec3(vUv, uZ); o = vec4(textureLod(tS, c, 0.).r + uW * exp(-.30 * textureLod(t, c, 0.).r)); }`);
  const mLobe = pass({ uZ: { value: 0 } }, HEAD + NOISE + `uniform float uZ; void main(){ vec3 p = vec3(vUv, uZ);
    vec3 w = p + .035 * vec3(tNoise(p * 5., 5, 1), tNoise(p * 5., 5, 2), tNoise(p * 5., 5, 3)) + .012 * vec3(tNoise(p * 13., 13, 4), tNoise(p * 13., 13, 5), tNoise(p * 13., 13, 6));
    float b = .56 * tBump(w * 4., 4, 7) + .29 * tBump(w * 9., 9, 8) + .15 * tBump(w * 19., 19, 9);
    float f = .5 + .55 * tNoise(w * 6., 6, 14) + .4 * tNoise(w * 13., 13, 15) + .25 * tNoise(w * 27., 27, 16);
    o = vec4(b, f, .5 + .9 * tNoise(p * 2., 2, 17) + .4 * tNoise(p * 5., 5, 18), 1.); }`);
  const mPack = pass({ t: { value: null }, tN: { value: null }, tS: { value: null }, tL: { value: null }, uZ: { value: 0 }, uD: { value: LIGHT_DIR } }, HEAD + NOISE + uvw + GLSL_CAST + `uniform sampler3D t, tS, tN, tL; uniform float uZ; uniform vec3 uD; void main(){ vec3 c = vec3(vUv, uZ); float d = textureLod(t, c, 0.).r;
    float y = volY(uZ); vec2 g = fract(vUv - uD.xz / uD.y * y / TILE), w = (g - .5) * TILE; float k = smoothstep(1.2, .7, length((w - vec2(0., -4700.)) / vec2(1900., 1250.))) * smoothstep(190., 80., y) * smoothstep(-.10, .10, tNoise2(g * 23., 23, 101) + .4 * tNoise2(g * 61., 61, 102) + .04); d = mix(d, min(d, textureLod(tN, c, 0.).r), k);
    // Behind the start the shadows of banks nearer the sun are part of the solid light.
    vec3 q = vec3(w.x, y, w.y), jw = vec3(tNoise(q / 260. + 40., 256, 105), 0., 0.) * 2.2;
    d += 26. * castShade(tL, vec3((vUv.x - .5) * TILE, y, (vUv.y - .5) * TILE), jw) * smoothstep(-330., 60., (vUv.y - .5) * TILE) * smoothstep(7900., 6800., (vUv.y - .5) * TILE); o = vec4(exp(-.10 * d), textureLod(tS, c, 0.).r, 0., 1.); }`);
  const mTop = pass({ t: { value: null }, tL: { value: null }, uZ: { value: 0 } }, HEAD + uvw + `uniform sampler3D t, tL; uniform float uZ; const mat3 LR = mat3(0.36, 0.48, -0.80, -0.80, 0.60, 0.0, 0.48, 0.64, 0.60);
    void main(){ float d = textureLod(t, vec3(vUv, uZ), 0.).r * ${(D_HI - D_LO).toFixed(1)} + ${D_LO.toFixed(1)}; if (d < 45.) { vec3 p = vec3((vUv.x - .5) * TILE, volY(uZ), (vUv.y - .5) * TILE); vec4 n = textureLod(tL, LR * p / 384., 2.5); d -= 52. * (.55 + .75 * n.b) * (n.r - ${LOBE_MEAN}) + 8.; }
    o = vec4(clamp(.5 - d / 128., 0., 1.)); }`);   // with the big lobes, and a little margin for the small ones
  const ANVILS = PLACED.filter(t => t[4].anvil).length;
  const mVeil = pass({ uA: { value: null } }, HEAD + NOISE + `uniform vec4 uA[${ANVILS}]; void main(){ vec2 p = (vUv - .5) * ${TILE.toFixed(1)}; float T = 0.; vec2 u = vUv;
    p += 620. * vec2(tNoise2(u * 11., 11, 81), tNoise2(u * 11., 11, 82)) + 330. * vec2(tNoise2(u * 27., 27, 83), tNoise2(u * 27., 27, 84)) + 150. * vec2(tNoise2(u * 61., 61, 85), tNoise2(u * 61., 61, 86)) + 80. * vec2(tNoise2(u * 143., 143, 87), tNoise2(u * 143., 143, 88));
    for (int i = 0; i < ${ANVILS}; i++) { vec4 a = uA[i]; vec2 d = p - a.xy; d -= ${TILE.toFixed(1)} * round(d / ${TILE.toFixed(1)}); vec2 c = vec2(cos(a.w), sin(a.w)); float x = dot(d, c) / a.z, y = (d.y * c.x - d.x * c.y) / a.z;
      float along = x < 0. ? length(vec2(x / .95, y / .95)) : 0., wide = .95 + .42 * max(x, 0.), e = x < 0. ? 1. - along : (1. - abs(y) / wide) * smoothstep(5.2, 1.2, x);
      float fib = 1.2 * tNoise(vec3(x * 1.1, y * 3.1, 3.), 64, 91) + .7 * tNoise(vec3(x * 2.3, y * 8.3, 5.), 128, 92) + .4 * tNoise(vec3(x * 7., y * 19., 5.), 128, 93);
      e += fib * .42 * smoothstep(-.4, 1.6, x + 1.) * smoothstep(-.12, .25, e); T = max(T, smoothstep(.02, .85, e)); }
    o = vec4(T); }`);
  const all = { mDeck, mSplat, mRes, mF0, mF1, mT0, mT1, mAdd, mLobe, mPack, mVeil, mTop }; ahead(renderer, Object.values(all)); return { F, all };
}

export function bakeField(renderer, Q, { F, all } = fieldKit(renderer)) {
  const { mDeck, mSplat, mRes, mF0, mF1, mT0, mT1, mAdd, mLobe, mPack, mVeil, mTop } = all; settle(renderer, Object.values(all));
  const [NX, NY] = Q.field, [LX, LY] = Q.light, LN = Q.lobe;
  // Deck height, periodic. r height, g base height, b metres inside the edge of an opening (negative outside).
  const deck = target(1024, 1024, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  draw(renderer, mDeck, deck);

  // Sphere splats: each writes exp(-distance / K), summed, for a smooth union of any number of spheres.
  const { out: base, anvils } = growTowers(), flat = [], H = TILE / 2;
  for (const s of base) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const x = s[0] + i * TILE, z = s[2] + j * TILE, e = s[3] + PAD; if (x + e > -H && x - e < H && z + e > -H && z - e < H) flat.push(x, s[1], z, s[3], s[4], s[5]); }
  // In the order of their feet, so that a layer leaves out whatever starts above it. One number holds the foot, to a millionth of a metre, and the place in the list.
  const n = flat.length / 6, PLACE = 2 ** 19, order = new Float64Array(n), foot = new Float64Array(n), aS = new Float32Array(n * 4), aT = new Float32Array(n * 2);
  for (let k = 0; k < n; k++) order[k] = Math.round((flat[k * 6 + 1] - flat[k * 6 + 3] + 4096) * 2 ** 20) * PLACE + k;
  order.sort(); for (let k = 0; k < n; k++) { const q = (order[k] % PLACE) * 6; aS[k * 4] = flat[q]; aS[k * 4 + 1] = flat[q + 1]; aS[k * 4 + 2] = flat[q + 2]; aS[k * 4 + 3] = flat[q + 3]; aT[k * 2] = flat[q + 4]; aT[k * 2 + 1] = flat[q + 5]; foot[k] = flat[q + 1] - flat[q + 3]; }
  const below = y => { let a = 0, b = n; while (a < b) { const m = (a + b) >> 1; if (foot[m] < y) a = m + 1; else b = m; } return a; };
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aS', new THREE.InstancedBufferAttribute(aS, 4)); g.setAttribute('aT', new THREE.InstancedBufferAttribute(aT, 2));
  const sm = new THREE.Mesh(g, mSplat), ss = new THREE.Scene(), cam = new THREE.Camera(); sm.frustumCulled = false; ss.add(sm);
  const layer = target(NX, NX, { type: F, format: THREE.RGFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const mac = volume(NX, NX, NY, { format: THREE.RedFormat }); mRes.uniforms.tE.value = layer.texture; mRes.uniforms.tDeck.value = deck.texture;
  for (let i = 0; i < NY; i++) {
    const y = volY((i + 0.5) / NY); mSplat.uniforms.uY.value = mRes.uniforms.uY.value = y; g.instanceCount = below(y + PAD + 1);
    renderer.setRenderTarget(layer); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(ss, cam); draw(renderer, mRes, mac, i);
  }

  // Far distances: relax a coarse volume so empty space can be crossed in a few long steps.
  let a = volume(FX, FX, FY, { type: THREE.HalfFloatType }), b = volume(FX, FX, FY, { type: THREE.HalfFloatType });
  const soft = target(FX, FX, { type: F, format: THREE.RGFormat }); mF0.uniforms.t.value = mac.texture; mF0.uniforms.tS.value = soft.texture;
  for (let z = 0; z < FY; z++) { mF0.uniforms.uZ.value = (z + 0.5) / FY; mSplat.uniforms.uY.value = volY((z + 0.5) / FY); g.instanceCount = below(volY((z + 0.5) / FY) + PAD + 1); renderer.setRenderTarget(soft); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(ss, cam); draw(renderer, mF0, a, z); }
  for (const s of [32, 16, 8, 4, 2, 1, 1]) { mF1.uniforms.t.value = a.texture; mF1.uniforms.uS.value = s; for (let z = 0; z < FY; z++) { mF1.uniforms.uZ.value = z; draw(renderer, mF1, b, z); } [a, b] = [b, a]; }
  b.dispose();

  // Optical depth along a direction by doubling: depth over 2L is depth over L here plus depth over L one stride further on.
  const f16 = { format: THREE.RedFormat, type: THREE.HalfFloatType }; let p = volume(LX, LX, LY, f16), q = volume(LX, LX, LY, f16), sum = volume(LX, LX, LY, f16), sum2 = volume(LX, LX, LY, f16), sun = volume(LX, LX, LY, { format: THREE.RGFormat });
  mT0.uniforms.t.value = mac.texture;
  const each = (m, rt) => { for (let z = 0; z < LY; z++) { m.uniforms.uZ.value = (z + 0.5) / LY; draw(renderer, m, rt, z); } };
  const depth = (dir, len, passes) => { mT0.uniforms.uD.value.copy(dir).multiplyScalar(len); each(mT0, p); for (let i = 0; i < passes; i++) { mT1.uniforms.t.value = p.texture; mT1.uniforms.uD.value.copy(dir).multiplyScalar(len * 2 ** i); each(mT1, q); [p, q] = [q, p]; } };
  for (let z = 0; z < LY; z++) { renderer.setRenderTarget(sum, z); renderer.clear(); }
  const dirs = [[0, 1, 0, 0.3], [0.8, 0.6, 0, 0.175], [-0.8, 0.6, 0, 0.175], [0, 0.6, 0.8, 0.175], [0, 0.6, -0.8, 0.175]];
  for (const [x, y, z, w] of dirs) { depth(new THREE.Vector3(x, y, z).normalize(), 36, 4); mAdd.uniforms.t.value = p.texture; mAdd.uniforms.tS.value = sum.texture; mAdd.uniforms.uW.value = w; each(mAdd, sum2); [sum, sum2] = [sum2, sum]; }
  // Lobes: three octaves of packed round bumps (r), wisps (g), slow variation (b).
  const lobe = volume(LN, LN, LN, { minFilter: THREE.LinearMipmapLinearFilter }, THREE.RepeatWrapping);
  for (let z = 0; z < LN; z++) { mLobe.uniforms.uZ.value = (z + 0.5) / LN; draw(renderer, mLobe, lobe, z); }
  mipmap(renderer, lobe);
  // Past the breach the great towers would leave the whole deck in shade for kilometres. There the light finds gaps between them:
  // in patches, each followed down its own beam, only cloud within 2 km casts a shadow.
  depth(LIGHT_DIR, 32, 6); [p, sum2] = [sum2, p]; depth(LIGHT_DIR, 32, 8);
  mPack.uniforms.t.value = p.texture; mPack.uniforms.tN.value = sum2.texture; mPack.uniforms.tS.value = sum.texture; mPack.uniforms.tL.value = lobe.texture; each(mPack, sun);
  // The high veil: anvils blown off the tallest crowns, seen as one thin sheet of ice far above. r: thickness, 0 to 1.
  const veil = target(1024, 1024, { type: THREE.UnsignedByteType, format: THREE.RedFormat, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
  mVeil.uniforms.uA.value = anvils.map(a => new THREE.Vector4(...a)); draw(renderer, mVeil, veil);
  // For play: the solid read back once at 32 m x 28 m, and from it the top of the cloud you would land on (not of an anvil overhead).
  const HN = 512, HY = 72, solid = new Uint8Array(HN * HN * HY), row = new Uint8Array(HN * HN * 4), slice = target(HN, HN, { type: THREE.UnsignedByteType }), height = new Float32Array(HN * HN);
  mTop.uniforms.t.value = mac.texture; mTop.uniforms.tL.value = lobe.texture;
  for (let z = 0; z < HY; z++) { mTop.uniforms.uZ.value = (z + 0.5) / HY; draw(renderer, mTop, slice); renderer.readRenderTargetPixels(slice, 0, 0, HN, HN, row); for (let i = 0, o = z * HN * HN; i < HN * HN; i++) solid[o + i] = row[i * 4]; }
  for (let i = 0; i < HN * HN; i++) {
    let h = Y0, open = 0;
    for (let z = 0; z < HY; z++) { const y = volY((z + 0.5) / HY), v = solid[z * HN * HN + i]; if (v >= 128) { const w = z + 1 < HY ? solid[(z + 1) * HN * HN + i] : 0; h = w >= 128 ? y : y + (v - 128) / Math.max(v - w, 1) * (volY((z + 1.5) / HY) - y); open = 0; } else { if (h > Y0) open += volY((z + 1) / HY) - volY(z / HY); if (open > 170 || (h === Y0 && y > 200)) break; } }
    height[i] = h;
  }
  renderer.setRenderTarget(null); [layer, p, q, sum, sum2, slice, soft, deck].forEach(t => t.dispose()); [mDeck, mSplat, mRes, mF0, mF1, mT0, mT1, mAdd, mPack, mLobe, mTop, mVeil].forEach(m => m.dispose()); g.dispose();
  return { mac: mac.texture, far: a.texture, sun: sun.texture, lobe: lobe.texture, veil: veil.texture, height, solid, HN, HY, spheres: n };
}
