// Things that follow the glider with a life of their own: the scarf, and the vapour the wing tips wring from damp air.
import * as THREE from 'three';
import { GLSL_NOISE, U } from '../core/shared.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { V, clamp, smooth } from './kit.js';
const NODES = 14, STEP = 1 / 120;
const wob = (t, s) => Math.sin(t * 1.0 + s) * 0.5 + Math.sin(t * 2.37 + s * 2.1) * 0.3 + Math.sin(t * 5.13 + s * 4.7) * 0.2;

// Two tails of one scarf: chains of points pulled by the wind, held to length, then drawn as woven strips by the vertex shader.
export class Scarf {
  constructor(shared) {
    this.tails = [{ root: V(-0.034, 0.332, -0.800), len: 1.75, w: 0.125, s: 0.3 }, { root: V(0.026, 0.330, -0.795), len: 1.20, w: 0.115, s: 2.9 }];
    for (const t of this.tails) { t.x = Array.from({ length: NODES }, () => V()); t.o = Array.from({ length: NODES }, () => V()); t.out = Array.from({ length: NODES }, () => V()); }
    this.a = V(); this.b = V(); this.wind = V(); this.q = new THREE.Quaternion(); this.left = 0; this.time = 0; this.fresh = true;
    const P = [], I = [], strip = (NU, NW) => this.tails.forEach((t, k) => { const o = P.length / 3; for (let i = 0; i <= NU; i++) for (let j = 0; j <= NW; j++) P.push(i / NU, j / NW * 2 - 1, k); for (let i = 0; i < NU; i++) for (let j = 0; j < NW; j++) { const a = o + i * (NW + 1) + j, b = a + NW + 1; I.push(a, b, a + 1, b, b + 1, a + 1); } });
    strip(44, 10); const fine = I.length; strip(16, 2);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setIndex(I); g.userData = { close: [0, fine], afar: [0, fine], chase: [fine, I.length - fine] };
    this.uniforms = { ...LIGHT_UNIFORMS, ...shared, uNode: { value: [...this.tails[0].out, ...this.tails[1].out] }, uFlap: { value: new THREE.Vector4(0, 1, 0, 0) } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG }));
    // The same strip again for the shadow map; it must not hold the map it is drawn into.
    const { tShade, ...rest } = this.uniforms; this.caster = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, colorWrite: false, uniforms: rest, vertexShader: VERT, fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }' })); this.caster.frustumCulled = false;
  }
  reset() { this.fresh = true; this.left = 0; this.time = 0; }
  update(dt, quat, vel, speed) {
    this.q.copy(quat).invert();
    if (this.fresh) { for (const t of this.tails) for (let i = 0; i < NODES; i++) { t.x[i].copy(t.root).add(this.a.set(0, 0.012 * i, i * t.len / (NODES - 1))).applyQuaternion(quat); t.o[i].copy(t.x[i]); } this.fresh = false; }
    this.left += dt; let n = 0; while (this.left > STEP * 0.5 && n++ < 12) { this.left -= STEP; this.time += STEP; this.step(quat, vel, speed); }
    for (const t of this.tails) for (let i = 0; i < NODES; i++) t.out[i].copy(t.x[i]).applyQuaternion(this.q);
    this.uniforms.uFlap.value.set(this.time * (7 + speed * 0.16), clamp(speed / 62, 0.4, 2), 0, 0);
  }
  step(quat, vel, speed) {
    const h = STEP, time = this.time, drag = 9.0;
    for (const t of this.tails) {
      const seg = t.len / (NODES - 1); t.x[0].copy(t.root).applyQuaternion(quat); t.o[0].copy(t.x[0]);
      for (let i = 1; i < NODES; i++) {
        const x = t.x[i], o = t.o[i], f = i / (NODES - 1), ph = time * (6 + speed * 0.10) - f * 5.5 + t.s, amp = speed * (0.10 + 0.20 * f);
        this.wind.copy(vel).multiplyScalar(-1); this.a.set(wob(ph, 0.7) * amp, wob(ph * 0.83, 4.1) * amp * 0.75 + speed * 0.10, 0).applyQuaternion(quat); this.wind.add(this.a);
        this.b.copy(x).sub(o).multiplyScalar(1 / h); const vx = this.b; // cloth is light: it nearly moves with the air, held back only by its length
        this.a.copy(this.wind).sub(vx).multiplyScalar(drag); this.a.y -= 9.8; o.copy(x); x.addScaledVector(vx, h * 0.985).addScaledVector(this.a, h * h);
      }
      for (let k = 0; k < 5; k++) for (let i = 1; i < NODES; i++) {
        const p = t.x[i - 1], x = t.x[i]; this.a.copy(x).sub(p); const l = this.a.length() || 1e-6, c = (l - seg) / l; if (i === 1) x.addScaledVector(this.a, -c); else { x.addScaledVector(this.a, -c * 0.62); p.addScaledVector(this.a, c * 0.38); }
      }
      // Keep it off the pilot's back, the bedroll and the rear hoop.
      for (let i = 1; i < NODES; i++) { const x = t.x[i]; this.a.copy(x).applyQuaternion(this.q); const lo = 0.338 + 0.03 * smooth(-0.35, -0.05, this.a.z) + 0.10 * smooth(0.15, 0.40, this.a.z); if (this.a.y < lo && Math.abs(this.a.x) < 0.45) { this.a.y = lo; x.copy(this.a).applyQuaternion(quat); } }
    }
  }
}
const VERT = /* glsl */`
uniform vec3 uNode[${NODES * 2}]; uniform vec4 uFlap; uniform vec4 uBody; uniform mat4 uShadeM; varying vec3 vW, vN, vSC; varying vec3 vT;
vec3 node(float t, int k) { float f = clamp(t, 0.0, 1.0) * ${(NODES - 1).toFixed(1)}; int i = int(min(floor(f), ${(NODES - 2).toFixed(1)})), o = k * ${NODES}; float u = f - float(i); vec3 b = uNode[o + i], c = uNode[o + i + 1], a = i > 0 ? uNode[o + i - 1] : 2.0 * b - c, d = i < ${NODES - 2} ? uNode[o + i + 2] : 2.0 * c - b;
  return 0.5 * (2.0 * b + (c - a) * u + (2.0 * a - 5.0 * b + 4.0 * c - d) * u * u + (3.0 * b - a - 3.0 * c + d) * u * u * u); }
vec3 place(float t, float s, int k) {
  float kf = float(k); vec3 p = node(t, k), d = normalize(node(t + 0.02, k) - node(t - 0.02, k)); float ph = uFlap.x - t * 11.0 + kf * 2.3;
  float tw = 0.25 + kf * 0.5 + sin(ph * 0.55) * 0.9 * t + sin(ph * 0.31 + 1.0) * 0.5 * t; vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), d)), u = cross(d, r), wd = r * cos(tw) + u * sin(tw), nn = cross(d, wd);
  float w = (k == 0 ? 0.092 : 0.082) * (0.90 + 0.10 * sin(t * 17.0 + kf * 3.0)) * (0.26 + 0.74 * smoothstep(-0.01, 0.20, t)); p += wd * s * w * (1.0 - 0.10 * abs(sin(ph * 0.7))) + nn * (sin(ph) * 0.040 + sin(ph * 1.9 + s * 1.2) * 0.014) * t * uFlap.y + nn * s * s * w * 0.30 * sin(ph * 0.43 + 2.0) + nn * (0.017 * sin(s * 4.6 + 1.6 * sin(t * 4.0 + kf) + ph * 0.12) + 0.007 * sin(s * 11.0 - t * 6.0)) * (1.0 - 0.45 * t) * smoothstep(-0.02, 0.16, t);
  p.x += uBody.x * 0.13 * smoothstep(0.35, 0.0, t); return p;
}
void main() { int k = int(position.z + 0.5); float t = position.x, s = position.y; vec3 p = place(t, s, k), a = place(t + 0.01, s, k) - place(t - 0.01, s, k), b = place(t, s + 0.05, k) - place(t, s - 0.05, k);
  vec3 n = normalize(cross(a, b)); vT = position; vSC = (uShadeM * vec4(p, 1.0)).xyz; vW = (modelMatrix * vec4(p, 1.0)).xyz; vN = mat3(modelMatrix) * n; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const FRAG = GLSL_NOISE + GLSL_LIGHT + /* glsl */`
varying vec3 vW, vN, vSC; varying vec3 vT; uniform highp sampler2DShadow tShade; uniform float uShadeR;
void main() {
  float px = fwidth(vT.y), end = vT.x; float fr = fract(vT.y * 6.0 + 0.5); if (end > 0.95 && px < 0.12 && abs(fr - 0.5) > 0.36 - (end - 0.95) * 2.0) discard;
  vec3 n = normalize(vN), v = normalize(uCamPos - vW); if (dot(n, v) < 0.0) n = -n; vec2 q = vec2(vT.x * 14.0, vT.y) + vT.z * 9.0;
  float k = shFbm(q * vec2(1.3, 2.0)), rib = sin(vT.y * 95.0) * (1.0 - smoothstep(0.01, 0.05, px)); vec3 alb = vec3(0.150, 0.021, 0.014) * (0.72 + 0.6 * k) * (1.0 + 0.16 * rib);
  float band = smoothstep(0.004, 0.0, abs(end - 0.86) - 0.010) + smoothstep(0.004, 0.0, abs(end - 0.90) - 0.005); alb = mix(alb, vec3(0.36, 0.29, 0.20), clamp(band, 0.0, 1.0) * 0.9);
  float nl = dot(n, uSunDir), nv = max(dot(n, v), 0.02), z = vSC.z - 0.03 / uShadeR; vec2 o = 1.6 / vec2(textureSize(tShade, 0));
  float sh = 0.25 * (texture(tShade, vec3(vSC.xy + o, z)) + texture(tShade, vec3(vSC.xy - o, z)) + texture(tShade, vec3(vSC.xy + o * vec2(1.0, -1.0), z)) + texture(tShade, vec3(vSC.xy - o * vec2(1.0, -1.0), z))); if (any(greaterThan(abs(vSC - 0.5), vec3(0.5)))) sh = 1.0; sh *= shCloudShadow(vW); vec3 sun = shSunColor() * sh;
  vec3 c = alb * (sun * (max(nl, 0.0) * 0.9 + max(nl * 0.5 + 0.5, 0.0) * 0.10) + shAmbient(n)) + vec3(0.27, 0.030, 0.014) * 0.42 * (sun * max(-nl, 0.0) * (0.7 + pow(max(dot(-v, uSunDir), 0.0), 3.0)) + shAmbient(-n) * 0.5);
  c += (alb * 1.5 + 0.02) * (sun * 0.35 + shAmbient(n)) * pow(1.0 - nv, 3.5) * 0.7; gl_FragColor = vec4(shAtmosphere(c, vW), 1.0);
}`;

const SAMPLES = 40, GAP = 0.9;
export class Vapour {
  constructor(ctx) {
    this.ctx = ctx; this.warm = 6; this.heads = [V(), V()]; this.pts = [0, 1].map(() => Array.from({ length: SAMPLES }, () => ({ p: V(), s: 0, age: 9, d: 0 })));
    const g = new THREE.BufferGeometry(), nv = SAMPLES * 2 * 2; this.pos = new Float32Array(nv * 3); this.dir = new Float32Array(nv * 3); this.dat = new Float32Array(nv * 4);
    const I = []; for (let k = 0; k < 2; k++) for (let i = 0; i < SAMPLES - 1; i++) { const a = (k * SAMPLES + i) * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const at = (n, a, s) => { const b = new THREE.BufferAttribute(a, s); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, b); return b; };
    this.bufs = [at('position', this.pos, 3), at('aDir', this.dir, 3), at('aDat', this.dat, 4)]; g.setIndex(I);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, uRes: U.uRes },
      vertexShader: /* glsl */`attribute vec3 aDir; attribute vec4 aDat; uniform vec2 uRes; varying vec3 vW; varying vec4 vD; void main() {
        vec3 e = cameraPosition - position, v = normalize(e), s = normalize(cross(aDir, v)); float px = length(e) * 2.0 / (projectionMatrix[1][1] * uRes.y), w = max(aDat.y, px * 2.2); // never thinner than the screen can show: what is narrower fades
        vW = position + s * aDat.x * w; vD = aDat; vD.z *= aDat.y / w; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
      fragmentShader: GLSL_NOISE + GLSL_LIGHT + /* glsl */`varying vec3 vW; varying vec4 vD; void main() {
        // Shreds of mist wrung out of damp air: they come in puffs, wander off the line and are gone within a wing span or two. No bright core, no edge.
        float x = vD.x, wn = (shNoise(vec2(vD.w * 0.33, 2.0)) - 0.5) * 0.9, g = max(exp(-(x - wn) * (x - wn) * 5.5) - 0.03, 0.0) * (1.0 - x * x), n = shFbm(vec2(vD.w * 0.42, x * 1.1 + 4.0)), puff = smoothstep(0.34, 0.66, shNoise(vec2(vD.w * 0.21, 9.0)));
        float near = smoothstep(2.0, 9.0, length(vW - uCamPos)), a = clamp(vD.z * g * smoothstep(0.28, 0.75, n) * (0.25 + 0.75 * puff) * 0.75, 0.0, 0.5) * near;
        vec3 v = normalize(uCamPos - vW); float m = max(dot(-v, uSunDir), 0.0); vec3 c = shSunColor() * shCloudShadow(vW) * (0.24 + 0.45 * pow(m, 5.0)) + shAmbient(vec3(0.0, 1.0, 0.0));
        gl_FragColor = vec4(shAtmosphere(c, vW), 1.0) * a; }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; this.t = V(); this.reset();
  }
  reset() { this.fresh = true; for (const k of this.pts) for (const q of k) { q.s = 0; q.age = 9; q.d = 0; } this.dat.fill(0); }
  // tips: world positions, amount 0..1
  update(dt, tips, amount) {
    let any = 0;
    for (let k = 0; k < 2; k++) {
      const list = this.pts[k], tip = tips[k];
      if (this.fresh) for (const q of list) { q.p.copy(tip); q.s = 0; }
      const head = list[0]; for (const q of list) q.age += dt;
      if (list[1].p.distanceToSquared(tip) > GAP * GAP) { const last = list.pop(); last.p.copy(tip); last.s = amount[k]; last.age = 0; last.d = head.d + head.p.distanceTo(tip); list.unshift(last); } else { head.p.copy(tip); head.d = list[1].d + list[1].p.distanceTo(tip); head.s = amount[k]; head.age = 0; }
      for (let i = 0; i < SAMPLES; i++) {
        const q = list[i], a = list[Math.max(i - 1, 0)].p, b = list[Math.min(i + 1, SAMPLES - 1)].p, o = (k * SAMPLES + i) * 2, w = 0.10 + 1.30 * Math.sqrt(q.age); this.t.copy(b).sub(a); if (this.t.lengthSq() < 1e-8) this.t.set(0, 0, 1);
        const al = q.s * smooth(SAMPLES - 1, SAMPLES * 0.45, i) * smooth(0, 0.05, q.age) * Math.exp(-q.age * 5); any = Math.max(any, al);
        for (let s = 0; s < 2; s++) { const v = o + s; this.pos[v * 3] = q.p.x; this.pos[v * 3 + 1] = q.p.y; this.pos[v * 3 + 2] = q.p.z; this.dir[v * 3] = this.t.x; this.dir[v * 3 + 1] = this.t.y; this.dir[v * 3 + 2] = this.t.z; this.dat[v * 4] = s * 2 - 1; this.dat[v * 4 + 1] = w; this.dat[v * 4 + 2] = al; this.dat[v * 4 + 3] = q.d; }
      }
    }
    this.fresh = false; for (const b of this.bufs) b.needsUpdate = true; this.mesh.visible = any > 0.004 || this.warm-- > 0; // drawn a few times unseen while loading, so its shader is ready
  }
}
