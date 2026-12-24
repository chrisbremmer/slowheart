// The eyes: wet dome, an iris with real depth behind it, and a gaze that slowly finds the player.
import * as THREE from 'three';
import { EYE, L, sectionRadius } from './shape.js';
import { LIT_UNIFORMS, GLSL_LIT } from './common.js';

const R = 13.4, IRIS = 8.3;
const VERT = /* glsl */`uniform mat3 uGaze, uHead; uniform vec3 uEye; varying vec3 vW, vN, vP, vH;
void main() { vec3 p = normalize(position); float c = acos(clamp(p.z, -1.0, 1.0)); float b = 1.15 * smoothstep(0.62, 0.0, c); vec3 q = p * (${R.toFixed(2)} + b); vP = q; vec3 n = normalize(p + vec3(p.xy, 0.0) * 0.10 * smoothstep(0.62, 0.0, c)); vN = uGaze * n; vec3 w = uGaze * q; vH = transpose(uHead) * w; vW = uEye + w; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const FRAG = GLSL_LIT + /* glsl */`
uniform mat3 uGaze, uHead; uniform float uLid, uPupil; varying vec3 vW, vN, vP, vH;
void main() {
  vec3 N = normalize(vN), V = normalize(uCamPos - vW); mat3 gi = transpose(uGaze); vec3 n = gi * N, v = gi * V, l = gi * uSunDir; float d = length(uCamPos - vW), fine = 1.0 - smoothstep(150.0, 600.0, d);
  // look through the dome to the iris, which lies well behind it
  vec3 r = refract(-v, n, 1.0 / 1.34); float zi = 11.15, k = (zi - vP.z) / min(r.z, -0.05); vec2 h = vP.xy + r.xy * max(k, 0.0); float rr = length(h) / ${IRIS.toFixed(2)}, an = atan(h.y, h.x), limb = smoothstep(1.02, 0.86, rr);
  float f1 = shNoise(vec2(an * 21.0, rr * 2.2)), f2 = shNoise(vec2(an * 58.0 + 3.0 * f1, rr * 4.0 + 7.0)), f3 = shNoise(vec2(an * 7.0, rr * 9.0 + 2.0)), crypt = smoothstep(0.55, 0.8, shNoise(vec2(an * 13.0 + f1, rr * 6.0)));
  vec2 pp = vec2(h.x * 0.62, h.y * 1.25 - 0.16 * h.x * h.x * 0.12); float pr = length(pp) - uPupil + 0.12 * (f1 - 0.5), pupil = smoothstep(0.10, -0.12, pr), ruff = exp(-pow((pr - 0.42) / 0.30, 2.0));
  vec3 ic = mix(vec3(0.050, 0.030, 0.014), vec3(0.150, 0.098, 0.042), f2 * 0.75 + 0.25 * f3); ic = mix(ic, vec3(0.026, 0.044, 0.056), smoothstep(0.38, 0.85, rr) * 0.9); ic *= 0.45 + 0.85 * f1 * f2 + 0.35 * f3; ic *= 1.0 - 0.55 * crypt; ic = mix(ic, vec3(0.120, 0.055, 0.018), 0.45 * ruff); ic *= mix(0.16, 1.0, smoothstep(1.0, 0.72, rr));
  // the dome gathers light on the far side of the iris
  float gather = 0.35 + 1.5 * pow(max(0.0, dot(normalize(h + 1e-4), -normalize(l.xy + 1e-4))), 2.0) * smoothstep(0.15, 0.9, rr) * length(l.xy);
  vec2 e = vH.xy; float up = step(0.0, e.y), op = length(e / vec2(${EYE.w.toFixed(2)}, mix(${EYE.hl.toFixed(2)}, ${EYE.hu.toFixed(2)}, up))), lidAO = mix(1.0, 0.10, smoothstep(0.42, 1.05, op) * (0.45 + 0.55 * up)); 
  float sun = shCloudShadow(vW) * mix(1.0, selfShadow(vW, N), 0.7) * smoothstep(0.02, 0.35, dot(N, uSunDir) + 0.1); vec3 S = shSunColor() * sun, amb = shAmbient(N) * lidAO;
  vec3 iris = mix(ic * (S * gather * 0.55 + amb * 0.9), vec3(0.002, 0.002, 0.003), pupil);
  // white of the eye is dark, stained brown, with veins
  vec3 q = vP * 0.35; float ve = smoothstep(0.42, 0.5, abs(shFbm(q * vec3(1.0, 2.2, 1.0) + 4.0) * 2.0 - 1.0) * -1.0 + 0.55) * fine; vec3 sc = mix(vec3(0.014, 0.011, 0.011), vec3(0.006, 0.005, 0.006), shFbm(q * 1.3)); sc = mix(sc, vec3(0.045, 0.012, 0.010), ve * 0.12); sc = mix(sc, vec3(0.050, 0.022, 0.020), smoothstep(0.80, 1.1, op) * 0.6);
  vec3 white = sc * (S * max(dot(N, uSunDir) * 0.8 + 0.2, 0.0) + amb); vec3 col = mix(white, iris, limb * step(vP.z, 40.0) * smoothstep(0.0, 4.0, vP.z));
  col = mix(col, (vec3(0.20, 0.17, 0.16) * (0.6 + 0.6 * shFbm(vH * 0.5))) * (S * 0.5 + amb), 0.82 * smoothstep(0.4, -0.4, e.x - mix(-14.0, 13.0, uLid))); // inner lid sweeps across now and then
  vec3 Nw = normalize(N + uHead * vec3(shNoise(vH.xy * 0.55 + 3.0) - 0.5, shNoise(vH.xy * 0.55 + 11.0) - 0.5, 0.0) * 0.045 * fine), Rf = reflect(-V, Nw); float nv = max(dot(Nw, V), 0.0), hood = mix(1.0, 0.25, smoothstep(0.35, 0.95, op * up + 0.25 * max(0.0, dot(Rf, uHead[1]))));
  col += shSky(Rf) * fres(nv, 0.035, 0.03) * hood * 1.1 + min(S * sunSpec(Nw, V, uSunDir, 0.11, 0.04), vec3(90.0));
  float tear = smoothstep(0.80, 0.93, op) * (1.0 - smoothstep(0.96, 1.08, op)) * (1.0 - up); col += tear * (shSky(normalize(Rf + uHead[1] * 0.6)) * 0.10 + S * 0.010) * (0.5 + 0.5 * shNoise(vec2(vH.x * 1.3, 2.0))); col *= mix(1.0, 0.25, smoothstep(0.90, 1.12, op));
  gl_FragColor = vec4(shAtmosphere(max(col, 0.0), vW), 1.0);
}`;
export class Eyes {
  constructor(creature, group) {
    this.c = creature; const g = new THREE.SphereGeometry(1, 72, 54); g.rotateX(Math.PI / 2); g.boundingSphere = null;
    this.eyes = [1, -1].map(side => { const u = { uGaze: { value: new THREE.Matrix3() }, uHead: { value: new THREE.Matrix3() }, uEye: { value: new THREE.Vector3() }, uLid: { value: 0 }, uPupil: { value: 1.9 } }; const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...LIT_UNIFORMS, ...u }, vertexShader: VERT, fragmentShader: FRAG })); m.frustumCulled = false; group.add(m); return { side, u, yaw: 0, pitch: 0, center: new THREE.Vector3(), n: new THREE.Vector3(), x: new THREE.Vector3(), y: new THREE.Vector3() }; });
    this.f = creature.spine.constructor.makeFrame(); this.v = new THREE.Vector3(); this.q = new THREE.Vector3(); this.reset();
  }
  reset() { this.t = 0; for (const e of this.eyes) { e.yaw = e.pitch = 0; } this.pose(); }
  // Head axes at the socket: x toward the tail, y up the head, z straight out. The eye rides in them.
  pose() {
    const f = this.c.spine.frame(EYE.a / L, this.f), c = Math.cos(EYE.theta), s0 = Math.sin(EYE.theta), R0 = sectionRadius(EYE.a, EYE.theta) * f.scale;
    for (const e of this.eyes) {
      const s = s0 * e.side; e.n.copy(f.up).multiplyScalar(c).addScaledVector(f.right, s).addScaledVector(f.tan, 0.10).normalize(); e.x.copy(f.tan).negate(); e.x.addScaledVector(e.n, -e.x.dot(e.n)).normalize(); e.y.crossVectors(e.n, e.x); if (e.y.dot(f.up) < 0) e.y.negate();
      const ct = Math.cos(EYE.tilt), st = Math.sin(EYE.tilt); this.v.copy(e.x).multiplyScalar(ct).addScaledVector(e.y, -st); e.y.multiplyScalar(ct).addScaledVector(e.x, st); e.x.copy(this.v);
      e.center.copy(f.pos).addScaledVector(f.up, c * R0).addScaledVector(f.right, s * R0).addScaledVector(e.n, 3.4 - R);
      const h = e.u.uHead.value; h.set(e.x.x, e.y.x, e.n.x, e.x.y, e.y.y, e.n.y, e.x.z, e.y.z, e.n.z); e.u.uEye.value.copy(e.center);
      const z = this.v.copy(e.n).multiplyScalar(Math.cos(e.yaw) * Math.cos(e.pitch)).addScaledVector(e.x, Math.sin(e.yaw) * Math.cos(e.pitch)).addScaledVector(e.y, Math.sin(e.pitch)).normalize(), x = this.q.copy(e.x).addScaledVector(z, -e.x.dot(z)).normalize(), yx = z.y * x.z - z.z * x.y, yy = z.z * x.x - z.x * x.z, yz = z.x * x.y - z.y * x.x;
      e.u.uGaze.value.set(x.x, yx, z.x, x.y, yy, z.y, x.z, yz, z.z);
    }
  }
  step(dt) {
    this.t += dt; const p = this.c.ctx.flight?.pos; if (!p) return; const k = 1 - Math.exp(-dt * 1.3);
    for (const e of this.eyes) { this.v.copy(p).sub(e.center); const z = this.v.dot(e.n), x = this.v.dot(e.x), y = this.v.dot(e.y), see = z > 0, yaw = see ? Math.atan2(x, z) : 0, pit = see ? Math.atan2(y, Math.hypot(x, z)) : 0; e.yaw += (Math.max(-0.42, Math.min(0.42, yaw)) - e.yaw) * k; e.pitch += (Math.max(-0.16, Math.min(0.16, pit)) - e.pitch) * k; }
    const c = (this.t + 3.2) % 11.5, lid = c < 2.4 ? Math.sin(Math.PI * c / 2.4) ** 2 : 0; for (const e of this.eyes) { e.u.uLid.value = lid; e.u.uPupil.value = 1.95 + 0.14 * Math.sin(this.t * 0.7); }
  }
  view(dist, fov) { const e = this.eyes[0], look = e.center.clone().addScaledVector(e.n, R - 1); return { pos: look.clone().addScaledVector(e.n, dist).addScaledVector(e.x, -dist * 0.16).addScaledVector(e.y, -dist * 0.10), look, fov }; }
}
