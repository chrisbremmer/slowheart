// Close to the eye: drops that rush past, torn wisps that show speed over the clouds, and a few drops on the lens after a soaking.
import * as THREE from 'three';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { SPINE_N } from '../core/shared.js';
import { GLSL_WATER, BODY, FRONT, PREMUL } from './light.js';
const clamp = (x, a, b) => Math.min(Math.max(x, a), b), smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

// Both kinds sit still in the air (or fall) in a box that repeats round the camera, so flying past them is what moves them.
const VERT = '#define BALLS 4\n' + GLSL_LIGHT + GLSL_WATER + /* glsl */`
attribute vec4 iA; attribute vec2 iB; uniform vec3 uCamVel; uniform vec4 uNear; uniform vec2 uRes; varying vec3 vQ; varying vec4 vCol;
void main() {
  bool wisp = iB.x > 0.5; float B = wisp ? 230.0 : 46.0; vec3 vel = wisp ? vec3(1.6, 0.4, -0.9) : vec3(1.0, -7.0 - 5.0 * iA.w, -0.5); vec3 p = mod(iA.xyz * B + vel * uTime - uCamPos, B) - 0.5 * B; float d = length(p); p += uCamPos;
  float amt = wisp ? uNear.y * smoothstep(B * 0.5, B * 0.30, d) * smoothstep(14.0, 45.0, d) * smoothstep(uNear.w + 55.0, uNear.w + 5.0, p.y) * smoothstep(uNear.w - 40.0, uNear.w - 5.0, p.y) : uNear.x * smoothstep(B * 0.5, B * 0.3, d) * smoothstep(1.8, 6.0, d) * step(iB.y, uNear.x);
  if (amt < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 view = (uCamPos - p) / d, rel = vel - uCamVel, ax = rel - view * dot(rel, view); float sp = length(ax); ax = sp > 0.1 ? ax / sp : normalize(cross(view, vec3(0.3, 1.0, 0.2))); vec3 side = cross(ax, view);
  float w = wisp ? 0.8 + 2.4 * iA.w : 0.0025 + 0.0055 * iA.w * iA.w, wide = max(w, d * 1.2 / (uRes.y * projectionMatrix[1][1])), len = wisp ? 9.0 + 16.0 * iB.y : max(sp * 0.010, wide); Lit l = lightWater(p, wisp ? 0.7 : 1.3);
  float al = amt * (wisp ? 0.13 : 0.85 * min(1.0, 1.6 * w / wide) * mix(1.0, sqrt(wide / len), 0.45)); vCol = vec4(((l.sun * (wisp ? 1.0 : 1.8) + l.amb) * l.thru + l.haze) * al, al); vQ = vec3(position.xy, wisp ? 1.0 + iA.w : 0.0); gl_Position = projectionMatrix * viewMatrix * vec4(p + side * position.x * wide * (wisp ? 1.0 : 1.6) + ax * position.y * (len + wide), 1.0);
}`;
const FRAG = /* glsl */`uniform sampler2D tFall; varying vec3 vQ; varying vec4 vCol; void main() { float a = (exp(-3.0 * vQ.x * vQ.x) - 0.05) * (1.0 - vQ.y * vQ.y) * (1.0 - vQ.y * vQ.y);
  if (vQ.z > 0.5) { float n = texture(tFall, vec2(vQ.x * 0.05 + vQ.z * 7.3, vQ.y * 0.22 + vQ.z * 3.1)).r, m = texture(tFall, vec2(vQ.y * 0.16, vQ.x * 0.05) + vQ.z * 1.7).a; a *= smoothstep(0.30, 0.75, n) * smoothstep(0.36, 0.64, m) * 1.6; } if (a < 0.004) discard; gl_FragColor = vCol * a; }`;
// A drop on glass turns the scene upside down. It sits, gathers, then the wind drives it outward.
const LENS_V = /* glsl */`attribute vec4 iA, iB; uniform float uT; uniform vec2 uRes; varying vec2 vQ; varying vec4 vD; void main() { float a = uT - iB.x, u = a / iB.y; if (u < 0.0 || u > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float run = iB.w * pow(max(u - 0.25, 0.0), 1.6); vec2 out_ = normalize(iA.xy + vec2(0.001, 0.12)), c = iA.xy + out_ * run + vec2(-out_.y, out_.x) * sin(a * 7.0 + iB.z * 6.0) * 0.012 * smoothstep(0.25, 0.6, u); float s = iA.z * (1.0 - 0.35 * u), st = 1.0 + run * 1.2;
  vec2 p = position.xy * s, q = out_ * dot(p, out_) * st + (p - out_ * dot(p, out_)); vQ = position.xy; vD = vec4(c, smoothstep(0.0, 0.04, u) * smoothstep(1.0, 0.55, u), iB.z); gl_Position = vec4(c + q * vec2(uRes.y / uRes.x, 1.0), 0.0, 1.0); }`;
const LENS_F = GLSL_LIGHT + /* glsl */`uniform mat4 uInvVP; varying vec2 vQ; varying vec4 vD; void main() { float an = atan(vQ.y, vQ.x), r = length(vQ) * (1.0 + 0.10 * sin(an * 2.0 + vD.w * 9.0) + 0.05 * sin(an * 3.0 + vD.w * 23.0)); if (r > 1.0) discard;
  vec4 h = uInvVP * vec4(vD.xy * 0.6 - vQ * r * 0.95, 1.0, 1.0); vec3 rd = normalize(h.xyz / h.w - uCamPos); vec3 c = shSky(rd) * (rd.y < 0.0 ? 0.8 : 1.0); float rim = smoothstep(0.45, 0.98, r), a = (0.10 + 0.34 * rim) * smoothstep(1.0, 0.86, r) * vD.z; float sp = exp(-28.0 * dot(vQ - vec2(0.30, -0.34), vQ - vec2(0.30, -0.34)));
  gl_FragColor = vec4(c * (1.0 - 0.45 * rim) * a + shSunColor() * sp * 0.10 * vD.z, a); }`;
const SLOTS = 26;
export class Near {
  constructor(ctx, skin, flow, tex, hist, rnd, shared) {
    this.ctx = ctx; this.hist = hist; this.seed = rnd; this.u = { uNear: { value: new THREE.Vector4() }, uT: { value: 0 }, uInvVP: { value: new THREE.Matrix4() } }; this.o = new Float64Array(8); this.lens = new Float32Array(SLOTS * 8);
    const quad = (A, B, a, b) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(A), a)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(B), b)); g.instanceCount = A.length / a; return g; };
    const A = [], B = []; for (let i = 0; i < 1500; i++) { A.push(rnd(), rnd(), rnd(), rnd()); B.push(0, rnd()); } for (let i = 0; i < 70; i++) { A.push(rnd(), rnd(), rnd(), rnd()); B.push(1, rnd()); }
    this.air = new THREE.Mesh(quad(A, B, 4, 2), new THREE.ShaderMaterial({ ...PREMUL, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...FRONT, ...shared, ...this.u, tFall: { value: tex } }, vertexShader: VERT, fragmentShader: FRAG }));
    this.glass = new THREE.Mesh(quad(new Float32Array(SLOTS * 4), new Float32Array(SLOTS * 4), 4, 4), new THREE.ShaderMaterial({ ...PREMUL, depthTest: false, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, uRes: ctx.U.uRes, ...this.u }, vertexShader: LENS_V, fragmentShader: LENS_F }));
    this.air.frustumCulled = this.glass.frustumCulled = false; this.air.renderOrder = 22.35; this.glass.renderOrder = 22.4; this.meshes = [this.air, this.glass];
    // Places on the falls to feel for: is the player in the water?
    this.feel = []; for (let i = 0; i < 24; i++) for (const th of [2.1, -2.1, Math.PI]) { const s = 0.01 + 0.032 * i, k = skin.at(s, th), f = flow(s, th); if (f > 0.15) this.feel.push({ s, x: k[0], y: k[1], nx: k[3], ny: k[4], f }); } this.reset();
  }
  reset() { this.part = 0; (this.felt ||= [0, 0, 0]).fill(0); this.wet = 0; this.cloud = 0; this.debt = 0; this.slot = 0; this.count = 0; this.lastDrop = -100; this.breeze = 0; this.u.uNear.value.set(0, 0, 0, 0); const b = this.glass?.geometry.attributes.iB; if (b) { b.array.fill(-100); b.needsUpdate = true; } }
  rnd() { let a = (this.count++ * 0x6D2B79F5 + 977) | 0; a = Math.imul(a ^ (a >>> 15), 1 | a); a = (a + Math.imul(a ^ (a >>> 7), 61 | a)) ^ a; return ((a ^ (a >>> 14)) >>> 0) / 4294967296; }
  update(dt, on) {
    const { time, camera, flight, env, creature } = this.ctx, c = camera.position, o = this.o; let want = 0;
    if (on) {
      // Each frame a third of the places is felt; the strongest of the last three thirds counts.
      const d = creature.spine.data, N = SPINE_N, F = this.feel, part = this.part = (this.part + 1) % 3; let most = 0;
      for (let q = part; q < F.length; q += 3) { const p = F[q], i = Math.round(p.s * (N - 1)); if (this.hist.dry[i] < 0.2) continue; const t = i * 4 + N * 4, u = i * 4 + N * 8, tx = d[t], ty = d[t + 1], tz = d[t + 2], ux = d[u], uy = d[u + 1], uz = d[u + 2], rx = ty * uz - tz * uy, ry = tz * ux - tx * uz, rz = tx * uy - ty * ux, nx = rx * p.nx + ux * p.ny, ny = ry * p.nx + uy * p.ny, nz = rz * p.nx + uz * p.ny, ox = rx * p.x + ux * p.y, oy = ry * p.x + uy * p.y, oz = rz * p.x + uz * p.y;
        for (let a = 0.5; a < 7; a += 1.1) { this.hist.at(p.s, time - a, o); if (o[3] < 0) break; const h = 1 - Math.exp(-0.135 * a), w = 1 - Math.exp(-0.3 * a), X = o[0] + ox + (o[4] * 0.96 + nx * 4) * h / 0.135 - c.x, Y = o[1] + oy - 32.7 * a + (o[5] * 0.96 + ny * 4 + 32.7) * w / 0.3 - c.y, Z = o[2] + oz + (o[6] * 0.96 + nz * 4) * h / 0.135 - c.z, r = Math.sqrt(X * X + Y * Y + Z * Z), m = p.f * Math.exp(-o[3] / 9) * smooth(46 + 4 * a, 12, r) * (1 - a * 0.08); if (m > most) most = m; } }
      this.felt[part] = most; want = Math.max(this.felt[0], this.felt[1], this.felt[2]);
      for (const x of this.hist.cross) if (x.on > 0.1) { const f = this.hist.at(x.s, time, o); want = Math.max(want, 0.7 * x.on * smooth(150, 75, Math.hypot(f[0] - c.x, x.y + 15 - c.y, f[2] - c.z))); }
    }
    this.wet += (want - this.wet) * Math.min(1, dt * (want > this.wet ? 5 : 2)); const top = env.cloudHeight(c.x, c.z), damp = env.cloudDensity(c); this.cloud += (damp - this.cloud) * Math.min(1, dt * 3);
    const quick = smooth(75, 135, flight.speed), n = this.u.uNear.value; this.breeze += ((on && time >= 0.1 ? 1 : 0) - this.breeze) * Math.min(1, dt * 1.5); n.set(this.wet, (0.35 + 0.65 * quick) * this.breeze, 0, (n.w || top) + (clamp(top, -150, 400) - (n.w || top)) * Math.min(1, dt * 2)); this.u.uT.value = time;
    this.u.uInvVP.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    // Drops land on the glass while it is wet, a little also in thick cloud.
    this.debt += dt * (11 * smooth(0.25, 0.8, this.wet) + 1.2 * smooth(0.6, 1, this.cloud)); const A = this.glass.geometry.attributes.iA, B = this.glass.geometry.attributes.iB;
    while (this.debt > 1) { this.debt -= 1; const i = this.slot++ % SLOTS, z = this.rnd(); A.setXYZW(i, this.rnd() * 1.9 - 0.95, this.rnd() * 1.8 - 0.9, 0.007 + 0.034 * z * z * z, 0); B.setXYZW(i, time, 1.1 + 1.5 * this.rnd(), this.rnd(), 0.05 + 0.5 * this.rnd() * (0.4 + z)); A.needsUpdate = B.needsUpdate = true; this.lastDrop = time; }
    this.glass.visible = time < 0.1 || time - this.lastDrop < 2.7;   // 2.7 s: the longest a drop stays on the glass
    this.air.visible = time < 0.1 || this.wet > 0.004 || (this.breeze > 0.02 && c.y - n.w < 172);   // wisps only while the animal's water is in the air: nothing is drawn in the dry glide
  }
}
