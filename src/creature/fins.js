// Fins, tail flukes and the ribbon down the back: thin wet membranes on bony rays that light up when the sun is behind them.
import * as THREE from 'three';
import { L } from './shape.js';
import { FINS, FIN_NODES } from './motion.js';
import { BASE_UNIFORMS, LIT_UNIFORMS, GLSL_ATTACH, GLSL_LIT, CU } from './common.js';

// Fin outline by kind (0 pectoral, 1 pelvic, 2 fluke): chord length and how far the leading edge sweeps, metres.
const GLSL_FIN = GLSL_ATTACH + /* glsl */`
attribute vec4 aFin; // first data row, kind, side, length
varying vec3 vW, vN, vC, vD; varying vec4 vF; varying float vDry;
float hs(float x) { return fract(sin(x * 91.17) * 4375.5); }
float bump(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hs(i), hs(i + 1.0), f); }
void outline(float u, out float lead, out float chord, out float thick) {
  if (aFin.y < 0.5) { chord = 47.0 * pow(max(0.0, 1.0 - pow(u, 2.3)), 0.72) * (0.70 + 0.38 * smoothstep(0.0, 0.22, u)) + 0.6; lead = chord * 0.30 + 5.0 * sin(u * 3.0) + 2.3 * (0.4 + 0.6 * bump(u * 9.0 + aFin.z)) * abs(sin(u * 27.0)) * smoothstep(0.12, 0.3, u) * (1.0 - u * 0.5); thick = mix(12.0, 1.0, pow(u, 0.7)); }
  else if (aFin.y < 1.5) { chord = 21.0 * pow(max(0.0, 1.0 - pow(u, 2.0)), 0.75) * (0.7 + 0.4 * smoothstep(0.0, 0.3, u)) + 0.3; lead = chord * 0.28; thick = mix(5.0, 0.5, pow(u, 0.7)); }
  else { chord = 44.0 * pow(max(0.0, 1.0 - pow(u, 1.55)), 0.86) * (0.62 + 0.45 * smoothstep(0.0, 0.16, u)) + 0.5; lead = chord * 0.42 * smoothstep(-0.10, 0.34, u) + 4.0 * sin(u * 3.14159); thick = mix(7.5, 0.5, pow(u, 0.6)); }
}
vec3 finPoint(float u, float v, float side, out vec3 D, out vec3 C) {
  int row = int(aFin.x); float e = 0.02; vec3 p = exRow(u, row, ${FIN_NODES}).xyz; D = normalize(exRow(min(u + e, 1.0), row, ${FIN_NODES}).xyz - exRow(max(u - e, 0.0), row, ${FIN_NODES}).xyz); C = exRow(u, row + 1, ${FIN_NODES}).xyz; C = normalize(C - D * dot(C, D)); vec3 N = cross(D, C) * -aFin.z;
  float lead, chord, thick; outline(u, lead, chord, thick); float foil = 2.6 * sqrt(max(v, 0.0)) * pow(1.0 - v, 1.7); // fat behind the leading edge, a sheet at the back
  float edge = 1.0 - 0.045 * abs(sin((u * 18.0 - v * 3.5) * 3.14159)) - 0.05 * bump(u * 13.0 + aFin.z * 3.0); float vv = v * mix(1.0, edge, v);
  float t = uTimeV, wave = sin(u * 9.0 - t * 1.5 + v * 2.2 + aFin.z) * 0.032 + sin(u * 23.0 - t * 2.3 + v * 3.0) * 0.012 * v; float cam = -0.10 * vv * vv + 0.05 * sin(v * 3.14159);
  return p + C * (vv * chord - lead) + N * (side * 0.5 * thick * foil + chord * (cam + wave * v * v));
}`;
const FIN_VERT = 'uniform float uTimeV;\n' + GLSL_FIN + /* glsl */`
void main() {
  float u = position.x, v = position.y, sd = position.z; vec3 D, C, a, b; vW = finPoint(u, v, sd, D, C); float e = 0.012; vec3 d0, c0; a = finPoint(min(u + e, 1.0), v, sd, d0, c0) - finPoint(max(u - e, 0.0), v, sd, d0, c0); b = finPoint(u, min(v + e, 1.0), sd, d0, c0) - finPoint(u, max(v - e, 0.0), sd, d0, c0);
  vN = normalize(cross(a, b)) * -aFin.z * sd; vC = normalize(b); vD = normalize(a); float l, ch, th; outline(u, l, ch, th); vF = vec4(u, v, th * 2.6 * sqrt(max(v, 0.0)) * pow(1.0 - v, 1.7), ch); vDry = exRow(u, int(aFin.x) + 1, ${FIN_NODES}).w;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
// ribbon: position = (s, height 0..1, back +1 or belly -1), aR = radius of the body under it and full height there
const RIB_VERT = GLSL_ATTACH + /* glsl */`
attribute vec2 aR; varying vec3 vW, vN, vC, vD; varying vec4 vF; varying float vDry;
vec3 rib(float s, float h, float R, float H, out vec3 D) { SpineFrame f = shSpine(s); vec3 a = normalize(exRow(s, 0, 128).xyz), b = normalize(exRow(s, 1, 128).xyz); float c0 = cos(position.z), s0 = sin(position.z); vec3 U1 = f.up * c0 + f.right * s0, R1 = f.right * c0 - f.up * s0; a = f.tan * dot(a, f.tan) + U1 * dot(a, f.up) + R1 * dot(a, f.right); b = f.tan * dot(b, f.tan) + U1 * dot(b, f.up) + R1 * dot(b, f.right); D = f.tan; return f.pos + U1 * R * f.scale + H * (a * h + (b - a) * h * h * 0.8); }
void main() { float s = position.x, h = position.y; vec3 D, D2; vW = rib(s, h, aR.x, aR.y, D); vec3 p1 = rib(s, h + 0.05, aR.x, aR.y, D2), p2 = rib(s + 0.002, h, aR.x, aR.y, D2); vC = normalize(p1 - vW); vD = normalize(p2 - vW); vN = normalize(cross(vD, vC)); vF = vec4(s * ${L.toFixed(1)} / 66.0, h, 1.6 * pow(1.0 - h, 3.0), aR.y); vDry = shDry(s); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const FRAG = GLSL_LIT + /* glsl */`
varying vec3 vW, vN, vC, vD; varying vec4 vF; varying float vDry; uniform sampler2D tFin, tHide, tWater;
void main() {
  vec4 t = texture(tFin, vF.xy); vec3 V = uCamPos - vW; float dist = length(V); V /= dist; if (t.w < 0.42) discard;
  vec3 C = normalize(vC), D = normalize(vD), N = normalize(vN); if (dot(N, V) < 0.0) N = -N; float meat = smoothstep(0.5, 5.0, vF.z);
  vec2 q = vec2(vF.x * ${(232).toFixed(1)}, vF.y * vF.w); vec4 h1 = texture(tHide, q / 24.0), h2 = texture(tHide, q / 7.0), wt = texture(tWater, vec2(q.x, q.y * 0.6 - uTime * 5.0) / 24.0);
  float fd = 1.0 - smoothstep(200.0, 900.0, dist); vec3 G = D * (t.x * 2.0 - 1.0) * 0.5 + C * (t.y * 2.0 - 1.0) * 0.5 + fd * (0.25 + meat) * (D * (h1.x - 0.5) + C * (h1.y - 0.5)) * 1.2 + (1.0 - smoothstep(30.0, 160.0, dist)) * (D * (h2.x - 0.5) + C * (h2.y - 0.5)) * 0.7; N = normalize(N - (G - N * dot(G, N)));
  float nv = max(dot(N, V), 0.0), nl = dot(N, uSunDir), sun = shCloudShadow(vW) * selfShadow(vW + uSunDir * 7.0, vec3(0.0)); vec3 S = shSunColor() * sun;
  vec3 alb = mix(vec3(0.036, 0.029, 0.030), vec3(0.026, 0.038, 0.054), clamp(meat + 0.55 * t.z, 0.0, 1.0)) * (0.6 + 0.8 * h1.z) * mix(1.0, 0.6, h1.w); alb = mix(alb, vec3(0.13, 0.125, 0.12), 0.45 * smoothstep(0.62, 0.8, h1.z) * meat);
  float pig = texture(tHide, q / 71.0 + 0.2).z, pig2 = texture(tHide, q / 160.0 + 0.6).z, dark = smoothstep(0.30, 0.62, 0.5 * pig + 0.5 * pig2 + 0.25 * (0.5 - vF.y)); alb *= mix(1.25, 0.55, dark);
  vec3 col = alb * (S * max(nl, 0.0) + shAmbient(N));
  // light through the sheet: red survives longest, so bones and thick flesh go dark and the web burns orange
  float tau = 0.36 + 1.05 * dark + 2.9 * t.z * t.z + 0.55 * vF.z + 3.5 * meat; tau *= 1.0 / clamp(0.35 + nv, 0.45, 1.0); vec3 through = exp(-tau * vec3(0.26, 1.12, 2.7)); through.g = max(through.g, 0.20 * through.r); /* deep glow stays ember red, never pink */ float back = max(-nl, 0.0), fwd = pow(max(dot(-V, uSunDir), 0.0), 5.0);
  col += S * through * vec3(0.95, 0.80, 0.60) * (0.24 * back + 0.10 * step(0.0, -nl) + 0.16 * fwd * (0.35 + 0.65 * smoothstep(-0.25, 0.15, -nl))) + shAmbient(-N) * through * 0.10;
  float fresh = exp(-vDry / 8.0) * step(vDry, 90.0), wet = smoothstep(0.25, 0.6, h1.z * 0.6 + wt.x * 0.5 + fresh * 0.3), rough = mix(0.44, 0.16 + 0.12 * (1.0 - fd), wet); vec3 R = reflect(-V, N);
  col += S * step(0.0, nl) * sunSpec(N, V, uSunDir, rough, 0.03) + shSky(R) * fres(nv, 0.025, rough) * mix(0.5, 1.0, wet) * 0.9 * (1.0 - 0.75 * clamp(through.r, 0.0, 1.0)); col = mix(col, vec3(0.6) * (S * (max(nl, 0.0) + 0.25 * back) + shAmbient(N)), 0.5 * fresh * wt.y * smoothstep(0.3, 0.8, wt.x + wt.z * 0.5) * smoothstep(0.2, 0.7, vF.y));
  gl_FragColor = vec4(shAtmosphere(max(col, 0.0), vW), 1.0);
}`;
// Membrane map: slope in x and y, thickness (rays, joints, veins), and holes.   kind 0: fan of slanted rays.  kind 1: repeating upright rays.
const MAP = /* glsl */`
layout(location = 0) out vec4 o0; uniform int uKind; uniform vec2 uSize;
float edges(vec2 p, vec2 per) { vec2 i = floor(p); float a = 9.0, b = 9.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 c = i + vec2(x, y), k = mod(c, per); vec2 o = c + 0.5 + 0.42 * (vec2(shHash(k), shHash(k + 71.0)) * 2.0 - 1.0); float d = length(p - o); if (d < a) { b = a; a = d; } else b = min(b, d); } return b - a; }
vec2 web(vec2 u) {
  float n = uKind == 0 ? 18.0 : 8.0, x = uKind == 0 ? u.x * 18.0 - u.y * 3.5 : u.x * 8.0 + 0.35 * u.y, id = floor(x), f = abs(fract(x) - 0.5) * 2.0; // f: 0 middle of web, 1 on a ray
  float split = smoothstep(0.45, 0.62, u.y), f2 = abs(fract(x * 2.0 + 0.5) - 0.5) * 2.0, w = mix(0.16, 0.05, u.y), ray = smoothstep(1.0 - w, 1.0 - w * 0.35, f); float f3 = abs(fract(x * 4.0 + 0.5) - 0.5) * 2.0, sp2 = smoothstep(0.70, 0.80, u.y); ray = max(ray, 0.75 * split * smoothstep(1.0 - w * 1.9, 1.0 - w * 0.6, f2)); ray = max(ray, 0.55 * sp2 * smoothstep(1.0 - w * 3.0, 1.0 - w, f3));
  ray *= 0.82 + 0.18 * smoothstep(0.1, 0.3, abs(fract(u.y * 17.0 + 0.3 * mod(id, 3.0)) - 0.5)); float k = mod(id, n);
  vec2 p = vec2(x * 2.0, u.y * 13.0); float per = n * 2.0, v1 = 1.0 - smoothstep(0.0, 0.10, edges(p + vec2(0.0, 0.35 * f), vec2(per, 64.0))), v2 = 1.0 - smoothstep(0.0, 0.16, edges(p * 3.0, vec2(per * 3.0, 192.0))); float vein = max(v1 * 0.26, v2 * 0.13);
  float mott = shFbm(vec2(mod(x, n) * 1.3, u.y * 9.0)); float thick = max(ray, vein * (1.0 - ray)) ; thick = clamp(thick * 0.92 + 0.13 * mott + 0.25 * smoothstep(0.35, 0.0, u.y), 0.0, 1.0);
  float hole = 0.0, r1 = shHash(vec2(k, 5.0)), r2 = shHash(vec2(k, 9.0)); float edge = 0.985 - (0.05 + 0.07 * r1 + (uKind == 1 ? 0.08 : 0.0)) * sqrt(max(0.0, 1.0 - f * f)) - 0.02 * shNoise(vec2(x * 9.0, 2.0)); if (r2 > 0.72) edge -= 0.30 * smoothstep(0.35, 0.0, abs(f - 0.35)) * r1; hole = step(edge, u.y);
  if (r1 > 0.70) { vec2 c = vec2(fract(x) - 0.5, (u.y - 0.45 - 0.3 * r2) * 6.0); hole = max(hole, step(length(c * vec2(1.0, 0.6)) + 0.12 * shNoise(u * 90.0), 0.10 + 0.10 * r2)); }
  return vec2(thick, 1.0 - hole);
}
void main() { vec2 u = gl_FragCoord.xy / uSize, e = 1.0 / uSize; vec2 c = web(u); vec2 g = vec2(web(u + vec2(e.x, 0.0)).x - web(u - vec2(e.x, 0.0)).x, web(u + vec2(0.0, e.y)).x - web(u - vec2(0.0, e.y)).x) * vec2(1.4, 0.8); o0 = vec4(clamp(g, -0.5, 0.5) + 0.5, c.x, c.y); }`;

export function buildFins(baker, noise, radius, shadow, group) {
  const map = (kind, w, h) => { const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { uKind: { value: kind }, uSize: { value: new THREE.Vector2(w, h) } }, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: noise + MAP, depthTest: false, depthWrite: false }), rt = baker.rt(w, h, THREE.UnsignedByteType, { mips: true, wrapS: kind ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping }); baker.run(m, rt); baker.old.push(m); return rt.texture; };
  const tFan = map(0, 2048, 512), tRib = map(1, 1024, 512), time = LIT_UNIFORMS.uTime;
  // six fins in one mesh
  const pos = [], fin = [], idx = []; const NU = [150, 70, 110], NV = [26, 16, 22];
  FINS.forEach((F, k) => { for (const sg of [1, -1]) for (const side of [1, -1]) { const b = pos.length / 3, row = 2 + (k * 2 + (sg > 0 ? 0 : 1)) * 2; for (let i = 0; i <= NU[k]; i++) for (let j = 0; j <= NV[k]; j++) { pos.push(i / NU[k], (j / NV[k]) ** 1.35, side); fin.push(row, k, sg, F.len); } for (let i = 0; i < NU[k]; i++) for (let j = 0; j < NV[k]; j++) { const a = b + i * (NV[k] + 1) + j, c = a + NV[k] + 1; idx.push(a, c, a + 1, c, c + 1, a + 1); } } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aFin', new THREE.Float32BufferAttribute(fin, 4)); g.setIndex(idx);
  const mk = (geo, vert, tex) => { const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...LIT_UNIFORMS, uTimeV: time, tFin: { value: tex }, tHide: CU.tHide, tWater: CU.tWater }, vertexShader: vert, fragmentShader: FRAG })); m.frustumCulled = false; group.add(m); shadow.add(geo, vert, { ...BASE_UNIFORMS, uTimeV: time, tFin: { value: tex } }, 'varying vec4 vF; uniform sampler2D tFin; void main(){ if (texture(tFin, vF.xy).w < 0.42) discard; gl_FragColor = vec4(1.0); }'); return m; };
  const fins = mk(g, FIN_VERT, tFan);
  // ribbon on the back, a lower one under the tail
  const rp = [], rr = [], ri = []; const strip = (s0, s1, n, dir, H, m = 12) => { const b = rp.length / 3; for (let i = 0; i <= n; i++) { const s = s0 + (s1 - s0) * i / n, x = i / n, R = radius(s, dir); for (let j = 0; j <= m; j++) { rp.push(s, j / m, dir); rr.push(R - 1.2, H(x)); } } for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = b + i * (m + 1) + j, c = a + m + 1; ri.push(a, c, a + 1, c, c + 1, a + 1); } };
  const up = (x, a) => Math.min(1, x / a) ** 1.2;
  strip(0.425, 0.985, 520, 0, x => (9 + 33 * Math.sin(Math.PI * Math.min(1, x * 0.92 + 0.02)) ** 0.8) * up(x, 0.10) * (1 + 0.10 * Math.sin(x * 43) + 0.06 * Math.sin(x * 97)) * Math.min(1, (1 - x) / 0.05 + 0.25));
  for (const d of [1.72, -1.72]) strip(0.285, 0.955, 420, d, x => 15 * Math.sin(Math.PI * Math.min(1, x * 0.96 + 0.03)) ** 0.6 * up(x, 0.08) * (1 + 0.28 * Math.sin(x * 57 + d) + 0.18 * Math.sin(x * 131)) * (1 - 0.35 * x) + 0.5, 6);
  strip(0.66, 0.985, 300, Math.PI, x => 24 * Math.sin(Math.PI * Math.min(1, x * 0.9 + 0.04)) * up(x, 0.16) * (1 + 0.12 * Math.sin(x * 31)) + 1);
  const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); r.setAttribute('aR', new THREE.Float32BufferAttribute(rr, 2)); r.setIndex(ri);
  return { fins, ribbon: mk(r, RIB_VERT, tRib) };
}
