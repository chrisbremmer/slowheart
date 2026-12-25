// Light on water in the air: strong forward glow, the shadow of the body, haze, the bow, and the cloud that stands in front.
import * as THREE from 'three';
export const BODY_N = 32;
export const BODY = { uBody: { value: Array.from({ length: BODY_N }, () => new THREE.Vector4(0, -5000, 0, 1)) }, uSide: { value: new Float32Array(BODY_N).fill(1) } };   // balls along the body; which side of each the eye is on
// Last frame's cloud rays: what they let through, how far away the cloud was, and from where they were sent.
const none = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); none.needsUpdate = true;
export const FRONT = { tFrontT: { value: none }, tFrontD: { value: none }, uFrontVP: { value: new THREE.Matrix4() }, uFront: { value: new THREE.Vector4(1, 1, 0, 0) }, uFrontOn: { value: 0 } };
export function updateFront(env) {
  const c = env?.clouds, t = c?.lowRt?.textures, ok = !!(t && t[1] && c.valid && c.prevVP && c.low && c.jit); FRONT.uFrontOn.value = ok ? 1 : 0; if (!ok) return;
  FRONT.tFrontT.value = t[0]; FRONT.tFrontD.value = t[1]; FRONT.uFrontVP.value.copy(c.prevVP); FRONT.uFront.value.set(c.low.x, c.low.y, c.jit.x, c.jit.y);
}
export const GLSL_WATER = /* glsl */`
#ifndef BALLS
#define BALLS 2
#endif
uniform vec4 uBody[${BODY_N}]; uniform float uSide[${BODY_N}];
float girth(float s) { return uBody[int(clamp(s * 32.6, 0.0, 31.0))].w; }   // metres from the centre line to the skin, about
float hg(float m, float g) { return (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * m, 1e-4), 1.5); }
// How much of the animal, taken as a string of balls, lies along a line from p: soft towards its outline.
float block(vec3 p, vec3 dir, float soft) { float o = 0.0; for (int i = 0; i < ${BODY_N}; i += BALLS) { vec3 d = uBody[i].xyz - p; float t = dot(d, dir), R = uBody[i].w; if (t < 0.0) continue; float r = sqrt(max(dot(d, d) - t * t, 0.0)), w = t * soft; o = max(o, smoothstep(R * 1.10 + w, R * 0.72 - w, r) * smoothstep(R * 0.25, R * 0.9, t)); } return o; }
float bodyShade(vec3 p) { return 1.0 - block(p, uSunDir, 0.012); }   // it stands between the water and a low sun
// Metres from p to the skin, about; below zero inside.
float clearOf(vec3 p) { float m = 1e4; for (int i = 0; i < ${BODY_N - 1}; i++) { vec4 a = uBody[i], b = uBody[i + 1]; vec3 d = b.xyz - a.xyz, q = p - a.xyz; float t = clamp(dot(q, d) / dot(d, d), 0.0, 1.0); m = min(m, length(q - d * t) - mix(a.w, b.w, t)); } return m; }
// Primary and secondary rainbow: 42 and 51 degrees round the point opposite the sun. Only big clear drops make one: vapour does
// not. Multiply with the sunlight at the very pixel or drop, never at a coarse mesh, or it turns into coloured blobs.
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
// Clouds are laid over the picture later and know nothing of water, which writes no depth. So water asks last frame's rays itself:
// a cloud nearer than the water hides it. c: the point seen through uFrontVP, d: its distance.
uniform sampler2D tFrontT; uniform highp sampler2D tFrontD; uniform mat4 uFrontVP; uniform vec4 uFront; uniform float uFrontOn;
float unhidden(vec4 c, float d) {
  if (uFrontOn < 0.5 || c.w <= 1.0) return 1.0; vec2 u = c.xy / c.w * 0.5 + 0.5; if (any(lessThan(u, vec2(0.0))) || any(greaterThan(u, vec2(1.0)))) return 1.0;
  vec2 p = u * uFront.xy - uFront.zw - 0.5, f = fract(p); ivec2 i = ivec2(floor(p)), hi = ivec2(uFront.xy) - 1; float sum = 0.0, all = 0.0;   // four rays round the place, blended by nearness, or the edge of a cloud shows their grid
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1), q = clamp(i + o, ivec2(0), hi); vec2 z = texelFetch(tFrontD, q, 0).rg, g = mix(1.0 - f, f, vec2(o)); float w = g.x * g.y * step(d * 0.98, z.y) + 1e-5;   // a ray that ended on the wing or the body tells nothing about clouds behind it
    sum += w * mix(texelFetch(tFrontT, q, 0).a, 1.0, smoothstep(z.x * 1.03 + 25.0, z.x * 0.985, d)); all += w; }
  return sum / all;
}
`;
// Premultiplied HDR over the scene.
export const PREMUL = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
