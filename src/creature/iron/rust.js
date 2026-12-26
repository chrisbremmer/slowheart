// Forged iron that has lived in salt water: maps made once on the graphics card, and the GLSL that turns them into a wet, layered surface.
import * as THREE from 'three';
import { GLSL_NOISE } from '../../core/shared.js';

const FIELD = /* glsl */`
varying vec2 vUv;
uint hu(ivec2 p, uint k){ uint h = uint(p.x) * 1597334677u ^ uint(p.y) * 3812015801u ^ k * 2654435769u; h ^= h >> 15; h *= 2246822519u; h ^= h >> 13; h *= 3266489917u; return h ^ (h >> 16); }
float h1(ivec2 p, uint k){ return float(hu(p, k) >> 8) / 16777216.0; }
ivec2 wrap(ivec2 i, ivec2 per){ return i + per * (ivec2(lessThan(i, ivec2(0))) - ivec2(greaterThanEqual(i, per))); } // i never lies further out than one period, and % of a negative number is not defined
float gn(vec2 p, ivec2 per, uint k){ // tiling gradient noise, about -1..1
  vec2 i = floor(p), f = p - i, w = f*f*f*(f*(f*6.-15.)+10.); ivec2 b = ivec2(i); float v[4];
  for (int c = 0; c < 4; c++) { ivec2 o = ivec2(c & 1, c >> 1); float a = h1(wrap(b + o, per), k) * 6.2831853; v[c] = dot(vec2(cos(a), sin(a)), f - vec2(o)); }
  return 1.45 * mix(mix(v[0], v[1], w.x), mix(v[2], v[3], w.x), w.y); }
float fb(vec2 p, ivec2 f, int oct, uint k){ float a = 0.5, r = 0.0; for (int i = 0; i < oct; i++) { r += a * gn(p * vec2(f), f, k + uint(i)); f *= 2; a *= 0.52; } return r; }
// Corrosion pits: ragged spots of many sizes; some cells are empty.
float pits(vec2 p, ivec2 f, float fill, uint k){ p *= vec2(f); ivec2 b = ivec2(floor(p)); float r = 0.0, rag = 0.16 * gn(p * 3.0, f * 3, k + 9u);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 c = b + ivec2(x, y), q = wrap(c, f); if (h1(q, k + 3u) > fill) continue;
    vec2 o = vec2(c) + vec2(h1(q, k), h1(q, k + 1u)) - p; o.x *= 0.6 + 0.5 * h1(q, k + 4u); float u = h1(q, k + 2u), R = mix(0.10, 0.50, u * u); r = max(r, smoothstep(R, R * 0.45, length(o) + rag) * (0.45 + 0.55 * h1(q, k + 6u))); }
  return r; }
struct Rust { float height, scale, flake, pit, grain, streak; };
// One tile is two bar circumferences long and one round, so 2:1 keeps features round; long features use fewer cells along u.
Rust rust(vec2 p) {
  Rust o; vec2 w = vec2(fb(p, ivec2(8, 4), 3, 11u), fb(p, ivec2(8, 4), 3, 23u)); vec2 q = p + w * vec2(0.022, 0.05);
  float fine = fb(q, ivec2(48, 24), 4, 41u), mid = fb(q, ivec2(9, 7), 5, 57u);
  o.scale = smoothstep(-0.10, 0.02, mid + 0.35 * fine + 0.05);
  float fl = fb(q + 0.31, ivec2(12, 13), 5, 71u) + 0.45 * fb(p, ivec2(3, 2), 2, 83u) + 0.16 * fine;
  o.flake = smoothstep(0.15, 0.21, fl);
  float dens = smoothstep(-0.35, 0.35, fb(p, ivec2(4, 2), 3, 97u));
  o.pit = max(max(max(pits(q, ivec2(42, 21), 0.18 + 0.34 * dens, 149u), 0.95 * pits(q, ivec2(70, 35), 0.32 + 0.38 * dens, 101u)), pits(q, ivec2(130, 65), 0.08 + 0.55 * dens, 113u)), 0.75 * pits(p, ivec2(260, 130), 0.15 + 0.6 * dens, 127u));
  o.grain = 0.5 + 0.5 * fb(p, ivec2(120, 60), 4, 131u);
  o.streak = smoothstep(-0.1, 0.5, fb(p + w * 0.01, ivec2(3, 40), 4, 151u) + 0.3 * fb(p, ivec2(4, 3), 2, 163u));
  o.height = 0.30 * fb(p, ivec2(10, 6), 3, 171u) + 0.30 * o.scale * (0.8 + 0.4 * fine) - 0.16 * o.flake + 0.10 * o.flake * fine + (0.12 + 0.10 * (1.0 - o.scale) + 0.10 * o.flake) * o.grain - 0.26 * o.pit + 0.05 * fine;
  return o; }`;

// Two tiling maps with mips. A: scale plates, orange flake, pits, grain. B: slope along u and v, height, streaks.
export function makeRustMaps(renderer, w = 2048, strips = 8) {
  const make = () => { const t = new THREE.WebGLRenderTarget(w, w / 2, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8 }); return t; };
  const vert = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', scene = new THREE.Scene(), cam = new THREE.Camera(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; scene.add(quad);
  const old = renderer.getRenderTarget(), out = [
    'Rust r = rust(vUv); gl_FragColor = vec4(r.scale, r.flake, r.pit, r.grain);',
    // Heights are about 5 cm on a tile 6.3 m long.
    'float e = 1.0 / 2048.0; Rust r = rust(vUv); float a = rust(vUv + vec2(e, 0)).height, b = rust(vUv + vec2(0, 2.0 * e)).height; vec2 g = vec2(a - r.height, b - r.height) * 0.05 / (6.28 * e); gl_FragColor = vec4(clamp(g * 0.45, -0.5, 0.5) + 0.5, clamp(r.height * 0.7 + 0.45, 0.0, 1.0), r.streak);',
  ].map(body => { const t = make(), m = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: FIELD + 'void main(){ ' + body + ' }', depthTest: false, depthWrite: false }); quad.material = m;
    // In strips, handed to the card one by one: drawn in one piece a map takes a weak card seconds, and Windows takes the card away from a page after two.
    t.scissorTest = true; for (let i = 0; i < strips; i++) { t.scissor.set(0, i * w / 2 / strips, w, w / 2 / strips); t.texture.generateMipmaps = i === strips - 1; renderer.setRenderTarget(t); renderer.render(scene, cam); renderer.getContext?.().flush(); } // tests without a browser hand in a renderer with no context
    m.dispose(); return t.texture; });
  renderer.setRenderTarget(old); quad.geometry.dispose(); return out;
}

export const GLSL_IRON = GLSL_NOISE + /* glsl */`
uniform sampler2D tRustA, tRustB;
struct Iron { vec3 alb; float rough; float metal; vec3 n; float coat; };
// uv: map coordinates. o: metres in the part's own space, for variation larger than a tile. T, B, N: surface frame.
// wear: rubbed contact; crev: sheltered joint; run: rust runs and salt; seed: 0..1 per part; wet: 0..1.
Iron iron(vec2 uv, vec3 o, vec3 T, vec3 B, vec3 N, float wear, float crev, float run, float seed, float wet) {
  Iron r; vec2 u2 = vec2(uv.x * 0.75, uv.y) + vec2(seed * 7.31, seed * 3.7);
  uv += vec2(seed * 13.7, seed * 5.3);
  vec4 a = texture2D(tRustA, uv), b = texture2D(tRustB, uv), c = texture2D(tRustA, u2);
  float big = shNoise(o * 0.55 + seed * 91.0), big2 = shNoise(o * 1.7 + seed * 37.0 + 9.0);
  wear = clamp(wear * 1.5 - 0.35 * a.z + 0.5 * (big2 - 0.5), 0.0, 1.0) * step(0.02, wear);
  // How far gone this part is: mostly dark, tight patina, or mostly open rust.
  float open = clamp(0.36 + 0.70 * (seed - 0.5) + 1.1 * (big - 0.5) + 0.6 * crev, 0.0, 1.0);
  float plate = a.x * smoothstep(0.75, 0.25, open + 0.35 * (1.0 - c.x));
  float flake = clamp(a.y * smoothstep(0.05, 0.4, open + 0.25 * big2) + 0.7 * c.y * smoothstep(0.35, 0.65, open), 0.0, 1.0) * (1.0 - wear);
  vec3 patina = mix(vec3(0.088, 0.052, 0.038), vec3(0.128, 0.082, 0.068), big2) * (0.66 + 0.7 * a.w);
  vec3 rust = mix(vec3(0.246, 0.122, 0.078), vec3(0.214, 0.122, 0.098), smoothstep(0.35, 0.8, fract(seed * 7.7) + 0.5 * (big2 - 0.5))) * (0.45 + 1.0 * a.w); // red brown, some links leaning to purple
  vec3 fresh = mix(vec3(0.390, 0.196, 0.104), vec3(0.420, 0.262, 0.150), clamp(crev * 1.2 + big2 - 0.6, 0.0, 1.0)) * (0.55 + 0.8 * a.w);
  r.alb = mix(rust, patina, plate); r.alb = mix(r.alb, fresh, flake * 0.85);
  r.alb = mix(r.alb, fresh * 0.9, clamp(crev * 1.3 - 0.35 + 0.5 * (a.w - 0.5), 0.0, 1.0) * 0.6);
  r.rough = mix(0.92, 0.62, plate); r.rough = mix(r.rough, 0.95, flake);
  r.alb = mix(r.alb, vec3(0.028, 0.016, 0.013), a.z * 0.88 * (1.0 - 0.6 * wear)); r.rough = mix(r.rough, 0.9, a.z * 0.6);
  // Loose flakes standing up from the scale: small pale flecks between the pits.
  float fleck = smoothstep(0.70, 0.86, c.w + 0.30 * (a.w - 0.5)) * (1.0 - a.z) * (1.0 - wear); r.alb = mix(r.alb, vec3(0.520, 0.300, 0.180), fleck * 0.55);
  // Rust runs, then thin chalky salt, both drawn out along the part.
  float st = b.w * smoothstep(0.02, 0.5, run); r.alb = mix(r.alb, vec3(0.210, 0.092, 0.046) * (0.6 + 0.6 * a.w), st * 0.42);
  float salt = smoothstep(0.62, 0.95, texture2D(tRustB, u2 * vec2(1.0, 2.0) + 0.37).w + 0.35 * (big - 0.5)) * smoothstep(0.45, 0.8, big2 + 0.35 * run) * (1.0 - 0.7 * wet); r.alb = mix(r.alb, vec3(0.42, 0.40, 0.37), salt * 0.5); r.rough = mix(r.rough, 0.9, salt);
  // Bare metal is grey-brown and scuffed, not chrome.
  r.metal = wear * 0.85; r.alb = mix(r.alb, vec3(0.215, 0.185, 0.168) * (0.7 + 0.5 * a.w), wear); r.rough = mix(r.rough, 0.40, wear);
  vec2 g = (b.xy - 0.5) / 0.45 * (1.0 - 0.75 * wear);
  r.n = normalize(N - (T * g.x + B * g.y) * 1.6);
  // Each part has a brightness and a hue of its own, over a stop from one to the next, as in any heap of old chain.
  r.alb *= 1.32 * exp2(1.35 * (fract(seed * 23.7) - 0.5) + vec3(0.48, 0.0, -0.48) * (fract(seed * 51.3) - 0.5));
  // Water soaks rust dark and lies as a film on the tight parts; pits and grain poke through.
  float film = wet * smoothstep(0.25, 0.7, 0.45 + 0.75 * wet - 0.45 * flake - 0.35 * a.w * (1.0 - plate) + 0.5 * (big2 - 0.5) + 0.35 * a.z);
  r.alb *= mix(1.0, 0.64, wet * (1.0 - r.metal)); r.alb = mix(r.alb, r.alb * r.alb * 6.0, 0.25 * wet * (1.0 - r.metal));
  r.coat = film * (0.35 + 0.65 * plate); return r; } // loose rust drinks the water, only the tight scale keeps a film of it
float ggx(float nh, float a){ a *= a; float d = nh * nh * (a - 1.0) + 1.0; return a / (d * d); } // times PI: sun colour is irradiance over PI
// hn: outward normal of the hide nearby; near: 1 on the hide .. 0 far from it. vis: direct sun. ao: open sky.
vec3 lightIron(Iron m, vec3 N, vec3 v, vec3 p, float vis, float ao, vec3 hn, float near) {
  vec3 n = m.n; float nl = max(dot(n, uSunDir), 0.0), nv = clamp(dot(n, v), 0.02, 1.0); vec3 sun = shSunColor() * vis * shCloudShadow(p); // dots are held to 1 here and below: pow of a negative number is not defined
  // The body fills half the sky for iron lying on it.
  float hide = near * smoothstep(0.55, -0.75, dot(n, hn)); vec3 dark = vec3(0.05, 0.055, 0.065);
  vec3 amb = shAmbient(n) * mix(1.0, 0.16, hide) * ao;
  vec3 c = m.alb * (1.0 - m.metal) * (sun * nl + amb);
  vec3 h = normalize(uSunDir + v), F0 = mix(vec3(0.035), m.alb * 1.7, m.metal); float vh = clamp(dot(v, h), 0.0, 1.0), a = m.rough * m.rough;
  // Links too small to resolve scatter the sun, they do not sparkle.
  vec3 qx = dFdx(N), qy = dFdy(N); float spread = min(0.5 * (dot(qx, qx) + dot(qy, qy)), 1.0); a = sqrt(min(a * a + spread, 1.0));
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - vh, 5.0); float k = a * 0.5 + 0.04;
  c += sun * nl * F * ggx(max(dot(n, h), 0.0), a) / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
  vec3 r = reflect(-v, n), re = normalize(mix(r, n, a)); float so = clamp(pow(nv + ao, 1.0 + 2.0 * (1.0 - m.rough)) - 1.0 + ao, 0.0, 1.0);
  float rh = near * smoothstep(0.35, -0.35, dot(r, hn));
  vec3 env = mix(mix(shSky(re), shAmbient(n), m.rough * m.rough), shAmbient(hn) * dark, rh) * so;
  c += env * (F0 + (max(vec3(1.0 - m.rough), F0) - F0) * pow(1.0 - nv, 5.0)) * (1.0 - 0.55 * m.rough);
  // Water film: a second, tight highlight on a smoother normal.
  vec3 wn = normalize(mix(n, N, 0.62)), wr = reflect(-v, wn); float wv = clamp(dot(wn, v), 0.0, 1.0), f = 0.022 + 0.978 * pow(1.0 - wv, 5.0), wh = near * smoothstep(0.2, -0.25, dot(wr, hn));
  c = c * (1.0 - f * m.coat) + m.coat * f * mix(shSky(wr), shAmbient(hn) * dark, wh) * so;
  float wl = max(dot(wn, uSunDir), 0.0); c += m.coat * sun * smoothstep(0.0, 0.1, wl) * (0.022 + 0.978 * pow(1.0 - vh, 5.0)) * ggx(max(dot(wn, h), 0.0), sqrt(0.010 + spread)) * 0.25;
  return c; }
`;
