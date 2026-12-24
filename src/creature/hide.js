// The hide material, and the wet lighting that everything growing on it shares.
import * as THREE from 'three';
import { U, GLSL_SPINE, GLSL_NOISE, SPINE_N } from '../core/shared.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { TAIL_N, TAIL_EXTRA } from './motion.js';

export const CU = { // uniforms shared by all creature materials
  uSpineTex: U.uSpineTex, uAux: { value: null }, uTail: { value: null }, uHeart: { value: 0 },
  uMapA: { value: null }, uMapB: { value: null }, uWrinkle: { value: null }, uPore: { value: null }, uWater: { value: null },
};
// The spine, carried on past the tail tip for trailing fins. uAux: bend toward right, bend toward up, wetness, sideways lag.
export const GLSL_BODY = GLSL_SPINE + /* glsl */`
uniform highp sampler2D uAux, uTail;
vec4 crTailRow(float f, int row) { int i = int(min(floor(f), ${(TAIL_N - 1).toFixed(1)})); float t = f - float(i); vec4 b = texelFetch(uTail, ivec2(i, row), 0), c = texelFetch(uTail, ivec2(i + 1, row), 0), a = i > 0 ? texelFetch(uTail, ivec2(i - 1, row), 0) : 2.0 * b - c, d = i < ${TAIL_N - 1} ? texelFetch(uTail, ivec2(i + 2, row), 0) : 2.0 * c - b;
  float t2 = t * t, t3 = t2 * t; return 0.5 * (2.0 * b + (c - a) * t + (2.0 * a - 5.0 * b + 4.0 * c - d) * t2 + (3.0 * b - a - 3.0 * c + d) * t3); }
SpineFrame crFrame(float s) { if (s <= 1.0) return shSpine(s); float f = clamp((s - 1.0) * ${(SPINE_N - 1).toFixed(1)}, 0.0, ${TAIL_N.toFixed(1)}); SpineFrame o; vec4 p = crTailRow(f, 0), t = crTailRow(f, 1), u = crTailRow(f, 2);
  o.pos = p.xyz; o.scale = p.w; o.tan = normalize(t.xyz); o.stretch = t.w; o.up = normalize(u.xyz - o.tan * dot(u.xyz, o.tan)); o.right = cross(o.tan, o.up); o.vel = vec3(0.0); return o; }
vec4 crAux(float s) { return texture(uAux, vec2((clamp(s, 0.0, 1.0) * ${(SPINE_N - 1).toFixed(1)} + 0.5) / ${SPINE_N.toFixed(1)}, 0.5)); }
vec3 crWorld(SpineFrame f, vec3 o) { return f.pos + (f.right * o.x + f.up * o.y) * f.scale + f.tan * o.z; }
vec3 crDir(SpineFrame f, vec3 n) { return f.right * n.x + f.up * n.y + f.tan * n.z; }
`;
export const GLSL_WET = GLSL_LIGHT + /* glsl */`
float crGgx(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159 * d * d); }
float crVis(float nl, float nv, float a) { return 0.5 / max(mix(2.0 * nl * nv, nl + nv, a), 1e-3); }
// What a wet surface mirrors: sky above, sunlit cloud below.
vec3 crMirror(vec3 r) { r = normalize(r); vec3 up = shSky(normalize(vec3(r.x, max(r.y, 0.015), r.z))), dn = shAmbient(vec3(0.0, 1.0, 0.0)) * 0.55 + shSunColor() * 0.035 + up * 0.25; return mix(up, dn, smoothstep(0.06, -0.22, r.y)); }
// Rough skin under a thin sheet of water. n: skin normal, nf: smoother water normal, nb: the big shape (for shadow side).
vec3 crShade(vec3 alb, vec3 n, vec3 nf, vec3 nb, vec3 v, vec3 wp, float rough, float roughF, float film, float ao, float warm) {
  ao = clamp(ao, 0.0, 1.0); film = clamp(film, 0.0, 1.0); // edge samples can carry values past their range, and pow() of a negative is NaN
  vec3 l = uSunDir, h = normalize(l + v); float sh = shCloudShadow(wp) * smoothstep(-0.10, 0.12, dot(nb, l)), nv = clamp(dot(n, v), 0.02, 1.0), nl = dot(n, l), nld = mix(nl, dot(nf, l), 0.7);
  float micro = clamp(max(nld, 0.0) + 2.0 * ao * ao - 1.0, 0.0, 1.0) ; micro = mix(micro, 1.0, ao * ao); vec3 sun = shSunColor() * sh;
  vec3 dif = max(vec3(nld + warm * vec3(0.075, 0.030, 0.018)) / (1.0 + warm * vec3(0.075, 0.030, 0.018)), 0.0) * micro; vec3 bounce = pow(vec3(ao), vec3(1.0, 1.12, 1.18));
  vec3 c = alb * (sun * dif * 0.3183 * 3.1416 + shAmbient(n) * bounce);
  float so = clamp(pow(nv + ao, 1.5) - 1.0 + ao, 0.0, 1.0), nlc = max(nl, 0.0);
  float a = rough * rough, vh = clamp(dot(v, h), 0.0, 1.0), F = 0.04 + 0.96 * pow(1.0 - vh, 5.0); vec3 sk = sun * min(crGgx(clamp(dot(n, h), 0.0, 1.0), a) * crVis(nlc, nv, a) * F, 5.0) * nlc * micro * 3.1416 * 0.8;
  float fr = 0.04 + (max(1.0 - rough, 0.04) - 0.04) * pow(1.0 - nv, 3.6); vec3 rs = reflect(-v, n); sk += mix(shAmbient(rs), crMirror(rs), 0.6) * fr * so;
  float nvf = clamp(dot(nf, v), 0.02, 1.0), nlf = max(dot(nf, l), 0.0), af = roughF * roughF, Ff = 0.035 + (max(1.0 - roughF, 0.04) - 0.035) * pow(1.0 - nvf, 4.0);
  vec3 wt = sun * min(crGgx(clamp(dot(nf, h), 0.0, 1.0), af) * crVis(nlf, nvf, af) * (0.035 + 0.965 * pow(1.0 - vh, 5.0)), 9.0) * nlf * micro * 3.1416 + crMirror(reflect(-v, nf)) * Ff * so;
  return mix(c + sk, c * (1.0 - Ff) + sk * 0.25 + wt, film); }
// Extra roughness where the normal changes faster than the pixels can show: stops sparkle in the distance.
float crCalm(vec3 n, float rough) { vec3 a = dFdx(n), b = dFdy(n); return sqrt(sqrt(min(rough * rough * rough * rough + min(0.6 * (dot(a, a) + dot(b, b)), 0.22), 1.0))); }
`;

const VERT = GLSL_BODY + /* glsl */`
attribute vec2 aST; attribute vec2 aLa; // aLa: arc length, relief height
varying vec3 vW, vN, vT, vUp, vR; varying vec2 vST; varying vec3 vPose;
void main() { SpineFrame f = crFrame(aST.x); vec4 x = crAux(aST.x); float bend = x.x * position.x + x.y * position.y;
  vW = crWorld(f, position); vN = normal; vT = f.tan; vUp = f.up; vR = vec3(position.xy - normal.xy * aLa.y, aLa.x); // detail hangs on the smooth body, or it would fold back on itself in every groove
  vST = aST; vPose = vec3(bend - (f.stretch - 1.0) * 0.8, x.z, bend);
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;

const FRAG = GLSL_NOISE + GLSL_WET + /* glsl */`
uniform sampler2D uMapA, uMapB, uWrinkle, uPore, uWater; uniform float uHeart;
varying vec3 vW, vN, vT, vUp, vR; varying vec2 vST; varying vec3 vPose;
#ifdef LID
varying vec2 vLid;
#endif
vec4 tri(sampler2D t, vec3 p, float size, vec2 w, vec3 tz, out vec3 g) { vec2 a = p.zy / size, b = p.zx / size; vec4 A = texture2D(t, a), B = texture2D(t, b + 0.37); vec2 ga = (A.rg - 0.5) * 2.5, gb = (B.rg - 0.5) * 2.5;
  g = w.x * (tz * ga.x + vec3(0.0, ga.y, 0.0)) + w.y * (tz * gb.x + vec3(gb.y, 0.0, 0.0)); return A * w.x + B * w.y; }
void main() {
  vec3 N = normalize(vN), T = normalize(vT), Up = normalize(vUp - T * dot(vUp, T)), Rt = cross(T, Up); vec3 V = normalize(uCamPos - vW);
  vec3 tth = normalize(cross(N, vec3(0.0, 0.0, 1.0)) + vec3(1e-4, 0.0, 0.0)), tz = cross(N, tth); vec2 uv = vec2(vST.x * (1.6 - 0.6 * vST.x), vST.y / 6.2831853 + 0.5);
  vec4 A = texture2D(uMapA, uv), B = texture2D(uMapB, uv); vec2 gm = (A.rg - 0.5) * 3.2; float varM = max(A.a * 4.0 - dot(gm, gm), 0.0), ao = A.b;
#ifdef LID
  gm = vec2(0.0); varM = 0.0; ao = vLid.y;
#endif
  vec2 bw = pow(abs(N.xy) + 0.01, vec2(5.0)); bw /= bw.x + bw.y;
  // Wrinkles close up where the body bends inward and pull flat where it stretches.
  float squeeze = clamp(1.0 + vPose.x * 7.5, 0.35, 2.1), crust = smoothstep(0.25, 0.65, B.g), moss = smoothstep(0.15, 0.6, B.b), woundIn = smoothstep(0.1, 0.45, B.a), rib = smoothstep(0.55, 0.95, B.a);
  vec3 g1, g2, g3, g4; vec3 p = vR; vec4 w0 = tri(uWrinkle, p + 31.0, 171.0, bw, tz, g4), w1 = tri(uWrinkle, p, 36.0, bw, tz, g1), w2 = tri(uWrinkle, p.xyz * 1.0 + 7.0, 11.3, bw, tz, g2), w3 = tri(uPore, p, 5.0, bw, tz, g3);
  float vary = w0.b, bald = smoothstep(0.35, 0.8, B.r); float soft = (1.0 - 0.75 * moss) * (1.0 - 0.45 * bald) * mix(0.75, 1.25, vary);
  vec3 Gm = tz * gm.x * mix(1.0, squeeze, 0.35) + tth * gm.y;
  vec3 Gd = (g1 * 0.70 * squeeze + g2 * 0.34 * squeeze + g3 * 0.26) * soft + g4 * 0.35; float steep = smoothstep(0.35, 1.0, length(gm)); Gd *= (1.0 - 0.75 * steep) * (1.0 + 0.9 * crust) * mix(0.38, 1.0, smoothstep(0.06, 0.50, abs(dot(Rt * N.x + Up * N.y + T * N.z, uSunDir))));
  vec3 G = Gm + Gd; G -= N * dot(N, G); vec3 Gf = Gm * 0.92 + Gd * 0.42; Gf -= N * dot(N, Gf);
  // Water runs from the back down both flanks, and tailward when the body climbs.
  float climb = abs(T.y); vec3 gw = vec3(0.0); float side = vST.y < 0.0 ? -1.0 : 1.0; vec4 f1 = texture2D(uWater, vec2(vR.z / 44.0, abs(vST.y) * 1.15 - uTime * 0.11)), f2 = texture2D(uWater, vec2(vST.y * 1.3, vR.z / 52.0 - uTime * 0.13));
  float run = mix(f1.b, f2.b, smoothstep(0.35, 0.75, climb)), wet = vPose.y; vec2 wg = mix((f1.rg - 0.5) * 2.5, (f2.gr - 0.5) * 2.5, smoothstep(0.35, 0.75, climb)); wg.y *= side;
  float pool = (1.0 - ao) * 0.9 + (0.5 - w1.b) * 0.5 + (vary - 0.5) * 0.9, streams = smoothstep(0.30, 0.62, run + (wet - 0.72) * 0.9), lie = 0.50 * wet + 0.42 * pool + 0.42 * streams * wet + 0.30 * (w2.b - 0.5) + 0.16 * (w3.b - 0.5), film = clamp(0.30 * wet + 0.80 * smoothstep(0.40, 0.50, lie), 0.0, 1.0), sheet = smoothstep(0.40, 0.50, lie);
  film *= (1.0 - 0.85 * moss) * (1.0 - 0.55 * crust); Gf += (tz * wg.x + tth * wg.y) * 0.42 * streams * wet; Gf -= Gd * 0.24 * sheet; Gf += g4 * 0.10; Gf -= N * dot(N, Gf);
  vec3 nr = normalize(N - G), nw = normalize(N - Gf); vec3 n = Rt * nr.x + Up * nr.y + T * nr.z, nf = Rt * nw.x + Up * nw.y + T * nw.z, nb = Rt * N.x + Up * N.y + T * N.z;
  if (dot(n, V) < 0.02) n = normalize(n + V * (0.02 - dot(n, V))); if (dot(nf, V) < 0.02) nf = normalize(nf + V * (0.02 - dot(nf, V)));
  // Colour: near-black slate, clouded with grey-blue; healed tissue and belly patches are pale and faintly pink.
  float mott = w0.b * 0.6 + w1.b * 0.4, spots = smoothstep(0.62, 0.80, w3.b * 0.5 + w0.a * 0.4 + w2.b * 0.3);
  vec3 alb = mix(vec3(0.0048, 0.0062, 0.0082), vec3(0.0165, 0.0215, 0.0280), smoothstep(0.3, 0.85, mott)); alb *= mix(0.75, 1.12, mix(smoothstep(0.35, 0.85, w1.b), 0.5, steep)) * mix(0.8, 1.12, mix(w3.b, 0.5, steep));
  vec3 pale = mix(vec3(0.115, 0.115, 0.118), vec3(0.23, 0.222, 0.215), w2.b); alb = mix(alb, pale, B.r * mix(0.45, 1.0, mix(w2.b, 0.6, steep)) * 0.92);
  alb = mix(alb, vec3(0.095, 0.086, 0.068) * mix(0.45, 1.5, w3.b * w2.b), crust); float olive = smoothstep(0.45, 0.8, w0.b + (1.0 - ao) * 0.7) * smoothstep(0.1, 0.8, -cos(vST.y) * -1.0 + 0.4); alb = mix(alb, vec3(0.040, 0.044, 0.018), 0.35 * olive * (1.0 - B.r));
  vec3 green = mix(vec3(0.020, 0.032, 0.008), vec3(0.085, 0.092, 0.024), smoothstep(0.3, 0.85, w2.b * 0.6 + w0.b * 0.5)); green = mix(green, vec3(0.115, 0.085, 0.035), smoothstep(0.62, 0.85, w1.b * 0.5 + vary * 0.5) * 0.6); alb = mix(alb, green * mix(0.5, 1.25, w3.b), moss);
  vec3 emit = vec3(0.0); float deep = 0.0;
  if (woundIn > 0.0) { vec3 flesh = mix(vec3(0.085, 0.011, 0.008), vec3(0.16, 0.035, 0.022), w2.b), bone = vec3(0.20, 0.145, 0.095) * mix(0.25, 1.1, smoothstep(0.35, 0.8, w1.b * w2.b * 1.7)); alb = mix(alb, mix(flesh, bone, rib), woundIn); float core = smoothstep(0.52, 1.0, shFbm(p * vec3(0.10, 0.10, 0.16) + 3.0) * 1.1 + 0.22); deep = smoothstep(0.55, 1.0, woundIn) * (1.0 - rib) * core * (0.25 + 0.75 * smoothstep(0.75, 0.30, w1.b)); emit = vec3(0.62, 0.075, 0.018) * uHeart * deep; alb *= mix(1.0, 0.30 + 0.9 * w1.b * core, woundIn);  film = mix(film, 0.85, woundIn); }
  alb *= mix(1.0, 0.70, film * (1.0 - woundIn));
  float rough = mix(0.36, 0.50, w2.b); rough = mix(rough, 0.80, max(crust, moss)); float vd = varM * 0.5 + max(w1.a - dot(g1, g1), 0.0) * 0.30 * squeeze + max(w3.a - dot(g3, g3), 0.0) * 0.12; rough = sqrt(sqrt(min(pow(rough, 4.0) + vd * 0.35, 0.9))); rough = crCalm(n, rough);
  float roughF = sqrt(sqrt(min(pow(mix(0.27, 0.13, sheet), 4.0) + varM * 0.10 + vd * 0.035, 0.6))); roughF = crCalm(nf, roughF);
  float cav = ao * mix(1.0, smoothstep(0.1, 0.75, w1.b), 0.45 * clamp(squeeze, 0.5, 1.6)) * mix(1.0, smoothstep(0.0, 0.7, w3.b), 0.3);
  vec3 c = crShade(alb, n, nf, nb, V, vW, rough, roughF, film, cav, 1.0 + 2.0 * woundIn + 1.5 * moss) + emit; c = clamp(c, 0.0, 40.0);
  gl_FragColor = vec4(shAtmosphere(c, vW), 1.0);
}`;
export function hideMaterial(defines = {}, vertexShader = VERT) { return new THREE.ShaderMaterial({ defines, uniforms: { ...LIGHT_UNIFORMS, ...CU }, vertexShader, fragmentShader: FRAG }); }
