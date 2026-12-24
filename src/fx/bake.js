// Two textures, drawn once by the graphics card at start: the pattern of falling water, and a block of turbulence for mist.
import * as THREE from 'three';
const COMMON = /* glsl */`
precision highp float; varying vec2 vUv; uniform float uZ;
vec3 h3(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
vec2 w2(vec2 p, vec2 n) { return mod(p, n); }
float vn(vec2 p, vec2 n, float s) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(h3(vec3(w2(i, n), s)).x, h3(vec3(w2(i + vec2(1, 0), n), s)).x, f.x), mix(h3(vec3(w2(i + vec2(0, 1), n), s)).x, h3(vec3(w2(i + vec2(1, 1), n), s)).x, f.x), f.y); }
`;
const FALL = COMMON + /* glsl */`
// Water that tears as it falls: clumps with a sharp front below and a thinning tail above. v grows upward, with later water.
float comets(vec2 uv, vec2 n, float s) {
  float sum = 0.0; uv.x += (vn(uv * vec2(9., 3.), vec2(9., 3.), s + 5.) - 0.5) * 0.030; vec2 p = uv * n; float cx = floor(p.x);
  for (int i = -1; i <= 1; i++) { float c = cx + float(i), col = mod(c, n.x), sh = h3(vec3(col, s, 3.)).x; float y = p.y + sh * n.y; float cy = floor(y);
    for (int j = -1; j <= 1; j++) { vec3 r = h3(vec3(col, mod(cy + float(j), n.y), s)); float dv = y - (cy + float(j) + r.y * 0.6), du = p.x - (c + 0.5 + (r.x - 0.5) * 0.7);
      if (dv < 0.0) { dv = -dv * 7.0; } float w = 0.13 + 0.30 * min(dv, 1.4) * (0.5 + r.z), a = exp(-du * du / (w * w)) * exp(-dv * (1.4 + r.x)); sum += a * (0.35 + r.z); } }
  return sum;
}
float strands(vec2 uv, float s) { // long threads, joining and parting
  uv.x += (vn(uv * vec2(6., 2.), vec2(6., 2.), s) - 0.5) * 0.05 + (vn(uv * vec2(20., 7.), vec2(20., 7.), s + 1.) - 0.5) * 0.012;
  float a = 0.0; vec2 n = vec2(26., 2.); float g = 0.5; for (int i = 0; i < 4; i++) { float q = vn(uv * n, n, s + 2. + float(i)); a += g * (i < 2 ? 1.0 - abs(2.0 * q - 1.0) : q); n *= vec2(2., 3.); g *= 0.6; } return a / 1.088;
}
float beads(vec2 uv, vec2 n, float s) { vec2 p = uv * n, i = floor(p); float o = 0.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 c = i + vec2(x, y); vec3 r = h3(vec3(w2(c, n), s)); vec2 d = p - c - r.xy; float z = r.z * r.z * 0.42 + 0.06; d.y *= 0.62; o = max(o, smoothstep(z, z * 0.35, length(d)) * (0.4 + 0.6 * r.z)); } return o; }
void main() {
  vec2 uv = vUv; float fb = 0.0, g = 0.5; vec2 n = vec2(5., 5.); for (int i = 0; i < 5; i++) { fb += g * vn(uv * n, n, 40. + float(i)); n *= 2.; g *= .5; }
  float co = comets(uv, vec2(13., 5.), 11.) * 0.62 + comets(uv, vec2(31., 9.), 17.) * 0.38, st = strands(uv, 23.);
  gl_FragColor = vec4(st, clamp(co * 0.8, 0., 1.), beads(uv, vec2(96., 96.), 31.) , fb * 1.03);
}`;
const PUFF = COMMON + /* glsl */`
float v3(vec3 p, float n, float s) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); float r = 0.0; for (int k = 0; k < 8; k++) { vec3 o = vec3(k & 1, (k >> 1) & 1, k >> 2), w = mix(1. - f, f, o); r += w.x * w.y * w.z * h3(mod(i + o, n) + s).x; } return r; }
float w3(vec3 p, float n, float s) { vec3 i = floor(p), f = fract(p); float d = 1.; for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec3 o = vec3(x, y, z), r = o + h3(mod(i + o, n) + s) - f; d = min(d, dot(r, r)); } return 1. - min(sqrt(d), 1.); }
void main() { vec3 p = vec3(vUv, uZ); p += (vec3(v3(p * 4., 4., 7.), v3(p * 4., 4., 17.), v3(p * 4., 4., 27.)) - 0.5) * 0.10;
  float lobes = w3(p * 4., 4., 1.) * 0.55 + w3(p * 9., 9., 2.) * 0.29 + w3(p * 18., 18., 3.) * 0.16, wis = 0.0, g = 0.5, n = 5.; for (int i = 0; i < 4; i++) { wis += g * abs(2. * v3(p * n, n, 50. + float(i)) - 1.); n *= 2.; g *= .5; }
  gl_FragColor = vec4(lobes, 1.0 - wis, 0., 1.); }`;
export function bake(renderer) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), scene = new THREE.Scene(), cam = new THREE.Camera(); quad.frustumCulled = false; scene.add(quad);
  const mat = f => new THREE.ShaderMaterial({ uniforms: { uZ: { value: 0 } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: f, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  const was = renderer.getRenderTarget(), fall = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 2 });
  quad.material = mat(FALL); renderer.setRenderTarget(fall); renderer.render(scene, cam); quad.material.dispose();
  const Z = 64, puff = new THREE.WebGL3DRenderTarget(Z, Z, Z, { depthBuffer: false }), t = puff.texture; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  quad.material = mat(PUFF); for (let i = 0; i < Z; i++) { quad.material.uniforms.uZ.value = (i + 0.5) / Z; renderer.setRenderTarget(puff, i); renderer.render(scene, cam); } quad.material.dispose(); quad.geometry.dispose();
  renderer.setRenderTarget(was); return { fall: fall.texture, puff: puff.texture };
}
