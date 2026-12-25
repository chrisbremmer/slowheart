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
  return { tProf: { value: t(prof, PROF_N, 2) }, tScar: { value: t([...vec(SCARS, 0), ...vec(SCARS, 4)], 64, 2) }, tCol: { value: t(vec(COLONIES, 0), 40, 1) } };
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
uniform sampler2D tProf, tScar, tCol;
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
// tone: pale pigment, scuffed grey, how readily water lies there, how crowded the rings of old barnacles are
float body(vec2 at, float fw, out vec4 m, out vec4 e, out vec4 tone) {
  float a = at.x, th = at.y, at1 = abs(th), sg = th < 0.0 ? -1.0 : 1.0, mesh = smoothstep(0.7, 1.3, fw), R0 = headRadius(a, th, 9.0 * mesh), y = cos(th) * R0, x = sin(th) * R0; vec3 Q = vec3(a, y, x), P3 = vec3(abs(x), y, a); m = vec4(0.0); e = vec4(0.0); tone = vec4(0.0, 0.5, 0.5, 0.0);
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
    for (int i = 0; i < 2; i++) { float fi = float(i), fa = 204.0 + fi * 25.0 + 12.0 * cos(th + 0.4) + 6.0 * n3(vec3(th * 1.6, fi, sg)), on = smoothstep(0.6, 1.2, at1) * (1.0 - smoothstep(1.7, 2.0, at1)); on *= 0.42 * smoothstep(-0.35, 0.35, n3(vec3(th * 3.1, fi * 5.0, sg * 2.0 + 9.0))); h -= gauss((a - fa) / 1.8) * on; h += 0.8 * gauss((a - fa - 6.0) / 5.0) * on; }
  }
  // throat pleats: long ropes from the chin to behind the chest, wide and narrow ones side by side, with thin grooves between them. A groove is deep for
  // a stretch, runs shallow, stops and starts again; every other one begins late, ends early and swings over to its neighbour as it does, so ropes fork and
  // merge. All grooves near enough to matter are added up, so the height never jumps from one to the next.
  { float bel = 3.14159265 - at1, mth = mix(smoothstep(8.0, 17.0, jawAt(a).x - y), 1.0, smoothstep(140.0, 215.0, a)), reach = 1.10 * smoothstep(4.0, 40.0, a) + 0.14 * smoothstep(200.0, 330.0, a) + 0.10 * n3(vec3(a * 0.016, 7.0, sg)), env = smoothstep(reach, reach - 0.20, bel) * mth * smoothstep(6.0, 26.0, a);
    if (env > 0.0) { float mid = smoothstep(0.0, 0.25, bel), q = bel * 9.4 + mid * (1.30 * n3(vec3(a * 0.0100, bel * 1.7, sg)) + 1.00 * n3(vec3(a * 0.0058 + 4.0, bel * 3.9, sg))) + 0.12 * n3(vec3(a * 0.045, bel * 7.0, sg)) + 0.05 * n3(vec3(a * 0.13, bel * 12.0, sg)), pit = R0 / 9.4, id0 = floor(q + 0.5), cut = 0.0, by = 0.0, w = max(0.115, 0.75 * fw / pit);
      for (int i = -1; i <= 1; i++) { float id = id0 + float(i), ai = abs(id), od = mod(ai, 2.0), k = shHash(vec2(ai, ai < 0.5 ? 0.0 : sg * 3.0 + 8.0)), k2 = shHash(vec2(ai + 5.0, sg + 2.0)), from = 20.0 + 150.0 * k, to = 250.0 + 260.0 * k2;
        float keep = od < 0.5 ? 1.0 - smoothstep(400.0 + 220.0 * k, 540.0 + 220.0 * k, a) : smoothstep(from, from + 40.0, a) * (1.0 - smoothstep(to, to + 70.0, a)), lean = od * (k2 < 0.5 ? -1.0 : 1.0) * 0.92 * max(1.0 - smoothstep(from, from + 85.0, a), smoothstep(to - 40.0, to + 70.0, a));
        keep *= mix(0.30, 1.0, k * k2 + 0.35) * (0.10 + 0.90 * smoothstep(-0.42, 0.22, n3(vec3(a * 0.013 + ai * 1.9, ai * 3.7, sg * 5.0)))) * (0.70 + 0.30 * smoothstep(-0.5, 0.1, n3(vec3(a * 0.06, ai * 5.3, sg))));
        float d = (q - id - lean) / (w * mix(0.65, 1.7, k2)), f = (q - id - lean) / 0.55; cut = max(cut, keep * exp(-d * d)); by = max(by, keep * exp(-f * f)); }
      float r = abs(q - id0) * 2.0, crown = sqrt(max(0.0, 1.0 - r * r * 0.86)), dies = 1.0 - smoothstep(480.0, 640.0, a);
      h += env * mix(1.0, 0.35, mesh) * min(pit * 0.32, 2.2) * (1.05 * (crown - 0.72) * dies * mix(0.22, 1.0, by) - 1.20 * cut) + env * dies * fine * (0.16 * n3(vec3(a * 0.030, bel * 34.0, sg * 3.0)) + 0.07 * n3(vec3(a * 0.075, bel * 78.0, sg * 3.0 + 5.0))); e.w = env * cut * smoothstep(0.10, 0.60, cut); } }
  // a few broad, shallow creases round the body; between them the skin is taut over the muscle
  { float wv = a / 74.0 + 0.9 * n3(Q * vec3(0.006, 0.011, 0.011) + 21.0) + 0.16 * n3(Q * 0.030 + 40.0) + 0.35 * cos(th), t = abs(fract(wv) - 0.5) * 2.0, amp = 0.16 * smoothstep(230.0, 420.0, a) * tailF * size * smoothstep(0.08, 0.70, n3(Q * vec3(0.012, 0.024, 0.024) + 31.0)) * smoothstep(0.35, 0.8, at1) * (1.0 - 0.78 * smoothstep(1.7, 2.2, at1) * smoothstep(560.0, 440.0, a));
    h += amp * (2.0 * sqrt(0.5 + 0.5 * cos(3.14159 * t) + 0.05) - 1.3); }
  // low ridges that lie round the body, two to four metres from crest to crest and some ten metres long, strong in places and nearly gone in others, with a finer set on them.
  // They are only a hint: at the distance of the leap they are two to four pixels wide, and any stronger they read as fur
  if (fine > 0.0) { float throat = smoothstep(1.75, 2.05, at1) * smoothstep(620.0, 480.0, a), x1 = a + 2.6 * n3(Q * 0.055 + 2.0) + 0.7 * n3(Q * 0.21 + 14.0), k = 0.22 + 0.78 * smoothstep(-0.25, 0.45, n3(Q * vec3(0.017, 0.026, 0.026) + 8.0)), r1 = n3(vec3(x1 * 0.36, Q.yz * 0.062)), r2 = n3(vec3(x1 * 0.52 + 9.0, Q.yz * 0.10)), r3 = n3(vec3(x1 * 1.05 + 5.0, Q.yz * 0.23));
    r1 += 0.7 * r2; h += fine * size * nose * (1.0 - calm) * mix(0.40, 1.0, smoothstep(150.0, 320.0, a)) * (1.0 - 0.85 * throat) * k * (0.030 * (r1 - 0.30 * r1 * r1) + 0.010 * r3); h += fine * 0.045 * (1.0 - 0.8 * calm) * size * nose * fb3(Q * 0.33); }
  // pits along the flank
  { float c = a / 19.0, id = floor(c), cx = (fract(c) - 0.5 + 0.5 * (shHash(vec2(id, sg)) - 0.5)) * 19.0, cy = (at1 - 1.38 - 0.14 * (shHash(vec2(id, 3.0 + sg)) - 0.5)) * R0, d = length(vec2(cx, cy)); float on = smoothstep(330.0, 390.0, a) * tailF * step(0.72, shHash(vec2(floor(id / 3.0), sg + 6.0))) * (0.3 + 0.7 * shHash(vec2(id, 7.0))); d *= 1.0 + 0.3 * n3(Q * 0.5); h += on * (0.12 * gauss((d - 1.9) / 1.0) - 0.34 * gauss(d / 1.3)); }
  // old scars: a trough with a raised, pale healed edge
  vec2 P = vec2(a, th * R0); P += 1.7 * vec2(n3(Q * 0.11 + 5.0), n3(Q * 0.11 + 15.0));
  for (int i = 0; i < 64; i++) {
    vec4 s0 = texelFetch(tScar, ivec2(i, 0), 0), s1 = texelFetch(tScar, ivec2(i, 1), 0); if (a < min(s0.x, s0.z) - 14.0 || a > max(s0.x, s0.z) + 14.0) continue; float t, d = sdSeg(P, vec2(s0.x, s0.y * R0), vec2(s0.z, s0.w * R0), t), w = s1.x * (0.35 + 0.65 * sin(3.14159 * clamp(t * 0.94 + 0.03, 0.0, 1.0))) * (0.8 + 0.4 * shNoise(vec2(t * 30.0, float(i)))); if (d > w * 7.0 + 2.0) continue;
    float ww = max(w, fw * 0.6), k = w / ww; h += s1.y * k * (-1.0 * w * gauss(d / ww) + 0.55 * w * gauss((d - 1.9 * ww) / (0.9 * ww))); m.x = max(m.x, k * s1.y * (0.95 * gauss((d - 1.2 * w) / (1.1 * ww)) + 0.35 * gauss(d / ww)));
  }
  // rake marks: sets of parallel lines left by teeth, thickest on the flank and on the stock
  { vec2 cell = vec2(52.0, 38.0), c = floor(P / cell); float q0 = shHash(c + 3.7 + sg), more = max(0.40 * smoothstep(-0.05, 0.40, n3(Q * vec3(0.006, 0.014, 0.014) + 55.0)), 0.55 * smoothstep(980.0, 1150.0, a)) * smoothstep(300.0, 360.0, a) * tailF;
    if (fine > 0.0 && q0 < more) { vec2 o = (c + 0.40 + 0.20 * vec2(shHash(c + 1.3), shHash(c + 6.1))) * cell, d = P - o; float an = (shHash(c + 9.4) - 0.5) * 2.4, cs = cos(an), sn = sin(an); vec2 q = vec2(d.x * cs + d.y * sn, d.y * cs - d.x * sn); q.y += 0.012 * q.x * q.x * (shHash(c + 2.9) - 0.5);
      float far = 1.0 + 0.8 * smoothstep(980.0, 1150.0, a); q /= far; float sp = 1.2 + 1.1 * shHash(c + 5.5), nn = 1.0 + floor(2.6 * shHash(c + 8.2)), id = clamp(floor(q.y / sp + 0.5), -nn, nn), len = 6.0 + 9.0 * shHash(vec2(id, q0)), off = 4.0 * (shHash(vec2(id + 9.0, q0)) - 0.5), w = max(0.24, fw * 0.6), l = gauss((q.y - id * sp) / w) * smoothstep(len, len * 0.45, abs(q.x - off)); h -= 0.10 * l; m.x = max(m.x, 0.80 * l * (0.24 / w)); } }
  // ring scars left by old barnacles: clustered, touching, worst on the jaw
  { float dens = max(smoothstep(300.0, 150.0, a) * smoothstep(1.35, 1.75, at1) * smoothstep(18.0, 40.0, a), 0.50 * smoothstep(0.12, 0.42, n3(Q * vec3(0.012, 0.03, 0.03) + 77.0))) * smoothstep(-0.25, 0.35, n3(Q * 0.045 + 66.0));
    for (int k = 0; k < 2; k++) { float cs = k == 0 ? 5.2 : 2.9; vec2 g = P / cs + float(k) * 5.3, i0 = floor(g); for (int y1 = -1; y1 <= 1; y1++) for (int x1 = -1; x1 <= 1; x1++) { vec2 c = i0 + vec2(x1, y1); float q0 = shHash(c + 13.0 + sg); if (q0 > dens * 0.55 * smoothstep(3.08, 2.9, at1)) continue; vec2 o = c + 0.5 + 0.7 * (vec2(shHash(c + 4.1), shHash(c + 8.7)) - 0.5); float rr = cs * (0.20 + 0.24 * shHash(c + 2.2)), d = length((g - o) * cs), ww = max(0.17 * rr, fw * 0.55), ring = gauss((d - rr) / ww) * min(1.0, 0.17 * rr / (fw * 0.55)); h -= 0.020 * gauss(d / rr) - 0.004 * ring; } } }
  // what the skin is like. Pale pigment on the throat and belly, torn at the edges and brushed out lengthwise like dry paint; soft grey clouds where it has been scuffed; hollows where water stays
  { vec3 B = vec3(a * 0.020, y * 0.30, x * 0.30) + 0.9 * n3(Q * 0.03 + 3.0), B2 = vec3(a * 0.075, y * 1.05, x * 1.05) + 0.6 * n3(Q * 0.11 + 9.0); float brush = 0.65 * n3(B) + 0.45 * n3(B * 2.2 + 7.0), hair = 0.6 * n3(B2) + 0.4 * n3(B2 * 2.3 + 5.0), cloud = fb3(Q * vec3(0.0085, 0.026, 0.026) + 120.0), torn = fb3(Q * vec3(0.05, 0.11, 0.11) + 31.0);
    float belly = smoothstep(2.05, 2.75, at1 + 0.55 * cloud + 0.38 * brush) * (1.0 - smoothstep(560.0, 980.0, a + 200.0 * cloud)) * smoothstep(12.0, 60.0, a), lone = smoothstep(0.32, 0.50, fb3(Q * vec3(0.010, 0.032, 0.032) + 210.0) + 0.12 * brush) * smoothstep(0.6, 1.0, at1);
    tone.x = smoothstep(0.34, 0.92, max(belly * (0.72 + 0.6 * cloud), 0.60 * lone) + 0.22 * brush + 0.30 * hair + 0.12 * torn); tone.y = 0.5 + 0.62 * fb3(Q * vec3(0.017, 0.028, 0.028) + 140.0) + 0.10 * torn; tone.z = 0.5 + 0.55 * fb3(Q * vec3(0.020, 0.034, 0.034) + 160.0) - 0.035 * clamp(h, -5.0, 5.0);
    tone.w = max(smoothstep(300.0, 150.0, a) * smoothstep(1.2, 1.7, at1) * smoothstep(18.0, 40.0, a), 0.8 * smoothstep(0.10, 0.40, n3(Q * vec3(0.012, 0.03, 0.03) + 77.0))) * smoothstep(-0.30, 0.30, n3(Q * 0.045 + 66.0)); }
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
    vec4 w = i == 0 ? vec4(${WOUNDS[0].map(f)}) : i == 1 ? vec4(${WOUNDS[1].map(f)}) : vec4(${WOUNDS[2].map(f)}); vec2 d = vec2(a - w.x, (th - w.y) * R0); d.y += 0.12 * d.x; float r = length(d / w.zw); if (r > 2.2) continue; r += 0.55 * fb3(Q * vec3(0.055, 0.085, 0.085) + 71.0) + 0.06 * n3(Q * 0.30);
    float in0 = 1.0 - smoothstep(0.78, 1.0, r), lip = gauss((r - 1.15) / 0.17), dep = w.w * 0.95; h += lip * w.w * 0.16 * (0.55 + 0.8 * shNoise(Q * 0.17)) - in0 * dep * (0.84 + 0.32 * shNoise(Q * 0.17 + 5.0)); float rx = (d.x + 0.10 * d.y * d.y / w.w + 1.6 * n3(vec3(d * 0.12, float(i)))) / (w.z * 0.42), rt = abs(fract(rx) - 0.5) * 2.0, rib = sqrt(max(0.0, 1.0 - rt * rt * 5.0)) * in0 * smoothstep(-0.45, 0.25, n3(vec3(d.x * 0.11, d.y * 0.16, 9.0 + float(i)))); h += rib * dep * 0.52 * (0.85 + 0.15 * n3(Q * 0.5));
    m.z = max(m.z, in0); e.y = max(e.y, smoothstep(0.25, 0.6, rib) * in0); m.x = max(m.x, 0.55 * lip * step(0.0, 1.6 - r) * smoothstep(0.25, 0.60, shNoise(Q * 0.21 + 3.0))); e.z = max(e.z, 0.8 * gauss((r - 0.97) / 0.12));
  }
  // round the eye the hide is smooth, dark and thin. Its folds lie along the lids above the eye, then run together into the corners and fan out behind.
  float quiet = 1.0 - smoothstep(26.0, 58.0, near); m.x *= 1.0 - quiet; enc *= 1.0 - quiet; moss *= 1.0 - quiet; e.x *= 1.0 - smoothstep(14.0, 10.0, near);
  float R1 = R0 + h * smoothstep(0.0, 10.0, a) * smoothstep(1598.0, 1570.0, a);
  if (near < 60.0) {
    vec3 ex, uu; eyeAxes(ex, uu); vec2 p = vec2(dot(E, ex), dot(E, uu)); p += 0.7 * vec2(n3(E * 0.13 + 3.0 * sg), n3(E * 0.13 + 13.0)); 
    // a few folds follow the lids, each lying over the next: a sharp edge toward the eye, a long soft slope away from it, uneven in height and spacing, broken along their length.
    float free = smoothstep(56.0, 32.0, near) * smoothstep(1.5, 7.0, below), se = max(0.16, 0.8 * fw), side = p.y > 0.0 ? 0.0 : 7.0, sum = 0.0;
    for (int i = 0; i < 5; i++) { float k = float(i), q1 = shHash(vec2(k, side + 1.0)), q2 = shHash(vec2(k, side + 3.0)), at = 2.4 + 2.1 * k + 0.55 * k * k + 1.7 * (q1 - 0.5) + (0.5 + 0.35 * k) * n3(vec3(p.x * 0.085, k * 3.1, side + sg)), d = bag - at, w = 1.1 + 0.6 * k + 1.2 * q2;
      sum += smoothstep(-se, se, d) * exp(-max(d, 0.0) / w) * (0.22 + 0.62 * q2) * exp(-0.22 * k) * smoothstep(-0.45, 0.30, n3(vec3(p.x * 0.060 + k * 5.3, side, 4.0 + sg))) * smoothstep(15.0, 6.0, abs(p.x + 1.5) - 0.8 * k); }
    // from the corners run a handful of wrinkles, no two alike in length, depth and direction
    for (int i = 0; i < 12; i++) { float k = float(i), back = i < 7 ? -1.0 : 1.0, n = i < 7 ? 7.0 : 5.0, j = i < 7 ? k : k - 7.0, q1 = shHash(vec2(k, 21.0)), q2 = shHash(vec2(k, 23.0)), q3 = shHash(vec2(k, 27.0)); vec2 c = vec2((p.x - back * 9.4) * back, p.y + 0.3); float r = length(c), an = (i < 7 ? 1.25 : 0.95) * (2.0 * (j + 0.5 + 0.85 * (q1 - 0.5)) / n - 1.0), len = mix(5.0, i < 7 ? 27.0 : 15.0, q2 * q2) , bend = an + (q3 - 0.5) * 0.030 * r + 0.10 * n3(vec3(r * 0.16, k * 2.7, sg));
      if (c.x < -3.0) continue; float d = r * sin(atan(c.y, c.x) - bend) * (an > 0.0 ? 1.0 : -1.0), on = smoothstep(1.2, 3.5, r) * smoothstep(len, len * 0.45, r) * (0.25 + 0.75 * q3); sum += on * 0.62 * (smoothstep(-se, se, d) * exp(-max(d, 0.0) / (0.9 + 0.07 * r)) - 0.55 * gauss(d / max(0.30, 1.2 * fw))); }
    R1 += free * sum * smoothstep(1.2, 2.6, bag) - 0.05 * free * smoothstep(0.3, 0.8, n3(vec3(p.x * 0.35, bag * 1.9, 3.0 + sg))) * smoothstep(12.0, 4.0, bag) * smoothstep(1.5, 3.0, bag);
    R1 -= 1.5 * gauss((p.x - 10.4) / 2.8) * gauss((p.y + 0.4) / 1.5) + 0.9 * gauss((p.x + 11.0) / 3.6) * gauss((p.y - 0.2) / 1.1);   // sunken corners
    R1 += 0.55 * gauss((bag - 1.9) / 1.0) * smoothstep(1.0, 0.6, abs(p.x) / 10.0);                                             // rolled rims
    float bR = eyeBall(a, th, EYE_R - 0.45); if (dot(E, EYE_A) > 0.0) { float t = clamp(bag / 2.3, 0.0, 1.0); R1 = mix(bR, max(R1, bR - 60.0 * smoothstep(1.6, 2.3, bag)), sqrt(max(0.0, 1.0 - (1.0 - t) * (1.0 - t)))); }
    e.x = max(e.x, 0.45 * smoothstep(0.9, 0.1, bag)); e.z = max(e.z, 0.07 * gauss((bag - 0.3) / 0.35));
  }
  m = clamp(m, 0.0, 1.0); m.w = clamp(enc, 0.0, 1.0); m.y = clamp(moss, 0.0, 1.0) * (1.0 - m.z); e = clamp(e, 0.0, 1.0); tone.x *= quiet > 0.0 ? 1.0 - quiet : 1.0; tone = clamp(tone, 0.0, 1.0);
  return max(R1, min(0.02 * a, 0.4 * smoothstep(1594.0, 1580.0, a) + 0.01)); // the tail ends inside the flukes
}
`;
