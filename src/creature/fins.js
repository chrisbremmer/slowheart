// Fins, tail flukes and the ribbon down the back. A fleshy arm grows out of the hide and thins into a wet sheet held by
// soft fingers; sun from behind goes through it, deep red where it is thick and amber at the thin edge.
import * as THREE from 'three';
import { L, RING, rng } from './shape.js';
import { FINS, FIN_NODES } from './motion.js';
import { BASE_UNIFORMS, LIT_UNIFORMS, GLSL_ATTACH, GLSL_LIT, GLSL_SKIN, CU } from './common.js';
import { HIDE_SHADE, hideUniforms, hideDefines } from './hide.js';

// By kind (0 pectoral, 1 pelvic, 2 fluke). UB: how much of the length is shoulder. The shoulder starts on the hide as an
// oval RING.
const UB = [0.15, 0.17, 0.17];
const phi = v => Math.PI * Math.pow(v, 0.55), vec = (a, k) => `vec3(${a.map(x => (k === undefined ? x : x[k]).toFixed(5)).join(', ')})`;
const REF = [54, 54, 84, 84], LEN = [232, 232, 160, 160];  // metres that one row of the membrane map stands for
const RIB = [180, 40];

const GLSL_FIN = GLSL_ATTACH + /* glsl */`
uniform float uTimeV;
attribute vec4 aFin; // first data row, kind, side, length
attribute vec4 aSkin; // hide radius on the ring here and its slope along v, membrane map uv
varying vec3 vW, vN, vC, vD; varying vec4 vF; varying vec4 vUv; // vF: metres of flesh, shoulder 0..1, v, seconds dry.  vUv: membrane map, hide pattern in metres
float hs(float x) { return fract(sin(x * 91.17) * 4375.5); }
float bump(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hs(i), hs(i + 1.0), f); }
float pick(vec3 a) { return aFin.y < 0.5 ? a.x : aFin.y < 1.5 ? a.y : a.z; }
void outline(float u, out float lead, out float chord, out float thick) {
  float z = aFin.z * 1.7 + aFin.y;
  if (aFin.y < 0.5) { chord = 60.0 * pow(max(0.0, 1.0 - pow(u, 2.3)), 0.72) * (0.64 + 0.46 * smoothstep(0.0, 0.42, u)) * (0.95 + 0.10 * bump(u * 4.0 + z)) + 0.6;
    lead = chord * 0.30 + 6.0 * sin(u * 3.0) + 5.2 * (bump(u * 13.0 + z) - 0.4) * smoothstep(0.16, 0.36, u) * (1.0 - u * 0.6) + 1.1 * bump(u * 41.0 + z) * smoothstep(0.2, 0.4, u) * (1.0 - u); thick = mix(13.0, 1.6, pow(u, 0.85)); }
  else if (aFin.y < 1.5) { chord = 36.0 * pow(max(0.0, 1.0 - pow(u, 2.0)), 0.75) * (0.7 + 0.4 * smoothstep(0.0, 0.3, u)) + 0.3; lead = chord * 0.28 + 0.8 * bump(u * 14.0 + z); thick = mix(5.5, 0.5, pow(u, 0.7)); }
  else { chord = 96.0 * pow(max(0.0, 1.0 - pow(u, 1.55)), 0.86) * (0.90 + 0.14 * smoothstep(0.05, 0.30, u)) + 0.5; lead = chord * mix(0.52, 0.40, smoothstep(0.0, 0.40, u)) + 6.0 * sin(u * 3.14159) + 0.9 * bump(u * 17.0 + z) * (1.0 - u); thick = mix(10.5, 0.6, pow(u, 0.6)); }
}
float flesh(float u, float v, float thick) { return thick * mix(5.0, 2.5, smoothstep(0.42, 0.08, u)) * sqrt(max(v, 0.0)) * pow(1.0 - v, mix(5.0, 2.7, smoothstep(0.42, 0.08, u))); }
vec3 section(float u, float v, float side, out vec3 D, out vec3 N) {
  int row = int(aFin.x); float e = 0.02; vec3 p = exRow(u, row, ${FIN_NODES}).xyz; D = normalize(exRow(min(u + e, 1.0), row, ${FIN_NODES}).xyz - exRow(max(u - e, 0.0), row, ${FIN_NODES}).xyz);
  vec3 C = exRow(u, row + 1, ${FIN_NODES}).xyz; C = normalize(C - D * dot(C, D)); N = cross(D, C) * -aFin.z; float lead, chord, thick; outline(u, lead, chord, thick);
  float t = uTimeV, wave = sin(u * 8.0 - t * 1.5 + v * 2.2 + aFin.z) * 0.050 + sin(u * 21.0 - t * 2.3 + v * 3.0) * 0.014 * v + 0.035 * (bump(u * 6.0 + v * 1.3 + 3.0) - 0.5), cam = -0.12 * v * v + 0.05 * sin(v * 3.14159);
  return p + C * (v * chord - lead) + N * (side * 0.5 * flesh(u, v, thick) + chord * (cam + wave * v * v));
}
// q from -1 (on the hide) over 0 (end of the shoulder) to 1 (tip). The shoulder leaves the hide flat and turns into the arm.
vec3 finPoint(float q, float v, float side) {
  float ub = pick(${vec(UB)}); vec3 D, N, P = section(ub + max(q, 0.0) * (1.0 - ub), v, side, D, N); if (q >= 0.0) return P;
  float t = q + 1.0, ph = 3.14159265 * pow(v, 0.55), v0 = position.y, R = aSkin.x + aSkin.y * (v - v0), sn = sin(ph), k = int(aFin.y) == 2 ? 0.0 : 1.0;
  float s = pick(${vec(FINS.map(f => f.s))}) + (pick(${vec(RING, 1)}) - pick(${vec(RING, 0)}) * cos(ph)) / ${L.toFixed(1)}, th = aFin.z * (pick(${vec(FINS.map(f => f.theta))}) - side * pick(${vec(RING, 2)}) * sn * (side > 0.0 ? 1.0 : pick(vec3(0.62, 0.8, 1.0))));
  SpineFrame f = shSpine(s); vec3 r = f.up * cos(th) + f.right * sin(th), P0 = f.pos + r * R * f.scale, d = P - P0; float m = length(d); vec3 T0 = d - r * dot(d, r); T0 *= 0.9 * m / max(length(T0), 0.35 * m);
  vec3 T1 = D * m * 0.9; float t2 = t * t, t3 = t2 * t; P = (2.0 * t3 - 3.0 * t2 + 1.0) * P0 + (t3 - 2.0 * t2 + t) * T0 + (3.0 * t2 - 2.0 * t3) * P + (t3 - t2) * T1;
  float hump = sin(3.14159 * t); hump *= hump; P += k * r * sn * (hump * (1.3 + 1.5 * cos(ph * 5.0 + side * 0.8)) * thickScale()); // strands of muscle
  return P;
}`.replace('vec3 section(', 'float thickScale() { return aFin.y < 0.5 ? 1.0 : 0.4; }\nvec3 section(');
const FIN_VERT = GLSL_FIN + /* glsl */`
#ifdef LIMB
varying vec3 vT, vUp, vQ; varying vec4 vS; varying float vLift;
#endif
void main() {
  float q = position.x, v = position.y, sd = position.z, e = 0.012, ub = pick(${vec(UB)}), u = ub + max(q, 0.0) * (1.0 - ub); vW = finPoint(q, v, sd);
  vec3 a = finPoint(min(q + e * 1.6, 1.0), v, sd) - finPoint(max(q - e * 1.6, -1.0), v, sd), b = finPoint(q, min(v + e, 1.0), sd) - finPoint(q, max(v - e, 0.0), sd);
  vN = normalize(cross(a, b)) * -aFin.z * sd; vC = normalize(b); vD = normalize(a); float l, ch, th; outline(u, l, ch, th); float k = clamp(-q, 0.0, 1.0); k *= mix(1.0, k * k, smoothstep(0.35, 0.85, v)); // the web stays thin until it meets the hide
  vF = vec4(mix(flesh(u, v, th) + 1.6 * th * smoothstep(0.13, 0.0, v) + pick(vec3(0.0, 0.0, 5.0)) * smoothstep(0.30, 0.10, u) * smoothstep(0.0, 0.3, v), 12.0, k), k, v, exRow(u, int(aFin.x) + 1, ${FIN_NODES}).w); vUv = vec4(aSkin.zw, pick(${vec(FINS.map(f => f.s * L))}) + v * ch - l, sd * (ub + q * (q < 0.0 ? ub : 1.0 - ub)) * aFin.w); vUv.z += 0.8 * th * sqrt(min(v * 9.0, 1.0));
#ifdef LIMB
  { // where on the resting body this piece of shoulder lies, so the hide's own maps run on over it
    float ph = 3.14159265 * pow(v, 0.55), s = pick(${vec(FINS.map(f => f.s))}) + (pick(${vec(RING, 1)}) - pick(${vec(RING, 0)}) * cos(ph)) / ${L.toFixed(1)}, t0 = aFin.z * (pick(${vec(FINS.map(f => f.theta))}) - sd * pick(${vec(RING, 2)}) * sin(ph) * (sd > 0.0 ? 1.0 : pick(vec3(0.62, 0.8, 1.0))));
    SpineFrame f = shSpine(s); vec3 p = (vW - f.pos) / f.scale, K = (shSpineRow(max(s - 0.008, 0.0), 1).xyz - shSpineRow(min(s + 0.008, 1.0), 1).xyz) / (0.016 * ${L.toFixed(1)}); float x = dot(p, f.right), y = dot(p, f.up), t1 = atan(x, y); t1 = t0 + mod(t1 - t0 + 9.42477796, 6.28318531) - 3.14159265;
    float s1 = s - dot(p, f.tan) / ${L.toFixed(1)}, R = length(vec2(x, y)); vT = f.tan; vUp = f.up; vQ = vec3(s1 * ${L.toFixed(1)}, y, x); vS = vec4(s1, t1, R, dot(f.up * cos(t1) + f.right * sin(t1), K) * R - (f.stretch - 1.0)); vLift = R - aSkin.x - aSkin.y * (v - position.y);
  }
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
// ribbon: position = (s, height 0..1, angle round the body), aR = radius of the body under it and full height there
const RIB_VERT = GLSL_ATTACH + /* glsl */`
attribute vec2 aR; varying vec3 vW, vN, vC, vD; varying vec4 vF, vUv;
vec3 rib(float s, float h, float R, float H, out vec3 D) { SpineFrame f = shSpine(s); vec3 a = normalize(exRow(s, 0, 128).xyz), b = normalize(exRow(s, 1, 128).xyz); float c0 = cos(position.z), s0 = sin(position.z); vec3 U1 = f.up * c0 + f.right * s0, R1 = f.right * c0 - f.up * s0; a = f.tan * dot(a, f.tan) + U1 * dot(a, f.up) + R1 * dot(a, f.right); b = f.tan * dot(b, f.tan) + U1 * dot(b, f.up) + R1 * dot(b, f.right); D = f.tan; return f.pos + U1 * R * f.scale + H * (a * h + (b - a) * h * h * 0.8); }
void main() { float s = position.x, h = position.y; vec3 D, D2; vW = rib(s, h, aR.x, aR.y, D); vec3 p1 = rib(s, h + 0.05, aR.x, aR.y, D2), p2 = rib(s + 0.002, h, aR.x, aR.y, D2); vC = normalize(p1 - vW); vD = normalize(p2 - vW); vN = normalize(cross(vD, vC)); vF = vec4(2.8 * pow(1.0 - h, 2.6) , 0.0, h, shDry(s));
  vUv = vec4(s * ${(L / RIB[0]).toFixed(5)} + position.z * 0.37, clamp(h, 0.004, 1.0), s * ${L.toFixed(1)}, h * aR.y); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;

const FRAG = /* glsl */`
#ifndef LIMB
varying vec3 vW; uniform sampler2D tSkin, tWater;
#endif
varying vec3 vN, vC, vD; varying vec4 vF, vUv; uniform sampler2D tFin;
#ifdef LIMB
varying float vLift; // metres above the hide it grew from
#endif
void main() {
  vec4 t = texture(tFin, vUv.xy); if (t.w + smoothstep(0.35, 1.0, vF.y) < 0.5) discard; // t: slope, slope, optical depth / 4, metres to the torn edge
  vec3 V = uCamPos - vW; float dist = length(V); V /= dist; vec3 C = normalize(vC), D = normalize(vD), N0 = normalize(vN), N; if (dot(N0, V) < 0.0) N0 = -N0;
  vec2 q = vUv.zw; vec4 hb = texture(tHide, q / 211.0), h1 = texture(tHide, q.yx / 36.0);
  float fl = vF.x * mix((0.30 + 0.95 * hb.z + 0.50 * h1.z) * (0.72 + 1.1 * smoothstep(0.18, 0.60, t.z)), 1.0, smoothstep(0.0, 0.3, vF.y)); // flesh runs out along the fingers in uneven tongues, not along a line
  float solid = max(smoothstep(0.5, 4.5, vF.x), smoothstep(0.0, 0.4, vF.y)), meat = mix(solid, max(smoothstep(0.7, 4.0, fl), smoothstep(0.0, 0.4, vF.y)), 0.5), fA = 1.0 - smoothstep(350.0, 1300.0, dist), fB = 1.0 - smoothstep(30.0, 130.0, dist); vec4 h2 = texture(tHide, q.yx / 17.0 + 0.3), h3 = fB > 0.01 ? texture(tSkin, q / 5.0) : vec4(0.5);
  vec2 g = (t.xy - 0.5) * mix(1.0, 0.45, vF.y) + (h1.yx * 2.0 - 1.0) * fA * mix(0.12, 0.17, meat) + (h2.yx * 2.0 - 1.0) * fA * 0.07 + (hb.xy * 2.0 - 1.0) * 0.12 + (h3.xy * 2.0 - 1.0) * fB * 0.5;
  vec3 G = D * g.x + C * g.y; N = normalize(N0 - (G - N0 * dot(G, N0))); if (dot(N, V) < 0.04) N = normalize(N + V * (0.04 - dot(N, V)));
  // The body's shadow reaches the sheet past growth, chains and spray: four looks at the shadow map, 4 to 17 m apart and unevenly, give it a broad ragged edge and not the map's own stair.
  float nv = max(dot(N, V), 0.0), nl = dot(N, uSunDir), n0l = dot(N0, uSunDir), n0v = dot(N0, V), sr = 3.0 + 9.0 * h1.z, sun; { vec3 sp = vW + uSunDir * 7.0, so = (C + D) * sr, sq = (C - D) * (12.0 - sr);
    sun = shCloudShadow(vW) * 0.25 * (selfShadow(sp + so, vec3(0.0)) + selfShadow(sp - so, vec3(0.0)) + selfShadow(sp + sq, vec3(0.0)) + selfShadow(sp - sq, vec3(0.0))); } vec3 S = shSunColor() * sun;
  // ---- the hide's own dark skin, a little thinner and redder on the sheet ----
  float var = hb.z, var2 = texture(tHide, q / 640.0 + 0.3).z; vec3 alb = skinAlbedo(var * var2 * 1.9 + 0.3 * (h1.z - 0.5)); alb = mix(alb, vec3(0.014, 0.012, 0.016) * (0.5 + var), 0.6 * (1.0 - meat)); alb *= mix(1.0, 0.65, h1.w * fA);
  vec3 col = alb * (S * max(nl, 0.0) + shAmbient(N));
  // ---- light through the sheet: what is left after so many metres of living tissue ----
  float od = t.z * 4.0 * (1.0 - 0.3 * meat) + 0.30 * (h1.z - 0.5) + 0.22 * (h2.w - 0.3) + 0.16 * fl + 1.5 * pow(max(fl - 1.1, 0.0), 1.5) + 7.0 * vF.y; od = max(od, 0.12) / clamp(1.25 * abs(dot(N0, V)), 0.16, 1.0); /* seen edge on, light has to come through far more of it */
  vec3 T = vec3(0.80, 0.60, 0.50) * exp(-od * vec3(0.47, 0.95, 1.00)); /* pale where it is thin, sinking through blood red into the dark with depth, as in a bat's wing. The sun here is orange already: a web that held back all the blue as well came out a flat orange with a tenth of the red in blue, where the bat's wing keeps a third */ float back = max((0.22 - n0l) / 1.22, 0.0), look = max(dot(-V, uSunDir), 0.0);
  col += T * (S * (0.74 * back + 0.55 * sqrt(back) * pow(look, 6.0) + 0.015 * max(n0l, 0.0)) + mix(0.34, 0.15, smoothstep(0.7, 2.4, od)) * shAmbient(-N0)); // in the body's shadow a thin web still glows with the sky behind it; a thick one stays dark
  // ---- wet ----
  float fresh = exp(-vF.w / 7.0) * step(vF.w, 90.0); vec4 wt = texture(tWater, vec2(q.y, q.x * 0.6 - uTime * 5.0) / 24.0);
  float px = max(length(dFdx(vW)), length(dFdy(vW))), film = mix(0.40, 1.0, smoothstep(0.30, 0.70, 0.45 * hb.z + 0.35 * var2 + 0.20 * h1.z + 0.12 * fresh + 0.08 * wt.x * (0.4 + fresh))); vec3 Nf = normalize(mix(N0, N, 0.8)), nx = dFdx(N), ny = dFdy(N); float vs = min(0.5 * (dot(nx, nx) + dot(ny, ny)), 0.25);
  // Seen edge on, a sheet of ridges shows the flanks of its ridges, which face the eye: it does not turn into a pane that mirrors the whole sky (from behind at 29 s that made the crest a strip
  // of glass, as bright as the sky beyond it). Its far side gets no sun on its water, and the glints along the ridges do not line up into the rungs of a rope ladder.
  float facing = smoothstep(0.25, 0.85, n0v);
  col += skin(vW, N, Nf, V, S * smoothstep(-0.22, 0.06, n0l), widen(clamp(0.44 + 0.16 * (h1.z - 0.5), 0.28, 0.6), vs + 0.02), widen(0.26 + 0.08 * h3.z, 0.3 * vs), mix(0.12, 1.0, facing), px + 0.40, film, (1.0 - 0.5 * T.r) * mix(0.55, 1.0, solid) * (1.0 - 0.55 * smoothstep(-0.1, -0.8, N0.y) * solid), mix(0.35, 1.0, facing));
  col = mix(col, vec3(0.6) * (S * (max(nl, 0.0) + 0.25 * back) + shAmbient(N)), 0.16 * fresh * wt.y * smoothstep(0.3, 0.8, wt.x + wt.z * 0.5));
#ifdef LIMB
  float up = smoothstep(1.5, 13.0, vLift); { vec3 bt = normalize(vT), by = normalize(vUp - bt * dot(vUp, bt)); up = max(up, smoothstep(0.93, 0.55, dot(N0, by * cos(vS.y) + cross(bt, by) * sin(vS.y)))); } float own = max(smoothstep(0.12, 0.60, vF.y), 1.0 - up); if (own > 0.002) col = mix(col, hideShade(N0, min(1.0 - vF.y, up)), own);
#endif
  gl_FragColor = vec4(shAtmosphere(max(col, 0.0), vW), 1.0);
}`;

// ---- membrane maps ----
// Fingers, veins and tears are grown as curves (metres), so they branch, bend and taper like living ones.
// r: fingers, g: veins, b: 0.5 + depth inside a tear / 4 m, a: closeness to a finger (12 m to 0)
function paint(W, H, rows, wrap, grow) {
  const px = new Uint8Array(W * H * rows * 4);
  for (let row = 0; row < rows; row++) grow(row, (len, ref, pts, ch, f) => {
    const sx = W / len, sy = H / ref, flip = row & 1;
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k], pad = Math.max(a[2], b[2]) + (ch === 2 ? 2 : 0), x0 = Math.floor((Math.min(a[0], b[0]) - pad) * sx), x1 = Math.ceil((Math.max(a[0], b[0]) + pad) * sx), y0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - pad) * sy)), y1 = Math.min(H - 1, Math.ceil((Math.max(a[1], b[1]) + pad) * sy)), dx = b[0] - a[0], dy = b[1] - a[1], ll = 1 / Math.max(1e-6, dx * dx + dy * dy);
      const far = pad * pad, ax = a[0], ay = a[1], ar = a[2], br = b[2] - ar, aa = a[3], ba = b[3] - aa, xa = wrap ? x0 : Math.max(x0, 0), xb = wrap ? x1 : Math.min(x1, W - 1);
      // A cone has one width all along. What lies behind the start of a piece is then nearer to the piece before, what lies beyond its end
      // nearer to the next one, but for the wedge outside the bend: each piece paints only its own strip, a tenth of its box.
      const n = pts[k + 1], back = ch === 3 && k > 1 && dx !== 0, nx = n ? n[0] - b[0] : 0, ny = n ? n[1] - b[1] : 0, front = ch === 3 && n && dx * nx > 0;
      for (let y = y0; y <= y1; y++) {
        const Y = (y + 0.5) / sy - ay, line = (row * H + (flip ? H - 1 - y : y)) * W; let from = xa, to = xb;
        if (back) { const at = (ax - Y * dy / dx) * sx - 0.5; if (dx > 0) from = Math.max(from, Math.floor(at) - 1); else to = Math.min(to, Math.ceil(at) + 1); }
        if (front) { const e = dx - (Y - dy) * dy / dx, w = dx - (Y - dy) * ny / nx, at = (ax + (dx > 0 ? Math.max(e, w) : Math.min(e, w))) * sx - 0.5; if (dx > 0) to = Math.min(to, Math.ceil(at) + 1); else from = Math.max(from, Math.floor(at) - 1); }
        for (let x = from; x <= to; x++) { // most of the box lies out of reach of the stroke: that is settled without a root
          const X = (x + 0.5) / sx - ax, t = Math.min(1, Math.max(0, (X * dx + Y * dy) * ll)), ex = X - dx * t, ey = Y - dy * t, d2 = ex * ex + ey * ey; if (d2 >= far) continue;
          const v = f(Math.sqrt(d2), ar + br * t, aa + ba * t); if (v <= 0) continue;
          const o = (line + ((x % W) + W) % W) * 4 + ch, q = Math.min(255, v * 255); if (q > px[o]) px[o] = q;
        }
      }
    }
  });
  const t = new THREE.DataTexture(px, W, H * rows, THREE.RGBAFormat, THREE.UnsignedByteType); t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t;
}
const dome = (d, r, a) => a * Math.max(0, 1 - (d / r) ** 2), cone = (d, r, a) => a * Math.max(0, 1 - d / r), cut = (d, r) => 0.5 + (r - d) / 4;
// The crest. Strong spines at uneven distances carry the web as the ribs of a fan do. Between them stand thinner rays that fork twice on the way up, and
// some that only begin part of the way, so the lines grow finer and closer toward the edge and no two stretches are alike.
function growCrest(r, len, ref, put) {
  // home: the lean a ray settles into again after a fork; forks: at which heights it divides, as parts of the whole; near: how far a spine holds the web up
  const ray = (x, y, a, home, curl, r0, amp, forks, top, near) => {
    const p = [], at = forks.length ? forks[0] * ref : 1e9; let w = 0;
    while (p.length < 80) { const t = y / ref; p.push([x, y, Math.max(r0 * (1 - 0.62 * t), 0.13), amp]); if (y >= at || y >= top * ref) break; w = w * 0.85 + (r() - 0.5) * 0.016; a += (home + curl * t - a) * 0.16 + w; x += Math.sin(a); y += Math.cos(a); }
    if (p.length > 2) { put(p, 0, dome); if (near) put(p.map(q => [q[0], q[1], near, 1]), 3, cone); }
    if (y >= at && y < top * ref) { const d = (0.08 + 0.06 * r()) * (1 + Math.min(1.3, r0 * (1 - 0.62 * y / ref) / 0.45)), thin = 0.64 + 0.12 * r(), sd = r() < 0.5 ? 1 : -1, rest = forks.slice(1); // a thick ray parts wider
      ray(x, y, a + sd * d, home + sd * 0.015, curl, r0 * thin, amp * 0.88, rest, top - 0.05 * r(), near); ray(x, y, a - sd * d * (0.7 + 0.5 * r()), home - sd * 0.015, curl, r0 * (thin + 0.08), amp * 0.94, rest, top, near); }
  };
  const spines = []; for (let x = 3 * r(); x < len - 8; x += 9 + 5 * r() + 13 * r() * r()) spines.push([x, -0.25 + 0.28 * (r() - 0.5), 0.12 * (r() - 0.5)]);
  spines.forEach(([x0, lean, curl], i) => {
    const [x1, lean1, curl1] = spines[i + 1] || [spines[0][0] + len, spines[0][1], spines[0][2]], gap = x1 - x0, m = Math.max(1, Math.round(gap / (3.6 + 1.8 * r()))), fan = 0.12 * (r() - 0.2);
    ray(x0, 1.3, lean, lean, curl, 1.05 + 0.75 * r(), 0.85 + 0.15 * r(), r() < 0.6 ? [0.60 + 0.20 * r()] : [], 1.04, 6 + 0.36 * gap);
    for (let j = 1; j < m; j++) { const u = (j + 0.6 * (r() - 0.5)) / m, a = lean + (lean1 - lean) * u + fan * (u - 0.5), c = curl + (curl1 - curl) * u, late = r() < 0.22 ? (0.28 + 0.26 * r()) * ref : 1.3;
      ray(x0 + gap * u + Math.tan(a) * late, late, a + 0.05 * (r() - 0.5), a, c, late > 2 ? 0.50 + 0.2 * r() : 0.36 + 0.40 * r() * r(), 0.42 + 0.30 * r(), late > 2 ? [0.66 + 0.2 * r()] : [0.26 + 0.22 * r(), 0.58 + 0.22 * r()], 0.90 + 0.14 * r(), 0); }
  });
}
function growMembrane(row, line, rib) {
  const r = rng(9001 + row * 77 + (rib ? 500 : 0)), len = rib ? RIB[0] : LEN[row], ref = rib ? RIB[1] : REF[row], end = rib ? 1.05 * len : len, k = len / 232, put = (...a) => line(len, ref, ...a), lean = u => rib ? -0.25 : 0.12 + 0.95 * u;
  // walk from (x, y); a is the angle from straight back, toward the tip
  const walk = (x, y, a, bend, r0, r1, amp, wob, stop) => { const p = []; let w = 0; while (y < stop * ref && x < end + 2 && y > 0.03 * ref) { const t = y / ref; p.push([x, y, r0 + (r1 - r0) * t, amp]); w += (r() - 0.5) * wob; w *= 0.85; a += bend + w; x += Math.sin(a) * 1.4; y += Math.cos(a) * 1.4; if (p.length > 160) break; } return p; };
  const finger = (x, y, a, r0, amp, depth) => {
    const p = walk(x, y, a, -0.006, r0, r0 * 0.28, amp, 0.02, 1.02); if (p.length < 3) return; put(p, 0, dome); put(p.map(q => [q[0], q[1], 12 * Math.max(k, 0.6), 1]), 3, cone);
    if (depth > 0) { const i = Math.floor(p.length * (0.30 + 0.32 * r())), q = p[i]; if (q) for (const s of r() < 0.6 ? [1] : [1, -1]) finger(q[0], q[1], a - 0.1 + s * (0.13 + 0.12 * r()), r0 * (0.74 - 0.3 * q[1] / ref), amp * 0.9, depth - 1); }
  };
  const n = row < 2 ? 10 : 9; if (rib) growCrest(r, len, ref, put); else for (let i = 0; i < n; i++) { const u = 0.02 + (i + 0.75 * r()) / n * 0.92; finger(u * len, 0.10 * ref + 1.5, lean(u) + 0.12 * (r() - 0.5), (1.7 - 0.7 * u) * Math.max(k, 0.7), 0.7 + 0.3 * r(), 2); }
  // thin muscle strands between the fingers, in loose groups
  for (let g = 0; g < (rib ? 14 : 13); g++) { const u = r(), y = (0.18 + 0.4 * r()) * ref, m = 3 + Math.floor(r() * 6), gap = 1.8 + 1.6 * r(); for (let i = 0; i < m; i++) put(walk(u * len + i * gap, y + r() * 4, lean(u) + 0.08 * (r() - 0.5), 0, 0.42, 0.2, 0.16 + 0.12 * r(), 0.012, y / ref + 0.15 + 0.25 * r()).concat([[-99, -99, 0, 0]]).slice(0, -1), 0, dome); }
  // veins
  const taken = new Map(); let vid = 0; // a vein that meets an older one joins it and stops
  const vein = (x, y, a, r0, depth) => { const me = ++vid; const p = [], base = a; let w = 0, m = 14 + r() * 34 * (depth + 1) / 3; for (let i = 0; i < m && y < ref && y > 0; i++) { const cell = Math.round(x / 1.3) + ':' + Math.round(y / 1.3), was = taken.get(cell); taken.set(cell, me); p.push([x, y, r0 * (1 - 0.65 * i / m), 0.50 + 0.50 * r0 / 0.7]); if (was && was !== me && i > 5) break; w = w * 0.8 + (r() - 0.5) * 0.44; a += w * 0.5 + (base - a) * 0.10; x += Math.sin(a) * 1.1; y += Math.cos(a) * 1.1; if (depth > 0 && i > 3 && r() < 0.15) vein(x, y, a + (r() < 0.5 ? -1 : 1) * (0.5 + 0.5 * r()), r0 * 0.62, depth - 1); } if (p.length > 2) put(p, 1, dome); };
  const nv = rib ? 11 : row < 2 ? 24 : 17; for (let i = 0; i < nv; i++) { const u = (i + r()) / nv; vein(u * len, (0.08 + 0.12 * r()) * ref, lean(u) + 0.7 * (r() - 0.5), 0.70, 3); }
  // a few old tears, closed to a point, following the fingers
  const tears = rib ? [0.13, 0.42, 0.71, 0.88] : row === 0 ? [0.34, 0.61, 0.80] : row === 1 ? [0.27, 0.52, 0.86] : row === 2 ? [0.36, 0.70] : [0.52];
  for (const u of tears) { const deep = (0.10 + 0.16 * r()), a = lean(u) * 0.8; let x = u * len, y = ref * (1 - deep), p = [], m = 12, w = (0.7 + 0.9 * r()) * Math.max(k, 0.7), h = 0; for (let i = 0; i <= m; i++) { const t = i / m; p.push([x, y, w * (0.04 + 0.96 * t ** 1.6) - 0.12, 1]); h += (r() - 0.5) * 0.16; x += Math.sin(a + h) * deep * ref / m; y += Math.cos(a + h) * deep * ref / m * 1.15; } put(p, 2, cut); }
}
const MAP = /* glsl */`
layout(location = 0) out vec4 o0; uniform sampler2D tLines; uniform vec2 uSize; uniform float uRows; uniform vec4 uLen, uRef;
float wrapN(float x, float f, float s) { float per = uRows < 1.5 ? uLen.x * f : 1e6; x *= f; float i = floor(x), t = fract(x); t = t * t * (3.0 - 2.0 * t); return mix(shHash(vec2(mod(i, per), s)), shHash(vec2(mod(i + 1.0, per), s)), t); }
float fb2(vec2 p, float f, float s) { float per = floor(uLen.x * f + 0.5), r = 0.0, a = 0.5; p *= f; for (int k = 0; k < 4; k++) { vec2 i = floor(p), t = fract(p); t = t * t * (3.0 - 2.0 * t); vec2 c = i + vec2(1.0, 0.0); if (uRows < 1.5) { i.x = mod(i.x, per); c.x = mod(c.x, per); } r += a * mix(mix(shHash(i + s), shHash(c + s), t.x), mix(shHash(i + vec2(0, 1) + s), shHash(c + vec2(0, 1) + s), t.x), t.y); p *= 2.0; per *= 2.0; a *= 0.5; } return r; }
vec4 web(vec2 uv) { // height, optical depth, metres to the edge
  float row = floor(uv.y * uRows), v = fract(uv.y * uRows), sd = row * 31.0; if (mod(row, 2.0) > 0.5) v = 1.0 - v; int k = int(row); vec2 m = vec2(uLen[k], uRef[k]), p = vec2(uv.x, v) * m; vec4 l = texture(tLines, uv);
  float big = fb2(p, 0.05, sd), mid = fb2(p, 0.20, sd + 7.0), fin = fb2(p, 1.0, sd + 3.0), soft = smoothstep(0.0, 1.0, l.a);
  float calm = uRows > 1.5 && row > 1.5 ? 0.42 : 1.0, ed = m.y * (0.030 + 0.066 * (1.0 - soft) * calm) + calm * (6.0 * pow(wrapN(p.x, 0.05, sd), 2.0) + 2.2 * wrapN(p.x, 0.2, sd + 2.0) + 0.5 * wrapN(p.x, 0.8, sd + 4.0) + 0.14 * wrapN(p.x, 2.4, sd + 5.0));
  // The crest hangs in lobes between its spines, ragged at every size, and each ray ends in a small point of its own.
  if (uRows < 1.5) ed = m.y * (0.020 + 0.13 * (1.0 - soft)) + 2.6 * pow(wrapN(p.x, 0.05, sd), 2.0) + 1.5 * wrapN(p.x, 0.2, sd + 2.0) + 0.9 * wrapN(p.x, 0.8, sd + 4.0) + 0.30 * wrapN(p.x, 2.4, sd + 5.0) - 1.3 * l.r;
  if (uRows > 1.5) ed *= mix(0.12, 1.0, smoothstep(0.02, 0.24, uv.x)); float e = (1.0 - v) * m.y - ed; if (uRows > 1.5) e = min(e, (1.0 - uv.x) * m.x - 1.0); if (l.b > 0.004) e = min(e, (0.5 - l.b) * 4.0 + 0.25 * (fin - 0.5));
  // A living web is cloudy, three times as thick in one place as in another (a bat's wing lets 1.6 to 2.2 times more light through its clear places than its dull ones).
  float od = mix(0.80, 0.50, smoothstep(0.12, 0.92, v)) * (0.30 + 1.45 * smoothstep(0.24, 0.72, big)) + 0.80 * (mid - 0.45) + 0.40 * (fin - 0.45) + l.r * 3.0 * mix(1.0, 0.45, v) + l.g * 0.80 + 0.8 * smoothstep(0.7, 0.0, e);
  if (uRows < 1.5) od = od * 1.45 + 0.25;
  // thin pale flecks, and old scratches that healed thin: curved hair lines, in patches
  float speck = smoothstep(0.68, 0.78, fb2(p + 40.0, 1.4, sd + 11.0)), scar = smoothstep(0.030, 0.006, abs(fb2(vec2(p.x, p.y * 2.6) + 17.0, 0.15, sd + 19.0) - 0.47)) * smoothstep(0.50, 0.66, fb2(p + 9.0, 0.10, sd + 23.0));
  od = max(od - 0.60 * speck - 0.50 * scar, 0.12);
  float h = 1.0 * l.r * mix(1.0, 0.5, v) + 0.16 * l.g + 1.3 * soft + 1.1 * mid + 0.22 * fin; return vec4(h, od, e, 0.0);
}
void main() { vec2 u = gl_FragCoord.xy / uSize, e = 1.0 / uSize; float row = floor(u.y * uRows), s = mod(row, 2.0) > 0.5 ? -1.0 : 1.0; int k = int(row); vec4 c = web(u);
  vec2 g = vec2(web(u + vec2(e.x, 0.0)).x - web(u - vec2(e.x, 0.0)).x, s * (web(u + vec2(0.0, e.y)).x - web(u - vec2(0.0, e.y)).x)) / (2.0 * vec2(uLen[k], uRef[k] * uRows) * e);
  o0 = vec4(clamp(g, -0.5, 0.5) + 0.5, clamp(c.y / 4.0, 0.0, 1.0), clamp(0.5 + c.z / 8.0, 0.0, 1.0)); }`;

export function buildFins(baker, noise, radius, shadow, group, quality, maps, pieces) {
  const low = quality === 'low', W = low ? 1024 : 2048, H = low ? 256 : 512;
  const map = rib => {
    const rows = rib ? 1 : 4, lines = paint(W, H, rows, rib, (row, line) => growMembrane(row, line, rib)), four = a => new THREE.Vector4(...(rib ? [a, a, a, a] : a));
    const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { tLines: { value: lines }, uRows: { value: rows }, uLen: { value: four(rib ? RIB[0] : LEN) }, uRef: { value: four(rib ? RIB[1] : REF) }, uSize: { value: new THREE.Vector2(W, H * rows) } }, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: noise + MAP, depthTest: false, depthWrite: false });
    const rt = baker.rt(W, H * rows, THREE.UnsignedByteType, { mips: true, wrapS: rib ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping }); baker.run(m, rt); baker.old.push(m); lines.dispose(); return rt.texture;
  };
  const tFan = map(false), tRib = map(true), time = LIT_UNIFORMS.uTime;
  // six fins in one mesh: rows on the shoulder, then rows along the blade
  const pos = [], fin = [], skin = [], blades = [], roots = [], d = low ? 2 : 1, NS = [16, 10, 10].map(n => n / d), NU = [132, 60, 96].map(n => n / d), NV = [30, 16, 24].map(n => n / d);
  const weave = (out, b, w, i0, i1, m, d) => { for (let i = i0; i < i1; i += d) for (let j = 0; j < m; j += d) { const a = b + i * w + j, c = a + d * w; out.push(a, c, a + d, c, c + d, a + d); } };
  FINS.forEach((F, k) => { for (const sg of [1, -1]) for (const side of [1, -1]) {
    const b = pos.length / 3, row = 2 + (k * 2 + (sg > 0 ? 0 : 1)) * 2, atlas = (k === 2 ? 2 : 0) + (sg > 0 ? 0 : 1), [rx, shift, half, sink] = RING[k], n = NS[k] + NU[k], m = NV[k];
    const wide = half * (side > 0 ? 1 : [0.62, 0.8, 1][k]), R = v => { const p = phi(v); return radius(F.s + (shift - rx * Math.cos(p)) / L, sg * (F.theta - side * wide * Math.sin(p))) - sink; };
    for (let i = 0; i <= n; i++) { const q = i < NS[k] ? i / NS[k] - 1 : (i - NS[k]) / NU[k], u = q < 0 ? UB[k] * (1 + q) : UB[k] + q * (1 - UB[k]);
      for (let j = 0; j <= m; j++) { const v = (j / m) ** 1.5, e = 0.012, v0 = Math.max(0, v - e), v1 = Math.min(1, v + e), t = Math.min(0.997, Math.max(0.003, v)); pos.push(q, v, side); fin.push(row, k, sg, F.len); skin.push(R(v), (R(v1) - R(v0)) / (v1 - v0), u, (atlas + (atlas & 1 ? 1 - t : t)) / 4); } }
    // two levels of detail for the blade and the shoulder of each fin; both change over together, so they always meet
    const id = k * 2 + (sg > 0 ? 0 : 1), at = F.s, pad = F.len + 70, D = low ? 1 : 2; for (const [set, i0, i1] of [[roots, 0, NS[k]], [blades, NS[k], n]]) { const p = set[id] ||= { lod: [[], []], s0: at, s1: at, pad }; weave(p.lod[0], b, m + 1, i0, i1, m, 1); weave(p.lod[1], b, m + 1, i0, i1, m, D); }
  } });
  const attrs = (...a) => a.map(([name, list, n]) => [name, new THREE.Float32BufferAttribute(list, n)]), fa = attrs(['position', pos, 3], ['aFin', fin, 4], ['aSkin', skin, 4]);
  const geo = (at, ix) => { const g = new THREE.BufferGeometry(); for (const [n, a] of at) g.setAttribute(n, a); g.setIndex(ix); return g; };
  const mk = (at, list, vert, tex, limb) => {
    const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, defines: limb ? { LIMB: 1, ...hideDefines() } : {}, uniforms: { ...(limb ? hideUniforms(maps) : LIT_UNIFORMS), uTimeV: time, tFin: { value: tex }, tHide: CU.tHide, tSkin: CU.tSkin, tWater: CU.tWater }, vertexShader: vert, fragmentShader: (limb ? HIDE_SHADE : GLSL_LIT + GLSL_SKIN) + FRAG });
    for (const p of list) { const g = geo(at, p.lod[0].concat(p.lod[1])), n = p.lod[0].length, far = p.lod[1].length; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); g.userData = { s0: p.s0, s1: p.s1, pad: p.pad };
      const m = new THREE.Mesh(g, mat); m.onBeforeRender = (r, sc, cam) => { const b = g.boundingSphere, near = b.center.distanceTo(cam.position) * Math.tan(cam.fov * Math.PI / 360) < 0.6 * b.radius + 190; g.setDrawRange(near ? 0 : n, near ? n : far); }; group.add(m); pieces.push(m); }
    shadow.add(geo(at, list.flatMap(p => p.lod[1])), vert, { ...BASE_UNIFORMS, uTimeV: time, tFin: { value: tex } }, 'varying vec4 vF, vUv; uniform sampler2D tFin; void main(){ if (texture(tFin, vUv.xy).w + smoothstep(0.35, 1.0, vF.y) < 0.5) discard; gl_FragColor = vec4(1.0); }');
  };
  mk(fa, blades, FIN_VERT, tFan); mk(fa, roots, FIN_VERT, tFan, true); // the shoulders wear the hide itself
  // ribbon on the back, a keel under the tail; where it runs out it sinks under the skin instead of leaving a barbed line
  const rp = [], rr = [], waves = [], strip = (s0, s1, n, dir, H, m = 12) => { const b = rp.length / 3; for (let i = 0; i <= n; i++) { const s = s0 + (s1 - s0) * i / n, x = i / n, R = radius(s, dir); for (let j = 0; j <= m; j++) { rp.push(s, j / m, dir); rr.push(R - 1.2 - 3.5 * Math.max(0, 1 - H(x) / 6), H(x)); } }
    for (let i = 0; i < n; i += 60) { const q = Math.min(i + 60, n), p = { lod: [[], []], s0: s0 + (s1 - s0) * i / n, s1: s0 + (s1 - s0) * q / n, pad: 90 }; weave(p.lod[0], b, m + 1, i, q, m, 1); weave(p.lod[1], b, m + 1, i, q, m, low ? 1 : 2); waves.push(p); } };
  const up = (x, a) => { const t = Math.min(1, x / a); return t * t * (3 - 2 * t); }, sway = (x, a, b, c) => 1 + a * (0.5 * Math.sin(x * 11 + b) + 0.3 * Math.sin(x * 23.7 + c) + 0.2 * Math.sin(x * 41.3 + b * 2));
  strip(0.425, 0.975, 520, 0, x => (7 + 29 * Math.sin(Math.PI * Math.min(1, x * 0.92 + 0.02)) ** 0.8) * up(x, 0.14) * sway(x, 0.22, 1, 4) * up(1 - x, 0.16) + 0.3);
  strip(0.66, 0.975, 300, Math.PI, x => 21 * Math.sin(Math.PI * Math.min(1, x * 0.9 + 0.04)) * up(x, 0.25) * sway(x, 0.22, 5, 2) * up(1 - x, 0.2) + 0.3);
  mk(attrs(['position', rp, 3], ['aR', rr, 2]), waves, RIB_VERT, tRib);
}
