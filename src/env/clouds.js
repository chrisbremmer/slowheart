// Draws the cloud field: rays leap through empty space to the sculpted surface, march a short dense shell there, and the
// low-resolution result is accumulated into a full-resolution history with reprojection and clamping.
// Every ray keeps two answers: the view to infinity (which ignores objects, so nothing smears behind the glider) and the cloud
// in front of whatever object the pixel shows.
import * as THREE from 'three';
import { U } from '../core/shared.js';
import { GLSL_CAST, GLSL_LIGHT, LIGHT_UNIFORMS, SHAFT, Y1 } from './lighting.js';
import { GLSL_FIELD, FIELD_UNIFORMS, LOBE_MEAN, RAIN } from './cloudfield.js';
import { GLSL_WAKE, WAKE_UNIFORMS } from './wake.js';
import { pass, draw, target, floatType } from './pass.js';
import { GLSL_COMPOSE } from './post.js';

// A tiny first pass sends one fat cone per 8 x 8 rays through the empty space, so the real rays start close to the surface.
const TOP = (Y1 - 25).toFixed(1);
const CONE = /* glsl */`
precision highp float; precision highp int; precision highp sampler3D; layout(location=0) out vec4 o;
uniform mat4 uInvVP; uniform vec2 uSize; uniform float uPix, uWakeOn;
${GLSL_LIGHT}${GLSL_FIELD}${GLSL_WAKE}
void main() {
  vec2 uv = gl_FragCoord.xy / uSize; vec4 h = uInvVP * vec4(uv * 2.0 - 1.0, 1.0, 1.0); vec3 rd = normalize(h.xyz / h.w - uCamPos), ro = uCamPos;
  float k = uPix * 6.6, t = 0.0, tEnd = 46000.0, s = abs(rd.y) + k;
  if (rd.y > k) tEnd = min(tEnd, max(0.0, (${TOP} - ro.y) / (rd.y - k))); if (ro.y > ${TOP} && rd.y < 0.0) t = (${TOP} - ro.y) / (rd.y - k);
  for (int i = 0; i < 140; i++) {
    if (t >= tEnd) { t = 60000.0; break; }
    vec3 p = ro + rd * t; float r = t * k, m = mix(40.0, 16.0, smoothstep(900.0, 5000.0, t)); bool near = uWakeOn > 0.5 && nearWake(p);
    vec2 f = textureLod(tFar, shVolUv(p), 0.0).rg; float gap = 56.0 + m + (near ? 150.0 : 0.0), a = f.x - gap; if (s < 0.125) a = max(a, f.y - 8.0 * (gap - 32.0) - 7.0 * r);
    if (a < 45.0) { vec4 wk = near ? wakeAt(p) : vec4(0.0, 0.0, 0.0, 400.0); a = max(a, min(macro(p - wk.xyz) - m - (near ? 52.0 : 6.0), max(wk.w - 150.0, 0.0) + (wk.w > 399.0 ? 1e4 : 0.0))); }
    if (near) a = min(a, max(p.y - 10.0, p.y < 60.0 ? wakeAt(p).w - 270.0 : 0.0));   // the bank over the body
    a -= r; if (a < 3.0 + t * 0.0015) break; t += a;
  }
  o = vec4(max(t - 4.0, 0.0), 0.0, 0.0, 1.0);
}`;
// Then a finer cone for every 2 x 2 rays goes on from there to the edge of the shell in which the lobes begin, by the same steps as a ray of its own.
// Rays that skim the deck for kilometres, or pass the body, spend most of their steps on that stretch: four of them share it.
const CONE2 = /* glsl */`
precision highp float; precision highp int; precision highp sampler3D; layout(location=0) out vec4 o;
uniform sampler2D tCone, tDepth; uniform mat4 uInvVP; uniform vec2 uLow; uniform float uPix, uWakeOn;
${GLSL_LIGHT}${GLSL_FIELD}${GLSL_WAKE}
void main() {
  vec2 uv = gl_FragCoord.xy * 2.0 / uLow; vec4 h = uInvVP * vec4(uv * 2.0 - 1.0, 1.0, 1.0); vec3 rd = normalize(h.xyz / h.w - uCamPos), ro = uCamPos;
  float k = uPix * 1.5, t = 0.0, tEnd = 46000.0, tObj = 1e9, slope = abs(rd.y) + k, tp = 0.0, dp = -1.0; bool shell = false;
  if (rd.y > k) tEnd = min(tEnd, max(0.0, (${TOP} - ro.y) / (rd.y - k))); if (ro.y > ${TOP} && rd.y < 0.0) t = (${TOP} - ro.y) / (rd.y - k); if (rd.y < -k) tEnd = min(tEnd, (${'-425.0'} - ro.y) / (rd.y + k));
  vec2 b = 18.0 / vec2(textureSize(tDepth, 0)); vec4 z = vec4(textureLod(tDepth, uv + b, 0.0).r, textureLod(tDepth, uv - b, 0.0).r, textureLod(tDepth, uv + vec2(b.x, -b.y), 0.0).r, textureLod(tDepth, uv + vec2(-b.x, b.y), 0.0).r); float zm = max(max(z.x, z.y), max(z.z, z.w));
  if (zm < 1.0) { vec4 q = uInvVP * vec4(vec3(uv, zm) * 2.0 - 1.0, 1.0); tObj = length(q.xyz / q.w - ro) + 1.0; }   // nothing is drawn behind a big object
  vec2 cq = uv * vec2(textureSize(tCone, 0)) - 0.5; ivec2 ci = ivec2(floor(cq)), cm = textureSize(tCone, 0) - 1; float t0 = 1e9;
  for (int i = 0; i < 4; i++) t0 = min(t0, texelFetch(tCone, clamp(ci + ivec2(i & 1, i >> 1), ivec2(0), cm), 0).r); t = max(t, t0);
  for (int i = 0; i < 110; i++) {
    if (t >= tEnd) { t = 60000.0; break; } if (t >= tObj) break;
    vec3 p = ro + rd * t; float r = t * k, low = mix(40.0, 16.0, smoothstep(900.0, 5000.0, t)); bool near = uWakeOn > 0.5 && nearWake(p); vec4 wk = vec4(0.0, 0.0, 0.0, 400.0); if (near) wk = wakeAt(p);
    if (!shell) {
      vec2 f = textureLod(tFar, shVolUv(p), 0.0).rg; float gap = 56.0 + low - min(t * uPix * 2.0, 50.0), leap = f.x - gap - r; if (slope < 0.125) leap = max(leap, f.y - 8.0 * (gap - 32.0 + r));
      if (near) leap = max(min(leap, f.x - gap - r - 130.0), min(leap, wk.w - 150.0 - r)); if (leap > 45.0) { t += leap; dp = -1.0; continue; }
    }
    float D = cover(macro(p - wk.xyz), p.y, wk), d = (wk.w < 399.0 ? min(D, max(wk.w - 90.0, 62.0)) : D) - r; shell = D < 100.0; if (D - r < 48.0) break;
    float go = (d - low) / (dp > 46.0 && wk.w > 399.0 ? clamp((dp - d) / (t - tp) * 1.4 + 0.2, 0.35, 1.0) : 1.0); tp = t; dp = d; t += max(min(go, d * 0.95), 4.0);
  }
  o = vec4(max(t - 2.0, 0.0), 0.0, 0.0, 1.0);
}`;
const march = (Q, away) => /* glsl */`
#define STEPS ${Q.steps}
#define FINE ${Q.fine}
#define RAINS ${RAIN.length}
#define RELIGHT ${Q.relight.toFixed(1)}
precision highp float; precision highp int; precision highp sampler3D;
layout(location=0) out vec4 oFar; layout(location=1) out vec4 oMeta; layout(location=2) out vec4 oNear;
uniform sampler2D tDepth, tCone; uniform vec4 uRain[RAINS]; uniform mat4 uInvVP; uniform vec2 uJit, uLow; uniform float uPix; uniform float uWakeOn;
${GLSL_LIGHT}${GLSL_FIELD}${GLSL_WAKE}${GLSL_CAST}
#define ADD { float a = exp(-SV * mix(1.0, 0.50, rag) * (rag < 1.01 ? 1.0 + 1.4 * smoothstep(1000.0, 80.0, t) : 1.0) * dn * dt), k = T * (1.0 - a); S += L * k; tt += t * k; tw += k; T *= a; }   // one more stretch of cloud along the ray
const float TMAX = 46000.0, SV = 0.21;   // extinction seen by the eye; the baked light volumes use the softer SIGMA
// Signed distance to the visible cloud surface (approximate, metres). crease: 0 in folds, 1 on crowns. w: edge softness.
vec4 wk; vec3 jig = vec3(0.0); bool shell = false;   // near enough to the cloud that there is nothing to leap over
float taut = 0.0, stand = 0.0, style = 0.0, land = 1.0, lift = 0.0; ${away ? '' : 'const '}float back = 0.0;   // back: 1 when looking away from the sun, 0 toward it and to the side
float surface(vec3 p, float t, int detail, out float crease, out float w, out float rag) {
  if (detail == 0) wk = uWakeOn > 0.5 ? wakeAt(p) : vec4(0.0, 0.0, 0.0, 400.0);
  vec4 k = wk;   // the light samples just ahead reuse the push found at the point itself
  vec3 q = p - k.xyz; float D = cover(macro(q), p.y, k); crease = 0.6; w = 20.0; rag = 0.0;
  if (detail == 0) shell = D < 100.0;
  if (D > 46.0) return k.w < 399.0 ? min(D, max(k.w - 90.0, 62.0)) : D;   // beside the body the push changes quickly: short steps
  taut = uShape * smoothstep(300.0, 120.0, k.w); float churn = clamp(length(k.xyz) * 0.022, 0.0, 1.0) * (1.0 - 0.85 * taut);   // over a body still under the deck the cloud is stretched, not torn up
  float lod = max(0.0, log2(t * uPix / 3.0) - 0.4);
  vec3 r = LR * (p - k.xyz * (1.0 - 0.97 * clamp(length(k.xyz) * 0.05, 0.0, 1.0) * (1.0 - taut)) + vec3(0.0, -1.1, 0.4) * uTime);   // where cloud is pushed its lobes are made anew: stretched ones hang like cloth. Not over a body still under the deck
  if (detail == 0) { vec2 f = textureLod(tFar, shVolUv(p), 0.0).ba; style = f.x; land = mix(mix(0.82, 1.42, f.y), 1.0, smoothstep(90.0, 260.0, p.y)); }   // style: from crisp to silky. land: the deck is calmer here, heaped there
  vec4 n = textureLod(tLobe, r / 470.0, max(0.0, lod - 0.3) + float(detail) * 0.8);
  if (detail == 0) { jig = n.gbr - 0.5; stand = D; lift = n.a - 0.5; }
  float soft = clamp(smoothstep(10.0, -230.0, p.y) * 0.6 + (0.62 - n.b) * 0.9, 0.0, 1.0); float puff = soft; soft = max(max(soft, churn * 0.75), style * 0.95);   // puff: how much of the detail is wisps. Pushed cloud is torn beside the skin only; further out it stays round, or it looks like brush strokes
  puff = min(soft, max(puff, max(churn * mix(0.20, 0.75, smoothstep(130.0, 40.0, k.w)), style * 0.95)));
  float amp = mix(92.0, 46.0, soft) * (0.55 + 0.75 * n.b) * (1.0 - 0.30 * min(style, 1.0)) * land * (1.0 - 0.45 * taut);
  float v = mix(n.r - 0.64, (n.g - 0.5) * 1.1, puff * 0.8);
  float d = D - amp * v; crease = clamp(n.r * 1.25, 0.0, 1.0);
  // A lobe that stands off the deck must rest on cloud: alone in the air it would glare against the sun. So look half way down to the deck too.
  if (detail == 0 && D > 14.0 && d < 3.0 && t < 4000.0 && p.y < 200.0 && k.w > 150.0) { vec3 e = textureLod(tLobe, (r - LR * vec3(0.0, 0.55 * D, 0.0)) / 470.0, max(0.0, lod - 0.3)).rgb; d = mix(d, max(d, 0.45 * D - amp * mix(e.r - 0.64, (e.g - 0.5) * 1.1, soft * 0.8)), smoothstep(4000.0, 3200.0, t) * smoothstep(200.0, 120.0, p.y) * smoothstep(150.0, 220.0, k.w)); }
  float nearFade = 1.0 - smoothstep(1200.0, 5600.0, t);
  if (nearFade > 0.0 && d < 20.0 && (detail == 0 || (detail == 1 && FINE > 0 && t < 2600.0))) {
    float lod2 = max(0.0, log2(t * uPix / 0.45) - 0.6);
    vec4 f = textureLod(tLobe, (r.zxy + 24.0 * n.g) / 57.0, lod2 + float(detail));
    float fv = mix(f.r - 0.60, (f.g - 0.5) * 1.6, soft * 0.7);
    // Once the creature is up the deck is seen low against the sun: small lobes far off must hang on to the cloud, loose ones light up as flecks in the shade.
    if (fv > 0.0) fv *= 1.0 - smoothstep(0.0, mix(16.0, 2.0, smoothstep(140.0, 420.0, t)), d) * uCalm;
    d -= nearFade * mix(17.0, 22.0, smoothstep(120.0, 400.0, p.y)) * fv * min(land + 0.2, 1.0);
    float tiny = 1.0 - smoothstep(140.0, 620.0, t);
    if (FINE > 1 && tiny > 0.0 && d < 6.0 && detail == 0) { vec4 g = textureLod(tLobe, (r.yzx + 6.0 * f.g) / 12.5, max(0.0, log2(t * uPix / 0.1) - 0.6)); d -= tiny * 7.0 * mix(g.r - ${LOBE_MEAN}, (g.g - 0.5) * 1.9, 0.45 + 0.45 * soft); }
    crease *= mix(1.0, 0.80 + 0.33 * f.r, nearFade);
  }
  if (t > 900.0 && p.y > 20.0 && d < 18.0 && (detail == 0 || (back > 0.0 && detail == 1))) {   // distant towers need the next size down, or their lobes look like clay; most of all with the sun behind us, where no rims draw them
    vec4 f = textureLod(tLobe, (r.yzx + 40.0 * n.g) / 236.0, max(0.0, log2(t * uPix / 1.85) - 0.6) + float(detail) * 0.5); float g = max(back, 0.6) * smoothstep(900.0, 2400.0, t) * smoothstep(20.0, 160.0, p.y);
    g *= smoothstep(0.34, 0.66, n.r); d -= g * mix(20.0, 28.0, back) * mix(f.r - 0.60, (f.g - 0.5) * 1.3, 0.25 + 0.5 * soft); crease *= mix(1.0, clamp(0.80 + 0.32 * f.r, 0.0, 1.1), g);   // crisp on the crowns, smooth passages between them
  }
  w = mix(4.0, 26.0, soft * soft) * (1.0 - 0.35 * back) + t * uPix * 0.8;
  if (style > 0.9 && D < 46.0) { float x = smoothstep(0.9, 1.0, style); d += 7.0 * x; w += 14.0 * x; soft += 0.35 * x; }
  float close = 1.0 - smoothstep(80.0, 1000.0, t); w *= 1.0 - 0.5 * close * step(soft, 1.0);
  if (k.w < 160.0) { float c = -k.w + (n.g - 0.5) * 26.0 * (0.35 + churn); d = max(d, c); }   // the hole the body leaves
  rag = soft; return d;
}
float dens(float d, float w) { float x = clamp(-d / w, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
float hg(float m, float g) { float k = 1.0 + g * g - 2.0 * g * m; return (1.0 - g * g) / (12.5663706 * k * sqrt(k)); }
vec3 phases; vec3 phases2;
vec3 light(vec3 p, float t, float d0, float dn, float crease, float w) {
  float c1, w1, r1, tau = dn * SV * 2.5;
  float a = surface(p + uSunDir * 11.0, t, 1, c1, w1, r1); tau += dens(a, w1) * SV * 11.0; float face = phases2.x * mix(0.25, 1.0, smoothstep(60.0, 260.0, p.y));
  float b = surface(p + uSunDir * 42.0, t, 2, c1, w1, r1); tau += dens(b + 5.0, w1 + 18.0) * SIGMA * 44.0; tau *= 1.0 - (0.62 - 0.40 * back) * face;   // seen with the light, small hollows are filled by their neighbours
  tau *= 1.0 - 0.72 * taut; crease = mix(crease, 0.75, taut);   // a stretched skin of cloud glows through: its small bumps cast no hard shade, the long slope alone models it
  float m1 = macro(p + uSunDir * 86.0 - wk.xyz), broad = smoothstep(-0.25, 0.85, (m1 - d0) / 86.0); tau += smoothstep(8.0, -22.0, m1) * SIGMA * 60.0;
  // Thin cloud far off toward the sun lays wide soft shadows over towers and deck.
  tau += 4.6 * smoothstep(0.50, 0.80, textureLod(tLobe, (p - uSunDir * p.y / uSunDir.y * 0.12) / 2900.0 + 0.17, 1.0).b) * mix(0.8, 1.0, smoothstep(120.0, 420.0, p.y)) * (1.0 - back);
  // Seen with the light, the shadows of whole banks are what models a cloud at all. Behind the start they are already in the sunlight volume.
  if (back > 0.0 && p.z < 60.0) tau += 14.0 * back * smoothstep(60.0, -330.0, p.z) * castShade(tLobe, p, jig);
  vec3 far = uSunDir * 132.0; vec4 v = textureLod(tSunVol, shVolUv(p + far), 0.0);
  if (back > 0.0) {   // light that has come this far has no slits: on distant towers it stays only where a stretch of 100 m is lit from side to side, so wide light keeps its shape
    vec3 q = p + far + jig * vec3(110.0, 60.0, 110.0), side = vec3(uSunDir.z, 0.0, -uSunDir.x) * 50.0; float v1 = textureLod(tSunVol, shVolUv(q), 0.0).r, slit = smoothstep(1200.0, 2200.0, t) * smoothstep(20.0, 120.0, p.y);
    if (slit > 0.0 && v1 > 0.03) { vec4 n = vec4(textureLod(tSunVol, shVolUv(q - 2.0 * side), 0.0).r, textureLod(tSunVol, shVolUv(q - side), 0.0).r, textureLod(tSunVol, shVolUv(q + side), 0.0).r, textureLod(tSunVol, shVolUv(q + 2.0 * side), 0.0).r);
      v1 = mix(v1, min(v1, max(min(n.y, n.z), max(min(n.x, n.y), min(n.z, n.w)))), slit); }
    v.r = mix(v.r, v1, back); }
  tau += p.y + far.y > ${TOP} ? 0.0 : mix(-10.0 * log(max(v.r, 0.004)), 15.0 * pow(1.0 - v.r, 1.4), back);   // the coarse volume shows its cells if the edge is cut hard
  if (tau < 16.0) tau += -log(max(bodyShadow(p), 0.02));
  // Three scattering orders: each travels further through the cloud and forgets more of its direction.
  vec3 s = phases.y * exp(-tau * vec3(0.355, 0.387, 0.44)) + phases.z * exp(-tau * vec3(0.165, 0.18, 0.205)) * smoothstep(17.0, 7.0, tau);   // light that has wandered further comes out redder
  float high = back * smoothstep(30.0, 240.0, p.y);   // a tower seen with the light: the wide shadows model it, small folds fill with scattered light
  crease = mix(crease, max(crease, 0.70), high); float facing = clamp((a - d0) / 11.0, -1.0, 1.4) * (1.0 - 0.7 * taut) + 0.35 * taut, form = 1.0, slant = 1.0;
  if (back > 0.0) {   // far off, metre-sized slopes are grain: let the slope of the whole lobe and of the tower itself carry the light, as big soft forms
    float far1 = high * smoothstep(700.0, 1800.0, t); facing = mix(facing, clamp((b - d0) / 42.0 * 1.1 + 0.1, -1.0, 1.2), 0.75 * far1);
    slant = smoothstep(-0.25, 0.80, (m1 - stand) / 86.0); form = mix(1.0, mix(0.34, 1.16, slant), high);
  } s *= mix(mix(0.42, 0.88 - 0.40 * back + 0.36 * high, face), 1.14, smoothstep(-0.50, 1.05, facing)) * mix(mix(0.30, 0.70 - 0.22 * back, face), 1.16, smoothstep(-0.32, 0.92, mix((b - d0) / 42.0, 0.5, 0.7 * taut))) * mix(1.0, mix(0.52 - 0.20 * back, 1.08 + 0.08 * back, broad), 0.35 + 0.65 * phases2.x); s *= form; s += phases.x * exp(-tau) * (0.55 + 0.45 * smoothstep(-0.3, 0.6, facing));   // the field's own slope toward the sun: relief shading for free
  // Half-lit gold prints as brown. Away from the sun, light falls off quickly into the blue instead, and near cloud is cream rather than rose.
  float lvl = s.r / (phases.y + phases.z); s *= mix(1.0, mix(smoothstep(-0.05, 0.50, lvl), smoothstep(-0.12, 0.34, lvl), high) * (0.62 + 0.42 * min(lvl, 1.2)) * mix(0.84, 1.06, smoothstep(0.25, 0.92, crease)), back); s *= mix(vec3(1.0), mix(vec3(1.0, 1.045, 0.92), vec3(0.985, 1.03, 1.02), high), back * smoothstep(5200.0, 2600.0, t));
  s *= mix(vec3(1.0), vec3(0.90, 1.05, 1.16), back * smoothstep(0.80, 0.15, lvl) * smoothstep(7000.0, 3000.0, t));   // half light is grey, not brown
  float powder = 1.0 - 0.14 * exp(-dn * 2.2 - tau * 1.2) * phases2.x;
  vec4 v0 = textureLod(tSunVol, shVolUv(p + vec3(0.0, 24.0, 0.0)), 0.0);
  float open = v0.g;
  float fold = mix(mix(0.56, 0.74, face), 1.0, smoothstep(0.10, 0.85, crease));
  vec3 amb = (uSH[0] + 0.95 * uSH[2]) * vec3(0.72, 1.02, 1.24) * (0.18 + 0.78 * open * open) * fold * mix(0.74, 1.18, smoothstep(-0.5, 0.9, facing));
  amb *= mix(vec3(1.0), mix(vec3(0.98, 1.0, 0.94) * mix(0.58, 1.02, smoothstep(0.05, 0.75, slant + 0.35 * facing)), vec3(1.30, 1.22, 1.00), high), back * (1.0 - smoothstep(-0.05, 0.62, lvl)));   // shaded cloud is modelled by the glow of the sky on the sun's side
  // The shaded deck lies open to the whole sky: soft violet-blue crowns, and no dark veins between them. Not toward the sun, where it stands against the glare.
  float airy = smoothstep(480.0, 90.0, p.y) * smoothstep(0.26, 0.50, phases2.x) * smoothstep(1.6, 5.0, tau) * smoothstep(-330.0, -120.0, p.y);
  if (airy > 0.0) {   // one hue, or the shade looks like marble: only its brightness follows the cloud
    const vec3 W = vec3(0.25, 0.55, 0.20); vec3 tint = (uSH[0] + 0.95 * uSH[2]) * vec3(0.62, 0.76, 0.94); float want = mix(0.52, 1.0, smoothstep(0.25, 0.80, crease)) * mix(0.80, 1.12, smoothstep(-0.5, 0.9, facing)) * (0.40 + 0.60 * open); amb = mix(amb, tint * max(want, dot(amb, W) / dot(tint, W)), 0.95 * airy); }
  amb *= 1.0 + mix(0.5, 1.8, smoothstep(0.8, 4.0, tau)) * (1.0 - taut) * lift * smoothstep(0.02, 0.20, phases2.x);   // the sky lights the top of every dome: that is what draws a cloud in the shade
  vec3 bounce = uSunCol * vec3(0.012, 0.011, 0.012) * smoothstep(0.30, 0.87, v0.r) * (1.0 - 0.6 * open) * fold;
  // Deep inside, light has bounced so often that it comes from everywhere: grey-white, never black. Same for the underside.
  vec3 glow = (uSH[0] * vec3(0.95, 1.05, 1.16) + uSunCol * 0.006) * (1.15 * smoothstep(-52.0, -70.0, max(stand, 10.0 - wk.w * 0.5)) * (0.45 + 0.55 * smoothstep(-300.0, 100.0, p.y)) + 0.10 * smoothstep(-200.0, -330.0, p.y));
  amb += glow * (1.0 - smoothstep(2500.0, 5000.0, t));   // it is meant for the hole round the body; far rays that overshoot into a tower must not light up
  // Light that skims the haze for many kilometres loses green and blue: far towers turn from gold to rose, their feet first.
  float way = max(t - 1700.0, 0.0) * (1.0 + 0.7 * smoothstep(1100.0, 0.0, p.y)); vec3 red = exp(-min(way, mix(26000.0, 9000.0, back)) * mix(vec3(0.4e-5, 5.8e-5, 6.6e-5), vec3(0.4e-5, 5.4e-5, 8.4e-5), back));
  if (uShape > 0.0 && wk.w < 230.0) { float hide = 1.0 - 0.80 * uShape * smoothstep(230.0, 40.0, wk.w); s *= hide * mix(vec3(0.84, 1.0, 1.24), vec3(1.0), hide); amb *= mix(hide, 1.0, 0.35); bounce *= hide; }   // dark skin close under the cloud swallows the light that wanders down to it
  return uSunCol * red * s * powder * mix(mix(vec3(0.90, 0.83, 0.72), vec3(1.0, 0.96, 0.90), face), vec3(1.03), fold) + amb + bounce;
}
vec3 ocean(vec3 p, vec3 rd) {
  vec2 q = p.xz; float e = 14.0;
  vec3 n = vec3(0.0, 1.0, 0.0); vec4 a = textureLod(tLobe, vec3(q / 610.0, uTime * 0.012), 0.0), b = textureLod(tLobe, vec3(q.yx / 173.0, uTime * 0.021), 0.0);
  vec4 g = textureLod(tLobe, vec3(q / 47.0, uTime * 0.05), max(0.0, log2(length(p - uCamPos) * uPix / 0.4)));
  n.xz = (a.gb - 0.5) * 0.12 + (b.gr - 0.5) * 0.16 + (g.rg - vec2(0.56, 0.5)) * 0.22; n = normalize(n);
  vec3 r = reflect(rd, n); r.y = max(abs(r.y), 0.30); float f = 0.02 + 0.98 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
  float lit = textureLod(tSunVol, shVolUv(p + uSunDir * (${'-430.0'} - p.y) / uSunDir.y), 0.0).r; lit = smoothstep(0.30, 0.92, lit);
  float gl = pow(max(dot(r, uSunDir), 0.0), 220.0);
  return vec3(0.004, 0.016, 0.030) * 2.0 + shSky(r) * f * 0.55 + uSunCol * lit * (gl * 9.0 * f + vec3(0.001, 0.003, 0.004));
}
// Grey curtains of rain hanging under the deck, seen through its openings.
vec3 rain(vec3 sea, vec3 rd, float to) {
  float a = max((-360.0 - uCamPos.y) / rd.y, 0.0), len = min(to - a, 5000.0), T = 1.0; vec3 S = vec3(0.0), amb = uSH[0] * 0.16;
  for (int i = 0; i < 6; i++) {
    vec3 p = uCamPos + rd * (a + len * (float(i) + 0.5) / 6.0); vec2 q = p.xz + p.y * vec2(0.22, -0.10);
    float r = smoothstep(0.50, 0.78, textureLod(tLobe, vec3(q / 5200.0, 0.3), 0.0).b) * (0.35 + 1.3 * textureLod(tLobe, vec3(q / 330.0, p.y / 5200.0), 0.0).g);
    float k = exp(-r * len / 6.0 * 0.0016), lit = smoothstep(0.4, 0.92, textureLod(tSunVol, shVolUv(vec3(p.x, -425.0, p.z) + uSunDir * (-425.0 - p.y) / uSunDir.y), 0.0).r);
    S += T * (1.0 - k) * (amb + uSunCol * lit * 0.05); T *= k;
  }
  return sea * T + S;
}
// The anvil sheet: a few looks through a thin slab of ice cloud. Dark underneath, burning where it is thin against the sun.
const float VY = 2660.0, VH = 170.0;
float veilAt(vec2 q, float l) { return textureLod(tVeil, q / 16384.0 + 0.5, l).r; }
vec4 veil(vec3 ro, vec3 rd, float mu, out float tv) {
  tv = 1e9; if (rd.y < 0.02) return vec4(0.0, 0.0, 0.0, 1.0);
  float t0 = (VY - VH - ro.y) / rd.y, t1 = (VY + VH - ro.y) / rd.y, T = 1.0; if (t0 < 0.0 || t0 > 45000.0) return vec4(0.0, 0.0, 0.0, 1.0); tv = (t0 + t1) * 0.5;
  float l = max(0.0, log2(tv * uPix / rd.y / 16.0) * 0.5); vec3 p = ro + rd * tv; vec2 sd = uSunDir.xz; float k = veilAt(p.xz, l); if (k < 0.004) return vec4(0.0, 0.0, 0.0, 1.0);
  float s1 = veilAt(p.xz + sd * 130.0, l), s2 = veilAt(p.xz + sd * 420.0, l), s3 = veilAt(p.xz + sd * 1100.0, l), tau = k * 1.6 + s1 * 0.5 + s2 * 1.6 + s3 * 2.4;
  T = exp(-k * k * 5.5 / sqrt(rd.y * rd.y + 0.05)); float relief = clamp((k - s1) * 1.1, -0.35, 0.5);
  vec3 S = (1.0 - T) * (uSunCol * vec3(1.02, 0.84, 0.76) * (phases.x * exp(-1.6 * tau) + (phases.y * exp(-0.85 * tau * vec3(0.9, 1.0, 1.2)) + 0.4 * phases.z * exp(-0.6 * tau * vec3(0.8, 1.0, 1.3))) * (0.8 + 0.7 * relief)) + uSH[0] * vec3(0.30, 0.36, 0.50) * (0.9 + 0.5 * relief));
  vec3 th, hz = shHaze(ro + rd * tv, th); return vec4(S * th + hz * (1.0 - T), T);
}
// Rain falling from a shelf of cloud onto the deck: a leaning grey curtain, dense on one side and ragged on the other.
vec4 curtain(vec4 k, vec3 ro, vec3 rd, float lim, out float at) {   // k: x, z, radius, height of the shelf
  vec2 lean = vec2(0.42, -0.16) * (k.z > 400.0 ? 1.0 : 0.5), o = ro.xz - k.xy + lean * (ro.y - k.w), d = rd.xz + lean * rd.y; at = 1e9;
  float a = dot(d, d), b = dot(o, d) / a, c = dot(o, o) - k.z * k.z, h = b * b - c / a; if (h <= 0.0 || b > 0.0) return vec4(0.0, 0.0, 0.0, 1.0);
  h = sqrt(h); at = -b; if (at > lim) return vec4(0.0, 0.0, 0.0, 1.0); float y = ro.y + rd.y * at, side = (o.x * d.y - o.y * d.x) / (sqrt(a) * k.z);
  float n = textureLod(tLobe, vec3(side * k.z / 420.0, y / 6200.0, k.x * 0.001), 0.0).g, m = textureLod(tLobe, vec3(side * k.z / 1500.0, y / 9000.0, 0.7), 0.0).g, u = textureLod(tLobe, vec3(side * k.z / 900.0 + 0.3, y / 16000.0, 0.2), 0.0).g;
  float r = 2.0 * h * 0.0021 * smoothstep(-1.0, -0.62, side + 0.25 * (m - 0.5)) * pow(smoothstep(1.0, -0.6, side + 0.7 * (m - 0.5)), 1.6) * (0.25 + 0.9 * n + 0.6 * u) * smoothstep(k.w + 60.0, k.w - 120.0, y) * smoothstep(-90.0, 60.0, y);
  float close = 1.0 - smoothstep(4200.0, 5600.0, at), lit = 0.0;
  if (close > 0.0) {   // near enough to see it fall: fine streaks that run down the curtain, some of them catching the sun
    float a1 = textureLod(tLobe, vec3(side * k.z / 260.0, (y + 26.0 * uTime) / 2600.0, 0.41), 0.0).g, a2 = textureLod(tLobe, vec3(side * k.z / 96.0 + 0.2 * m, (y + 34.0 * uTime) / 1500.0, 0.73), 0.0).g;
    r = mix(r, 2.0 * h * 0.00135 * smoothstep(1.0, 0.35, abs(side) + 0.55 * (a1 - 0.5) + 0.4 * (m - 0.5)) * (0.12 + 1.5 * smoothstep(0.32, 0.72, a1) + 0.9 * smoothstep(0.38, 0.72, a2)) * smoothstep(k.w + 60.0, k.w - 60.0, y) * smoothstep(-90.0, 40.0, y) * mix(0.45, 1.0, smoothstep(0.0, k.w, y + 160.0 * (u - 0.5))), close); vec3 p = ro + rd * (at - h * 0.6);
    lit = close * smoothstep(0.25, 0.9, textureLod(tSunVol, shVolUv(p), 0.0).r);
  }
  float T = exp(-r); vec3 th, hz = shHaze(ro + rd * at, th); return vec4((1.0 - T) * ((uSH[0] * vec3(0.30, 0.29, 0.36) + uSunCol * lit * 0.009 + close * uSH[0] * vec3(0.13, 0.17, 0.20)) * th + hz * 0.55), T);   // darker than the sky beside it
}
void main() {
  vec2 uv = (gl_FragCoord.xy + uJit) / uLow;
  vec4 h = uInvVP * vec4(uv * 2.0 - 1.0, 1.0, 1.0); vec3 rd = normalize(h.xyz / h.w - uCamPos), ro = uCamPos;
  float z = texelFetch(tDepth, ivec2(uv * vec2(textureSize(tDepth, 0))), 0).r, tObj = 1e9;
  if (z < 1.0) { vec4 o = uInvVP * vec4(vec3(uv, z) * 2.0 - 1.0, 1.0); tObj = length(o.xyz / o.w - ro); }
  // Well inside a big object nobody can see the cloud behind it: those rays may stop there.
  bool hid = false; if (z < 1.0) { vec2 b = 16.0 / vec2(textureSize(tDepth, 0)); hid = max(max(textureLod(tDepth, uv + b, 0.0).r, textureLod(tDepth, uv - b, 0.0).r), max(textureLod(tDepth, uv + vec2(b.x, -b.y), 0.0).r, textureLod(tDepth, uv + vec2(-b.x, b.y), 0.0).r)) < 1.0; }
  float mu = dot(rd, uSunDir);
  phases = 3.14159265 * vec3(min(0.66 * hg(mu, 0.82), 1.5) + 0.28 * hg(mu, -0.25), 2.9 * hg(mu, 0.36), 0.60 * hg(mu, 0.10));
  phases2 = vec3(smoothstep(0.8, -0.7, mu)); ${away ? 'back = smoothstep(0.10, -0.55, mu);' : ''}
  float t = 0.0, tEnd = TMAX;
  if (rd.y > 0.0) tEnd = min(tEnd, max(0.0, (${TOP} - ro.y) / rd.y));
  if (ro.y > ${TOP} && rd.y < 0.0) t = (${TOP} - ro.y) / rd.y;
  if (rd.y < 0.0) tEnd = min(tEnd, (${'-425.0'} - ro.y) / rd.y);
  if (hid) tEnd = min(tEnd, tObj + 0.5);
  t = max(t, texelFetch(tCone, ivec2(gl_FragCoord.xy) / 2, 0).r);   // the cone this ray is in has found the first cloud
  vec3 S = vec3(0.0), Sn = vec3(0.0); float T = 1.0, Tn = 1.0, tw = 0.0, tt = 0.0; bool front = tObj < 1e8;
  float c, w, rag, tp = t, dp = -1.0, slope = abs(rd.y), tFarSeen = -1e9; bool in_ = false;
  int ni = 0; vec3 L = vec3(0.0), p = ro; float tL = -1e9, d = 0.0, dt = 0.0, dn = 0.0; bool ask = true;
  // Neighbouring rays run on the graphics card in step. If each lit its cloud wherever it met it, all would wait every time; so they
  // march until they need light, and light together. The same with the long leaps through clear air. The picture is that of one plain loop.
  for (int round_ = 0; round_ < STEPS && ask; round_++) {
    ask = false;
    for (; ni < STEPS; ni++) {
      bool leapt = true;
      for (; ni < STEPS; ni++) {
        if (t >= tEnd || T < 0.045) break;
        if (front && t >= tObj) { front = false; Sn = S; Tn = T; }
        p = ro + rd * t; if (shell && t < tFarSeen + 250.0) { leapt = false; break; }
        tFarSeen = t; float m = mix(40.0, 16.0, smoothstep(900.0, 5000.0, t)); vec2 f = textureLod(tFar, shVolUv(p), 0.0).rg; float gap = 56.0 + m - min(t * uPix * 2.0, 50.0), leap = f.x - gap;
        if (slope < 0.125) leap = max(leap, f.y - 8.0 * (gap - 32.0));
        if (leap > 45.0 && uWakeOn > 0.5 && nearWake(p)) leap = max(min(leap, f.x - gap - 130.0), min(leap, wakeAt(p).w - 150.0));   // near the body the cloud may stand further out than the field knows
        if (leap <= 45.0) { leapt = false; break; }
        t += leap; in_ = false; dp = -1.0;
      }
      if (leapt) break;
      float px = t * uPix; d = surface(p, t, 0, c, w, rag);
      if (d > 0.0) {
        float go = d * 0.80;   // over the deck most rays skim: where the cloud comes nearer only slowly, or falls away, the steps are up to three times as long
        if (d > 46.0) go = min((d - mix(40.0, 16.0, smoothstep(900.0, 5000.0, t))) / (dp > 46.0 && wk.w > 399.0 ? clamp((dp - d) / (t - tp) * 1.4 + 0.2, 0.35, 1.0) : 1.0), d * 0.95);
        tp = t; dp = d; in_ = false; t += max(go, (2.0 + px * (2.0 + 1.6 * smoothstep(2000.0, 7000.0, t))) * (1.0 + 0.055 * float(max(ni - STEPS * 2 / 5, 0)))); continue; }
      dt = mix(3.4, 10.0, rag) * mix(0.65, 1.0, smoothstep(80.0, 900.0, t)) + px * 2.6 + (1.0 - T) * 24.0;
      if (!in_) { in_ = true; tL = -1e9; if (dp > 0.0) { t = mix(tp, t, dp / (dp - d)) + dt * 0.5; if (front) t = min(t, max(tp, tObj - 0.05)); continue; } }   // start exactly at the surface: no step rings
      dn = dens(d, w); dt = min(dt, tEnd - t + 0.5); if (front) dt = min(dt, max(tObj - t, 0.05));
      if (dn > 0.004) {
        if (t - tL > RELIGHT * (0.35 + 0.65 * smoothstep(100.0, 1500.0, t)) + px * 3.0 + (1.0 - T) * 14.0) { ask = true; break; }   // light changes slowly along the ray: look again only every few metres
        ADD
      }
      t += dt;
    }
    if (ask) { L = light(p, t, d, dn, c, w); tL = t; ADD t += dt; ni++; }
  }
  if (ni >= STEPS && t < tEnd && T > 0.0) { p = ro + rd * t; L = light(p, t, 0.0, 0.5, 0.7, 20.0); S += T * L; tt += t * T; tw += T; T = 0.0; }
  if (front) { Sn = S; Tn = T; } if (tObj > TMAX) { Sn = vec3(0.0); Tn = 1.0; }
  if (T < 0.045) T = 0.0;
  float tm = tw > 1e-4 ? tt / tw : 60000.0;
  if (tw > 1e-4) {
    vec3 air, haze = shHaze(ro + rd * tm, air), sky = shSky(vec3(rd.x, max(abs(rd.y) * 0.15, 0.012), rd.z)); float edge = 1.0 - smoothstep(26000.0, 44000.0, tm);
    S = mix(sky * (1.0 - T), S * air + haze * (1.0 - T), edge);
    if (Tn < 1.0) { haze = shHaze(ro + rd * min(tm, tObj), air); Sn = Sn * air + haze * (1.0 - Tn); }
  }
  if (!hid) for (int i = 0; i < RAINS; i++) { float at; vec4 r = curtain(uRain[i], ro, rd, T > 0.0 ? 1e9 : tm, at);   // none of it shows behind solid cloud or a big object
    if (r.a > 0.998) continue; if (at < tm) S = S * r.a + r.rgb; else S += T * r.rgb; T *= r.a; }
  if (rd.y < 0.0 && T > 0.0 && !hid) {
    float to = (-1400.0 - ro.y) / rd.y; vec3 p = ro + rd * min(to, 300000.0); vec3 th, hz = shHaze(p, th), t1, h1 = shHaze(ro + rd * clamp((-40.0 - ro.y) / rd.y, 1.0, min(to, 300000.0)), t1); hz = h1 + max(t1 - th, 0.0) * uSH[0] * vec3(0.30, 0.42, 0.62);   // the sun lights only the air above the deck: far water under a shelf is not orange
    vec3 deep = uSH[0] * vec3(0.10, 0.20, 0.34); float down = smoothstep(0.02, 0.16, -rd.y); vec3 sea = rain(ocean(p, rd), rd, to); sea = sea * th + mix(hz, deep * (1.0 - th), down);
    S += T * sea; if (T > 0.5) tm = to; T = 0.0;
  }
  if (T > 0.0 && rd.y > 0.0 && !hid) { float tv; vec4 v = veil(ro, rd, mu, tv); S += T * v.rgb; if (T > 0.5 && v.a < 0.9) tm = tv; T *= v.a; }
  vec3 bare = shSky(vec3(rd.x, max(rd.y, 0.001), rd.z));
  oFar = vec4(min(S, vec3(400.0)), T); oMeta = vec4(min(tm, 60000.0), min(tObj, 60000.0), max(bare.r, max(bare.g, bare.b)), 1.0); oNear = tObj > TMAX ? vec4(0.0, 0.0, 0.0, 1e3) : vec4(min(Sn, vec3(400.0)), Tn);   // a = 1000: this ray met no object
}`;

// Sunlit share of the air, slice by slice: this is what makes the light shafts.
const SHAFTS = /* glsl */`
precision highp float; precision highp sampler3D; layout(location=0) out vec4 o; uniform mat4 uInvVP; ${GLSL_LIGHT}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy), t = c / ivec2(uShaft); vec2 uv = (vec2(c - t * ivec2(uShaft))) / (uShaft - 1.0); int k = t.y * 4 + t.x;
  vec4 h = uInvVP * vec4(uv * 2.0 - 1.0, 1.0, 1.0); vec3 rd = normalize(h.xyz / h.w - uCamPos); float a = 0.0, w = 0.0, d0 = 0.0;
  for (int i = 0; i <= k * 2 + 1; i++) {
    float d1 = ${SHAFT.near.toFixed(1)} * exp2(float(i - 1) * 0.25), dt = d1 - d0, d = (d0 + d1) * 0.5; vec3 p = uCamPos + rd * d; d0 = d1; float n = dt * exp(-max(p.y, -200.0) / 620.0) * exp(-d / 26000.0);
    if (p.y < -60.0) n *= 0.25; a += n * shCloudShadow(p); w += n;
  }
  o = vec4(a / max(w, 1e-5));
}`;
// What every pixel must know about the rays around it, worked out once per ray: their mean and spread, compressed as in the pass below, the depth to follow, and the bare sky.
const STAT = /* glsl */`
precision highp float; layout(location=0) out vec4 oMean; layout(location=1) out vec4 oDev; layout(location=2) out vec4 oDep; uniform sampler2D tFar, tMeta; uniform vec2 uLow;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), mx = ivec2(uLow) - 1; float K = texelFetch(tMeta, p, 0).b, w = 0.0, w2 = 0.0, tm = 1e9, ta = 0.0; vec4 a = vec4(0.0), b = vec4(0.0), q = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 c = clamp(p + ivec2(x, y), ivec2(0), mx); vec4 v = texelFetch(tFar, c, 0); v /= 1.0 + max(v.r, max(v.g, v.b)) + K * v.a; int n = abs(x) + abs(y); float k = n == 0 ? 1.0 : n == 1 ? 0.05 : 0.0025, k2 = n == 0 ? 1.0 : n == 1 ? 0.25 : 0.06;
    a += v * k; w += k; b += v * k2; q += v * v * k2; w2 += k2; if (n < 2) { float z = texelFetch(tMeta, c, 0).r; tm = min(tm, z); ta += z * (n == 0 ? 0.72 : 0.07); }
  }
  a /= w; oMean = a; oDev = sqrt(max(q / w2 - 2.0 * a * b / w2 + a * a, 0.0)); oDep = vec4(tm > ta * 0.85 ? ta : tm, K, 0.0, 1.0);   // the nearest depth only where there is a real step
}`;
// One pass over the full picture: the new cloud rays joined with the last frames, then objects over clouds over sky.
// Weights keep very bright samples from sparkling; the clamp keeps history from trailing.
const RESOLVE = /* glsl */`
precision highp float; precision highp sampler3D; layout(location=0) out vec4 o; layout(location=1) out vec4 oN; layout(location=2) out vec4 oScene;
${GLSL_LIGHT}${GLSL_COMPOSE}
uniform sampler2D tFar, tMeta, tHist, tHistN, tNear, tDepth, tMean, tDev, tDep; uniform vec2 uJit, uLow, uRes; uniform mat4 uInvVP, uPrevVP; uniform float uValid;
// Colour and transparency are compressed together, counting the sky behind (K). Compressing colour alone darkens every cloud edge.
float K = 1.0;
vec4 enc(vec4 c) { return c / (1.0 + max(c.r, max(c.g, c.b)) + K * c.a); }
vec4 dec(vec4 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)) - K * c.a, 2e-3); }
vec4 cubic(vec2 uv) {
  vec2 p = uv * uRes, c = floor(p - 0.5) + 0.5, f = p - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w12 = w1 + w2;
  vec2 a = (c - 1.0) / uRes, b = (c + w2 / w12) / uRes, d = (c + 2.0) / uRes;
  vec4 s = enc(texture(tHist, b)) * w12.x * w12.y; float k = w12.x * w12.y;
  s += enc(texture(tHist, vec2(a.x, b.y))) * w0.x * w12.y; k += w0.x * w12.y; s += enc(texture(tHist, vec2(d.x, b.y))) * w3.x * w12.y; k += w3.x * w12.y;
  s += enc(texture(tHist, vec2(b.x, a.y))) * w12.x * w0.y; k += w12.x * w0.y; s += enc(texture(tHist, vec2(b.x, d.y))) * w12.x * w3.y; k += w12.x * w3.y;
  return s / k;
}
vec4 encN(vec4 c) { return vec4(c.rgb / (1.0 + max(c.r, max(c.g, c.b))), c.a); }
vec4 decN(vec4 c) { return vec4(c.rgb / max(1.0 - max(c.r, max(c.g, c.b)), 2e-3), c.a); }
// The cloud between the eye and the object in this pixel, from the nearest rays that met the same object, steadied over time.
vec4 nearCloud(float z) {
  // Depth keeps one sample of each pixel: a hair-thin rope can colour a pixel and leave no depth in it. Its neighbours know, or the rope itself two pixels on.
  ivec2 c = ivec2(gl_FragCoord.xy), mx = ivec2(uRes) - 1;
  if (z >= 1.0) for (int i = 0; i < 4; i++) z = min(z, texelFetch(tDepth, clamp(c + (i < 2 ? ivec2(i * 2 - 1, 0) : ivec2(0, i * 2 - 5)), ivec2(0), mx), 0).r);
  if (z >= 1.0) for (int i = 0; i < 12; i++) { float a = float(i) * 0.5235988 + 0.2; z = min(z, texelFetch(tDepth, clamp(c + ivec2(round(vec2(cos(a), sin(a)) * (i % 2 == 0 ? 1.5 : 2.6))), ivec2(0), mx), 0).r); }
  if (z >= 1.0) return vec4(0.0, 0.0, 0.0, 1.0);
  vec4 wp = uInvVP * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0); wp.xyz /= wp.w; float t = length(wp.xyz - uCamPos); vec2 q = vUv * uLow - uJit, ip = floor(q); vec4 s = vec4(0.0), m2 = vec4(0.0), sd = vec4(0.0); float w = 0.0;
  // Most of a big body stands in clear air: if the ray here met the same object and none of the nine met any vapour before theirs, that is all there is to know.
  if (abs(texelFetch(tMeta, clamp(ivec2(ip), ivec2(0), ivec2(uLow) - 1), 0).g - t) < t * 0.05 + 10.0) {
    vec2 z = 1.0 / vec2(textureSize(tNear, 0)), a = clamp(ip, vec2(0.5), uLow - 0.5) * z, b = clamp(ip + 1.0, vec2(0.5), uLow - 0.5) * z;
    vec4 e = abs(vec4(textureLod(tNear, a, 0.0).a, textureLod(tNear, b, 0.0).a, textureLod(tNear, vec2(a.x, b.y), 0.0).a, textureLod(tNear, vec2(b.x, a.y), 0.0).a) - 1.0); if (max(max(e.x, e.y), max(e.z, e.w)) < 0.002) return vec4(0.0, 0.0, 0.0, 1.0); }
  // Vapour is thin and torn, so single rays disagree widely. A box drawn round four of them jumps from cell to cell and prints the cells
  // into the picture; a spread weighted over nine slides smoothly.
  for (int i = 0; i < 9; i++) {
    ivec2 k = ivec2(i % 3, i / 3) - 1, n = clamp(ivec2(ip) + k, ivec2(0), ivec2(uLow) - 1); vec2 m = texelFetch(tMeta, n, 0).rg, b = ip + vec2(k) + 0.5 - q; float g = exp(-dot(b, b) * 1.7);
    vec4 v = texelFetch(tNear, n, 0); if (v.a > 1.5) v = vec4(0.0, 0.0, 0.0, 1.0); float same = exp(-abs(m.g - t) / (t * 0.03 + 6.0) * 1.5) + 1e-4; same = max(same, smoothstep(0.45, 0.05, v.a) * step(m.r, min(t, m.g) + 2.0));   // solid cloud in front hides what the ray would have met
    if (m.g > t * 1.3 + 30.0) v = m.r > t ? vec4(0.0, 0.0, 0.0, 1.0) : v; v = encN(v); s += v * g * same; m2 += v * v * g * same; w += g * same;
  }
  // A silhouette pixel whose four rays all missed the object: look one ring further before giving up.
  if (w < 0.01) for (int i = 0; i < 16; i++) {
    ivec2 n = clamp(ivec2(ip) + ivec2(i & 3, i >> 2) - 1, ivec2(0), ivec2(uLow) - 1); float g = texelFetch(tMeta, n, 0).g;
    if (g < 6e4 && abs(g - t) < t * 0.1 + 12.0) { vec4 v = encN(texelFetch(tNear, n, 0)); s += v; m2 += v * v; w += 1.0; }
  }
  if (w < 0.01) { s = vec4(0.0); w = 0.0; for (int i = 0; i < 4; i++) {   // thinner than the grid of rays: judge by the depth of the cloud itself
    ivec2 n = clamp(ivec2(ip) + ivec2(i & 1, i >> 1), ivec2(0), ivec2(uLow) - 1); float g = texelFetch(tMeta, n, 0).r, in_ = smoothstep(t + 45.0, t + 5.0, g); s += mix(vec4(0.0, 0.0, 0.0, 1.0), texelFetch(tFar, n, 0), in_); w += 1.0; } return s / w; }   // these rays met no object, so all their cloud counts
  s /= w; sd = sqrt(max(m2 / w - s * s, 0.0)); vec4 pc = uPrevVP * vec4(wp.xyz, 1.0); vec2 pv = pc.xy / pc.w * 0.5 + 0.5;
  if (uValid > 0.5 && pc.w > 0.0 && all(greaterThan(pv, vec2(0.0))) && all(lessThan(pv, vec2(1.0)))) { vec4 box = sd * 1.6 + 0.02; s = mix(clamp(encN(textureLod(tHistN, pv, 0.0)), s - box, s + box), s, 0.10); }
  return decN(s);
}
void main() {
  vec4 h = uInvVP * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 rd = normalize(h.xyz / h.w - uCamPos); vec4 obj = texelFetch(tObj, ivec2(gl_FragCoord.xy), 0); float z = texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).r;
  oN = obj.a > 0.0 || z < 1.0 ? nearCloud(z) : vec4(0.0, 0.0, 0.0, 1.0);
  vec2 q = vUv * uLow - uJit, ip = floor(q), at = clamp(q, vec2(0.5), uLow - 0.5) / vec2(textureSize(tMean, 0)), d = (ip + 0.5 - q) * uRes / uLow; ivec2 ic = clamp(ivec2(ip), ivec2(0), ivec2(uLow) - 1);
  vec4 wide = textureLod(tMean, at, 0.0), sd = textureLod(tDev, at, 0.0), dk = texelFetch(tDep, ic, 0); float wm = exp(-dot(d, d) * 0.95), tm = dk.r; K = dk.g;
  if (max(sd.r, max(sd.b, sd.a)) < 1e-4 && max(wide.r, wide.b) < 1e-4) { o = vec4(0.0, 0.0, 0.0, 1.0); oScene = compose(o, oN, obj, z, rd); return; }   // open sky
  vec4 pc = uPrevVP * vec4(uCamPos + rd * tm, 1.0); vec2 pv = pc.xy / pc.w * 0.5 + 0.5;
  bool ok = uValid > 0.5 && pc.w > 0.0 && all(greaterThan(pv, vec2(0.0))) && all(lessThan(pv, vec2(1.0)));
  vec4 r = wide;
  if (ok) {
    vec4 hist = cubic(pv); float move = clamp(length((pv - vUv) * uRes) / 24.0, 0.0, 1.0), g = mix(2.3, 1.25, move);
    vec4 box = g * sd + 0.012 * (1.0 - move), cl = clamp(hist, wide - box, wide + box);
    float gone = clamp(length(hist - cl) * 3.0, 0.0, 1.0);
    float al = clamp(wm, 0.0, 1.0) * 0.105 + 0.006; al = mix(al, 0.42, smoothstep(0.05, 0.6, gone));
    vec4 cur = mix(wide, enc(texelFetch(tFar, ic, 0)), smoothstep(0.02, 0.3, wm) * (1.0 - smoothstep(0.03, 0.25, gone))); r = mix(cl, cur, al);
  }
  o = dec(max(r, 0.0)); o.a = min(o.a, 1.0); oScene = compose(o, oN, obj, z, rd);
}`;

export class Clouds {
  constructor(ctx, Q) { this.ctx = ctx; this.Q = Q; this.scale = Q.scale; this.frame = 0; this.valid = 0; this.low = new THREE.Vector2(4, 4); this.res = new THREE.Vector2(4, 4); this.jit = new THREE.Vector2(); this.invVP = new THREE.Matrix4(); this.vp = new THREE.Matrix4(); this.prevVP = new THREE.Matrix4(); }
  build(rt, cirrus) {
    const depthTexture = rt.depthTexture;
    const F = floatType(this.ctx.renderer), [SX, SY] = this.Q.shaft; LIGHT_UNIFORMS.uShaft.value.set(SX, SY);
    this.lowRt = target(4, 4, { count: 3, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); this.lowRt.textures[1].minFilter = this.lowRt.textures[1].magFilter = THREE.NearestFilter; this.lowRt.textures[1].type = F;
    this.hist = [0, 1].map(() => target(4, 4, { count: 3 }));   // cloud, cloud before the object, the finished scene
    this.coneRt = target(4, 4, { format: THREE.RedFormat, type: F, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.coneSize = new THREE.Vector2(4, 4); const pix = { value: 0.001 }; this.cone2Rt = this.coneRt.clone();
    this.cone = pass({ ...LIGHT_UNIFORMS, ...FIELD_UNIFORMS, ...WAKE_UNIFORMS, uInvVP: { value: this.invVP }, uSize: { value: this.coneSize }, uPix: pix, uWakeOn: { value: 1 } }, CONE);
    this.cone2 = pass({ ...LIGHT_UNIFORMS, ...FIELD_UNIFORMS, ...WAKE_UNIFORMS, tCone: { value: this.coneRt.texture }, tDepth: { value: depthTexture }, uInvVP: { value: this.invVP }, uLow: { value: this.low }, uPix: pix, uWakeOn: { value: 1 } }, CONE2);
    this.shaftRt = target(SX * 4, SY * 4, { type: THREE.UnsignedByteType, format: THREE.RedFormat }); const { tShaft, uShaftVP, ...rest } = LIGHT_UNIFORMS;
    this.shaft = pass({ ...rest, tShaft: { value: null }, uShaftVP: { value: new THREE.Matrix4() }, uInvVP: { value: this.invVP } }, SHAFTS); tShaft.value = this.shaftRt.texture; uShaftVP.value = this.vp;
    this.march = pass({ tCone: { value: this.cone2Rt.texture }, ...LIGHT_UNIFORMS, ...FIELD_UNIFORMS, ...WAKE_UNIFORMS, tDepth: { value: depthTexture }, uInvVP: { value: this.invVP }, uJit: { value: this.jit }, uLow: { value: this.low }, uPix: pix, uWakeOn: { value: 1 }, uRain: { value: RAIN.map(a => new THREE.Vector4(...a)) } }, march(this.Q, true));
    // What clouds need when the sun is behind us costs every ray, even where it adds nothing: when no ray looks that way, a leaner copy draws the same picture.
    this.lean = pass(this.march.uniforms, march(this.Q, false)); this.dir = new THREE.Vector3();
    this.statRt = target(4, 4, { count: 3 }); this.stat = pass({ tFar: { value: this.lowRt.textures[0] }, tMeta: { value: this.lowRt.textures[1] }, uLow: { value: this.low } }, STAT);
    this.resolve = pass({ ...LIGHT_UNIFORMS, tMean: { value: this.statRt.textures[0] }, tDev: { value: this.statRt.textures[1] }, tDep: { value: this.statRt.textures[2] }, tFar: { value: this.lowRt.textures[0] }, tMeta: { value: this.lowRt.textures[1] }, tHist: { value: null }, tHistN: { value: null }, tNear: { value: this.lowRt.textures[2] }, tDepth: { value: depthTexture }, tObj: { value: rt.texture }, tCirrus: { value: cirrus }, uJit: { value: this.jit }, uLow: { value: this.low }, uRes: { value: this.res }, uInvVP: { value: this.invVP }, uPrevVP: { value: this.prevVP }, uValid: { value: 0 } }, RESOLVE);
  }
  resize(w, h) { this.res.set(w, h); this.low.set(Math.max(2, Math.ceil(w * this.scale)), Math.max(2, Math.ceil(h * this.scale))); this.lowRt.setSize(this.low.x, this.low.y); this.statRt.setSize(this.low.x, this.low.y); this.coneSize.set(Math.ceil(this.low.x / 8), Math.ceil(this.low.y / 8)); this.coneRt.setSize(this.coneSize.x, this.coneSize.y); this.cone2Rt.setSize(Math.ceil(this.low.x / 2), Math.ceil(this.low.y / 2)); this.hist.forEach(t => t.setSize(w, h)); this.valid = 0; }
  reset() { this.valid = 0; this.frame = 0; }
  // Before the scene is drawn: this frame's matrices, and the haze the materials will read.
  prepare(camera) {
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.invVP.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    draw(this.ctx.renderer, this.shaft, this.shaftRt);
  }
  // Returns the finished scene in linear light.
  render(camera) {
    const r = this.ctx.renderer, i = this.frame++ % 16 + 1, u = this.march.uniforms;
    let a = 0, b = 0, f = 0.5, k = i; while (k) { a += f * (k % 2); k >>= 1; f /= 2; } f = 1 / 3; k = i; while (k) { b += f * (k % 3); k = Math.floor(k / 3); f /= 3; }
    this.jit.set(a - 0.5, b - 0.5);
    // While the creature is up it takes the eye and most of the frame: a tenth fewer rays each way then, eased in and out. The frames that are joined over time hide the step.
    const part = this.scale * (1 - 0.1 * (1 - WAKE_UNIFORMS.uShape.value)); this.low.set(Math.max(2, Math.ceil(this.res.x * part)), Math.max(2, Math.ceil(this.res.y * part))); this.lowRt.viewport.set(0, 0, this.low.x, this.low.y); this.statRt.viewport.copy(this.lowRt.viewport); this.cone2Rt.viewport.set(0, 0, Math.ceil(this.low.x / 2), Math.ceil(this.low.y / 2));
    u.uPix.value = 2 * Math.tan(camera.fov * Math.PI / 360) / this.low.y;
    if (this.off) return null;   // ?q=noclouds: for measuring what the clouds cost
    draw(r, this.cone, this.coneRt); draw(r, this.cone2, this.cone2Rt);
    const h = Math.tan(camera.fov * Math.PI / 360), edge = Math.atan(h * Math.hypot(1, camera.aspect)) + 0.01, sunward = camera.getWorldDirection(this.dir).angleTo(LIGHT_UNIFORMS.uSunDir.value) + edge < Math.acos(0.10);
    if (!this.both) { this.both = true; draw(r, sunward ? this.march : this.lean, this.lowRt); }   // compile both before play
    draw(r, sunward ? this.lean : this.march, this.lowRt);
    const cur = this.hist[this.frame & 1], old = this.hist[(this.frame + 1) & 1], q = this.resolve.uniforms; q.tHist.value = old.textures[0]; q.tHistN.value = old.textures[1]; q.uValid.value = this.valid;
    draw(r, this.stat, this.statRt); draw(r, this.resolve, cur); this.prevVP.copy(this.vp); this.valid = 1; return cur.textures[2];
  }
}
