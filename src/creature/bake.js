// Paints every map the creature needs on the graphics card during build(): the relief of the whole hide at 0.2 to 0.6 m
// per texel, close windows round the eyes, repeating skin, water and moss, and the fin membranes.
import * as THREE from 'three';
import { GLSL_NOISE } from '../core/shared.js';
import { GLSL_SHAPE, GLSL_WARP, shapeUniforms, warpU, crowd, L } from './shape.js';
import { CU, TILE_HIDE, TILE_WATER, TILE_MARK } from './common.js';

const JOIN = 9; // metres over which a close window turns into the body maps

const VERT = 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }';
export class Baker {
  constructor(renderer) {
    this.r = renderer; this.scene = new THREE.Scene(); this.cam = new THREE.Camera(); this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.scene.add(this.quad); this.old = []; this.aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    renderer.extensions.get('EXT_color_buffer_float');
    const mat = (uniforms, fragmentShader, extra = {}) => { const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, ...extra }); this.old.push(m); return m; };
    this.body = mat({ ...shapeUniforms(), uSize: { value: new THREE.Vector2() }, uRect: { value: new THREE.Vector4() }, uMode: { value: 0 } }, GLSL_SHAPE + /* glsl */`
      layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2; layout(location = 3) out vec4 o3; uniform vec2 uSize; uniform vec4 uRect; uniform int uMode;
      void main() {
        float cell = 1.0; vec2 q = uMode == 1 ? (gl_FragCoord.xy - 0.5) / vec2(uSize.x - 1.0, uSize.y) : gl_FragCoord.xy / uSize; vec2 at; float fw;
        if (uMode == 3) { vec2 c = 2.0 * clamp((gl_FragCoord.xy - 1.5) / (uSize - 3.0), 0.0, 1.0) - 1.0; q = 0.5 + 0.5 * c * (0.42 + 0.58 * c * c); cell = 0.42 + 1.74 * max(c.x * c.x, c.y * c.y); } // the outer ring of a window is its skirt
        if (uMode >= 2) { at = mix(uRect.xy, uRect.zw, q); fw = (uRect.z - uRect.x) / uSize.x * cell; }
        else { at = vec2(LEN * shUnwarpU(q.x), q.y * 6.28318531 - 3.14159265); fw = uMode == 1 ? 1.5 : 0.4; }
        vec4 m, e; float R = body(at, fw, m, e); o0 = vec4(R, section(at.x, at.y), 0.0, 1.0); o1 = m; o2 = e; o3 = uMode == 0 || uMode == 2 ? tone(at, fw, m, e) : vec4(0.0);
      }`);
    this.norm = mat({ tH: { value: null }, uSize: { value: new THREE.Vector2() }, uRect: { value: new THREE.Vector4() }, uMode: { value: 0 } }, GLSL_SHAPE.replace('uniform sampler2D tProf, tScar, tCol;', 'uniform sampler2D tProf, tScar, tCol, tH;').split('// Cone field')[0] + /* glsl */`
      layout(location = 0) out vec4 o0; uniform vec2 uSize; uniform vec4 uRect; uniform int uMode;
      float A(float i) { float q = (i + 0.5) / uSize.x; return uMode == 2 ? mix(uRect.x, uRect.z, q) : LEN * shUnwarpU(clamp(q, 0.0, 1.0)); }
      vec2 H(ivec2 p) { ivec2 s = ivec2(uSize); p.x = clamp(p.x, 0, s.x - 1); p.y = uMode == 2 ? clamp(p.y, 0, s.y - 1) : (p.y + s.y) % s.y; return texelFetch(tH, p, 0).xy; }
      void main() {
        ivec2 p = ivec2(gl_FragCoord.xy); vec2 c = H(p); float dth = (uMode == 2 ? uRect.w - uRect.y : 6.28318531) / uSize.y, a0 = A(float(p.x - 1)), a1 = A(float(p.x + 1)), R = max(c.x, 0.05);
        float ga = (H(p + ivec2(1, 0)).x - H(p - ivec2(1, 0)).x) / max(a1 - a0, 1e-4), gt = (H(p + ivec2(0, 1)).x - H(p - ivec2(0, 1)).x) / (2.0 * dth * R);
        if (p.x == 0) ga = 30.0; vec3 n = normalize(vec3(ga, -gt, 1.0)); float ao = 0.0, w = 0.0, sx = max(a1 - a0, 1e-4) * 0.5, sy = dth * R;
        for (int k = 0; k < 3; k++) { float r = k == 0 ? 1.3 : k == 1 ? 4.0 : 11.0; for (int i = 0; i < 8; i++) { float t = (float(i) + 0.4 * float(k)) * 0.785398; vec2 d = vec2(cos(t), sin(t)) * r; vec2 h = H(p + ivec2(round(d.x / sx), round(d.y / sy)));
          float up = (h.x - c.x) - (h.y - c.y); ao += clamp(up / r - 0.04, 0.0, 1.0) ; w += 1.0; } }
        o0 = vec4(n.xy, c.x - c.y, exp(-3.4 * ao / w));
      }`);
    // Hands a close window over to the body maps toward its edge, so that both say exactly the same where they meet.
    this.join = mat({ a0: { value: null }, a1: { value: null }, a2: { value: null }, a3: { value: null }, b0: { value: null }, b1: { value: null }, b2: { value: null }, b3: { value: null }, uSize: { value: new THREE.Vector2() }, uRect: { value: new THREE.Vector4() } }, GLSL_WARP + /* glsl */`
      layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2; layout(location = 3) out vec4 o3; uniform sampler2D a0, a1, a2, a3, b0, b1, b2, b3; uniform vec2 uSize; uniform vec4 uRect;
      void main() {
        vec2 q = gl_FragCoord.xy / uSize, at = mix(uRect.xy, uRect.zw, q), uv = vec2(shWarpU(at.x / ${L.toFixed(1)}), at.y / 6.28318531 + 0.5), e = min(q, 1.0 - q) * vec2(uRect.z - uRect.x, (uRect.w - uRect.y) * 50.0); ivec2 p = ivec2(gl_FragCoord.xy);
        float k = smoothstep(1.0, ${JOIN.toFixed(1)}, min(e.x, e.y)); o0 = mix(textureLod(b0, uv, 0.0), texelFetch(a0, p, 0), k); o1 = mix(textureLod(b1, uv, 0.0), texelFetch(a1, p, 0), k); o2 = mix(textureLod(b2, uv, 0.0), texelFetch(a2, p, 0), k); o3 = mix(textureLod(b3, uv, 0.0), texelFetch(a3, p, 0), k);
      }`);
    this.keep = mat({ a1: { value: null }, a2: { value: null }, a3: { value: null } }, /* glsl */`
      layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2; uniform sampler2D a1, a2, a3;
      void main() { ivec2 p = ivec2(gl_FragCoord.xy); o0 = texelFetch(a1, p, 0); o1 = texelFetch(a2, p, 0); o2 = texelFetch(a3, p, 0); }`);
    this.tileH = mat({ uMode: { value: 0 }, uSize: { value: new THREE.Vector2() }, uTile: { value: 1 } }, GLSL_NOISE + /* glsl */`
      layout(location = 0) out vec4 o0; uniform int uMode; uniform vec2 uSize; uniform float uTile;
      float h1(vec2 p, vec2 per) { return shHash(mod(p, per) + 0.5); }
      float pn(vec2 p, vec2 per) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); return mix(mix(h1(i, per), h1(i + vec2(1, 0), per), f.x), mix(h1(i + vec2(0, 1), per), h1(i + vec2(1, 1), per), f.x), f.y) * 2.0 - 1.0; }
      float pf(vec2 u, vec2 per) { float r = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { r += a * pn(u * per + float(i) * 13.0, per); per *= 2.0; a *= 0.5; } return r; }
      vec3 vor(vec2 p, vec2 per) { vec2 i = floor(p); float a = 9.0, b = 9.0, id = 0.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 c = i + vec2(x, y), o = c + 0.5 + 0.42 * (vec2(h1(c, per), h1(c + 71.0, per)) * 2.0 - 1.0); float d = length(p - o); if (d < a) { b = a; a = d; id = h1(c + 33.0, per); } else b = min(b, d); } return vec3(a, b - a, id); }
      void main() {
        vec2 u = gl_FragCoord.xy / uSize; float h = 0.0, k = 0.0, j = 0.0, l = 0.0;
        if (uMode == 0) { ${TILE_HIDE}
        } else if (uMode == 1) { // close skin, 5 m
          vec2 w = u + 0.012 * vec2(pf(u, vec2(8)), pf(u + 0.37, vec2(8))); vec3 a = vor(w * vec2(30, 22), vec2(30, 22)), p = vor(u * 46.0 + 9.0, vec2(46));
          h -= 0.005 * (1.0 - smoothstep(0.0, 0.30, a.y)) * smoothstep(-0.1, 0.4, pf(u + 0.6, vec2(4))); float r1 = pn(w * vec2(13, 104), vec2(13, 104)), r2 = pn(w * vec2(29, 243) + 5.0, vec2(29, 243)); h += 0.012 * pf(u, vec2(5, 19)) + 0.0042 * (r1 - 0.45 * r1 * r1) + 0.0018 * (r2 - 0.45 * r2 * r2); vec3 o = vor(u * 23.0 + 3.0, vec2(23)); float pore = max(step(0.74, p.z) * (1.0 - smoothstep(0.06, 0.26, p.x)), step(0.4, o.z) * smoothstep(0.12 + 0.05 * o.z, 0.05, o.x)); h -= 0.010 * pore; k = 0.5 + 0.5 * pf(u + 0.3, vec2(6)); j = 1.0 - smoothstep(0.0, 0.18, a.y); l = pore;
        } else if (uMode == 2) { ${TILE_WATER}
        } else if (uMode == 4) { ${TILE_MARK}
        } else { // moss, 9 m: cushions and blades
          vec3 a = vor(u * 26.0 + 0.3 * pn(u * 30.0, vec2(30)), vec2(26)), b = vor(u * 70.0, vec2(70)); h = 0.22 * (0.7 - a.x) + 0.05 * (0.6 - b.x) + 0.10 * pf(u, vec2(12)) + 0.05 * pf(u + 0.2, vec2(80)); k = a.z; j = smoothstep(0.0, 0.3, a.y); l = 0.5 + 0.5 * pf(u + 0.6, vec2(6));
        }
        o0 = vec4(h, k, j, l);
      }`);
    this.tileN = mat({ tH: { value: null }, uSize: { value: new THREE.Vector2() }, uTile: { value: 1 }, uLo: { value: 0 } }, /* glsl */`
      layout(location = 0) out vec4 o0; uniform sampler2D tH; uniform vec2 uSize; uniform float uTile;
      vec4 H(ivec2 p) { ivec2 s = ivec2(uSize); return texelFetch(tH, (p + s) % s, 0); }
      void main() { ivec2 p = ivec2(gl_FragCoord.xy); vec4 c = H(p); float d = 2.0 * uTile / uSize.x; vec2 g = vec2(H(p + ivec2(1, 0)).x - H(p - ivec2(1, 0)).x, H(p + ivec2(0, 1)).x - H(p - ivec2(0, 1)).x) / d; o0 = vec4(clamp(g * 0.5, -0.5, 0.5) + 0.5, c.y, c.z); if (uTile > 23.0 && uTile < 25.0) o0 = vec4(c.y, c.z, c.w, c.x * 10.0); }`);
  }
  run(mat, rt) { this.quad.material = mat; const o = this.r.getRenderTarget(); this.r.setRenderTarget(rt); this.r.render(this.scene, this.cam); this.r.setRenderTarget(o); }
  rt(w, h, type, { count = 1, mips = false, near = false, wrapS = THREE.ClampToEdgeWrapping, wrapT = THREE.RepeatWrapping } = {}) {
    const f = near ? THREE.NearestFilter : THREE.LinearFilter;
    return new THREE.WebGLRenderTarget(w, h, { type, format: THREE.RGBAFormat, count, depthBuffer: false, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : f, magFilter: f, wrapS, wrapT, anisotropy: mips ? this.aniso : 1 });
  }
  // mode 0: whole body, warped along its length. mode 2: a window [a0, theta0, a1, theta1].
  hide(w, h, rect = null) {
    const wrapT = rect ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping, a = this.rt(w, h, THREE.FloatType, { count: 4, near: true, wrapT }), n = this.rt(w, h, THREE.HalfFloatType, { mips: true, wrapT });
    for (const i of [1, 2, 3]) a.textures[i].type = THREE.UnsignedByteType;
    a.textures[0].format = THREE.RGFormat; // heights: two numbers, read once
    for (const m of [this.body, this.norm]) { m.uniforms.uSize.value.set(w, h); m.uniforms.uMode.value = rect ? 2 : 0; if (rect) m.uniforms.uRect.value.set(...rect); }
    this.run(this.body, a); this.norm.uniforms.tH.value = a.textures[0]; this.run(this.norm, n); const maps = { nrm: n.texture, mask: a.textures[1], extra: a.textures[2], tone: a.textures[3] };
    // The heights are read once, by the pass above. What was drawn beside them moves to a target of its own, so that the first one can be given back: 32 MiB of heights that nothing reads again.
    if (!rect) { const k = this.rt(w, h, THREE.UnsignedByteType, { count: 3, mips: true, wrapT }), u = this.keep.uniforms; for (const t of k.textures) t.anisotropy = 4; u.a1.value = maps.mask; u.a2.value = maps.extra; u.a3.value = maps.tone; this.run(this.keep, k); a.dispose();
      CU.tMark.value = this.tile(4, 1024, 24); return this.whole = { nrm: n.texture, mask: k.textures[0], extra: k.textures[1], tone: k.textures[2] }; }
    const o = this.rt(w, h, THREE.HalfFloatType, { count: 4, mips: true, wrapT }), u = this.join.uniforms; for (const i of [1, 2, 3]) { o.textures[i].type = THREE.UnsignedByteType; o.textures[i].anisotropy = 4; }
    ['nrm', 'mask', 'extra', 'tone'].forEach((k, i) => { u['a' + i].value = maps[k]; u['b' + i].value = this.whole[k]; }); u.uSize.value.set(w, h); u.uRect.value.set(...rect); this.run(this.join, o); a.dispose(); n.dispose();
    return { nrm: o.textures[0], mask: o.textures[1], extra: o.textures[2], tone: o.textures[3] };
  }
  // Radii on the mesh grid, read back so that the drawn mesh and the collision query share the same numbers.
  // A window [a0, theta0, a1, theta1] must start and end on lines of the body mesh. Its rim takes the radii of that mesh; the outermost ring is a skirt that hides hairline gaps.
  grid(w, h, rect = null) {
    const a = this.rt(w, h, THREE.FloatType, { count: 3, near: true }); for (const i of [1, 2]) a.textures[i].type = THREE.UnsignedByteType; const u = this.body.uniforms; u.uSize.value.set(w, h); u.uMode.value = rect ? 3 : 1; if (rect) u.uRect.value.set(...rect); this.run(this.body, a);
    const out = new Float32Array(w * h * 4); this.r.readRenderTargetPixels(a, 0, 0, w, h, out, undefined, 0); a.dispose(); if (!rect) { this.mesh = { out, w, h }; return out; }
    const m = this.mesh, at = (x, y) => { const i = Math.min(Math.floor(x + 1e-4), m.w - 2), j = Math.floor(y + 1e-4), fx = Math.max(x - i, 0), fy = Math.max(y - j, 0), k = (j * m.w + i) * 4, n = (((j + 1) % m.h) * m.w + i) * 4; return (m.out[k] * (1 - fx) + m.out[k + 4] * fx) * (1 - fy) + (m.out[n] * (1 - fx) + m.out[n + 4] * fx) * fy; };
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const p = crowd(Math.min(Math.max((i - 1) / (w - 3), 0), 1)), q = crowd(Math.min(Math.max((j - 1) / (h - 3), 0), 1)), e = Math.min(Math.min(p, 1 - p) * (rect[2] - rect[0]), Math.min(q, 1 - q) * (rect[3] - rect[1]) * 50), x = Math.min(e / JOIN, 1), t = x * x * (3 - 2 * x), k = (j * w + i) * 4;
      if (t < 1) out[k] = out[k] * t + (1 - t) * at(warpU((rect[0] + (rect[2] - rect[0]) * p) / L) * (m.w - 1), ((rect[1] + (rect[3] - rect[1]) * q) / (2 * Math.PI) + 0.5) * m.h); if (i === 0 || j === 0 || i === w - 1 || j === h - 1) out[k] -= 2.5;
    }
    return out;
  }
  tile(mode, size, metres) {
    const a = this.rt(size, size, THREE.FloatType, { near: true }), b = this.rt(size, size, THREE.UnsignedByteType, { mips: true, wrapS: THREE.RepeatWrapping });
    this.tileH.uniforms.uMode.value = mode; this.tileH.uniforms.uSize.value.set(size, size); this.run(this.tileH, a); const u = this.tileN.uniforms; u.tH.value = a.texture; u.uSize.value.set(size, size); u.uTile.value = metres; this.run(this.tileN, b); a.dispose(); return b.texture;
  }
  dispose() { for (const m of this.old) m.dispose(); this.quad.geometry.dispose(); }
}
