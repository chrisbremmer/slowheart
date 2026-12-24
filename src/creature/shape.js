// The resting body: its profile, where things sit on it, and the GLSL that turns both into relief.
// Resting space: a = metres from the nose, theta = angle round the body (0 back, +PI/2 right, PI belly).
import * as THREE from 'three';
import { BODY_LENGTH, GLSL_NOISE } from '../core/shared.js';
export const L = BODY_LENGTH;
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// metres from nose: half width, height above the spine, depth below it, squareness of the section
const PROFILE = [
  [0, 13, 8, 13, 2.2], [30, 27, 15, 26, 2.3], [62, 40, 22, 38, 2.45], [100, 51, 31, 47, 2.6], [140, 56, 37, 50, 2.6], [185, 52, 36, 46, 2.4], [230, 49, 36, 45, 2.25], [300, 57.5, 43, 53, 2.2], [380, 57, 45, 52, 2.15],
  [500, 51, 43, 45, 2.1], [680, 41, 36, 36, 2.05], [880, 30, 29, 27, 2], [1080, 20.5, 23, 20.5, 2], [1260, 13, 17.5, 15, 2], [1420, 8, 12.5, 10.5, 2], [1520, 5.6, 8.2, 7, 2], [1560, 4.6, 5.2, 4.4, 2], [1588, 2.2, 2.4, 2.1, 2], [1609, 0.25, 0.3, 0.3, 2],
];
export const PROF_N = 1024;
function monotone(xs, ys) { // Fritsch-Carlson: smooth, never overshoots
  const n = xs.length, d = [], m = []; for (let i = 0; i < n - 1; i++) d[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
  m[0] = d[0]; m[n - 1] = d[n - 2]; for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]);
  return x => { let i = 0; while (i < n - 2 && x > xs[i + 1]) i++; const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * ys[i + 1] + (t3 - t2) * h * m[i + 1]; };
}
const xs = PROFILE.map(p => p[0]), cols = [1, 2, 3, 4].map(k => monotone(xs, PROFILE.map(p => p[k])));
export const profile = a => cols.map(f => f(Math.min(Math.max(a, 0), L)));
export function sectionRadius(a, theta) {
  const [W, U, D, n] = profile(a), c = Math.cos(theta), q = Math.min(Math.max((c + 0.35) / 0.7, 0), 1), h = D + (U - D) * q * q * (3 - 2 * q);
  const nose = Math.sqrt(Math.max(0, 1 - (1 - Math.min(a / 34, 1)) ** 2)); return nose * Math.pow(Math.pow(Math.abs(Math.sin(theta)) / W, n) + Math.pow(Math.abs(c) / h, n), -1 / n);
}

// Head and hind parts share one texture, but the head gets nearly four times the detail per metre.
export const WK = 0.45;
export const warpU = s => (-WK + Math.sqrt(WK * WK + 4 * (1 - WK) * s)) / (2 * (1 - WK));
export const unwarpU = u => u * (WK + (1 - WK) * u);
export const EYE = { a: 139, theta: 1.36, w: 9.6, hu: 5.3, hl: 4.0, tilt: 0.16, R: 10.6 };
export const WOUNDS = [[420, 1.16, 19, 7.2], [612, -0.95, 14, 5.5], [655, 1.42, 9, 3.8]];  // a, theta, half length, half height

// Seeded placement, shared by the baked relief and the real geometry that grows on it.
const r = rng(4711);
export const SCARS = []; export const COLONIES = [];
for (let i = 0; i < 44; i++) { // long raking scars, some in parallel sets like tooth marks
  const a = 60 + Math.pow(r(), 1.25) * 1250, side = r() < 0.55 ? 1 : -1, th = side * (0.55 + r() * 1.5), len = 14 + r() * r() * 95, dir = -0.5 + r() * 1.3 + (r() < 0.2 ? 1 : 0), w = 0.5 + r() * r() * 2.0, set = r() < 0.34 ? 3 : 1;
  for (let k = 0; k < set && SCARS.length < 64; k++) { const R = sectionRadius(a, th); SCARS.push([a + k * 2.5, th + side * k * (4.2 + r() * 2) / R, a + k * 5 + Math.cos(dir) * len * (0.8 + r() * 0.3), th + side * k * 5 / R + Math.sin(dir) * len / R, w, 0.35 + r() * 0.65]); }
}
while (SCARS.length < 64) SCARS.push([0, 0, 1, 0, 0.01, 0]);
const col = (a, t, rad, k) => COLONIES.push([a, t, rad, k]);
col(84, 0.52, 15, 1); col(112, -0.45, 17, 1); col(48, -0.8, 9, .7); col(66, 2.05, 13, .8); col(52, -2.0, 15, .8); col(118, 0.98, 9, .6); col(196, 0.7, 20, 1); col(232, -0.75, 24, 1); col(178, 1.95, 12, .7);
for (let i = COLONIES.length; i < 40; i++) { const a = 260 + Math.pow(r(), 1.15) * 950, side = r() < 0.5 ? 1 : -1; col(a, side * (0.32 + r() * r() * 1.5), 8 + r() * 20 * (1 - a / 2100), 0.5 + 0.5 * r()); }

const vec = (list, n) => list.map(v => Array.from({ length: 4 }, (_, i) => v[i + n] ?? 0)).flat();
export function shapeUniforms() {
  const t = (data, w, h) => { const x = new THREE.DataTexture(new Float32Array(data), w, h, THREE.RGBAFormat, THREE.FloatType); x.needsUpdate = true; return x; };
  const prof = []; for (let i = 0; i < PROF_N; i++) prof.push(...profile(i / (PROF_N - 1) * L));
  return { tProf: { value: t(prof, PROF_N, 1) }, tScar: { value: t([...vec(SCARS, 0), ...vec(SCARS, 4)], 64, 2) }, tCol: { value: t(vec(COLONIES, 0), 40, 1) } };
}
const f = x => Number(x).toFixed(4);
export const GLSL_WARP = /* glsl */`
float shWarpU(float s) { return (-${f(WK)} + sqrt(${f(WK * WK)} + ${f(4 * (1 - WK))} * max(s, 0.0))) / ${f(2 * (1 - WK))}; }
float shUnwarpU(float u) { return u * (${f(WK)} + ${f(1 - WK)} * u); }
`;
export const GLSL_SHAPE = GLSL_NOISE + GLSL_WARP + /* glsl */`
#define LEN ${f(L)}
uniform sampler2D tProf, tScar, tCol;
float gauss(float x) { return exp(-x * x); }
vec4 prof(float a) { float f = clamp(a / LEN, 0.0, 1.0) * ${f(PROF_N - 1)}; int i = int(min(floor(f), ${f(PROF_N - 2)})); return mix(texelFetch(tProf, ivec2(i, 0), 0), texelFetch(tProf, ivec2(i + 1, 0), 0), f - float(i)); }
float section(float a, float th) {
  vec4 p = prof(a); float c = cos(th), h = mix(p.z, p.y, smoothstep(-0.35, 0.35, c)), nose = sqrt(max(0.0, 1.0 - pow(1.0 - min(a / 34.0, 1.0), 2.0)));
  return nose * pow(pow(abs(sin(th)) / p.x, p.w) + pow(abs(c) / h, p.w), -1.0 / p.w);
}
float n3(vec3 p) { return shNoise(p) * 2.0 - 1.0; }
float fb3(vec3 p) { float r = 0.0, a = 0.55; for (int i = 0; i < 4; i++) { r += a * n3(p); p = p.yzx * 2.07 + 3.1; a *= 0.5; } return r; }
float sdSeg(vec2 p, vec2 a, vec2 b, out float t) { vec2 d = b - a; t = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0); return length(p - a - d * t); }
// Cone field: height of a barnacle, 0..1, with a crater, and a cell id.
vec3 cones(vec2 p) {
  vec2 i = floor(p); float best = 0.0, id = 0.0, rim = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = i + vec2(x, y); float h = shHash(c + 7.3), h2 = shHash(c + 91.7); if (h < 0.22) continue;
    vec2 o = c + 0.5 + 0.38 * (vec2(shHash(c + 3.1), shHash(c + 17.9)) * 2.0 - 1.0); float r = mix(0.30, 0.62, h2 * h2), d = length(p - o) / r, an = atan(p.y - o.y, p.x - o.x);
    d *= 1.0 + 0.10 * sin(an * 7.0 + h * 40.0) + 0.04 * sin(an * 19.0);
    float e = sqrt(max(0.0, 1.0 - pow(clamp((d - 0.30) / 0.72, 0.0, 1.0), 2.0))) * r * 1.15; e *= smoothstep(0.10, 0.33, d) * 0.62 + 0.38; if (e > best) { best = e; id = h; rim = 1.0 - smoothstep(0.0, 0.34, d); }
  }
  return vec3(best, id, rim);
}
// Relief of the whole animal. at = (metres from nose, theta); fw = metres per sample, so detail too fine to hold is left out.
// Returns the radius. m: pale scar tissue, moss, wound, encrusted.   e: folded lid tissue / inside of mouth, bone, blood pink, pleat
float body(vec2 at, float fw, out vec4 m, out vec4 e) {
  float a = at.x, th = at.y, at1 = abs(th), sg = th < 0.0 ? -1.0 : 1.0, R0 = section(a, th), y = cos(th) * R0, x = sin(th) * R0; vec3 Q = vec3(a, y, x); m = vec4(0.0); e = vec4(0.0);
  float fine = 1.0 - smoothstep(0.7, 2.0, fw), nose = smoothstep(4.0, 46.0, a), tailF = 1.0 - smoothstep(1350.0, 1560.0, a), size = clamp(R0 / 50.0, 0.12, 1.1), h = 0.0;
  // muscle and blubber: slow swells, longer than they are wide
  float slow = fb3(Q * vec3(0.0105, 0.021, 0.021) + 4.0); h += slow * 4.6 * size * nose; h += fb3(Q * vec3(0.034, 0.05, 0.05) + 11.0) * 1.7 * size * nose;
  // keel: a knuckled ridge down the back, one hump per vertebra
  float kx = a / 31.0 + 0.55 * n3(vec3(a * 0.013, 0.0, 3.0)), kn = fract(kx), hump = smoothstep(0.0, 0.55, kn) * (1.0 - smoothstep(0.55, 1.0, kn)) * (0.45 + 0.9 * shHash(vec2(floor(kx), 4.0))), dx = at1 * R0;
  float keelA = smoothstep(150.0, 330.0, a) * mix(1.0, 0.20, smoothstep(650.0, 1300.0, a)) * tailF;
  h += keelA * gauss(dx / (12.0 + 5.0 * hump)) * (5.6 + 5.8 * hump) * step(cos(th), 2.0) + keelA * 1.8 * gauss((dx - 27.0) / 6.0) * (0.4 + 0.6 * hump);
  h += keelA * 1.4 * gauss(dx / 22.0) * fb3(Q * 0.16 + 9.0);
  h += 2.6 * size * gauss((3.14159 - at1) * R0 / 5.0) * smoothstep(480.0, 640.0, a) * tailF * (0.7 + 0.5 * n3(vec3(a * 0.05, 1.0, 1.0)));
  // muscle blocks folded like a fish's, showing through the hide of the hind body
  { float ch = a / 23.0 + 1.5 * abs(at1 - 1.45) - 0.5 * abs(at1 - 2.3) + 0.25 * n3(Q * 0.03 + 88.0), t = fract(ch); h += 1.7 * size * smoothstep(560.0, 760.0, a) * tailF * (smoothstep(0.0, 0.5, t) * (1.0 - smoothstep(0.72, 1.0, t)) - 0.45); }
  // flank furrow under the back muscle
  float fl = th * sg - 1.18 - 0.09 * sin(a * 0.011); h -= 2.0 * size * gauss(fl / 0.10) * smoothstep(260.0, 420.0, a) * tailF; h += 1.7 * size * gauss((fl - 0.25) / 0.17) * smoothstep(260.0, 420.0, a) * tailF;
  // ---- head ----
  float head = 1.0 - smoothstep(170.0, 260.0, a);
  if (a < 300.0) {
    // broad brow over the eye, a keel down the snout, two blow holes on a raised mound
    h += 7.5 * gauss((a - 128.0) / 36.0) * gauss((at1 - 0.86) / 0.24); h += 2.6 * gauss((a - 96.0) / 60.0) * gauss(at1 / 0.10); h += 3.4 * gauss((a - 118.0) / 17.0) * gauss(at1 / 0.24);
    float bx = (at1 * R0 - 4.2), by = a - 118.0, bl = length(vec2(bx * 1.9 + by * 0.35, by * 0.62)) - 2.7; h -= 5.0 * (1.0 - smoothstep(-1.4, 0.7, bl)); h += 1.5 * gauss((bl - 1.5) / 1.2); e.x = max(e.x, 1.0 - smoothstep(-1.0, 0.6, bl));
    // bony ridges either side of the snout
    h += 2.6 * gauss((at1 - 0.55 - a * 0.0012) / 0.075) * smoothstep(12.0, 50.0, a) * (1.0 - smoothstep(100.0, 150.0, a));
    // jaw line: starts at the lip, arches, then turns down behind the corner under the eye
    float my = mix(1.0, 13.0, smoothstep(0.0, 70.0, a)) - 31.0 * smoothstep(72.0, 172.0, a) - 9.0 * smoothstep(150.0, 186.0, a) + 0.7 * n3(vec3(a * 0.09, sg, 0.0)), md = y - my, mEnd = 1.0 - smoothstep(158.0, 186.0, a), on = step(0.0, 1.9 - at1 + 9.0 * mEnd);
    h += mEnd * (2.6 * gauss((md - 3.4) / 2.6) + 4.6 * gauss((md + 5.6) / 3.8) + 1.6 * gauss((md + 14.0) / 5.0)) * nose; float gap = gauss(md / max(0.85, fw)) ; h -= (5.4 * gap + 1.2 * gauss(md / 2.6)) * mEnd * smoothstep(1.0, 14.0, a);
    e.x = max(e.x, gap * mEnd); m.x += 0.20 * mEnd * smoothstep(0.35, 0.8, shNoise(vec3(a * 0.5, md * 0.35, 4.0))) * gauss((md + 4.6) / 3.6);
    // deep fold behind the jaw and neck
    for (int i = 0; i < 3; i++) { float fi = float(i), fa = 196.0 + fi * 17.0 + 13.0 * cos(th * 1.0 + 0.4) + 5.0 * n3(vec3(th * 1.6, fi, sg)); h -= (2.1 - 0.4 * fi) * gauss((a - fa) / 2.2) * smoothstep(0.5, 1.1, at1) * (1.0 - 0.6 * smoothstep(1.9, 2.4, at1)); h += 1.4 * gauss((a - fa - 6.0) / 5.0) * smoothstep(0.5, 1.1, at1) * (1.0 - 0.6 * smoothstep(1.9, 2.4, at1)); }
  }
  // a smooth chin plate edged by the lip, with a central keel and blunt knobs, before the pleats begin
  { float ch = smoothstep(1.7, 2.1, at1) * smoothstep(8.0, 30.0, a) * (1.0 - smoothstep(110.0, 175.0, a)); h += ch * (2.4 * gauss((3.14159 - at1) * R0 / 4.5) - 1.3 * gauss(((3.14159 - at1) * R0 - 10.0) / 4.0)); vec2 g = vec2(a / 11.0, (3.14159 - at1) * R0 / 9.0), c = floor(g); float q = shHash(c + 31.0 + sg); h += ch * step(0.45, q) * 1.5 * gauss(length((fract(g) - 0.5 - 0.25 * (q - 0.7)) * vec2(11.0, 9.0)) / 2.1); }
  // throat pleats from the chin to behind the chest
  { float p0 = 1.93 + 0.12 * smoothstep(0.0, 160.0, a) - 0.18 * smoothstep(200.0, 330.0, a), q = (at1 - p0) / (3.14159265 - p0) * 15.0 + 0.55 * n3(vec3(a * 0.013, at1 * 3.0, sg)) * step(0.0, at1 - p0) * smoothstep(3.14, 2.9, at1);
    float id = floor(q), end = 470.0 + 150.0 * shHash(vec2(id, id > 12.5 ? 0.0 : sg)) , amp = smoothstep(-0.6, 0.8, q) * smoothstep(70.0 + 26.0 * smoothstep(1.9, 3.1, at1), 150.0 + 26.0 * smoothstep(1.9, 3.1, at1), a) * (1.0 - smoothstep(end - 90.0, end, a)), t = abs(fract(q) - 0.5) * 2.0, w = max(0.17, fw * 0.30);
    float g = smoothstep(1.0 - w * 2.0, 1.0, t); h += amp * (1.15 * sqrt(max(0.0, 1.0 - t * t * 0.92)) - 0.75 - 1.7 * g); e.w = amp * g; }
  // rolls of skin round the body, strongest behind the head and low on the flank
  { float wv = a / 24.0 + 1.1 * n3(Q * vec3(0.012, 0.020, 0.020) + 21.0) + 0.10 * n3(Q * 0.12) + 0.5 * cos(th), t = abs(fract(wv) - 0.5) * 2.0, amp = smoothstep(180.0, 260.0, a) * tailF * size * smoothstep(-0.25, 0.4, n3(Q * vec3(0.008, 0.022, 0.022) + 31.0)) * smoothstep(0.35, 0.8, at1) * (1.0 - 0.78 * smoothstep(1.7, 2.2, at1) * smoothstep(560.0, 440.0, a));
    h += amp * (1.5 * sqrt(max(0.0, 1.0 - t * t)) - 1.0 * smoothstep(0.55, 1.0, t) - 0.35 * smoothstep(0.88, 1.0, t)); }
  // wrinkles a few metres apart, always across the body, broken into patches
  if (fine > 0.0) { float w1 = a / 4.6 + 2.2 * fb3(Q * 0.045 + 2.0), t = abs(fract(w1) - 0.5) * 2.0, k = smoothstep(-0.2, 0.5, n3(Q * 0.021 + 8.0)); h -= fine * size * k * nose * 0.50 * smoothstep(0.62, 1.0, t) * (1.0 - 0.9 * smoothstep(1.75, 2.05, at1) * smoothstep(620.0, 480.0, a)); h += fine * 0.34 * size * nose * fb3(Q * 0.33); }
  // pits along the flank
  { float c = a / 19.0, id = floor(c), cx = (fract(c) - 0.5 + 0.5 * (shHash(vec2(id, sg)) - 0.5)) * 19.0, cy = (at1 - 1.38 - 0.14 * (shHash(vec2(id, 3.0 + sg)) - 0.5)) * R0, d = length(vec2(cx, cy)); float on = smoothstep(330.0, 390.0, a) * tailF; h += on * (0.35 * gauss((d - 1.9) / 1.0) - 0.9 * gauss(d / 1.1)); m.x += on * 0.12 * gauss((d - 1.9) / 1.0); }
  // old scars: a trough with a raised, pale healed edge
  vec2 P = vec2(a, th * R0); P += 1.7 * vec2(n3(Q * 0.11 + 5.0), n3(Q * 0.11 + 15.0));
  for (int i = 0; i < 64; i++) {
    vec4 s0 = texelFetch(tScar, ivec2(i, 0), 0), s1 = texelFetch(tScar, ivec2(i, 1), 0); if (a < min(s0.x, s0.z) - 14.0 || a > max(s0.x, s0.z) + 14.0) continue; float t, d = sdSeg(P, vec2(s0.x, s0.y * R0), vec2(s0.z, s0.w * R0), t), w = s1.x * (0.35 + 0.65 * sin(3.14159 * clamp(t * 0.94 + 0.03, 0.0, 1.0))) * (0.8 + 0.4 * shNoise(vec2(t * 30.0, float(i)))); if (d > w * 7.0 + 2.0) continue;
    float ww = max(w, fw * 0.6), k = w / ww; h += s1.y * k * (-1.0 * w * gauss(d / ww) + 0.55 * w * gauss((d - 1.9 * ww) / (0.9 * ww))); m.x = max(m.x, k * s1.y * (0.95 * gauss((d - 1.2 * w) / (1.1 * ww)) + 0.35 * gauss(d / ww)));
  }
  // ring scars left by old barnacles: clustered, touching, worst on the jaw
  { float dens = max(smoothstep(300.0, 150.0, a) * smoothstep(1.35, 1.75, at1) * smoothstep(18.0, 40.0, a), 0.50 * smoothstep(0.12, 0.42, n3(Q * vec3(0.012, 0.03, 0.03) + 77.0))) * smoothstep(-0.25, 0.35, n3(Q * 0.045 + 66.0));
    for (int k = 0; k < 2; k++) { float cs = k == 0 ? 5.2 : 2.9; vec2 g = P / cs + float(k) * 5.3, i0 = floor(g); for (int y1 = -1; y1 <= 1; y1++) for (int x1 = -1; x1 <= 1; x1++) { vec2 c = i0 + vec2(x1, y1); float q0 = shHash(c + 13.0 + sg); if (q0 > dens * 0.95 * smoothstep(3.08, 2.9, at1)) continue; vec2 o = c + 0.5 + 0.7 * (vec2(shHash(c + 4.1), shHash(c + 8.7)) - 0.5); float rr = cs * (0.20 + 0.24 * shHash(c + 2.2)), d = length((g - o) * cs), ww = max(0.17 * rr, fw * 0.55), ring = gauss((d - rr) / ww) * min(1.0, 0.17 * rr / (fw * 0.55)); m.x = max(m.x, ring * (0.45 + 0.5 * shHash(c + 6.0))); h += 0.10 * ring - 0.06 * gauss(d / rr); } } }
  // fine rake marks, nearly flat, only colour
  { float rk = shNoise(vec2(a * 0.045 + y * 0.11, y * 1.9 - a * 0.62)), on = smoothstep(0.62, 0.8, shNoise(Q * 0.026 + 40.0)); m.x = max(m.x, 0.26 * on * smoothstep(0.70, 0.86, rk)); }
  // moss: a band over the ridge that runs down the hollows
  float mossW = smoothstep(150.0, 300.0, a) * (1.0 - smoothstep(880.0, 1120.0, a)), tongue = fb3(vec3(a * 0.05, y * 0.012, sg * 2.0) + 50.0), mn = fb3(Q * 0.075 + 60.0);
  float moss = mossW * smoothstep(0.0, 9.0, 20.0 + 13.0 * tongue + 12.0 * mn - dx * mix(1.0, 1.35, smoothstep(600.0, 1100.0, a))); moss = max(moss, 0.8 * smoothstep(60.0, 90.0, a) * (1.0 - smoothstep(130.0, 175.0, a)) * smoothstep(0.0, 5.0, 6.0 + 9.0 * mn - dx));
  h += moss * (0.55 + 0.5 * fine * n3(Q * 0.9)); 
  // barnacle colonies: three sizes, from boats to houses
  float enc = 0.0;
  for (int i = 0; i < 40; i++) {
    vec4 c = texelFetch(tCol, ivec2(i, 0), 0); if (abs(a - c.x) > c.z * 1.5) continue; vec2 d = vec2(a - c.x, (th - c.y) * R0); float r = length(d) / c.z + 0.42 * fb3(Q * 0.10 + float(i)); if (r > 1.15) continue;
    float in0 = 1.0 - smoothstep(0.62, 1.0, r); vec3 b1 = cones(d / 5.2 + float(i) * 3.7), b2 = cones(d / 2.1 + 9.1 + float(i)); float v = max(b1.x * 3.0 * step(0.18, in0), b2.x * 1.5 * smoothstep(0.0, 0.3, in0) * fine); h += (v + 0.35 * in0) * c.w * min(1.0, in0 * 1.5); enc = max(enc, in0 * (0.55 + 0.45 * smoothstep(0.0, 0.25, v))); m.x = max(m.x, 0.10 * in0 * smoothstep(0.4, 1.6, v));
  }
  // wounds: torn lips, a hollow, pale ribs across it
  for (int i = 0; i < 3; i++) {
    vec4 w = i == 0 ? vec4(${WOUNDS[0].map(f)}) : i == 1 ? vec4(${WOUNDS[1].map(f)}) : vec4(${WOUNDS[2].map(f)}); vec2 d = vec2(a - w.x, (th - w.y) * R0); d.y += 0.12 * d.x; float r = length(d / w.zw); if (r > 2.2) continue; r += 0.62 * fb3(Q * vec3(0.10, 0.16, 0.16) + 71.0) + 0.16 * n3(Q * 0.55);
    float in0 = 1.0 - smoothstep(0.78, 1.0, r), lip = gauss((r - 1.10) / 0.13), dep = w.w * 0.95; h += lip * w.w * 0.20 - in0 * dep; float rx = (d.x + 0.10 * d.y * d.y / w.w + 1.6 * n3(vec3(d * 0.12, float(i)))) / (w.z * 0.42), rt = abs(fract(rx) - 0.5) * 2.0, rib = sqrt(max(0.0, 1.0 - rt * rt * 5.0)) * in0 * smoothstep(-0.45, 0.25, n3(vec3(d.x * 0.11, d.y * 0.16, 9.0 + float(i)))); h += rib * dep * 0.52 * (0.85 + 0.15 * n3(Q * 0.5));
    m.z = max(m.z, in0); e.y = max(e.y, smoothstep(0.25, 0.6, rib) * in0); m.x = max(m.x, 0.9 * lip * step(0.0, 1.6 - r)); e.z = max(e.z, 0.8 * gauss((r - 0.97) / 0.12));
  }
  // eye: a mound, heavy folded lids round an almond opening, a wet hollow for the ball
  { vec2 d = vec2(a - ${f(EYE.a)}, (${f(EYE.theta)} - at1) * ${f(sectionRadius(EYE.a, EYE.theta))}); float near = length(d);
    if (near < 46.0) {
      d = mat2(${f(Math.cos(EYE.tilt))}, ${f(-Math.sin(EYE.tilt))}, ${f(Math.sin(EYE.tilt))}, ${f(Math.cos(EYE.tilt))}) * d; h += 3.6 * gauss(near / 21.0);
      float up = step(0.0, d.y), arcY = pow(max(0.0, 1.0 - pow(abs(d.x) / ${f(EYE.w)}, 2.0)), 0.72), hh = mix(${f(EYE.hl)}, ${f(EYE.hu)}, up), ell = length(d / vec2(${f(EYE.w)}, hh)), dist = (ell - 1.0) * mix(hh, ${f(EYE.w)}, 0.25) , open = 1.0 - smoothstep(-0.55, 0.12, dist);
      open = max(open * step(ell, 1.3), 0.0); float dd = max(dist, 0.0), wr = 0.7 * n3(vec3(d * 0.22, 3.0)), fade = exp(-dd / 9.5) * (0.75 + 0.45 * up);
      float ph = pow(dd + 0.02, 0.80) / 1.55 + wr, ft = fract(ph), fold = smoothstep(0.0, 0.72, ft) * (1.0 - smoothstep(0.76, 1.0, ft)); // heavy, overlapping, drooping
      h += fade * (2.3 * fold - 0.5) * smoothstep(0.1, 1.2, dd) + 1.7 * gauss((dist - 0.8) / 0.75) + 2.2 * up * gauss((dist - 4.4) / 2.2);
      h -= 1.1 * gauss((d.x + ${f(EYE.w + 3)}) / 4.0) * gauss(d.y / 1.0) ; float crow = d.x - ${f(EYE.w)}; h -= 1.0 * smoothstep(1.0, 5.0, crow) * (1.0 - smoothstep(9.0, 20.0, crow)) * smoothstep(0.55, 1.0, abs(fract(d.y / 3.1 + 0.10 * sin(crow * 0.4)) - 0.5) * 2.0);
      h -= 12.5 * open; e.x = max(e.x, 0.9 * smoothstep(1.1, 0.0, dist)); e.z = max(e.z, 0.55 * gauss((dist - 0.3) / 0.6)); m.y *= smoothstep(12.0, 26.0, near); m.x *= smoothstep(3.0, 14.0, near); }
  }
  m = clamp(m, 0.0, 1.0); m.w = clamp(enc, 0.0, 1.0); m.y = clamp(moss, 0.0, 1.0) * (1.0 - m.z); e = clamp(e, 0.0, 1.0);
  return max(R0 + h * smoothstep(0.0, 10.0, a) * smoothstep(1609.0, 1596.0, a), min(0.02 * a, 0.4));
}
`;
