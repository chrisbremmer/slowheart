// Paints every map the creature needs on the graphics card during build(): the relief of the whole hide at 0.2 to 0.6 m
// per texel, close windows round the eyes, repeating skin, water and moss, and the fin membranes.
import * as THREE from 'three';
import { GLSL_NOISE } from '../core/shared.js';
import { GLSL_SHAPE, GLSL_WARP, shapeUniforms, warpU, crowd, L } from './shape.js';
import { LIGHT_UNIFORMS, GLSL_LIGHT } from '../env/lighting.js';
import { CU, TILE_HIDE, TILE_WATER, TILE_FILM, RINGS, MIRROR } from './common.js';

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
        vec4 m, e, k; float R = body(at, fw, m, e, k); o0 = vec4(R, section(at.x, at.y), 0.0, 1.0); o1 = m; o2 = e; o3 = k;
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
    // The masks move to a map of their own, so that the heights (67 MB) can go once the slopes are known.
    this.copy = mat({ a1: { value: null }, a2: { value: null }, a3: { value: null } }, 'layout(location = 0) out vec4 o1; layout(location = 1) out vec4 o2; layout(location = 2) out vec4 o3; uniform sampler2D a1, a2, a3; void main() { ivec2 p = ivec2(gl_FragCoord.xy); o1 = texelFetch(a1, p, 0); o2 = texelFetch(a2, p, 0); o3 = texelFetch(a3, p, 0); }');
    this.round = mat({ ...LIGHT_UNIFORMS, uFace: { value: 0 }, uSize: { value: 1 } }, GLSL_NOISE + GLSL_LIGHT + MIRROR + `layout(location = 0) out vec4 o0; uniform int uFace; uniform float uSize;
      void main() { vec2 c = 2.0 * gl_FragCoord.xy / uSize - 1.0; int f = uFace; o0 = vec4(surroundings(normalize(f == 0 ? vec3(1.0, -c.y, -c.x) : f == 1 ? vec3(-1.0, -c.y, c.x) : f == 2 ? vec3(c.x, 1.0, c.y) : f == 3 ? vec3(c.x, -1.0, -c.y) : f == 4 ? vec3(c.x, -c.y, 1.0) : vec3(-c.x, -c.y, -1.0))), 1.0); }`);
    this.tileH = mat({ uMode: { value: 0 }, uSize: { value: new THREE.Vector2() }, uTile: { value: 1 } }, GLSL_NOISE + /* glsl */`
      layout(location = 0) out vec4 o0; uniform int uMode; uniform vec2 uSize; uniform float uTile;
      float h1(vec2 p, vec2 per) { return shHash(mod(p, per) + 0.5); }
      float pn(vec2 p, vec2 per) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); return mix(mix(h1(i, per), h1(i + vec2(1, 0), per), f.x), mix(h1(i + vec2(0, 1), per), h1(i + vec2(1, 1), per), f.x), f.y) * 2.0 - 1.0; }
      vec2 g2(vec2 p, vec2 per) { float a = h1(p, per) * 6.2831853; return vec2(cos(a), sin(a)); }
      float gn(vec2 p, vec2 per) { vec2 i = floor(p), f = fract(p), t = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), x = vec2(1, 0); return 1.5 * mix(mix(dot(g2(i, per), f), dot(g2(i + x, per), f - x), t.x), mix(dot(g2(i + x.yx, per), f - x.yx), dot(g2(i + 1.0, per), f - 1.0), t.x), t.y); }
      float pf(vec2 u, vec2 per) { float r = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { r += a * pn(u * per + float(i) * 13.0, per); per *= 2.0; a *= 0.5; } return r; }
      vec3 vor(vec2 p, vec2 per) { vec2 i = floor(p); float a = 9.0, b = 9.0, id = 0.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 c = i + vec2(x, y), o = c + 0.5 + 0.42 * (vec2(h1(c, per), h1(c + 71.0, per)) * 2.0 - 1.0); float d = length(p - o); if (d < a) { b = a; a = d; id = h1(c + 33.0, per); } else b = min(b, d); } return vec3(a, b - a, id); }
      ${RINGS}
      void main() {
        vec2 u = gl_FragCoord.xy / uSize; float h = 0.0, k = 0.0, j = 0.0, l = 0.0;
        if (uMode == 0) { ${TILE_HIDE}
        } else if (uMode == 1) { // close skin, 5 m: hair-thin ridges a hand apart that run with the larger ones, pores between them, and here and there a small round wart
          vec2 w = u + vec2(0.012 * pf(u, vec2(6)), 0.02 * pf(u + 0.37, vec2(6))); float a = gn(w * vec2(52, 6), vec2(52, 6)) + 0.8 * gn(w * vec2(41, 9) + 7.0, vec2(41, 9)), b = gn(w * vec2(128, 22) + 3.0, vec2(128, 22)), calm = 0.35 + 0.65 * smoothstep(-0.25, 0.25, pf(u + 0.5, vec2(4))); vec3 p = vor(u * 58.0 + 0.5 * a, vec2(58)), q = vor(u * 31.0 + 5.0, vec2(31));
          float pore = step(0.52, p.z) * (1.0 - smoothstep(0.10, 0.34, p.x)), wart = step(0.93, q.z) * sqrt(max(0.0, 1.0 - pow(q.x / 0.30, 2.0))); a -= 0.45 * a * a; h += (0.0060 * a + 0.0016 * b) * calm - 0.0085 * pore + 0.020 * wart + 0.010 * pf(u, vec2(14)); k = 0.5 + 0.5 * pf(u + 0.3, vec2(6)); j = max(smoothstep(0.2, 1.1, -a) * calm, pore); l = pore;
        } else if (uMode == 2) { ${TILE_WATER}
        } else if (uMode == 4) { ${TILE_FILM}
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
    if (!rect) this.mirror(256); const wrapT = rect ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping, a = this.rt(w, h, THREE.FloatType, { count: 4, near: true, wrapT }), n = this.rt(w, h, THREE.HalfFloatType, { mips: true, wrapT }), names = ['nrm', 'mask', 'extra', 'tone'];
    for (const i of [1, 2, 3]) a.textures[i].type = THREE.UnsignedByteType;
    for (const m of [this.body, this.norm]) { m.uniforms.uSize.value.set(w, h); m.uniforms.uMode.value = rect ? 2 : 0; if (rect) m.uniforms.uRect.value.set(...rect); }
    this.run(this.body, a); this.norm.uniforms.tH.value = a.textures[0]; this.run(this.norm, n);
    if (!rect) { const o = this.rt(w, h, THREE.UnsignedByteType, { count: 3, mips: true, wrapT }); for (const i of [1, 2, 3]) { this.copy.uniforms['a' + i].value = a.textures[i]; o.textures[i - 1].anisotropy = 4; } this.run(this.copy, o); a.dispose(); return this.whole = { nrm: n.texture, mask: o.textures[0], extra: o.textures[1], tone: o.textures[2] }; }
    const o = this.rt(w, h, THREE.HalfFloatType, { count: 4, mips: true, wrapT }), u = this.join.uniforms, maps = { nrm: n.texture, mask: a.textures[1], extra: a.textures[2], tone: a.textures[3] }; for (const i of [1, 2, 3]) { o.textures[i].type = THREE.UnsignedByteType; o.textures[i].anisotropy = 4; }
    names.forEach((k, i) => { u['a' + i].value = maps[k]; u['b' + i].value = this.whole[k]; }); u.uSize.value.set(w, h); u.uRect.value.set(...rect); this.run(this.join, o); a.dispose(); n.dispose();
    return Object.fromEntries(names.map((k, i) => [k, o.textures[i]]));
  }
  // The surroundings on the six sides of a cube, for the wet skin to mirror. Smaller copies serve rougher skin.
  mirror(size) {
    const t = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }), o = this.r.getRenderTarget(); this.quad.material = this.round; this.round.uniforms.uSize.value = size;
    for (let f = 0; f < 6; f++) { this.round.uniforms.uFace.value = f; this.r.setRenderTarget(t, f); this.r.render(this.scene, this.cam); } this.r.setRenderTarget(o); CU.tMirror.value = t.texture;
  }
  // Radii on the mesh grid, read back so that the drawn mesh and the collision query share the same numbers.
  // A window [a0, theta0, a1, theta1] must start and end on lines of the body mesh. Its rim takes the radii of that mesh; the outermost ring is a skirt that hides hairline gaps.
  grid(w, h, rect = null) {
    const a = this.rt(w, h, THREE.FloatType, { count: 4, near: true }); for (const i of [1, 2, 3]) a.textures[i].type = THREE.UnsignedByteType; const u = this.body.uniforms; u.uSize.value.set(w, h); u.uMode.value = rect ? 3 : 1; if (rect) u.uRect.value.set(...rect); this.run(this.body, a);
    const out = new Float32Array(w * h * 4); this.r.readRenderTargetPixels(a, 0, 0, w, h, out, undefined, 0); a.dispose(); if (!rect) { this.mesh = { out, w, h }; return out; }
    const m = this.mesh, at = (x, y) => { const i = Math.min(Math.floor(x + 1e-4), m.w - 2), j = Math.floor(y + 1e-4), fx = Math.max(x - i, 0), fy = Math.max(y - j, 0), k = (j * m.w + i) * 4, n = (((j + 1) % m.h) * m.w + i) * 4; return (m.out[k] * (1 - fx) + m.out[k + 4] * fx) * (1 - fy) + (m.out[n] * (1 - fx) + m.out[n + 4] * fx) * fy; };
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const p = crowd(Math.min(Math.max((i - 1) / (w - 3), 0), 1)), q = crowd(Math.min(Math.max((j - 1) / (h - 3), 0), 1)), e = Math.min(Math.min(p, 1 - p) * (rect[2] - rect[0]), Math.min(q, 1 - q) * (rect[3] - rect[1]) * 50), x = Math.min(e / JOIN, 1), t = x * x * (3 - 2 * x), k = (j * w + i) * 4;
      if (t < 1) out[k] = out[k] * t + (1 - t) * at(warpU((rect[0] + (rect[2] - rect[0]) * p) / L) * (m.w - 1), ((rect[1] + (rect[3] - rect[1]) * q) / (2 * Math.PI) + 0.5) * m.h); if (i === 0 || j === 0 || i === w - 1 || j === h - 1) out[k] -= 2.5;
    }
    return out;
  }
  tile(mode, size, metres) {
    if (mode === 0) CU.tFilm.value = this.tile(4, 1024, 32); // smooth water shows every step in its slope, so the film keeps more digits
    const a = this.rt(size, size, THREE.FloatType, { near: true }), b = this.rt(size, size, mode === 4 ? THREE.HalfFloatType : THREE.UnsignedByteType, { mips: true, wrapS: THREE.RepeatWrapping }); b.texture.anisotropy = Math.min(this.aniso, 4);
    this.tileH.uniforms.uMode.value = mode; this.tileH.uniforms.uSize.value.set(size, size); this.run(this.tileH, a); const u = this.tileN.uniforms; u.tH.value = a.texture; u.uSize.value.set(size, size); u.uTile.value = metres; this.run(this.tileN, b); a.dispose(); return b.texture;
  }
  dispose() { for (const m of this.old) m.dispose(); this.quad.geometry.dispose(); }
}
