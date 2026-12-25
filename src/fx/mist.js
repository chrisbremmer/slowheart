// Vapour: soft balls of turbulence with real thickness, marched in a few steps at reduced size and laid over the picture.
// They end smoothly where they meet a solid, because each ray stops at the scene depth of the frame before, moved to this camera.
import * as THREE from 'three';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { GLSL_NOISE } from '../core/shared.js';
import { GLSL_HISTORY } from './history.js';
import { GLSL_WATER, BODY, PREMUL, NEAREST } from './light.js';

const VERT = GLSL_LIGHT + GLSL_NOISE + GLSL_WATER + GLSL_HISTORY + /* glsl */`
in vec4 iA, iB; in vec3 iC;                       // as in spray.js
uniform vec4 uBlow, uBlowAt;
// How far a ball stands in front of the animal, seen from the camera: 0 beside or behind it, 1 right before it.
float before(vec3 c, float R, float d) { vec3 w = (c - uCamPos) / d; float o = 0.0; for (int i = 0; i < 32; i++) { vec3 b = uBody[i].xyz - uCamPos; float t = dot(b, w), r = uBody[i].w; o = max(o, smoothstep(r + R * 1.1, r * 0.8, sqrt(max(dot(b, b) - t * t, 0.0))) * smoothstep(-r * 0.4, r * 0.8, t - d)); } return o; }
flat out vec4 vBall; flat out vec4 vP; flat out vec4 vAx; flat out vec3 vSun, vAmb, vHaze, vThru; out vec3 vW;
void main() {
  float P = iC.z, n = floor(uNow / P + iA.w), age = (uNow / P + iA.w - n) * P, tb = uNow - age, kind = iA.z; vec3 r = shHash3(vec3(n * 1.3 + 7.0, iA.w * 733.0, iA.x * 77.0 + kind)), r2 = shHash3(r * 63.0 + 2.0) - 0.5;
  vec3 p, v0, v; float amount, k, R, top, fade = smoothstep(0.0, 0.7, age) * smoothstep(P, P * 0.35, age);
  if (kind < 0.5) { Birth b = birthAt(iA.x, tb); vec3 N = b.right * iC.x + b.up * iC.y; amount = iB.w * pour(b.dry) * 0.42; p = b.pos + (b.right * iB.x + b.up * iB.y) * b.scale; v0 = b.vel * 0.8 + N * (4.0 + 6.0 * r.x); k = 0.55 + 0.5 * r.z; R = 13.0 + 13.0 * r.y + 8.0 * age; top = b.top; amount *= 0.56; fade = smoothstep(2.4, 5.0, age) * smoothstep(P, P * 0.6, age); }
  else if (kind < 2.5) { bool up = kind < 1.5; vec4 x = crossAt(up ? 0 : 1, tb); Birth b = birthAt(x.x + (r.x - 0.5) * 0.02, tb); float th = iA.y + r2.y; vec3 N = b.up * cos(th) + b.right * sin(th); amount = x.y * smoothstep(15.0, 60.0, x.w) * (0.55 + 0.55 * r.z);
    p = b.pos + N * (girth(x.x) + (iB.x - 46.0) + (up ? 62.0 : 50.0) * r.z * r.z); p.y = mix(p.y, x.z + (up ? 14.0 : 4.0 + 30.0 * r.x), 0.85);   // the cloud heaps up round the entry: born lower, the splash would stay buried in it
     v0 = b.vel * (up ? 0.12 + 0.75 * r.y * r.y : 0.0) + N * (up ? 4.0 + 16.0 * r.x : 8.0 + 58.0 * r.x * r.x) + vec3(0.0, up ? 10.0 + 42.0 * r.y * r.y : 26.0 + 84.0 * r.y * r.y, 0.0); k = 0.85 + 0.6 * r.z; R = 13.0 + 20.0 * r.y + 7.5 * age; top = x.z - 25.0; }
  else { tb = uBlow.x + r.x * uBlow.y; age = uNow - tb; Birth b = birthAt(uBlow.z, tb); amount = step(0.0, age) * uBlow.w * 0.72; vec3 N = normalize(b.up + r2.x * 0.24 * b.right + r2.y * 0.15 * b.tan); p = b.pos + b.up * uBlowAt.y + b.right * uBlowAt.x; v0 = b.vel * 0.92 + N * (45.0 + 105.0 * r.y); k = 0.95 + 0.5 * r.z; R = 4.0 + 15.0 * sqrt(max(age, 0.0)) * (0.65 + 0.6 * r.z); top = -500.0; fade = smoothstep(0.0, 0.15, age) * smoothstep(6.0, 30.0, R) * exp(-age * 0.55) * smoothstep(6.0, 4.0, age); } // thin while small: many small balls on one spot would make a hard egg
  vec3 c = p + fell(v0, k, kind < 0.5 ? 0.6 : 1.0, age, v); if (kind > 0.5 && kind < 2.5) c.y += 9.81 / k * (age - (1.0 - exp(-k * age)) / k) * 0.8;   // vapour hangs, water does not
  float d = distance(c, uCamPos); amount *= fade * smoothstep(top - 30.0, top + 10.0, c.y) * smoothstep(R * 0.5, R * 1.6, d); if (kind < 2.5) amount *= smoothstep(0.24, 0.05, R / d) * (1.0 - 0.80 * before(c, R, d));   // what would fill the picture is thin: it must not hide the glider or the leap
#ifdef BARE
  if (amount < 0.06) amount = 0.0;
#endif
  if (amount < 0.025) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vBall = vec4(c, R); vP = vec4(amount, age, r.x * 13.0 + iA.w * 7.0, kind);
#ifndef BARE
  Lit l = lightWater(c + uSunDir * R * 0.3, 0.8); vSun = l.sun; vAmb = l.amb; vHaze = l.haze; vThru = l.thru;
  // A splash is wider than one ball: at the edge of a shadow the whole of it dims together, or one lump glows alone. Torn vapour is thick and pale, also in shade.
  if (kind > 0.5 && kind < 2.5) { vec3 w = normalize(vec3(uSunDir.z, 0.0, -uSunDir.x)) * 110.0; vSun *= 0.2 + 0.8 * min(shCloudShadow(c + w), shCloudShadow(c - w)) * (kind > 1.5 ? 0.6 : 1.0); vAmb *= 1.3; }
#endif
  // Drawn out along its flight: torn water trails, it does not roll up into balls.
  float vl = length(v), st = 1.0 + 1.5 * smoothstep(4.0, 34.0, vl); vec3 ax = vl > 0.1 ? v / vl : vec3(0.0, 1.0, 0.0); vAx = vec4(ax, 1.0 - 1.0 / st);
  vec3 z = (uCamPos - c) / d; float az = dot(ax, z); vec3 u = ax - z * az; float ul = length(u); u = ul > 0.05 ? u / ul : normalize(cross(z, vec3(0.31, 0.2, 0.93))); vec3 a = cross(u, z); float tall = sqrt(1.0 + (st * st - 1.0) * (1.0 - az * az));
  vW = c + (a * position.x + u * position.y * tall) * R * min(d / sqrt(max(d * d - R * R * st * st, 1.0)), 3.0) * 1.02; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const FRAG = /* glsl */`
precision highp sampler3D; uniform sampler3D tPuff; uniform sampler2D tSolid; uniform vec3 uCamPos, uSunDir, uFwd;
flat in vec4 vBall; flat in vec4 vP; flat in vec4 vAx; flat in vec3 vSun, vAmb, vHaze, vThru; in vec3 vW; layout(location = 0) out vec4 o;
float cut; float thick(vec3 q) { float r2 = dot(q, q); if (r2 > 1.0) return 0.0; vec2 n = texture(tPuff, q * 0.42 + vP.z + vec3(0.0, vP.y * 0.012, 0.0)).rg; return smoothstep(0.0, 0.5, (1.0 - r2) * 0.62 + 1.75 * (n.r * 0.50 + n.g * 0.50 - cut)); } // coarse, for shade
float dens(vec3 q) { // q in ball radii
  float r2 = dot(q, q); if (r2 > 1.0) return 0.0; vec3 w = q * 0.42 + vP.z; vec2 n = texture(tPuff, w + vec3(0.0, vP.y * 0.012, 0.0)).rg, m = texture(tPuff, w * 2.7 + 0.3).rg; float e = n.r * 0.34 + n.g * 0.33 + m.r * 0.12 + m.g * 0.21;
  return smoothstep(0.0, 0.5, (1.0 - r2) * 0.62 + 1.75 * (e - cut)) * smoothstep(1.0, 0.72, r2); } // the noise eats deep into the ball: torn vapour, no round outline
void main() {
  // The ball in its own space: squeezed along its flight and divided by its radius, so it is round there.
  vec3 rd = normalize(vW - uCamPos), oc = (uCamPos - vBall.xyz) / vBall.w; float R = vBall.w; vec3 o1 = oc - vAx.xyz * dot(oc, vAx.xyz) * vAx.w, d1 = (rd - vAx.xyz * dot(rd, vAx.xyz) * vAx.w) / R, s1 = uSunDir - vAx.xyz * dot(uSunDir, vAx.xyz) * vAx.w;
  float qa = dot(d1, d1), qb = dot(o1, d1), h2 = qb * qb - qa * (dot(o1, o1) - 1.0); if (h2 <= 0.0) discard;
  if (h2 < 0.06 * qa) discard;   // the thinnest rim: smoke has none, and it is a tenth of every ball
  float h = sqrt(h2) / qa, m = -qb / qa, wall = texelFetch(tSolid, ivec2(gl_FragCoord.xy), 0).r / max(dot(rd, uFwd), 0.2), t0 = max(m - h, 0.0), t1 = min(m + h, wall); if (t1 <= t0) discard;
  bool burst = vP.w > 0.5 && vP.w < 2.5; cut = (vP.w > 2.5 ? 0.66 : vP.w > 1.5 ? 0.62 : burst ? 0.56 : 0.70) + 0.03 * vP.y; float ds = (t1 - t0) / 3.0, T = 1.0, S = 0.0, den = (burst ? 1.9 : 1.4) / R * vP.x;
  // The hide pushes its own air along: against it the vapour thins out over some 40 m. Without that every step in the skin showed as a pale, straight-edged strip.
  for (int i = 0; i < 3; i++) { float t = t0 + (float(i) + 0.5) * ds; vec3 q = o1 + d1 * t; float d = dens(q) * smoothstep(0.0, 42.0, wall - t); if (d < 0.004) continue; float s = thick(q + s1 * 0.34), a = 1.0 - exp(-d * den * ds); S += T * a * exp((burst ? -2.8 : -2.3) * s) * (0.75 + 0.5 * d); T *= 1.0 - a; }
  float al = 1.0 - T; if (al < 0.003) discard; vec3 sun = mix(vSun, vec3(dot(vSun, vec3(0.333))), 0.22), col = sun * S * 1.5 + vAmb * al * (burst ? 0.55 + 0.95 * S / al : 0.72 + 0.5 * S / al); o = vec4(col * vThru + vHaze * al, al);
}`;
// Clouds are drawn after everything else and need to know how far away water and vapour are, or they would cover it wrongly. So the
// nearest distance goes into a small picture, and from there into the depth buffer, but only where there is no solid behind.
// What to stamp is worked out at reduced size (MARK). Beside a solid the stamp goes just behind that solid, so the solid always wins and no
// seam shows. One pixel in five is never stamped. There the true depth of solids stays readable for the next frame (SOLID), and a sky that
// skips the cloud behind filled depth (it looks 16 px away on both diagonals) always finds a gap. Near a solid, which fills some of those four
// places itself, and at the border of the picture, a chequered pattern that swaps every 16 px keeps all of them open; MARK flags that zone with a minus sign.
// There the pixel left of each unstamped one is always stamped: the sky fills a gap from its four neighbours, and in a bare chequer it would find none and print dots.
const FLAT = 'flat in vec4 vBall; flat in vec4 vP; in vec3 vW; uniform vec3 uCamPos, uFwd; layout(location = 0) out vec4 o; void main() { if (vP.x < 0.05) discard; vec3 rd = normalize(vW - uCamPos), oc = vBall.xyz - uCamPos; float m = dot(oc, rd), h2 = vBall.w * vBall.w * 0.62 - dot(oc, oc) + m * m; if (h2 <= 0.0 || m < 1.0) discard; o = vec4(m * dot(rd, uFwd)); }';
const MARK = /* glsl */`uniform sampler2D tSolid, tFlat; uniform vec2 uLow; layout(location = 0) out vec4 o;
void main() { ivec2 p = ivec2(gl_FragCoord.xy), hi = ivec2(uLow) - 1; float d = texelFetch(tFlat, p / 2, 0).r; o = vec4(60000.0); if (d > 30000.0 || texelFetch(tSolid, p, 0).r < 50000.0) return;
  float z = 0.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { float s = texelFetch(tSolid, clamp(p + ivec2(x, y), ivec2(0), hi), 0).r; if (s < 50000.0) z = max(z, s); }
  for (int k = 0; k < 8 && z == 0.0; k++) { float s = texelFetch(tSolid, clamp(p + (k < 4 ? ivec2(k & 1, k >> 1) * 6 - 3 : k < 6 ? ivec2(k * 8 - 36, 0) : ivec2(0, k * 8 - 52)), ivec2(0), hi), 0).r; if (s < 50000.0) z = s; }   // a flank swinging by covers several pixels a frame
  float near = any(lessThan(p, ivec2(9))) || any(greaterThan(p, hi - 9)) ? -1.0 : 1.0; for (int k = 0; k < 8 && near > 0.0; k++) if (texelFetch(tSolid, clamp(p + (ivec2(k & 1, k >> 1 & 1) * 2 - 1) * (k < 4 ? 8 : 10), ivec2(0), hi), 0).r < 50000.0) near = -1.0;
  o = vec4(max(d, z * 1.03) * near); }`;
const STAMP = 'uniform sampler2D tMark; uniform vec4 uNF; uniform vec2 uLow; in vec2 vUv; layout(location = 0) out vec4 o; void main() { ivec2 q = ivec2(gl_FragCoord.xy); int five = (q.x + 2 * q.y) % 5; if (five == 0) discard; float d = texelFetch(tMark, min(q / 2, ivec2(uLow) - 1), 0).r; if (d > 30000.0 || (d < 0.0 && five != 4 && ((q.x + q.y + (q.x >> 4)) & 1) == 1)) discard; d = abs(d); o = vec4(0.0); gl_FragDepth = uNF.y / (uNF.y - uNF.x) * (1.0 - uNF.x / d); }';
// Depth of solids at reduced size, from last frame's depth, seen from where the camera is now.
const SOLID = /* glsl */`uniform highp sampler2D tDepth; uniform mat4 uInvVP, uPrevVP; uniform vec4 uNF; uniform vec2 uFull; in vec2 vUv; layout(location = 0) out vec4 o;
float eye(float z) { return z >= 1.0 ? 60000.0 : uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)); }
const float MINE = 75.0;
float solid(vec2 u) { ivec2 q = ivec2(u * uFull) / 2 * 2; int k = (5 - (q.x + 2 * q.y) % 5) % 5; q += k < 4 ? ivec2(k & 1, k >> 1) : q.x > 0 ? ivec2(-1, 0) : ivec2(2, 1);   // the unstamped pixel of this block, or the nearest one beside it
  return eye(texelFetch(tDepth, clamp(q, ivec2(0), ivec2(uFull) - 1), 0).r); }
void main() { float z = textureLod(tDepth, vUv, 0.0).r; vec4 w = uInvVP * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0), c = uPrevVP * vec4(w.xyz / w.w, 1.0); vec2 u = c.xy / c.w * 0.5 + 0.5; if (any(lessThan(u, vec2(0))) || any(greaterThan(u, vec2(1)))) u = vUv;
  // The glider flies with the camera: it is where it was on the screen, not where it was in the world. Moved like the rest, its mask lay beside the wing and vapour ate the tips.
  float d = solid(vUv); if (d > MINE) { float e = solid(u); if (e > MINE) d = e; } o = vec4(uNF.z > 0.5 ? d : 60000.0); }`;
const RECTV = 'uniform vec4 uRect; out vec2 vUv; void main(){ vUv = mix(uRect.xy, uRect.zw, uv); gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0); }';
const FULLV = 'out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const OVER = /* glsl */`uniform sampler2D tMist, tSolid; uniform highp sampler2D tDepth; uniform vec2 uLow; uniform vec4 uNF; in vec2 vUv; layout(location = 0) out vec4 o;
float eye(float z) { return z >= 1.0 ? 60000.0 : uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)); }
void main() { // WebGL2 has no gather: read the four nearest texels one by one
  vec2 p = vUv * uLow - 0.5, f = fract(p); ivec2 i = ivec2(floor(p)), hi = ivec2(uLow) - 1; float z[4], b[4], zl = 1e9, zh = 0.0; vec4 g = textureLod(tMist, vUv, 0.0); if (g.a < 0.002) discard;   // the filtered read is the plain mean of the four
  for (int k = 0; k < 4; k++) { vec2 q = mix(1.0 - f, f, vec2(k & 1, k >> 1)); b[k] = q.x * q.y; z[k] = texelFetch(tSolid, clamp(i + ivec2(k & 1, k >> 1), ivec2(0), hi), 0).r; zl = min(zl, z[k]); zh = max(zh, z[k]); }
  if (zh > zl * 1.12) { float d = eye(textureLod(tDepth, vUv, 0.0).r), w = 0.0, zs = 0.0; for (int k = 0; k < 4; k++) if (z[k] < 50000.0) zs = max(zs, z[k]); if (zh > 50000.0 && d > zs * 1.015) d = 60000.0; // a stamp just behind a solid is still air
    g = vec4(0.0); for (int k = 0; k < 4; k++) { float q = (b[k] + 0.02) / (0.02 + abs(log(z[k] / d))); g += texelFetch(tMist, clamp(i + ivec2(k & 1, k >> 1), ivec2(0), hi), 0) * q; w += q; } g /= w; }
  o = g; }`;
const AGES = [0, 0.7, 1.5, 2.5, 3.6, 5, 6.6, 8.3, 10];
export class Mist {
  constructor(ctx, skin, flow, tex, hist, rnd, shared, waterFlat) {
    this.ctx = ctx; this.hist = hist; this.shared = shared; this.o = new Float64Array(8); this.box = new Float64Array(4); this.lohi = new Float64Array(2); this.shown = { over: true, stamp: true }; const A = [], B = [], C = [], one = (s, th, kind, x, amount, life) => { A.push(s, th, kind, rnd()); B.push(x[0], x[1], x[2], amount); C.push(x[3], x[4], life); };
    for (let n = 0, i = 0; n < 84 && i < 20000; i++) { const s = 0.01 + 0.9 * rnd() ** 1.15, th = (rnd() < 0.5 ? -1 : 1) * (1.6 + 1.5 * rnd()); if (rnd() > flow(s, th)) continue; n++; one(s, th, 0, skin.at(s, th), 1, 7 + 3 * rnd()); }
    for (let i = 0; i < 160; i++) one(0, (rnd() * 2 - 1) * Math.PI, i % 5 < 2 ? 1 : 2, [44 + 14 * rnd(), 0, 0, 0, 0], 1, 4.5 + 3 * rnd());
    for (let i = 0; i < 64; i++) one(rnd() * 0.01, 0, 3, [0, 0, 0, 0, 1], 1, 6);
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [k, a, n] of [['iA', A, 4], ['iB', B, 4], ['iC', C, 3]]) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(a), n)); g.instanceCount = A.length / 4;
    const rt = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }); this.rt = rt(); const one1 = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.solid = one1(); this.flat = one1(); this.mark = one1();
    const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); blank.needsUpdate = true;
    this.u = { tDepth: { value: blank }, uInvVP: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() }, uNF: { value: new THREE.Vector4(1, 40000, 0, 0) }, tSolid: { value: this.solid.texture }, tFlat: { value: this.flat.texture }, tMark: { value: this.mark.texture }, uFull: { value: new THREE.Vector2(4, 4) }, tMist: { value: this.rt.texture }, uLow: { value: new THREE.Vector2(4, 4) }, uFwd: { value: new THREE.Vector3(0, 0, -1) }, uRect: { value: new THREE.Vector4(0, 0, 1, 1) } }; this.vp = new THREE.Matrix4(); this.valid = false;
    const G = { glslVersion: THREE.GLSL3 }, quad = m => { const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; return q; };
    this.puffs = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...G, ...PREMUL, depthTest: false, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...hist.uniforms, ...shared, ...this.u, tPuff: { value: tex.puff } }, vertexShader: VERT, fragmentShader: FRAG })); this.puffs.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.puffs); this.pre = new THREE.Scene(); this.pre.add(quad(new THREE.ShaderMaterial({ ...G, uniforms: this.u, vertexShader: FULLV, fragmentShader: SOLID, depthTest: false, depthWrite: false, blending: THREE.NoBlending })));
    this.marks = new THREE.Scene(); this.marks.add(quad(new THREE.ShaderMaterial({ ...G, uniforms: this.u, vertexShader: FULLV, fragmentShader: MARK, depthTest: false, depthWrite: false, blending: THREE.NoBlending }))); this.over = quad(new THREE.ShaderMaterial({ ...G, ...PREMUL, uniforms: this.u, vertexShader: RECTV, fragmentShader: OVER, depthTest: false })); this.over.renderOrder = 20; this.on = true;
    const ball = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...G, ...NEAREST, uniforms: this.puffs.material.uniforms, defines: { BARE: 1 }, vertexShader: VERT, fragmentShader: FLAT })); ball.frustumCulled = false; this.flats = new THREE.Scene(); this.flats.add(ball, waterFlat);
    this.stamp = quad(new THREE.ShaderMaterial({ ...G, uniforms: this.u, vertexShader: RECTV, fragmentShader: STAMP, transparent: true, colorWrite: false, depthWrite: true, depthTest: true, depthFunc: THREE.LessDepth })); this.stamp.renderOrder = 30; this.stamped = false; this.none1 = blank; this.far = new THREE.Color(60000, 60000, 60000); this.none = new THREE.Color(0, 0, 0);
  }
  reset() { this.valid = false; this.stamped = false; }
  // The part of the picture where water or vapour can be, or none at all. Every drop is born on the skin and then flies by a formula (fell() in
  // history.js), so where the body has been in the last seconds tells how far all of it can have come. Costs some 200 places a frame, no pixels.
  frame() {
    const R = this.u.uRect.value, H = this.hist, now = this.ctx.time, o = this.o, B = this.shared.uBlow.value, b = this.box, since = H.uniforms.uSince.value, wide = this.ctx.creature.finEdges ? 150 : 0; b[0] = b[1] = 1; b[2] = b[3] = 0; if (now < 0.2) { R.set(0, 0, 1, 1); return true; }   // the first pictures draw everything once
    for (let i = 0; i < 16; i++) for (let j = 0; j < 9; j++) {
      const age = AGES[j]; if (now - age < since) break; H.at(0.005 + i * 0.066, now - age, o); if (o[3] < 0) continue; const x = o[0], y = o[1], z = o[2], vx = o[4], vy = o[5], vz = o[6];
      for (let w = age > 5.6 ? 1 : 0; w < 2; w++) { const k = w ? 0.8 : 0.31, h = w ? 0.6 : 0.45, e = (1 - Math.exp(-k * h * age)) / (k * h), f = (1 - Math.exp(-k * age)) / k, py = y + vy * 0.85 * f - 9.81 / k * (age - f); if (py < o[7] - 160) continue; this.cover(x + vx * 0.85 * e, py, z + vz * 0.85 * e, wide + (w ? 85 + 9 * age : 80 + 10 * age)); }
    }
    for (let q = 0; q < 2; q++) for (let j = 0; j < 9; j++) { const age = AGES[j]; if (now - age < since) break; H.crossed(q, now - age, o); if (o[1] < 0.02) continue; const s = o[0], top = o[2]; H.at(s, now - age, o); const e = q ? 0 : 0.5 * (1 - Math.exp(-0.9 * age)) / 0.9; this.cover(o[0] + o[4] * e, top + 45, o[2] + o[6] * e, 150 + 12 * age); }
    if (B.w && now - B.x < 8) { H.at(B.z, B.x, o); this.cover(o[0] + o[4] * 0.6, o[1] + o[5] * 0.6 + 60, o[2] + o[6] * 0.6, 220); H.at(B.z, B.x + B.y, o); this.cover(o[0] + o[4] * 0.6, o[1] + o[5] * 0.6 + 60, o[2] + o[6] * 0.6, 220); }
    if (b[2] <= b[0] || b[3] <= b[1]) return false; R.set(b[0], b[1], b[2], b[3]); return true;
  }
  // Widens the box by a ball: the two planes through the eye that touch it, for the width and for the height.
  cover(x, y, z, r) {
    const e = this.view.elements, b = this.box, X = e[0] * x + e[4] * y + e[8] * z + e[12], Y = e[1] * x + e[5] * y + e[9] * z + e[13], D = -(e[2] * x + e[6] * y + e[10] * z + e[14]); if (D < -r) return;
    if (X * X + Y * Y + D * D < r * r * 1.1) { b[0] = b[1] = 0; b[2] = b[3] = 1; return; }
    const w = this.lohi; if (!this.side(X, D, r, this.px)) return; const x0 = w[0], x1 = w[1]; if (!this.side(Y, D, r, this.py)) return; b[0] = Math.min(b[0], x0); b[2] = Math.max(b[2], x1); b[1] = Math.min(b[1], w[0]); b[3] = Math.max(b[3], w[1]);
  }
  side(V, D, r, P) {
    const w = this.lohi, l = Math.hypot(V, D), c = Math.atan2(V, D), h = l > r ? Math.asin(r / l) : 4, lo = c - h, hi = c + h, M = 1.55; if (h > 3 || lo < -Math.PI || hi > Math.PI) { w[0] = 0; w[1] = 1; return true; } if (hi < -M || lo > M) return false;
    w[0] = lo < -M ? 0 : Math.max(0, Math.tan(lo) * P * 0.5 + 0.5); w[1] = hi > M ? 1 : Math.min(1, Math.tan(hi) * P * 0.5 + 0.5); return w[1] > w[0];
  }
  // Called once a frame with the final camera, best before the main picture is begun: changing targets in its middle is dear.
  draw(r, camera) {
    const u = this.u, res = this.ctx.U.uRes.value, w = Math.max(4, Math.ceil(res.x / 2)), h = Math.max(4, Math.ceil(res.y / 2)); if (this.rt.width !== w || this.rt.height !== h) { this.rt.setSize(w, h); this.solid.setSize(w, h); this.flat.setSize(w + 1 >> 1, h + 1 >> 1); this.mark.setSize(w, h); u.uFull.value.copy(res); u.uLow.value.set(w, h); this.valid = this.stamped = false; }
    let dt = this.ctx.env.depthTexture; if (dt && (dt.image.width !== res.x || dt.image.height !== res.y)) { dt = null; this.valid = false; } u.tDepth.value = dt || this.none1; // after a resize the sky must remake it first: read now, it would be made at the old size and stay so
    u.uNF.value.set(camera.near, camera.far, dt && this.valid ? 1 : 0, this.stamped ? 1 : 0); this.valid = !!dt; u.uPrevVP.value.copy(this.vp); this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); u.uInvVP.value.copy(this.vp).invert(); camera.getWorldDirection(u.uFwd.value);
    this.view = camera.matrixWorldInverse; this.px = camera.projectionMatrix.elements[0]; this.py = camera.projectionMatrix.elements[5]; const seen = this.on && this.frame(); this.over.visible = this.shown.over && seen; this.stamp.visible = this.shown.stamp && seen; this.stamped = this.on && seen; if (!this.stamped) return; u.tSolid.value = this.none1; const was = r.getRenderTarget(), a = r.autoClear, R = u.uRect.value, x = Math.floor(R.x * w), y = Math.floor(R.y * h), W = Math.max(1, Math.ceil(R.z * w) - x), H = Math.max(1, Math.ceil(R.w * h) - y); for (const t of [this.solid, this.flat, this.mark, this.rt]) { t.scissorTest = true; if (t === this.flat) t.scissor.set(x >> 1, y >> 1, (W >> 1) + 2, (H >> 1) + 2); else t.scissor.set(x, y, W, H); } r.autoClear = false; r.setRenderTarget(this.solid); r.render(this.pre, camera); u.tSolid.value = this.solid.texture; r.setRenderTarget(this.flat); r.setClearColor(this.far, 1); r.clear(true, false, false); r.render(this.flats, camera); r.setRenderTarget(this.mark); r.render(this.marks, camera); r.setRenderTarget(this.rt); r.setClearColor(this.none, 0); r.clear(true, false, false); r.render(this.scene, camera); r.setRenderTarget(was); r.autoClear = a;
  }
}
