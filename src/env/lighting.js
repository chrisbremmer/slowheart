// The one lighting model. Every world material includes GLSL_LIGHT and spreads LIGHT_UNIFORMS, so sky, clouds and objects agree.
import * as THREE from 'three';
import { U } from '../core/shared.js';
import { SKY_W, SKY_H } from './sky.js';

export const CLOUD_TILE = 24576;     // metres before the weather repeats
const black = new THREE.DataTexture(new Uint8Array([90, 120, 180, 255]), 1, 1); black.needsUpdate = true;
export const LIGHT_UNIFORMS = {
  uSunDir: U.uSunDir, uCamPos: U.uCamPos, uTime: U.uTime,
  uShSun: { value: new THREE.Vector3(9, 5.6, 2.7) }, uShSH: { value: Array.from({ length: 9 }, () => new THREE.Vector3()) },
  tShSky: { value: black }, tShShade: { value: black },
};
export const GLSL_LIGHT = /* glsl */`
#ifndef SH_LIGHT
#define SH_LIGHT
uniform vec3 uSunDir; uniform vec3 uCamPos; uniform float uTime;
uniform vec3 uShSun; uniform vec3 uShSH[9]; uniform highp sampler2D tShSky, tShShade;
// All values are linear HDR radiance. Materials output radiance: no tone mapping, no gamma.
vec3 shSunColor() { return uShSun; }
// Sky radiance in a direction, smooth enough to use for reflections. No sun disc. Below the horizon it is the lit cloud sea.
vec3 shSky(vec3 d) {
  d = normalize(d); float l = length(d.xz);
  float ca = l > 1e-4 ? dot(d.xz, uSunDir.xz) / (l * length(uSunDir.xz)) : 0.0;
  vec2 uv = vec2(acos(clamp(ca, -1.0, 1.0)) / 3.14159265, 0.5 + 0.5 * sign(d.y) * sqrt(abs(d.y)));
  const vec2 n = vec2(${SKY_W}.0, ${SKY_H}.0);
  return textureLod(tShSky, (uv * (n - 1.0) + 0.5) / n, 0.0).rgb;
}
// Diffuse skylight and cloud bounce arriving at a surface with this normal.
vec3 shAmbient(vec3 n) {
  vec3 c = uShSH[0] * 0.282095 + 0.488603 * (uShSH[1] * n.y + uShSH[2] * n.z + uShSH[3] * n.x) + 1.092548 * (uShSH[4] * n.x * n.y + uShSH[5] * n.y * n.z + uShSH[7] * n.x * n.z)
    + uShSH[6] * 0.315392 * (3.0 * n.z * n.z - 1.0) + uShSH[8] * 0.546274 * (n.x * n.x - n.y * n.y);
  return max(c, vec3(0.0));
}
// 0 in full cloud shadow, 1 in clear sun. The table holds the height above which the sun clears every cloud toward it.
float shCloudShadow(vec3 wp) {
  float s = textureLod(tShShade, wp.xz * ${(1 / CLOUD_TILE).toFixed(10)}, 0.0).r;
  return smoothstep(-45.0, 55.0, wp.y - s);
}
// How much light survives the haze between the camera and a point. The haze layer thins with height.
vec3 shHaze(vec3 wp) {
  vec3 v = wp - uCamPos; float d = length(v), h0 = max(uCamPos.y, -400.0), h1 = max(wp.y, -400.0), dh = h1 - h0;
  float e0 = exp(-h0 / 1100.0), m = abs(dh) > 1.0 ? (e0 - exp(-h1 / 1100.0)) * 1100.0 / dh : e0;
  return exp(-d * (vec3(4.6e-6, 1.07e-5, 2.6e-5) + 2.7e-5 * m));
}
// Haze between the camera and a point.
vec3 shAtmosphere(vec3 col, vec3 wp) {
  vec3 d = normalize(wp - uCamPos), t = shHaze(wp);
  return mix(shSky(vec3(d.x, max(d.y, 0.012), d.z)), col, t);
}
#endif
`;
