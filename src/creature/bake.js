// Paints every map the creature needs on the graphics card during build(): the relief of the whole hide at 0.1 to 0.3 m
// per texel, the folds its bends press into it, close windows round the eyes, repeating skin, water and moss, and the fin membranes.
import * as THREE from 'three';
import { GLSL_NOISE } from '../core/shared.js';
import { GLSL_SHAPE, GLSL_WARP, GLSL_FINE, MARK_VERT, MARK_FRAG, marks, shapeUniforms, warpU, crowd, L } from './shape.js';
import { CU, TILE_HIDE, TILE_WATER, TILE_MOSS } from './common.js';

const JOIN = 9; // metres over which a close window turns into the body maps

const VERT = 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }', SOLID = GLSL_SHAPE.split('// Cone field')[0];
// How a map keeps a slope (the sideways parts of the normal) and a height against its surroundings (finest near nothing, so that hairlines and deep grooves both fit).
const PACK = /* glsl */`
float hold(float h) { return 0.5 + 0.5 * h / (0.20 + abs(h)); }
vec2 lean(vec2 g) { return 0.5 + 0.5 * g / sqrt(1.0 + dot(g, g)); }
float speck(vec2 p, float s) { return shHash(p + s) - 0.5; } // half a step of noise, so that slow slopes do not turn into terraces`;
export class Baker {
  constructor(renderer) {
    this.r = renderer; this.scene = new THREE.Scene(); this.cam = new THREE.Camera(); this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.scene.add(this.quad); this.old = []; this.aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    renderer.extensions.get('EXT_color_buffer_float'); this.fineBy = CU.quality !== 'low' && renderer.capabilities.maxTextureSize >= 8192 ? 2 : 1;
    const mat = (uniforms, fragmentShader, extra = {}) => { const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, ...extra }); this.old.push(m); return m; };
    const shape = shapeUniforms(); this.body = mat({ ...shape, uSize: { value: new THREE.Vector2() }, uRect: { value: new THREE.Vector4() }, uMode: { value: 0 } }, GLSL_SHAPE + /* glsl */`
      layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2; uniform vec2 uSize; uniform vec4 uRect; uniform int uMode;
      void main() {
        float cell = 1.0; vec2 q = uMode == 1 ? (gl_FragCoord.xy - 0.5) / vec2(uSize.x - 1.0, uSize.y) : gl_FragCoord.xy / uSize; vec2 at; float fw;
        if (uMode == 3) { vec2 c = 2.0 * clamp((gl_FragCoord.xy - 1.5) / (uSize - 3.0), 0.0, 1.0) - 1.0; q = 0.5 + 0.5 * c * (0.42 + 0.58 * c * c); cell = 0.42 + 1.74 * max(c.x * c.x, c.y * c.y); } // the outer ring of a window is its skirt
        if (uMode >= 2) { at = mix(uRect.xy, uRect.zw, q); fw = (uRect.z - uRect.x) / uSize.x * cell; }
        else { at = vec2(LEN * shUnwarpU(q.x), q.y * 6.28318531 - 3.14159265); fw = uMode == 1 ? 1.5 : 0.4; }
        vec4 m, e; float R = body(at, fw, m, e); o0 = vec4(R, section(at.x, at.y), 0.0, 1.0); o1 = m; o2 = e;
      }`);
    this.norm = mat({ tH: { value: null }, uSize: { value: new THREE.Vector2() }, uRect: { value: new THREE.Vector4() }, uMode: { value: 0 } }, SOLID.replace('uniform sampler2D tProf, tCol;', 'uniform sampler2D tProf, tCol, tH;') + /* glsl */`
      layout(location = 0) out vec4 o0; uniform vec2 uSize; uniform vec4 uRect; uniform int uMode;
      float A(float i) { float q = (i + 0.5) / uSize.x; return uMode == 2 ? mix(uRect.x, uRect.z, q) : LEN * shUnwarpU(clamp(q, 0.0, 1.0)); }
      vec2 H(ivec2 p) { ivec2 s = ivec2(uSize); p.x = clamp(p.x, 0, s.x - 1); p.y = uMode == 2 ? clamp(p.y, 0, s.y - 1) : (p.y + s.y) % s.y; return texelFetch(tH, p, 0).xy; }
      void main() {
        ivec2 p = ivec2(gl_FragCoord.xy); vec2 c = H(p); float dth = (uMode == 2 ? uRect.w - uRect.y : 6.28318531) / uSize.y, a0 = A(float(p.x - 1)), a1 = A(float(p.x + 1)), R = max(c.x, 0.05);
        float ga = (H(p + ivec2(1, 0)).x - H(p - ivec2(1, 0)).x) / max(a1 - a0, 1e-4), gt = (H(p + ivec2(0, 1)).x - H(p - ivec2(0, 1)).x) / (2.0 * dth * R);
        if (p.x == 0) ga = 30.0; float ao = 0.0, w = 0.0, sx = max(a1 - a0, 1e-4) * 0.5, sy = dth * R;
        for (int k = 0; k < 3; k++) { float r = k == 0 ? 1.3 : k == 1 ? 4.0 : 11.0; for (int i = 0; i < 8; i++) { float t = (float(i) + 0.4 * float(k)) * 0.785398; vec2 d = vec2(cos(t), sin(t)) * r; vec2 h = H(p + ivec2(round(d.x / sx), round(d.y / sy)));
          float up = (h.x - c.x) - (h.y - c.y); ao += clamp(up / r - 0.04, 0.0, 1.0) ; w += 1.0; } }
        o0 = vec4(clamp(vec2(ga, -gt), -30.0, 30.0), c.x - c.y, exp(-3.4 * ao / w));
      }`);
    // Everything finer, on twice as many texels; the marks are stamped on top of it.
    const at = { ...shape, tN: { value: null }, tF: { value: null }, tM: { value: null }, tE: { value: null }, uSize: { value: new THREE.Vector2() }, uRect: { value: new THREE.Vector4() }, uWin: { value: 0 } }, WHERE = /* glsl */`
      layout(location = 0) out vec4 o0; uniform sampler2D tN, tF, tM, tE; uniform vec2 uSize; uniform vec4 uRect; uniform float uWin;
      float A(float x) { float q = x / uSize.x; return uWin > 0.5 ? mix(uRect.x, uRect.z, q) : LEN * shUnwarpU(clamp(q, 0.0, 1.0)); }
      float TH(float y) { float q = y / uSize.y; return uWin > 0.5 ? mix(uRect.y, uRect.w, q) : q * 6.28318531 - 3.14159265; }
      vec4 F(ivec2 p) { ivec2 s = ivec2(uSize); p.x = clamp(p.x, 0, s.x - 1); p.y = uWin > 0.5 ? clamp(p.y, 0, s.y - 1) : (p.y + s.y) % s.y; return texelFetch(tF, p, 0); }`;
    this.at = at; this.fine = mat(at, SOLID + GLSL_FINE + WHERE + /* glsl */`
      void main() { vec2 q = gl_FragCoord.xy / uSize; float a = A(gl_FragCoord.x), th = TH(gl_FragCoord.y); o0 = vec4(fine(a, th, max(section(a, th) + textureLod(tN, q, 0.0).z, 0.05), A(gl_FragCoord.x + 1.0) - a, texture(tM, q), texture(tE, q)), 0.0, 0.0); }`);
    const stamp = { uSize: at.uSize, uRect: at.uRect, uWin: at.uWin }; this.mark = mat(stamp, MARK_FRAG, { vertexShader: MARK_VERT, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide });
    // One map out of both. xy: slope along and round the body, z: height against its surroundings (creases below a half, crests above), w: pigment lost, by scars and by wear on the crests.
    const RINGS = /* glsl */`
      float level(ivec2 p, float sx, float sy, float r) { float m = 0.0; for (int i = 0; i < 8; i++) { float t = float(i) * 0.785398 + r; m += F(p + ivec2(round(cos(t) * r / sx), round(sin(t) * r / sy))).x; } return m * 0.125; }`;
    this.unite = mat(at, SOLID + PACK + WHERE + RINGS + /* glsl */`
      void main() {
        ivec2 p = ivec2(gl_FragCoord.xy); vec2 q = gl_FragCoord.xy / uSize; vec4 n = textureLod(tN, q, 0.0), c = F(p); float a = A(gl_FragCoord.x), th = TH(gl_FragCoord.y), R = max(section(a, th) + n.z, 0.05), da = max(A(gl_FragCoord.x + 1.0) - A(gl_FragCoord.x - 1.0), 1e-4), dt = 2.0 * (TH(1.0) - TH(0.0)) * R;
        vec2 g = n.xy + vec2((F(p + ivec2(1, 0)).x - F(p - ivec2(1, 0)).x) / da, (F(p - ivec2(0, 1)).x - F(p + ivec2(0, 1)).x) / dt);
        float rel = c.x - 0.5 * (level(p, da * 0.5, dt * 0.5, 0.9) + level(p, da * 0.5, dt * 0.5, 2.5)) + 0.55 * (n.z - textureLod(tN, q, 3.0).z), worn = smoothstep(0.015, 0.17, rel) * smoothstep(0.30, 0.75, shNoise(vec2(a, th * R) * vec2(0.9, 0.35)) * 0.6 + shNoise(vec2(a, th * R) * vec2(0.13, 0.09)) * 0.5);
        o0 = vec4(lean(g), hold(rel), clamp(c.y + 0.15 * worn, 0.0, 1.0)) + vec4(speck(gl_FragCoord.xy, 0.0), speck(gl_FragCoord.xy, 7.0), speck(gl_FragCoord.xy, 19.0), speck(gl_FragCoord.xy, 31.0)) / 255.0;
      }`);
    this.fold = mat(at, SOLID + PACK + WHERE + RINGS + /* glsl */`
      void main() { ivec2 p = ivec2(gl_FragCoord.xy); float a = A(gl_FragCoord.x), th = TH(gl_FragCoord.y), R = max(section(a, th), 0.5), da = A(gl_FragCoord.x + 1.0) - A(gl_FragCoord.x - 1.0), dt = 2.0 * (TH(1.0) - TH(0.0)) * R, h = F(p).x, rel = h - level(p, da * 0.5, dt * 0.5, 3.2);
        o0 = vec4(lean(vec2((F(p + ivec2(1, 0)).x - F(p - ivec2(1, 0)).x) / da, (F(p - ivec2(0, 1)).x - F(p + ivec2(0, 1)).x) / dt)), hold(rel), 1.0) + vec4(speck(gl_FragCoord.xy, 0.0), speck(gl_FragCoord.xy, 7.0), 0.0, 0.0) / 255.0; }`);
    // The painted masks, kept without the heavy height map they were made with. The last channel becomes the shade of the large hollows.
    this.keep = mat(at, 'layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; uniform sampler2D tN, tM, tE; void main() { ivec2 p = ivec2(gl_FragCoord.xy); o0 = texelFetch(tM, p, 0); o1 = vec4(texelFetch(tE, p, 0).xyz, texelFetch(tN, p, 0).w); }');
    // Hands a close window over to the body maps toward its edge, so that both say exactly the same where they meet.
    this.join = mat({ a0: { value: null }, a1: { value: null }, a2: { value: null }, b0: { value: null }, b1: { value: null }, b2: { value: null }, uSize: { value: new THREE.Vector2() }, uRect: { value: new THREE.Vector4() } }, GLSL_WARP + /* glsl */`
      layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2; uniform sampler2D a0, a1, a2, b0, b1, b2; uniform vec2 uSize; uniform vec4 uRect;
      void main() {
        vec2 q = gl_FragCoord.xy / uSize, at = mix(uRect.xy, uRect.zw, q), uv = vec2(shWarpU(at.x / ${L.toFixed(1)}), at.y / 6.28318531 + 0.5), e = min(q, 1.0 - q) * vec2(uRect.z - uRect.x, (uRect.w - uRect.y) * 50.0); ivec2 p = ivec2(gl_FragCoord.xy);
        float k = smoothstep(1.0, ${JOIN.toFixed(1)}, min(e.x, e.y)); o0 = mix(textureLod(b0, uv, 0.0), texelFetch(a0, p, 0), k); o1 = mix(textureLod(b1, uv, 0.0), texelFetch(a1, p, 0), k); o2 = mix(textureLod(b2, uv, 0.0), texelFetch(a2, p, 0), k);
      }`);
    this.tileH = mat({ uMode: { value: 0 }, uSize: { value: new THREE.Vector2() }, uTile: { value: 1 } }, GLSL_NOISE + /* glsl */`
      layout(location = 0) out vec4 o0; uniform int uMode; uniform vec2 uSize; uniform float uTile;
      float h1(vec2 p, vec2 per) { return shHash(mod(p, per) + 0.5); }
      float pn(vec2 p, vec2 per) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); return mix(mix(h1(i, per), h1(i + vec2(1, 0), per), f.x), mix(h1(i + vec2(0, 1), per), h1(i + vec2(1, 1), per), f.x), f.y) * 2.0 - 1.0; }
      vec2 g2(vec2 p, vec2 per) { float t = 6.2831853 * shHash(mod(p, per) + 0.5); return vec2(cos(t), sin(t)); }
      float gn(vec2 p, vec2 per) { vec2 i = floor(p), f = fract(p), e = vec2(1, 0), s = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); return 1.4 * mix(mix(dot(g2(i, per), f), dot(g2(i + e, per), f - e), s.x), mix(dot(g2(i + e.yx, per), f - e.yx), dot(g2(i + 1.0, per), f - 1.0), s.x), s.y); } // like pn, but its bumps are nearly all of one size
      float pf(vec2 u, vec2 per) { float r = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { r += a * pn(u * per + float(i) * 13.0, per); per *= 2.0; a *= 0.5; } return r; }
      vec3 vor(vec2 p, vec2 per) { vec2 i = floor(p); float a = 9.0, b = 9.0, id = 0.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 c = i + vec2(x, y), o = c + 0.5 + 0.42 * (vec2(h1(c, per), h1(c + 71.0, per)) * 2.0 - 1.0); float d = length(p - o); if (d < a) { b = a; a = d; id = h1(c + 33.0, per); } else b = min(b, d); } return vec3(a, b - a, id); }
      void main() {
        vec2 u = gl_FragCoord.xy / uSize; float h = 0.0, k = 0.0, j = 0.0, l = 0.0;
        if (uMode == 0) { ${TILE_HIDE}
        } else if (uMode == 1) { // close skin, 5 m: pores between hairlines that run together into long narrow diamonds, on soft swells
          vec2 w = u + 0.012 * vec2(pf(u, vec2(8)), pf(u + 0.37, vec2(8))); float r0 = pn(w * vec2(34, 9), vec2(34, 9)), r1 = pn(w * vec2(80, 22) + 0.3 * r0, vec2(80, 22)); vec3 p = vor(u * 46.0 + 9.0, vec2(46)), b = vor(u * 96.0, vec2(96));
          float g0 = exp(-abs(r0) * 7.0), g1 = exp(-abs(r1) * 5.0), pore = step(0.60, p.z) * (1.0 - smoothstep(0.10, 0.30, p.x)); h = 0.010 * r0 - 0.012 * g0 + 0.004 * r1 - 0.0055 * g1 + 0.012 * pf(u, vec2(14)) - 0.014 * pore + 0.004 * step(0.8, b.z) * (1.0 - smoothstep(0.1, 0.4, b.x)); k = 0.5 + 0.5 * pf(u + 0.3, vec2(6)); j = clamp(0.8 * g0 + 0.4 * g1 + pore, 0.0, 1.0);
        } else if (uMode == 2) { ${TILE_WATER}
        } else { ${TILE_MOSS}
        }
        o0 = vec4(h, k, j, l);
      }`);
    this.tileN = mat({ tH: { value: null }, uSize: { value: new THREE.Vector2() }, uTile: { value: 1 }, uLo: { value: 0 } }, /* glsl */`
      layout(location = 0) out vec4 o0; uniform sampler2D tH; uniform vec2 uSize; uniform float uTile;
      vec4 H(ivec2 p) { ivec2 s = ivec2(uSize); return texelFetch(tH, (p + s) % s, 0); }
      void main() { ivec2 p = ivec2(gl_FragCoord.xy); vec4 c = H(p); float d = 2.0 * uTile / uSize.x; vec2 g = vec2(H(p + ivec2(1, 0)).x - H(p - ivec2(1, 0)).x, H(p + ivec2(0, 1)).x - H(p - ivec2(0, 1)).x) / d; o0 = vec4(clamp(g * 0.5, -0.5, 0.5) + 0.5, c.y, c.z); if (uTile > 23.0 && uTile < 25.0) o0 = vec4(c.y, c.z, c.w, c.x * 10.0); }`);
  }
  run(mat, rt) { this.quad.material = mat; const o = this.r.getRenderTarget(); this.r.setRenderTarget(rt); this.r.render(this.scene, this.cam); this.r.setRenderTarget(o); }
  rt(w, h, type, { count = 1, mips = false, near = false, format = THREE.RGBAFormat, wrapS = THREE.ClampToEdgeWrapping, wrapT = THREE.RepeatWrapping } = {}) {
    const f = near ? THREE.NearestFilter : THREE.LinearFilter;
    return new THREE.WebGLRenderTarget(w, h, { type, format, count, depthBuffer: false, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : f, magFilter: f, wrapS, wrapT, anisotropy: mips ? this.aniso : 1 });
  }
  // Adds a list of marks to a height map, each on its own patch.
  stamp(list, rt) {
    const g = new THREE.InstancedBufferGeometry(), n = list.length; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n;
    ['iP', 'iS', 'iT'].forEach((k, i) => { const d = new Float32Array(n * 4); for (let j = 0; j < n; j++) for (let c = 0; c < 4; c++) d[j * 4 + c] = list[j][i * 4 + c]; g.setAttribute(k, new THREE.InstancedBufferAttribute(d, 4)); });
    const own = this.quad.geometry, clear = this.r.autoClear; this.quad.geometry = g; this.r.autoClear = false; this.run(this.mark, rt); this.r.autoClear = clear; this.quad.geometry = own; g.dispose();
  }
  // The skin of the whole body, warped along its length, or of a window [a0, theta0, a1, theta1].
  // nrm: slopes, height against the surroundings, pigment lost. mask: scar tissue, moss, wound, crust. extra: lids and mouth, bone, blood, shade in the hollows. fold: like nrm, for the bends.
  hide(w, h, rect = null) {
    const wrapT = rect ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping, k = rect ? 1 : this.fineBy, W = w * k, H = h * k, U8 = THREE.UnsignedByteType, u = this.at, list = this.marks ||= marks();
    const a = this.rt(w, h, THREE.FloatType, { count: 3, near: true, wrapT }), n = this.rt(w, h, THREE.HalfFloatType, { mips: true, wrapT }); a.textures[0].format = THREE.RGFormat; for (const i of [1, 2]) { const t = a.textures[i]; t.type = U8; t.minFilter = t.magFilter = THREE.LinearFilter; }
    for (const m of [this.body, this.norm]) { m.uniforms.uSize.value.set(w, h); m.uniforms.uMode.value = rect ? 2 : 0; if (rect) m.uniforms.uRect.value.set(...rect); }
    this.run(this.body, a); this.norm.uniforms.tH.value = a.textures[0]; this.run(this.norm, n);
    u.uWin.value = rect ? 1 : 0; if (rect) u.uRect.value.set(...rect); u.tN.value = n.texture; u.tM.value = a.textures[1]; u.tE.value = a.textures[2]; u.uSize.value.set(w, h); const c = this.rt(w, h, U8, { count: 2, mips: true, wrapT }); for (const t of c.textures) t.anisotropy = Math.min(4, this.aniso); this.run(this.keep, c);
    const f = this.rt(W, H, THREE.HalfFloatType, { near: true, wrapT, format: THREE.RGFormat }), o = this.rt(W, H, U8, { mips: true, wrapT }); u.uSize.value.set(W, H); this.run(this.fine, f); this.stamp(list.skin, f); u.tF.value = f.texture; this.run(this.unite, o); f.dispose();
    const maps = { nrm: o.texture, mask: c.textures[0], extra: c.textures[1] };
    // Folds run round the body: narrow along it, long round it. A quarter of the lines round it hold them, and 16 MB stay free.
    if (!rect) { const fh = h >> 2, g = this.rt(w, fh, THREE.HalfFloatType, { near: true, wrapT, format: THREE.RGFormat }), q = this.rt(w, fh, U8, { mips: true, wrapT }); u.uSize.value.set(w, fh); this.stamp(list.folds, g); u.tF.value = g.texture; this.run(this.fold, q); g.dispose(); a.dispose(); n.dispose(); maps.fold = q.texture; return this.whole = maps; }
    const out = this.rt(w, h, U8, { count: 3, mips: true, wrapT }), v = this.join.uniforms; ['nrm', 'mask', 'extra'].forEach((k, i) => { v['a' + i].value = maps[k]; v['b' + i].value = this.whole[k]; if (i) out.textures[i].anisotropy = Math.min(4, this.aniso); }); v.uSize.value.set(w, h); v.uRect.value.set(...rect); this.run(this.join, out);
    for (const t of [a, n, c, o]) t.dispose(); return { nrm: out.textures[0], mask: out.textures[1], extra: out.textures[2], fold: this.whole.fold };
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
