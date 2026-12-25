// Shared uniforms and GLSL. Every material spreads the uniforms it needs from U, so one write updates all.
import * as THREE from 'three';

export const SPINE_N = 128;          // samples along the body, nose (s=0) to tail tip (s=1)
export const BODY_LENGTH = 1609;     // metres: one mile
export const SUN_DIR = new THREE.Vector3(0.667, 0.0730, -0.741).normalize(); // points TO the sun

// How many equal steps a stretch of dt seconds is flown in: about 1/120 s each. Real frames of a 60 Hz screen are 16.7 ms, a hair
// over two steps, so one may be a twentieth of a step too long: without that they would cost three.
export const steps = dt => Math.max(1, Math.ceil(dt * 120 - 0.05));

export const U = {
  uTime: { value: 0 },
  uDt: { value: 1 / 60 },
  uSunDir: { value: SUN_DIR.clone() },
  uCamPos: { value: new THREE.Vector3() },
  uRes: { value: new THREE.Vector2(1920, 1080) },
  uSpineTex: { value: null },        // RGBA32F, SPINE_N x 4. rows: 0 pos.xyz,radiusScale 1 tangent.xyz,stretch 2 up.xyz,- 3 velocity.xyz,-
};

// Same interpolation as Spine.frame() on the CPU. Keep the two in step: body, attachments and collision depend on it.
export const GLSL_SPINE = /* glsl */`
#ifndef SH_SPINE
#define SH_SPINE
uniform highp sampler2D uSpineTex;
struct SpineFrame { vec3 pos; float scale; vec3 tan; float stretch; vec3 up; vec3 right; vec3 vel; };
vec4 shSpineRow(float s, int row) {
  float f = clamp(s, 0.0, 1.0) * ${(SPINE_N - 1).toFixed(1)};
  int i = int(min(floor(f), ${(SPINE_N - 2).toFixed(1)}));
  float t = f - float(i);
  vec4 a = texelFetch(uSpineTex, ivec2(max(i - 1, 0), row), 0);
  vec4 b = texelFetch(uSpineTex, ivec2(i, row), 0);
  vec4 c = texelFetch(uSpineTex, ivec2(i + 1, row), 0);
  vec4 d = texelFetch(uSpineTex, ivec2(min(i + 2, ${SPINE_N - 1}), row), 0);
  if (i == 0) a = 2.0 * b - c;
  if (i == ${SPINE_N - 2}) d = 2.0 * c - b;
  float t2 = t * t, t3 = t2 * t;
  return 0.5 * (2.0 * b + (c - a) * t + (2.0 * a - 5.0 * b + 4.0 * c - d) * t2 + (3.0 * b - a - 3.0 * c + d) * t3);
}
SpineFrame shSpine(float s) {
  SpineFrame f;
  vec4 p = shSpineRow(s, 0), t = shSpineRow(s, 1), u = shSpineRow(s, 2), v = shSpineRow(s, 3);
  f.pos = p.xyz; f.scale = p.w; f.tan = normalize(t.xyz); f.stretch = t.w;
  f.up = normalize(u.xyz - f.tan * dot(u.xyz, f.tan));
  f.right = cross(f.tan, f.up); f.vel = v.xyz;
  return f;
}
#endif
`;

export const GLSL_NOISE = /* glsl */`
#ifndef SH_NOISE
#define SH_NOISE
float shHash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float shHash(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 shHash3(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float shNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(shHash(i), shHash(i+vec2(1,0)), f.x), mix(shHash(i+vec2(0,1)), shHash(i+vec2(1,1)), f.x), f.y); }
float shNoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(shHash(i), shHash(i+vec3(1,0,0)), f.x), mix(shHash(i+vec3(0,1,0)), shHash(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(shHash(i+vec3(0,0,1)), shHash(i+vec3(1,0,1)), f.x), mix(shHash(i+vec3(0,1,1)), shHash(i+vec3(1,1,1)), f.x), f.y), f.z); }
float shFbm(vec2 p){ float a=.5, r=0.; for(int i=0;i<5;i++){ r+=a*shNoise(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return r; }
float shFbm(vec3 p){ float a=.5, r=0.; for(int i=0;i<5;i++){ r+=a*shNoise(p); p=p.yzx*2.03+1.7; a*=.5; } return r; }
#endif
`;
