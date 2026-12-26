// Textures drawn once by the graphics card at start: how water gathers and tears, the grain of it (threads, clumps, single drops), and casts of torn water in the air.
import * as THREE from 'three';
const COMMON = /* glsl */`
precision highp float; varying vec2 vUv;
vec3 h3(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
vec2 w2(vec2 p, vec2 n) { return mod(p, n); }
float vn(vec2 p, vec2 n, float s) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(h3(vec3(w2(i, n), s)).x, h3(vec3(w2(i + vec2(1, 0), n), s)).x, f.x), mix(h3(vec3(w2(i + vec2(0, 1), n), s)).x, h3(vec3(w2(i + vec2(1, 1), n), s)).x, f.x), f.y); }
`;
const WATER = /* glsl */`
// Water that tears as it falls: clumps with a sharp front below and a thinning tail above. v grows upward, with later water.
float comets(vec2 uv, vec2 n, float s) {
  float sum = 0.0; uv.x += (vn(uv * vec2(9., 3.), vec2(9., 3.), s + 5.) - 0.5) * 0.030; vec2 p = uv * n; float cx = floor(p.x);
  for (int i = -1; i <= 1; i++) { float c = cx + float(i), col = mod(c, n.x), sh = h3(vec3(col, s, 3.)).x; float y = p.y + sh * n.y; float cy = floor(y);
    for (int j = -1; j <= 1; j++) { vec3 r = h3(vec3(col, mod(cy + float(j), n.y), s)); float dv = y - (cy + float(j) + r.y * 0.6), du = p.x - (c + 0.5 + (r.x - 0.5) * 0.7);
      if (dv < 0.0) { dv = -dv * 7.0; } float w = 0.13 + 0.30 * min(dv, 1.4) * (0.5 + r.z), a = exp(-du * du / (w * w)) * exp(-dv * (1.4 + r.x)); sum += a * (0.35 + r.z); } }
  return sum;
}
float strands(vec2 uv, vec2 n, float s) { // long threads, joining and parting
  uv.x += (vn(uv * vec2(6., 2.), vec2(6., 2.), s) - 0.5) * 0.05 + (vn(uv * vec2(20., 7.), vec2(20., 7.), s + 1.) - 0.5) * 0.012;
  float a = 0.0, g = 0.5; for (int i = 0; i < 3; i++) { float q = vn(uv * n, n, s + 2. + float(i)); a += g * (i < 2 ? 1.0 - abs(2.0 * q - 1.0) : q); n *= vec2(2., 3.); g *= 0.6; } return a / 0.98;
}
float beads(vec2 uv, vec2 n, float s) { vec2 p = uv * n, i = floor(p); float o = 0.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 c = i + vec2(x, y); vec3 r = h3(vec3(w2(c, n), s)); vec2 d = p - c - r.xy; float z = 0.15 + 0.36 * r.z * r.z * r.z * r.z, k = h3(vec3(w2(c, n), s + 3.0)).y; d.y *= 0.62; o = max(o, smoothstep(z, z * 0.35, length(d)) * (0.36 + 0.64 * k)); } return o; }
`;
const FALL = COMMON + WATER + /* glsl */`
void main() {
  vec2 uv = vUv; float fb = 0.0, g = 0.5; vec2 n = vec2(5., 5.); for (int i = 0; i < 5; i++) { fb += g * vn(uv * n, n, 40. + float(i)); n *= 2.; g *= .5; }
  float co = comets(uv, vec2(13., 5.), 11.) * 0.62 + comets(uv, vec2(31., 9.), 17.) * 0.38, st = strands(uv, vec2(52., 2.), 23.);
  gl_FragColor = vec4(st, clamp(co * 0.8, 0., 1.), 0., fb * 1.03);
}`;
// The grain. What makes water read as water is drops a few pixels wide, from any distance. So this texture has two levels which hold the very same tile, the first twice
// over: between them the drops give way to others half their size, in one read, and where one step ends the next begins with the same picture. See grain() below.
const GRAIN = COMMON + WATER + /* glsl */`uniform float uRep;
void main() { vec2 uv = fract(vUv * uRep); gl_FragColor = vec4(strands(uv, vec2(26., 1.), 23.), clamp((comets(uv, vec2(13., 5.), 11.) * 0.62 + comets(uv, vec2(31., 9.), 17.) * 0.38) * 0.8, 0., 1.), beads(uv, vec2(64., 64.), 31.), 1.0); }`;
// l: 1 = the tile once, 0 = the tile twice across. Threads, clumps, drops; mixing two patterns would dull both, which is undone here.
export const GLSL_GRAIN = /* glsl */`
uniform sampler2D tGrain;
vec3 grain(vec2 u, float l) { vec3 g = textureLod(tGrain, u, l).rgb; float m = 1.0 - l; g.r = 0.55 + (g.r - 0.55) / sqrt(l * l + m * m); g.b = min(g.b / max(l, m), 1.0); return g; }
`;
// Four casts of torn water. First how much water there is at each place. Three are thrown upward: a froth at the root, out of which single jets fly,
// each as far as its own speed took it, crossing one another, lumpy at the head and thin behind. The fourth has no beginning and no end: a veil of blown spray.
const TEAR = COMMON + /* glsl */`
float fb(vec2 p, float s) { float a = 0.0, g = 0.5; vec2 n = vec2(512.0); for (int i = 0; i < 4; i++) { a += g * vn(p, n, s + float(i)); p = p * 2.03 + 11.7; g *= 0.5; } return a / 0.9375; }
void main() { vec2 c = floor(vUv * 2.0), q = fract(vUv * 2.0); float id = c.x + 2.0 * c.y, s = 60.0 + 17.0 * id, x = q.x * 2.0 - 1.0, y = q.y;
  float rim = smoothstep(1.0, 0.80, abs(x)) * smoothstep(1.0, 0.88, y) * smoothstep(0.0, 0.03, y); vec2 w = (vec2(fb(q * 5.0 + s, s), fb(q * 5.0 + s + 40.0, s + 1.0)) - 0.5) * vec2(0.13, 0.09);
  float d = 0.0, halo = 0.0;
  if (id < 2.5) {
    float wide = id < 0.5 ? 0.42 : id < 1.5 ? 0.66 : 1.05; vec2 p = vec2(x, y);   // no bends: in the air a sheet is drawn out to many times its length, and every bend would show as a crimp
    for (int i = 0; i < 34; i++) { vec3 r = h3(vec3(float(i), s, 1.0)), k = h3(vec3(float(i), s, 2.0)); float big = k.x * k.x * k.x, a = (r.x - 0.5) * 2.0, L = (0.26 + 0.72 * r.y * (0.40 + 0.60 * big)) * (1.0 - 0.42 * a * a) * (id > 1.5 ? 0.86 : 1.0);
      float t = p.y / L, cx = a * 0.42 + (a * 0.8 + (r.z - 0.5) * 0.6) * wide * p.y * (0.8 + 0.3 * t) + (k.z - 0.5) * 0.24 * p.y * p.y, u = p.x - cx; if (t < 0.0 || t > 1.4) continue;
      float hw = (0.016 + 0.050 * big) * (0.6 + 2.2 * t), e = u / hw, along = p.y * 20.0 - abs(u) * 6.0, lump = fb(vec2(u * 30.0 + r.x * 90.0, along + r.y * 90.0), s + 5.0), fibre = fb(vec2(u / hw * 2.2 + r.y * 50.0, p.y * 5.0), s + 6.0);
      float g = exp(-e * e) * smoothstep(1.20, 0.55, t + 0.5 * (lump - 0.5)) * mix(1.15, 0.46, smoothstep(0.0, 0.8, t)); d += g * mix(1.0, 2.6 * smoothstep(0.36, 0.72, 0.6 * lump + 0.4 * fibre), smoothstep(0.08, 0.7, t)) * (0.40 + 0.8 * k.y);
      halo += exp(-e * e * 0.12) * smoothstep(1.35, 0.5, t) * smoothstep(0.05, 0.4, t) * 0.22; }
    float bed = fb(vec2(x * 3.6 + 7.0, y * 5.0) + s, s + 8.0), fro = fb(q * vec2(30.0, 22.0) + s, s + 9.0); d += 1.25 * smoothstep(0.14 + 0.70 * bed * bed * 1.6, -0.02, y + 0.16 * (fro - 0.5)) * smoothstep(0.92, 0.30, abs(x) + 0.6 * (bed - 0.5)) * smoothstep(0.18, 0.72, fro);
    d *= smoothstep(0.0, 0.14, y - 0.12 * fro + 0.04);                                                 // the root is torn as well: cut straight it would look like paper
  } else { vec2 p = q + w * vec2(0.35, 1.0); float win = pow(max(sin(3.1416 * clamp(p.x, 0.0, 1.0)) * sin(3.1416 * clamp(p.y, 0.0, 1.0)), 0.0), 1.35);
    float th = fb(vec2(p.x * 15.0, p.y * 2.2) + s, s + 3.0), cl = fb(p * vec2(6.0, 4.0) + s, s + 5.0), fine = fb(vec2(p.x * 44.0, p.y * 7.0) + s, s + 6.0); d = win * (0.10 + 1.1 * smoothstep(0.34, 0.74, th * 0.6 + fine * 0.4)) * smoothstep(0.24, 0.66, cl) * 0.62; halo = win * (0.35 + 0.9 * cl); }
  gl_FragColor = vec4(min(d, 1.0) * rim, min(halo, 1.0) * rim, 0.0, 1.0); }`;
// Then the drops: where water is dense they run together, where it is thin each stands alone, so the edge dissolves grain by grain and has no outline.
// red: water, green: the finest drops, blown furthest, blue: how much water, smooth, for shade and mist, alpha: where it tears first.
const DROPS = COMMON + /* glsl */`uniform sampler2D tTear;
float grain(vec2 q, vec2 o, float n, float s, float gain, bool far) { vec2 p = q * n, i = floor(p); float a = 0.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 c = i + vec2(x, y); vec3 r = h3(vec3(c + o * 700.0, s)); vec2 m = (c + 0.5 + (r.xy - 0.5) * 0.9) / n; if (any(lessThan(m, vec2(0.004))) || any(greaterThan(m, vec2(0.996)))) continue; vec4 t = texture2D(tTear, (m + o) * 0.5);
    if (r.z > (far ? t.g : t.r) * gain) continue; vec3 k = h3(vec3(c.yx + o.yx * 900.0, s + 5.0)); vec2 d = (q - m) * n; d.y *= 0.62; float z = 0.26 + 0.40 * k.x * k.x; a = max(a, smoothstep(z, z * 0.3, length(d)) * (0.45 + 0.55 * k.y)); } return a; }
void main() { vec2 o = floor(vUv * 2.0), q = fract(vUv * 2.0); vec4 t = texture2D(tTear, vUv); float core = smoothstep(0.42, 0.95, t.r) * (0.72 + 0.28 * vn(q * vec2(64.0, 40.0), vec2(512.0), 3.0));
  float r = max(core * 0.92, max(grain(q, o, 330.0, 1.0, 0.95, false), max(grain(q, o, 190.0, 2.0, 0.50, false), grain(q, o, 96.0, 3.0, 0.10, false)))); gl_FragColor = vec4(r, max(grain(q, o, 330.0, 4.0, 0.20, true), grain(q, o, 150.0, 5.0, 0.028, true)), t.r, 0.5 * vn(q * vec2(3.0, 4.0) + o * 7.0, vec2(512.0), 7.0) + 0.3 * vn(q * vec2(7.0, 9.0) + o * 7.0, vec2(512.0), 8.0) + 0.2 * vn(q * vec2(17.0, 21.0) + o * 7.0, vec2(512.0), 9.0)); }`;
export function bake(renderer) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), scene = new THREE.Scene(), cam = new THREE.Camera(); quad.frustumCulled = false; scene.add(quad);
  const mat = f => new THREE.ShaderMaterial({ uniforms: { tTear: { value: null }, uRep: { value: 1 } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: f, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  const was = renderer.getRenderTarget(), fall = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 2 });
  quad.material = mat(FALL); renderer.setRenderTarget(fall); renderer.render(scene, cam); quad.material.dispose();
  const tear = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false }), torn = new THREE.WebGLRenderTarget(2048, 2048, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  quad.material = mat(TEAR); renderer.setRenderTarget(tear); renderer.render(scene, cam); quad.material.dispose(); quad.material = mat(DROPS); quad.material.uniforms.tTear.value = tear.texture; renderer.setRenderTarget(torn); renderer.render(scene, cam); quad.material.dispose(); tear.dispose();
  const grain = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }); grain.texture.mipmaps = [{}, {}];
  quad.material = mat(GRAIN); for (const l of [0, 1]) { grain.viewport.set(0, 0, 1024 >> l, 1024 >> l); quad.material.uniforms.uRep.value = 2 - l; renderer.setRenderTarget(grain, 0, l); renderer.render(scene, cam); } quad.material.dispose(); quad.geometry.dispose();
  renderer.setRenderTarget(was); return { fall: fall.texture, torn: torn.texture, grain: grain.texture };
}
