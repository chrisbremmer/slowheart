// Vapour: soft balls of turbulence with real thickness, marched in a few steps at reduced size and laid over the picture.
// They end smoothly where they meet a solid, because each ray stops at the scene depth of the frame before, moved to this camera.
import * as THREE from 'three';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { GLSL_NOISE } from '../core/shared.js';
import { GLSL_HISTORY } from './history.js';
import { GLSL_WATER, BODY, PREMUL, NEAREST } from './light.js';

const VERT = GLSL_LIGHT + GLSL_NOISE + GLSL_WATER + GLSL_HISTORY + /* glsl */`
in vec4 iA, iB; in vec3 iC;                       // as in spray.js
uniform vec4 uBlow, uBlowAt; uniform vec3 uRt, uUp;
flat out vec4 vBall; flat out vec4 vP; flat out vec3 vSun, vAmb, vHaze, vThru; out vec3 vW;
void main() {
  float P = iC.z, n = floor(uNow / P + iA.w), age = (uNow / P + iA.w - n) * P, tb = uNow - age, kind = iA.z; vec3 r = shHash3(vec3(n * 1.3 + 7.0, iA.w * 733.0, iA.x * 77.0 + kind)), r2 = shHash3(r * 63.0 + 2.0) - 0.5;
  vec3 p, v0, v; float amount, k, R, top, fade = smoothstep(0.0, 0.7, age) * smoothstep(P, P * 0.35, age);
  if (kind < 0.5) { Birth b = birthAt(iA.x, tb); vec3 N = b.right * iC.x + b.up * iC.y; amount = iB.w * pour(b.dry) * 0.5; p = b.pos + (b.right * iB.x + b.up * iB.y) * b.scale; v0 = b.vel * 0.8 + N * (4.0 + 6.0 * r.x); k = 0.55 + 0.5 * r.z; R = 12.0 + 11.0 * r.y + 5.6 * age; top = b.top; amount *= 0.42; fade = smoothstep(1.2, 4.0, age) * smoothstep(P, P * 0.6, age); }
  else if (kind < 2.5) { bool up = kind < 1.5; vec4 x = crossAt(up ? 0 : 1, tb); Birth b = birthAt(x.x + (r.x - 0.5) * 0.02, tb); float th = iA.y + r2.y; vec3 N = b.up * cos(th) + b.right * sin(th); amount = x.y * smoothstep(15.0, 60.0, x.w) * (0.45 + 0.55 * r.z);
    p = b.pos + N * iB.x * b.scale; p.y = mix(p.y, x.z + (up ? 14.0 : 0.0), 0.85); v0 = b.vel * (up ? 0.12 + 0.75 * r.y * r.y : 0.04) + N * (4.0 + 16.0 * r.x) + vec3(0.0, up ? 6.0 : 16.0 + 44.0 * r.y * r.y, 0.0); k = 0.85 + 0.6 * r.z; R = 12.0 + 17.0 * r.y + 6.5 * age; top = x.z - 25.0; }
  else { tb = uBlow.x + r.x * r.x * uBlow.y; age = uNow - tb; Birth b = birthAt(uBlow.z, tb); amount = step(0.0, age) * uBlow.w * 0.72; vec3 N = normalize(b.up + r2.x * 0.24 * b.right + r2.y * 0.15 * b.tan); p = b.pos + b.up * uBlowAt.y + b.right * uBlowAt.x; v0 = b.vel * 0.92 + N * (45.0 + 105.0 * r.y); k = 0.95 + 0.5 * r.z; R = 4.0 + 15.0 * sqrt(max(age, 0.0)) * (0.65 + 0.6 * r.z); top = -500.0; fade = smoothstep(0.0, 0.15, age) * exp(-age * 0.55) * smoothstep(6.0, 4.0, age); }
  vec3 c = p + fell(v0, k, kind < 0.5 ? 0.6 : 1.0, age, v); if (kind > 0.5 && kind < 2.5) c.y += 9.81 / k * (age - (1.0 - exp(-k * age)) / k) * 0.8;   // vapour hangs, water does not
  float d = distance(c, uCamPos); amount *= fade * smoothstep(top - 30.0, top + 10.0, c.y) * smoothstep(R * 0.5, R * 1.6, d);
  if (amount < 0.006) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vBall = vec4(c, R); vP = vec4(amount, age, r.x * 13.0 + iA.w * 7.0, kind);
  Lit l = lightWater(c + uSunDir * R * 0.3, 0.8); vSun = l.sun; vAmb = l.amb; vHaze = l.haze; vThru = l.thru;
  vec3 z = (uCamPos - c) / d, a = normalize(cross(vec3(0, 1, 0), z)), u = cross(z, a); vW = c + (a * position.x + u * position.y) * R * min(d / sqrt(max(d * d - R * R, 1.0)), 3.0) * 1.02; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const FRAG = /* glsl */`
precision highp sampler3D; uniform sampler3D tPuff; uniform sampler2D tSolid; uniform vec3 uCamPos, uSunDir, uFwd;
flat in vec4 vBall; flat in vec4 vP; flat in vec3 vSun, vAmb, vHaze, vThru; in vec3 vW; layout(location = 0) out vec4 o;
float cut; float dens(vec3 q) { // q in ball radii
  float r2 = dot(q, q); if (r2 > 1.0) return 0.0; vec3 w = q * 0.42 + vP.z; vec2 n = texture(tPuff, w + vec3(0.0, vP.y * 0.012, 0.0)).rg, m = texture(tPuff, w * 2.7 + 0.3).rg; float e = n.r * 0.55 + n.g * 0.18 + m.r * 0.17 + m.g * 0.10;
  return smoothstep(0.0, 0.42, (1.0 - r2) * 0.75 + (e - cut)); }
void main() {
  vec3 rd = normalize(vW - uCamPos), oc = vBall.xyz - uCamPos; float R = vBall.w, m = dot(oc, rd), h2 = R * R - dot(oc, oc) + m * m; if (h2 <= 0.0) discard;
  float h = sqrt(h2), wall = texelFetch(tSolid, ivec2(gl_FragCoord.xy), 0).r / max(dot(rd, uFwd), 0.2), t0 = max(m - h, 0.0), t1 = min(m + h, wall); if (t1 <= t0) discard;
  cut = (vP.w > 2.5 ? 0.70 : 0.76) + 0.03 * vP.y; float ds = (t1 - t0) / 4.0, T = 1.0, S = 0.0, den = 1.6 / R * vP.x;
  for (int i = 0; i < 4; i++) { vec3 q = (uCamPos + rd * (t0 + (float(i) + 0.5) * ds) - vBall.xyz) / R; float d = dens(q); if (d < 0.004) continue; float s = dens(q + uSunDir * 0.34), a = 1.0 - exp(-d * den * ds); S += T * a * exp(-2.3 * s) * (0.75 + 0.5 * d); T *= 1.0 - a; }
  float al = 1.0 - T; if (al < 0.003) discard; vec3 sun = mix(vSun, vec3(dot(vSun, vec3(0.333))), 0.22), col = sun * S * 1.5 + vAmb * al * (0.72 + 0.5 * S / al); o = vec4(col * vThru + vHaze * al, al);
}`;
// Clouds are drawn after everything else and need to know how far away water and vapour are, or they would cover it wrongly. So the
// nearest distance goes into a small picture, and from there into the depth buffer, but only where there is no solid behind.
// Next frame those stamped depths must not count as solid: they are recognised by comparing with the same small picture. Round known
// solids one dot in five is left out in turn, so that a solid which has just moved behind a stamp is seen again within five frames.
// Beside a solid the stamp goes just behind that solid, so the solid always wins and no unstamped seam shows round it.
const RIM = 'float rim(sampler2D t, ivec2 p, ivec2 hi, float f) { float z = 0.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { float s = texelFetch(t, clamp(p + ivec2(x, y), ivec2(0), hi), 0).r; if (s < 50000.0) z = max(z, s); } return max(f, z * 1.03); }';
const FLAT = 'flat in vec4 vBall; flat in vec4 vP; in vec3 vW; uniform vec3 uCamPos, uFwd; layout(location = 0) out vec4 o; void main() { if (vP.x < 0.05) discard; vec3 rd = normalize(vW - uCamPos), oc = vBall.xyz - uCamPos; float m = dot(oc, rd), h2 = vBall.w * vBall.w * 0.62 - dot(oc, oc) + m * m; if (h2 <= 0.0 || m < 1.0) discard; o = vec4(m * dot(rd, uFwd)); }';
const STAMP = RIM + 'uniform sampler2D tSolid, tFlat; uniform vec4 uNF; uniform vec2 uLow; uniform int uTick; in vec2 vUv; layout(location = 0) out vec4 o; void main() { ivec2 p = ivec2(gl_FragCoord.xy) / 2, hi = ivec2(uLow) - 1; float d = texelFetch(tFlat, min(p, hi), 0).r; if (d > 30000.0) discard; if (texelFetch(tSolid, min(p, hi), 0).r < 50000.0) discard; d = rim(tSolid, p, hi, d); if ((p.x + 2 * p.y + uTick) % 5 == 0) for (int k = 0; k < 8; k++) { ivec2 e = ivec2(k % 3 - 1, k / 3 - 1); if (k == 4) e = ivec2(1); if (texelFetch(tSolid, clamp(p + e * (k % 2 == 0 ? 5 : 11), ivec2(0), hi), 0).r < 50000.0) discard; } o = vec4(0.0); gl_FragDepth = uNF.y / (uNF.y - uNF.x) * (1.0 - uNF.x / d); }';
// Depth of solids at reduced size, from last frame's depth, seen from where the camera is now.
const SOLID = RIM + /* glsl */`uniform highp sampler2D tDepth; uniform sampler2D tFlat, tWas; uniform mat4 uInvVP, uPrevVP; uniform vec4 uNF; uniform vec2 uFull; in vec2 vUv; layout(location = 0) out vec4 o;
float eye(float z) { return z >= 1.0 ? 60000.0 : uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)); }
void main() { float z = textureLod(tDepth, vUv, 0.0).r; vec4 w = uInvVP * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0), c = uPrevVP * vec4(w.xyz / w.w, 1.0); vec2 u = c.xy / c.w * 0.5 + 0.5; if (all(greaterThan(u, vec2(0))) && all(lessThan(u, vec2(1)))) z = textureLod(tDepth, u, 0.0).r; else u = vUv; float d = eye(z); if (uNF.w > 0.5) { ivec2 q = ivec2(u * uFull) / 2; float f = texelFetch(tFlat, q, 0).r; if (f < 30000.0 && d < 50000.0 && texelFetch(tWas, q, 0).r > 50000.0 && abs(d - (f = rim(tWas, q, ivec2(uFull) / 2 - 1, f))) < f * 0.004) d = 60000.0; } o = vec4(uNF.z > 0.5 ? d : 60000.0); }`;
const RECTV = 'uniform vec4 uRect; out vec2 vUv; void main(){ vUv = mix(uRect.xy, uRect.zw, uv); gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0); }';
const FULLV = 'out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const OVER = /* glsl */`uniform sampler2D tMist, tSolid; uniform highp sampler2D tDepth; uniform vec2 uLow; uniform vec4 uNF; in vec2 vUv; layout(location = 0) out vec4 o;
float eye(float z) { return z >= 1.0 ? 60000.0 : uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)); }
void main() { // WebGL2 has no gather: read the four nearest texels one by one
  vec2 p = vUv * uLow - 0.5, f = fract(p); ivec2 i = ivec2(floor(p)), hi = ivec2(uLow) - 1; vec4 m[4]; float z[4], b[4], zl = 1e9, zh = 0.0, any = 0.0; vec4 g = vec4(0.0);
  for (int k = 0; k < 4; k++) { ivec2 e = ivec2(k & 1, k >> 1); m[k] = texelFetch(tMist, clamp(i + e, ivec2(0), hi), 0); vec2 q = mix(1.0 - f, f, vec2(e)); b[k] = q.x * q.y; g += m[k] * b[k]; any = max(any, m[k].a); } if (any < 0.003) discard;
  for (int k = 0; k < 4; k++) { z[k] = texelFetch(tSolid, clamp(i + ivec2(k & 1, k >> 1), ivec2(0), hi), 0).r; zl = min(zl, z[k]); zh = max(zh, z[k]); }
  if (zh > zl * 1.12) { float d = eye(textureLod(tDepth, vUv, 0.0).r), w = 0.0; g = vec4(0.0); for (int k = 0; k < 4; k++) { float q = (b[k] + 0.02) / (0.02 + abs(log(z[k] / d))); g += m[k] * q; w += q; } g /= w; }
  o = g; }`;
export class Mist {
  constructor(ctx, skin, flow, tex, hist, rnd, shared, waterFlat) {
    this.ctx = ctx; const A = [], B = [], C = [], one = (s, th, kind, x, amount, life) => { A.push(s, th, kind, rnd()); B.push(x[0], x[1], x[2], amount); C.push(x[3], x[4], life); };
    for (let n = 0, i = 0; n < 200 && i < 20000; i++) { const s = 0.01 + 0.9 * rnd() ** 1.15, th = (rnd() < 0.5 ? -1 : 1) * (1.6 + 1.5 * rnd()); if (rnd() > flow(s, th)) continue; n++; one(s, th, 0, skin.at(s, th), 1, 7 + 3 * rnd()); }
    for (let i = 0; i < 150; i++) one(0, (rnd() * 2 - 1) * Math.PI, 1 + i % 2, [44 + 14 * rnd(), 0, 0, 0, 0], 1, 4.5 + 3 * rnd());
    for (let i = 0; i < 64; i++) one(rnd() * 0.01, 0, 3, [0, 0, 0, 0, 1], 1, 6);
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [k, a, n] of [['iA', A, 4], ['iB', B, 4], ['iC', C, 3]]) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(a), n)); g.instanceCount = A.length / 4;
    const rt = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }); this.rt = rt(); const one1 = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.solid = one1(); this.was = one1(); this.flat = one1();
    const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); blank.needsUpdate = true;
    this.u = { tDepth: { value: blank }, uInvVP: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() }, uNF: { value: new THREE.Vector4(1, 40000, 0, 0) }, tSolid: { value: this.solid.texture }, tFlat: { value: this.flat.texture }, tWas: { value: this.was.texture }, uFull: { value: new THREE.Vector2(4, 4) }, tMist: { value: this.rt.texture }, uLow: { value: new THREE.Vector2(4, 4) }, uFwd: { value: new THREE.Vector3(0, 0, -1) }, uTick: { value: 0 }, uRect: { value: new THREE.Vector4(0, 0, 1, 1) } }; this.p = new THREE.Vector4(); this.vp = new THREE.Matrix4(); this.valid = false;
    const G = { glslVersion: THREE.GLSL3 }, quad = m => { const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; return q; };
    this.puffs = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...G, ...PREMUL, depthTest: false, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...hist.uniforms, ...shared, ...this.u, tPuff: { value: tex.puff } }, vertexShader: VERT, fragmentShader: FRAG })); this.puffs.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.puffs); this.pre = new THREE.Scene(); this.pre.add(quad(new THREE.ShaderMaterial({ ...G, uniforms: this.u, vertexShader: FULLV, fragmentShader: SOLID, depthTest: false, depthWrite: false, blending: THREE.NoBlending })));
    this.over = quad(new THREE.ShaderMaterial({ ...G, ...PREMUL, uniforms: this.u, vertexShader: RECTV, fragmentShader: OVER, depthTest: false })); this.over.renderOrder = 20; this.on = true;
    const ball = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...G, ...NEAREST, uniforms: this.puffs.material.uniforms, vertexShader: VERT, fragmentShader: FLAT })); ball.frustumCulled = false; this.flats = new THREE.Scene(); this.flats.add(ball, waterFlat);
    this.stamp = quad(new THREE.ShaderMaterial({ ...G, uniforms: this.u, vertexShader: RECTV, fragmentShader: STAMP, transparent: true, colorWrite: false, depthWrite: true, depthTest: true, depthFunc: THREE.LessDepth })); this.stamp.renderOrder = 30; this.stamped = false; this.none1 = blank; this.far = new THREE.Color(60000, 60000, 60000); this.none = new THREE.Color(0, 0, 0);
  }
  reset() { this.valid = false; this.stamped = false; this.u.uTick.value = 0; }
  // The part of the picture where water can be: round everything of the body that is near or above the clouds.
  frame() {
    const R = this.u.uRect.value, b = BODY.uBody.value, p = this.p; let x0 = 1, y0 = 1, x1 = 0, y1 = 0, n = 0; R.set(0, 0, 1, 1); if (b[b.length - 1].y > -200) return;
    for (const q of b) { if (q.y < -200) continue; n++; p.set(q.x, q.y, q.z, 1).applyMatrix4(this.vp); const r = 240; if (p.w < r) return; const e = this.vp.elements, sx = r * Math.hypot(e[0], e[4], e[8]) / p.w * 0.55, sy = r * Math.hypot(e[1], e[5], e[9]) / p.w * 0.55, x = p.x / p.w * 0.5 + 0.5, y = p.y / p.w * 0.5 + 0.5; x0 = Math.min(x0, x - sx); x1 = Math.max(x1, x + sx); y0 = Math.min(y0, y - sy); y1 = Math.max(y1, y + sy); }
    if (n) R.set(Math.max(0, x0), Math.max(0, y0), Math.max(0, Math.min(1, x1)), Math.max(0, Math.min(1, y1)));
  }
  // Called once a frame with the final camera, best before the main picture is begun: changing targets in its middle is dear.
  draw(r, camera) {
    const u = this.u, res = this.ctx.U.uRes.value, w = Math.max(4, Math.ceil(res.x / 2)), h = Math.max(4, Math.ceil(res.y / 2)); if (this.rt.width !== w || this.rt.height !== h) { this.rt.setSize(w, h); this.solid.setSize(w, h); this.was.setSize(w, h); this.flat.setSize(w, h); u.uFull.value.copy(res); u.uLow.value.set(w, h); this.valid = this.stamped = false; }
    const env = this.ctx.env, dt = env.depthTexture || env.rt?.depthTexture; if (dt) u.tDepth.value = dt;
    u.uNF.value.set(camera.near, camera.far, dt && this.valid ? 1 : 0, this.stamped ? 1 : 0); u.uPrevVP.value.copy(this.vp); this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); u.uInvVP.value.copy(this.vp).invert(); camera.getWorldDirection(u.uFwd.value); this.frame();
    u.uTick.value = (u.uTick.value + 1) % 5; this.valid = true; this.stamped = this.on; if (!this.on) return; const swap = this.solid; this.solid = this.was; this.was = swap; u.tSolid.value = this.none1; u.tWas.value = this.was.texture; const was = r.getRenderTarget(), a = r.autoClear; r.autoClear = false; r.setRenderTarget(this.solid); r.render(this.pre, camera); u.tSolid.value = this.solid.texture; r.setRenderTarget(this.flat); r.setClearColor(this.far, 1); r.clear(true, false, false); r.render(this.flats, camera); r.setRenderTarget(this.rt); r.setClearColor(this.none, 0); r.clear(true, false, false); r.render(this.scene, camera); r.setRenderTarget(was); r.autoClear = a;
  }
}
