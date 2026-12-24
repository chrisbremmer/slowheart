// The one lighting model. Every world material includes GLSL_LIGHT and spreads LIGHT_UNIFORMS, so sky, clouds and objects agree.
// Env.build() fills these in once: the sky table, sun and ambient colours, and the baked sunlight volume of the cloud field.
import * as THREE from 'three';
import { U } from '../core/shared.js';

// The cloud field repeats every TILE metres and lives between Y0 and Y1.
export const TILE = 16384, Y0 = -430, Y1 = 1010;
export const LIGHT_UNIFORMS = {
  uSunDir: U.uSunDir, uCamPos: U.uCamPos, uTime: U.uTime,
  uSunCol: { value: new THREE.Vector3(8.9, 6, 3.7) }, uSH: { value: [new THREE.Vector3(1, 1, 1), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
  uDeckCol: { value: new THREE.Vector3(1.4, 1.2, 1.2) }, tSkyLut: { value: null }, tSunVol: { value: null },
  tWake: { value: null }, uWakeBox: { value: new THREE.Vector4(0, 0, 0, 0) }, tShaft: { value: null }, uShaftVP: { value: new THREE.Matrix4() },
};
export const GLSL_LIGHT = /* glsl */`
#ifndef SH_LIGHT
#define SH_LIGHT
uniform vec3 uSunDir; uniform vec3 uCamPos; uniform float uTime;
uniform vec3 uSunCol, uDeckCol; uniform vec3 uSH[4];
uniform highp sampler2D tSkyLut, tShaft; uniform highp sampler3D tSunVol; uniform mat4 uShaftVP;
// All values are linear HDR radiance. Materials output radiance: no tone mapping, no gamma.
vec3 shSunColor() { return uSunCol; }
// Sky radiance in a direction, smooth enough to use for reflections. No sun disc. Below the horizon: the sunlit cloud deck.
vec3 shSky(vec3 d) {
  d = normalize(d);
  float y = max(d.y, 0.0), ca = dot(d.xz, uSunDir.xz) / max(length(d.xz) * length(uSunDir.xz), 1e-5);
  vec2 uv = vec2(sqrt(acos(clamp(ca, -1.0, 1.0)) / 3.14159265), sqrt(y));
  vec3 c = textureLod(tSkyLut, (uv * vec2(95.0, 127.0) + 0.5) / vec2(96.0, 128.0), 0.0).rgb;
  return d.y >= 0.0 ? c : mix(c, uDeckCol * (1.0 - 0.3 * ca), smoothstep(0.0, 0.16, -d.y));
}
// Diffuse skylight and cloud bounce arriving at a surface with this normal.
vec3 shAmbient(vec3 n) { return max(uSH[0] + uSH[1] * n.x + uSH[2] * n.y + uSH[3] * n.z, vec3(0.02)); }
vec3 shVolUv(vec3 p) { return vec3(p.xz / ${TILE.toFixed(1)} + 0.5, (p.y - ${Y0.toFixed(1)}) / ${(Y1 - Y0).toFixed(1)}); }
// 0 in full cloud shadow, 1 in clear sun.
float shCloudShadow(vec3 wp) {
  float s = textureLod(tSunVol, shVolUv(wp), 0.0).r;
  return mix(smoothstep(0.02, 0.92, s), 1.0, smoothstep(${(Y1 - 60).toFixed(1)}, ${Y1.toFixed(1)}, wp.y));
}
// Optical depth of the clear air between the camera and a point: blue-heavy molecules plus a low layer of haze.
vec3 shAirDepth(vec3 wp) {
  float d = length(wp - uCamPos), a = uCamPos.y, b = wp.y, k = 1.0 / 620.0, u = (b - a) * k;
  float h = exp(-max(a, -1400.0) * k) * (abs(u) < 1e-3 ? 1.0 : (1.0 - exp(-u)) / u);
  return d * (vec3(5.2e-6, 11.5e-6, 26.0e-6) + vec3(1.9e-5, 1.95e-5, 2.0e-5) * min(h, 14.0));
}
// Haze between the camera and a point.
vec3 shAtmosphere(vec3 col, vec3 wp) {
  vec3 v = wp - uCamPos; float d = length(v); vec3 t = exp(-shAirDepth(wp));
  return col * t + shSky(vec3(v.x, max(abs(v.y) * 0.15, 0.012 * d), v.z)) * (1.0 - t);
}
#endif
`;
