// The hide: one skinned surface with its relief in the mesh, and a wet, scarred, overgrown material on it.
import * as THREE from 'three';
import { GLSL_WARP, L, EYE, crowd, warpU, unwarpU, sectionRadius } from './shape.js';
import { CU, LIT_UNIFORMS, GLSL_ATTACH, GLSL_LIT } from './common.js';

export const S = 1200, T = 224, CH = 40; const W = T + 1;
// Window of close detail round an eye. It starts and ends on every fourth line of the body mesh, so it fits the hole at each level of detail.
export const EYE_WIN = side => { const h = 30 / sectionRadius(EYE.a, EYE.theta), t = side * EYE.theta, A = a => unwarpU(Math.round(warpU(a / L) * S / 4) * 4 / S) * L, H = x => (Math.round((x / (Math.PI * 2) + 0.5) * T / 4) * 4 / T - 0.5) * Math.PI * 2; return [A(EYE.a - 32), H(t - h), A(EYE.a + 38), H(t + h)]; };

export const HIDE_VERT = GLSL_ATTACH + /* glsl */`
varying vec3 vW, vT, vUp, vQ; varying vec4 vS;
void main() {
  float s = position.x, th = position.y, R = position.z; SpineFrame f = shSpine(s); vec3 r = f.up * cos(th) + f.right * sin(th);
  vec3 K = (shSpineRow(max(s - 0.008, 0.0), 1).xyz - shSpineRow(min(s + 0.008, 1.0), 1).xyz) / (0.016 * ${L.toFixed(1)}); // bend, pointing to its inside
  vW = f.pos + r * R * f.scale; vT = f.tan; vUp = f.up; vQ = vec3(s * ${L.toFixed(1)}, R * cos(th), R * sin(th)); vS = vec4(s, th, R, dot(r, K) * R - (f.stretch - 1.0));
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const FRAG = GLSL_LIT + GLSL_WARP + /* glsl */`
varying vec3 vW, vT, vUp, vQ; varying vec4 vS;
uniform sampler2D tNrm, tMask, tMore, tHide, tSkin, tWater, tMoss; uniform vec4 uRect; uniform float uWin, uHeart; uniform highp sampler2D uExtra;
float dryAt(float s) { float f = s * 127.0; int i = int(f); return mix(texelFetch(uExtra, ivec2(i, 0), 0).w, texelFetch(uExtra, ivec2(min(i + 1, 127), 0), 0).w, fract(f)); }
// Repeating detail laid on from the side, from above and from the front of the resting body, so nothing stretches or seams.
vec4 tri(sampler2D t, vec3 q, vec3 w, float inv, vec3 A, vec3 X, vec3 Y, inout vec3 G, float amt) {
  vec4 r = vec4(0.0), c; vec2 dx, dy; vec3 qx = dFdx(q) * inv, qy = dFdy(q) * inv; q *= inv;
  if (w.x > 0.03) { c = textureGrad(t, q.xy, qx.xy, qy.xy); r += c * w.x; c.xy = c.xy * 2.0 - 1.0; G += amt * w.x * (A * c.x + Y * c.y); }
  if (w.y > 0.03) { c = textureGrad(t, q.xz + 0.37, qx.xz, qy.xz); r += c * w.y; c.xy = c.xy * 2.0 - 1.0; G += amt * w.y * (A * c.x + X * c.y); }
  if (w.z > 0.03) { c = textureGrad(t, q.zy + 0.71, qx.zy, qy.zy); r += c * w.z; c.xy = c.xy * 2.0 - 1.0; G += amt * w.z * (X * c.x + Y * c.y); }
  return r;
}
void main() {
  float s = vS.x, th = vS.y, a = vQ.x; vec2 uv = uWin > 0.5 ? (vec2(a, th) - uRect.xy) / (uRect.zw - uRect.xy) : vec2(shWarpU(s), th / 6.28318531 + 0.5);
  vec3 T = normalize(vT), Y = normalize(vUp - T * dot(vUp, T)), X = cross(T, Y), A = -T, rad = Y * cos(th) + X * sin(th), aro = X * cos(th) - Y * sin(th), V = uCamPos - vW; float dist = length(V); V /= dist;
  vec4 nm = texture(tNrm, uv), m = texture(tMask, uv), e = texture(tMore, uv); float squeeze = clamp(vS.w * 4.0, -0.7, 1.0), flat0 = length(nm.xy);
  nm.xy *= 1.0 + 0.5 * squeeze; vec3 N = normalize(T * nm.x + aro * nm.y + rad * sqrt(max(0.03, 1.0 - min(dot(nm.xy, nm.xy), 0.97)))), N0 = N; float ao = nm.w;
  vec3 w = abs(vec3(dot(N, X), dot(N, Y), dot(N, T))); w = pow(w, vec3(5.0)); w /= w.x + w.y + w.z;
  float fA = 1.0 - smoothstep(350.0, 1300.0, dist), fB = 1.0 - smoothstep(30.0, 130.0, dist), moss = m.y, enc = m.w, wound = m.z, scar = m.x, soft = (1.0 - 0.85 * moss) * (1.0 - 0.5 * enc);
  vec3 G = vec3(0.0), Gm = vec3(0.0); vec4 d1 = tri(tHide, vQ, w, 1.0 / 36.0, A, X, Y, G, fA * soft * (1.0 + 1.3 * squeeze) * (1.0 - 0.55 * scar)), d0 = texture(tHide, vec2(a, vQ.y + vQ.z * 0.7) / 211.0), d2 = vec4(0.5);
  G += (A * (d0.x * 2.0 - 1.0) + aro * (d0.y * 2.0 - 1.0)) * 0.35 * soft;
  if (fB > 0.01) d2 = tri(tSkin, vQ, w, 1.0 / 5.0, A, X, Y, G, fB * soft * 0.9);
  vec4 ms = vec4(0.5); if (moss > 0.02) ms = tri(tMoss, vQ, w, 1.0 / 5.5, A, X, Y, Gm, 0.62 * (1.0 - smoothstep(200.0, 700.0, dist)));
  G += Gm * smoothstep(0.1, 0.6, moss); N = normalize(N - (G - N * dot(G, N)));
  float nv = max(dot(N, V), 0.0), belly = smoothstep(1.75, 2.45, abs(th)) * smoothstep(1500.0, 1000.0, a), crease = d1.w * fA, var = d0.z, var2 = texture(tHide, vec2(a, vQ.y - vQ.z) / 640.0 + 0.3).z;
  // ---- colour of the skin itself ----
  vec3 alb = mix(vec3(0.007, 0.0125, 0.023), vec3(0.023, 0.041, 0.067), clamp(0.10 + 0.95 * var * var2 * 1.7 + 0.25 * (d1.z - 0.5), 0.0, 1.0));
  { float pale = belly * smoothstep(0.30, 0.55, 0.5 * var2 + 0.35 * d0.w + 0.45 * var) * (1.0 - 0.9 * e.w); alb = mix(alb, vec3(0.100, 0.114, 0.132) * (0.65 + 0.6 * d1.z), pale * 0.85); } alb *= 1.0 + 0.7 * smoothstep(0.62, 0.8, var2 * 0.5 + d1.z * 0.5) ; alb = mix(alb, alb * vec3(1.1, 0.88, 0.72), 0.22 * smoothstep(0.35, 0.7, var2) * (1.0 - belly));
  alb *= mix(1.0, 0.58, crease); alb = mix(alb, vec3(0.020, 0.022, 0.014), 0.55 * smoothstep(0.75, 0.35, ao) * (1.0 - wound)); alb = mix(alb, vec3(0.055, 0.032, 0.028), 0.45 * e.w);
  alb = mix(alb, vec3(0.135, 0.140, 0.150) * (0.75 + 0.5 * d1.z), clamp(scar * (0.85 + 0.3 * d1.z) , 0.0, 1.0) * 0.72);
  { float lum = smoothstep(0.42, 0.75, d1.z * 0.55 + ao * 0.45) * smoothstep(0.55, 0.95, enc); alb = mix(alb, mix(vec3(0.026, 0.022, 0.018), vec3(0.140, 0.125, 0.102), lum) * (0.6 + 0.7 * d2.z), enc * 0.8); }
  vec3 mc = mix(vec3(0.010, 0.018, 0.005), vec3(0.030, 0.038, 0.010), ms.z); mc = mix(mc, vec3(0.050, 0.034, 0.016), smoothstep(0.52, 0.78, var2 * 0.45 + d0.z * 0.55) * 0.8); mc *= mix(1.0, 0.42, ms.w); alb = mix(alb, mc, smoothstep(0.08, 0.55, moss + 0.35 * (ms.z - 0.5)));
  alb = mix(alb, vec3(0.020, 0.010, 0.010), e.x * 0.85); alb = mix(alb, vec3(0.075, 0.032, 0.028), 0.55 * e.z); alb = mix(alb, vec3(0.028, 0.008, 0.007) * (0.4 + 1.2 * d1.z), wound * 0.95); alb = mix(alb, vec3(0.115, 0.095, 0.070) * (0.4 + 0.8 * d1.z) * mix(1.0, 0.5, crease), e.y * 0.9);
  // ---- water: a broken film everywhere, running sheets for some seconds after it leaves the clouds ----
  float age = dryAt(s), fresh = exp(-age / 7.0) * step(age, 90.0), up0 = clamp(1.0 - moss * 1.2, 0.0, 1.0) * (1.0 - 0.6 * enc), slope = clamp(1.0 - abs(rad.y), 0.0, 1.0); vec3 g = -vec3(dot(vec3(0, 1, 0), A), dot(vec3(0, 1, 0), Y), dot(vec3(0, 1, 0), X));
  float run = 0.0, lace = 0.0; { float hang = sign(g.y) * max(abs(g.y), 0.30), k = clamp(g.x / hang, -1.6, 1.6); vec2 f1 = vec2(a - vQ.y * k, vQ.y * -sign(g.y) * 0.55) / 24.0; float t = uTime * 0.36; vec4 q1 = texture(tWater, f1 + vec2(0.0, -t)), q2 = texture(tWater, f1 * 2.7 + vec2(0.4, -t * 1.9)), q3 = texture(tWater, vec2(f1.x * 0.31 + 0.11, f1.y * 0.23 - t * 0.31)); 
    run = max(q1.x, q2.x * 0.8) * (0.35 + 0.65 * smoothstep(0.2, 0.6, q3.z)); lace = (q1.y * 0.6 + q2.y * 0.5) * smoothstep(0.30, 0.62, q3.x * 0.5 + q3.z * 0.5) ; }
  float film = up0 * smoothstep(0.50, 0.56, 0.40 * d0.z + 0.35 * var2 + 0.25 * d1.z + 0.22 * fresh + 0.26 * run * (0.3 + fresh)) * (1.0 - 0.7 * wound), white = clamp(up0 * lace * fresh * 0.42 * smoothstep(0.12, 0.6, slope) * smoothstep(0.35, 0.8, run), 0.0, 0.3);
  alb *= mix(1.0, 0.72, film * (1.0 - moss)); alb = mix(alb, vec3(0.62, 0.66, 0.70), white);
  vec3 Nf = normalize(mix(N0, N, 0.42) + (aro * (run - 0.3) * 0.10 + A * (d2.x - 0.5) * 0.06));
  // ---- light ----
  vec3 Lp = vec3(dot(uSunDir, A), dot(uSunDir, aro), dot(uSunDir, rad)); float relief = 1.0;
  float h0 = mix(nm.z, texture(tNrm, uv, 1.6).z, 0.85); if (Lp.z > -0.3) for (int i = 0; i < 4; i++) { float t = i == 0 ? 1.6 : i == 1 ? 4.0 : i == 2 ? 9.0 : 20.0; vec2 du = uWin > 0.5 ? vec2(Lp.x * t, Lp.y * t / vS.z) / (uRect.zw - uRect.xy) : vec2(Lp.x * t / (${L.toFixed(1)} * mix(0.45, 1.55, uv.x)), Lp.y * t / (vS.z * 6.2832)); float hh = texture(tNrm, uv + du, 1.3 + 0.5 * float(i)).z - h0 - max(Lp.z, 0.02) * t - Lp.y * Lp.y * t * t / (2.0 * vS.z); relief *= 1.0 - 0.92 * smoothstep(0.0, 0.22 * t + 0.5, hh); }
  float sun = shCloudShadow(vW) * selfShadow(vW, N0) * relief, nl = dot(N, uSunDir), wrap = max(0.0, (nl + 0.22) / 1.22); vec3 S = shSunColor() * sun, amb = shAmbient(N) * ao;
  vec3 dif = mix(vec3(max(nl, 0.0)), vec3(wrap, max(nl, 0.0), max(nl, 0.0)), 0.5 * (1.0 - moss)); // red travels a little way under the skin
  vec3 col = alb * (S * dif + amb);
  col += alb * vec3(1.9, 0.62, 0.30) * S * pow(max(dot(-V, uSunDir), 0.0), 3.0) * pow(1.0 - nv, 2.5) * 0.8; // thin edges against the sun
  if (moss > 0.02) col += moss * mc * S * (0.9 * pow(max(dot(-V, uSunDir), 0.0), 4.0) + 0.5 * pow(1.0 - nv, 3.0) * wrap); // lit fuzz
  float rough = clamp(0.40 + 0.18 * (d1.z - 0.5) - 0.10 * scar + 0.40 * moss + 0.28 * enc + 0.12 * smoothstep(0.02, 0.3, flat0 * (1.0 - fA)), 0.25, 1.0), hz = smoothstep(0.2, 0.9, ao);
  vec3 Rr = reflect(-V, N), Rf = reflect(-V, Nf); float nvf = max(dot(Nf, V), 0.0), open = smoothstep(-0.35, 0.15, dot(Rf, rad));
  col += S * sunSpec(N, V, uSunDir, rough, 0.035) * (1.0 - film) + mix(shSky(normalize(Rr + N * 0.35)), shAmbient(Rr), 0.35) * fres(nv, 0.045, rough * 0.55) * hz * (1.0 - 0.85 * moss) * (1.0 - 0.6 * enc) * (1.0 - film);
  if (film > 0.01) { float fr = 0.13 + 0.10 * d2.z + 0.16 * (1.0 - fA); col += film * (S * sunSpec(Nf, V, uSunDir, fr, 0.02) + shSky(Rf) * fres(nvf, 0.02, 0.12) * hz * open); }
  // a slow heart, seen only through the old wounds
  col += vec3(1.0, 0.13, 0.03) * uHeart * wound * (1.0 - e.y) * smoothstep(-2.0, -8.0, nm.z) * (0.4 + 0.6 * d1.z) * 0.10; col += vec3(1.0, 0.16, 0.05) * uHeart * e.z * wound * 0.02;
  gl_FragColor = vec4(shAtmosphere(max(col, 0.0), vW), 1.0);
}`;
export const hideMaterial = (maps, rect = null) => new THREE.ShaderMaterial({ uniforms: { ...LIT_UNIFORMS, tNrm: { value: maps.nrm }, tMask: { value: maps.mask }, tMore: { value: maps.extra }, tHide: CU.tHide, tSkin: CU.tSkin, tWater: CU.tWater, tMoss: CU.tMoss, uHeart: CU.uHeart, uRect: { value: new THREE.Vector4(...(rect || [0, 0, 1, 1])) }, uWin: { value: rect ? 1 : 0 } }, vertexShader: HIDE_VERT, fragmentShader: FRAG });

// The body in lengthwise pieces. Each piece keeps full detail on its two end rings, so pieces at different detail always meet.
export function buildBody(grid, maps, group) {
  // Along the rim of the eye windows three points in four lie on a straight line, so the rim is the same at every level of detail.
  for (const q of [EYE_WIN(1), EYE_WIN(-1)]) { const I = a => Math.round(warpU(a / L) * S), J = t => Math.round((t / (Math.PI * 2) + 0.5) * T), row = (S + 1) * 4, ease = (k, d) => { for (let n = 1; n < 4; n++) grid[k + n * d] = grid[k] + (grid[k + 4 * d] - grid[k]) * n / 4; };
    for (const i of [I(q[0]), I(q[2])]) for (let j = J(q[1]); j < J(q[3]); j += 4) ease(j * row + i * 4, row); for (const j of [J(q[1]), J(q[3])]) for (let i = I(q[0]); i < I(q[2]); i += 4) ease(j * row + i * 4, 4); }
  const pos = new Float32Array((S + 1) * W * 3), rad = new Float32Array((S + 1) * W);
  for (let i = 0; i <= S; i++) { const s = unwarpU(i / S); for (let j = 0; j <= T; j++) { const k = i * W + j, R = grid[((j === T ? 0 : j) * (S + 1) + i) * 4]; pos[k * 3] = s; pos[k * 3 + 1] = (j / T) * Math.PI * 2 - Math.PI; pos[k * 3 + 2] = rad[k] = R; } }
  const attr = new THREE.BufferAttribute(pos, 3), mat = hideMaterial(maps), chunks = [], win = [EYE_WIN(1), EYE_WIN(-1)], hole = (i, j, k) => { const a = unwarpU((i + k / 2) / S) * L, t = ((j + k / 2) / T) * Math.PI * 2 - Math.PI; return win.some(q => a > q[0] && a < q[2] && t > q[1] && t < q[3]); };
  const all = [];
  for (let c = 0; c < S; c += CH) {
    const idx = [], ranges = [];
    for (const k of [1, 2, 4]) {
      const start = idx.length; for (let i = c; i < c + CH; i += k) for (let j = 0; j < T; j += k) {
        if (hole(i, j, k)) continue; const a = i * W + j, b = (i + k) * W + j, h = k >> 1, top = k > 1 && i === c, bot = k > 1 && i + k === c + CH;
        if (!top && !bot) { idx.push(a, b, a + k, b, b + k, a + k); continue; }
        if (top) { for (let q = 0; q < k; q++) idx.push(a + q, q < h ? b : b + k, a + q + 1); idx.push(a + h, b, b + k); } else { for (let q = 0; q < k; q++) idx.push(b + q, b + q + 1, q < h ? a : a + k); idx.push(b + h, a + k, a); }
      }
      ranges.push([start, idx.length - start]);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', attr); g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); g.userData = { s0: unwarpU(c / S), s1: unwarpU((c + CH) / S), ranges };
    const mesh = new THREE.Mesh(g, mat); mesh.onBeforeRender = (r, sc, cam) => { const b = g.boundingSphere, d = Math.max(0, b.center.distanceTo(cam.position) - b.radius), q = ranges[d < 110 ? 0 : d < 520 ? 1 : 2]; g.setDrawRange(q[0], q[1]); };
    group.add(mesh); chunks.push(mesh);
  }
  // a light copy for the shadow map
  const lo = []; for (let i = 0; i < S; i += 6) for (let j = 0; j < T; j += 4) { const a = i * W + j, b = (i + 6) * W + j; lo.push(a, b, a + 4, b, b + 4, a + 4); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', attr); sg.setIndex(lo);
  return { chunks, rad, shadowGeometry: sg, material: mat };
}
export function eyePatch(grid, w, h, rect, maps) {
  const pos = new Float32Array(w * h * 3), idx = [], ring = (i, n) => crowd(Math.min(Math.max((i - 1) / (n - 3), 0), 1)); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = j * w + i; pos[k * 3] = (rect[0] + (rect[2] - rect[0]) * ring(i, w)) / L; pos[k * 3 + 1] = rect[1] + (rect[3] - rect[1]) * ring(j, h); pos[k * 3 + 2] = grid[k * 4]; if (i < w - 1 && j < h - 1) idx.push(k, k + 1, k + w, k + 1, k + w + 1, k + w); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const hi = idx.length, next = (i, n) => i === 0 || i === n - 2 ? 1 : Math.min(3, n - 2 - i); for (let j = 0; j < h - 1; j += next(j, h)) for (let i = 0; i < w - 1; i += next(i, w)) { const k = j * w + i, x = next(i, w), y = next(j, h) * w; idx.push(k, k + x, k + y, k + x, k + x + y, k + y); }
  g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 40); const m = new THREE.Mesh(g, hideMaterial(maps, rect)); m.onBeforeRender = (r, sc, cam) => { const c = g.boundingSphere.center, e = cam.position, n = m.userData.out, far = c.distanceTo(e) > 450 || (n && (e.x - c.x) * n.x + (e.y - c.y) * n.y + (e.z - c.z) * n.z < 0); g.setDrawRange(far ? hi : 0, far ? idx.length - hi : hi); }; return m;
}
// Smooth radius lookup from the same numbers the mesh was made of.
export function radiusFrom(rad) { return (s, th) => { const u = Math.min(Math.max(warpU(s) * S, 0), S - 1e-6), v = ((th / (Math.PI * 2) + 0.5) % 1 + 1) % 1 * T, i = Math.floor(u), j = Math.floor(v), x = u - i, y = v - j, k = i * W + j; return (rad[k] * (1 - y) + rad[k + 1] * y) * (1 - x) + (rad[k + W] * (1 - y) + rad[k + W + 1] * y) * x; }; }
