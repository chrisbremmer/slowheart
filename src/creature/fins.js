// Membrane fins. Two long pectorals hang from a chain of joints that each follow the one before with a delay;
// the dorsal, ventral and tail ribbons take their outer edge from further back along the spine, so they trail by themselves.
import * as THREE from 'three';
import { GLSL_NOISE, SPINE_N } from '../core/shared.js';
import { LIGHT_UNIFORMS } from '../env/lighting.js';
import { L, FIN, prof, basePoint, sstep } from './shape.js';
import { CU, GLSL_BODY, GLSL_WET } from './hide.js';
export const SPAN = 238, NODES = 13;
const PI = Math.PI;

// Shared look: thick wet hide at the root and along the rays, thin blood-red skin between them that the sun shines through.
const FIN_F = GLSL_NOISE + GLSL_WET + /* glsl */`
uniform sampler2D uWrinkle, uPore, uWater;
varying vec3 vW, vN; varying vec4 vF; varying vec3 vG; // vF: along the rays 0..1, across the rays (ray number), thickness 0..1, wetness.  vG: metres along, metres out, seed
void main() {
  float out_ = vF.x, id = floor(vF.y), fr = vF.y - id, h0 = shHash(vec2(id, vG.z)), h1 = shHash(vec2(id + 1.0, vG.z));
  // Ragged rim: skin torn back between the ray tips, a few long splits.
  float tear = 0.020 + 0.055 * sin(fr * 3.14159) + 0.05 * (shFbm(vG.xy * 0.16 + vG.z) - 0.35) + 0.16 * step(0.86, h0) * smoothstep(0.30, 0.0, abs(fr - 0.5)); if (out_ > 1.0 - tear * smoothstep(0.02, 0.25, 1.0 - vF.z)) discard;
  vec3 V = normalize(uCamPos - vW), n0 = normalize(vN); vec3 ng = cross(dFdx(vW), dFdy(vW)); if (dot(n0, ng) < 0.0) n0 = -n0;
  // Rays fork once on the way out.
  float split = smoothstep(0.42, 0.62, out_), a = min(fr, 1.0 - fr), b = abs(fr - 0.5), wr = mix(0.095, 0.036, out_); float d = min(a, mix(9.0, b + 0.02, split)), fine = smoothstep(0.75, 0.25, fwidth(vF.y)), ray = mix(wr * 1.7, exp(-d * d / (wr * wr)), fine), slope = -2.0 * d / wr * ray * fine * ((a < b + 0.02 || split < 0.5) ? (fr < 0.5 ? 1.0 : -1.0) : sign(fr - 0.5));
  vec4 w1 = texture2D(uWrinkle, vG.yx / 27.0), w2 = texture2D(uPore, vG.xy / 9.0); vec2 q = vG.xy * 0.11 + 0.9 * vec2(shNoise(vG.xy * 0.09), shNoise(vG.yx * 0.09 + 7.0));
  float v1 = 1.0 - smoothstep(0.0, 0.075, abs(shNoise(q * vec2(1.5, 0.55)) - 0.5)), v2 = 1.0 - smoothstep(0.0, 0.10, abs(shNoise(q * vec2(3.7, 1.6) + 4.0) - 0.5)), vein = max(v1 * 0.9, v2 * 0.55) * smoothstep(1.0, 0.55, out_);
  vec3 tx = normalize(dFdx(vW) + 1e-6), side_ = normalize(cross(n0, vec3(0.0, 1.0, 0.0)) + 1e-4); vec3 px = dFdx(vW), py = dFdy(vW); float ux = dFdx(vF.y), uy = dFdy(vF.y); vec3 r1 = cross(py, n0), r2 = cross(n0, px); float det = dot(px, r1); vec3 gs = (ux * r1 + uy * r2) * sign(det) / max(abs(det), 1e-7); // direction in which the ray number grows
  float gl = length(gs); gs /= max(gl, 1e-5); vec3 al = cross(n0, gs); vec2 g1 = (w1.rg - 0.5) * 2.5, g2 = (w2.rg - 0.5) * 2.5;
  vec3 n = normalize(n0 - gs * (slope * 0.5 * smoothstep(1.4, 0.2, gl * 4.0 * wr * 8.0) + g1.y * 0.45 + g2.x * 0.3) - al * (g1.x * 0.45 + g2.y * 0.3)); if (dot(n, V) < 0.03) n = normalize(n + V * (0.03 - dot(n, V)));
  float thick = clamp(vF.z + ray * 0.42 * (1.0 - 0.6 * out_) + (1.0 - smoothstep(0.0, 0.22, out_)) * 0.5, 0.0, 1.0), wet = vF.w;
  vec3 alb = mix(vec3(0.034, 0.017, 0.015), vec3(0.016, 0.020, 0.026), smoothstep(0.1, 0.6, thick)) * mix(0.6, 1.35, w1.b * 0.6 + w2.b * 0.4); alb = mix(alb, vec3(0.055, 0.048, 0.045), smoothstep(0.62, 0.85, shFbm(vG.xy * 0.05 + 3.0)) * 0.6 * thick);
  float film = clamp(0.35 + 0.65 * wet * smoothstep(0.3, 0.7, w1.a + w1.b * 0.7), 0.0, 1.0), rough = crCalm(n, 0.62), rf = crCalm(n, 0.34); vec3 c = crShade(alb, n, normalize(mix(n, n0, 0.6)), n0, V, vW, rough, rf, film, mix(0.7, 1.0, w1.b), 2.0);
  c = min(c, shSunColor() * 0.07 + shAmbient(n0) * 0.35); // edge-on, the glancing highlight would burn out to a white blade
  // Sunlight through the skin: the thicker the redder, and strongest when looking toward the sun.
  float blot = shFbm(vG.xy * 0.045 + vG.z), rim = smoothstep(0.035, 0.0, 1.0 - tear * smoothstep(0.02, 0.25, 1.0 - vF.z) - out_), depth = rim * 1.6 + thick * 6.5 + 0.55 + vein * 1.3 + (1.0 - w1.b) * 0.8 + 1.7 * smoothstep(0.35, 0.7, blot) + 0.5 * (1.0 - w2.b); vec3 through = exp(-depth * vec3(0.46, 1.02, 2.15)) * vec3(1.0, 0.72, 0.42); float back = max(dot(-n0, uSunDir), 0.0), fwd = pow(max(dot(-V, uSunDir), 0.0), 5.0);
  c += shSunColor() * shCloudShadow(vW) * through * (back * 0.26 + sqrt(back) * fwd * 0.62) + shAmbient(-n0) * through * 0.05; c = clamp(c, 0.0, 40.0);
  gl_FragColor = vec4(shAtmosphere(c, vW), 1.0);
}`;

export class Fins {
  constructor(creature) {
    this.c = creature; this.object = new THREE.Group(); this.lagTex = new THREE.DataTexture(this.lag = new Uint16Array(SPINE_N * 4), SPINE_N, 1, THREE.RGBAFormat, THREE.HalfFloatType); this.lagTex.minFilter = this.lagTex.magFilter = THREE.LinearFilter;
    this.lean = new Float64Array(SPINE_N * 2); this.pecs = [1, -1].map(s => this.pectoral(s)); for (const r of [
      { from: 0.50, to: 1.125, dir: 1, seed: 3, h: [[0.50, 0], [0.545, 20], [0.60, 29], [0.70, 26], [0.80, 33], [0.90, 54], [0.96, 74], [1.0, 80], [1.05, 58], [1.09, 34], [1.125, 5]] },
      { from: 0.64, to: 1.125, dir: -1, seed: 8, h: [[0.64, 0], [0.70, 17], [0.80, 25], [0.89, 44], [0.95, 63], [0.99, 72], [1.04, 52], [1.085, 30], [1.125, 5]] }]) this.object.add(this.ribbon(r)); this.reset();
  }
  ribbon({ from, to, dir, seed, h }) {
    const S = 420, V = 12, n = (S + 1) * (V + 1), a = new Float32Array(n * 4), b = new Float32Array(n * 3), idx = []; const height = s => { let i = 0; while (i < h.length - 2 && s > h[i + 1][0]) i++; return h[i][1] + (h[i + 1][1] - h[i][1]) * sstep(0, 1, (s - h[i][0]) / (h[i + 1][0] - h[i][0])); };
    let num = 0, last = from; for (let i = 0, k = 0; i <= S; i++) { const s = from + (to - from) * i / S; num += (s - last) * L / (6.2 + 3.2 * sstep(0.8, 1, s)); last = s; const r = s < 1 ? prof(s * L, dir > 0 ? 1 : 2) + this.c.height(s * L, dir > 0 ? 0 : PI) * 0.6 : 0; for (let j = 0; j <= V; j++, k++) { a.set([s, j / V, height(s), Math.max(r - 1.2, 0) * dir], k * 4); b.set([num, seed, dir], k * 3); } }
    for (let i = 0; i < S; i++) for (let j = 0; j < V; j++) { const p = i * (V + 1) + j, q = p + V + 1; idx.push(p, q, p + 1, q, q + 1, p + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aR', new THREE.BufferAttribute(a, 4)); g.setAttribute('aQ', new THREE.BufferAttribute(b, 3)); g.setIndex(idx);
    const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...CU, uLag: { value: this.lagTex } }, fragmentShader: FIN_F, vertexShader: GLSL_BODY + /* glsl */`
      attribute vec4 aR; attribute vec3 aQ; uniform sampler2D uLag; varying vec3 vW, vN, vG; varying vec4 vF;
      vec3 at(float s, float v, float h) { float back = h * (0.55 * v + 0.55 * v * v); SpineFrame f = crFrame(min(s + back / ${L.toFixed(1)}, 1.1259)); vec4 l = texture2D(uLag, vec2(clamp(s, 0.0, 1.0) * ${((SPINE_N - 1) / SPINE_N).toFixed(6)} + ${(0.5 / SPINE_N).toFixed(6)}, 0.5));
        float y = aR.w + aQ.z * h * v * 0.93, x = v * v * h * (l.x + 0.10 * sin(s * 61.0 - uTime * 1.25 + aQ.y) + 0.045 * sin(s * 173.0 - uTime * 2.3 + v * 2.0)); return f.pos + (f.right * x + f.up * y) * f.scale; }
      void main() { float s = aR.x, v = aR.y, h = aR.z; vW = at(s, v, h); vec3 ds = at(s + 0.0015, v, h) - vW, dv = at(s, v + 0.03, h + 0.02) - vW; vN = normalize(cross(ds, dv)); vF = vec4(v, aQ.x, 0.10 * (1.0 - v), crAux(s).z); vG = vec3(s * ${L.toFixed(1)}, v * h, aQ.y); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`.replace('uniform sampler2D uLag;', 'uniform sampler2D uLag; uniform float uTime;') });
    const o = new THREE.Mesh(g, m); o.frustumCulled = false; return o;
  }
  // A long blade: stout knuckled leading edge, thin rayed skin behind it.
  pectoral(side) {
    const U = 130, V = 44, n = (U + 1) * (V + 1), a = new Float32Array(n * 4), b = new Float32Array(n * 3), idx = [], uP = Array.from({ length: NODES }, () => new THREE.Vector3()), uQ = Array.from({ length: NODES }, () => new THREE.Vector4());
    for (let i = 0, k = 0; i <= U; i++) { const u = i / U, arm = 0.26 + 0.74 * sstep(0.05, 0.24, u), chord = arm * (40 + 15 * Math.sin(Math.min(u * 3.6, 1.57)) - 45 * u ** 1.25) * Math.sqrt(Math.max(0.0004, 1 - sstep(0.74, 1.0, u) ** 1.6)), lead = (15 * (1 - u) + 5) * (0.55 + 0.45 * arm) + 1.5 * Math.sin(u * 60) * (1 - u * 0.5) * sstep(0.04, 0.15, u) - 26 * u * u;
      for (let j = 0; j <= V; j++, k++) { const c = (j / V) * 2, lower = c > 1, v = lower ? 2 - c : c, w = v * v * (3 - 2 * v) * 0.35 + v * 0.65; const th = (4.6 * (1 - u) ** 0.8 + 1.0) * Math.sqrt(Math.max(0, Math.min(1, v * 9))) * (1 - v) ** 2.4 + 0.10 + 7.5 * (1 - sstep(0.02, 0.17, u)) * Math.sqrt(Math.max(0, Math.min(1, v * 6))) * (1 - v);
        a.set([u, lead - chord * w, th * (lower ? -1 : 1) * (v > 0.995 ? 0.2 : 1), v], k * 4); b.set([Math.min(1, th / 3.2), side, lower ? 1 : 0], k * 3); } }
    for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) { const p = i * (V + 1) + j, q = p + V + 1; idx.push(p, q, p + 1, q, q + 1, p + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aR', new THREE.BufferAttribute(a, 4)); g.setAttribute('aQ', new THREE.BufferAttribute(b, 3)); g.setIndex(idx);
    const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...CU, uP: { value: uP }, uQ: { value: uQ } }, fragmentShader: FIN_F, vertexShader: GLSL_BODY + /* glsl */`
      attribute vec4 aR; attribute vec3 aQ; uniform vec3 uP[${NODES}]; uniform vec4 uQ[${NODES}]; uniform float uTime; varying vec3 vW, vN, vG; varying vec4 vF;
      vec3 spin(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
      vec3 at(float u, float c, float t, float v) { float f = clamp(u, 0.0, 1.0) * ${(NODES - 1).toFixed(1)}; int i = int(min(f, ${(NODES - 2).toFixed(1)})); float k = f - float(i); vec3 b = uP[i], d = uP[i + 1], a = i > 0 ? uP[i - 1] : 2.0 * b - d, e = i < ${NODES - 2} ? uP[i + 2] : 2.0 * d - b; float k2 = k * k, k3 = k2 * k;
        vec3 p = 0.5 * (2.0 * b + (d - a) * k + (2.0 * a - 5.0 * b + 4.0 * d - e) * k2 + (3.0 * b - a - 3.0 * d + e) * k3); vec4 q = uQ[i], r = uQ[i + 1]; if (dot(q, r) < 0.0) r = -r; q = normalize(mix(q, r, k));
        float tp = sqrt(max(0.0, 1.0 - pow(smoothstep(0.74, 1.0, u), 1.6))); t *= mix(0.12, 1.0, tp); float flex = tp * v * v * (1.6 * sin(u * 7.0 - uTime * 1.5) + 0.9 * sin(u * 19.0 - uTime * 2.6 + v * 3.0)) * (0.3 + u) - 5.0 * tp * v * v * u; return p + spin(q, vec3(c, t + flex, 0.0)); }
      void main() { float u = aR.x, v = aR.w; vW = at(u, aR.y, aR.z, v); vec3 du = at(u + 0.008, aR.y, aR.z, v) - at(u - 0.008, aR.y, aR.z, v); float s = aR.z < 0.0 ? -1.0 : 1.0; vec3 dc = at(u, aR.y - 0.5, aR.z, min(v + 0.012, 1.0)) - vW; vec3 nn = normalize(cross(du, dc)) * s; vec3 fore = -normalize(dc); vN = normalize(nn + fore * exp(-v * 16.0) * 1.6) ;
        vF = vec4(v, u * 26.0 + v * (3.0 + 5.0 * u), max(aQ.x * 1.25, (1.0 - smoothstep(0.0, 0.20, u)) * 0.6), crAux(${(FIN.z / L).toFixed(6)}).z); vG = vec3(u * ${SPAN.toFixed(1)}, aR.y, 20.0 + aQ.y); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }` });
    const o = new THREE.Mesh(g, m); o.frustumCulled = false; this.object.add(o); return { side, uP, uQ, q: Array.from({ length: NODES }, () => new THREE.Quaternion()), mesh: o };
  }
  // Where a pectoral wants to be: rooted in the shoulder, swept back, beating slowly.
  root(p, f) {
    const s = p.side, m = this.c.motion, o = basePoint(FIN.z, FIN.th * s, this.o ||= new Float64Array(6)), v = this.v ||= [0, 1, 2, 3, 4].map(() => new THREE.Vector3()), air = sstep(-60, 120, f.pos.y);
    const beat = Math.sin(m.t * 0.52 + (s > 0 ? 0 : 0.5)), droop = 0.40 + 0.20 * beat - 0.30 * air, sweep = 0.62 + 0.10 * Math.sin(m.t * 0.52 - 1.1) - 0.10 * air;
    const base = v[0].copy(f.pos).addScaledVector(f.right, o[0] - o[3] * 19).addScaledVector(f.up, o[1] - o[4] * 19), out = v[1].set(0, 0, 0).addScaledVector(f.right, s * Math.cos(droop) * Math.cos(sweep)).addScaledVector(f.up, -Math.sin(droop) * Math.cos(sweep)).addScaledVector(f.tan, -Math.sin(sweep));
    const fore = v[2].copy(f.tan).addScaledVector(f.up, 0.10 + 0.12 * beat); fore.addScaledVector(out, -fore.dot(out)).normalize(); const nrm = v[3].crossVectors(out, fore).normalize(); if (nrm.dot(f.up) < 0) nrm.negate();
    // Blade frame: x forward along the chord, y through the thickness, z = x cross y (outward or inward by side).
    const z = v[4].crossVectors(fore, nrm); p.flip = z.dot(out) > 0 ? 1 : -1; this.m4 ||= new THREE.Matrix4(); this.m4.makeBasis(fore, nrm, z); (this.qr ||= new THREE.Quaternion()).setFromRotationMatrix(this.m4); return base;
  }
  settle(p, dt) {
    const f = this.c.spine.frame(FIN.z / L, this.c.f1), base = this.root(p, f), seg = SPAN / (NODES - 1), v = this.vv ||= new THREE.Vector3(), k = dt > 0 ? 1 - Math.exp(-dt / 0.17) : 1; this.bend ||= new THREE.Quaternion(); this.ex ||= new THREE.Vector3(1, 0, 0); this.qt ||= new THREE.Quaternion(); this.ey ||= new THREE.Vector3(0, 1, 0); this.b2 ||= new THREE.Quaternion();
    p.q[0].copy(this.qr); this.bend.setFromAxisAngle(this.ex, 0.030 * p.flip); this.b2.setFromAxisAngle(this.ey, 0.040 * p.flip); this.bend.multiply(this.b2);
    for (let i = 1; i < NODES; i++) { this.qt.copy(p.q[i - 1]).multiply(this.bend); if (dt > 0) p.q[i].slerp(this.qt, k); else p.q[i].copy(this.qt); }
    p.uP[0].copy(base); for (let i = 1; i < NODES; i++) { v.set(0, 0, p.flip * seg).applyQuaternion(p.q[i - 1]); p.uP[i].copy(p.uP[i - 1]).add(v); } for (let i = 0; i < NODES; i++) p.uQ[i].set(p.q[i].x, p.q[i].y, p.q[i].z, p.q[i].w);
  }
  reset() { this.lean.fill(0); for (const p of this.pecs) this.settle(p, 0); }
  step(dt) {
    const d = this.c.spine.data, N = SPINE_N * 4, e = this.lean, k = 1 - Math.exp(-dt / 0.9), k2 = 1 - Math.exp(-dt / 0.7);
    for (let i = 0; i < SPINE_N; i++) { const t = N + i * 4, u = 2 * N + i * 4, v = 3 * N + i * 4, rx = d[t + 1] * d[u + 2] - d[t + 2] * d[u + 1], ry = d[t + 2] * d[u] - d[t] * d[u + 2], rz = d[t] * d[u + 1] - d[t + 1] * d[u]; const w = Math.max(-0.6, Math.min(0.6, -(d[v] * rx + d[v + 1] * ry + d[v + 2] * rz) * 0.022)); e[i * 2] += (w - e[i * 2]) * k; e[i * 2 + 1] += (e[i * 2] - e[i * 2 + 1]) * k2; }
    if (this.c.motion.jumpedNow) { for (const p of this.pecs) this.settle(p, 0); } else for (const p of this.pecs) this.settle(p, dt);
  }
  update() { const h = THREE.DataUtils.toHalfFloat; for (let i = 0; i < SPINE_N; i++) this.lag[i * 4] = h(this.lean[i * 2 + 1]); this.lagTex.needsUpdate = true; }
}
