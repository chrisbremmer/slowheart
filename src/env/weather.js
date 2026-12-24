// The weather map: one tiling 24.6 km square that says how high the cloud top stands everywhere.
// tMap:   r = cloud-top height in metres, g = how steep it is (turns height into distance), b = tower-ness 0..1, a = rain and ragged base 0..1
// tShade: r = height above which the sun is clear (for objects), g = the same for clouds, ignoring the nearest 250 m,
//         b = highest cloud top within 700 m (for skipping empty air), a = openings in the deck as seen from the sea
import * as THREE from 'three';
import { Pass, rt, val } from './gpu.js';
import { CLOUD_TILE } from './lighting.js';
import { SUN_DIR } from '../core/shared.js';
import { GLSL_HASH } from './noise.js';

const N = 1024, S = 512;
// Towers placed by hand around the start: x, z, radius, height. The rest is scattered by the seed.
const HERO = [[-2300, -4300, 1000, 900], [-3500, -2300, 760, 640], [-900, -7600, 1150, 820], [1500, -6100, 640, 560], [5200, -6900, 900, 700], [-4300, 1500, 1000, 820], [-1700, 3300, 640, 520], [2600, 3600, 900, 760], [7600, -2600, 760, 480], [-5600, -6200, 1200, 940], [3100, -9800, 1000, 860]];

const NOISE2 = GLSL_HASH + /* glsl */`
vec3 h2(ivec2 p, int n, int seed){ return hash3(ivec3(wrapi(p.x, n), wrapi(p.y, n), seed)); }
float vn(vec2 q, int n, int seed){ vec2 p = q * float(n); ivec2 i = ivec2(floor(p)); vec2 f = p - vec2(i), u = f*f*f*(f*(f*6.-15.)+10.); float s = 0.0;
  for (int k = 0; k < 4; k++) { ivec2 g = ivec2(k & 1, k >> 1); vec2 h = h2(i + g, n, seed).xy * 2.0 - 1.0; vec2 w = mix(1.0 - u, u, vec2(g)); s += w.x * w.y * dot(h, f - vec2(g)); } return s * 1.5; }
float fb(vec2 q, int n, int seed){ float a = 0.0, k = 1.0; for (int i = 0; i < 4; i++) { a += k * vn(q, n, seed + i); k *= 0.5; n *= 2; } return a; }
float domes(vec2 q, int n, int seed){ vec2 p = q * float(n); ivec2 i = ivec2(floor(p)); vec2 f = p - vec2(i); float m = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 g = ivec2(x, y); vec3 h = h2(i + g, n, seed); vec2 r = vec2(g) + 0.1 + 0.8 * h.xy - f; m = min(m, dot(r, r) * mix(0.8, 1.6, h.z)); }
  return sqrt(clamp(1.0 - m * 0.9, 0.0, 1.0)); }
`;
const HEIGHT = NOISE2 + /* glsl */`
uniform vec4 uHero[${HERO.length}]; out vec4 o; const float L = ${CLOUD_TILE.toFixed(1)};
vec2 wrapd(vec2 d){ return d - L * floor(d / L + 0.5); }
float tower(vec2 d, float r, float h, float lob){ float q = length(d) / r; q *= 1.12 - 0.42 * lob; return q < 1.0 ? h * pow(1.0 - q * q * q, 0.62) * (0.72 + 0.38 * lob) : 0.0; }
void main(){
  vec2 q = vUv, w = q * L; w += 230.0 * vec2(fb(q, 18, 5), fb(q, 18, 9)) + 60.0 * vec2(vn(q, 90, 15), vn(q, 90, 19));
  float lob = 0.6 * domes(w / L, 36, 3) + 0.4 * domes(w / L, 78, 4);
  float deck = 78.0 * fb(q, 7, 21) + 74.0 * (domes(w / L, 26, 31) - 0.62) + 34.0 * (domes(w / L, 64, 33) - 0.6);
  float T = 0.0;
  for (int i = 0; i < ${HERO.length}; i++) { vec4 c = uHero[i]; T = max(T, tower(wrapd(w - c.xy), c.z, c.w, lob)); }
  vec2 cell = w / L * 7.0; ivec2 ci = ivec2(floor(cell));
  // Keep the opening's flight path, and the way to the sun from it, clear of scattered towers.
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 g = ci + ivec2(x, y); vec3 h = h2(g, 7, 71), k = h2(g, 7, 72); vec2 c = (vec2(g) + 0.15 + 0.7 * h.xy) * L / 7.0, d0 = wrapd(c);
    float along = dot(d0, normalize(uSun.xz)), side = abs(dot(d0, vec2(-uSun.z, uSun.x) / length(uSun.xz)));
    if (k.x > 0.62 || length(d0 - vec2(-600.0, -2500.0)) < 5200.0 || (along > 0.0 && along < 9000.0 && side < 3200.0)) continue;
    T = max(T, tower(wrapd(w - c), mix(480.0, 1250.0, h.z), mix(260.0, 880.0, k.y), lob)); }
  float tw = smoothstep(20.0, 260.0, T);
  float H = max(deck, T + deck * 0.35), open = fb(q, 6, 88) + 0.35 * fb(q, 24, 93);
  float gap = smoothstep(0.34, 0.50, open) * (1.0 - tw); H = mix(H, -620.0, gap);
  o = vec4(H, 1.0, tw, smoothstep(0.1, 0.5, fb(q, 14, 61)));
}`;
const FINISH = /* glsl */`uniform sampler2D tH; out vec4 o; const float L = ${CLOUD_TILE.toFixed(1)};
void main(){ vec4 c = texture(tH, vUv); const float e = 48.0; float k = e / L;
  vec2 g = vec2(texture(tH, vUv + vec2(k, 0)).r - texture(tH, vUv - vec2(k, 0)).r, texture(tH, vUv + vec2(0, k)).r - texture(tH, vUv - vec2(0, k)).r) / (2.0 * e);
  c.g = max(1.0 / sqrt(1.0 + dot(g, g)), 0.16); o = c; }`;
const SHADE = /* glsl */`uniform sampler2D tH; uniform vec3 uSun; out vec4 o; const float L = ${CLOUD_TILE.toFixed(1)};
void main(){
  vec2 dir = normalize(uSun.xz); float rise = uSun.y / length(uSun.xz), s0 = texture(tH, vUv).r, s1 = -600.0, t = 24.0;
  for (int i = 0; i < 150; i++) { float h = texture(tH, vUv + dir * t / L).r - t * rise; s0 = max(s0, h); if (t > 250.0) s1 = max(s1, h); t += 24.0 + t * 0.018; if (t > 9000.0) break; }
  float top = -600.0; for (int y = -8; y <= 8; y++) for (int x = -8; x <= 8; x++) top = max(top, texture(tH, vUv + vec2(x, y) * 92.0 / L).r);
  // From the sea the sun is seen through the deck about 7 to 10 km away.
  float open = 0.0; for (int i = 0; i < 24; i++) { float d = (1050.0 + float(i) * 15.0) / rise; open += texture(tH, vUv + dir * d / L).r < -380.0 ? 1.0 / 24.0 : 0.0; }
  o = vec4(s0, s1, top, smoothstep(0.5, 1.0, open)); }`;

export function bakeWeather(r) {
  const opt = { wrap: THREE.RepeatWrapping }, a = rt(N, N, opt), map = rt(N, N, opt), shade = rt(S, S, opt);
  const p1 = new Pass('uniform vec3 uSun;\n' + HEIGHT, { uHero: val(HERO.map(([x, z, q, h]) => new THREE.Vector4(x, z, q, h))), uSun: val(SUN_DIR) }), p2 = new Pass(FINISH, { tH: val(a.texture) }), p3 = new Pass(SHADE, { tH: val(map.texture), uSun: val(SUN_DIR) });
  p1.run(r, a); p2.run(r, map); p3.run(r, shade);
  const raw = new Uint16Array(N * N * 4), cpu = new Float32Array(N * N * 4); r.readRenderTargetPixels(map, 0, 0, N, N, raw);
  for (let i = 0; i < raw.length; i++) cpu[i] = THREE.DataUtils.fromHalfFloat(raw[i]);
  r.setRenderTarget(null); a.dispose(); p1.mat.dispose(); p2.mat.dispose(); p3.mat.dispose();
  // Bilinear lookup of height, steepness, tower-ness: the CPU's copy of what the shader reads.
  const sample = (x, z, out) => {
    const u = x / CLOUD_TILE * N - 0.5, v = z / CLOUD_TILE * N - 0.5, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, m = N - 1;
    const p = ((j & m) * N + (i & m)) * 4, q = ((j & m) * N + ((i + 1) & m)) * 4, s = (((j + 1) & m) * N + (i & m)) * 4, t = (((j + 1) & m) * N + ((i + 1) & m)) * 4;
    for (let k = 0; k < 3; k++) out[k] = (cpu[p + k] * (1 - f) + cpu[q + k] * f) * (1 - g) + (cpu[s + k] * (1 - f) + cpu[t + k] * f) * g;
    return out;
  };
  return { map: map.texture, shade: shade.texture, sample };
}
