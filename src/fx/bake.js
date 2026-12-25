// Two textures, drawn once by the graphics card at start: the pattern of falling water, and casts of torn water in the air.
import * as THREE from 'three';
const COMMON = /* glsl */`
precision highp float; varying vec2 vUv;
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
// Four casts of torn water, thrown upward. First how much water there is at each place: a wedge, nearly solid at its root, that opens into threads
// and clumps the further it flies, each thread as far as its own speed took it.
const TEAR = COMMON + /* glsl */`
float fb(vec2 p, float s) { float a = 0.0, g = 0.5; vec2 n = vec2(512.0); for (int i = 0; i < 4; i++) { a += g * vn(p, n, s + float(i)); p = p * 2.03 + 11.7; g *= 0.5; } return a / 0.9375; }
void main() { vec2 c = floor(vUv * 2.0), q = fract(vUv * 2.0); float s = 60.0 + 17.0 * (c.x + 2.0 * c.y), x = q.x * 2.0 - 1.0, y = q.y;
  float a = x / (0.46 + 0.46 * y); a += (fb(q * vec2(3.0, 2.5) + s, s) - 0.5) * 0.50 * y;            // threads fan out and wander
  float reach = (0.16 + 0.62 * fb(vec2(a * 2.4 + 9.0, s), s + 1.0) + 0.36 * fb(vec2(a * 11.0 + 40.0, s), s + 2.0)) * (1.0 - 0.45 * a * a), u = y / max(reach, 0.05);
  float th = fb(vec2(a * 9.0 + 30.0, y * 1.7 + s), s + 3.0), fine = fb(vec2(a * 30.0 + 90.0, y * 4.5 + s), s + 4.0), cl = fb(vec2(a * 7.0 + 30.0, y * 9.0 + s), s + 5.0), side = smoothstep(1.05, 0.45, abs(a) + 0.5 * (th - 0.5) + 0.35 * (fine - 0.5)) * smoothstep(1.0, 0.86, abs(x)) * smoothstep(0.0, 0.05, y) * smoothstep(1.0, 0.90, y);
  float d = smoothstep(1.08, 0.10, u) * (0.62 + 0.75 * th * (0.5 + cl)) * mix(1.0, smoothstep(0.30, 0.66, th * 0.55 + fine * 0.45), smoothstep(0.05, 0.55, u)) * mix(1.0, 1.35 * smoothstep(0.32, 0.62, cl), smoothstep(0.25, 0.9, u));
  float halo = smoothstep(1.7, 0.15, u) * smoothstep(0.25, 0.65, 0.5 * cl + 0.5 * th) * smoothstep(1.25, 0.35, abs(a)) * smoothstep(1.0, 0.86, abs(x)) * smoothstep(1.0, 0.86, y) * smoothstep(0.0, 0.05, y);
  gl_FragColor = vec4(d * side, halo, 0.0, 1.0); }`;
// Then the drops: where water is dense they run together, where it is thin each stands alone, so the edge dissolves grain by grain and has no outline.
// red: water, green: the finest drops, blown furthest, blue: how much water, smooth, for shade and mist.
const DROPS = COMMON + /* glsl */`uniform sampler2D tTear;
float grain(vec2 q, vec2 o, float n, float s, float gain, bool far) { vec2 p = q * n, i = floor(p); float a = 0.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 c = i + vec2(x, y); vec3 r = h3(vec3(c + o * 700.0, s)); vec2 m = (c + 0.5 + (r.xy - 0.5) * 0.9) / n; if (any(lessThan(m, vec2(0.004))) || any(greaterThan(m, vec2(0.996)))) continue; vec4 t = texture2D(tTear, (m + o) * 0.5);
    if (r.z > (far ? t.g : t.r) * gain) continue; vec3 k = h3(vec3(c.yx + o.yx * 900.0, s + 5.0)); vec2 d = (q - m) * n; d.y *= 0.62; float z = 0.26 + 0.40 * k.x * k.x; a = max(a, smoothstep(z, z * 0.3, length(d)) * (0.45 + 0.55 * k.y)); } return a; }
void main() { vec2 o = floor(vUv * 2.0), q = fract(vUv * 2.0); vec4 t = texture2D(tTear, vUv); float core = smoothstep(0.42, 0.95, t.r);
  float r = max(core * 0.92, max(grain(q, o, 230.0, 1.0, 1.0, false), max(grain(q, o, 150.0, 2.0, 0.55, false), grain(q, o, 84.0, 3.0, 0.10, false)))); gl_FragColor = vec4(r, max(grain(q, o, 230.0, 4.0, 0.22, true), grain(q, o, 120.0, 5.0, 0.030, true)), t.r, 1.0); }`;
export function bake(renderer) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), scene = new THREE.Scene(), cam = new THREE.Camera(); quad.frustumCulled = false; scene.add(quad);
  const mat = f => new THREE.ShaderMaterial({ uniforms: { tTear: { value: null } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: f, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  const was = renderer.getRenderTarget(), fall = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 2 });
  quad.material = mat(FALL); renderer.setRenderTarget(fall); renderer.render(scene, cam); quad.material.dispose();
  const tear = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false }), torn = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 2 });
  quad.material = mat(TEAR); renderer.setRenderTarget(tear); renderer.render(scene, cam); quad.material.dispose(); quad.material = mat(DROPS); quad.material.uniforms.tTear.value = tear.texture; renderer.setRenderTarget(torn); renderer.render(scene, cam); quad.material.dispose(); quad.geometry.dispose(); tear.dispose();
  renderer.setRenderTarget(was); return { fall: fall.texture, torn: torn.texture };
}
