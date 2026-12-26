// Page-side helpers for the checks. Loaded into the running game by worker.mjs; nothing here ships with the game.
import * as THREE from 'three';
export { THREE };
export const SH = window.SH, ctx = SH.ctx, R = ctx.renderer, gl = R.getContext(), LENGTH = 1609, FPS = 60;
export const checks = {};
export const f1 = x => Number.isFinite(x) ? (Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 1 ? x.toFixed(1) : x.toFixed(3)) : String(x);
export const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
export const pct = (a, p) => { const b = Float64Array.from(a).sort(); return b.length ? b[Math.min(b.length - 1, Math.floor(b.length * p))] : NaN; };
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ok(condition, text) collects one line; a check passes when no condition was false.
export function report() { const r = { pass: true, lines: [], pictures: [] }; r.ok = (c, text) => { if (!c) r.pass = false; r.lines.push((c ? '     ' : ' BAD ') + text); return c; }; r.note = text => r.lines.push('     ' + text); return r; }

// ---- where the time goes ----
// Milliseconds spent flying (the game's own simulation), drawing (handing work to the graphics card) and reading back (mostly waiting for it), and seconds of flight.
// What is left of a check is its own arithmetic. check.mjs --times prints it.
export const spent = { fly: 0, draw: 0, read: 0, seconds: 0 };
{ const count = (o, name, key) => { const own = o[name]; o[name] = function (...a) { const t = performance.now(); try { return own.apply(this, a); } finally { spent[key] += performance.now() - t; } }; }; count(R, 'render', 'draw'); count(gl, 'readPixels', 'read');
  const own = SH.step; SH.step = function (n = 1, dt = 1 / 60) { const t = performance.now(), d = spent.draw + spent.read; try { return own.call(this, n, dt); } finally { spent.fly += performance.now() - t - (spent.draw + spent.read - d); spent.seconds += n * dt; } }; }
export async function run(name) { const was = { ...spent }, t = performance.now(), r = await checks[name]({}), all = performance.now() - t, o = {}; for (const k in spent) o[k] = spent[k] - was[k]; o.rest = all - o.fly - o.draw - o.read; r.spent = o; return r; }

// ---- time ----
const autopilotStep = ctx.autopilot.step;
export function silent(fn) { ctx.env.render = () => {}; try { return fn(); } finally { delete ctx.env.render; } } // simulate without drawing
export function begin(auto = true) { ctx.autopilot.step = autopilotStep; silent(() => SH.goto(0)); ctx.autoplay = auto; }
export const sim = frames => silent(() => { if (frames > 0) SH.step(frames, 1 / FPS); });
export const simTo = t => sim(Math.round((t - ctx.time) * FPS));
// Hands for the player: fn(state) writes the stick every step. null gives the real autopilot back.
export function fly(fn) { ctx.autoplay = true; ctx.autopilot.step = fn ? () => fn(ctx.input.state) : autopilotStep; }
export const straight = s => { s.x = 0; s.y = 0; s.boost = false; s.tether = false; };

// ---- pictures ----
export const size = () => [ctx.U.uRes.value.x, ctx.U.uRes.value.y];
export function view(pos, look, fov = 55) { const c = ctx.camera; c.position.copy(pos); c.up.set(0, 1, 0); c.lookAt(look); c.fov = fov; c.updateProjectionMatrix(); c.updateMatrixWorld(true); ctx.U.uCamPos.value.copy(c.position); }
export function draw(n = 1) { for (let i = 0; i < n; i++) { ctx.camera.updateMatrixWorld(); ctx.U.uCamPos.value.copy(ctx.camera.position); R.info.reset(); ctx.env.render(ctx.scene, ctx.camera); } }
export function pixels(out) { const [w, h] = size(); out ||= new Uint8Array(w * h * 4); R.setRenderTarget(null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out); return out; } // rows run bottom to top
export const luma = (p, out) => { out ||= new Float32Array(p.length / 4); for (let i = 0, k = 0; i < out.length; i++, k += 4) out[i] = 0.2126 * p[k] + 0.7152 * p[k + 1] + 0.0722 * p[k + 2]; return out; };
// Paints a picture from bottom-up RGBA bytes, optionally marked by paint(context, w, h), and hands it to the node side.
export function picture(name, p, w, h, paint, scale = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), im = g.createImageData(w, h);
  for (let y = 0; y < h; y++) im.data.set(p.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255; g.putImageData(im, 0, 0); paint?.(g, w, h);
  if (scale === 1) return { name, url: c.toDataURL('image/jpeg', 0.92) };
  const d = document.createElement('canvas'); d.width = Math.round(w * scale); d.height = Math.round(h * scale); d.getContext('2d').drawImage(c, 0, 0, d.width, d.height); return { name, url: d.toDataURL('image/jpeg', 0.92) };
}

// ---- depth ----
// Draws only one thing, the creature unless told otherwise, without multisampling, and reads back: view depth in metres (FAR where nothing was drawn), radiance, not-a-number flag.
export const FAR = 30000;
export class DepthEye {
  constructor(w, h, what = ctx.creature.object) {
    this.w = w; this.h = h; this.what = what; this.data = new Float32Array(w * h * 4);
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(w, h, THREE.FloatType) });
    this.out = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    gl.getExtension('EXT_float_blend');
    this.mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { tC: { value: this.rt.texture }, tD: { value: this.rt.depthTexture }, uNF: { value: new THREE.Vector2() } },
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
      // Bit test, because isnan() may be optimised away.
      fragmentShader: `precision highp float; uniform highp sampler2D tC, tD; uniform vec2 uNF; bool bad(float x){ return (floatBitsToUint(x) & 0x7f800000u) == 0x7f800000u; }
        void main(){ ivec2 p = ivec2(gl_FragCoord.xy); float d = texelFetch(tD, p, 0).r; vec3 c = texelFetch(tC, p, 0).rgb; bool b = bad(c.r) || bad(c.g) || bad(c.b);
        gl_FragColor = vec4(d >= 1.0 ? ${FAR.toFixed(1)} : 1.0 / (1.0 / uNF.x - d * (1.0 / uNF.x - 1.0 / uNF.y)), b ? 0.0 : dot(c, vec3(0.2126, 0.7152, 0.0722)), b ? 1.0 : 0.0, 1.0); }` });
    this.scene = new THREE.Scene(); const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); q.frustumCulled = false; this.scene.add(q); this.cam = new THREE.Camera();
  }
  // Uses ctx.camera, so the creature picks its detail as it would for a player there. only: optional filter for meshes.
  // fine: draws four times at the sample positions of 4x multisampling and keeps the farthest depth, so cracks thinner than a pixel show too.
  shoot(only, read = true, fine = false) {
    const c = ctx.camera, aspect = c.aspect, hidden = []; c.aspect = this.w / this.h; c.updateProjectionMatrix(); c.updateMatrixWorld(); ctx.U.uCamPos.value.copy(c.position);
    const hide = o => { if (o.visible) { o.visible = false; hidden.push(o); } };
    for (const o of ctx.scene.children) if (o !== this.what) hide(o);
    const layers = []; if (only) this.what.traverse(o => { if (o.material && !only(o)) { layers.push([o, o.layers.mask]); o.layers.mask = 0; } });
    this.mat.uniforms.uNF.value.set(c.near, c.far);
    for (const [j, x, y] of fine ? [[0, -0.125, -0.375], [1, 0.375, -0.125], [2, -0.375, 0.125], [3, 0.125, 0.375]] : [[0, 0, 0]]) {
      if (fine) c.setViewOffset(this.w, this.h, x, y, this.w, this.h); R.setRenderTarget(this.rt); R.setClearColor(0, 0); R.clear(); R.render(ctx.scene, c);
      this.mat.blending = j ? THREE.CustomBlending : THREE.NoBlending; R.setRenderTarget(this.out); R.render(this.scene, this.cam);
    }
    if (fine) c.clearViewOffset(); for (const [o, m] of layers) o.layers.mask = m; for (const o of hidden) o.visible = true;
    if (read) gl.readPixels(0, 0, this.w, this.h, gl.RGBA, gl.FLOAT, this.data); R.setRenderTarget(null);
    const e = c.matrixWorld.elements, ty = Math.tan(c.fov * Math.PI / 360), tx = ty * c.aspect; this.m = { e: Float64Array.from(e), tx, ty }; c.aspect = aspect; c.updateProjectionMatrix(); return this.data;
  }
  // World-space ray through a pixel centre, scaled so that view depth is its parameter.
  ray(x, y, out) { const { e, tx, ty } = this.m, a = ((x + 0.5) / this.w * 2 - 1) * tx, b = ((y + 0.5) / this.h * 2 - 1) * ty; return out.set(e[0] * a + e[4] * b - e[8], e[1] * a + e[5] * b - e[9], e[2] * a + e[6] * b - e[10]); }
  eye(out) { const e = this.m.e; return out.set(e[12], e[13], e[14]); }
  // World point to pixel; returns [x, y, depth].
  pixel(p) { const { e, tx, ty } = this.m, x = p.x - e[12], y = p.y - e[13], z = p.z - e[14], d = -(x * e[8] + y * e[9] + z * e[10]); return [((x * e[0] + y * e[1] + z * e[2]) / d / tx + 1) / 2 * this.w, ((x * e[4] + y * e[5] + z * e[6]) / d / ty + 1) / 2 * this.h, d]; }
  // Marks thin spots on the graphics card: far spots or slits up to 4 pixels wide (opening of depth over 5 x 5) and lone bright pixels (over 3 x 3).
  // Returns [depth, depth round it if a far spot or else 0, bright spot, not-a-number] per pixel for the picture shoot() took last.
  spots() {
    const mk = () => new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    if (!this.low) {
      this.low = mk(); this.mark = mk(); const pass = (main, tex) => { const m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tA: { value: this.out.texture }, tB: { value: tex } }, vertexShader: this.mat.vertexShader, fragmentShader: `precision highp float; uniform highp sampler2D tA, tB; vec4 at(sampler2D t, ivec2 p){ return texelFetch(t, clamp(p, ivec2(0), ivec2(${this.w - 1}, ${this.h - 1})), 0); } void main(){ ivec2 p = ivec2(gl_FragCoord.xy); ${main} }` }), o = new THREE.Mesh(this.scene.children[0].geometry, m), sc = new THREE.Scene(); o.frustumCulled = false; sc.add(o); return sc; };
      const loop = body => `for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { ${body} }`;
      this.erode = pass(`vec2 v = vec2(1e9); ${loop('vec2 q = at(tA, p + ivec2(x, y)).rg; v.x = min(v.x, q.x); if (abs(x) < 2 && abs(y) < 2) v.y = min(v.y, q.y);')} gl_FragColor = vec4(v, 0.0, 1.0);`, null);
      this.dilate = pass(`vec2 v = vec2(-1.0); ${loop('vec2 q = at(tB, p + ivec2(x, y)).rg; v.x = max(v.x, q.x); if (abs(x) < 2 && abs(y) < 2) v.y = max(v.y, q.y);')} vec4 a = at(tA, p); gl_FragColor = vec4(a.r, a.r - v.x > 2.0 + v.x * 0.01 ? v.x : 0.0, a.g > 12.0 && a.g > 10.0 * v.y ? 1.0 : 0.0, a.b);`, this.low.texture);
    }
    for (const [sc, t] of [[this.erode, this.low], [this.dilate, this.mark]]) { R.setRenderTarget(t); R.render(sc, this.cam); } gl.readPixels(0, 0, this.w, this.h, gl.RGBA, gl.FLOAT, this.data); R.setRenderTarget(null); return this.data;
  }
  dispose() { for (const t of [this.rt, this.out, this.low, this.mark]) t?.dispose(); this.mat.dispose(); }
}
// Cameras round the body: beside the skin at (s, theta), looking along it. Skips places inside another part of the body.
export function around(s, theta, dist, along = 0, fov = 50, aim = 0.02) {
  const a = ctx.creature.surface(s, theta), b = ctx.creature.surface(clamp(s + aim, 0, 1), theta), pos = a.point.clone().addScaledVector(a.normal, dist).addScaledVector(a.tangent, along);
  if (ctx.creature.project(pos).distance < Math.min(4, dist * 0.5)) return null; view(pos, b.point, fov); return { s, theta, dist, fov, t: ctx.time, pos };
}
// Largest cross-section radius at s, from the public surface().
export function girth(s) { const c = ctx.creature.spine.frame(s).pos; let r = 0; for (let k = 0; k < 12; k++) r = Math.max(r, ctx.creature.surface(s, k / 12 * Math.PI * 2 - Math.PI).point.distanceTo(c)); return r; }
