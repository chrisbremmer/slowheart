// The hide: one skinned surface with its relief in the mesh, and a wet, scarred, overgrown material on it.
import * as THREE from 'three';
import { GLSL_WARP, L, EYE, crowd, warpU, unwarpU, sectionRadius } from './shape.js';
import { CU, LIT_UNIFORMS, GLSL_ATTACH, GLSL_LIT, GLSL_SKIN } from './common.js';
import { GROWN, GLSL_GROWN } from './growth.js';

export const S = 1200, T = 224, CH = 40; const W = T + 1;
// The one switch for the pale pleated underside. false, or `throat=plain` in the address for one visit, leaves throat and belly as dark as the back; the grooves stay.
export const PALE_THROAT = !(typeof location !== 'undefined' && /[?&]throat=plain\b/.test(location.search));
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
uniform sampler2D tNrm, tMask, tMore, tTone, tSkin, tWater, tMark; uniform vec4 uRect; uniform float uWin, uHeart; uniform highp sampler2D uExtra; const vec2 EYE_AT = vec2(${EYE.a.toFixed(1)}, ${EYE.theta.toFixed(4)});
float dryAt(float s) { float f = s * 127.0; int i = int(f); return mix(texelFetch(uExtra, ivec2(i, 0), 0).w, texelFetch(uExtra, ivec2(min(i + 1, 127), 0), 0).w, fract(f)); }
// Repeating detail laid on from the side, from above and from the front of the resting body, so nothing stretches or seams.
vec4 tri(sampler2D t, vec3 q, vec3 w, float inv, vec3 A, vec3 X, vec3 Y, inout vec3 G, float amt) {
  vec4 r = vec4(0.0), c; vec2 dx, dy; vec3 qx = dFdx(q) * inv, qy = dFdy(q) * inv; q *= inv;
  if (w.x > 0.0) { c = textureGrad(t, q.xy, qx.xy, qy.xy); r += c * w.x; c.xy = c.xy * 2.0 - 1.0; G += amt * w.x * (A * c.x + Y * c.y); }
  if (w.y > 0.0) { c = textureGrad(t, q.xz + 0.37, qx.xz, qy.xz); r += c * w.y; c.xy = c.xy * 2.0 - 1.0; G += amt * w.y * (A * c.x + X * c.y); }
  if (w.z > 0.0) { c = textureGrad(t, q.zy + 0.71, qx.zy, qy.zy); r += c * w.z; c.xy = c.xy * 2.0 - 1.0; G += amt * w.z * (X * c.x + Y * c.y); }
  return r;
}
// The whole shading of the hide at this fragment. limb: 0 on the body, rising to 1 along a shoulder that grows out of it, where Nl is the way the surface faces.
#define SKIN_AMP 0.30
#define SHEEN_K 2.5
#define SHEEN_DRY 0.04
#define SHEEN_FAR 0.70
#define GLINT_K 2.5
#define RIM_K 0.30
vec3 hideShade(vec3 Nl, float limb) {
  float s = vS.x, th = vS.y, a = vQ.x; vec2 uv = uWin > 0.5 ? (vec2(a, th) - uRect.xy) / (uRect.zw - uRect.xy) : vec2(shWarpU(s), th / 6.28318531 + 0.5);
  vec3 T = normalize(vT), Y = normalize(vUp - T * dot(vUp, T)), X = cross(T, Y), A = -T, rad = Y * cos(th) + X * sin(th), aro = X * cos(th) - Y * sin(th), V = uCamPos - vW; float dist = length(V), onBody = 1.0; V /= dist; vec3 SA = A;
  if (limb > 0.0) { onBody = 1.0 - smoothstep(0.10, 0.65, limb); rad = normalize(mix(rad, Nl, smoothstep(0.0, 0.45, limb))); SA = normalize(A - rad * dot(A, rad)); aro = normalize(aro - rad * dot(aro, rad) - SA * dot(aro, SA)); }
  vec3 qx = dFdx(vQ), qy = dFdy(vQ); float px = max(length(qx), length(qy)); // metres of skin under one pixel, at its longest
  vec4 nm = texture(tNrm, uv), soft4 = texture(tNrm, uv, 4.0), m = texture(tMask, uv), e = texture(tMore, uv), tn = texture(tTone, uv); float gao = 1.0; grown(s, th, a, dist, m, gao); if (limb > 0.0) { nm.xy *= onBody; soft4.xy *= onBody; tn.xz *= onBody; nm.w = mix(1.0, nm.w, onBody); soft4.w = mix(1.0, soft4.w, onBody); m *= onBody; e *= onBody; gwn *= onBody; } float squeeze = clamp(vS.w * 4.0, -0.7, 1.0), flat0 = length(nm.xy);
  float fA = 1.0 - smoothstep(350.0, 1300.0, dist), moss = m.y, enc = m.w, scar = smoothstep(0.22, 0.85, m.x);
  float yy = vS.z * (1.5708 - abs(th)), y1 = yy + 0.35 * vQ.z; // how far down the side, measured on the skin: by height alone every pattern becomes rings under the belly
  // At a distance and under the belly the pattern lies on the unrolled skin, pushed about by the painted tones so that its cells show no straight edges.
  vec4 d0 = texture(tHide, (vec2(a, y1) + vec2(26.0, -20.0) * (tn.wy - 0.5)) / 211.0); float var = tn.w;
  // Wrinkles come and go in patches: left everywhere they turn whale into tree bark.
  float special = clamp(max(max(scar, m.z), max(max(e.x, e.z), max(e.w, enc))) * 1.6 + uWin * 0.6 + smoothstep(230.0, 150.0, a) * 0.35 + 0.95 * smoothstep(1.80, 2.25, abs(th)) * smoothstep(640.0, 470.0, a), 0.0, 1.0), keep = mix(0.12 + 0.28 * smoothstep(0.46, 0.66, 0.6 * var + 0.4 * tn.y + 0.10 * squeeze), 1.0, special);
  vec2 lost = nm.xy - soft4.xy; nm.xy = soft4.xy + lost * keep; float vN = dot(lost, lost) * keep * keep * smoothstep(0.15, 1.2, px) * 0.8;
  nm.xy *= 0.86 + 0.28 * squeeze; vec3 N = normalize(-SA * nm.x + aro * nm.y + rad * sqrt(max(0.03, 1.0 - min(dot(nm.xy, nm.xy), 0.97)))), N0 = N; float ao = mix(mix(nm.w, soft4.w, 0.6), nm.w, keep) * gao;
  vec3 w = abs(vec3(dot(N, X), dot(N, Y), dot(N, T))); w *= w; w *= w * w; w *= w; w /= w.x + w.y + w.z; w = max(w - 0.10, 0.0); w /= w.x + w.y + w.z; // rarely more than two projections at once
  float fB = 1.0 - smoothstep(30.0, 130.0, dist), soft = (1.0 - 0.85 * moss) * (1.0 - 0.5 * enc), eyeD = length(vec2(a - EYE_AT.x, (abs(th) - EYE_AT.y) * vS.z)), lids = 1.0 - smoothstep(13.0, 44.0, eyeD); // the lids are the smoothest skin it has
  vec3 G = vec3(0.0), Gm = vec3(0.0); float amp = 0.60 * (1.0 - 0.80 * lids) * fA * soft * (1.0 + 0.2 * squeeze) * mix(1.0, 0.55, smoothstep(0.55, 0.15, abs(dot(N, V)))) * (1.0 - 0.55 * scar) * (1.0 - 0.5 * m.z); vec4 d1 = tri(tHide, vQ, w, 1.0 / 36.0, A, X, Y, G, amp), d2 = vec4(0.5);
  G += (A * (d0.x * 2.0 - 1.0) + aro * (d0.y * 2.0 - 1.0)) * mix(0.18, 0.26, smoothstep(0.10, 0.6, px)) * soft * (1.0 - 0.7 * lids);
#if QUAL > 0
  if (fB > 0.01) d2 = tri(tSkin, vQ, w, 1.0 / 8.0, A, X, Y, G, SKIN_AMP * fB * soft * (1.0 - 0.6 * lids) * (1.15 + 0.45 * m.z));
#endif
  float bald = 1.0 - onBody, blot = 0.5; if (bald > 0.01) { vec4 b1 = tri(tHide, vQ + 31.0, w, 1.0 / 92.0, A, X, Y, G, 0.75 * bald * fA), b2 = tri(tHide, vQ + 7.0, w, 1.0 / 17.0, A, X, Y, G, 0.40 * bald * fA); blot = 0.62 * b1.z + 0.38 * b2.z; ao *= 1.0 - 0.45 * bald * b1.w; }
  float vD = 0.060 * soft * soft * smoothstep(0.03, 0.40, px) + 0.012 * (1.0 - fB);
  vec4 ms = vec4(0.5); if (moss > 0.02) ms = tri(tMoss, vQ, w, 1.0 / 5.5, A, X, Y, Gm, 0.62 * (1.0 - smoothstep(200.0, 700.0, dist)));
  G += Gm * smoothstep(0.1, 0.6, moss); N = normalize(N - (G - N * dot(G, N)));
  float nv = max(dot(N, V), 0.0), at = abs(th), crease = d1.w * fA, wound = smoothstep(0.34, 0.62, m.z + 0.30 * (d1.z - 0.5) + 0.35 * (d2.z - 0.5) * fB);
  // ---- colour of the skin itself ----
  // Marks crisp enough for a close look: rings where barnacles sat, scratches, specks and smoky pigment, taken from the side the skin faces most.
  float close = smoothstep(0.36, 0.10, px), flank = smoothstep(0.55, 1.75, at + 0.9 * (var - 0.5)); vec4 mk = vec4(0.0, 0.0, 0.0, 0.5);
#ifndef LIMB
  // (a shoulder goes without these marks: with them it would need a seventeenth texture)
  if (close > 0.0) { bvec2 k = bvec2(w.x > w.y && w.x > w.z, w.y > w.z); mk = k.x ? textureGrad(tMark, vQ.xy / 30.0, qx.xy / 30.0, qy.xy / 30.0) : k.y ? textureGrad(tMark, vQ.xz / 30.0 + 0.4, qx.xz / 30.0, qy.xz / 30.0) : textureGrad(tMark, vQ.zy / 30.0 + 0.7, qx.zy / 30.0, qy.zy / 30.0);
    float one = close * smoothstep(0.52, 0.72, max(w.x, max(w.y, w.z))); mk = mk.wxyz; /* the tile holds scratches, specks, smoke, rings */ mk.xyz *= one * (1.0 - moss) * (1.0 - max(m.z, e.z)); mk.w = mix(0.5, mk.w, one); }
#endif
  float halo = gwn.y * smoothstep(0.34, 0.60, 0.55 * d1.z + 0.45 * d0.z + 0.16 * (d2.z - 0.5) + 0.05), pg = max(tn.x, 0.40 * halo); pg = clamp(pg + (0.80 * (mk.w - 0.5) + 0.26 * (d0.z - 0.5) + 0.34 * (d2.z - 0.5) * fB) * (0.30 + 3.4 * pg * (1.0 - pg)), 0.0, 1.0) * (1.0 - moss);
#ifdef PLAIN_THROAT
  pg = min(pg, 0.42);
#endif
  // The pale underside is a muted grey white, never paint: strongest under throat and belly, and up the flank its tongues fade into the dark skin.
  float smoke = smoothstep(0.02, 0.46, pg), pale = smoothstep(0.40, 0.92, pg) * mix(1.0, 0.32, smoothstep(0.60, 1.10, 3.14159265 - at)); vec3 ink = mix(vec3(0.066, 0.076, 0.094), vec3(0.040, 0.045, 0.053), pale); // a mark is light on black skin and dark on white
  vec3 alb = skinAlbedo(var * var * 1.3 + 0.25 * (d0.z - 0.5)) * mix(0.42, 0.62, flank);
  alb = mix(alb, vec3(0.0145, 0.0195, 0.0290) * (0.45 + 1.0 * mk.w), 0.60 * smoke); alb = mix(alb, vec3(0.034, 0.039, 0.047) * (0.70 + 0.30 * d0.z + 0.30 * mk.w), pale);
  alb *= mix(1.0, 0.35 + 1.1 * smoothstep(0.36, 0.66, blot), 0.85 * bald); alb *= mix(1.0, 0.90, crease); alb = mix(alb, alb * 0.5, smoothstep(0.75, 0.35, ao) * (1.0 - wound));
  // crowded in some places, absent in others
  float rings = smoothstep(0.66, 0.78, 0.55 * tn.y + 0.45 * var + 0.20 * halo + 0.10 * smoothstep(300.0, 60.0, a)) * (1.0 - smoothstep(900.0, 1300.0, a)), many = smoothstep(0.40, 0.62, d0.z + 0.35 * (var - 0.5));
  alb = mix(alb, ink, clamp(0.62 * tn.z * (1.0 - moss) * (0.6 + 0.8 * d1.z) + 0.45 * mk.x * rings * (1.0 - lids) + mk.y * mix(0.12, 0.75, many) + smoothstep(0.42, 0.80, mk.z) * mix(0.10, 0.36, many), 0.0, 0.92));
  alb = mix(alb, vec3(0.0060, 0.0075, 0.0110), 0.94 * mix(smoothstep(0.20, 0.42, e.w), min(1.7 * e.w, 1.0), smoothstep(0.25, 0.8, px))); alb = mix(alb, ink * 0.75, clamp(scar * (0.70 + 0.5 * d1.z) * 0.60, 0.0, 0.9));
  { float lum = smoothstep(0.42, 0.75, d1.z * 0.55 + ao * 0.45) * smoothstep(0.55, 0.95, enc); alb = mix(alb, mix(vec3(0.018, 0.018, 0.018), vec3(0.105, 0.112, 0.124), lum) * (0.6 + 0.7 * d2.z), enc * 0.75); }
  vec3 mc = mix(vec3(0.052, 0.082, 0.024), vec3(0.132, 0.168, 0.048), ms.z); mc = mix(mc, vec3(0.158, 0.108, 0.050), smoothstep(0.46, 0.60, var * 0.45 + d0.z * 0.55) * 0.85); mc = mix(mc, vec3(0.150, 0.176, 0.058), 0.7 * smoothstep(0.52, 0.64, 0.6 * d1.z + 0.4 * tn.y)); /* rust, and young growth in yellow green */ mc *= mix(1.0, 0.60, ms.w); alb = mix(alb, mc, smoothstep(0.08, 0.55, moss + 0.35 * (ms.z - 0.5)));
  alb = mix(alb, vec3(0.014, 0.008, 0.009), e.x * 0.85); alb = mix(alb, vec3(0.055, 0.030, 0.030), 0.5 * e.z);
  float bone = e.y * smoothstep(0.25, 0.60, e.y * 0.7 + 0.5 * (d1.z - 0.3) + 0.3 * (d2.z - 0.5)); alb = mix(alb, vec3(0.022, 0.0075, 0.0075) * (0.35 + 1.3 * d1.z) * (0.5 + d2.z) * mix(1.0, 0.5, crease), wound); alb = mix(alb, vec3(0.105, 0.092, 0.074) * (0.30 + 0.9 * d1.z) * mix(1.0, 0.45, crease), bone * 0.9);
  float raw = max(smoothstep(0.03, 0.35, e.z), smoothstep(0.02, 0.20, m.z)) * (1.0 - bone); alb = mix(alb, mix(vec3(0.105, 0.070, 0.074), vec3(0.030, 0.012, 0.013), smoothstep(0.30, 0.70, d1.z + 0.3 * crease)) * (0.45 + 1.1 * d2.z), raw * 0.85);
  alb = grownSkin(alb, vec2(a, th * vS.z), dist, A, aro, N);
  // ---- water: the whole animal is wet. A film lies on all of it, thicker in some reaches than in others with no shore between them, and down the slopes it runs in broad sheets ----
  float age = dryAt(s), fresh = exp(-age / 7.0) * step(age, 90.0), up0 = clamp(1.0 - moss * 1.2, 0.0, 1.0) * (1.0 - 0.6 * enc) * (1.0 - bone), slope = clamp(1.0 - abs(rad.y), 0.0, 1.0); vec3 g = -vec3(A.y, Y.y, X.y);
  // Where water gathers: one smooth map on the unrolled skin, pushed about a little so that it does not come round again in step.
  vec4 wv = textureGrad(tWater, (vec2(a, y1) + 14.0 * (d0.xy - 0.5)) / 34.0, vec2(qx.x, dFdx(y1)) / 34.0, vec2(qy.x, dFdy(y1)) / 34.0);
  // Running sheets: the same smooth map drawn out five times down the fall line and sliding along it, so that the water comes down in curtains metres wide and never in dashes.
  float belly = 1.0 - smoothstep(1.8, 2.3, abs(th)); /* the pleated underside has its own lines: bands of thicker water across them draw bricks */ float run = 0.0; float on = up0 * belly * smoothstep(0.45, 0.18, px) * smoothstep(0.02, 0.4, slope); if (on > 0.02) { float hang = sign(g.y) * max(abs(g.y), 0.30), k0 = clamp(g.x / hang, -1.6, 1.6), t = uTime * 0.045; vec2 f1 = vec2(a - yy * k0 + soft4.x * 9.0 + (d0.x - 0.5) * 10.0, yy * -sign(g.y) * 0.20) / 31.0; float lw = log2(max(px, 0.002) * 1024.0 / 31.0) - 2.3; // drawn out five times, the map must be read five times finer or its texels show as bricks
    run = smoothstep(0.44, 0.66, textureLod(tWater, f1 + vec2(0.0, -t), lw).z) * on * (0.45 + 0.55 * fresh); /* a chosen mip costs far less than gradients */ }
  float film = up0 * clamp(0.42 + belly * (0.90 * (wv.z - 0.5) + 0.20 * (d0.z - 0.5)) + 0.12 * fresh + mix(0.30, 0.22, smoothstep(0.15, 0.6, px)) * (run - 0.25 * smoothstep(0.15, 0.6, px)), 0.0, 1.0) * (1.0 - 0.8 * lids) * (1.0 - 0.6 * max(wound, raw)), sheet = film;
  alb *= mix(1.0, 0.62, film * (1.0 - moss)); vec3 Nf = normalize(mix(N0, N, mix(0.78, 0.40, run))); // in a running sheet the fine ripples of the skin are drowned
  // Drops stand on the damp skin, of every size, so that each distance has its own, two or three pixels across. They stay where they are: specks that slide flicker.
  float drops = 0.0, near = 1.0 - smoothstep(0.16, 0.50, px); if (up0 * near > 0.03) { float lv = log2(max(sqrt(length(cross(qx, qy))), 0.01) * 26.0), l0 = floor(lv), f = lv - l0; vec2 dq = vec2(a, y1) / 30.0;
    drops = mix(textureLod(tWater, dq * exp2(-l0) + 0.37 * l0, 0.7 + f).w, textureLod(tWater, dq * exp2(-l0 - 1.0) + 0.37 * (l0 + 1.0), max(f - 0.3, 0.0)).w, f); drops = clamp((drops - 0.05) * 1.6, 0.0, 1.2) * up0 * near * (1.0 - 0.35 * lids) * (0.35 + 0.65 * max(fresh, 0.6 * sheet)) * smoothstep(0.44, 0.70, 0.55 * wv.z + 0.45 * d0.z); } // in patches: sown evenly they are goose bumps
  // ---- light ----
  vec3 Lp = vec3(dot(uSunDir, A), dot(uSunDir, aro), dot(uSunDir, rad)); float relief = 1.0;
  float sun = shCloudShadow(vW) * smoothstep(-0.32, -0.10, Lp.z); if (sun > 0.01) sun *= selfShadow(vW, N0);
  float h0 = mix(nm.z, soft4.z, 0.92 - 0.3 * special); vec2 gx = dFdx(uv), gy = dFdy(uv); if (sun > 0.01) for (int i = 0; i < (QUAL > 0 ? 3 : 2); i++) { float t = i == 0 ? 2.5 : i == 1 ? 7.5 : 20.0; if (Lp.z > 0.25 + 1.0 / t) break; vec2 du = uWin > 0.5 ? vec2(Lp.x * t, Lp.y * t / vS.z) / (uRect.zw - uRect.xy) : vec2(Lp.x * t / (${L.toFixed(1)} * mix(0.45, 1.55, uv.x)), Lp.y * t / (vS.z * 6.2832)); float bl = i == 0 ? 4.6 : i == 1 ? 6.5 : 9.0, hh = textureGrad(tNrm, uv + du, gx * bl, gy * bl).z - h0 - max(Lp.z, 0.02) * t - Lp.y * Lp.y * t * t / (2.0 * vS.z); relief *= 1.0 - 0.92 * smoothstep(0.0, 0.25 * t + 0.6, hh); }
  sun *= mix(1.0, relief, onBody); float nl = dot(N, uSunDir), wrap = max(0.0, (nl + 0.22) / 1.22); vec3 S = shSunColor() * sun, amb = shAmbient(N) * ao;
  vec3 dif = mix(vec3(max(nl, 0.0)), vec3(wrap, max(nl, 0.0), max(nl, 0.0)), 0.35 * (1.0 - moss)); // red travels a little way under the skin
  vec3 col = alb * (S * dif + amb);
  if (moss > 0.02) col += moss * mc * S * (1.3 * pow(max(dot(-V, uSunDir), 0.0), 3.0) + 0.9 * pow(max(1.0 - nv, 0.0), 3.0)) * wrap; // lit fuzz
  // Slope lost to distance, and slope that changes from pixel to pixel, both widen the highlight instead of sparkling.
  vec3 nx = dFdx(N), ny = dFdy(N), fx = dFdx(Nf), fy = dFdy(Nf); float vS1 = min(0.5 * (dot(nx, nx) + dot(ny, ny)), 0.25), vS2 = min(0.5 * (dot(fx, fx) + dot(fy, fy)), 0.05);
  float rough = widen(clamp(0.37 + 0.16 * (d1.z - 0.5) - 0.08 * scar + 0.40 * moss + 0.28 * enc + 0.35 * bone + 0.28 * raw, 0.30, 1.0), vN + vD + vS1), fr = widen(mix(0.055 + 0.03 * d2.z + 0.20 * lids, 0.22, smoothstep(0.06, 0.32, px)), min(vN, 0.012) + 0.05 * vD + 0.30 * vS2), hz = smoothstep(0.2, 0.9, ao) * (1.0 - 0.50 * crease) * (1.0 - 0.25 * d0.w * (1.0 - lids)) * mix(1.0, 0.45, (1.0 - onBody) * smoothstep(-0.1, -0.8, rad.y));
  float open = 0.25 + 0.75 * smoothstep(-0.6, 0.1, dot(reflect(-V, Nf), rad)), dull = (1.0 - 0.62 * moss) * (1.0 - 0.6 * enc) * (1.0 - 0.8 * bone);
  // The sun's own image in a sheet is small and clips to white; where the back bends it breaks over the drowned ripples into a cluster. Drops round it throw sparks, fewer the further
  // the skin leans away from throwing the sun at the eye: none on the shaded side, none sown evenly. Far off, where a pixel holds many, they add up to a sheen again.
  vec3 hs = normalize(V + uSunDir); float nh = max(dot(N0, hs), 0.0), by = smoothstep(0.74, 0.975, nh) * smoothstep(-0.05, 0.20, Lp.z);
  col += skin(vW, N, Nf, V, S, rough, fr, hz * mix(1.0, open, film), px, film, mix(dull, 1.0, film), (1.0 - 0.7 * crease) * mix(1.0, 0.10, smoothstep(0.10, 0.45, px)));
  // The sheen of a wet back: the sky lies on it as one smooth slate light that climbs toward the edge and never passes a ceiling, as a film of water sends back a share of the sky and no
  // more. Thick and thin water are soft islands in it; between them the skin stays near black. Nothing in it is drawn out into streaks: far off those are brushed paint.
  { vec3 rr = reflect(-V, Nf); float cg = 1.0 - clamp(dot(Nf, V), 0.0, 1.0); vec3 sk = shSky(normalize(vec3(rr.x, abs(rr.y) * 0.4 + 0.08, rr.z))); float shFar = smoothstep(0.10, 0.42, px), sl = dot(sk, vec3(0.2126, 0.7152, 0.0722));
    float isle = smoothstep(0.32, 0.86, 0.60 * var + 0.40 * tn.y + 0.45 * (wv.z - 0.5) + 0.20 * (d0.z - 0.5) + 0.10 * fresh), g = mix(0.02 + 0.98 * cg * cg, 0.11 + 0.89 * cg * sqrt(cg), shFar) * mix(mix(SHEEN_DRY, 0.50, smoothstep(0.04, 0.22, px)), 1.0, isle) * (1.0 - 0.55 * crease * (1.0 - shFar)) * hz * dull * mix(1.0, SHEEN_FAR, shFar) * mix(1.0, 0.09, smoothstep(0.24, 0.55, px)); // from flying distance the animal is a dark body against the light: the full sheen there is ice
    col += mix(sl * vec3(0.76, 0.86, 1.20), sk, 0.15) * SHEEN_K * (1.0 - exp(-2.2 * g)); }
  // Glints: where sun strikes the wet ridges some facet always throws it at the eye. Small, clipped, drawn out along the ridges, in clusters: many near the sun's own image, a few
  // far from it, none in shade. Each distance has its own size of them, some five to twenty pixels long, and they stay where they are.
  if (sun * up0 > 0.01 && px < 0.70) { float lv = log2(max(sqrt(length(cross(qx, qy))), 0.004) * 26.0) + 1.3, l0 = floor(lv), f = lv - l0; vec2 dq = vec2(a / 3.4, y1) / 30.0;
    float gl = mix(textureLod(tWater, dq * exp2(-l0) + 0.61 * l0 + 0.03 * soft4.xy, 0.5 + f).w, textureLod(tWater, dq * exp2(-l0 - 1.0) + 0.61 * (l0 + 1.0) + 0.03 * soft4.xy, max(f - 0.5, 0.0)).w, f);
    float lb = smoothstep(0.30, 0.96, nh) * smoothstep(-0.05, 0.22, Lp.z) * sun, th0 = mix(0.86, 0.30, lb * lb); gl *= 0.35 + 0.65 * smoothstep(0.40, 0.66, 0.55 * wv.z + 0.45 * d0.z); col += S * GLINT_K * (0.25 + 0.75 * lb) * smoothstep(th0, th0 + 0.12, gl * (0.75 + 0.5 * d0.z)) * up0 * mix(0.5, 1.0, film) * (1.0 - 0.8 * crease) * (1.0 - 0.7 * smoothstep(0.30, 0.70, px)); }
  // A low sun ahead draws a thin bright line along the edge of the belly that faces it: the film there is seen edge on.
  { float e1 = clamp(1.0 - dot(Nf, V), 0.0, 1.0), e2 = e1 * e1; col += S * vec3(0.95, 0.84, 0.70) * RIM_K * e2 * e2 * e1 * smoothstep(0.04, 0.40, dot(rad, uSunDir)) * smoothstep(0.30, -0.30, rad.y) * up0 * mix(0.5, 1.0, film); }
  if (film * sun > 0.01) { float nf = max(dot(Nf, hs), 0.05), t2 = (1.0 - nf * nf) / (nf * nf), m2 = 0.000006 + 0.25 * vS2 + 0.00008 * smoothstep(0.05, 0.4, px); col += film * (1.0 - 0.8 * crease) * (1.0 - smoothstep(0.12, 0.45, px)) * S * min((0.005 + 0.245 * pow(1.0 - clamp(dot(V, hs), 0.0, 1.0), 5.0)) / m2 * exp(-t2 / m2), 10.0); }
  col += drops * (S * 9.0 * smoothstep(0.07, 0.26, drops) * by * sqrt(by) + (0.10 + 0.25 * by) * amb + 0.05 * by * S);
  // Against the light the film of water along the edge catches fire: a thin line of sun wherever the hide turns away from us and toward it.
  float back = max(dot(-V, uSunDir), 0.0); col += S * vec3(0.92, 0.78, 0.60) * mix(0.4, 1.0, film) * pow(clamp(1.0 - dot(Nf, V), 0.0, 1.0), 5.0) * smoothstep(-0.30, 0.12, nl) * back * back * back * 0.50 * (1.0 - 0.8 * smoothstep(0.15, 0.50, px)); // far off a pixel holds the whole edge, and the line would spread into a sand-coloured wash
  // a slow heart, seen only through the thin flesh deep in the old wounds
  col += vec3(1.0, 0.13, 0.03) * uHeart * wound * (1.0 - bone) * smoothstep(-1.5, -6.0, nm.z) * (0.25 + 0.75 * smoothstep(0.35, 0.7, d1.z)) * 0.085;
  return max(col, 0.0);
}
`;
const FRAG = HIDE_SHADE + 'void main() { gl_FragColor = vec4(shAtmosphere(hideShade(vec3(0.0), 0.0), vW), 1.0); }';
export const hideDefines = () => ({ QUAL: CU.quality === 'low' ? 0 : 1, ...(PALE_THROAT ? {} : { PLAIN_THROAT: 1 }) });
export const hideUniforms = (maps, rect = null) => ({ ...LIT_UNIFORMS, ...GROWN, tNrm: { value: maps.nrm }, tMask: { value: maps.mask }, tMore: { value: maps.extra }, tTone: { value: maps.tone }, tHide: CU.tHide, tSkin: CU.tSkin, tWater: CU.tWater, tMark: CU.tMark, tMoss: CU.tMoss, uHeart: CU.uHeart, uRect: { value: new THREE.Vector4(...(rect || [0, 0, 1, 1])) }, uWin: { value: rect ? 1 : 0 } });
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
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const hi = idx.length, next = (i, n) => i === 0 || i === n - 2 ? 1 : Math.min(3, n - 2 - i); for (let j = 0; j < h - 1; j += next(j, h)) for (let i = 0; i < w - 1; i += next(i, w)) { const k = j * w + i, x = next(i, w), y = next(j, h) * w; idx.push(k, k + x, k + y, k + x, k + x + y, k + y); }
  // Far off the whole patch is a few dozen pixels wide: every sixth point beyond 520 m and every twelfth beyond 1000 m, with the same rim and skirt.
  const lv = [[0, hi], [hi, idx.length - hi]]; for (const st of [6, 12]) { const from = idx.length, nx = (i, n) => i === 0 || i === n - 2 ? 1 : Math.min(st, n - 2 - i); for (let j = 0; j < h - 1; j += nx(j, h)) for (let i = 0; i < w - 1; i += nx(i, w)) { const k = j * w + i, x = nx(i, w), y = nx(j, h) * w; idx.push(k, k + x, k + y, k + x, k + x + y, k + y); } lv.push([from, idx.length - from]); }
  g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 40); const m = new THREE.Mesh(g, hideMaterial(maps, rect)); m.onBeforeRender = (r, sc, cam) => { const c = g.boundingSphere.center, e = cam.position, n = m.userData.out, d = c.distanceTo(e), q = lv[d > 1000 ? 3 : d > 520 ? 2 : d > 240 || (n && (e.x - c.x) * n.x + (e.y - c.y) * n.y + (e.z - c.z) * n.z < 0) ? 1 : 0]; g.setDrawRange(q[0], q[1]); }; return m;
}
// Smooth radius lookup from the same numbers the mesh was made of.
export function radiusFrom(rad) { return (s, th) => { const u = Math.min(Math.max(warpU(s) * S, 0), S - 1e-6), v = ((th / (Math.PI * 2) + 0.5) % 1 + 1) % 1 * T, i = Math.floor(u), j = Math.floor(v), x = u - i, y = v - j, k = i * W + j; return (rad[k] * (1 - y) + rad[k + 1] * y) * (1 - x) + (rad[k + W] * (1 - y) + rad[k + W + 1] * y) * x; }; }
