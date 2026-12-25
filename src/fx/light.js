// Light on water in the air: strong forward glow, the shadow of the body, haze, and the bow.
import * as THREE from 'three';
export const BODY_N = 32;
export const BODY = { uBody: { value: Array.from({ length: BODY_N }, () => new THREE.Vector4(0, -5000, 0, 1)) } };
export const GLSL_WATER = /* glsl */`
#ifndef BALLS
#define BALLS 1
#endif
uniform vec4 uBody[${BODY_N}];
float girth(float s) { return uBody[int(clamp(s * 32.6, 0.0, 31.0))].w; }   // metres from the centre line to the skin, about
// Where a level cloud top cuts the body, seen from its centre line: the further the body leans, the longer the cut. e: level direction.
float cut(float R, vec3 tan_, vec3 e) { float c = dot(e, tan_); return R * min(1.0 / sqrt(max(1.0 - c * c, 0.05)), 2.4); }
// The water makes room before the widest part arrives: a splash starts from the girth that is about to come, or the body would run it over.
float bulge(float s) { return max(girth(s), max(girth(s + 0.06), girth(s + 0.12))); }
float hg(float m, float g) { return (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * m, 1e-4), 1.5); }
// The animal stands between the water and a low sun: soft shadow of a string of balls.
float bodyShade(vec3 p) { float o = 0.0; for (int i = 0; i < ${BODY_N}; i += BALLS) { vec3 d = uBody[i].xyz - p; float t = dot(d, uSunDir), R = uBody[i].w; if (t < 0.0) continue; float r = sqrt(max(dot(d, d) - t * t, 0.0)); o = max(o, smoothstep(R * 1.10 + t * 0.012, R * 0.72 - t * 0.012, r) * smoothstep(R * 0.25, R * 0.9, t)); } return 1.0 - o; }
// Primary and secondary rainbow: 42 and 51 degrees round the point opposite the sun. Only big clear drops make one: vapour does
// not. Multiply with the sunlight at the very pixel or drop, never at a whole ball or a coarse mesh, or it turns into coloured blobs.
vec3 bow(vec3 rd) { float a = degrees(acos(clamp(-dot(rd, uSunDir), -1.0, 1.0))); vec3 p = (a - vec3(42.3, 41.35, 40.4)) / 0.75, s = (a - vec3(50.4, 51.6, 53.0)) / 1.3; return exp(-p * p) + 0.22 * exp(-s * s) + 0.10 * smoothstep(41.0, 38.0, a); }
struct Lit { vec3 sun, amb, haze, thru; };
// All light terms for a point; cheap enough for vertices. Radiance of thin water = sun * weight + amb.
Lit lightWater(vec3 p, float gain) {
  Lit l; vec3 rd = normalize(p - uCamPos); float m = dot(rd, uSunDir);
  vec3 s = shSunColor(); s = mix(s, vec3(dot(s, vec3(0.333))), 0.22) * bodyShade(p); float open = shCloudShadow(p); s *= open;   // light mixes on its way through many drops
  float ph = 0.25 * (0.50 * min(hg(m, 0.80), 16.0) + 0.50 * hg(m, 0.35));
  l.sun = s * (0.24 + ph * gain); l.amb = shAmbient(vec3(0.0, 1.0, 0.0)) * 0.70 + shAmbient(vec3(0.0, -1.0, 0.0)) * 0.40 * open;   // a deck in shadow throws no warm light back up
  l.amb = mix(dot(l.amb, vec3(0.25, 0.6, 0.15)) * vec3(0.60, 0.88, 1.66), l.amb, open);   // in the shade of a tower only blue sky is left
  l.haze = shAtmosphere(vec3(0.0), p); l.thru = shAtmosphere(vec3(1.0), p) - l.haze; return l;
}
`;
// Premultiplied HDR over the scene.
export const PREMUL = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
