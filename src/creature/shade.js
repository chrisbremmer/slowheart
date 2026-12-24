// Light on wet hide, shared by everything that belongs to the animal, and the shadow its own body throws.
import * as THREE from 'three';
import { SPINE_N } from '../core/shared.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';

export const SHADOW_N = 40;
export const SELF = { uRad: { value: new Float32Array(SHADOW_N) } };
export { LIGHT_UNIFORMS, GLSL_LIGHT };

// Vertex stage: is the sun behind another part of the body? Spheres strung on the spine, softened with distance.
export const GLSL_SELF_SHADOW = /* glsl */`
uniform float uRad[${SHADOW_N}];
float selfShadow(vec3 w, float s){
  float lit = 1.0;
  for (int i = 0; i < ${SHADOW_N}; i++) {
    float si = float(i) / ${(SHADOW_N - 1).toFixed(1)}, r = uRad[i]; vec3 c = texelFetch(uSpineTex, ivec2(int(si * ${(SPINE_N - 1).toFixed(1)}), 0), 0).xyz - w;
    float t = dot(c, uSunDir); if (t < 0.0) continue; float d = length(c - uSunDir * t), far = smoothstep(1.3, 2.4, abs(si - s) * 1609.0 / max(r, 12.0));
    lit = min(lit, 1.0 - far * smoothstep(r + 3.0 + t * 0.02, r - 6.0 - t * 0.02, d));
  }
  return lit;
}`;
export const GLSL_HIDE_LIGHT = /* glsl */`
float hGgx(float nh, float a){ float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159 * d * d); }
float hVis(float nl, float nv, float a){ float k = a * 0.5; return 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)); }
// n: hide normal, f: normal of the water film on top, wet: how much film there is, sss: how thin and fleshy
vec3 hideLight(vec3 n, vec3 f, vec3 v, vec3 alb, float rough, float wet, float filmRough, float ao, float sun, float sss){
  vec3 S = shSunColor(); float nl = dot(n, uSunDir), nv = max(dot(n, v), 0.02), NL = max(nl, 0.0); vec3 hv = normalize(v + uSunDir);
  // light bleeds past the terminator, red furthest
  vec3 wrap = sss * vec3(0.26, 0.10, 0.05); vec3 dif = clamp((nl + wrap) / ((1.0 + wrap) * (1.0 + wrap)), 0.0, 1.0);
  vec3 c = alb * (S * sun * dif + shAmbient(n) * ao * (1.0 + ao * alb));
  float a = max(rough * rough, 0.03), fr = 0.04 + 0.96 * pow(1.0 - max(dot(hv, v), 0.0), 5.0);
  c += S * sun * (NL * 3.14159 * min(hGgx(max(dot(n, hv), 0.0), a) * hVis(NL, nv, a), 40.0) * fr * 0.6 * (1.0 - 0.92 * wet));
  // the film: a tight broken highlight and a mirror of the sky that grows at grazing angles
  float fl = max(dot(f, uSunDir), 0.0), fv = max(dot(f, v), 0.02), b = max(filmRough * filmRough, 0.004);
  vec3 r = reflect(-v, f); float up = smoothstep(-0.35, 0.25, dot(r, n)); r.y = mix(r.y, abs(r.y), 0.85); float occ = clamp(pow(fv + ao, 1.6) - 1.0 + ao, 0.0, 1.0) * up;
  float g = pow(1.0 - fv, 5.0), F = 0.022 + (max(1.0 - filmRough, 0.022) - 0.022) * g;
  c += wet * (shSky(normalize(r)) * F * occ + S * sun * fl * 3.14159 * min(hGgx(max(dot(f, hv), 0.0), b) * hVis(fl, fv, b), 60.0) * (0.02 + 0.98 * pow(1.0 - max(dot(hv, v), 0.0), 5.0)) * smoothstep(0.0, 0.12, nl));
  float Fr = 0.04 + (max(1.0 - rough, 0.04) - 0.04) * pow(1.0 - nv, 5.0); c += (1.0 - wet * 0.7) * shAmbient(reflect(-v, n)) * Fr * occ;
  return c;
}`;
