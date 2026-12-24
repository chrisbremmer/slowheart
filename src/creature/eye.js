// The eyes: a wet ball with a cornea over a sunken iris, heavy lids that fold round it, and a slow gaze that follows the player.
import * as THREE from 'three';
import { GLSL_NOISE } from '../core/shared.js';
import { LIGHT_UNIFORMS } from '../env/lighting.js';
import { L, EYE, prof, basePoint, sstep } from './shape.js';
import { CU, GLSL_BODY, GLSL_WET, hideMaterial } from './hide.js';
const RB = 9.4, SINK = -4.3, TAU = Math.PI * 2;

export class Eyes {
  constructor(creature) {
    this.c = creature; this.object = new THREE.Group(); this.eyes = [1, -1].map(side => this.make(side)); this.tmp = new THREE.Vector3(); this.reset();
  }
  make(side) {
    const o = basePoint(EYE.z, EYE.th * side, new Float64Array(6)), N = new THREE.Vector3(o[3], o[4], o[5]), P = new THREE.Vector3(o[0], o[1], 0);       // third axis: toward the head
    const Z = new THREE.Vector3(0, 0, -1); Z.addScaledVector(N, -Z.dot(N)).normalize(); const Y = new THREE.Vector3().crossVectors(N, Z).normalize(); if (Y.y < 0) Y.negate();
    const uni = { uLook: { value: new THREE.Vector3(0, 0, 1) }, uLid: { value: 0 } }, C = P.clone().addScaledVector(N, SINK);
    this.object.add(this.ball(C, Z, Y, N, uni), this.lids(side, P, Z, Y, N, uni)); return { side, Z, Y, N, C, uni, look: new THREE.Vector3(0, 0, 1) };
  }
  ball(C, Z, Y, N, uni) {
    const g = new THREE.SphereGeometry(1, 72, 40, 0, TAU, 0, Math.PI * 0.58); g.rotateX(Math.PI / 2);
    const m = new THREE.ShaderMaterial({ uniforms: { ...LIGHT_UNIFORMS, ...CU, ...uni, uC: { value: C }, uZ: { value: Z }, uY: { value: Y }, uN: { value: N } }, side: Y.clone().cross(N).dot(Z) < 0 ? THREE.FrontSide : THREE.BackSide,
      vertexShader: GLSL_BODY + /* glsl */`uniform vec3 uC, uZ, uY, uN, uLook; varying vec3 vW, vD, vZ, vY, vN; void main() { SpineFrame f = crFrame(${(EYE.z / L).toFixed(7)}); vD = position; vZ = crDir(f, uZ); vY = crDir(f, uY); vN = crDir(f, uN);
        float k = dot(position, uLook), bulge = ${RB.toFixed(2)} + 0.95 * smoothstep(0.80, 0.97, k); vW = crWorld(f, uC) + (vZ * position.x + vY * position.y + vN * position.z) * bulge; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
      fragmentShader: GLSL_NOISE + GLSL_WET + /* glsl */`uniform vec3 uLook; uniform float uLid; varying vec3 vW, vD, vZ, vY, vN;
      void main() { vec3 V = normalize(uCamPos - vW), d = normalize(vD), g = normalize(uLook), v = vec3(dot(V, vZ), dot(V, vY), dot(V, vN)), l = vec3(dot(uSunDir, vZ), dot(uSunDir, vY), dot(uSunDir, vN));
        float k = dot(d, g), cor = smoothstep(0.80, 0.90, k); vec3 e1 = normalize(cross(vec3(0.0, 1.0, 0.0), g)), e2 = cross(g, e1);
        // The cornea stands proud of the ball, so its rim turns outward and its middle faces the gaze.
        vec3 n = normalize(d + (d - g * k) * 0.55 * smoothstep(0.80, 0.86, k) * smoothstep(0.985, 0.86, k)); n = normalize(n + 0.012 * (vec3(shNoise(d * 34.0), shNoise(d * 34.0 + 9.0), 0.0) - 0.5) * (1.0 - cor));
        // Look through the water-clear front to an iris lying deeper inside.
        vec3 r = refract(-v, n, 0.75); float t = max((k * 1.05 - 0.80) / max(-dot(r, g), 0.15), 0.0); vec3 q = d * 1.05 + r * t; vec2 i = vec2(dot(q, e1), dot(q, e2)) / 0.50; float ir = length(i), ia = atan(i.y, i.x);
        float pup = length(vec2(i.x * 0.72, i.y * (1.25 + 0.5 * smoothstep(0.1, -0.5, i.y)))) + 0.018 * shNoise(vec2(ia * 5.0, 1.0)); float fib = shNoise(vec2(ia * 26.0, ir * 2.5)) * 0.55 + shNoise(vec2(ia * 71.0, ir * 5.0)) * 0.45, crypt = smoothstep(0.55, 0.8, shNoise(vec2(ia * 9.0, ir * 6.0)));
        vec3 iris = mix(vec3(0.17, 0.075, 0.018), vec3(0.42, 0.27, 0.085), smoothstep(0.35, 0.75, fib)); iris = mix(iris, vec3(0.10, 0.15, 0.15), smoothstep(0.62, 0.95, ir + 0.2 * (fib - 0.5))); iris = mix(iris, vec3(0.48, 0.21, 0.04), (1.0 - smoothstep(0.32, 0.52, pup)) * 0.8); iris *= (0.55 + 0.65 * fib) * (1.0 - 0.65 * crypt) * (1.0 - smoothstep(0.80, 1.0, ir) * 0.93); iris *= smoothstep(0.27, 0.31, pup);
        vec3 nw = vZ * n.x + vY * n.y + vN * n.z; float sh = shCloudShadow(vW); vec3 sun = shSunColor() * sh; vec3 rl = refract(-l, g, 0.75); vec2 ca = i - vec2(dot(rl, e1), dot(rl, e2)) * 0.9; float caus = 0.35 + 1.5 * exp(-dot(ca, ca) * 2.2);
        vec3 lit = iris * (sun * max(dot(g, l) * 0.8 + 0.2, 0.0) * caus * 0.6 + shAmbient(vN) * 0.9); lit *= 0.55 + 0.45 * smoothstep(1.02, 0.7, ir);
        float vein = 1.0 - smoothstep(0.0, 0.09, abs(shNoise(d * vec3(9.0, 9.0, 4.0) + 3.0 * shNoise(d * 5.0)) - 0.5)); vec3 white = mix(vec3(0.026, 0.018, 0.016), vec3(0.010, 0.008, 0.008), smoothstep(0.62, 0.85, k)); white = mix(white, vec3(0.060, 0.012, 0.009), vein * 0.5) * (0.7 + 0.6 * shNoise(d * 21.0));
        vec3 wl = white * (sun * max(dot(nw, uSunDir), 0.0) + shAmbient(nw)); vec3 c = mix(wl, lit, smoothstep(0.835, 0.865, k));
        // Lids shade the ball: darkest under the upper one.
        float open = 1.0 - 0.95 * uLid, y = d.y * ${RB.toFixed(1)}, x = d.x * ${RB.toFixed(1)}, w = 1.0 - pow(min(abs(x) / 8.0, 1.0), 2.0), up = 5.6 * open * w - y, dn = y + 4.4 * open * w; float occ = smoothstep(-0.2, 2.6, up) * mix(0.55, 1.0, smoothstep(-0.2, 1.4, dn)); c *= mix(0.12, 1.0, occ);
        float nv = max(dot(nw, V), 0.02), F = 0.026 + 0.974 * pow(1.0 - nv, 5.0); vec3 R = reflect(-V, nw), h = normalize(uSunDir + V); vec3 mir = crMirror(R); mir *= mix(0.05, 1.0, smoothstep(-0.3, 1.2, up + R.y * -1.5));
        c = c * (1.0 - F) + mir * F * 1.25 + sun * min(crGgx(max(dot(nw, h), 0.0), 0.0045) * 0.25 * 0.03, 40.0) * smoothstep(0.0, 0.1, dot(nw, uSunDir)) * smoothstep(0.0, 0.8, up);
        float tear = smoothstep(0.55, 0.15, dn) + 0.6 * smoothstep(0.45, 0.1, up); c += tear * crMirror(reflect(-V, normalize(nw + vY * 0.7))) * 0.16;
        gl_FragColor = vec4(shAtmosphere(c, vW), 1.0); }` });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; return mesh;
  }
  // A skirt of skin from the lid's edge out to the cheek. Two poses, open and shut; the shader slides between them.
  lids(side, P, Z, Y, N, uni) {
    const A = 176, R = 58, H = this.c.height, n = (A + 1) * (R + 1), o = new Float64Array(6), smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k / 4; };
    const grid = shut => { const out = new Float32Array(n * 3), st = new Float32Array(n * 2), ao = new Float32Array(n);
      for (let i = 0, k = 0; i <= A; i++) for (let j = 0; j <= R; j++, k++) {
        const a = i / A * TAU, ca = Math.cos(a), sa = Math.sin(a), rr = j / R, lip = j < 5 ? (5 - j) / 5 : 0, rho = Math.max(0, (j - 5) / (R - 5));
        const bw = 7.9, top = (5.6 - 5.75 * shut), bot = 4.4 - 0.45 * shut * 0, w = Math.abs(ca) ** 0.9 * Math.sign(ca); // almond with a droop at the front corner
        const ix = bw * w, arch = Math.max(0, 1 - (ix / bw) ** 2), iy = (sa > 0 ? top * arch ** 0.8 : -bot * arch ** 0.9) - 0.045 * ix * (1 - shut * 0.4), ex = EYE.r * ca, ey = EYE.r * sa, e = Math.pow(rho, 1.15);
        let x = ix + (ex - ix) * e, y = iy + (ey - iy) * e; const r2 = x * x + y * y, over = SINK + Math.sqrt(Math.max((RB + 0.75) ** 2 - r2, 0.01));
        const th = side * (EYE.th - y / Math.max(prof(EYE.z, 0), 1)), body = H(EYE.z + x, th), rim = body * sstep(0.62, 1, rho) + 1.5 * (1 - sstep(0.62, 1, rho));
        let h = smax(over, rim, 3.2), fold = 0; const f = rho * 3.5 + 0.50 * Math.sin(a + 1.0) + 0.26 * Math.sin(a * 2 + 2.2) + 0.12 * Math.sin(a * 5), amp = (0.40 + 0.60 * Math.abs(sa)) * (0.55 + 0.45 * Math.sin(a * 1 + Math.floor(f) * 2.3)), env = sstep(0.03, 0.2, rho) * (1 - sstep(0.78, 0.98, rho)); fold = Math.pow(Math.abs(Math.sin(f * Math.PI)), 0.55); h += env * amp * (1.9 * fold - 0.95) * (sa > 0 ? 1.15 : 0.9);
        h += 0.35 * sstep(0.12, 0, rho) * (1 - lip); h -= lip * lip * 1.5; const sx = 1 + lip * 0.02; x *= sx; y *= sx - lip * 0.05;
        const flat = P.clone().addScaledVector(Z, x).addScaledVector(Y, y).addScaledVector(N, h), z = EYE.z + x; basePoint(z, th, o); const b = sstep(0.45, 0.95, rho), bh = h + 0.03 * sstep(0.9, 1, rho);
        // third component: distance toward the head from the ring at s = z / L
        out[k * 3] = flat.x * (1 - b) + (o[0] + o[3] * bh) * b; out[k * 3 + 1] = flat.y * (1 - b) + (o[1] + o[4] * bh) * b; out[k * 3 + 2] = (flat.z + x) * (1 - b) + o[5] * bh * b; st[k * 2] = z / L; st[k * 2 + 1] = th;
        ao[k] = (0.35 + 0.65 * (env > 0 ? 1 - env * amp * (1 - Math.min(1, fold * 1.25)) : 1)) * (1 - 0.75 * lip); }
      return { out, st, ao }; };
    const O = grid(0), S = grid(1), idx = []; for (let i = 0; i < A; i++) for (let j = 0; j < R; j++) { const a = i * (R + 1) + j, b = a + R + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const nor = new Float32Array(n * 3), full = (g, k) => new THREE.Vector3(g.out[k * 3], g.out[k * 3 + 1], g.out[k * 3 + 2] - g.st[k * 2] * L);
    for (let i = 0; i <= A; i++) for (let j = 0; j <= R; j++) { const k = i * (R + 1) + j, i0 = ((i - 1 + A) % A) * (R + 1) + j, i1 = ((i + 1) % A) * (R + 1) + j, j0 = k - (j > 0 ? 1 : 0), j1 = k + (j < R ? 1 : 0); const v = full(O, i1).sub(full(O, i0)).cross(full(O, j1).sub(full(O, j0))).normalize();
      const bl = sstep(0.88, 1, j / R); if (v.dot(N) < 0 && j > 8) v.negate(); basePoint(O.st[k * 2] * L, O.st[k * 2 + 1], o); v.multiplyScalar(1 - bl).add(new THREE.Vector3(o[3], o[4], o[5]).multiplyScalar(bl)).normalize(); nor.set([v.x, v.y, v.z], k * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(O.out, 3)); g.setAttribute('aShut', new THREE.BufferAttribute(S.out, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('aST', new THREE.BufferAttribute(O.st, 2)); g.setAttribute('aSs', new THREE.BufferAttribute(S.st, 2)); g.setAttribute('aAo', new THREE.BufferAttribute(O.ao, 1)); g.setIndex(idx);
    const la = prof(EYE.z, 3) - EYE.z, m = hideMaterial({ LID: 1 }, GLSL_BODY + /* glsl */`attribute vec3 aShut; attribute vec2 aST, aSs; attribute float aAo; uniform float uLid; varying vec3 vW, vN, vT, vUp, vR, vPose; varying vec2 vST, vLid;
      void main() { vec2 st = mix(aST, aSs, uLid); vec3 p = mix(position, aShut, uLid); SpineFrame f = crFrame(st.x); vec4 x = crAux(st.x); vW = crWorld(f, p); vN = normal; vT = f.tan; vUp = f.up; vR = vec3(p.xy, st.x * ${L.toFixed(1)} + ${la.toFixed(3)}); vST = st; vPose = vec3(x.x * p.x + x.y * p.y + 0.05, max(x.z, 0.8), 0.0); vLid = vec2(1.0, aAo); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`);
    Object.assign(m.uniforms, uni); m.side = THREE.DoubleSide; const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; return mesh;
  }
  reset() { this.t = 0; for (const e of this.eyes) { e.look.set(-0.25, 0, 1).normalize(); e.uni.uLook.value.copy(e.look); e.uni.uLid.value = 0; } }
  world(e, v, f) { return this.tmp.set(0, 0, 0).addScaledVector(f.right, v.x).addScaledVector(f.up, v.y).addScaledVector(f.tan, v.z); }
  step(dt) {
    this.t += dt; const f = this.c.spine.frame(EYE.z / L, this.c.f1), p = this.c.ctx.flight?.pos; if (!p) return;
    for (const e of this.eyes) {
      const w = this.world(e, e.C, f), dx = p.x - f.pos.x - w.x, dy = p.y - f.pos.y - w.y, dz = p.z - f.pos.z - w.z, a = dx * f.right.x + dy * f.right.y + dz * f.right.z, b = dx * f.up.x + dy * f.up.y + dz * f.up.z, c = dx * f.tan.x + dy * f.tan.y + dz * f.tan.z, l = Math.hypot(a, b, c) || 1;
      let x = (a * e.Z.x + b * e.Z.y + c * e.Z.z) / l, y = (a * e.Y.x + b * e.Y.y + c * e.Y.z) / l; const n = (a * e.N.x + b * e.N.y + c * e.N.z) / l, r = Math.hypot(x, y) || 1, lim = Math.min(r, 0.52) * (n > 0 ? 1 : 0.52 / Math.max(Math.min(r, 0.52), 0.01)); x *= lim / r; y *= Math.min(lim, 0.30) / r;
      const k = 1 - Math.exp(-dt / 0.55); e.look.x += (x - e.look.x) * k; e.look.y += (y - e.look.y) * k; e.look.z = Math.sqrt(Math.max(0.1, 1 - e.look.x ** 2 - e.look.y ** 2));
      e.uni.uLook.value.copy(e.look); const b1 = (this.t + (e.side > 0 ? 0 : 0.2) + 9.5) % 13.7; e.uni.uLid.value = 0.06 + 0.92 * sstep(0, 0.55, b1) * (1 - sstep(0.75, 1.9, b1));
    }
  }
  // A camera in front of the eye that faces the player.
  view(dist, fov) {
    const p = this.c.ctx.flight.pos, f = this.c.spine.frame(EYE.z / L), at = e => f.pos.clone().add(this.world(e, e.C, f)), dir = (e, v) => this.world(e, v, f).clone(); let e = this.eyes[0]; if (at(this.eyes[1]).distanceTo(p) < at(e).distanceTo(p)) e = this.eyes[1];
    const q = at(e), n = dir(e, e.N), pos = q.clone().addScaledVector(n, dist * 0.93).addScaledVector(dir(e, e.Z), -dist * 0.33).addScaledVector(dir(e, e.Y), dist * 0.12); return { pos, look: q.addScaledVector(n, 5), fov };
  }
}
