// Tiling 3D noise for the clouds, made on the GPU one slice at a time.
// shape (128 cubed): r, g, b = rounded billows with sharp creases at 3, 7 and 17 cells; a = soft drifting noise.
// fine (64 cubed): r, g = small billows at 5 and 11 cells; b, a = soft noise used to tear wisps.
import * as THREE from 'three';
import { Pass, val } from './gpu.js';

export const GLSL_HASH = /* glsl */`
uvec3 pcg3(uvec3 v){ v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
vec3 hash3(ivec3 p){ return vec3(pcg3(uvec3(p + 4096)) >> 8u) / 16777215.0; }
int wrapi(int a, int n){ return ((a % n) + n) % n; }
`;
const FRAG = GLSL_HASH + /* glsl */`
uniform float uZ; uniform int uKind; out vec4 o;
ivec3 w3(ivec3 p, int n){ return ivec3(wrapi(p.x, n), wrapi(p.y, n), wrapi(p.z, n)); }
// Rounded bumps: a dome on every feature point, so valleys are creases, like the lobes of a cumulus.
float dome(vec3 q, int n, int seed){
  vec3 p = q * float(n); ivec3 i = ivec3(floor(p)); vec3 f = p - vec3(i); float m = 9.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec3 g = ivec3(x, y, z); vec3 h = hash3(w3(i + g, n) + seed); vec3 r = vec3(g) + 0.1 + 0.8 * h - f;
    m = min(m, dot(r, r) * mix(0.8, 1.35, fract(h.x * 7.13)));
  }
  return sqrt(clamp(1.0 - m * 1.5, 0.0, 1.0));
}
float grad(vec3 q, int n, int seed){
  vec3 p = q * float(n); ivec3 i = ivec3(floor(p)); vec3 f = p - vec3(i), u = f*f*f*(f*(f*6.-15.)+10.); float s = 0.0;
  for (int k = 0; k < 8; k++) { ivec3 g = ivec3(k & 1, (k >> 1) & 1, k >> 2); vec3 h = hash3(w3(i + g, n) + seed) * 2.0 - 1.0; vec3 w = mix(1.0 - u, u, vec3(g)); s += w.x * w.y * w.z * dot(h, f - vec3(g)); }
  return s;
}
float soft(vec3 q, int n, int seed){ float a = 0.0, k = 1.0; for (int i = 0; i < 4; i++) { a += k * grad(q, n, seed + i * 17); k *= 0.55; n *= 2; } return clamp(0.5 + a * 0.75, 0.0, 1.0); }
void main(){
  vec3 q = vec3(vUv, uZ);
  if (uKind == 0) o = vec4(dome(q, 3, 11), dome(q, 7, 57), dome(q, 17, 91), soft(q, 4, 7));
  else o = vec4(dome(q, 5, 23), dome(q, 11, 41), soft(q, 4, 77), soft(q, 9, 5));
}`;

export function bakeNoise(r) {
  const p = new Pass(FRAG, { uZ: val(0), uKind: val(0) });
  const make = (n, kind) => {
    const t = new THREE.WebGL3DRenderTarget(n, n, n, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, format: THREE.RGBAFormat, type: THREE.UnsignedByteType });
    t.texture.wrapR = THREE.RepeatWrapping; p.u.uKind.value = kind;
    for (let z = 0; z < n; z++) { p.u.uZ.value = (z + 0.5) / n; t.texture.mipmapsAutoUpdate = z === n - 1; p.run(r, t, z); }
    t.texture.mipmapsAutoUpdate = false; return t;
  };
  const shape = make(128, 0), fine = make(64, 1), N = 128, cpu = new Uint8Array(N * N * N * 4), g = r.getContext();
  for (let z = 0; z < N; z++) { r.setRenderTarget(shape, z); g.readPixels(0, 0, N, N, g.RGBA, g.UNSIGNED_BYTE, cpu.subarray(z * N * N * 4, (z + 1) * N * N * 4)); }
  p.mat.dispose();
  // Mean of each channel, so that the billows push the surface in as much as out.
  const avg = (a, k) => { let s = 0; for (let i = k; i < a.length; i += 28) s += a[i]; return s / Math.ceil((a.length - k) / 28) / 255; }, one = new Uint8Array(64 * 64 * 4);
  r.setRenderTarget(fine, 20); g.readPixels(0, 0, 64, 64, g.RGBA, g.UNSIGNED_BYTE, one); r.setRenderTarget(null);
  return { shape: shape.texture, fine: fine.texture, cpu, N, mean: new THREE.Vector3(avg(cpu, 0), avg(cpu, 1), avg(cpu, 2)), meanF: new THREE.Vector2(avg(one, 0), avg(one, 1)) };
}
