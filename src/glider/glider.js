// The glider and its pilot. Nose toward -Z, right wing toward +X, about 10.5 m span, origin at the centre of mass.
// frame.js cuts wood, brass and wire; cloth.js the canvas; pilot.js the body; trail.js the scarf; shaders.js paints and bends it all.
import * as THREE from 'three';
import { U, SUN_DIR, steps } from '../core/shared.js';
import { LIGHT_UNIFORMS } from '../env/lighting.js';
import { V, clamp, mix, smooth, rng } from './kit.js';
import { wing } from './shape.js';
import { buildFrame } from './frame.js';
import { buildCloth } from './cloth.js';
import { buildPilot } from './pilot.js';
import { Scarf } from './trail.js';
import { BODY_VERT, BODY_FRAG, CLOTH_VERT, CLOTH_FRAG, WIRE_VERT, WIRE_FRAG, ROD_VERT, ROD_FRAG, SHADOW_VERT, SHADOW_FRAG } from './shaders.js';

// Bars and wires are drawn after the mist (order 20 to 22 in src/fx), which would otherwise paint over what is too thin to write its depth.
// Drawn size, in pixels per metre, above which each level is used; below the last it is the chase mesh (a span of up to 700 pixels).
const CLOSE = 95, AFAR = 68, G = 9.81, AFTER_MIST = 22.5, rest = () => new Promise(r => setTimeout(r));
class Spring { constructor(w, z) { this.w = w; this.z = z; this.x = this.v = 0; } to(t, h) { this.v += ((t - this.x) * this.w * this.w - 2 * this.z * this.w * this.v) * h; this.x += this.v * h; return this.x; } zero(x = 0) { this.x = x; this.v = 0; } }

function wireGeometry(wires) {
  const P = [], B = [], W = [], Gp = [], I = [], lay = n => { for (const w of wires) { const o = P.length / 3; for (let i = 0; i <= n; i++) for (const s of [-1, 1]) { P.push(w.a.x, w.a.y, w.a.z); B.push(w.b.x, w.b.y, w.b.z); W.push(i / n, s, w.r, w.sag); Gp.push(w.ga, w.gb, w.thread || 0); } for (let i = 0; i < n; i++) { const a = o + i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } } }; lay(14); const fine = I.length; lay(3);
  const g = new THREE.BufferGeometry(), a = (k, d, s) => g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(d), s)); a('position', P, 3); a('aB', B, 3); a('aW', W, 4); a('aG', Gp, 3); g.setIndex(I); g.userData = { close: [0, fine], afar: [0, fine], chase: [fine, I.length - fine] }; return g;
}

function rodGeometry(rods) {
  const P = [], T = [], R = [], O = [], I = []; for (const b of rods) { const o = P.length / 3; for (const q of b.o) for (const s of [-1, 1]) { P.push(q.p.x, q.p.y, q.p.z); T.push(q.t.x, q.t.y, q.t.z); R.push(s, q.r, b.rig, b.seed); O.push(b.ao, b.mat ? 1 : 0); } for (let i = 0; i < b.o.length - 1; i++) { const a = o + i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
  const g = new THREE.BufferGeometry(), a = (k, d, s) => g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(d), s)); a('position', P, 3); a('aT', T, 3); a('aR', R, 4); a('aO', O, 2); g.setIndex(I); g.userData = { close: [0, 0], afar: [0, 0], chase: [0, I.length] }; return g;
}

// A private shadow map: the whole craft seen from the sun, in glider space. This is what puts the pilot, mast and spars onto the cloth.
// Two sizes: a fine one with the full craft, and one with a quarter of the texels and the light mesh for the chase camera.
class Shade {
  constructor(renderer, body, cloth, rig, small) {
    this.r = renderer; this.cam = new THREE.OrthographicCamera(); this.cam.matrixAutoUpdate = false; this.level = -1;
    const part = (g0, [from, count]) => { const g = new THREE.BufferGeometry(); for (const k in g0.attributes) if (k !== 'uv') g.setAttribute(k, g0.attributes[k]); g.setIndex(new THREE.BufferAttribute(g0.index.array.slice(from, from + count), 1)); return g; };
    const mat = [false, true].map(c => new THREE.ShaderMaterial({ side: THREE.DoubleSide, colorWrite: false, uniforms: rig, vertexShader: SHADOW_VERT, fragmentShader: SHADOW_FRAG, defines: c ? { CLOTH: 1 } : {} }));
    this.maps = []; this.make = (i, body) => { // 1: the map for the chase camera, there from the start. 0: the fine one, made with the full craft when a camera first comes close
      const w = small || i ? 1024 : 2048, depth = new THREE.DepthTexture(w, w / 2, THREE.UnsignedIntType); depth.compareFunction = THREE.LessEqualCompare; depth.minFilter = depth.magFilter = THREE.LinearFilter;
      const scene = new THREE.Scene(), add = (g, m) => { const q = new THREE.Mesh(g, m); q.frustumCulled = false; scene.add(q); }; scene.matrixWorldAutoUpdate = false;
      add(part(body, i ? body.userData.chaseCasters : [0, body.userData.casters]), mat[0]); add(part(cloth, i ? cloth.userData.chase : cloth.userData.close), mat[1]);
      return this.maps[i] = { scene, depth, rt: new THREE.WebGLRenderTarget(w, w / 2, { depthTexture: depth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }) };
    }; this.make(1, body);
    this.uniforms = { tShade: { value: this.maps[1].depth }, uShadeM: { value: new THREE.Matrix4() }, uShadeR: { value: 10 } };
    this.hull = [[5.35, 1.6, 0.3], [5.35, 1.3, 0.3], [3.2, 1.45, -1.5], [3.2, 1.0, 1.45], [4.8, 1.55, 1.1], [1.5, 0.6, 3.55], [1.5, 0.1, 3.55], [0.4, -0.2, 3.5]].flatMap(([x, y, z]) => [V(x, y, z), V(-x, y, z)]).concat(V(0, 0.45, -2.65), V(0, 1.85, -0.6), V(0, -0.7, -0.9), V(0, -0.4, 0.9), V(0, 1.0, 3.0));
    this.X = V(); this.Y = V(); this.m = new THREE.Matrix4(); this.bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  }
  render(sun, rise, level) {
    const { X, Y, cam } = this; X.set(1, 0, 0); if (Math.abs(sun.x) > 0.93) X.set(0, 0, 1); X.addScaledVector(sun, -X.dot(sun)).normalize(); Y.crossVectors(sun, X);
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9, e = 1e9, f = -1e9; for (const p of this.hull) { const y = p.y + (Math.abs(p.x) / 5) ** 2 * rise, x = p.x * X.x + y * X.y + p.z * X.z, q = p.x * Y.x + y * Y.y + p.z * Y.z, z = p.x * sun.x + y * sun.y + p.z * sun.z; a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, q); d = Math.max(d, q); e = Math.min(e, z); f = Math.max(f, z); }
    const g = 0.14; cam.left = a - g; cam.right = b + g; cam.bottom = c - g; cam.top = d + g; cam.near = 0; cam.far = f - e + 2 * g + 0.4; cam.updateProjectionMatrix();
    cam.matrixWorld.makeBasis(X, Y, sun).setPosition(sun.x * (f + g + 0.2), sun.y * (f + g + 0.2), sun.z * (f + g + 0.2)); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); cam.matrixWorldAutoUpdate = false;
    this.uniforms.uShadeR.value = cam.far; this.uniforms.uShadeM.value.copy(this.bias).multiply(this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const r = this.r, old = r.getRenderTarget(), map = this.maps[level]; this.level = level; this.uniforms.tShade.value = map.depth; r.setRenderTarget(map.rt); r.clear(false, true, false); r.render(map.scene, cam); r.setRenderTarget(old);
  }
}

export async function buildGlider(ctx) {
  const small = buildPilot(2.2); await rest(); // fine enough for shoulders, arms and legs from the chase camera
  const { kit: lite, wires } = buildFrame(true); lite.add(small); await rest(); // the wires are the same list in both builds
  const body = lite.alone(), cloth = buildCloth(), rig = { uWing: { value: new THREE.Vector4() }, uTail: { value: new THREE.Vector4() }, uBody: { value: new THREE.Vector4() }, uAir: { value: new THREE.Vector4(1, 0.3, 0, 0) }, uTip: { value: new THREE.Vector4() } };
  const shade = new Shade(ctx.renderer, body, cloth, rig, ctx.quality === 'low'), wet = { uWet: { value: new THREE.Vector4(0.35, 0, 0, 0) } }, rot = { uRot: { value: new THREE.Matrix3() } };
  const rand = rng(71), pa = [], pb = []; for (let i = 0; i < 8; i++) { const s = i % 2 ? 1 : -1, p = wing(s, 0.7 + rand() * 6.8, 0.22 + rand() * 0.62); pa.push(new THREE.Vector4(p.x, p.z, 0.08 + rand() * 0.13, 0.07 + rand() * 0.10)); pb.push(new THREE.Vector4((rand() - 0.5) * 0.9, rand(), 0, 0)); }
  const base = { ...LIGHT_UNIFORMS, ...rig, ...shade.uniforms, ...wet, ...rot }, object = new THREE.Group(), all = [], at = V();
  // Which stretch of the index lists to draw, by how large the craft stands on the screen. No geometry changes hands, so nothing uploads in the air.
  const seen = (cam, p) => cam.projectionMatrix.elements[5] * U.uRes.value.y * 0.5 / Math.max(p.distanceTo(cam.position), 0.5);
  const pick = (r, s, cam, g) => { const p = seen(cam, at.setFromMatrixPosition(object.matrixWorld)), u = g.userData; if (p > AFAR) grow(); g.setDrawRange(...((p > CLOSE ? u.close : p > AFAR ? u.afar : u.chase) || u.chase)); };
  const add = (g, m, order = 0) => { const q = new THREE.Mesh(g, m); g.boundingSphere = new THREE.Sphere(V(0, 0.4, 0.4), 6.8); q.renderOrder = order; q.onBeforeRender = pick; object.add(q); all.push(q); return q; };
  const hull = add(body, new THREE.ShaderMaterial({ uniforms: base, vertexShader: BODY_VERT, fragmentShader: BODY_FRAG }));
  add(cloth, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...base, uPatch: { value: pa }, uPatchB: { value: pb } }, vertexShader: CLOTH_VERT, fragmentShader: CLOTH_FRAG }));
  add(wireGeometry(wires), new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, premultipliedAlpha: true, uniforms: { ...LIGHT_UNIFORMS, ...rig, uRes: U.uRes }, vertexShader: WIRE_VERT, fragmentShader: WIRE_FRAG }), AFTER_MIST);
  // Bars: soft-edged strips that also write their depth, by which clouds and mist know that something is there.
  add(rodGeometry(lite.rods), new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, premultipliedAlpha: true, uniforms: { ...base, uRes: U.uRes }, vertexShader: ROD_VERT, fragmentShader: ROD_FRAG }), AFTER_MIST);
  const scarf = new Scarf({ ...rig, ...shade.uniforms }); scarf.mesh.geometry.boundingSphere = new THREE.Sphere(V(0, 0.4, 0.4), 6.8); scarf.mesh.onBeforeRender = pick; object.add(scarf.mesh);
  // The full craft for close cameras is most of the glider's building time and memory, and play never needs it: it comes on at a span of about 700 pixels, and the closest the chase camera gets is 350. So it is built the first time a camera comes that close, in one go; from then on all is as if it had always been there.
  let full = false; const grow = () => { if (full) return; full = true; const { kit } = buildFrame(); kit.add(buildPilot(), kit.near); kit.add(small, kit.far); const g = kit.geometry(lite); g.boundingSphere = body.boundingSphere; hull.geometry = g; shade.make(0, g).scene.add(scarf.caster); };

  // State that lags the flight: springs for wings, surfaces, body and head.
  // The wings swing about once a second and take two or three swings to come to rest, the outer half later than the inner: that is what makes them look long and heavy.
  const S = { l: new Spring(6.4, 0.34), r: new Spring(6.7, 0.34), tl: new Spring(5.0, 0.30), tr: new Spring(5.2, 0.30), hx: new Spring(11, 0.8), hy: new Spring(10, 0.8), lean: new Spring(4.2, 0.72), pull: new Spring(4.2, 0.75), turn: new Spring(4.5, 0.85), nod: new Spring(4.5, 0.85), load: new Spring(9, 0.8), rate: new Spring(12, 0.8) };
  const q0 = new THREE.Quaternion(), dq = new THREE.Quaternion(), inv = new THREE.Quaternion(), om = V(), sun = V(), d = V(), one = V(1, 1, 1), M = new THREE.Matrix4(); let last = Infinity, phase = 0, t = 0, tick = 0;
  const reset = f => { q0.copy(f.quat); for (const k of ['l', 'r', 'tl', 'tr']) S[k].zero(0.14); for (const k of ['hx', 'hy', 'lean', 'pull', 'turn', 'nod', 'rate']) S[k].zero(); S.load.zero(1); phase = 0; t = 0; tick = 0; scarf.reset(); };
  const api = {
    object,
    update(dt, f) {
      if (ctx.time <= last) reset(f); // time only runs backwards when the game starts over
      last = ctx.time; const inp = ctx.input.state, ix = inp.x || 0, iy = inp.y || 0, speed = f.speed; // || 0 also turns a not-a-number stick into none, which would otherwise stay in the springs
      // Turning rates in glider axes, from the change of attitude.
      inv.copy(q0).invert(); dq.multiplyQuaternions(inv, f.quat); q0.copy(f.quat); const sg = dq.w < 0 ? -2 : 2; om.set(dq.x, dq.y, dq.z).multiplyScalar(sg / Math.max(dt, 1e-4)); if (om.length() > 8) om.setLength(8);
      const load = clamp(Math.max(f.load || 1, 1 + (om.x * speed) / G * 0.6), -2, 9), k = speed / 62, calm = ctx.settings?.reducedShake ? 0.25 : 1, slack = smooth(50, 39, speed), rough = ((f.buffet || 0) + 0.6 * slack) * calm, n = steps(dt), h = dt / n;
      inv.copy(f.quat).invert(); let look = 0, up = 0; const sp = ctx.creature?.spine?.data;
      if (sp) { d.set(sp[96] - f.pos.x, sp[97] - f.pos.y, sp[98] - f.pos.z); const far = d.length(), w = smooth(-60, 60, sp[97]) * smooth(1500, 500, far); d.applyQuaternion(inv).normalize(); const front = smooth(-0.75, 0.0, -d.z); look = Math.atan2(-d.x, -d.z) * w * front; up = Math.asin(clamp(d.y, -1, 1)) * w * front; }
      for (let i = 0; i < n; i++) {
        t += h; phase += h * (9 + 11 * k) * (0.5 + 0.5 * calm); const gust = Math.sin(t * 2.3) * 0.5 + Math.sin(t * 4.7 + 1) * 0.35 + Math.sin(t * 7.9 + 2) * 0.15, gu2 = Math.sin(t * 2.7 + 4) * 0.5 + Math.sin(t * 5.3 + 2) * 0.35 + Math.sin(t * 8.3) * 0.15, b = 0.020 * k * calm + 0.07 * rough;
        S.load.to(load, h); const p = S.rate.to(om.z, h), hx = S.hx.to(clamp(ix, -1, 1), h), hy = S.hy.to(clamp(iy, -1, 1), h), lift = 0.62 * Math.tanh(S.load.x * 0.22) - 0.05 * slack;
        // In a roll the wing that rises is bent down by its own weight and the air, the one that sinks is bent up; the outer half more, and later.
        S.l.to(lift + p * 0.045 + gust * b, h); S.r.to(lift - p * 0.045 + gu2 * b, h); S.tl.to(lift + p * 0.10 + gust * b * 1.4, h); S.tr.to(lift - p * 0.10 + gu2 * b * 1.4, h);
        S.lean.to(clamp(hx * 0.8 - p * 0.18, -1, 1), h); S.pull.to(clamp(hy + om.x * 0.25, -1, 1), h);
        S.turn.to(clamp(mix(-hx * 0.55, look, Math.min(1, Math.abs(look) * 1.5)) + 0.10 * Math.sin(t * 0.37) * Math.sin(t * 0.91), -1.15, 1.15), h); S.nod.to(clamp(-0.05 + hy * 0.12 + up * 0.7, -0.35, 0.5), h);
      }
      const u = rig, shake = Math.sin(phase * 1.31) * 0.005 * k * calm; u.uWing.value.set(clamp(S.l.x, -0.4, 1.0), clamp(S.r.x, -0.4, 1.0), -S.hx.x * 0.15 + S.hy.x * -0.02 + shake, S.hx.x * 0.15 - S.hy.x * 0.02 - shake);
      u.uTip.value.set(clamp(S.tl.x - S.l.x, -0.4, 0.4), clamp(S.tr.x - S.r.x, -0.4, 0.4), 0, 0);
      u.uTail.value.set(-0.25 * S.hy.x + om.x * 0.03 + 0.04 + shake, -0.24 * S.hx.x + om.z * 0.02, 0, 0); u.uBody.value.set(S.lean.x, S.pull.x, S.turn.x, S.nod.x); u.uAir.value.set(clamp(0.55 + 0.45 * S.load.x, -0.6, 2.4), clamp((0.14 + 0.24 * k * k) * (0.4 + 0.6 * calm) + rough * 0.9, 0, 1.6), phase, Math.sin(t * 1.9) - 7 * smooth(1.2, 5, S.load.x)); // a hard pull presses the pilot down into the sling
      wet.uWet.value.x = 0.38; rot.uRot.value.setFromMatrix4(M.makeRotationFromQuaternion(f.quat)); scarf.update(dt, f.quat, f.vel, speed);
      const level = seen(ctx.camera, f.pos) > AFAR ? 0 : 1; // the camera has already moved this frame
      if (!level) grow();
      if (tick++ % (level ? 3 : 2) === 0 || level !== shade.level) shade.render(sun.copy(SUN_DIR).applyQuaternion(inv), Math.max(S.l.x, S.r.x), level);
    },
  };
  const count = k => [...new Set(all.map(q => q.geometry)), scarf.mesh.geometry].reduce((n, g) => n + (g.userData[k] || [0, 0])[1] / 3, 0); api.stats = { get triangles() { return count('close'); }, get afar() { return count('afar'); }, get chase() { return count('chase'); } }; // close and afar leave the body out until the full craft is built
  ctx.renderer.compile?.(shade.maps[1].scene, shade.cam); // its programs side by side, not one by one
  shade.render(SUN_DIR, 0.14, 1); // the chase map is made now, not in the air
  api.debug = { S, rig, grow, get full() { return full; } }; return api;
}
