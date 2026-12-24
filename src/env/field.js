// The shape of the cloud sea. A 24.6 km tiling map holds the smooth form (sea, holes, towers); 3D noise displaces its surface into lobes.
// Everything works on an approximate signed distance d (metres, positive inside), so edges stay crisp and rays can stride.
import * as THREE from 'three';
import { Pass, target, Volume, layersMain } from './gpu.js';
export const MAP_N = 1024, MAP_SIZE = 24576, N1_SIZE = 1150, N2_SIZE = 118, WAKE_SIZE = 3072, BASE_Y = -350, TOP_Y = 1000;
const HASH = `
uvec3 pcg(uvec3 v){ v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
vec3 h3(ivec3 p, int per, int seed){ p = ((p % per) + per) % per; return vec3(pcg(uvec3(p) + uint(seed) * 7919u) >> 8u) / 16777216.0; }
vec3 h2(ivec2 p, int per, int seed){ return h3(ivec3(p, 0), per, seed); }
`;
const NOISE = HASH + `
float worley(vec3 p, int per, int seed){ ivec3 i = ivec3(floor(p)); vec3 f = fract(p); float d = 9.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec3 o = ivec3(x, y, z); vec3 q = vec3(o) + h3(i + o, per, seed) - f; d = min(d, dot(q, q)); } return sqrt(d); }
float perlin(vec3 p, int per, int seed){ ivec3 i = ivec3(floor(p)); vec3 f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); float c[8];
  for (int k = 0; k < 8; k++) { ivec3 o = ivec3(k & 1, (k >> 1) & 1, k >> 2); c[k] = dot(normalize(h3(i + o, per, seed) * 2.0 - 1.0 + 1e-4), f - vec3(o)); }
  return mix(mix(mix(c[0], c[1], u.x), mix(c[2], c[3], u.x), u.y), mix(mix(c[4], c[5], u.x), mix(c[6], c[7], u.x), u.y), u.z); }
float bil(vec3 p, int per, int s){ float w = worley(p * float(per), per, s); return clamp(1.02 - w * w * 1.55, 0.0, 1.0); } // round lobes with sharp creases
`;
export function bakeNoise(r) {
  const make = (n, body) => { const v = new Volume(r, n, n, n, { mips: true }), u = { uZ: { value: 0 } };
    const p = new Pass(r, NOISE + `uniform float uZ; vec4 cell(float z){ vec3 p = vec3(gl_FragCoord.xy, z + 0.5) / ${n.toFixed(1)}; ${body} }\n` + layersMain(v.group, 'cell(uZ + #.0)'), u, { outs: v.group });
    v.targets.forEach((t, k) => { u.uZ.value = k * v.group; p.draw(t); }); v.finish(r); p.mat.dispose(); return v; };
  // n1: lobes of about 290, 128 and 52 m, plus stringy fibres. n2: fine lobes of 20, 9 and 5 m, plus wisps.
  const n1 = make(128, `vec3 w = vec3(perlin(p * 4.0, 4, 11), perlin(p * 4.0, 4, 12), perlin(p * 4.0, 4, 13)) * 0.05;
    float fib = perlin(p * vec3(6, 12, 6) + w * 20.0, 12, 5) * 0.6 + perlin(p * vec3(14, 28, 14) + w * 40.0, 28, 6) * 0.35 + perlin(p * 40.0 + w * 60.0, 40, 7) * 0.2;
    return vec4(bil(p + w, 4, 1), bil(p + w, 9, 2), bil(p + w * 0.6, 22, 3) * 0.7 + bil(p, 40, 4) * 0.3, fib + 0.5);`);
  const n2 = make(64, `vec3 w = vec3(perlin(p * 5.0, 5, 21), perlin(p * 5.0, 5, 22), perlin(p * 5.0, 5, 23)) * 0.06;
    return vec4(bil(p + w, 6, 8), bil(p + w, 13, 9), bil(p, 24, 10), perlin(p * 8.0 + w * 26.0, 8, 24) * 0.6 + perlin(p * 18.0 + w * 40.0, 18, 25) * 0.4 + 0.5);`);
  return { n1, n2 };
}

// Hand-placed towers around the opening, metres: x, z, radius, height. The sun is towards (+0.80, -0.585) and must stay clear.
const HERO = [[-1750, -3300, 620, 640], [-3300, -5200, 1000, 880], [-900, -7600, 900, 760], [-2600, 300, 560, 470], [3300, -6900, 760, 520], [8200, -4300, 900, 760], [6700, -7600, 1050, 860], [-5600, -1200, 1000, 800], [-1500, 2700, 640, 600], [1300, 4300, 760, 700], [-7600, -7300, 1200, 900], [10300, -9200, 1200, 900], [4300, 2900, 620, 500], [1500, -10500, 900, 700]];
const MAPGEN = NOISE + `
const float S = ${MAP_SIZE.toFixed(1)}; uniform vec4 uHero[${HERO.length}];
float w2(vec2 p, int per, int seed, float r){ p *= float(per); ivec2 i = ivec2(floor(p)); vec2 f = fract(p); float d = 9.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 o = ivec2(x, y); vec2 q = vec2(o) + h2(i + o, per, seed).xy - f; d = min(d, dot(q, q)); } return clamp(1.0 - d * r, 0.0, 1.0); }
float fb(vec2 p, int per, int seed){ float a = 0.5, s = 0.0; for (int k = 0; k < 4; k++) { s += a * perlin(vec3(p * float(per), 0.5), per, seed + k); a *= 0.5; per *= 2; } return s; }
vec2 wrap(vec2 d){ return d - S * round(d / S); }
float smax(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / k; return max(a, b) + h * h * k * 0.25; }
// A tower is a crowd of domes that get lower outwards; every dome is a rounded column.
float tower(vec2 p, vec2 c, float R, float H, int id){ vec2 d = wrap(p - c); float L = length(d); if (L > R * 1.9) return -600.0; float h = -600.0;
  for (int k = 0; k < 11; k++) { vec3 q = h2(ivec2(id, k), 100000, 77); float a = float(k) * 2.4 + q.x * 1.2, rr = k == 0 ? 0.0 : (0.28 + 0.74 * sqrt(float(k) / 11.0)) * R, r = R * mix(0.62, 0.26, float(k) / 11.0) * (0.8 + 0.45 * q.y);
    float u = length(d - vec2(cos(a), sin(a)) * rr * (0.75 + 0.5 * q.z)) / r; float top = H * (k == 0 ? 1.0 : mix(0.92, 0.18, pow(rr / R, 1.1)) * (0.7 + 0.5 * q.y));
    h = smax(h, u < 1.0 ? -340.0 + (top + 340.0) * pow(1.0 - pow(u, 3.2), 0.55) : -600.0, 60.0); }
  return h; }
void main(){ vec2 uv = vUv, p = uv * S; vec2 ctr = wrap(p);                       // ctr: metres from the start point
  vec2 w = vec2(fb(uv, 6, 31), fb(uv, 6, 35)) * 0.045; vec2 q = uv + w;
  float broad = fb(uv, 5, 41), lump = w2(q, 17, 51, 1.15), lump2 = w2(q + 0.3, 41, 52, 1.2), lump3 = w2(q + 0.1, 90, 53, 1.2);
  float roll = smoothstep(-0.25, 0.35, fb(uv + 0.37, 7, 61));
  float h = -70.0 + broad * 190.0 + (lump * 105.0 + lump2 * 62.0 * (0.35 + roll) + lump3 * 26.0) * (0.55 + 0.75 * roll) - 25.0;
  float lane = 1.0 - smoothstep(350.0, 1100.0, abs(ctr.x + 60.0)) * 1.0; lane *= smoothstep(-9000.0, -6000.0, ctr.y) * (1.0 - smoothstep(900.0, 2200.0, ctr.y));
  // Holes down to the ocean: rare, long, torn.
  float gap = fb(uv + 0.11 + w * 1.5, 9, 71) + 0.35 * fb(uv + w, 30, 74); float open = smoothstep(0.24, 0.32, gap - 0.10 * lane);
  vec2 g1 = (ctr - vec2(620.0, -2450.0)) * vec2(1.0, 0.55), g2 = (ctr - vec2(-820.0, -820.0)) * vec2(0.9, 0.6);
  open = max(open, 1.0 - smoothstep(230.0, 470.0, length(g1) + 260.0 * fb(uv + w, 60, 75))); open = max(open, 1.0 - smoothstep(90.0, 270.0, length(g2) + 200.0 * fb(uv + w, 60, 76)));
  h = mix(h, -470.0, open);
  float t = -600.0; for (int k = 0; k < ${HERO.length}; k++) t = max(t, tower(p + w * S * 0.10, uHero[k].xy, uHero[k].z, uHero[k].w, k));
  vec2 c = uv * 8.0; ivec2 ci = ivec2(floor(c)); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 o = ci + ivec2(x, y); vec3 a = h2(o, 8, 81), b = h2(o, 8, 82); vec2 cp = (vec2(o) + 0.15 + 0.7 * a.xy) / 8.0 * S;
    vec2 cc = wrap(cp); bool keep = a.z < 0.62 && length(cc * vec2(1.0, 0.8)) > 6500.0; if (keep) { float hh = mix(180.0, 860.0, b.x * b.x); t = max(t, tower(p + w * S * 0.10, cp, mix(420.0, 1150.0, b.y) * (0.6 + 0.4 * hh / 860.0), hh, 200 + ((o.x % 8 + 8) % 8) * 8 + (o.y % 8 + 8) % 8)); } }
  float isT = smoothstep(-120.0, 160.0, t - h); h = smax(h, t, 70.0);
  o0 = vec4(h, isT * smoothstep(-300.0, 60.0, h), 0.0, 1.0); }`;
const MAPFIN = `uniform sampler2D tH; const float TX = ${(MAP_SIZE / MAP_N).toFixed(1)}, N = ${MAP_N.toFixed(1)};
void main(){ vec2 e = vec2(1.0 / N, 0.0); vec4 c = texture(tH, vUv); float a = texture(tH, vUv + e.xy).r, b = texture(tH, vUv - e.xy).r, d = texture(tH, vUv + e.yx).r, f = texture(tH, vUv - e.yx).r;
  float g = length(vec2(a - b, d - f)) / (2.0 * TX), S = 0.0;                      // S: steepest rise to anything within 1.5 km, for safe strides
  for (int i = 0; i < 24; i++) { float an = float(i) * 0.2617994; vec2 u = vec2(cos(an), sin(an)); for (float r = 1.5; r < 64.0; r *= 1.22) S = max(S, (texture(tH, vUv + u * r / N).r - c.r) / ((r - 0.8) * TX)); }
  o0 = vec4(c.r, inversesqrt(1.0 + g * g), S + 0.03, c.g); }`;
export function bakeMap(r) {
  const o = { wrap: THREE.RepeatWrapping, type: THREE.FloatType, filter: THREE.NearestFilter }, a = target(MAP_N, MAP_N, o), b = target(MAP_N, MAP_N, { ...o, type: THREE.HalfFloatType, filter: THREE.LinearFilter, mips: true });
  new Pass(r, MAPGEN, { uHero: { value: HERO.map(h => new THREE.Vector4(...h)) } }).draw(a);
  new Pass(r, MAPFIN, { tH: { value: a.texture } }).draw(b);
  const cpu = new Float32Array(MAP_N * MAP_N * 4); r.readRenderTargetPixels(a, 0, 0, MAP_N, MAP_N, cpu); a.dispose();
  return { tex: b.texture, cpu };
}
export const FIELD_UNIFORMS = { uMap: { value: null }, uN1: { value: null }, uN2: { value: null }, uWake: { value: null }, uWakeC: { value: new THREE.Vector2() } };
export const GLSL_FIELD = /* glsl */`
uniform sampler2D uMap, uWake; uniform sampler3D uN1, uN2; uniform vec2 uWakeC;
const float YB = ${BASE_Y.toFixed(1)}, YT = ${TOP_Y.toFixed(1)};
vec4 wakeAt(vec2 p){ vec2 q = (p - uWakeC) / ${WAKE_SIZE.toFixed(1)}; vec2 a = abs(q); float e = max(a.x, a.y); return e > 0.5 ? vec4(0) : textureLod(uWake, q + 0.5, 0.0) * (1.0 - smoothstep(0.44, 0.5, e)); }
vec4 mapAt(vec2 p, float lod){ return textureLod(uMap, p * ${(1 / MAP_SIZE).toPrecision(9)}, lod); }
float ampOf(vec4 m){ return mix(56.0, 125.0, m.a); }                                // how far noise may push the surface
float baseD(vec3 p, vec4 m, float w){ return min((m.r + w - p.y) * m.g / (1.0 + abs(w) * 0.014), (p.y - YB) * 0.75 + 30.0); }
const mat3 ROT = mat3(0.80, 0.0, 0.60, 0.0, 1.0, 0.0, -0.60, 0.0, 0.80);
vec3 n1p(vec3 p, vec4 wk){ return ROT * (p + vec3(wk.z, wk.x * 0.15, wk.w)) * ${(1 / N1_SIZE).toPrecision(8)}; }
float disp(vec4 n, float amp){ return amp * ((n.r - 0.60) * 0.90 + (n.g - 0.60) * 0.72 + (n.b - 0.60) * 0.42); }                // at most +0.82 amp
`;
export { HERO };
