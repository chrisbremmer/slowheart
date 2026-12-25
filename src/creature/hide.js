// The hide: one skinned surface with its relief in the mesh, and a wet, scarred, overgrown material on it.
import * as THREE from 'three';
import { GLSL_WARP, L, EYE, crowd, warpU, unwarpU, sectionRadius } from './shape.js';
import { CU, LIT_UNIFORMS, GLSL_ATTACH, GLSL_LIT, GLSL_SKIN } from './common.js';
import { GROWN, GLSL_GROWN } from './growth.js';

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
export const HIDE_SHADE = GLSL_LIT + GLSL_SKIN + GLSL_WARP + GLSL_GROWN + /* glsl */`
varying vec3 vW, vT, vUp, vQ; varying vec4 vS;
uniform sampler2D tNrm, tMask, tMore, tTone, tSkin, tFilm; uniform vec4 uRect; uniform float uWin, uHeart; uniform highp sampler2D uExtra; const vec2 EYE_AT = vec2(${EYE.a.toFixed(1)}, ${EYE.theta.toFixed(4)});
float dryAt(float s) { float f = s * 127.0; int i = int(f); return mix(texelFetch(uExtra, ivec2(i, 0), 0).w, texelFetch(uExtra, ivec2(min(i + 1, 127), 0), 0).w, fract(f)); }
// Repeating detail laid on from the side, from above and from the front of the resting body, so nothing stretches or seams. q1, q2: how far q moves from pixel to pixel.
vec4 tri(sampler2D t, vec3 q, vec3 q1, vec3 q2, vec3 w, float inv, vec3 A, vec3 X, vec3 Y, inout vec3 G, float amt) {
  vec4 r = vec4(0.0), c; q *= inv; q1 *= inv; q2 *= inv;
  if (w.x > 0.0) { c = textureGrad(t, q.xy, q1.xy, q2.xy); r += c * w.x; c.xy = c.xy * 2.0 - 1.0; G += amt * w.x * (A * c.x + Y * c.y); }
  if (w.y > 0.0) { c = textureGrad(t, q.xz + 0.37, q1.xz, q2.xz); r += c * w.y; c.xy = c.xy * 2.0 - 1.0; G += amt * w.y * (A * c.x + X * c.y); }
  if (w.z > 0.0) { c = textureGrad(t, q.zy + 0.71, q1.zy, q2.zy); r += c * w.z; c.xy = c.xy * 2.0 - 1.0; G += amt * w.z * (X * c.x + Y * c.y); }
  return r;
}
// Drops and the smallest facets of the water, one by one. The skin is divided into cells three pixels wide, each with one facet that leans its own way and flashes for as long as it
// throws the sun (x) or the bright rim of the sky (y) at the eye. Cells of two sizes fade into each other as the distance changes. q: metres on the skin, hs, hk: the slopes that throw them.
vec2 glints(vec2 q, vec2 hs, vec2 hk, float px, float many, mat2 toPx) {
  float l = log2(max(px * 2.8, 0.06)), k = floor(l); vec2 sum = vec2(0.0);
  for (int i = 0; i < 2; i++) { float z = exp2(k + float(i)); vec2 g = q / z, c = floor(g); vec3 r = shHash3(vec3(c + 0.5, k + float(i) + 31.5)); if (r.z > many) continue; float big = fract(r.z * 17.3), u = min(r.y, 0.985); vec2 at = c + 0.5 + 0.5 * (vec2(fract(r.x * 37.3), fract(r.x * 93.7)) - 0.5), lean = sqrt(u / (1.0 - u)) * vec2(cos(6.2832 * r.x), sin(6.2832 * r.x)), a = 0.17 * lean - hs, b = 0.40 * lean - hk;
    sum += (i == 0 ? 1.0 - l + k : l - k) * smoothstep(1.7, 0.5, length(toPx * ((g - at) * z)) / (0.6 + 0.8 * big)) * (0.15 + 0.85 * big * big) * vec2(exp(-dot(a, a) / 0.006), exp(-dot(b, b) / 0.06)); }
  return sum;
}
// The whole shading of the hide at this fragment. limb: 0 on the body, rising to 1 along a shoulder that grows out of it, where Nl is the way the surface faces.
vec3 hideShade(vec3 Nl, float limb) {
  float s = vS.x, th = vS.y, a = vQ.x, at = abs(th), onBody = 1.0; vec2 uv = uWin > 0.5 ? (vec2(a, th) - uRect.xy) / (uRect.zw - uRect.xy) : vec2(shWarpU(s), th / 6.28318531 + 0.5);
  vec3 T = normalize(vT), Y = normalize(vUp - T * dot(vUp, T)), X = cross(T, Y), A = -T, rad = Y * cos(th) + X * sin(th), aro = X * cos(th) - Y * sin(th), V = uCamPos - vW; float dist = length(V); V /= dist; vec3 SA = A;
  if (limb > 0.0) { onBody = 1.0 - smoothstep(0.10, 0.65, limb); rad = normalize(mix(rad, Nl, smoothstep(0.0, 0.45, limb))); SA = normalize(A - rad * dot(A, rad)); aro = normalize(aro - rad * dot(aro, rad) - SA * dot(aro, SA)); }
  vec3 q1 = dFdx(vQ), q2 = dFdy(vQ); float px = max(length(q1), length(q2)); // metres of skin under one pixel, at its longest
  float farN = smoothstep(0.30, 0.90, px); // the baked ridges, a few pixels wide from there, would stand as streaks in the sheen: they melt into the next coarser copies of the map and widen the sheen instead
  vec4 nm = texture(tNrm, uv, 2.2 * farN), m = texture(tMask, uv), e = texture(tMore, uv), tn = texture(tTone, uv); float gao = 1.0; grown(s, th, a, dist, m, gao); if (limb > 0.0) { nm.xy *= onBody; nm.w = mix(1.0, nm.w, onBody); m *= onBody; e *= onBody; gwn *= onBody; }
  float squeeze = clamp(vS.w * 4.0, -0.7, 1.0), moss = m.y, enc = m.w, scar = smoothstep(0.22, 0.85, m.x), ao = nm.w * gao; nm.xy *= 0.86 + 0.28 * squeeze; // folds deepen on the inside of a bend
  vec3 N0 = normalize(-SA * nm.x + aro * nm.y + rad * sqrt(max(0.03, 1.0 - min(dot(nm.xy, nm.xy), 0.97)))), w = abs(vec3(dot(N0, X), dot(N0, Y), dot(N0, T)));
  w = pow(w, vec3(7.0)); w /= w.x + w.y + w.z; w = max(w - 0.06, 0.0); w /= w.x + w.y + w.z; // rarely more than two projections at once
  float fB = 1.0 - smoothstep(30.0, 130.0, dist), bald = 1.0 - onBody, soft = (1.0 - 0.85 * moss) * (1.0 - 0.5 * enc), eyeD = length(vec2(a - EYE_AT.x, (at - EYE_AT.y) * vS.z)), lids = 1.0 - smoothstep(13.0, 44.0, eyeD); // the lids are the smoothest skin it has
  // ---- fine relief: ridges, then pores ----
  vec3 G = vec3(0.0), Gm = vec3(0.0), Gf = vec3(0.0); float amp = soft * (1.0 - 0.80 * lids) * (1.0 + 0.2 * squeeze) * (1.0 - 0.55 * scar) * (1.0 - 0.92 * smoothstep(0.05, 0.45, m.z)) * mix(0.55, 1.0, smoothstep(120.0, 260.0, a)); vec4 d1 = tri(tHide, vQ, q1, q2, w, 1.0 / 36.0, A, X, Y, G, 1.35 * amp), d2 = vec4(0.5);
#if QUAL > 0 && !defined(LIMB) // a shoulder also reads its fin's map; with the close skin it would need 17 textures, and three.js warns above 16
  if (fB > 0.01) d2 = tri(tSkin, vQ, q1, q2, w, 1.0 / 5.0, A, X, Y, G, fB * soft * (1.0 - 0.6 * lids) * (0.85 - 0.3 * m.z));
#endif
  // From far off the ridges are not drawn larger to stay in sight: a whale seen whole shows no grain at all, only its gloss (see 'lost' below).
  vec4 ms = vec4(0.5); if (moss > 0.02) ms = tri(tMoss, vQ, q1, q2, w, 1.0 / 5.5, A, X, Y, Gm, 0.62 * (1.0 - smoothstep(200.0, 700.0, dist)));
  G += Gm * smoothstep(0.1, 0.6, moss); vec3 N = normalize(N0 - (G - N0 * dot(G, N0)));
  // ---- colour of the skin itself: black, hardly any pattern. Patches differ in how wet they are, not in paint ----
  float wound = smoothstep(0.34, 0.62, m.z + 0.30 * (d1.z - 0.5) + 0.35 * (d2.z - 0.5) * fB), crease = d1.w * amp, byEye = 1.0 - smoothstep(35.0, 90.0, eyeD), old = (1.0 - moss) * (1.0 - byEye);
  vec3 white = vec3(0.235, 0.262, 0.305), alb = skinAlbedo(1.5 * (tn.y - 0.35) + 0.5 * (d1.z - 0.5)); float pale = smoothstep(0.28, 0.72, tn.x + 0.55 * (d1.z - 0.5) + 0.30 * (d2.z - 0.5)) * old * (1.0 - 0.9 * e.w);
  alb = mix(alb, white * (0.45 + 0.9 * d1.z), 0.80 * pale);
  vec4 wv = tri(tFilm, vQ, q1, q2, w, 1.0 / 32.0, A, X, Y, Gf, 1.0); // the film of water, and in w the rings where barnacles sat
  float ring = smoothstep(0.25, 0.75, tn.w + 0.4 * (d1.z - 0.5)) * wv.w * (1.0 - moss) * (1.0 - max(m.z, e.z)) * onBody;
  alb = mix(alb, vec3(0.0045, 0.0055, 0.0080), 0.75 * e.w); alb = mix(alb, white * (0.45 + 0.7 * d1.z), clamp(scar * (0.5 + 0.5 * d1.z) * 0.62, 0.0, 0.9)); alb = mix(alb, white * 1.7, clamp(1.4 * ring, 0.0, 0.92));
  // round a colony the skin is scarred pale; between the shells lies a crust of small ones, tan with cream tips
  if (gwn.y + gwn.w > 0.01) { vec4 c = texture(tMoss, vec2(a, th * vS.z) / 5.3); float far = smoothstep(150.0, 600.0, dist), k = gwn.w * 0.72 + 1.00 * (d1.z - 0.5) + 0.80 * (c.z - 0.5) * (1.0 - 0.6 * far), crust = smoothstep(0.54, 0.70, k), tip = (0.30 + 0.45 * c.w) * (0.25 + 0.95 * smoothstep(0.30, 0.70, 0.5 * d1.z + 0.5 * c.z));
    alb = mix(alb, white * (0.30 + 0.9 * d1.z), 0.42 * gwn.y * smoothstep(0.30, 0.80, d1.z + 0.35 * (gwn.y - 0.5) + 0.25 * (d1.w - 0.3)) * (1.0 - crust)); alb = mix(alb, mix(mix(vec3(0.016, 0.016, 0.017), vec3(0.25, 0.245, 0.235), tip), vec3(0.085, 0.081, 0.077), far), 0.95 * crust); N = normalize(N - crust * (1.0 - far) * 1.2 * ((c.x - 0.5) * SA + (c.y - 0.5) * aro)); enc = max(enc, crust); }
  vec3 mc = mix(vec3(0.030, 0.046, 0.013), vec3(0.092, 0.112, 0.032), ms.z); mc = mix(mc, vec3(0.105, 0.070, 0.032), 0.75 * smoothstep(0.50, 0.66, 0.6 * tn.y + 0.4 * d1.z)); /* rust */ mc *= mix(1.0, 0.55, ms.w); alb = mix(alb, mc, smoothstep(0.08, 0.55, moss + 0.35 * (ms.z - 0.5)));
  alb = mix(alb, vec3(0.012, 0.007, 0.008), e.x * 0.85); alb = mix(alb, vec3(0.050, 0.028, 0.028), 0.5 * e.z);
  float bone = e.y * smoothstep(0.25, 0.60, e.y * 0.7 + 0.5 * (d1.z - 0.3) + 0.3 * (d2.z - 0.5)); alb = mix(alb, vec3(0.022, 0.0075, 0.0075) * (0.35 + 1.3 * d1.z) * (0.5 + d2.z) * mix(1.0, 0.5, crease), wound); alb = mix(alb, vec3(0.105, 0.092, 0.074) * (0.30 + 0.9 * d1.z) * mix(1.0, 0.45, crease), bone * 0.9);
  float raw = max(smoothstep(0.03, 0.35, e.z), smoothstep(0.02, 0.20, m.z)) * (1.0 - bone); alb = mix(alb, mix(vec3(0.080, 0.052, 0.055), vec3(0.030, 0.012, 0.013), smoothstep(0.30, 0.70, d1.z + 0.3 * crease)) * (0.45 + 1.1 * d2.z), raw * 0.85);
  // ---- water: thick, still sheets with a hard edge; between them skin that is only damp ----
  float age = dryAt(s), fresh = exp(-age / 9.0) * step(age, 90.0), bare = clamp(1.0 - moss * 1.2, 0.0, 1.0) * (1.0 - 0.7 * enc) * (1.0 - bone);
  float lie = (tn.z - 0.5) * 0.8 + (wv.z - 0.5) * 1.3 + 0.10 * fresh - 0.10 - 1.2 * lids, ed = max(0.012, 0.9 * fwidth(lie)), film = bare * mix(smoothstep(-ed, ed, lie), clamp(0.70 + 0.25 * fresh + 1.6 * (tn.z - 0.5), 0.10, 1.0), smoothstep(50.0, 260.0, dist)) * (1.0 - 0.6 * max(wound, raw)); // from afar the sheets run together into broad wet and drier reaches, and what has just come up streams with water
  vec3 Gw = Gf + G * mix(0.45, 0.10, smoothstep(0.0, 0.22, lie)), Nf = normalize(N0 - (Gw - N0 * dot(Gw, N0)));
  // ---- light ----
  vec3 Lp = vec3(dot(uSunDir, SA), dot(uSunDir, aro), dot(uSunDir, rad)); float sun = shCloudShadow(vW) * smoothstep(-0.32, -0.10, Lp.z); if (sun > 0.01) sun *= selfShadow(vW, N0);
  if (sun > 0.01 && onBody > 0.5) { vec2 gx = dFdx(uv), gy = dFdy(uv); for (int i = 0; i < 2; i++) { float t = i == 0 ? 3.0 : 11.0; vec2 du = uWin > 0.5 ? vec2(Lp.x * t, Lp.y * t / vS.z) / (uRect.zw - uRect.xy) : vec2(Lp.x * t / (${L.toFixed(1)} * mix(0.45, 1.55, uv.x)), Lp.y * t / (vS.z * 6.2832)); float bl = i == 0 ? 4.0 : 8.0, hh = textureGrad(tNrm, uv + du, gx * bl, gy * bl).z - nm.z - max(Lp.z, 0.02) * t - Lp.y * Lp.y * t * t / (2.0 * vS.z); sun *= 1.0 - 0.9 * smoothstep(0.0, 0.25 * t + 0.6, hh); } }
  vec3 S = shSunColor() * sun; float nl = dot(N, uSunDir), nv = dot(N, V), wrap = max(0.0, (nl + 0.22) / 1.22);
  vec3 col = alb * (S * mix(vec3(max(nl, 0.0)), vec3(wrap, max(nl, 0.0), max(nl, 0.0)), 0.35 * (1.0 - moss)) + shAmbient(N) * ao); // red travels a little way under the skin
  if (moss > 0.02) col += moss * mc * S * (1.3 * pow(max(dot(-V, uSunDir), 0.0), 3.0) + 0.9 * pow(1.0 - clamp(nv, 0.0, 1.0), 3.0)) * wrap; // lit fuzz
  // Ridges too fine for the picture do not vanish: across them the light spreads out (lost.x), along them hardly at all.
  vec3 nx = dFdx(N), ny = dFdy(N), fx = dFdx(Nf), fy = dFdy(Nf); vec2 lost = amp * amp * vec2(0.004, 0.0012) * smoothstep(vec2(0.04, 0.12), vec2(0.70, 1.60), vec2(px)) + vec2(0.0030, 0.0004) * farN; float vS1 = min(0.2 * (dot(nx, nx) + dot(ny, ny)), 0.016), vS2 = min(0.2 * (dot(fx, fx) + dot(fy, fy)), 0.005);
  float occ = smoothstep(0.10, 0.85, ao) * (1.0 - 0.7 * e.w), dull = (1.0 - 0.75 * moss) * (1.0 - 0.6 * enc) * (1.0 - 0.8 * bone);
  if (film < 0.99) { vec2 v = 0.0012 + 0.016 * lids + lost + vS1; vec3 r = reflect(-V, N); float k = (1.0 - film) * dull * occ * (1.0 - 0.60 * crease), open = smoothstep(-0.45, 0.10, dot(r, rad));
    col += k * open * mirror(vW, r, 2.0 * sqrt(0.5 * (v.x + v.y))) * glazeSkin(nv); if (sun > 0.01) col += k * S * (min(sunSheen(N, SA, aro, V, v, 0.028), 5.0) + 0.4 * sunSheen(N, SA, aro, V, vec2(0.12), 0.035)); }
  if (film > 0.01) { vec3 r = reflect(-V, Nf); float open = smoothstep(-0.45, 0.10, dot(r, rad)); vec2 v = 0.00008 + 0.25 * lost + vS2; col = mix(col, col * 0.6, film); // skin under water is darker still
    col += film * occ * open * mirror(vW, r, 2.0 * sqrt(0.5 * (v.x + v.y))) * glazeFilm(dot(Nf, V)); if (sun > 0.01) col += film * occ * S * min(sunSheen(Nf, SA, aro, V, v, 0.028), 9.0); }
  { vec2 g1 = vec2(q1.x, dFdx(th) * vS.z), g2 = vec2(q2.x, dFdy(th) * vS.z); float det = g1.x * g2.y - g1.y * g2.x; vec3 back = normalize(vec3(-uSunDir.x, 0.10, -uSunDir.z)), side = normalize(mix(normalize(vec3(rad.x, 0.10, rad.z)), back, 0.4)), h = normalize(V + uSunDir), h2 = normalize(V + side); vec2 nh = max(vec2(dot(h, N0), dot(h2, N0)), 0.12); // the sky is brightest low down, all round
    float knot = smoothstep(0.46, 0.66, d1.z + 0.4 * (wv.z - 0.5)); // drops stand in groups
    if (bare > 0.02 && abs(det) > 1e-7) { vec2 lean = vec2(dot(G, SA), dot(G, aro)), f = glints(vec2(a, th * vS.z), vec2(dot(h, SA), dot(h, aro)) / nh.x + 0.6 * lean, vec2(dot(h2, SA), dot(h2, aro)) / nh.y + 0.6 * lean, px, sun > 0.01 ? 0.40 + 0.60 * knot : 0.005 + 0.07 * knot, mat2(g2.y, -g1.y, -g2.x, g1.x) / det); float k = bare * occ;
      col += k * (S * smoothstep(0.0, 0.12, dot(N0, uSunDir)) * 6.0 * f.x + mix(shSky(side), shAmbient(side), 0.5) * (0.35 + 0.5 * fresh) * f.y); } }
  // a slow heart, seen only through the thin flesh deep in the old wounds
  col += vec3(1.0, 0.13, 0.03) * uHeart * wound * (1.0 - bone) * smoothstep(-1.5, -6.0, nm.z) * (0.25 + 0.75 * smoothstep(0.35, 0.7, d1.z)) * 0.085;
  return max(col, 0.0);
}
`;
const FRAG = HIDE_SHADE + 'void main() { gl_FragColor = vec4(bodyAir(hideShade(vec3(0.0), 0.0), vW), 1.0); }';
export const hideDefines = () => ({ QUAL: CU.quality === 'low' ? 0 : 1 });
export const hideUniforms = (maps, rect = null) => ({ ...LIT_UNIFORMS, ...GROWN, tNrm: { value: maps.nrm }, tMask: { value: maps.mask }, tMore: { value: maps.extra }, tTone: { value: maps.tone }, tHide: CU.tHide, tSkin: CU.tSkin, tMoss: CU.tMoss, tFilm: CU.tFilm, uHeart: CU.uHeart, uRect: { value: new THREE.Vector4(...(rect || [0, 0, 1, 1])) }, uWin: { value: rect ? 1 : 0 } });
export const hideMaterial = (maps, rect = null) => new THREE.ShaderMaterial({ defines: hideDefines(), uniforms: hideUniforms(maps, rect), vertexShader: HIDE_VERT, fragmentShader: FRAG });

// The body in lengthwise pieces. Each piece keeps full detail on its two end rings, so pieces at different detail always meet.
export function buildBody(grid, maps, group) {
  // Along the rim of the eye windows three points in four lie on a straight line, so the rim is the same at every level of detail.
  for (const q of [EYE_WIN(1), EYE_WIN(-1)]) { const I = a => Math.round(warpU(a / L) * S), J = t => Math.round((t / (Math.PI * 2) + 0.5) * T), row = (S + 1) * 4, ease = (k, d) => { for (let n = 1; n < 4; n++) grid[k + n * d] = grid[k] + (grid[k + 4 * d] - grid[k]) * n / 4; };
    for (const i of [I(q[0]), I(q[2])]) for (let j = J(q[1]); j < J(q[3]); j += 4) ease(j * row + i * 4, row); for (const j of [J(q[1]), J(q[3])]) for (let i = I(q[0]); i < I(q[2]); i += 4) ease(j * row + i * 4, 4); }
  const base = new Float32Array((S + 1) * W * 3), rad = new Float32Array((S + 1) * W);
  for (let i = 0; i <= S; i++) { const s = unwarpU(i / S); for (let j = 0; j <= T; j++) { const k = i * W + j, R = grid[((j === T ? 0 : j) * (S + 1) + i) * 4]; base[k * 3] = s; base[k * 3 + 1] = (j / T) * Math.PI * 2 - Math.PI; base[k * 3 + 2] = rad[k] = R; } }
  // The rim of each window hangs a skirt inwards, as the eye's own patch does, so that no hairline between the two lets the sky through.
  const under = [], rims = new Map(), low = k => { under.push(base[k * 3], base[k * 3 + 1], base[k * 3 + 2] - 1.5); return (S + 1) * W + under.length / 3 - 1; };
  for (const q of [EYE_WIN(1), EYE_WIN(-1)]) {
    const I = a => Math.round(warpU(a / L) * S), J = t => Math.round((t / (Math.PI * 2) + 0.5) * T), i0 = I(q[0]), i1 = I(q[2]), j0 = J(q[1]), j1 = J(q[3]);
    const run = (n, at) => { let a = at(0), A = low(a); for (let k = 1; k <= n; k++) { const b = at(k), B = low(b), c = Math.floor(Math.min(Math.floor(a / W), S - 1) / CH) * CH; if (!rims.has(c)) rims.set(c, []); rims.get(c).push(a, b, A, b, B, A, a, A, b, b, A, B); a = b; A = B; } };
    for (const i of [i0, i1]) run(j1 - j0, k => i * W + j0 + k); for (const j of [j0, j1]) run(i1 - i0, k => (i0 + k) * W + j);
  }
  const pos = new Float32Array(base.length + under.length); pos.set(base); pos.set(under, base.length);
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
      idx.push(...(rims.get(c) || [])); ranges.push([start, idx.length - start]);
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
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); // Two coarser levels follow in the same list: every third point beyond 450 m or when turned away, every ninth beyond 700 m (1,000 triangles instead of 67,000). The rim and its skirt stay.
  const lod = [[0, idx.length]], next = (i, n, st) => i === 0 || i === n - 2 ? 1 : Math.min(st, n - 2 - i); for (const st of [3, 9]) { const from = idx.length; for (let j = 0; j < h - 1; j += next(j, h, st)) for (let i = 0; i < w - 1; i += next(i, w, st)) { const k = j * w + i, x = next(i, w, st), y = next(j, h, st) * w; idx.push(k, k + x, k + y, k + x, k + x + y, k + y); } lod.push([from, idx.length - from]); }
  g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 40); const m = new THREE.Mesh(g, hideMaterial(maps, rect)); m.onBeforeRender = (r, sc, cam) => { const c = g.boundingSphere.center, e = cam.position, n = m.userData.out, d = c.distanceTo(e), q = lod[d > 700 ? 2 : d > 450 || (n && (e.x - c.x) * n.x + (e.y - c.y) * n.y + (e.z - c.z) * n.z < 0) ? 1 : 0]; g.setDrawRange(q[0], q[1]); }; return m;
}
// Smooth radius lookup from the same numbers the mesh was made of.
export function radiusFrom(rad) { return (s, th) => { const u = Math.min(Math.max(warpU(s) * S, 0), S - 1e-6), v = ((th / (Math.PI * 2) + 0.5) % 1 + 1) % 1 * T, i = Math.floor(u), j = Math.floor(v), x = u - i, y = v - j, k = i * W + j; return (rad[k] * (1 - y) + rad[k + 1] * y) * (1 - x) + (rad[k + W] * (1 - y) + rad[k + W + 1] * y) * x; }; }
