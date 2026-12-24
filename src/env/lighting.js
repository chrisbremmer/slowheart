// The one lighting model. Every world material includes GLSL_LIGHT and spreads LIGHT_UNIFORMS, so sky, clouds and objects agree.
// The numbers behind it are baked or updated by env.js: a sky panorama, a sun colour, an ambient term and two light volumes.
import * as THREE from 'three';
import { U } from '../core/shared.js';
const V3 = () => ({ value: new THREE.Vector3() });
export const VOL = { N: 128, NY: 64, Y0: -440, DY: 22.5, DX: [24, 96, 384] };
export const LIGHT_UNIFORMS = {
  uSunDir: U.uSunDir, uCamPos: U.uCamPos, uTime: U.uTime, uSunCol: V3(), uSkyTex: { value: null },
  uAmb: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) }, uLV0: { value: null }, uLV1: { value: null }, uLVC: { value: [new THREE.Vector4(), new THREE.Vector4()] },
};
export const HAZE = { FAR: 38000, LOW: 9000, H: 170 };
export const GLSL_LIGHT = /* glsl */`
#ifndef SH_LIGHT
#define SH_LIGHT
uniform vec3 uSunDir; uniform vec3 uCamPos; uniform float uTime; uniform vec3 uSunCol; uniform vec3 uAmb[4];
uniform highp sampler2D uSkyTex; uniform highp sampler3D uLV0; uniform highp sampler3D uLV1; uniform vec4 uLVC[2];
// All values are linear HDR radiance. Materials output radiance: no tone mapping, no gamma.
vec3 shSunColor() { return uSunCol; }
vec3 shSkyRaw(vec3 d) {
  float e = asin(clamp(d.y, -1.0, 1.0)) / 1.5707963;
  return textureLod(uSkyTex, vec2(atan(d.x, d.z) / 6.2831853, 0.5 + 0.5 * sign(e) * sqrt(abs(e))), 0.0).rgb;
}
// Sky radiance in a direction, smooth enough to use for reflections. No sun disc. Below the horizon: the lit cloud sea.
vec3 shSky(vec3 d) {
  d = normalize(d); vec3 s = shSkyRaw(vec3(d.x, max(d.y, 0.004), d.z));
  float m = max(dot(d, uSunDir), 0.0);
  vec3 fl = uAmb[0] * 1.15 + uSunCol * (0.05 + 0.10 * m * m);
  return mix(s, mix(s, fl, 0.8), smoothstep(0.0, -0.16, d.y));
}
// Diffuse skylight and cloud bounce arriving at a surface with this normal.
vec3 shAmbient(vec3 n) { return max(uAmb[0] + uAmb[1] * n.x + uAmb[2] * n.y + uAmb[3] * n.z, vec3(0.0)); }
vec4 shLV(highp sampler3D t, vec3 p, float dx) { return textureLod(t, vec3(p.xz / (dx * ${VOL.N.toFixed(1)}), (p.y - ${VOL.Y0.toFixed(1)}) / ${(VOL.NY * VOL.DY).toFixed(1)}), 0.0); }
// 0 in full cloud shadow, 1 in clear sun.
float shCloudShadow(vec3 wp) {
  if (wp.y > ${(VOL.Y0 + VOL.NY * VOL.DY - 12).toFixed(1)}) return 1.0;
  vec2 a = abs(wp.xz - uLVC[0].xy), b = abs(wp.xz - uLVC[1].xy);
  float w0 = 1.0 - smoothstep(1100.0, 1400.0, max(a.x, a.y)), w1 = 1.0 - smoothstep(4800.0, 5800.0, max(b.x, b.y));
  float t1 = w0 < 1.0 ? shLV(uLV1, wp, ${VOL.DX[1].toFixed(1)}).r * w1 : 0.0, t0 = w0 > 0.0 ? shLV(uLV0, wp, ${VOL.DX[0].toFixed(1)}).r : 0.0;
  return exp(-0.4 * mix(t1, t0, w0));
}
// Extinction of clear air plus a low mist that hugs the cloud tops. Returns transmittance per colour over distance d from ro.
vec3 shHazeT(vec3 ro, vec3 rd, float d) {
  float h0 = ro.y + 40.0, h1 = h0 + rd.y * d, H = ${HAZE.H.toFixed(1)}, m = 0.5 * (h0 + h1), low;
  if (abs(rd.y * d) < 2.0) low = d * exp(-max(m, 0.0) / H); else low = ((h1 < 0.0 ? h1 : H * (1.0 - exp(-h1 / H))) - (h0 < 0.0 ? h0 : H * (1.0 - exp(-h0 / H)))) / rd.y;
  return exp(-vec3(0.75, 1.0, 1.45) * d / ${HAZE.FAR.toFixed(1)} - vec3(0.9, 1.0, 1.12) * low / ${HAZE.LOW.toFixed(1)});
}
vec3 shHazeCol(vec3 rd) { return shSkyRaw(normalize(vec3(rd.x, max(rd.y * 0.35, 0.0) + 0.018, rd.z))); }
// Haze between the camera and a point.
vec3 shAtmosphere(vec3 col, vec3 wp) { vec3 v = wp - uCamPos; float d = length(v); vec3 rd = v / max(d, 1e-3); return mix(shHazeCol(rd), col, shHazeT(uCamPos, rd, d)); }
#endif
`;
