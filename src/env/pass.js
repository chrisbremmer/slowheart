// Full-screen passes and small helpers shared by the environment.
import * as THREE from 'three';
const scene = new THREE.Scene(), cam = new THREE.Camera(), geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const mesh = new THREE.Mesh(geo); mesh.frustumCulled = false; scene.add(mesh); scene.matrixWorldAutoUpdate = false;
export const pass = (uniforms, fragmentShader, extra = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, depthTest: false, depthWrite: false, toneMapped: false, vertexShader: 'out vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'in vec2 vUv;\n' + fragmentShader, ...extra });
export function draw(renderer, material, target = null, layer = 0) { renderer.setRenderTarget(target, layer); mesh.material = material; renderer.render(scene, cam); }
// Asks for the programs of all these at once, so that they are linked side by side instead of one by one at their first use.
export function ahead(renderer, materials) { const kit = new THREE.Group(); for (const m of materials) kit.add(new THREE.Mesh(geo, m)); renderer.compile(kit, cam); }
// Waits until they are, and asks the only questions that need an answer. Once drawing has begun each answer would have to wait for all that was drawn before.
export function settle(renderer, materials) { for (const m of materials) { const p = renderer.properties.get(m).currentProgram; p.getUniforms(); p.getAttributes(); } }
export const target = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false, ...o });
// 32-bit float targets where the device can draw (and add) into them, 16-bit otherwise.
export function floatType(renderer) { const g = renderer.getContext(); return g.getExtension('EXT_color_buffer_float') && g.getExtension('EXT_float_blend') ? THREE.FloatType : THREE.HalfFloatType; }
export function volume(w, h, d, o = {}, wrapR = THREE.ClampToEdgeWrapping) {
  const rt = new THREE.WebGL3DRenderTarget(w, h, d, { depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
  Object.assign(rt.texture, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, wrapR, type: THREE.UnsignedByteType, format: THREE.RGBAFormat, generateMipmaps: false, ...o });
  return rt;
}
export function mipmap(renderer, rt) {
  const gl = renderer.getContext(), t = renderer.properties.get(rt.texture).__webglTexture;
  renderer.setRenderTarget(null); renderer.state.bindTexture(gl.TEXTURE_3D, t); gl.generateMipmap(gl.TEXTURE_3D); renderer.state.unbindTexture();
}
// Seeded random numbers.
export const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// Noise that repeats exactly: every lattice is wrapped at an integer period.
export const GLSL_TILE_NOISE = /* glsl */`
uvec3 pcg3(uvec3 v){ v = v * 1664525u + 1013904223u; v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y; v ^= v >> 16u; v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y; return v; }
vec3 h3(ivec3 c, int per, int seed){ c = ((c % per) + per) % per; return vec3(pcg3(uvec3(c) + uvec3(seed * 101, seed * 57, seed * 13))) / 4294967295.0; }
float tNoise(vec3 p, int per, int seed){ vec3 i = floor(p), f = p - i; vec3 w = f*f*f*(f*(f*6.-15.)+10.); ivec3 c = ivec3(i); float r = 0.0;
  for (int k = 0; k < 8; k++){ ivec3 o = ivec3(k & 1, (k >> 1) & 1, k >> 2); vec3 g = h3(c + o, per, seed) * 2.0 - 1.0, q = mix(1.0 - w, w, vec3(o)); r += q.x * q.y * q.z * dot(g, f - vec3(o)); } return r; }
// Packed round bumps: 1 on top of a bump, falling to creases where neighbours meet.
float tBump(vec3 p, int per, int seed){ vec3 i = floor(p), f = p - i; ivec3 c = ivec3(i); float m = 9.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){ ivec3 o = ivec3(x, y, z); vec3 h = h3(c + o, per, seed), r = vec3(o) + 0.12 + 0.76 * h - f; m = min(m, dot(r, r)); }
  return clamp(1.0 - m * 1.05, 0.0, 1.0); }
float tNoise2(vec2 p, int per, int seed){ return tNoise(vec3(p, 0.37), per, seed); }
float tBump2(vec2 p, int per, int seed){ vec2 i = floor(p), f = p - i; ivec2 c = ivec2(i); float m = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){ ivec2 o = ivec2(x, y); vec3 h = h3(ivec3(c + o, 0), per, seed); vec2 r = vec2(o) + 0.1 + 0.8 * h.xy - f; m = min(m, dot(r, r) + 0.25 * h.z); }
  return clamp(1.0 - m, 0.0, 1.0); }
`;
