// The hide: one skinned surface with its relief in the mesh, and a wet, scarred, overgrown material on it.
import * as THREE from 'three';
import { GLSL_WARP, GLSL_GRID, L, EYE, crowd, warpU, unwarpU, sectionRadius } from './shape.js';
import { CU, LIT_UNIFORMS, GLSL_ATTACH, GLSL_LIT, GLSL_SKIN } from './common.js';
import { GROWN, GLSL_GROWN } from './growth.js';

export const S = 1200, T = 224, CH = 40; const W = T + 1;
// Window of close detail round an eye. It starts and ends on every fourth line of the body mesh, so it fits the hole at each level of detail.
export const EYE_WIN = side => { const h = 30 / sectionRadius(EYE.a, EYE.theta), t = side * EYE.theta, A = a => unwarpU(Math.round(warpU(a / L) * S / 4) * 4 / S) * L, H = x => (Math.round((x / (Math.PI * 2) + 0.5) * T / 4) * 4 / T - 0.5) * Math.PI * 2; return [A(EYE.a - 32), H(t - h), A(EYE.a + 38), H(t + h)]; };

export const HIDE_VERT = GLSL_ATTACH + GLSL_GRID + /* glsl */`
varying vec3 vW, vT, vUp, vQ; varying vec4 vS; varying vec2 vG;
void main() {
  float s = position.x, th = position.y, R = position.z; SpineFrame f = shSpine(s); vec3 r = f.up * cos(th) + f.right * sin(th);
  vec3 K = (shSpineRow(max(s - 0.008, 0.0), 1).xyz - shSpineRow(min(s + 0.008, 1.0), 1).xyz) / (0.016 * ${L.toFixed(1)}); // bend, pointing to its inside
  vW = f.pos + r * R * f.scale; vT = f.tan; vUp = f.up; vQ = vec3(s * ${L.toFixed(1)}, R * cos(th), R * sin(th)); vS = vec4(s, th, R, dot(r, K) * R - (f.stretch - 1.0)); vG = shGrid(vQ.x, th);
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
export const HIDE_SHADE = GLSL_LIT + GLSL_SKIN + GLSL_WARP + GLSL_GROWN + /* glsl */`
varying vec3 vW, vT, vUp, vQ; varying vec4 vS; varying vec2 vG; // vQ: place on the resting body. vS: s, theta, radius, how much the bend squeezes the skin here. vG: metres on the skin, along and round
uniform sampler2D tNrm, tMask, tMore, tFold, tWater; uniform vec4 uRect; uniform float uWin, uHeart; uniform highp sampler2D uExtra; const float GLINT = 3.0, FORM = 1.9, LID = 0.9; // how much brighter a lean toward the sun's side makes fine ridges, folds of the body, and the folds round the eye, which flashed like foil at more
#define SKYWARD normalize(uSunDir + vec3(0.0, 0.25, 0.0))
const vec2 EYE_AT = vec2(${EYE.a.toFixed(1)}, ${EYE.theta.toFixed(4)});
float dryAt(float s) { float f = s * 127.0; int i = int(f); return mix(texelFetch(uExtra, ivec2(i, 0), 0).w, texelFetch(uExtra, ivec2(min(i + 1, 127), 0), 0).w, fract(f)); }
vec2 slope(vec2 c) { c = c * 2.0 - 1.0; return c / sqrt(max(1.0 - dot(c, c), 0.02)); }
float dip(float z) { z = z * 2.0 - 1.0; return clamp(0.20 * z / max(1.0 - abs(z), 0.06), -2.0, 2.0); } // metres above (+) or below its surroundings
#ifdef LIMB
// A shoulder stands off the body, where metres along and round it mean nothing: there the skin is laid on from the side, above and in front.
vec4 tri(sampler2D t, vec3 q, vec3 w) { return texture(t, q.xy) * w.x + texture(t, q.xz + 0.37) * w.y + texture(t, q.zy + 0.71) * w.z; }
#endif
// The whole shading of the hide at this fragment. limb: 0 on the body, rising to 1 along a shoulder that grows out of it, where Nl is the way the surface faces.
vec3 hideShade(vec3 Nl, float limb) {
  float s = vS.x, th = vS.y, a = vQ.x, at = abs(th); vec2 ub = vec2(shWarpU(s), th / 6.28318531 + 0.5), uv = uWin > 0.5 ? (vec2(a, th) - uRect.xy) / (uRect.zw - uRect.xy) : ub;
  vec3 T = normalize(vT), Y = normalize(vUp - T * dot(vUp, T)), X = cross(T, Y), A = -T, rad = Y * cos(th) + X * sin(th), aro = X * cos(th) - Y * sin(th), V = uCamPos - vW; float dist = length(V), onBody = 1.0; V /= dist; vec3 SA = A;
  if (limb > 0.0) { onBody = 1.0 - smoothstep(0.10, 0.65, limb); rad = normalize(mix(rad, Nl, smoothstep(0.0, 0.45, limb))); SA = normalize(A - rad * dot(A, rad)); aro = normalize(aro - rad * dot(aro, rad) - SA * dot(aro, SA)); }
  float px = max(length(dFdx(vQ)), length(dFdy(vQ))), eyeD = length(vec2(a - EYE_AT.x, (at - EYE_AT.y) * vS.z)), lids = 1.0 - smoothstep(16.0, 46.0, eyeD); // px: metres of skin under one pixel, at its longest
  // ---- one height, read at every size it comes in: the form, what is cut into it, the folds of the bend, the close skin ----
  vec4 p = texture(tNrm, uv), big = texture(tNrm, uv, 4.0 + 1.5 * uWin), m = texture(tMask, uv), e = texture(tMore, uv), f = texture(tFold, ub); float gao = 1.0; grown(s, th, a, dist, m, gao);
  vec4 d1 = texture(tHide, vG / 36.0), d2 = texture(tHide, mat2(0.978, 0.208, -0.208, 0.978) * vG / 6.7 + 0.37);
#ifdef LIMB
  if (limb > 0.0) { p = mix(vec4(0.5, 0.5, 0.5, 0.0), p, onBody); big = mix(vec4(0.5, 0.5, 0.5, 0.0), big, onBody); f = mix(vec4(0.5), f, onBody); m *= onBody; e = mix(vec4(0.0, 0.0, 0.0, 1.0), e, onBody); gwn *= onBody; vec3 w = abs(vec3(dot(rad, X), dot(rad, Y), dot(rad, T))); w = pow(w, vec3(5.0)); w /= w.x + w.y + w.z; float k = smoothstep(0.0, 0.25, limb); d1 = mix(d1, tri(tHide, vQ / 36.0, w), k); d2 = mix(d2, tri(tHide, vQ / 6.7, w), k); }
#endif
  float shut = smoothstep(0.010, 0.150, vS.w) * (1.0 - lids), taut = smoothstep(-0.005, -0.14, vS.w), cut = (1.0 + 0.8 * shut - 0.40 * taut) * mix(0.62, 1.0, smoothstep(0.02, 0.20, px)); // pressed skin creases deeper, stretched skin pulls flat
  vec2 gb = slope(big.xy), g = gb + (slope(p.xy) - gb) * cut + shut * slope(f.xy); float rel = dip(p.z) * cut + shut * dip(f.z), moss = m.y, enc = m.w, scar = smoothstep(0.22, 0.85, m.x), soft = (1.0 - 0.85 * moss) * (1.0 - 0.6 * enc);
  float k1 = soft * (1.0 - 0.45 * lids) * (0.80 + 0.35 * shut - 0.30 * taut), k2 = soft * (1.0 - 0.25 * lids) * 0.80, deepz = (p.z - 0.5) * cut + shut * (f.z - 0.5), crease = clamp(-3.4 * deepz - 0.02, 0.0, 1.0), crest = clamp(3.0 * deepz - 0.05, 0.0, 1.0), nick = clamp(d1.w * k1 + 0.8 * d2.w * k2, 0.0, 1.0);
  // ---- water: it lies where the height is low, up to a level that differs from place to place, and dries off the crests first. Where it lies, the ridges drown ----
  float tone = texture(tWater, vG / vec2(230.0, 150.0) + 0.13).z, age = dryAt(s), fresh = exp(-age / 9.0) * step(age, 90.0), open0 = (1.0 - moss) * (1.0 - 0.8 * enc), edge = 0.030 + 0.16 * smoothstep(0.03, 1.2, px);
  float lie = smoothstep(0.50, 0.97, rad.y), wet = smoothstep(0.25, 0.70, tone + 0.25 * fresh + 0.20 * lids), level = 0.50 * (tone - 0.62) + 0.10 * fresh + 0.05 * lids + 0.10 * (d1.z - 0.5) - 0.42 * (1.0 - lie), film = open0 * smoothstep(-edge, edge, level - rel + 0.055 * (nick - 0.35));
  vec2 t1 = (d1.xy * 2.0 - 1.0) * k1, t2 = (d2.xy * 2.0 - 1.0) * k2, gs = g + vec2(t1.x + t2.x, -t1.y - t2.y), gw = mix(gb, g, 0.55) + vec2(t1.x, -t1.y) * 0.34 + vec2(t2.x, -t2.y) * 0.16;
  vec3 Nb = normalize(rad - SA * gb.x + aro * gb.y), Ng = normalize(rad - SA * g.x + aro * g.y), N = normalize(rad - SA * gs.x + aro * gs.y), Nf = normalize(rad - SA * gw.x + aro * gw.y); float nb = dot(Nb, V); N = normalize(N + V * max(0.03 - dot(N, V), 0.0)); Nf = normalize(Nf + V * max(0.03 - dot(Nf, V), 0.0));
  float ao = e.w * gao * (1.0 - 0.60 * crease) * (1.0 - 0.40 * nick), wound = smoothstep(0.34, 0.62, m.z + 0.30 * (d1.z - 0.5) + 0.30 * (d2.z - 0.5));
  // ---- colour of the skin itself: black. Pigment is missing on the throat, in scars and rings and on worn crests ----
  vec3 alb = skinAlbedo(0.40 + 0.22 * (d1.z - 0.5) + 0.20 * (d2.z - 0.5) + 0.34 * crest); float sharp = smoothstep(0.30, 0.04, px), pale = max(p.w, 0.8 * scar), torn = pale + (0.55 * (d1.z - 0.5) + 0.55 * (d2.z - 0.5) - 0.30 * nick) * smoothstep(0.02, 0.25, pale); /* close up its soft edge breaks along the ridges of the skin */ pale = mix(pale, smoothstep(0.16, 0.52, torn), 0.85 * sharp) * (1.0 - moss) * (1.0 - wound);
  alb = mix(alb, vec3(0.330, 0.342, 0.362), pale * (0.55 + 0.45 * pale)); alb *= (1.0 - 0.70 * crease) * (1.0 - 0.55 * nick) * (1.0 - 0.28 * film);
  if (moss > 0.02) {
    vec4 ms = texture(tMoss, vG / 5.5); vec3 mc = mix(vec3(0.052, 0.078, 0.024), vec3(0.128, 0.160, 0.048), ms.z); mc = mix(mc, vec3(0.150, 0.104, 0.050), smoothstep(0.50, 0.66, tone * 0.6 + d1.z * 0.4) * 0.85); mc *= mix(0.55, 1.0, ms.w); alb = mix(alb, mc, smoothstep(0.08, 0.55, moss + 0.35 * (ms.z - 0.5)));
    N = normalize(N - (SA * (ms.x - 0.5) + aro * (ms.y - 0.5)) * 1.1 * smoothstep(0.1, 0.6, moss) * (1.0 - smoothstep(200.0, 700.0, dist)));
  }
  alb = mix(alb, vec3(0.014, 0.008, 0.009), e.x * 0.85); alb = mix(alb, vec3(0.055, 0.030, 0.030), 0.5 * e.z);
  float bone = e.y * smoothstep(0.25, 0.60, e.y * 0.7 + 0.5 * (d1.z - 0.3) + 0.3 * (d2.z - 0.5)), raw = max(smoothstep(0.03, 0.35, e.z), smoothstep(0.02, 0.20, m.z)) * (1.0 - bone);
  if (m.z + e.y + e.z > 0.01) { alb = mix(alb, vec3(0.022, 0.0075, 0.0075) * (0.35 + 1.3 * d1.z) * (0.5 + d2.z) * mix(1.0, 0.5, d1.w), wound); alb = mix(alb, vec3(0.105, 0.092, 0.074) * (0.30 + 0.9 * d1.z) * mix(1.0, 0.45, d1.w), bone * 0.9); alb = mix(alb, mix(vec3(0.105, 0.070, 0.074), vec3(0.030, 0.012, 0.013), smoothstep(0.30, 0.70, d1.z + 0.3 * d1.w)) * (0.45 + 1.1 * d2.z), raw * 0.85); }
  alb = grownSkin(alb, vG, dist, SA, aro, N); film *= (1.0 - bone) * (1.0 - smoothstep(0.3, 0.8, gwn.w));
  // ---- light. In low sun the crests keep the grooves dark ----
  float facing = dot(Nb, uSunDir), sun = smoothstep(-0.22, 0.02, facing); if (sun > 0.01) sun *= shCloudShadow(vW) * selfShadow(vW, Nb) * mix(1.0, smoothstep(-0.16, 0.05, rel - 0.05 * nick), smoothstep(0.75, 0.10, facing));
  float nl = dot(N, uSunDir), nv = clamp(dot(N, V), 0.0, 1.0); vec3 S = shSunColor() * sun, amb = shAmbient(N), col = alb * (S * max(nl, 0.0) + mix(dot(amb, vec3(0.2126, 0.7152, 0.0722)) * vec3(1.04, 0.955, 1.33), amb, 0.25) * 1.45 * ao); if (moss > 0.02) col += moss * alb * S * (1.0 * pow(max(dot(-V, uSunDir), 0.0), 3.0) + 0.7 * pow(1.0 - nv, 3.0)) * max(0.0, (nl + 0.22) / 1.22); // lit fuzz
  // Slopes lost to distance, and slopes that change from pixel to pixel, widen the highlight instead of sparkling.
  vec3 nx = dFdx(N), ny = dFdy(N), fx = dFdx(Nf), fy = dFdy(Nf); float v1 = min(0.5 * (dot(nx, nx) + dot(ny, ny)), 0.20), v2 = min(0.5 * (dot(fx, fx) + dot(fy, fy)), 0.04), gone = 0.020 * smoothstep(0.02, 0.5, px);
  float clear = clamp(0.36 - 0.18 * wet + 0.10 * (d1.z - 0.5) + 0.10 * crest - 0.10 * crease + 0.42 * moss + 0.30 * enc + 0.35 * bone + 0.30 * raw, 0.17, 1.0), rough = widen(clear, v1 + gone * soft), fr = widen(0.105 + 0.05 * d2.z, 0.35 * v2 + 0.10 * gone);
  float dull = (1.0 - 0.75 * moss) * (1.0 - 0.6 * enc) * (1.0 - 0.7 * bone) * (1.0 - 0.6 * raw), hz = smoothstep(0.0, 0.80, e.w * gao) * (1.0 - 0.70 * crease) * (1.0 - 0.62 * nick * (1.0 - 0.75 * film)) * dull * (0.34 + 0.66 * smoothstep(-0.65, 0.05, dot(reflect(-V, Nf), Nb)));
  // The sky is brightest round the sun and falls off all the way across: a ridge that leans that way flashes, one that leans off goes dark. This is what makes fine relief show on wet black skin.
  vec3 Mr = normalize(mix(N, Nf, film)); vec3 Rg = reflect(-V, Ng); hz *= 1.0 + 2.2 * soft * smoothstep(0.14, 0.38, dot(reflect(-V, Mr) - Rg, SKYWARD)); hz *= clamp(exp2(soft * (1.0 - 0.8 * max(raw, wound)) * (GLINT * dot(reflect(-V, Mr) - Rg, SKYWARD) + mix(FORM, LID, lids) * dot(Rg - reflect(-V, Nb), SKYWARD))), 0.25, 4.0);
  col += shine(N, Nf, V, S, rough, fr, film, hz, clear);
  // a slow heart, seen only through the thin flesh deep in the old wounds
  col += vec3(1.0, 0.13, 0.03) * uHeart * wound * (1.0 - bone) * smoothstep(0.55, 0.95, m.z) * (0.25 + 0.75 * smoothstep(0.35, 0.7, d1.z)) * 0.085;
  return max(col, 0.0);
}
`;
const FRAG = HIDE_SHADE + 'void main() { gl_FragColor = vec4(shAtmosphere(hideShade(vec3(0.0), 0.0), vW), 1.0); }';
export const hideDefines = () => ({ QUAL: CU.quality === 'low' ? 0 : 1 });
export const hideUniforms = (maps, rect = null) => ({ ...LIT_UNIFORMS, ...GROWN, tNrm: { value: maps.nrm }, tMask: { value: maps.mask }, tMore: { value: maps.extra }, tFold: { value: maps.fold }, tHide: CU.tHide, tWater: CU.tWater, tMoss: CU.tMoss, uHeart: CU.uHeart, uRect: { value: new THREE.Vector4(...(rect || [0, 0, 1, 1])) }, uWin: { value: rect ? 1 : 0 } });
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
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const hi = idx.length, next = (i, n, st) => i === 0 || i === n - 2 ? 1 : Math.min(st, n - 2 - i);
  // Lighter copies: every third line for a patch that faces away or is 450 m off, every sixth beyond 560 m, where a line of it is under a pixel wide. The rim keeps its own ring in all of them.
  const light = st => { const from = idx.length; for (let j = 0; j < h - 1; j += next(j, h, st)) for (let i = 0; i < w - 1; i += next(i, w, st)) { const k = j * w + i, x = next(i, w, st), y = next(j, h, st) * w; idx.push(k, k + x, k + y, k + x, k + x + y, k + y); } return [from, idx.length - from]; }, mid = light(3), far = light(6);
  g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 40); const m = new THREE.Mesh(g, hideMaterial(maps, rect)); m.onBeforeRender = (r, sc, cam) => { const c = g.boundingSphere.center, e = cam.position, n = m.userData.out, d = c.distanceTo(e), q = d > 560 ? far : d > 450 || (n && (e.x - c.x) * n.x + (e.y - c.y) * n.y + (e.z - c.z) * n.z < 0) ? mid : null; g.setDrawRange(q ? q[0] : 0, q ? q[1] : hi); }; return m;
}
// Smooth radius lookup from the same numbers the mesh was made of.
export function radiusFrom(rad) { return (s, th) => { const u = Math.min(Math.max(warpU(s) * S, 0), S - 1e-6), v = ((th / (Math.PI * 2) + 0.5) % 1 + 1) % 1 * T, i = Math.floor(u), j = Math.floor(v), x = u - i, y = v - j, k = i * W + j; return (rad[k] * (1 - y) + rad[k + 1] * y) * (1 - x) + (rad[k + W] * (1 - y) + rad[k + W + 1] * y) * x; }; }
