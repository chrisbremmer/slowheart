// The eyes: a wet ball under heavy lids, a dark iris set well back behind the cornea, and a gaze that slowly finds the player.
import * as THREE from 'three';
import { EYE, GLSL_EYE, L } from './shape.js';
import { LIT_UNIFORMS, GLSL_LIT, GLSL_SKIN } from './common.js';

// Everything is worked out in the axes of the head: x out of the side it sits on, y up, z toward the tail.
const VERT = GLSL_EYE + /* glsl */`uniform mat3 uHead; uniform vec3 uEye, uGaze; varying vec3 vL, vW;
void main() { vec3 d = normalize(position); float k = acos(clamp(dot(d, uGaze), -1.0, 1.0)); vL = d * EYE_R * (1.0 + 0.075 * smoothstep(0.66, 0.05, k) * (1.0 - 0.18 * k * k)); vW = uEye + uHead * vL; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const FRAG = GLSL_LIT + GLSL_SKIN + GLSL_EYE + /* glsl */`
uniform mat3 uHead; uniform vec3 uGaze; uniform float uLid, uPupil; varying vec3 vL, vW;
void main() {
  vec3 P = vL / EYE_R, d = normalize(vL), V = normalize(uCamPos - vW), v = V * uHead, s = uSunDir * uHead, g = uGaze; float dist = length(uCamPos - vW), fine = 1.0 - smoothstep(150.0, 600.0, dist), bag = eyeOpen(d * EYE_R);
  vec3 fw, uu; eyeAxes(fw, uu); vec3 ix = normalize(fw - g * dot(fw, g)), iy = cross(ix, g); if (iy.y < 0.0) iy = -iy;
  float k = acos(clamp(dot(d, g), -1.0, 1.0)), lim = smoothstep(0.54, 0.64, k); vec3 cn = normalize(P - g * 0.44), n = normalize(mix(cn, d, smoothstep(0.46, 0.68, k)));
  float ao = mix(0.10, 1.0, smoothstep(0.3, -1.7, bag)), under = smoothstep(0.1, -1.4, bag);
  // what little shows of the white is stained dark brown, with drowned veins
  float vn = abs(shNoise(d * 13.0 + 2.0 * shNoise(d * 7.0)) - 0.5) * 2.0; vec3 sc = mix(vec3(0.0095, 0.0105, 0.0135), vec3(0.0055, 0.0062, 0.0082), smoothstep(0.62, 1.05, k)) * (0.6 + 0.8 * shNoise(d * 5.0)); sc = mix(sc, vec3(0.030, 0.010, 0.009), 0.5 * smoothstep(0.12, 0.0, vn) * fine);
  // through the cornea to the iris plane
  vec3 rf = refract(-v, cn, 1.0 / 1.34); float t = (0.80 - dot(P, g)) / min(dot(rf, g), -0.12); vec3 ip = P + rf * max(t, 0.0); vec2 q = vec2(dot(ip, ix), dot(ip, iy)) / 0.62; float r = length(q), an = atan(q.y, q.x);
  float fib = mix(0.5, shNoise(vec2(an * 24.0, r * 2.2 + 5.0)) * 0.6 + shNoise(vec2(an * 63.0, r * 4.0)) * 0.4, fine), blot = shNoise(q * 3.1 + 3.0), cr = (r - 0.62 - 0.08 * (shNoise(vec2(an * 5.0, 1.0)) - 0.5)) / 0.09, coll = exp(-cr * cr);
  vec3 ir = mix(vec3(0.092, 0.082, 0.070), vec3(0.040, 0.050, 0.064), smoothstep(0.40, 0.88, r)); ir *= 0.35 + 1.25 * fib + 0.40 * coll; ir *= 0.70 + 0.55 * blot; ir *= 1.0 - 0.75 * smoothstep(0.80, 1.0, r);
  vec2 pq = q / vec2(0.50, uPupil - 0.05 * q.x * q.x); float pw = pow(pow(abs(pq.x), 2.3) + pow(abs(pq.y), 2.3), 1.0 / 2.3) + 0.05 * (fib - 0.5); ir = mix(ir * (1.0 - 0.4 * smoothstep(1.5, 1.0, pw)), vec3(0.0016, 0.0018, 0.0024), smoothstep(1.05, 0.96, pw));
  vec2 sq = vec2(dot(s, ix), dot(s, iy)); float pool = pow(clamp(0.45 - dot(q, sq) * 0.8, 0.0, 1.2), 2.0) * 1.5, face = max(dot(s, g) + 0.25, 0.0); vec3 N = normalize(uHead * n); // sunlight pools on the far side of the iris
  vec3 S = shSunColor() * shCloudShadow(vW) * mix(1.0, selfShadow(vW, N), 0.8), amb = shAmbient(N) * ao; float nl = max(dot(n, s) + 0.15, 0.0) / 1.15;
  vec3 c = mix(0.7 * ir * (S * face * pool * under * 0.26 + amb * 0.9), sc * (S * nl * under + amb), lim); c *= mix(1.0, 0.55, smoothstep(0.12, 0.0, abs(k - 0.59)));
  c += vec3(0.0032, 0.0042, 0.0056) * (0.35 * S * nl * under + amb) * (1.0 - lim) * (0.5 + 0.9 * shNoise(d * 6.0 + 9.0));   // an old eye is a little clouded
  // water stands along the lower lid; the ball is a dark mirror, shaded by the brow, and what it mirrors is the same painted sky, towers and deck as the hide does
  float men = smoothstep(-0.70, -0.15, bag) * smoothstep(0.15, -0.1, dot(d, uu)); vec3 nw = normalize(n + men * (uu * 0.9 + EYE_A * 0.3) + 0.010 * fine * (vec3(shNoise(d * 22.0), shNoise(d * 22.0 + 7.0), shNoise(d * 22.0 + 13.0)) - 0.5)), W = normalize(uHead * nw), R = reflect(-V, W); float nv = max(dot(W, V), 0.02), brow = smoothstep(0.85, 0.05, dot(R, uHead[1]));
  c += mirror(vW, R, 0.003) * fres(nv, 0.040, 0.03) * mix(ao, 0.5, men) * mix(0.18, 1.0, brow) + S * under * sunSpec(W, V, uSunDir, 0.12, 0.028);
  // the lids meet over it now and then, slowly
  float xx = dot(d, fw) * EYE_R, y = dot(d, uu) * EYE_R + 0.030 * xx * xx, up = mix(5.2, -1.7, uLid), lo = mix(-5.4, -1.7, uLid * uLid), sh = max(y - up, lo - y), lid = smoothstep(-0.06, 0.06, sh); c *= 1.0 - 0.7 * smoothstep(-1.6, 0.0, sh) * step(0.02, uLid);
  if (lid > 0.0) { float gr = shNoise(d * vec3(70.0)) + 0.6 * shNoise(d * 150.0) - 0.8, ln = sin(sh * 7.0 + 5.0 * shNoise(d * 7.0)) * smoothstep(0.25, 0.7, shNoise(d * 5.0 + 4.0)) * fine; vec3 nn = normalize(uHead * normalize(d + uu * (0.13 * ln + 0.30 * gr * fine - 0.8 * exp(-sh * 2.5) * sign(y - up)))); float open = max(ao, 0.2);
    vec3 lc = skinAlbedo(0.2 + 0.4 * shNoise(d * 16.0)) * (S * max(dot(nn, uSunDir), 0.0) * under + shAmbient(nn) * max(ao, 0.25)) + skinDull(vW, nn, V, S * under, 0.42, open); c = mix(c, lc, lid); }
  gl_FragColor = vec4(bodyAir(max(c, 0.0), vW), 1.0);
}`;
const LIMIT = 0.42, FAR = 170; // FAR: beyond 330 m through the usual lens, where the whole ball would be 64 pixels wide and its opening less, the coarse one is drawn
export class Eyes {
  constructor(creature, group) {
    this.c = creature; this.axis = new THREE.Vector3(...EYE.axis);
    // The ball twice in one buffer: 12,000 triangles for a close look, 720 once it is a few dozen pixels wide, which it is for most of a flight. Everything it shows is worked out
    // per pixel from the place on the ball, so the coarse one differs only in its outline, and that lies under the lids.
    const balls = [[96, 64], [24, 16]].map(([a, b]) => { const s = new THREE.SphereGeometry(1, a, b); s.rotateX(Math.PI / 2); return s; }), n0 = balls[0].attributes.position.count, pos = new Float32Array((n0 + balls[1].attributes.position.count) * 3), i0 = balls[0].index.array, i1 = balls[1].index.array, idx = new Uint32Array(i0.length + i1.length);
    pos.set(balls[0].attributes.position.array); pos.set(balls[1].attributes.position.array, n0 * 3); idx.set(i0); for (let i = 0; i < i1.length; i++) idx[i0.length + i] = i1[i] + n0; for (const s of balls) s.dispose();
    const attr = new THREE.BufferAttribute(pos, 3), index = new THREE.BufferAttribute(idx, 1), fine = i0.length, coarse = i1.length;
    this.eyes = [1, -1].map(side => {
      const u = { uHead: { value: new THREE.Matrix3() }, uEye: { value: new THREE.Vector3() }, uGaze: { value: new THREE.Vector3() }, uLid: { value: 0 }, uPupil: { value: 0.27 } }, g = new THREE.BufferGeometry(); g.setAttribute('position', attr); g.setIndex(index);
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...LIT_UNIFORMS, ...u }, vertexShader: VERT, fragmentShader: FRAG, side: side > 0 ? THREE.FrontSide : THREE.BackSide })); m.frustumCulled = false; group.add(m);
      const e = { side, u, goal: new THREE.Vector3(), hold: 0, center: u.uEye.value, gaze: u.uGaze.value, n: new THREE.Vector3(), x: new THREE.Vector3(), y: new THREE.Vector3() };
      // The coarse ball also serves the eye on the far side of the head, of which at most a rim shows.
      m.onBeforeRender = (r, sc, cam) => { const c = e.center, p = cam.position, dx = p.x - c.x, dy = p.y - c.y, dz = p.z - c.z; if (Math.hypot(dx, dy, dz) * Math.tan(cam.fov * Math.PI / 360) > FAR || dx * e.n.x + dy * e.n.y + dz * e.n.z < 0) g.setDrawRange(fine, coarse); else g.setDrawRange(0, fine); };
      return e;
    });
    this.f = creature.spine.constructor.makeFrame(); this.v = new THREE.Vector3(); this.reset();
  }
  reset() { this.t = 0; for (const e of this.eyes) { e.goal.copy(this.axis); e.gaze.copy(this.axis); e.hold = 0; e.u.uLid.value = 0; e.u.uPupil.value = 0.27; } this.pose(); }
  // The socket hangs from the spine at the middle of the eye.
  pose() {
    const f = this.c.spine.frame(EYE.a / L, this.f), r = f.right, y = f.up, t = f.tan, a = this.axis;
    for (const e of this.eyes) {
      const s = e.side; e.u.uHead.value.set(r.x * s, y.x, -t.x, r.y * s, y.y, -t.y, r.z * s, y.z, -t.z); e.center.copy(f.pos).addScaledVector(r, EYE.x * f.scale * s).addScaledVector(y, EYE.y * f.scale);
      e.n.copy(r).multiplyScalar(a.x * s).addScaledVector(y, a.y).addScaledVector(t, -a.z).normalize(); e.x.copy(t).negate().addScaledVector(e.n, t.dot(e.n)).normalize(); e.y.copy(y).addScaledVector(e.n, -y.dot(e.n)).normalize();
    }
  }
  // It holds, then moves on: a living eye does not track like a camera.
  step(dt) {
    this.t += dt; const p = this.c.ctx.flight?.pos; if (!p) return; const f = this.f, w = this.v, a = this.axis, k = 1 - Math.exp(-dt * 2.6);
    for (const e of this.eyes) {
      w.copy(p).sub(e.center); w.set(w.dot(f.right) * e.side, w.dot(f.up), -w.dot(f.tan)).normalize(); const c = Math.min(Math.max(w.dot(a), -1), 1), ang = Math.acos(c);
      if (ang > LIMIT) { const m = Math.max(0, 1 - Math.max(0, ang - 1.5)) * LIMIT; w.addScaledVector(a, -c).normalize().multiplyScalar(Math.sin(m)).addScaledVector(a, Math.cos(m)); }
      w.y = a.y + (w.y - a.y) * 0.55; w.normalize(); e.hold -= dt; if (e.hold < 0 && e.goal.distanceToSquared(w) > 0.0016) { e.goal.copy(w); e.hold = 0.4; } e.gaze.lerp(e.goal, k).normalize();
      const b = (this.t + 3.2 + (e.side > 0 ? 0 : 0.12)) % 11.5; e.u.uLid.value = b < 2.2 ? Math.min(1, 1.25 * Math.sin(Math.PI * b / 2.2) ** 2) : 0; e.u.uPupil.value = 0.27 + 0.02 * Math.sin(this.t * 0.7);
    }
  }
  view(dist, fov) { const e = this.eyes[0], look = e.center.clone().addScaledVector(e.n, EYE.r - 1); return { pos: look.clone().addScaledVector(e.n, dist).addScaledVector(e.x, -dist * 0.16).addScaledVector(e.y, -dist * 0.10), look, fov }; }
}
