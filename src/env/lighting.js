// The one lighting model. Every world material includes GLSL_LIGHT and spreads LIGHT_UNIFORMS, so sky, clouds and objects agree.
// Env.build() fills these in once: the sky table, sun and ambient colours, and the baked sunlight volume of the cloud field.
import * as THREE from 'three';
import { U, SUN_DIR } from '../core/shared.js';

// The cloud field repeats every TILE metres and lives between Y0 and Y1. Layers are thin near the deck and thicker up in the towers:
// height fraction = WARP * v + (1 - WARP) * v * v, with v the volume's own coordinate.
export const TILE = 16384, Y0 = -430, Y1 = 3130, WARP = 0.5;
export const volY = v => Y0 + (Y1 - Y0) * (WARP * v + (1 - WARP) * v * v);
export const volV = y => (Math.sqrt(WARP * WARP + 4 * (1 - WARP) * Math.max(y - Y0, 0) / (Y1 - Y0)) - WARP) / (2 * (1 - WARP));
export const GLSL_WARP = `float volY(float v) { return ${Y0.toFixed(1)} + ${(Y1 - Y0).toFixed(1)} * (${WARP.toFixed(2)} * v + ${(1 - WARP).toFixed(2)} * v * v); }
float volV(float y) { float h = max(y - (${Y0.toFixed(1)}), 0.0) * ${(1 / (Y1 - Y0)).toFixed(9)}; return (sqrt(${(WARP * WARP).toFixed(4)} + ${(4 * (1 - WARP)).toFixed(3)} * h) - ${WARP.toFixed(2)}) * ${(0.5 / (1 - WARP)).toFixed(4)}; }
`;
// The light that shapes the clouds stands a little higher than the drawn sun, or every tower would black out the deck for 20 km.
export const LIGHT_DIR = (() => { const e = 6.4 * Math.PI / 180, h = Math.hypot(SUN_DIR.x, SUN_DIR.z); return new THREE.Vector3(SUN_DIR.x / h * Math.cos(e), Math.sin(e), SUN_DIR.z / h * Math.cos(e)); })();
export const LIGHT_UNIFORMS = {
  uSunDir: U.uSunDir, uCamPos: U.uCamPos, uTime: U.uTime,
  uSunCol: { value: new THREE.Vector3(8.9, 6, 3.7) }, uSH: { value: [new THREE.Vector3(1, 1, 1), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
  uDeckCol: { value: new THREE.Vector3(1.4, 1.2, 1.2) }, tSkyLut: { value: null }, tSunVol: { value: null },
  tWake: { value: null }, uWakeBox: { value: new THREE.Vector4(0, 0, 0, 0) }, tShaft: { value: null }, uShaftVP: { value: new THREE.Matrix4() },
};
// Haze atlas: SX x SY screen tiles, one per distance slice, holding how much of the air up to there is sunlit.
export const SHAFT = { X: 160, Y: 90, N: 16, near: 160 };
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
${GLSL_WARP}vec3 shVolUv(vec3 p) { return vec3(p.xz / ${TILE.toFixed(1)} + 0.5, volV(p.y)); }
// 0 in full cloud shadow, 1 in clear sun.
float shCloudShadow(vec3 wp) {
  float s = textureLod(tSunVol, shVolUv(wp), 0.0).r; s = s * s * sqrt(s);   // stored as exp(-depth / 10), read as exp(-depth / 4)
  return mix(smoothstep(0.02, 0.92, s), 1.0, smoothstep(${(Y1 - 60).toFixed(1)}, ${Y1.toFixed(1)}, wp.y));
}
// Optical depth of the clear air between the camera and a point: blue-heavy molecules plus a low layer of haze.
vec3 shAirDepth(vec3 wp) {
  float d = length(wp - uCamPos), a = uCamPos.y, b = wp.y, k = 1.0 / 620.0, u = (b - a) * k;
  float h = exp(-max(a, -1400.0) * k) * (abs(u) < 1e-3 ? 1.0 : (1.0 - exp(-u)) / u);
  return d * (vec3(5.2e-6, 11.5e-6, 26.0e-6) + vec3(1.9e-5, 1.95e-5, 2.0e-5) * min(h, 10.0));
}
// How much of the air between the camera and a point the sun reaches: 1 everywhere, less where clouds shade it.
float shSunlitAir(vec3 wp) {
  vec4 c = uShaftVP * vec4(wp, 1.0); if (c.w <= 0.0) return 1.0;
  vec2 u = clamp(c.xy / c.w * 0.5 + 0.5, 0.0, 1.0) * vec2(${(SHAFT.X - 1).toFixed(1)}, ${(SHAFT.Y - 1).toFixed(1)}) + 0.5;
  float z = clamp(log2(max(length(wp - uCamPos), 1.0) / ${SHAFT.near.toFixed(1)}) * 2.0, 0.0, ${(SHAFT.N - 1.001).toFixed(3)}), k = floor(z);
  vec2 s = vec2(${(SHAFT.X * 4).toFixed(1)}, ${(SHAFT.Y * 4).toFixed(1)}), a = vec2(mod(k, 4.0), floor(k / 4.0)), b = vec2(mod(k + 1.0, 4.0), floor((k + 1.0) / 4.0)), t = vec2(${SHAFT.X.toFixed(1)}, ${SHAFT.Y.toFixed(1)});
  return mix(textureLod(tShaft, (a * t + u) / s, 0.0).r, textureLod(tShaft, (b * t + u) / s, 0.0).r, z - k);
}
// Light added by the air on the way to a point, and what the air lets through.
vec3 shHaze(vec3 wp, out vec3 through) {
  vec3 v = wp - uCamPos; float d = length(v), m = max(dot(v / d, uSunDir), 0.0); through = exp(-shAirDepth(wp)); float lit = mix(shSunlitAir(wp), 1.0, smoothstep(5000.0, 20000.0, d));
  vec3 sky = shSky(vec3(v.x, max(abs(v.y) * 0.15, 0.012 * d), v.z));
  return sky * (1.0 - through) * mix(vec3(0.42, 0.52, 0.70), vec3(1.10, 1.06, 1.0) + vec3(1.5, 1.0, 0.52) * m * m * m * m, lit);
}
// Haze between the camera and a point.
vec3 shAtmosphere(vec3 col, vec3 wp) { vec3 t, a = shHaze(wp, t); return col * t + a; }
#endif
`;
