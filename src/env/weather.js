// The weather map: one tiling 24.6 km square that says how high the cloud top stands everywhere.
// tMap:   r = height of the deck in metres, g = height of the tower here, b = metres inside (+) or outside (-) the tower's outline, a = rain 0..1
// tShade: r = height above which the sun is clear (for objects), g = the same for clouds, ignoring the nearest 250 m,
//         b = highest cloud top within 700 m (for skipping empty air), a = openings in the deck as seen from the sea
import * as THREE from 'three';
import { Pass, rt, val } from './gpu.js';
import { CLOUD_TILE } from './lighting.js';
import { SUN_DIR } from '../core/shared.js';
import { GLSL_HASH } from './noise.js';

const N = 1024, S = 512;
// Towers placed by hand around the start: x, z, radius, height (negative = its base floats above the deck and it rains). The rest is scattered.
const HERO = [[-2500, -4700, 820, 1080], [-3700, -2300, 560, 760], [-900, -8200, 900, 960], [1500, -6300, 460, 620], [5600, -7300, 760, -900], [-4600, 1500, 800, 940], [-1900, 3500, 520, 640], [2600, 3900, 760, 860], [8200, -2900, 620, 560], [-6200, -6600, 1000, -1150], [3300, -10800, 900, 980]];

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
// A tower is a crowd of turrets: a main column and smaller ones leaning on it, each with its own height.
void tower(vec2 d, float r, float h, int id, inout vec4 acc, inout float best){
  float rain = h < 0.0 ? 1.0 : 0.0; h = abs(h); if (dot(d, d) > r * r * 5.0) return;
  for (int i = 0; i < 7; i++) { vec3 k = hash3(ivec3(id, i, 311)); float a = 6.2832 * (float(i) / 6.0 + 0.12 * k.x); vec2 c = i == 0 ? vec2(0.0) : vec2(cos(a), sin(a)) * r * (0.55 + 0.45 * k.y);
    float ri = i == 0 ? r * 0.85 : r * mix(0.32, 0.66, k.z), hi = i == 0 ? h : h * mix(0.38, 0.92, fract(k.x * 9.7)), s = ri * 1.2 - sqrt(dot(d - c, d - c) + 0.14 * ri * ri), w = exp(clamp(s / 75.0, -30.0, 30.0));
    best = max(best, s); acc += vec4(hi, rain, 0.0, 1.0) * w; }
}
void main(){
  vec2 q = vUv, w = q * L; w += 260.0 * vec2(fb(q, 18, 5), fb(q, 18, 9)) + 70.0 * vec2(vn(q, 90, 15), vn(q, 90, 19));
  float lob = 0.6 * domes(w / L, 40, 3) + 0.4 * domes(w / L, 90, 4);
  float deck = 80.0 * fb(q, 7, 21) + 92.0 * (domes(w / L, 26, 31) - 0.62) + 72.0 * (domes(w / L, 60, 33) - 0.6) + 24.0 * (domes(q * vec2(1.0, 1.0), 150, 35) - 0.6);
  vec4 acc = vec4(0.0); float best = -2000.0;
  for (int i = 0; i < ${HERO.length}; i++) { vec4 c = uHero[i]; tower(wrapd(w - c.xy), c.z, c.w, i, acc, best); }
  vec2 cell = w / L * 7.0; ivec2 ci = ivec2(floor(cell));
  // Keep the opening's flight path, and the way to the sun from it, clear of scattered towers.
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 g = ci + ivec2(x, y); vec3 h = h2(g, 7, 71), k = h2(g, 7, 72); vec2 c = (vec2(g) + 0.15 + 0.7 * h.xy) * L / 7.0, d0 = wrapd(c);
    float along = dot(d0, normalize(uSun.xz)), side = abs(dot(d0, vec2(-uSun.z, uSun.x) / length(uSun.xz)));
    if (k.x > 0.66 || length(d0 - vec2(-600.0, -2500.0)) < 5600.0 || (along > 0.0 && along < 9500.0 && side < 3000.0)) continue;
    tower(wrapd(w - c), mix(330.0, 900.0, h.z), mix(380.0, 1100.0, k.y) * (k.z > 0.7 ? -1.0 : 1.0), 40 + wrapi(g.x, 7) * 7 + wrapi(g.y, 7), acc, best); }
  float hT = acc.a > 0.0 ? acc.r / acc.a : 300.0, rain = acc.a > 0.0 ? acc.g / acc.a : 0.0; best += (lob - 0.6) * 190.0 * smoothstep(-300.0, 0.0, best);
  float open = fb(q, 6, 88) + 0.35 * fb(q, 24, 93) + 0.16 * (0.6 - domes(w / L, 58, 97)), gap = smoothstep(0.30, 0.52, open) * (1.0 - smoothstep(-300.0, 100.0, best)); 
  // A long rift ahead and to the right of the start, running toward the sun: at a glider's flat view only something this long shows the sea.
  vec2 ra = vec2(900.0, -1350.0), rb = vec2(1750.0, -3700.0), rp = wrapd(w - ra), rd = rb - ra; float rk = clamp(dot(rp, rd) / dot(rd, rd), 0.0, 1.0), side = length(rp - rd * rk) - 150.0 - 170.0 * sin(3.1416 * rk);
  gap = max(gap, 1.0 - smoothstep(-90.0, 300.0, side + 300.0 * fb(q, 40, 61) - 150.0 * (domes(w / L, 44, 62) - 0.6)));
  deck = mix(deck, -560.0, gap);
  o = vec4(deck, hT, max(best, -1500.0), rain);
}`;
// Height of the smooth cloud top, towers included. Must follow macro() in clouds.js.
const TOPS = /* glsl */`uniform sampler2D tH; out vec4 o;
void main(){ vec4 c = texture(tH, vUv); float t = c.b > 0.0 ? c.g * min(pow(c.b / (0.62 * c.g), 1.0 / 2.6), 1.0) : -600.0; o = vec4(max(c.r, t), c.r, 0.0, 1.0); }`;
const SHADE = /* glsl */`uniform sampler2D tH; uniform vec3 uSun; out vec4 o; const float L = ${CLOUD_TILE.toFixed(1)};
void main(){
  vec2 dir = normalize(uSun.xz); float rise = uSun.y / length(uSun.xz), s0 = texture(tH, vUv).r, s1 = -600.0, t = 24.0;
  for (int i = 0; i < 150; i++) { float h = texture(tH, vUv + dir * t / L).r - t * rise; s0 = max(s0, h); if (t > 250.0) s1 = max(s1, h); t += 24.0 + t * 0.018; if (t > 9000.0) break; }
  float top = -600.0; for (int y = -8; y <= 8; y++) for (int x = -8; x <= 8; x++) top = max(top, texture(tH, vUv + vec2(x, y) * 92.0 / L).r);
  // From the sea the sun is seen through the deck about 7 to 10 km away.
  float open = 0.0; for (int i = 0; i < 24; i++) { float d = (1050.0 + float(i) * 15.0) / rise; open += texture(tH, vUv + dir * d / L).g < -380.0 ? 1.0 / 24.0 : 0.0; }
  o = vec4(s0, s1, top, smoothstep(0.5, 1.0, open)); }`;

export function bakeWeather(r) {
  const opt = { wrap: THREE.RepeatWrapping }, a = rt(N, N, opt), map = rt(N, N, opt), shade = rt(S, S, opt);
  const p1 = new Pass('uniform vec3 uSun;\n' + HEIGHT, { uHero: val(HERO.map(([x, z, q, h]) => new THREE.Vector4(x, z, q, h))), uSun: val(SUN_DIR) }), p2 = new Pass(TOPS, { tH: val(map.texture) }), p3 = new Pass(SHADE, { tH: val(a.texture), uSun: val(SUN_DIR) });
  p1.run(r, map); p2.run(r, a); p3.run(r, shade);
  const raw = new Uint16Array(N * N * 4), cpu = new Float32Array(N * N * 4); r.readRenderTargetPixels(map, 0, 0, N, N, raw);
  for (let i = 0; i < raw.length; i++) cpu[i] = THREE.DataUtils.fromHalfFloat(raw[i]);
  r.setRenderTarget(null); a.dispose(); p1.mat.dispose(); p2.mat.dispose(); p3.mat.dispose();
  // Bilinear lookup of deck height, tower height and outline: the CPU's copy of what the shader reads.
  const sample = (x, z, out) => {
    const u = x / CLOUD_TILE * N - 0.5, v = z / CLOUD_TILE * N - 0.5, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, m = N - 1;
    const p = ((j & m) * N + (i & m)) * 4, q = ((j & m) * N + ((i + 1) & m)) * 4, s = (((j + 1) & m) * N + (i & m)) * 4, t = (((j + 1) & m) * N + ((i + 1) & m)) * 4;
    for (let k = 0; k < 3; k++) out[k] = (cpu[p + k] * (1 - f) + cpu[q + k] * f) * (1 - g) + (cpu[s + k] * (1 - f) + cpu[t + k] * f) * g;
    return out;
  };
  return { map: map.texture, shade: shade.texture, sample };
}
