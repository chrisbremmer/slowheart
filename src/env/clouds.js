// Volumetric clouds. A signed "metres inside the cloud" field: weather-map height, pushed in and out by billows of
// falling size, cut by the wake field. Rays skip empty air by that distance, then integrate light in small steps.
// The history is 0.6 of full size each way; a quarter of its pixels is traced per frame; the rest comes from reprojected history.
// Clouds are traced without regard to objects: each pixel keeps the mean depth of what it saw and its spread, which is
// enough to put anything in front of, inside or behind it at full resolution. No haloes, no ghosts from moving bodies.
import * as THREE from 'three';
import { Pass, rt, val } from './gpu.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS, CLOUD_TILE } from './lighting.js';
import { GLSL_WAKE, WAKE_UNIFORMS } from './wake.js';

export const BASE = -350, T1 = 1000, T2 = 2710, AMP = [135, 68, 22, 96, 34], SCALE = 0.6, DECK = 0.64, REACH = 128, BOIL = 1.4;
const f1 = x => x.toFixed(1);
export const GLSL_FIELD = GLSL_WAKE + /* glsl */`
uniform sampler2D tMap; uniform sampler3D tShape, tFine; uniform vec3 uMean; uniform vec2 uMeanF;
// Metres inside (+) or outside (-) the smooth, large shape. tw = how much of it is tower, wa/wb = wake.
float macro(vec3 p, int level, out float tw, out float rain, out vec4 wa, out vec4 wb){
  vec4 w = textureLod(tMap, p.xz * ${(1 / CLOUD_TILE).toFixed(10)}, 0.0); float e = wakeEdge(p.xz); wa = wb = vec4(0.0);
  if (e > 0.0 && level < 2) { vec2 u = p.xz / 4096.0; wa = textureLod(tWakeA, u, 0.0); wb = textureLod(tWakeB, u, 0.0) * e; wa.ba *= e; }
  float d = w.r + wa.a - wb.b - p.y; d *= mix(1.0, 0.55, 1.0 - smoothstep(-260.0, -60.0, w.r)); float v = clamp(p.y / w.g, 0.0, 1.4), t = w.b - 0.62 * w.g * pow(v, 2.6) - 120.0 * (1.0 - smoothstep(0.0, 0.42, v));
  t = min(t, w.g * 1.04 - p.y); rain = 0.0;
  if (w.a > 0.02) { rain = w.a * smoothstep(60.0, 220.0, w.b) * (1.0 - smoothstep(260.0, 420.0, p.y)) * smoothstep(-0.0, 60.0, p.y - w.r); t = min(t, mix(2000.0, p.y - 250.0, w.a)); }
  tw = max(clamp(0.5 + (t - d) / 180.0, 0.0, 1.0), 0.95 * (1.0 - smoothstep(-190.0, -50.0, w.r))); float k = max(60.0 - abs(t - d), 0.0) / 60.0; return max(t, d) + k * k * 15.0;
}
// fp = size of a pixel at this distance, in metres: detail finer than that fades out. level 0 = everything, 1 = no fine detail, 2 = large billows only.
float field(vec3 p, float fp, int level, out float crease, out float hard, out float torn, out float thin){
  float rain; vec4 wa, wb; float d = macro(p, level, hard, rain, wa, wb), amp = mix(${f1(DECK)}, 1.0, hard); crease = 0.7; torn = 0.0;
  // Rain: faint vertical curtains between a floating base and the deck.
  thin = level == 0 && rain > 0.01 ? 0.0042 * rain * smoothstep(0.38, 0.72, textureLod(tShape, vec3(p.x, p.y * 0.05 + uTime * 0.4, p.z) / 1000.0, 1.0).a) : 0.0;
  float base = p.y - ${f1(BASE)};
  d = min(d, base + 60.0);
  if (d < -${f1(REACH)} * amp - 2.0 * fp - 6.0) return d + ${f1(REACH)} * amp;
  vec3 q = p; q.xz -= wb.rg; q.y -= uTime * ${f1(BOIL)};
  float lod = log2(max(fp, 1.0) / 4.5); vec4 a = textureLod(tShape, q / ${f1(T1)}, max(lod, 0.0));
  float f = d + amp * (${f1(AMP[0])} * (a.r - uMean.x) + ${f1(AMP[1])} * (a.g - uMean.y) + ${f1(AMP[2])} * (a.b - uMean.z));
  crease = 0.45 * a.g + 0.27 * a.b + 0.28 * a.r;
  if (level < 2) {
    vec3 r = vec3(q.x * 0.8 + q.z * 0.6, q.y * 1.1, q.z * 0.8 - q.x * 0.6) / ${f1(T2)} + 0.37; vec4 b = textureLod(tShape, r, max(lod - 1.4, 0.0));
    f += amp * (${f1(AMP[3])} * (b.g - uMean.y) + ${f1(AMP[4])} * (b.b - uMean.z)); crease = 0.7 * crease + 0.3 * b.g;
  }
  f = min(f, (base - 110.0 * a.a) * 0.6);
  if (wa.b > 0.0) {
    float mid = 0.5 * (wa.r + wa.g), hh = 0.5 * (wa.r - wa.g), in1 = smoothstep(-26.0, 22.0, hh - abs(p.y - mid)), n = a.a * 0.6 + a.b * 0.4;
    torn = smoothstep(n * 0.75 - 0.12, n * 0.75 + 0.34, wa.b) * in1; thin += 0.013 * in1 * smoothstep(-6.0, 40.0, f) * smoothstep(0.42, 0.72, a.a * 0.6 + a.b * 0.4) * wa.b; f = min(f, 90.0) - torn * 150.0; if (torn > 0.02) f = max(f, -24.0);
  }
  if (level == 0 && fp < 14.0 && f > -16.0 && f < 60.0) {
    vec4 c = textureLod(tFine, q / 143.0, max(log2(max(fp, 0.5) / 2.2), 0.0)); float k = (1.0 - smoothstep(4.0, 14.0, fp)) * mix(0.55, 1.35, smoothstep(0.30, 0.66, a.a)) * mix(1.0, 0.75, hard);
    f += k * (13.0 * (c.r - uMeanF.x) + 7.0 * (c.g - uMeanF.y)); crease = mix(crease, 0.45 * crease + 0.33 * c.r + 0.22 * c.g, k);
    torn = max(torn, wb.a * 0.6);
    if (fp < 1.6) { vec4 s = textureLod(tFine, q.yzx / 41.0, max(log2(max(fp, 0.2) / 0.64), 0.0)); k = (1.0 - smoothstep(0.5, 1.6, fp)); f += k * (7.0 * (s.r - uMeanF.x) + 3.6 * (s.g - uMeanF.y)); crease = mix(crease, 0.7 * crease + 0.3 * s.r, k); }
    f -= torn * 26.0 * smoothstep(0.42, 0.62, c.b);
  }
  return f;
}
float densityOf(float f, float fp, float hard, float torn){
  float e = mix(9.0, 7.0, hard) * min(0.45 + fp * 0.3, 1.0) * (1.0 + 4.0 * torn) + fp * 1.8; return clamp(f / e, 0.0, 1.0) * 0.10 * (1.0 - 0.75 * torn);
}
`;

const TRACE = GLSL_LIGHT + GLSL_FIELD + /* glsl */`
uniform mat4 uCamM; uniform vec2 uTan, uHalf; uniform ivec2 uOff; uniform float uJit;
layout(location = 0) out vec4 oC; layout(location = 1) out vec4 oD;
float hg(float mu, float g){ float k = 1.0 + g * g - 2.0 * g * mu; return (1.0 - g * g) / (4.0 * PI * k * sqrt(k)); }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float sunDepth(vec3 p, float t, float fp){
  float c, h, tn, rn, tau = 0.0, s = 0.0, w = clamp(4.0 + fp * 5.0, 4.0, 9.0); int n = t < 5000.0 ? 5 : 3; if (n == 3) w = 50.0;
  for (int i = 0; i < n; i++) {
    float m = s + w * 0.55; vec3 q = p + uSunDir * m; float f = field(q, fp + m * 0.06, i < (fp < 2.0 ? 3 : 1) ? 0 : i < 3 ? 1 : 2, c, h, tn, rn);
    tau += densityOf(f, fp + m * 0.10, h, tn) * w * 0.65; s += w; w *= 2.6; if (tau > 16.0) break;
  }
  float far = textureLod(tShShade, p.xz * ${(1 / CLOUD_TILE).toFixed(10)}, 0.0).g; tau += clamp((far + 30.0 - p.y) * 0.03, 0.0, 14.0);
  float e = wakeEdge(p.xz); if (e > 0.0) { vec2 b = textureLod(tBodyShade, (p.xz - uWakeC) / 4096.0 + 0.5, 0.0).rg - 3000.0; tau += e * 5.0 * smoothstep(-14.0, 14.0, min(b.x - p.y, p.y + b.y)); }
  return tau;
}
void main(){
  ivec2 hp = ivec2(gl_FragCoord.xy) * 2 + uOff; vec2 ndc = (vec2(hp) + 0.5) / uHalf * 2.0 - 1.0;
  vec3 ro = uCamPos, rd = normalize(mat3(uCamM) * vec3(ndc * uTan, -1.0));
  float t = 0.0, tmax = 38000.0; const float LO = -470.0, HI = 1250.0;
  if (ro.y > HI) { if (rd.y >= 0.0) tmax = 0.0; else t = (HI - ro.y) / rd.y; } else if (ro.y < LO) { if (rd.y <= 0.0) tmax = 0.0; else t = (LO - ro.y) / rd.y; }
  if (rd.y > 0.0) tmax = min(tmax, (HI - ro.y) / rd.y); else if (rd.y < 0.0) tmax = min(tmax, (LO - ro.y) / rd.y);
  float j = fract(ign(vec2(hp)) + uJit), mu = dot(rd, uSunDir), px = 2.0 * uTan.y / uHalf.y;
  vec3 ambU = shAmbient(vec3(0, 1, 0)), ambD = shAmbient(vec3(0, -1, 0)), ambS = shAmbient(uSunDir), sun = shSunColor() * PI;
  float p0 = mix(hg(mu, 0.84), hg(mu, 0.30), 0.55), p1 = mix(hg(mu, 0.45), hg(mu, -0.15), 0.4), p2 = 0.0796 * (1.0 + 0.25 * mu);
  vec3 col = vec3(0.0); float T = 1.0, t0 = -1.0, dSum = 0.0, dSq = 0.0, wSum = 0.0, inTau = 0.0; 
  float glance = min(1.0 / (abs(rd.y) + 0.45), 2.2); // the deck is a gentle slope: rays running along it may stride
  float c, hard, torn, thin, was = -1.0, went = 0.0; int i = 0; float tau = 0.0;
  for (; i < 120; i++) {
    if (t > tmax || T < 0.03) break;
    vec3 p = ro + rd * t; float grow = 1.0 + float(i * i * i) * 8.0e-6, fp = t * px * min(0.5 + 0.5 * grow, 3.5);
    float f = field(p, fp, 0, c, hard, torn, thin) + fp * 1.1, stepMin = max(3.0, t * 0.0042) * grow;
    if (f < -60.0 && p.y > 70.0) { float top = textureLod(tShShade, p.xz * ${(1 / CLOUD_TILE).toFixed(10)}, 0.0).b; float room = (p.y - top - 130.0) / max(-rd.y, 0.001); if (room > 60.0) { went = min(room, 560.0); t += went; was = f; continue; } }
    if (f <= 0.0 && thin > 1e-4) {
      // Rain and torn mist: too thin to hide what is behind, lit through by the low sun.
      float ds = max(9.0, t * 0.012) * (wSum > 0.0 ? 1.0 : 0.3 + j), a = 1.0 - exp(-thin * ds), g = T * a; vec2 up = textureLod(tShShade, p.xz * ${(1 / CLOUD_TILE).toFixed(10)}, 0.0).rg - p.y;
      float lit = exp(-clamp(torn > 0.0 ? up.x * 0.022 : up.y * 0.004, 0.0, 6.0));
      col += (ambU * 0.8 + sun * lit * (p0 * 0.6 + p1 * 0.5 + p2)) * g; if (t0 < 0.0) t0 = t; float r = t + 0.5 * ds - t0; dSum += r * g; dSq += r * r * g; wSum += g; T *= 1.0 - a; went = min(ds, max(-f * 0.8, 9.0)); t += went; was = f; continue;
    }
    if (f <= 0.0) { went = max(-f * 0.85, stepMin); went = max(went, min(-f * 0.85 * mix(glance, 1.0, smoothstep(0.0, 0.3, hard)), 40.0 + t * 0.012)); went = min(went, 420.0); t += went; was = f; inTau = 0.0; continue; }
    // Stepped in from outside: go back to where the surface was crossed, so long strides leave no trace.
    // The field is not straight in between, so close in on it from both sides.
    if (went > 1.5 && was < 0.0) {
      float a = t - went, b = t, fa = was, fb = f, ok = min(1.5, 0.25 + t * 0.006) + 0.7 * fp;
      for (int n = 0; n < 7 && fb > ok && b - a > 0.3; n++) { float m = mix(a, b, (n & 1) == 1 ? 0.5 : clamp(fa / (fa - fb), 0.06, 0.94)), fm = field(ro + rd * m, fp, 0, c, hard, torn, thin) + fp * 1.1; if (fm > 0.0) { b = m; fb = fm; } else { a = m; fa = fm; } }
      t = b; went = 0.0; continue;
    }
    float ds = max(clamp(t * 0.03, 0.9, 3.6), t * 0.004) * (1.0 + 1.5 * inTau) * (inTau > 0.0 || t > 500.0 ? 1.0 : 0.35 + 0.65 * j), s = densityOf(f, fp, hard, torn);
    if (s > 1e-4) {
      if (inTau < 1.1) tau = sunDepth(p, t, fp); else tau += s * ds * 0.25; float k = clamp((c - 0.38) * 2.6, 0.0, 1.0), deep = exp(-f * 0.013), powder = 1.0 - 0.55 * exp(-tau * 1.4 - f * 0.05) * (1.0 - max(mu, 0.0));
      vec3 L = sun * powder * mix(0.42, 1.06, k) * (p0 * exp(-tau) + 1.2 * p1 * exp(-tau * 0.36) + vec3(1.95, 2.2, 2.45) * p2 * exp(-tau * 0.24));
      L += (ambU * vec3(0.80, 1.06, 1.24) * (0.25 + 0.75 * k) + 0.06 * ambD * k) * mix(0.30, 1.0, deep);
      // Deep inside, light has bounced so often that it comes from everywhere: milky, a little brighter toward the sun and the open sky.
      L += (sun * (0.040 + 0.08 * p1) + ambU * vec3(0.42, 0.55, 0.52)) * (1.0 - smoothstep(40.0, 260.0, t)) * smoothstep(10.0, 48.0, f) * exp(-f * 0.0045) * (0.55 + 0.9 * c);
      float a = exp(-s * ds), g = T * (1.0 - a); col += L * g; if (t0 < 0.0) t0 = t; float r = t + 0.4 * ds - t0; dSum += r * g; dSq += r * r * g; wSum += g; T *= a; inTau += s * ds;
    }
    t += ds;
  }
  // Out of steps while skimming the deck far away: what is left is lost in the haze.
  if (i == 120 && T > 0.03 && rd.y < 0.01) { col += T * shSky(vec3(rd.x, 0.012, rd.z)); if (t0 < 0.0) t0 = t; dSum += (t - t0) * T; dSq += (t - t0) * (t - t0) * T; wSum += T; T = 0.0; }
  float dm = 38000.0, sd = 1.0; if (wSum > 1e-4) { dSum /= wSum; dm = t0 + dSum; sd = sqrt(max(dSq / wSum - dSum * dSum, 0.0)); }
  float see = min(dm, 15000.0), vis = 0.0; for (int q = 0; q < 6; q++) vis += shCloudShadow(ro + rd * see * (float(q) + j) / 6.0) / 6.0;
  if (T < 0.031) { col /= 1.0 - T; T = 0.0; }
  oC = vec4(col, T); oD = vec4(sd, dm, vis, 1.0);
}`;

const RESOLVE = /* glsl */`
uniform sampler2D tC, tD, tHC, tHD; uniform mat4 uCamM, uPrev; uniform vec3 uMove; uniform vec2 uTan, uHalf, uQuar; uniform ivec2 uOff; uniform float uCut;
layout(location = 0) out vec4 oC; layout(location = 1) out vec4 oD;
vec4 cubic(sampler2D s, vec2 uv, vec2 n){
  vec2 p = uv * n, c = floor(p - 0.5) + 0.5, f = p - c, w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w = w1 + w2, a = (c - 1.0) / n, b = (c + w2 / w) / n, d = (c + 2.0) / n;
  vec4 r = texture(s, vec2(b.x, a.y)) * w.x * w0.y + texture(s, vec2(a.x, b.y)) * w0.x * w.y + texture(s, b) * w.x * w.y + texture(s, vec2(d.x, b.y)) * w3.x * w.y + texture(s, vec2(b.x, d.y)) * w.x * w3.y;
  return r / (w.x * w0.y + w0.x * w.y + w.x * w.y + w3.x * w.y + w.x * w3.y);
}
void main(){
  ivec2 hp = ivec2(gl_FragCoord.xy); vec2 qc = (vec2(hp - uOff)) * 0.5; ivec2 q0 = ivec2(floor(qc + 0.5)), hi = ivec2(uQuar) - 1; vec2 quv = (qc + 0.5) / uQuar;
  bool mine = all(equal(hp & 1, uOff)); vec4 lo = vec4(1e9), up = vec4(-1e9), m1 = vec4(0.0), m2 = vec4(0.0); vec4 near = vec4(0.0); float dmin = 1e9;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 p = clamp(q0 + ivec2(x, y), ivec2(0), hi); vec4 c = texelFetch(tC, p, 0), d = texelFetch(tD, p, 0); lo = min(lo, c); up = max(up, c); m1 += c; m2 += c * c; if (d.y < dmin) { dmin = d.y; near = d; } }
  m1 /= 9.0; vec4 sd = sqrt(max(m2 / 9.0 - m1 * m1, 0.0));
  vec4 cur = mine ? texelFetch(tC, q0, 0) : texture(tC, quv), cd = mine ? texelFetch(tD, q0, 0) : texture(tD, quv);
  vec2 ndc = (vec2(hp) + 0.5) / uHalf * 2.0 - 1.0; vec3 rd = normalize(mat3(uCamM) * vec3(ndc * uTan, -1.0));
  vec4 pc = uPrev * vec4(rd * cd.y + uMove, 1.0); vec2 uv = pc.xy / pc.w * 0.5 + 0.5;
  bool ok = uCut < 0.5 && pc.w > 0.0 && all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)));
  if (!ok) { oC = cur; oD = cd; return; }
  vec4 h = cubic(tHC, uv, uHalf), hd = texture(tHD, uv);
  float go = smoothstep(1.0, 9.0, length((uv - (vec2(hp) + 0.5) / uHalf) * uHalf)), gam = mix(2.4, 1.15, go); // tighter leash on history when the picture moves
  vec4 a = max(lo - 0.25 * (up - lo) - 0.01, m1 - gam * sd - 0.02), b = min(up + 0.25 * (up - lo) + 0.01, m1 + gam * sd + 0.02);
  vec4 hc = clamp(h, a, b); float off = length((h - hc).rgb) / (length(m1.rgb) + 0.1);
  float k = mine ? mix(0.22, 0.45, go) : mix(0.02, 0.30, go); k = mix(k, 0.6, clamp(off * 2.0, 0.0, 1.0));
  oC = max(mix(hc, cur, k), 0.0); oC.a = min(oC.a, 1.0); oD = mix(hd, cd, max(k, mine ? 0.5 : 0.1));
}`;

export class Clouds {
  constructor(noise, weather) {
    const cam = this.cam = { uCamM: val(new THREE.Matrix4()), uTan: val(new THREE.Vector2()), uHalf: val(new THREE.Vector2()), uOff: val(new THREE.Vector2()) };
    this.field = { ...WAKE_UNIFORMS, tMap: val(weather.map), tShape: val(noise.shape), tFine: val(noise.fine), uMean: val(noise.mean), uMeanF: val(noise.meanF) };
    this.q = rt(4, 4, { count: 2 }); this.h0 = rt(4, 4, { count: 2 }); this.h1 = rt(4, 4, { count: 2 });
    this.trace = new Pass(TRACE, { ...LIGHT_UNIFORMS, ...this.field, ...cam, uJit: val(0) });
    this.resolve = new Pass(RESOLVE, { ...cam, tC: val(this.q.textures[0]), tD: val(this.q.textures[1]), tHC: val(null), tHD: val(null), uPrev: val(new THREE.Matrix4()), uMove: val(new THREE.Vector3()), uQuar: val(new THREE.Vector2()), uCut: val(1) });
    this.vp = new THREE.Matrix4(); this.last = new THREE.Vector3(); this.tmp = new THREE.Matrix4(); this.frame = 0; this.cut = true;
  }
  resize(w, h) { const c = Math.ceil(w * SCALE / 2), d = Math.ceil(h * SCALE / 2), a = c * 2, b = d * 2; this.h0.setSize(a, b); this.h1.setSize(a, b); this.q.setSize(c, d); this.cam.uHalf.value.set(a, b); this.resolve.u.uQuar.value.set(c, d); this.cut = true; }
  reset() { this.cut = true; this.frame = 0; }
  render(r, camera) {
    const u = this.resolve.u, n = this.frame++, e = camera.projectionMatrixInverse.elements, o = [[0, 0], [1, 1], [1, 0], [0, 1]][n & 3];
    this.cam.uCamM.value.copy(camera.matrixWorld); this.cam.uTan.value.set(e[0], e[5]); this.cam.uOff.value.set(o[0], o[1]); this.trace.u.uJit.value = ((n >> 2) * 0.61803399) % 1;
    u.uCut.value = this.cut ? 1 : 0; u.uPrev.value.copy(this.vp); u.uMove.value.copy(camera.position).sub(this.last); this.cut = false;
    this.trace.run(r, this.q); u.tHC.value = this.h0.textures[0]; u.tHD.value = this.h0.textures[1]; this.resolve.run(r, this.h1); [this.h0, this.h1] = [this.h1, this.h0];
    // Previous view without its translation, so far-away coordinates stay precise.
    this.tmp.copy(camera.matrixWorldInverse); this.tmp.elements[12] = this.tmp.elements[13] = this.tmp.elements[14] = 0; this.vp.multiplyMatrices(camera.projectionMatrix, this.tmp); this.last.copy(camera.position);
  }
  get color() { return this.h0.textures[0]; } get depth() { return this.h0.textures[1]; }
}
