// Draws the clouds: a ray march at a third of the resolution, then a resolve that builds a sharper picture from many shifted frames.
// Every ray keeps two answers: the whole way (behind any object) and only as far as the nearest object. Objects therefore never leave
// holes, haloes or trails in the clouds: what is behind them is always known.
import * as THREE from 'three';
import { Pass, target } from './gpu.js';
import { GLSL_FIELD, FIELD_UNIFORMS, N1_SIZE, N2_SIZE } from './field.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from './lighting.js';
import { GLSL_VOLUME, SIGMA } from './light.js';
const TRACE = GLSL_LIGHT + GLSL_FIELD + GLSL_VOLUME + `
uniform sampler2D tDepth; uniform mat4 uInvVP; uniform vec3 uFwd; uniform vec2 uSize, uJit; uniform vec3 uNF; uniform float uFrame; uniform vec3 uCloudSky; uniform vec4 uWakeOn; uniform float uDebug;
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float eyeZ(vec2 uv){ float z = textureLod(tDepth, uv, 0.0).r; return z >= 1.0 ? 1e6 : uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)); }
float hg(float m, float g){ return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * m, 1.5); }
void main(){
  vec2 uv = (gl_FragCoord.xy + uJit) / uSize; vec4 fp = uInvVP * vec4(uv * 2.0 - 1.0, 1.0, 1.0); vec3 ro = uCamPos, rd = normalize(fp.xyz / fp.w - ro); float cosF = dot(rd, uFwd);
  // Nearest object here, or beside this ray if it just misses one.
  float zo = eyeZ(uv); if (zo > 9e5) { vec2 e = 1.0 / uSize; for (int i = 0; i < 8; i++) { float a = float(i) * 0.7853982; zo = min(zo, eyeZ(uv + vec2(cos(a), sin(a)) * e * 1.5)); } }
  float tObj = zo > 9e5 ? 1e9 : zo / cosF;
  float t = 0.0, tEnd = 42000.0; if (ro.y > YT) t = rd.y < -1e-4 ? (YT - ro.y) / rd.y : 1e9; if (rd.y > 1e-4) tEnd = min(tEnd, (YT - ro.y) / rd.y); if (rd.y < -1e-4) tEnd = min(tEnd, (-1400.0 - ro.y) / rd.y);
  float dith = ign(gl_FragCoord.xy + 5.588238 * uFrame), mu = dot(rd, uSunDir);
  // Sharp forward glow for thin edges, a broad one deeper in, a little straight back.
  float ph1 = 0.25 * (0.55 * min(hg(mu, 0.82), 14.0) + 0.30 * hg(mu, 0.45) + 0.15 * hg(mu, -0.25)), ph2 = 0.25 * (0.6 * hg(mu, 0.5) + 0.4 * hg(mu, -0.12)) * (1.0 + 0.9 * max(-mu, 0.0)), ph3 = 0.25 * (0.75 + 0.25 * hg(mu, 0.2));
  vec3 sunC = shSunColor() * vec3(1.0), hazeC = shHazeCol(rd);
  vec3 L = vec3(0), Lh = vec3(0), BL = vec3(0); float T = 1.0, BT = 1.0, Dw = 0.0, Ww = 0.0; bool cap = tObj > 9e8; float n = 0.0;
  t += dith * min(3.0 + 0.004 * t, 60.0);
  for (int i = 0; i < STEPS; i++) {
    if (t >= tEnd || T < 0.02) break; n += 1.0; float pix = t * uNF.z; float eps = max(pix * 1.3, 2.5) * (i > 60 ? 1.0 + float(i - 60) * 0.06 : 1.0);
    if (!cap && t >= tObj) { cap = true; BL = L + Lh; BT = T; }
    vec3 p = ro + rd * t; 
    if (p.y < YB - 60.0) {                                                       // under the deck: open air, with rain below the tall ones
      if (rd.y > 0.0) { t += max((YB - 60.0 - p.y) / rd.y * 0.5, 30.0); continue; }
      vec4 m = mapAt(p.xz, 2.0); float r = smoothstep(0.35, 1.0, m.a) * smoothstep(200.0, 700.0, m.r); float ds = r > 0.0 ? 90.0 : 260.0;
      if (r > 0.0) { float s = textureLod(uN1, vec3(p.x, p.y * 0.05, p.z) / 700.0, 1.0).a; float a = 1.0 - exp(-ds * 0.0022 * r * smoothstep(0.3, 0.8, s)); a *= smoothstep(-1380.0, -700.0, p.y); L += T * a * uCloudSky * vec3(0.40, 0.45, 0.50); Dw += T * a * t; Ww += T * a; T *= 1.0 - a; }
      t += ds * (0.7 + 0.6 * dith); continue; }
    vec4 m = mapAt(p.xz, max(0.0, log2(pix / 24.0))); vec4 wk = t < 3400.0 ? wakeAt(p.xz) : vec4(0); float amp = ampOf(m) * (1.0 + 0.55 * wk.y), up = max(wk.x, 0.0), over = p.y - (m.r + up) - 0.85 * amp;
    if (over > 0.0) { float S = m.b; vec2 wd = p.xz - uWakeOn.xy; if (dot(wd, wd) < uWakeOn.z * uWakeOn.z) S = max(S, 1.1); float k = S * length(rd.xz) - rd.y; t += clamp(k > 1e-4 ? over / k : 1e4, eps, 1450.0); continue; }
    float bd = baseD(p, m, wk.x); if (bd < -0.85 * amp) { t += max((-bd - 0.85 * amp) * 0.8, eps); continue; }
    vec4 nn = textureLod(uN1, n1p(p, wk), max(0.0, log2(pix / 9.0))); float dd = disp(nn, amp), d = bd + dd; float tear = wk.y, hard = m.a;
    float wisp = 26.0 + 30.0 * tear;
    if (d < -wisp) { t += max((-d - wisp) * 0.62, eps); continue; }
    // Fine lobes and frayed edges, only where the eye can resolve them.
    vec4 f = vec4(0.5); if (t < 5200.0 && d < 70.0) { f = textureLod(uN2, (p + vec3(wk.z, wk.x * 0.2, wk.w) * 0.8 + vec3(0.0, uTime * 0.7, 0.0)) / ${N2_SIZE.toFixed(1)}, max(0.0, log2(pix / 1.85))); float far = 1.0 - smoothstep(2600.0, 5200.0, t); d += far * (((f.r - 0.6) * 24.0 + (f.g - 0.6) * 13.0 + (f.b - 0.6) * 7.0) * mix(1.0, 1.5, tear) - tear * 20.0 * smoothstep(0.35, 0.65, f.a));
      if (t < 900.0) { vec4 g = textureLod(uN2, (p.zyx + vec3(uTime * 0.5, 0.0, 0.0)) / 27.0, max(0.0, log2(pix / 0.42))); d += (1.0 - smoothstep(350.0, 900.0, t)) * ((g.r - 0.6) * 6.5 + (g.g - 0.6) * 3.5 + (g.a - 0.5) * 5.0); } }
    float soft = mix(17.0, 11.0, hard) + 7.0 * tear + pix; soft += 45.0 * smoothstep(YB + 110.0, YB, p.y); float core = smoothstep(0.0, soft, d), w = smoothstep(-wisp, 6.0, d); w = w * w * smoothstep(0.42, 0.78, nn.a * 0.6 + f.a * 0.4) * mix(0.05, 0.10, tear);
    float den = max(core * (0.55 + 0.45 * smoothstep(0.0, 90.0, d)), w) * smoothstep(YB - 60.0, YB + 40.0, p.y);
    // Inside a cloud the eye sees thin and thick drifts pass by, not a flat grey.
    if (t < 420.0 && d > soft) { vec4 g = textureLod(uN2, (p + vec3(0.0, uTime * 0.8, 0.0)) / 74.0, 0.0); den *= mix(mix(0.10, 1.25, smoothstep(0.36, 0.66, g.a * 0.7 + g.r * 0.25)), 1.0, smoothstep(180.0, 420.0, t)); }
    float ds = max(clamp(abs(d) * 0.35, 5.0, 34.0), eps) * (0.7 + 0.6 * fract(dith + float(i) * 0.618034)); ds *= 1.0 + 1.6 * (1.0 - T); ds = min(ds, max(tEnd - t, 1.0));
    if (den < 0.002) { t += ds; continue; }
    vec4 v = lightAt(p); float tau = v.g, lit = 1.0;
    // The volume cannot see single lobes: one look towards the sun puts their shade back.
    if (t < 9000.0) { vec3 q = p + uSunDir * 24.0; vec4 m2 = mapAt(q.xz, max(0.0, log2(pix / 24.0))); float d2 = baseD(q, m2, wk.x) + disp(textureLod(uN1, n1p(q, wk), max(1.0, log2(pix / 9.0))), amp); lit = exp(-${(SIGMA * 0.75).toFixed(4)} * clamp(d2 + 4.0, 0.0, 34.0)); }
    float crease = mix(1.0, smoothstep(0.10, 0.62, nn.g * 0.38 + nn.b * 0.32 + f.r * 0.30), core);
    vec3 S = sunC * (ph1 * exp(-tau) * lit + 0.9 * ph2 * exp(-0.28 * tau) * mix(lit, 1.0, 0.25) + 0.42 * ph3 * v.b * mix(0.58, 1.04, crease) * mix(0.75, 1.08, lit));
    S += uCloudSky * mix(0.26, 1.0, v.a) * mix(0.70, 1.06, crease) * mix(0.66, 1.10, lit) * vec3(0.86, 0.98, 1.10) * 0.80;
    float sg = den * ${SIGMA}; vec3 ext = shHazeT(ro, rd, t);
    if (!cap && t + ds >= tObj) { float a = 1.0 - exp(-sg * (tObj - t)); BL = L + Lh + T * a * mix(hazeC, S, ext); BT = T * (1.0 - a); cap = true; }
    float a = 1.0 - exp(-sg * ds); L += T * a * S * ext; Lh += T * a * (1.0 - ext) * hazeC; Dw += T * a * t; Ww += T * a; T *= 1.0 - a; t += ds;
  }
  T = max(T - 0.03, 0.0) / 0.97; if (!cap) { BL = L + Lh; BT = T; }
  float D = Ww > 1e-3 ? Dw / Ww : min(tEnd, 40000.0);
  // Shafts: how much of the lit air along this ray is really in the sun.
  float vis = 0.0, sw = 0.0, far = min(mix(min(tEnd, 14000.0), D, 1.0 - T), rd.y < -0.004 ? clamp((ro.y + 60.0) / -rd.y, 60.0, 14000.0) : 14000.0); for (int i = 0; i < 10; i++) { float x = (float(i) + dith) / 10.0; vec3 p = ro + rd * far * x * x; float g = p.y > 1000.0 ? 1.0 : exp(-0.6 * lightAt(p).g), w = x * exp(-max(p.y, -200.0) / 420.0); vis += g * w; sw += w; } vis /= max(sw, 1e-4);
  float toSun = pow(max(mu, 0.0), 3.0); vec3 air = 1.0 - shHazeT(ro, rd, far); vec3 beam = air * sunC * (0.03 + 0.32 * toSun * hg(mu, 0.55) * 0.25) * (vis - 0.72) * smoothstep(-0.15, -0.01, rd.y);
  L += Lh * mix(1.0, 0.45 + 0.75 * vis, 0.8) + beam; L = max(L, vec3(0));
  if (uDebug > 0.5) { L = vec3(n / float(STEPS), n > 60.0, n > 90.0); T = 0.0; }
  o0 = vec4(L, T); o1 = vec4(BL, BT); o2 = vec4(D, min(tObj, 60000.0), 0.0, 1.0);
}`;
const RESOLVE = `uniform sampler2D tA, tB, tD, hA, hB; uniform vec2 uSize, uOut, uJit; uniform mat4 uInvVP, uPrevVP; uniform vec3 uCam; uniform float uReset, uCount;
vec4 cr(sampler2D t, vec2 uv, vec2 sz){ vec2 p = uv * sz, c = floor(p - 0.5) + 0.5, f = p - c, f2 = f * f, f3 = f2 * f; vec2 w0 = -0.5 * f3 + f2 - 0.5 * f, w1 = 1.5 * f3 - 2.5 * f2 + 1.0, w3 = 0.5 * f3 - 0.5 * f2, w2 = 1.0 - w0 - w1 - w3, w12 = w1 + w2, c0 = (c - 1.0) / sz, c12 = (c + w2 / w12) / sz, c3 = (c + 2.0) / sz;
  vec4 s = textureLod(t, vec2(c12.x, c0.y), 0.0) * w12.x * w0.y + textureLod(t, vec2(c0.x, c12.y), 0.0) * w0.x * w12.y + textureLod(t, c12, 0.0) * w12.x * w12.y + textureLod(t, vec2(c3.x, c12.y), 0.0) * w3.x * w12.y + textureLod(t, vec2(c12.x, c3.y), 0.0) * w12.x * w3.y;
  return s / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y); }
void main(){
  // Samples of this frame sit at (i + 0.5 + jitter); weigh them by distance to this pixel.
  vec2 p = vUv * uSize - uJit; ivec2 c = ivec2(floor(p)), mx = ivec2(uSize) - 1; vec4 s = vec4(0), m1 = vec4(0), m2 = vec4(0), lo = vec4(1e5), hi = vec4(-1e5), sb = vec4(0); float sw = 0.0, best = 0.0, D = 0.0, dw = 0.0, bw = 0.0; float tNear = 1e9;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 o = ivec2(x, y), q = clamp(c + o, ivec2(0), mx); vec2 e = vec2(c + o) + 0.5 - p; float d2 = dot(e, e), w = exp(-2.6 * d2); vec4 a = texelFetch(tA, q, 0);
    s += a * w; sw += w; best = max(best, exp(-5.0 * d2)); m1 += a; m2 += a * a; lo = min(lo, a); hi = max(hi, a);
    if (x == 0 || y == 0) { vec2 g = texelFetch(tD, q, 0).xy; float k = w * (1.05 - a.a); D += g.x * k; dw += k; tNear = min(tNear, g.y); } }
  s /= sw; D /= dw; m1 /= 9.0; vec4 sd = sqrt(max(m2 / 9.0 - m1 * m1, 0.0)); bool obj = tNear < 50000.0; sb = vec4(0, 0, 0, 1);
  if (obj) { sb = vec4(0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 o = ivec2(x, y), q = clamp(c + o, ivec2(0), mx); vec2 e = vec2(c + o) + 0.5 - p; float w = exp(-2.6 * dot(e, e)) * (texelFetch(tD, q, 0).y < 50000.0 ? 1.0 : 0.001); sb += texelFetch(tB, q, 0) * w; bw += w; } sb /= bw; }
  vec4 fp = uInvVP * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 rd = normalize(fp.xyz / fp.w - uCam); vec4 h = uPrevVP * vec4(uCam + rd * D, 1.0); vec2 hv = h.xy / h.w * 0.5 + 0.5;
  bool ok = uReset < 0.5 && h.w > 0.0 && all(greaterThan(hv, vec2(0))) && all(lessThan(hv, vec2(1)));
  if (!ok) { o0 = s; o1 = sb; return; }
  float mv = length((hv - vUv) * uOut); float gam = mix(1.6, 1.1, clamp(mv / 24.0, 0.0, 1.0)); vec4 a = clamp(cr(hA, hv, uOut), max(lo, m1 - gam * sd) , min(hi, m1 + gam * sd) );
  float k = max(mix(0.035, 0.16, best), 1.0 / (uCount + 1.0)); k = mix(k, max(k, 0.12), clamp(mv / 40.0, 0.0, 1.0)); o0 = mix(a, s, k);
  o1 = obj ? mix(clamp(textureLod(hB, hv, 0.0), sb - sb * 0.15 - 0.04, sb + sb * 0.15 + 0.04), sb, 0.14) : sb;
}`;
export class CloudView {
  constructor(r, vol, scale = 3, steps = 110) {
    this.r = r; this.scale = scale; this.frame = 0; this.count = 0; this.k = 0; this.reset = true; this.prevVP = new THREE.Matrix4();
    this.u = { ...LIGHT_UNIFORMS, ...FIELD_UNIFORMS, ...vol.uni, tDepth: { value: null }, uInvVP: { value: new THREE.Matrix4() }, uFwd: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector2() }, uJit: { value: new THREE.Vector2() }, uNF: { value: new THREE.Vector3() }, uFrame: { value: 0 }, uCloudSky: { value: new THREE.Vector3() }, uWakeOn: { value: new THREE.Vector4() }, uDebug: { value: 0 } };
    this.trace = new Pass(r, TRACE, this.u, { outs: 3, defines: { STEPS: steps } });
    this.ru = { tA: { value: null }, tB: { value: null }, tD: { value: null }, hA: { value: null }, hB: { value: null }, uSize: this.u.uSize, uOut: { value: new THREE.Vector2() }, uJit: this.u.uJit, uInvVP: this.u.uInvVP, uPrevVP: { value: this.prevVP }, uCam: LIGHT_UNIFORMS.uCamPos, uReset: { value: 1 }, uCount: { value: 0 } };
    this.resolve = new Pass(r, RESOLVE, this.ru, { outs: 2 });
    this.low = target(4, 4, { count: 3, filter: THREE.NearestFilter }); this.hist = [0, 1].map(() => target(4, 4, { count: 2 }));
  }
  resize(w, h, out = 0.7) { const a = Math.ceil(w / this.scale), b = Math.ceil(h / this.scale); this.low.setSize(a, b); this.u.uSize.value.set(a, b); const x = Math.round(w * out), y = Math.round(h * out); this.ru.uOut.value.set(x, y); for (const t of this.hist) t.setSize(x, y); this.reset = true; }
  get A() { return this.hist[this.k].textures[0]; } get B() { return this.hist[this.k].textures[1]; }
  draw(camera, vp, inv, depth) {
    const u = this.u, f = this.frame % 16 + 1, hal = (i, b) => { let x = 0, q = 1 / b; while (i > 0) { x += (i % b) * q; i = Math.floor(i / b); q /= b; } return x; };
    if (this.reset) { this.count = 0; this.frame = 0; }
    u.uFrame.value = this.frame % 64; u.uJit.value.set(hal(f, 2) - 0.5, hal(f, 3) - 0.5); u.uInvVP.value.copy(inv); camera.getWorldDirection(u.uFwd.value); u.tDepth.value = depth;
    u.uNF.value.set(camera.near, camera.far, 2 * Math.tan(camera.fov * Math.PI / 360) / u.uSize.value.y);
    this.trace.draw(this.low); const R = this.ru, t = this.low.textures; R.tA.value = t[0]; R.tB.value = t[1]; R.tD.value = t[2]; const h = this.hist[this.k].textures; R.hA.value = h[0]; R.hB.value = h[1]; R.uReset.value = this.reset ? 1 : 0; R.uCount.value = this.count;
    this.k ^= 1; this.resolve.draw(this.hist[this.k]); this.prevVP.copy(vp); this.reset = false; this.frame++; this.count++;
  }
}
