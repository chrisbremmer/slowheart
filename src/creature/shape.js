// The resting body: its profile, where things sit on it, and the GLSL that turns both into relief.
// Resting space: a = metres from the nose, theta = angle round the body (0 back, +PI/2 right, PI belly).
import * as THREE from 'three';
import { BODY_LENGTH, GLSL_NOISE } from '../core/shared.js';
export const L = BODY_LENGTH;
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// metres from nose: half width, height above the spine, depth below it, squareness of the section
const PROFILE = [
  [0, 19, 13, 18, 2.3], [30, 29.5, 17.5, 32, 2.45], [62, 37, 20.5, 43.5, 2.5], [100, 43.5, 24.5, 52, 2.5], [140, 47.5, 30, 55, 2.45], [185, 52, 38, 58, 2.35], [230, 59, 45, 62, 2.25], [300, 71, 53, 69, 2.2], [380, 77, 58, 71, 2.15],
  [500, 72, 58, 64, 2.1], [680, 55, 50, 49, 2.05], [880, 37, 39, 35, 2], [1080, 26.5, 34.5, 29, 2], [1260, 20, 29, 23.5, 2], [1400, 14.5, 22, 17, 2], [1490, 12.2, 15, 11.5, 2], [1540, 12.5, 9.6, 7.8, 2], [1566, 11, 6.4, 5.6, 2], [1584, 4.2, 2.4, 2.2, 2], [1597, 1.6, 1.0, 1.0, 2], [1602, 0.05, 0.05, 0.05, 2], [1609, 0.02, 0.02, 0.02, 2],
];
export const PROF_N = 1024, HEAD_END = 340;
function monotone(xs, ys) { // Fritsch-Carlson: smooth, never overshoots
  const n = xs.length, d = [], m = []; for (let i = 0; i < n - 1; i++) d[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
  m[0] = d[0]; m[n - 1] = d[n - 2]; for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]);
  return x => { let i = 0; while (i < n - 2 && x > xs[i + 1]) i++; const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * ys[i + 1] + (t3 - t2) * h * m[i + 1]; };
}
// Lower jaw: metres from nose, height of the closed mouth, half width, depth below the spine
const JAW = [[0, 1.5, 21, 19.5], [25, 1.6, 32.5, 32.5], [55, 1.8, 41.5, 43.5], [85, 1.2, 47.5, 51], [108, -0.4, 50.5, 55.5], [128, -3.6, 51.5, 56], [146, -12.5, 52.5, 57], [164, -22.5, 53, 57.5], [180, -29, 53, 57], [240, -40, 52, 55], [330, -44, 52, 53]];
const xs = PROFILE.map(p => p[0]), cols = [1, 2, 3, 4].map(k => monotone(xs, PROFILE.map(p => p[k])));
const jaw = [1, 2, 3].map(k => monotone(JAW.map(p => p[0]), JAW.map(p => p[k])));
export const profile = a => cols.map(f => f(Math.min(Math.max(a, 0), L)));
export function sectionRadius(a, theta) {
  const [W, U, D, n] = profile(a), c = Math.cos(theta), q = Math.min(Math.max((c + 0.35) / 0.7, 0), 1), h = D + (U - D) * q * q * (3 - 2 * q);
  const nose = Math.sqrt(Math.max(0, 1 - (1 - Math.min(a / 34, 1)) ** 2)); return nose * Math.pow(Math.pow(Math.abs(Math.sin(theta)) / W, n) + Math.pow(Math.abs(c) / h, n), -1 / n);
}

// Head and hind parts share one texture, but the head gets nearly four times the detail per metre.
export const WK = 0.45;
export const warpU = s => (-WK + Math.sqrt(WK * WK + 4 * (1 - WK) * s)) / (2 * (1 - WK));
export const unwarpU = u => u * (WK + (1 - WK) * u);
// The eye: x to the side, y up, a from the nose. r is the ball, shell the outside of the lids, axis where it looks at rest.
export const EYE = (() => { const x = 40.5, y = 2.5, a = 146, l = Math.hypot(0.97, 0.06, 0.24); return { a, x, y, theta: Math.atan2(x, y), r: 10, shell: 12.2, axis: [0.97 / l, 0.06 / l, -0.24 / l] }; })();
export const WOUNDS = [[420, 1.16, 19, 7.2], [612, -0.95, 14, 5.5], [655, 1.42, 9, 3.8]];  // a, theta, half length, half height

// The oval where each kind of fin leaves the hide: half length along the body (m), shift toward the tail (m), half width round the body (rad), depth under the skin (m).
export const RING = [[37, 13, 0.46, 0.9], [15, 6, 0.44, 0.6], [50, -13, 1.35, 0.25]];

// Rows of a close window crowd together toward its middle, where the lids are. t and the result run 0..1.
export const crowd = t => { const u = 2 * t - 1; return 0.5 + 0.5 * u * (0.42 + 0.58 * u * u); };
// Seeded placement, shared by the baked relief and the real geometry that grows on it.
const r = rng(4711);
export const SCARS = []; export const COLONIES = [];
for (let i = 0; i < 44; i++) { // long raking scars, some in parallel sets like tooth marks
  const a = 60 + Math.pow(r(), 1.25) * 1250, side = r() < 0.55 ? 1 : -1, th = side * (0.55 + r() * 1.5), len = 14 + r() * r() * 95, dir = -0.5 + r() * 1.3 + (r() < 0.2 ? 1 : 0), w = 0.5 + r() * r() * 2.0, set = r() < 0.34 ? 3 : 1;
  for (let k = 0; k < set && SCARS.length < 64; k++) { const R = sectionRadius(a, th); SCARS.push([a + k * 2.5, th + side * k * (4.2 + r() * 2) / R, a + k * 5 + Math.cos(dir) * len * (0.8 + r() * 0.3), th + side * k * 5 / R + Math.sin(dir) * len / R, a < 240 ? w * 0.6 : w, (0.35 + r() * 0.65) * (a < 240 ? 0.6 : 1)]); }
}
while (SCARS.length < 64) SCARS.push([0, 0, 1, 0, 0.01, 0]);
const col = (a, t, rad, k) => COLONIES.push([a, t, rad, k]);
col(88, 0.50, 13, 1); col(104, -0.45, 15, 1); col(46, -0.9, 7, .7); col(64, 2.05, 11, .8); col(50, -2.0, 13, .8); col(24, 0.5, 6, .6); col(196, 0.7, 20, 1); col(232, -0.75, 24, 1); col(178, 1.95, 12, .7);
for (let i = COLONIES.length; i < 40; i++) { const a = 260 + Math.pow(r(), 1.15) * 950, side = r() < 0.5 ? 1 : -1; col(a, side * (0.32 + r() * r() * 1.5), 8 + r() * 20 * (1 - a / 2100), 0.5 + 0.5 * r()); }

const vec = (list, n) => list.map(v => Array.from({ length: 4 }, (_, i) => v[i + n] ?? 0)).flat();
export function shapeUniforms() {
  const t = (data, w, h) => { const x = new THREE.DataTexture(new Float32Array(data), w, h, THREE.RGBAFormat, THREE.FloatType); x.needsUpdate = true; return x; };
  const prof = []; for (let i = 0; i < PROF_N; i++) prof.push(...profile(i / (PROF_N - 1) * L)); for (let i = 0; i < PROF_N; i++) { const a = Math.min(i / (PROF_N - 1) * HEAD_END, 330); prof.push(...jaw.map(f => f(a)), 0); }
  return { tProf: { value: t(prof, PROF_N, 2) }, tCol: { value: t(vec(COLONIES, 0), 40, 1) } };
}
const f = x => Number(x).toFixed(4), v3 = v => `vec3(${v.map(f).join()})`;
// Distance in metres to the edge of the lids, negative inside the opening. q is measured from the middle of the ball, on the right side of the head.
export const GLSL_EYE = /* glsl */`
const vec3 EYE_C = ${v3([EYE.x, EYE.y, EYE.a])}, EYE_A = ${v3(EYE.axis)}; const float EYE_R = ${f(EYE.r)}, EYE_SHELL = ${f(EYE.shell)};
void eyeAxes(out vec3 fw, out vec3 up) { fw = normalize(vec3(EYE_A.z, 0.0, -EYE_A.x)); up = cross(fw, EYE_A); if (up.y < 0.0) up = -up; float c = 0.9950, s = 0.0998; vec3 a = fw * c + up * s; up = up * c - fw * s; fw = a; }
float eyeOpen(vec3 q) {
  vec3 fw, uu; eyeAxes(fw, uu); vec3 d = normalize(q); float x = dot(d, fw), y = dot(d, uu), ax = x / 0.72, k = max(1.0 - ax * ax, 0.0);
  float up = 0.35 * pow(k, 0.92) * (1.0 + 0.16 * ax) - 0.015, lo = -0.40 * pow(k, 0.85) * (1.0 - 0.10 * ax) - 0.015, e = max(y - up, lo - y); // the upper lid hangs lowest at the back: an old, tired eye
  e = max(e, (abs(ax) - 1.0) * 0.8); if (dot(d, EYE_A) < 0.0) e = max(e, 0.5); return e * length(q);
}`;
export const GLSL_WARP = /* glsl */`
float shWarpU(float s) { return (-${f(WK)} + sqrt(${f(WK * WK)} + ${f(4 * (1 - WK))} * max(s, 0.0))) / ${f(2 * (1 - WK))}; }
float shUnwarpU(float u) { return u * (${f(WK)} + ${f(1 - WK)} * u); }
`;
export const GLSL_SHAPE = GLSL_NOISE + GLSL_WARP + GLSL_EYE + /* glsl */`
#define LEN ${f(L)}
uniform sampler2D tProf, tCol;
float gauss(float x) { return exp(-x * x); }
vec4 prof(float a) { float f = clamp(a / LEN, 0.0, 1.0) * ${f(PROF_N - 1)}; int i = int(min(floor(f), ${f(PROF_N - 2)})); return mix(texelFetch(tProf, ivec2(i, 0), 0), texelFetch(tProf, ivec2(i + 1, 0), 0), f - float(i)); }
float section(float a, float th) {
  vec4 p = prof(a); float c = cos(th), h = mix(p.z, p.y, smoothstep(-0.35, 0.35, c)), nose = sqrt(max(0.0, 1.0 - pow(1.0 - min(a / 26.0, 1.0), 2.0)));
  return nose * pow(pow(abs(sin(th)) / p.x, p.w) + pow(abs(c) / h, p.w), -1.0 / p.w);
}
// ---- the skull: two jaws, brow, cheeks and lids as solid shapes, on the right side only. q = (sideways, up, metres from nose) ----
vec3 jawAt(float a) { float f = clamp(a / ${f(HEAD_END)}, 0.0, 1.0) * ${f(PROF_N - 1)}; int i = int(min(floor(f), ${f(PROF_N - 2)})); return mix(texelFetch(tProf, ivec2(i, 1), 0), texelFetch(tProf, ivec2(i + 1, 1), 0), f - float(i)).xyz; }
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float oval(vec2 q, float w, float h, float n) { return (pow(pow(abs(q.x) / w, n) + pow(abs(q.y) / h, n), 1.0 / n) - 1.0) * min(w, h); }
float ball(vec3 p, vec3 c, vec3 r) { vec3 q = (p - c) / r; float k = length(q); return k * (k - 1.0) / max(length(q / r), 1e-4); }
float limb(vec3 p, vec3 a, vec3 b, float ra, float rb) { vec3 d = b - a; float t = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0); return length(p - a - d * t) - mix(ra, rb, t); }
float skull(vec3 q, float soft) {
  float a = q.z; vec4 A = prof(a); vec3 J = jawAt(a); float d = oval(q.xy, A.x, mix(A.z * 0.86, A.y, smoothstep(-1.0, 1.0, q.y)), A.w);
  d = smin(d, limb(q, vec3(0.0, 11.5, 14.0), vec3(0.0, 22.0, 98.0), 2.0, 4.6), 9.0);                       // ridge down the rostrum
  d = smin(d, limb(q, vec3(21.0, 9.5, 20.0), vec3(34.5, 16.0, 100.0), 2.6, 4.6), 8.0);                    // its hard outer edge, running up to the brow
  d = smin(d, ball(q, vec3(5.0, 23.0, 112.0), vec3(9.0, 8.5, 26.0)), 11.0);                               // splash guard round the blow holes
  d = smin(d, ball(q, vec3(33.0, 18.0, 132.0), vec3(15.0, 10.5, 32.0)), 10.0);                            // brow: a shelf of bone over the eye
  d = smin(d, limb(q, vec3(41.0, 14.0, 122.0), vec3(44.5, 13.2, 158.0), 4.6, 3.8), 5.5);
  d = smax(d, -ball(q, vec3(59.0, 20.0, 190.0), vec3(13.0, 14.0, 27.0)), 15.0);                           // hollow temple
  d = smax(d, -ball(q, vec3(54.0, 7.0, 110.0), vec3(12.0, 7.5, 21.0)), 11.0);                             // hollow in front of the eye
  float yc = max(J.x - 11.0, -26.0), jh = q.y > yc ? max(J.x - yc, 6.0) : J.z + yc, jaw = oval(vec2(q.x, q.y - yc), J.y, jh, 2.35); // lower jaw: broad, bowed, wider than the upper
  jaw = smin(jaw, ball(q, vec3(42.0, -31.0, 176.0), vec3(13.0, 18.0, 36.0)), 14.0) + 26.0 * smoothstep(170.0, 330.0, a);
  d = smin(d, jaw, max(soft, mix(2.2, 26.0, smoothstep(118.0, 196.0, a))));
  return smin(d, length(q - EYE_C) - EYE_SHELL, 8.5);                                                     // lids wrapped round the ball
}
float headRadius(float a, float th, float soft) {
  float R = section(a, th); if (a > 330.0) return R; float s = abs(sin(th)), c = cos(th), r = 80.0; for (int i = 0; i < 44; i++) { float d = skull(vec3(r * s, r * c, a), soft); r -= d * 0.7; if (abs(d) < 0.002) break; }
  float nose = sqrt(max(0.0, 1.0 - pow(1.0 - min(a / 26.0, 1.0), 2.0))); return mix(r * nose, R, smoothstep(225.0, 330.0, a));
}
// Distance from the spine line to the front of a ball of radius b round the middle of the eye. Past its edge it runs on smoothly, as the flesh in the corners does.
float eyeBall(float a, float th, float b) { vec2 d = vec2(abs(sin(th)), cos(th)); float dz = a - EYE_C.z, k = dot(d, EYE_C.xy), q = k * k - dot(EYE_C.xy, EYE_C.xy) + b * b - dz * dz; return k + sqrt(0.5 * (q + sqrt(q * q + 34.0))); }
float knob(vec2 p, float id, float r) { float h = shHash(vec2(id, 5.0)); p.y += (h - 0.5) * 3.0; r *= 0.75 + 0.5 * shHash(vec2(id, 9.0)); float d = length(p) / r; return step(0.22, h) * r * 0.62 * exp(-d * d * 1.6) - 0.35 * exp(-d * d * 60.0); }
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
  float a = at.x, th = at.y, at1 = abs(th), sg = th < 0.0 ? -1.0 : 1.0, mesh = smoothstep(0.7, 1.3, fw), R0 = headRadius(a, th, 9.0 * mesh), y = cos(th) * R0, x = sin(th) * R0; vec3 Q = vec3(a, y, x), P3 = vec3(abs(x), y, a); m = vec4(0.0); e = vec4(0.0);
  vec3 E = P3 - EYE_C; float near = a < 260.0 ? length(E) : 999.0, calm = 1.0 - smoothstep(20.0, 52.0, near), bag = 99.0;
  if (near < 60.0) { float z = dot(E, EYE_A); vec3 l = E - EYE_A * z; float t = 116.0 - dot(l, l); bag = eyeOpen(l + EYE_A * (6.0 + sqrt(0.5 * (t - 36.0 + sqrt((t - 36.0) * (t - 36.0) + 400.0))) * 0.55)); } // measured where the lids lie, not on the bare skull
  float below = 99.0; // metres above the closed mouth
  float fine = 1.0 - smoothstep(0.7, 2.0, fw), nose = smoothstep(4.0, 46.0, a), tailF = 1.0 - smoothstep(1440.0, 1580.0, a), size = clamp(R0 / 50.0, 0.12, 1.1), h = 0.0;
  // muscle and blubber: slow swells, longer than they are wide
  float slow = fb3(Q * vec3(0.0105, 0.021, 0.021) + 4.0); h += slow * 4.6 * size * nose * (1.0 - calm) * mix(0.5, 1.0, smoothstep(150.0, 280.0, a)); { vec3 q = Q * vec3(0.030, 0.042, 0.042) + 11.0; h += (0.62 * n3(q) + 0.12 * n3(q * 2.1 + 3.0)) * mix(0.8, 1.4, smoothstep(150.0, 280.0, a)) * size * nose * (1.0 - calm); } /* taut skin: nothing between the muscles and the pores */
  // keel: a knuckled ridge down the back, one hump per vertebra
  float kx = a / 31.0 + 0.55 * n3(vec3(a * 0.013, 0.0, 3.0)), kn = fract(kx), hump = smoothstep(0.0, 0.55, kn) * (1.0 - smoothstep(0.55, 1.0, kn)) * (0.45 + 0.9 * shHash(vec2(floor(kx), 4.0))), dx = at1 * R0;
  float keelA = smoothstep(150.0, 330.0, a) * mix(1.0, 0.20, smoothstep(650.0, 1300.0, a)) * tailF;
  h += keelA * gauss(dx / (12.0 + 5.0 * hump)) * (5.6 + 4.0 * hump) * step(cos(th), 2.0) + keelA * 1.8 * gauss((dx - 27.0) / 6.0) * (0.4 + 0.6 * hump);
  h += keelA * 1.4 * gauss(dx / 22.0) * fb3(Q * 0.16 + 9.0);
  h += 2.6 * size * gauss((3.14159 - at1) * R0 / 5.0) * smoothstep(480.0, 640.0, a) * tailF * (0.7 + 0.5 * n3(vec3(a * 0.05, 1.0, 1.0)));
  // muscle blocks folded like a fish's, showing through the hide of the hind body
  { float ch = a / 34.0 + 1.5 * abs(at1 - 1.45) - 0.5 * abs(at1 - 2.3) + 0.9 * n3(Q * 0.014 + 88.0), t = fract(ch); h += (0.30 + 2.2 * smoothstep(980.0, 1240.0, a)) * mix(0.15, 1.0, smoothstep(0.42, 0.66, shNoise(Q * vec3(0.006, 0.012, 0.012) + 61.0))) * size * smoothstep(560.0, 760.0, a) * tailF * (smoothstep(0.0, 0.5, t) * (1.0 - smoothstep(0.72, 1.0, t)) - 0.45);
    float ten = smoothstep(1000.0, 1230.0, a) * tailF, wob = 0.06 * n3(vec3(a * 0.02, sg, 4.0)); h += ten * (1.9 * gauss((at1 - 0.92 - wob) / 0.20) + 1.5 * gauss((at1 - 2.10 + wob) / 0.22) - 1.3 * gauss((at1 - 1.50) / 0.17)); } // the stock: two long tendons with a furrow between them
  // flank furrow under the back muscle
  float fl = th * sg - 1.18 - 0.09 * sin(a * 0.011); h -= 2.0 * size * gauss(fl / 0.10) * smoothstep(260.0, 420.0, a) * tailF; h += 1.7 * size * gauss((fl - 0.25) / 0.17) * smoothstep(260.0, 420.0, a) * tailF;
  // ---- head ----
  if (a < 300.0) {
    // two blow holes in the splash guard
    float bx = (at1 * R0 - 4.2), by = a - 118.0, bl = length(vec2(bx * 1.9 + by * 0.35, by * 0.62)) - 2.7; h -= 5.0 * (1.0 - smoothstep(-1.4, 0.7, bl)); h += 1.5 * gauss((bl - 1.5) / 1.2); e.x = max(e.x, 1.0 - smoothstep(-1.0, 0.6, bl));
    // the closed mouth: rolled lips either side of one dark line that sinks under the eye
    float ly = jawAt(a).x, slope = (jawAt(a + 1.0).x - jawAt(a - 1.0).x) * 0.5, lip = (y - ly + 0.8 * n3(vec3(a * 0.05, sg, 0.0))) / sqrt(1.0 + slope * slope), mEnd = 1.0 - smoothstep(160.0, 184.0, a), in0 = smoothstep(1.0, 14.0, a), lw = max(0.62, fw * 1.6), gap = gauss(lip / lw); below = mix(99.0, lip, mEnd);
    h += (1.0 - 0.4 * mesh) * mEnd * in0 * (1.3 * gauss((lip + 4.2) / 2.7) - 0.7 * gauss((lip + 9.5) / 2.8) + 0.9 * gauss((lip - 3.6) / 2.4)); h -= mEnd * in0 * (mix(2.6, 0.9, mesh) * gap + 0.9 * gauss(lip / 2.2)); e.x = max(e.x, 0.45 * gap * mEnd);
    h -= 0.5 * mEnd * smoothstep(0.35, 0.9, abs(n3(vec3(a * 0.42, lip * 0.12, sg)))) * gauss((lip + 2.6) / 2.2) * (1.0 - mesh);
    // blunt knobs, one hair in each: along the upper lip, the rostrum edge, its ridge, and down the lower jaw
    float kr = smoothstep(10.0, 22.0, a) * (1.0 - smoothstep(98.0, 122.0, a)), c = a / 14.0 + 0.4 * sg, id = floor(c); h += kr * knob(vec2((fract(c) - 0.5) * 14.0, lip - 8.6), id + 20.0 * sg, 2.5);
    c = a / 17.0 + 0.3 + 0.3 * sg; id = floor(c); h += kr * knob(vec2((fract(c) - 0.5) * 17.0, (at1 - 0.86) * R0), id + 50.0 + 20.0 * sg, 2.7);
    c = a / 15.0; id = floor(c); h += kr * knob(vec2((fract(c) - 0.5) * 15.0, x), id + 90.0, 2.3);
    c = a / 12.5 + 0.2 * sg; id = floor(c); h += kr * knob(vec2((fract(c) - 0.5) * 12.5, lip + 11.5), id + 120.0 + 20.0 * sg, 2.2);
    // one or two slack folds where the head meets the body; a whale has no neck
    for (int i = 0; i < 2; i++) { float fi = float(i), fa = 204.0 + fi * 25.0 + 12.0 * cos(th + 0.4) + 6.0 * n3(vec3(th * 1.6, fi, sg)), on = smoothstep(0.6, 1.2, at1) * (1.0 - smoothstep(1.7, 2.0, at1)); h -= 1.0 * gauss((a - fa) / 1.8) * on; h += 0.8 * gauss((a - fa - 6.0) / 5.0) * on; }
  }
  // throat pleats: long round ropes from the chin to behind the chest, with grooves a quarter as wide as the pitch. Every other groove
  // starts late and dies early and swings over to its neighbour as it does, so ropes fork and merge. All grooves near enough to matter are
  // added up, so the height never jumps from one to the next.
  { float bel = 3.14159265 - at1, mth = mix(smoothstep(8.0, 17.0, jawAt(a).x - y), 1.0, smoothstep(140.0, 215.0, a)), reach = 1.10 * smoothstep(4.0, 40.0, a) + 0.14 * smoothstep(200.0, 330.0, a), env = smoothstep(reach, reach - 0.12, bel) * mth * smoothstep(6.0, 26.0, a);
    if (env > 0.0) { float mid = smoothstep(0.0, 0.25, bel), q = bel * 10.4 + mid * (1.05 * n3(vec3(a * 0.011, bel * 1.7, sg)) + 0.70 * n3(vec3(a * 0.0065 + 4.0, bel * 3.6, sg))) + 0.07 * n3(vec3(a * 0.06, bel * 7.0, sg)), pit = R0 / 10.4, id0 = floor(q + 0.5), cut = 0.0, w = max(0.165, 0.75 * fw / pit);
      for (int i = -1; i <= 1; i++) { float id = id0 + float(i), ai = abs(id), od = mod(ai, 2.0), k = shHash(vec2(ai, ai < 0.5 ? 0.0 : sg * 3.0 + 8.0)), k2 = shHash(vec2(ai + 5.0, sg + 2.0)), from = 24.0 + 90.0 * k, to = 300.0 + 170.0 * k;
        float keep = od < 0.5 ? 1.0 - smoothstep(470.0 + 130.0 * k, 580.0 + 130.0 * k, a) : smoothstep(from, from + 30.0, a) * (1.0 - smoothstep(to, to + 60.0, a)), lean = od * (k2 < 0.5 ? -1.0 : 1.0) * 0.92 * max(1.0 - smoothstep(from, from + 75.0, a), smoothstep(to - 40.0, to + 60.0, a)), brk = 1.0 - 0.8 * smoothstep(0.30, 0.55, n3(vec3(a * 0.022, ai * 3.7, sg * 5.0)));
        float d = (q - id - lean) / (w * mix(0.8, 1.3, k2)); cut = max(cut, keep * brk * mix(0.70, 1.0, k) * exp(-d * d)); }
      float r = abs(q - id0) * 2.0, crown = sqrt(max(0.0, 1.0 - r * r * 0.86)); h += env * mix(1.0, 0.35, mesh) * min(pit * 0.32, 2.2) * (1.15 * (crown - 0.72) * smoothstep(0.0, 0.5, 1.0 - smoothstep(480.0, 640.0, a)) - 1.25 * cut); e.w = env * cut; } }
  // moss: a band over the ridge that runs down the hollows
  float mossW = smoothstep(150.0, 300.0, a) * (1.0 - smoothstep(880.0, 1120.0, a)), tongue = fb3(vec3(a * 0.05, y * 0.012, sg * 2.0) + 50.0), mn = fb3(Q * 0.075 + 60.0);
  float moss = mossW * smoothstep(0.0, 9.0, 20.0 + 13.0 * tongue + 12.0 * mn - dx * mix(1.0, 1.35, smoothstep(600.0, 1100.0, a))); moss = max(moss, 0.8 * smoothstep(60.0, 90.0, a) * (1.0 - smoothstep(130.0, 175.0, a)) * smoothstep(0.0, 5.0, 6.0 + 9.0 * mn - dx));
  h += moss * (0.55 + 0.5 * fine * n3(Q * 0.9)); 
  // barnacle colonies: three sizes, from boats to houses
  float enc = 0.0;
  for (int i = 0; i < 40; i++) {
    vec4 c = texelFetch(tCol, ivec2(i, 0), 0); if (abs(a - c.x) > c.z * 1.5) continue; vec2 d = vec2(a - c.x, (th - c.y) * R0); float r = length(d) / c.z + 0.42 * fb3(Q * 0.10 + float(i)); if (r > 1.15) continue;
    float in0 = 1.0 - smoothstep(0.62, 1.0, r); vec3 b1 = cones(d / 5.2 + float(i) * 3.7), b2 = cones(d / 2.1 + 9.1 + float(i)); float v = max(b1.x * 0.5, b2.x * 0.8 * fine) * smoothstep(0.0, 0.3, in0); h += (v + 0.35 * in0) * c.w * min(1.0, in0 * 1.5); enc = max(enc, in0 * (0.55 + 0.45 * smoothstep(0.0, 0.25, v))); m.x = max(m.x, 0.10 * in0 * smoothstep(0.4, 1.6, v));
  }
  // wounds: torn lips, a hollow, pale ribs across it
  for (int i = 0; i < 3; i++) {
    vec4 w = i == 0 ? vec4(${WOUNDS[0].map(f)}) : i == 1 ? vec4(${WOUNDS[1].map(f)}) : vec4(${WOUNDS[2].map(f)}); vec2 d = vec2(a - w.x, (th - w.y) * R0); d.y += 0.12 * d.x; float r = length(d / w.zw); if (r > 2.2) continue; r += 0.62 * fb3(Q * vec3(0.10, 0.16, 0.16) + 71.0) + 0.16 * n3(Q * 0.55);
    float in0 = 1.0 - smoothstep(0.78, 1.0, r), lip = gauss((r - 1.10) / 0.13), dep = w.w * 0.95; h += lip * w.w * 0.13 * (0.65 + 0.6 * shNoise(Q * 0.30)) - in0 * dep * (0.72 + 0.56 * shNoise(Q * 0.33 + 5.0)); float rx = (d.x + 0.10 * d.y * d.y / w.w + 1.6 * n3(vec3(d * 0.12, float(i)))) / (w.z * 0.42), rt = abs(fract(rx) - 0.5) * 2.0, rib = sqrt(max(0.0, 1.0 - rt * rt * 5.0)) * in0 * smoothstep(-0.45, 0.25, n3(vec3(d.x * 0.11, d.y * 0.16, 9.0 + float(i)))); h += rib * dep * 0.52 * (0.85 + 0.15 * n3(Q * 0.5));
    m.z = max(m.z, in0); e.y = max(e.y, smoothstep(0.25, 0.6, rib) * in0); m.x = max(m.x, 0.40 * lip * step(0.0, 1.6 - r)); e.z = max(e.z, 0.8 * gauss((r - 0.97) / 0.12));
  }
  // round the eye the hide is smooth, dark and thin. Its folds lie along the lids above the eye, then run together into the corners and fan out behind.
  float quiet = 1.0 - smoothstep(26.0, 58.0, near); m.x *= 1.0 - quiet; enc *= 1.0 - quiet; moss *= 1.0 - quiet; e.x *= 1.0 - smoothstep(14.0, 10.0, near);
  float R1 = R0 + h * smoothstep(0.0, 10.0, a) * smoothstep(1598.0, 1570.0, a);
  if (near < 60.0) {
    vec3 ex, uu; eyeAxes(ex, uu); vec2 p = vec2(dot(E, ex), dot(E, uu)); p += 0.7 * vec2(n3(E * 0.13 + 3.0 * sg), n3(E * 0.13 + 13.0)); float ay = abs(p.y + 0.3), rb = length(vec2(p.x + 8.6, ay)), rf = length(vec2(p.x - 8.6, ay)), tb = atan(ay, -(p.x + 8.6)), tf = atan(ay, p.x - 8.6);
    float wb = smoothstep(17.0, 4.0, p.x), wf = smoothstep(-17.0, -4.0, p.x), G = tb * wb + tf * wf, fr = p.y > 0.0 ? 1.75 : 1.5, ph0 = G * fr + 0.85 * n3(E * 0.060 + 7.0) + 0.22 * n3(E * 0.24), ph = ph0 + 0.40 * sin(ph0 * 2.1 + 0.8) + 0.13 * sin(ph0 * 5.3 + 2.0 + sg), ft = fract(ph), id = floor(ph), gapW = min(rb, rf) / fr;
    float fold = pow(max(sin(3.14159 * pow(ft, 1.35)), 0.0), 0.42), st = 0.10 + 1.05 * shHash(vec2(id + (p.y > 0.0 ? 9.0 : 0.0), 3.0)), amp = min(0.24 * gapW, 0.95 - 0.35 * smoothstep(-8.0, -24.0, p.x)) * smoothstep(1.6 * fw, 5.0 * fw, gapW) * smoothstep(1.4, 3.6, bag);
    float reach = exp(-max(bag - 3.0, 0.0) / mix(9.0, 21.0, smoothstep(2.0, -14.0, p.x))) * smoothstep(56.0, 34.0, near) * smoothstep(1.5, 7.0, below) * smoothstep(0.22, 0.62, shNoise(E * 0.075 + 20.0) + 0.30 * smoothstep(16.0, 4.0, bag)); R1 += amp * st * reach * (1.35 * fold - 0.80);
    float w2 = abs(fract(ph * 3.0 + 0.5 * n3(E * 0.3)) - 0.5) * 2.0; R1 -= 0.13 * reach * smoothstep(0.70, 1.0, w2) * smoothstep(3.0 * fw, 9.0 * fw, gapW) * smoothstep(2.0, 5.0, bag) * min(gapW * 0.3, 1.0); // hairline creases between the folds
    R1 -= 1.5 * gauss((p.x - 10.4) / 2.8) * gauss((p.y + 0.4) / 1.5) + 0.9 * gauss((p.x + 11.0) / 3.6) * gauss((p.y - 0.2) / 1.1);   // sunken corners
    R1 += 0.55 * gauss((bag - 1.9) / 1.0) * smoothstep(1.0, 0.6, abs(p.x) / 10.0);                                             // rolled rims
    float bR = eyeBall(a, th, EYE_R - 0.45); if (dot(E, EYE_A) > 0.0) { float t = clamp(bag / 2.3, 0.0, 1.0); R1 = mix(bR, max(R1, bR - 60.0 * smoothstep(1.6, 2.3, bag)), sqrt(max(0.0, 1.0 - (1.0 - t) * (1.0 - t)))); }
    e.x = max(e.x, 0.45 * smoothstep(0.9, 0.1, bag)); e.z = max(e.z, 0.07 * gauss((bag - 0.3) / 0.35));
  }
  m = clamp(m, 0.0, 1.0); m.w = clamp(enc, 0.0, 1.0); m.y = clamp(moss, 0.0, 1.0) * (1.0 - m.z); e = clamp(e, 0.0, 1.0);
  return max(R1, min(0.02 * a, 0.4 * smoothstep(1594.0, 1580.0, a) + 0.01)); // the tail ends inside the flukes
}
`;

// ---- the skin rolled out flat: metres along it and round it, so that patterns laid on it keep their size from head to tail ----
const RN = 64, GIRTH = Array.from({ length: RN }, (_, i) => { const a = Math.max(i / (RN - 1) * L, 1); let p = 0, x0, y0; for (let k = 0; k <= 48; k++) { const t = k / 48 * Math.PI * 2, R = sectionRadius(a, t), x = R * Math.sin(t), y = R * Math.cos(t); if (k) p += Math.hypot(x - x0, y - y0); x0 = x; y0 = y; } return p / (Math.PI * 2); });
export const GLSL_GRID = /* glsl */`
const float RB[${RN}] = float[${RN}](${GIRTH.map(f).join()});
float shGirth(float a) { float x = clamp(a / ${f(L)}, 0.0, 1.0) * ${f(RN - 1)}; int i = int(min(x, ${f(RN - 2)})); return mix(RB[i], RB[i + 1], x - float(i)); }
vec2 shGrid(float a, float th) { return vec2(a < 26.0 ? 26.0 * acos(1.0 - max(a, 0.0) / 26.0) - 14.8407 : a, th * shGirth(a)); }
`;

// ---- marks: every scar, ring, pit, wrinkle and fold it carries, one by one, so that none repeats. bake.js stamps them into the relief ----
// a, theta, radius there, turn (0 along the body) | half length, half width, bend, strength | kind, seed, pigment lost, depth in metres
export const KIND = { scar: 0, rake: 1, ring: 2, pit: 3, wrinkle: 4, scratch: 5, bite: 6, fold: 7 };
export function marks() {
  const r = rng(7129), TAU = Math.PI * 2, skin = [], folds = [], side = () => (r() < 0.5 ? -1 : 1), bell = () => r() + r() + r() - 1.5;
  const put = (list, kind, a, t, turn, len, wid, bend, k, pale, deep) => {
    if (a < 6 || a > 1572) return 0; t = ((t + Math.PI) % TAU + TAU) % TAU - Math.PI; const R = Math.max(sectionRadius(a, t), 2.5);
    if (Math.hypot(a - EYE.a, (Math.abs(t) - EYE.theta) * R) < 33 + 0.7 * len) return R; // the lids are the smoothest skin it has
    const row = [a, t, R, turn, len, wid, bend, k, KIND[kind], r() * 61, pale, deep], reach = (len + 4 * wid + 8 + Math.abs(bend) * len * len) / R; list.push(row);
    for (const q of [TAU, -TAU]) if (Math.abs(t + q) - reach < Math.PI) { const c = row.slice(); c[1] = t + q; list.push(c); } return R;
  };
  for (const [a0, t0, a1, t1, w, k] of SCARS) if (k > 0) { const a = (a0 + a1) / 2, t = (t0 + t1) / 2, R = sectionRadius(a, t), y = (t1 - t0) * R; put(skin, 'scar', a, t, Math.atan2(y, a1 - a0), Math.hypot(a1 - a0, y) / 2, 0.42 * w + 0.18, 0.004 * bell() * 30 / Math.max(Math.hypot(a1 - a0, y), 20), k, 0.95 * k, 0.05 + 0.09 * w); }
  // rakes: teeth leave three to six lines at once. Thickest on the flank and on the stock
  for (let i = 0; i < 190; i++) { const back = r() < 0.4, a = back ? 960 + 560 * r() : 180 + 800 * r(), n = 3 + Math.floor(r() * 4), sp = 0.9 + 1.4 * r() * (a > 900 ? 1.2 : 1), t = side() * (0.45 + 1.9 * r()); put(skin, 'rake', a, t, (r() - 0.5) * 2.6, 5 + 15 * r() * r() + (back ? 4 : 0), n * sp / 2, 0.02 * (r() - 0.5), sp, 0.45 + 0.4 * r(), 0.12); }
  // single scratches, most of them short
  for (let i = 0; i < 2300; i++) { const a = 30 + 1500 * r() ** 1.15, len = 1.2 + 15 * r() ** 3.2; put(skin, 'scratch', a, TAU * r(), r() < 0.6 ? 0.9 * bell() : 3.14 * r(), len, 0.11 + 0.14 * r(), 0.05 * bell() / Math.max(len, 3), 1, 0.25 + 0.6 * r() * r(), 0.08); }
  // rings where barnacles sat: crowded and touching, with bare gaps between the crowds. Worst on the jaw and behind the fins
  for (let c = 0; c < 96; c++) {
    const q = r(), a0 = q < 0.46 ? 26 + 190 * r() : q < 0.72 ? 225 + 230 * r() : 330 + 760 * r(), t0 = side() * (q < 0.46 ? 1.45 + 1.25 * r() : q < 0.72 ? 1.2 + 1.2 * r() : 0.5 + 1.9 * r()), n = 3 + Math.floor(34 * r() ** 1.7), big = 0.7 + 1.25 * r(); let x = 0, y = 0, last = 0; const R0 = Math.max(sectionRadius(a0, t0), 4);
    for (let i = 0; i < n; i++) { const w = big * (0.42 + 1.1 * r() ** 2.2), g = TAU * r(), d = i ? (last + w) * (r() < 0.55 ? 0.98 : 1.2 + 2.2 * r()) : 0; x = x * 0.93 + Math.cos(g) * d; y = y * 0.93 + Math.sin(g) * d; last = w; put(skin, 'ring', a0 + x, t0 + y / R0, TAU * r(), w, w * (0.86 + 0.14 * r()), 0, 0.35 + 0.65 * r(), 0.30 + 0.70 * r(), 0.10); }
  }
  // pits: scattered, and in loose rows down the flank
  for (let i = 0; i < 1500; i++) { const row = r() < 0.4, w = 0.24 + 0.55 * r() ** 2; put(skin, 'pit', 30 + 1480 * r(), row ? side() * (1.36 + 0.10 * bell()) : TAU * r(), 0, w * (1 + 0.8 * r()), w, 0, 1, -0.10, 0.10 + 0.26 * r() * r()); }
  for (let i = 0; i < 130; i++) { const w = 0.9 + 2.4 * r() ** 2; put(skin, 'bite', 60 + 1300 * r(), side() * (0.5 + 2.1 * r()), 0.8 * bell(), w * (1.1 + 0.7 * r()), w, 0, 1, 0.35 + 0.5 * r(), 0.05 + 0.05 * r()); }
  // wrinkles round the body: single long creases, uneven in length, depth and distance. The throat has grooves of its own
  for (let i = 0; i < 2100; i++) { const a = 165 + 1385 * r() ** 0.92, t = TAU * r() - Math.PI, bel = Math.PI - Math.abs(t); if (bel < 1.15 && a < 640 && r() < 0.8) continue; const len = (2.5 + 26 * r() ** 2.4) * Math.min(1, 0.35 + profile(a)[0] / 60); put(skin, 'wrinkle', a, t, Math.PI / 2 + 0.26 * bell(), len, 0.13 + 0.26 * r() ** 2, 0.10 * bell() / Math.max(len, 5), 1, -0.06, 0.05 + 0.26 * r() ** 2.2); }
  // folds: what the bends press into the blubber. Crescents, some long and most short, never all the way round, and never at one distance
  for (let i = 0; i < 9000 && folds.length < 900; i++) {
    const a = 186 + 1240 * r(), t = TAU * r() - Math.PI, R = sectionRadius(a, t), long = (6 + 30 * r() ** 1.8) * Math.min(1, 0.25 + R / 62), gap = (3.2 + 7.5 * (0.5 + 0.5 * Math.sin(a * 0.021 + 3 * Math.sin(t * 1.7 + a * 0.004))) ** 1.5) * Math.min(1, 0.35 + R / 60);
    if (folds.some(q => { const x = (q[0] - a) / (gap + 1.2 * q[5]), y = (q[1] - t) * R / (0.80 * (long + q[4])); return x * x + y * y < 1; })) continue; put(folds, 'fold', a, t, Math.PI / 2 + 0.15 * bell(), long, 0.42 + 0.40 * r(), 0.22 * bell() / Math.max(long, 8), 0.45 + 0.55 * r(), 0, 0.55 + 0.65 * r() * Math.min(1, long / 22));
  }
  return { skin, folds };
}

// Relief finer than the shape, on the skin at a, th with radius R there. cell: metres per texel. lo: scar, moss, wound, crust. lx: lids and mouth, bone, blood, groove of the throat.
// Returns its height in metres and how much pigment is missing.
export const GLSL_FINE = GLSL_GRID + /* glsl */`
vec4 pores(vec2 p, float keep) { // the nearest of scattered dots: distance over its size, a number of its own, size, on or off
  vec2 i = floor(p); vec4 b = vec4(9.0, 0.0, 1.0, 0.0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 c = i + vec2(x, y); float id = shHash(c + 5.7); if (id > keep) continue; vec2 o = c + 0.5 + 0.8 * (vec2(shHash(c + 31.3), shHash(c + 77.1)) - 0.5) - p; float r = 0.07 + 0.13 * shHash(c + 13.9), d = length(o) / r; if (d < b.x) b = vec4(d, id / keep, r, 1.0); } return b; }
vec2 fine(float a, float th, float R, float cell, vec4 lo, vec4 lx) {
  float at1 = abs(th), sg = th < 0.0 ? -1.0 : 1.0, bel = 3.14159265 - at1; vec3 Q = vec3(a, cos(th) * R, sin(th) * R); vec2 P = shGrid(a, th);
  float quiet = a < 260.0 ? 1.0 - smoothstep(22.0, 58.0, length(vec3(abs(Q.z), Q.y, a) - EYE_C)) : 0.0, head = smoothstep(230.0, 90.0, a), size = clamp(R / 42.0, 0.22, 1.1), ends = smoothstep(4.0, 24.0, a) * smoothstep(1575.0, 1530.0, a), h = 0.0;
  // skin over blubber: soft hollows some metres wide
  h += 0.17 * size * (1.0 - 0.7 * head) * n3(Q * vec3(0.115, 0.070, 0.070) + 5.0);
  // long, nearly parallel, slightly wavy ridges round the body, in three sizes that run together. Their grooves have a sharp floor, thin out and stop; loose skin has more of them than taut
  float loose = smoothstep(-0.55, 0.60, n3(Q * 0.019 + 3.0) + 0.55 * n3(Q * 0.060 + 17.0)), W = 3.6 * n3(Q * 0.036 + 31.0) + 1.3 * n3(Q * 0.115 + 41.0) + 0.34 * n3(Q * 0.42 + 51.0), kf = mix(1.15, 0.80, smoothstep(300.0, 1200.0, a)); vec3 q = vec3((a + W) * kf, Q.yz);
  float r0 = n3(q * vec3(0.30, 0.030, 0.030) + 23.0), r1 = n3(q * vec3(0.78, 0.066, 0.066) + 0.35 * r0), r2 = n3(q * vec3(1.65, 0.135, 0.135) + 7.0 + 0.30 * r1), f1 = smoothstep(-0.45, 0.35, n3(Q * vec3(0.16, 0.060, 0.060) + 61.0)), f2 = smoothstep(-0.8, 0.1, n3(Q * vec3(0.30, 0.13, 0.13) + 71.0));
  float deep = ends * (1.0 - 0.62 * quiet) * mix(1.0, 0.50, head) * mix(0.62, 1.0, loose) * mix(0.55, 1.0, size);
  h += deep * (0.016 * r0 - 0.070 * f1 * exp(-abs(r0) * min(12.0, 3.2 / cell)) + 0.018 * r1 - 0.105 * f2 * exp(-abs(r1) * min(8.0, 1.25 / cell)) + (0.012 * r2 - 0.070 * exp(-abs(r2) * min(5.5, 0.60 / cell))) * smoothstep(0.36, 0.20, cell)); // a groove is never narrower than the map can hold
  // pores and small beads
  float some = smoothstep(0.0, 0.5, n3(Q * 0.045 + 57.0)); vec4 p1 = pores(P / vec2(3.1, 3.4) + 0.12 * vec2(n3(Q * 0.2), n3(Q * 0.2 + 9.0)), 0.05 + 0.40 * some), p2 = pores(P / 1.45 + 40.0, 0.10 + 0.35 * some); float s1 = p1.z * 3.2, s2 = p2.z * 1.45, k2 = smoothstep(0.30, 0.14, cell), on = ends * (1.0 - 0.7 * quiet), hole = exp(-p1.x * p1.x * 1.7), hole2 = exp(-p2.x * p2.x * 1.7);
  float up = step(0.72, p1.y); h += on * (up > 0.5 ? 0.10 : -0.40) * min(s1, 0.36) * hole * (0.4 + 0.6 * p1.y) * 0.8 + on * k2 * (step(0.80, p2.y) > 0.5 ? 0.10 : -0.30) * s2 * hole2;
  // ---- pigment: black. Only the throat and belly are pale, frayed at the edge into dashes that run with the grooves ----
  float l1 = n3(Q * 0.0095 + 70.0), l2 = n3(Q * 0.031 + 80.0), cover = smoothstep(1.30, 0.58, bel + 0.36 * l1 + 0.17 * l2) * smoothstep(14.0, 70.0, a) * (1.0 - smoothstep(400.0, 690.0, a + 110.0 * l1)); // where the throat is pale
  cover = max(cover, 0.80 * smoothstep(0.26, 0.60, n3(Q * 0.0125 + 90.0) + 0.25 * l2) * smoothstep(1.45, 0.65, bel) * smoothstep(560.0, 700.0, a) * (1.0 - smoothstep(1230.0, 1420.0, a)));
  float dash = 0.55 * n3(vec3(a * 0.24, Q.yz * 0.95) + 5.0) + 0.45 * n3(vec3(a * 0.080, Q.yz * 0.33) + 15.0), white = smoothstep(-0.07, 0.10, cover - 0.52 + 0.66 * dash) * (1.0 - 0.97 * smoothstep(0.12, 0.55, lx.w));
  float fleck = on * smoothstep(1.15, 0.75, p1.x) * step(p1.y, 0.20) * 0.40;
  return vec2(h, 0.78 * white * (0.72 + 0.28 * n3(Q * 0.30 + 3.0)) + fleck * (1.0 - white));
}
`;

// One mark on its own piece of skin. Stamped with addition, so marks that cross add up as they do on the animal.
export const MARK_VERT = GLSL_WARP + /* glsl */`
attribute vec4 iP, iS, iT; uniform vec4 uRect; uniform float uWin; flat varying vec4 fP, fS, fT;
void main() {
  float c = cos(iP.w), s = sin(iP.w), k = iT.x; vec2 half2 = vec2(iS.x + 1.0, (k > 6.5 ? 13.0 : k == 1.0 ? iS.y + 1.2 : k == 2.0 || k == 3.0 || k == 6.0 ? iS.y * 1.5 + 0.6 : iS.y * 5.0 + 1.0) + abs(iS.z) * iS.x * iS.x + 0.8), l = position.xy * half2; if (k == 2.0 || k == 3.0 || k == 6.0) l.x *= 1.35;
  float a = iP.x + l.x * c - l.y * s, th = iP.y + (l.x * s + l.y * c) / iP.z; fP = iP; fS = iS; fT = iT;
  vec2 q = uWin > 0.5 ? (vec2(a, th) - uRect.xy) / (uRect.zw - uRect.xy) : vec2(shWarpU(clamp(a / ${f(L)}, 0.0, 1.0)), th / 6.28318531 + 0.5); gl_Position = vec4(q * 2.0 - 1.0, 0.0, 1.0);
}`;
export const MARK_FRAG = GLSL_NOISE + GLSL_WARP + /* glsl */`
layout(location = 0) out vec4 o0; uniform vec2 uSize; uniform vec4 uRect; uniform float uWin; flat varying vec4 fP, fS, fT;
float wob(float x, float s) { return shNoise(vec2(x, s)) * 2.0 - 1.0; }
float bell(float x) { return exp(-x * x); }
void main() {
  vec2 q = gl_FragCoord.xy / uSize; float a, th, cell, ca, cr; if (uWin > 0.5) { a = mix(uRect.x, uRect.z, q.x); th = mix(uRect.y, uRect.w, q.y); cell = ca = cr = (uRect.z - uRect.x) / uSize.x; } else { a = ${f(L)} * shUnwarpU(q.x); th = q.y * 6.28318531 - 3.14159265; ca = ${f(L)} * (${f(WK)} + ${f(2 * (1 - WK))} * q.x) / uSize.x; cr = 6.28318531 * fP.z / uSize.y; cell = max(ca, cr); } // metres a texel: along the body, round it, the larger
  float c = cos(fP.w), s = sin(fP.w), L0 = fS.x, W0 = fS.y, k0 = fS.w, sd = fT.y, P = fT.z, D = fT.w, h = 0.0, pale = 0.0; vec2 d = vec2(a - fP.x, (th - fP.y) * fP.z), l = vec2(d.x * c + d.y * s, d.y * c - d.x * s); int k = int(fT.x + 0.5);
  if (k == 2 || k == 3 || k == 6) { // round marks
    float an = atan(l.y, l.x), r = length(l / vec2(L0, W0)) * (1.0 + 0.05 * wob(an * 1.6 + 9.0, sd) * (k == 6 ? 2.5 : 1.0)), px = cell / W0;
    if (k == 2) { float st = 0.10 + 0.07 * fract(sd * 7.3), w = max(st, 0.55 * px), ring = bell((r - 0.88) / w) * st / w * (0.25 + 0.75 * smoothstep(-0.5, 0.2, wob(an * 1.9 + 20.0, sd + 3.0))), tick = (0.5 + 0.5 * cos(an * floor(11.0 + 9.0 * fract(sd * 3.1)))) * smoothstep(0.25, 0.55, r) * smoothstep(0.92, 0.80, r) * smoothstep(0.35, 0.10, px), eye = bell(r / 0.20) * step(0.55, fract(sd * 5.7));
      h = D * k0 * (0.8 * ring - 0.45 * smoothstep(1.0, 0.6, r)); pale = P * (ring + 0.38 * tick + 0.45 * eye + 0.07 * smoothstep(1.0, 0.8, r)); }
    else if (k == 3) { h = D * (0.28 * bell((r - 1.15) / 0.30) - exp(-r * r * 2.4)); pale = P * exp(-r * r * 2.0); }
    else { float in0 = smoothstep(1.0, 0.70, r); h = D * (0.45 * bell((r - 1.05) / 0.16) - in0 * (0.75 + 0.5 * wob(l.x * 2.2, sd + 5.0 + l.y))); pale = P * (0.85 * bell((r - 0.96) / 0.12) + 0.30 * in0 * shNoise(l * 2.6 + sd)); }
  } else { // strokes
    float t = clamp(l.x / L0, -1.0, 1.0), end = sqrt(max(0.0, 1.0 - t * t)), y = l.y - fS.z * l.x * l.x, x = l.x;
    if (k == 1) { float id = floor(y / k0 + 0.5), n = floor(W0 / k0); y += 0.18 * k0 * wob(x * 0.35 + id * 3.0, sd); if (abs(id) <= n) { float len = L0 * (0.45 + 0.55 * shHash(vec2(id, sd))), x0 = 0.35 * (L0 - len) * wob(id * 7.7, sd + 1.0), w = max(0.17, 0.55 * cell), g = bell((y - id * k0) / w) * smoothstep(1.0, 0.75, abs(x - x0) / len) * 0.17 / w * (0.35 + 0.65 * smoothstep(-0.4, 0.3, wob(x * 0.5, sd + id * 11.0))); h = -D * g; pale = P * g; } }
    else if (k == 7) { // a fold: a narrow cleft with a sharp floor between two round rolls that are not alike. It lies across the body, so the texels along the body bound how narrow the cleft may be
      y += 0.9 * wob(x * 0.16, sd) + 0.28 * wob(x * 0.6, sd + 4.0); float e = smoothstep(1.0, 0.35, abs(t)) * (0.7 + 0.3 * wob(x * 0.12, sd + 8.0)), w = max(W0, 0.55 * max(ca, cr * abs(c))), roll = 3.0 + 2.6 * fract(sd * 3.7), rl = y > 0.0 ? roll : 0.62 * roll;
      h = D * e * (0.62 * exp(-pow(abs(y) / rl, 1.7)) - 1.12 * exp(-abs(y) / w)); }
    else { float len = k == 0 ? 0.40 + 0.60 * end : smoothstep(1.0, 0.5, abs(t)), w1 = W0 * len * (0.72 + 0.56 * shNoise(vec2(x * 0.45, sd))), w = max(w1, 0.55 * cell), kk = min(w1 / w, 1.0), lost = smoothstep(0.22, 0.50, shNoise(vec2(x * (k == 0 ? 0.20 : 0.45), sd + 2.0))); y += (k == 4 ? 0.55 : 0.30) * wob(x * 0.33, sd + 6.0) + 0.10 * wob(x * 1.3, sd + 7.0);
      if (k == 4) { h = D * kk * len * (0.35 * bell((y - 2.4 * w) / (1.7 * w)) - (0.4 + 0.6 * lost) * exp(-abs(y) / w)); pale = P * kk * len * exp(-abs(y) / w); }
      else if (k == 5) { float g = bell(y / w) * kk * (0.2 + 0.8 * lost); h = -D * g; pale = P * g; }
      else { float rough = 0.55 + 0.9 * shNoise(vec2(x * 1.1, y * 1.6 + sd)); h = D * kk * k0 * (0.42 * bell((abs(y) - 1.75 * w) / (0.7 * w)) - 0.9 * bell(y / w)); pale = P * kk * rough * (0.30 * bell(y / w) + (0.35 + 0.65 * lost) * bell((abs(y) - 1.25 * w) / (0.95 * w))); } }
  }
  o0 = vec4(h, pale, 0.0, 0.0);
}`;
