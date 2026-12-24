// The one lighting model. Every world material includes GLSL_LIGHT and spreads LIGHT_UNIFORMS, so sky, clouds and objects agree.
// BASELINE: the environment owner replaces the bodies but keeps these names and signatures.
import { U } from '../core/shared.js';
export const LIGHT_UNIFORMS = { uSunDir: U.uSunDir, uCamPos: U.uCamPos, uTime: U.uTime };
export const GLSL_LIGHT = /* glsl */`
#ifndef SH_LIGHT
#define SH_LIGHT
uniform vec3 uSunDir; uniform vec3 uCamPos; uniform float uTime;
// All values are linear HDR radiance. Materials output radiance: no tone mapping, no gamma.
vec3 shSunColor() { return vec3(1.0, 0.62, 0.30) * 9.0; }
// Sky radiance in a direction, smooth enough to use for reflections. No sun disc.
vec3 shSky(vec3 d) {
  float h = max(d.y, 0.0), m = max(dot(normalize(d), uSunDir), 0.0);
  vec3 c = mix(vec3(0.95, 0.62, 0.42), vec3(0.10, 0.22, 0.52), 1.0 - exp(-h * 4.0));
  c = mix(c, vec3(0.35, 0.42, 0.60), 0.5 * (1.0 - m) * exp(-h * 3.0));
  return c + vec3(1.4, 0.62, 0.22) * pow(m, 6.0) * exp(-h * 2.0) + vec3(3.0, 1.7, 0.8) * pow(m, 90.0);
}
// Diffuse skylight and cloud bounce arriving at a surface with this normal.
vec3 shAmbient(vec3 n) { return mix(vec3(0.42, 0.36, 0.42), vec3(0.22, 0.34, 0.62), n.y * 0.5 + 0.5) + vec3(0.35, 0.18, 0.08) * max(dot(n, uSunDir), 0.0); }
// 0 in full cloud shadow, 1 in clear sun.
float shCloudShadow(vec3 wp) { return smoothstep(-160.0, 60.0, wp.y); }
// Haze between the camera and a point.
vec3 shAtmosphere(vec3 col, vec3 wp) { vec3 v = wp - uCamPos; float d = length(v); return mix(shSky(vec3(v.x, abs(v.y) * 0.2, v.z) / d), col, exp(-d / 5200.0)); }
#endif
`;
