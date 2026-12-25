// The pattern of water that tears, drawn once by the graphics card at start. One tile, four pictures in its channels. u runs across the
// flow, v with the time of birth: later water is higher up, so the front of a falling clump is at its lower v.
//   R how long the film holds here: 0 tears at once, 1 last of all (a net of threads round holes, coarse nets outlasting fine ones)
//   G clumps with a sharp front and a thinning tail, as in a high waterfall
//   B separate drops: many small, few large, in swarms
//   A soft gusts
import * as THREE from 'three';
const FALL = /* glsl */`
precision highp float; varying vec2 vUv;
vec3 h3(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float vn(vec2 p, vec2 n, float s) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(h3(vec3(mod(i, n), s)).x, h3(vec3(mod(i + vec2(1, 0), n), s)).x, f.x), mix(h3(vec3(mod(i + vec2(0, 1), n), s)).x, h3(vec3(mod(i + vec2(1, 1), n), s)).x, f.x), f.y); }
float fbm(vec2 uv, vec2 n, float s) { float a = 0., g = .5; for (int i = 0; i < 5; i++) { a += g * vn(uv * n, n, s + float(i)); n *= 2.; g *= .5; } return a * 1.03; }
// Distance to the border between cells: 0 on the border.
float cells(vec2 uv, vec2 n, float s) {
  vec2 p = uv * n, i = floor(p), f = p - i, mr, mg; float m = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), r = g + h3(vec3(mod(i + g, n), s)).xy - f; float d = dot(r, r); if (d < m) { m = d; mr = r; mg = g; } }
  m = 9.; for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec2 g = mg + vec2(x, y), r = g + h3(vec3(mod(i + g, n), s)).xy - f, d = r - mr; if (dot(d, d) > 1e-5) m = min(m, dot(0.5 * (mr + r), normalize(d))); }
  return m;
}
float net(vec2 uv, vec2 n, float s, float w) { return 1.0 - smoothstep(0.0, w, cells(uv, n, s)); }
float comets(vec2 uv, vec2 n, float s) {
  float sum = 0.0; vec2 p = uv * n; float cx = floor(p.x);
  for (int i = -1; i <= 1; i++) { float c = cx + float(i), col = mod(c, n.x), y = p.y + h3(vec3(col, s, 3.)).x * n.y, cy = floor(y);
    for (int j = -2; j <= 1; j++) { vec3 r = h3(vec3(col, mod(cy + float(j), n.y), s)); float dv = y - (cy + float(j) + r.y * 0.7), du = p.x - (c + 0.5 + (r.x - 0.5) * 0.8);
      if (dv < 0.0) dv = -dv * 9.0; float w = 0.07 + 0.20 * min(dv, 1.6) * (0.4 + r.z); sum += (0.25 + r.z * r.z) * exp(-du * du / (w * w)) * exp(-dv * (1.1 + 1.6 * r.x)); } }
  return sum;
}
float drops(vec2 uv, vec2 n, float s) { vec2 p = uv * n, i = floor(p); float o = 0.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), c = i + g; vec3 r = h3(vec3(mod(c, n), s)); float z = 0.10 + 0.34 * pow(r.z, 5.0), l = length(p - c - 0.15 - 0.7 * r.xy); o = max(o, smoothstep(z, z * 0.45, l) * (0.45 + 0.55 * r.z)); } return o; }
void main() {
  vec2 uv = vUv, bend = vec2(vn(uv * vec2(7., 4.), vec2(7., 4.), 5.) - .5, vn(uv * vec2(7., 4.), vec2(7., 4.), 6.) - .5) * .05 + vec2(vn(uv * vec2(23., 11.), vec2(23., 11.), 7.) - .5, vn(uv * vec2(23., 11.), vec2(23., 11.), 8.) - .5) * .016, q = uv + bend;
  float g = fbm(uv, vec2(5.), 40.), fine = fbm(uv, vec2(37.), 60.), s = fbm(uv, vec2(11.), 80.);
  float hold = max(max(net(q, vec2(11.), 1., .20) * (.70 + .30 * fine * 1.6), net(q + .13, vec2(27.), 2., .24) * (.34 + .72 * s)), net(q + .37, vec2(67.), 3., .30) * (.14 + .72 * s * fine * 2.)) + .16 * (g - .5) + .10 * (fine - .5);
  float clump = comets(uv + bend * .5, vec2(17., 5.), 11.) * .62 + comets(uv + bend * .5 + .4, vec2(41., 9.), 17.) * .45 + comets(uv + .7, vec2(89., 17.), 23.) * .26;
  gl_FragColor = vec4(clamp(hold, 0., 1.), clamp(clump, 0., 1.), drops(uv, vec2(128.), 31.) * smoothstep(.30, .62, s * .6 + g * .4), g);
}`;
export function bake(renderer) {
  const mat = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FALL, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), scene = new THREE.Scene(), was = renderer.getRenderTarget(); quad.frustumCulled = false; scene.add(quad);
  const rt = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4 });
  renderer.setRenderTarget(rt); renderer.render(scene, new THREE.Camera()); renderer.setRenderTarget(was); mat.dispose(); quad.geometry.dispose(); return rt.texture;
}
