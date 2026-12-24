// Two enormous eyes: a wet ball with a bulging cornea, an iris set back behind it, and a gaze that finds the player.
import * as THREE from 'three';
import { U, GLSL_SPINE, GLSL_NOISE } from '../core/shared.js';
import { GLSL_ANATOMY, EYE, L } from './anatomy.js';
import { SELF, GLSL_LIGHT, LIGHT_UNIFORMS, GLSL_SELF_SHADOW, GLSL_HIDE_LIGHT } from './shade.js';

const VERT = GLSL_SPINE + GLSL_LIGHT + GLSL_ANATOMY + GLSL_SELF_SHADOW + /* glsl */`
uniform float uSide; uniform vec3 uGaze; varying vec3 vL, vW, vC, vR, vU, vB; varying float vSun;
void main(){ SpineFrame f = shSpine(EYE_C.z / BL); vec3 bk = -f.tan, d = normalize(position); vC = f.pos + f.right * EYE_C.x * uSide + f.up * EYE_C.y;
  float k = acos(clamp(dot(d, uGaze), -1.0, 1.0)), bulge = 1.0 + 0.085 * smoothstep(0.66, 0.05, k) * (1.0 - 0.18 * k * k);
  vL = d; vec3 dw = f.right * d.x + f.up * d.y + bk * d.z; vW = vC + dw * EYE_R * bulge; vR = f.right; vU = f.up; vB = bk;
  vSun = selfShadow(vW, EYE_C.z / BL) * shCloudShadow(vW); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const FRAG = GLSL_NOISE + GLSL_LIGHT + GLSL_ANATOMY + GLSL_HIDE_LIGHT + /* glsl */`
uniform float uSide, uBlink; uniform vec3 uGaze; varying vec3 vL, vW, vC, vR, vU, vB; varying float vSun;
vec3 toW(vec3 l){ return vR * l.x + vU * l.y + vB * l.z; } vec3 toL(vec3 w){ return vec3(dot(w, vR), dot(w, vU), dot(w, vB)); }
void main(){
  vec3 d = normalize(vL), V = normalize(uCamPos - vW), v = toL(V), g = uGaze, s = toL(uSunDir); float bag = eyeOpen(vec3(d.x * uSide, d.yz) * EYE_R);
  vec3 fw = normalize(vec3(EYE_A.z * uSide, 0.0, -EYE_A.x)); vec3 up = normalize(cross(fw, g)); if (up.y < 0.0) up = -up; fw = normalize(cross(g, up)); 
  float k = acos(clamp(dot(d, g), -1.0, 1.0)), lim = smoothstep(0.52, 0.60, k);
  vec3 P = toL(vW - vC) / EYE_R, cn = normalize(P - g * 0.44), n = normalize(mix(cn, d, smoothstep(0.46, 0.68, k)));
  float ao = smoothstep(0.25, -2.6, bag), under = smoothstep(0.2, -1.1, bag); 
  // white of the eye: brown, veined, darker into the corners
  float vn = abs(shNoise(d * 13.0 + 2.0 * shNoise(d * 7.0)) - 0.5) * 2.0, v2 = abs(shNoise(d * 34.0 + 3.0 * shNoise(d * 12.0)) - 0.5) * 2.0; vec3 sc = mix(vec3(0.055, 0.040, 0.032), vec3(0.022, 0.015, 0.013), smoothstep(0.62, 1.05, k));
  sc = mix(sc, vec3(0.075, 0.012, 0.008), (smoothstep(0.10, 0.0, vn) * 0.75 + smoothstep(0.08, 0.0, v2) * 0.4) * smoothstep(0.6, 0.85, k)); sc *= 0.16 + 0.20 * shNoise(d * 5.0);
  // look through the cornea to the iris plane
  vec3 rf = refract(-v, cn, 1.0 / 1.34); float t = (0.80 - dot(P, g)) / min(dot(rf, g), -0.12); vec3 ip = P + rf * t; vec2 q = vec2(dot(ip, fw), dot(ip, up)) / 0.60; float r = length(q), an = atan(q.y, q.x);
  float fib = shNoise(vec2(an * 26.0, r * 2.2 + 5.0)) * 0.6 + shNoise(vec2(an * 71.0, r * 4.0)) * 0.4, crypt = shNoise(q * 6.0 + 3.0), coll = smoothstep(0.10, 0.0, abs(r - 0.60 - 0.07 * (shNoise(vec2(an * 9.0, 1.0)) - 0.5)));
  vec3 ir = mix(vec3(0.30, 0.135, 0.030), vec3(0.085, 0.050, 0.020), smoothstep(0.42, 0.92, r)); ir = mix(ir, vec3(0.022, 0.030, 0.026), smoothstep(0.62, 0.95, r) * 0.75); ir *= 0.30 + 1.15 * pow(fib, 1.5) + 0.35 * coll; ir *= 0.55 + 0.75 * crypt; ir *= 1.0 - 0.9 * smoothstep(0.84, 1.0, r);
  vec2 pq = q / vec2(0.54, 0.25 - 0.05 * q.x * q.x); float pup = smoothstep(1.07, 0.95, pow(pow(abs(pq.x), 2.4) + pow(abs(pq.y), 2.4), 1.0 / 2.4)); ir = mix(ir * (1.0 - 0.35 * smoothstep(1.35, 1.0, length(pq))), vec3(0.0012, 0.0014, 0.0018), pup);
  // sunlight is bent by the cornea and pools on the far side of the iris
  vec2 sq = vec2(dot(s, fw), dot(s, up)); float pool = pow(clamp(0.45 - dot(q, sq) * 0.85, 0.0, 1.3), 2.0) * 1.8, face = max(dot(s, g) + 0.25, 0.0); vec3 S = shSunColor() * vSun; vec3 N = normalize(toW(n));
  vec3 iris = ir * (S * face * pool * under * 0.55 + shAmbient(toW(g)) * ao * 0.9);
  vec3 ball = sc * (S * (max(dot(n, s) + 0.15, 0.0) / 1.15) * under + shAmbient(N) * ao); vec3 c = mix(iris, ball, lim); c *= mix(1.0, 0.5, smoothstep(0.10, 0.0, abs(k - 0.575)));
  // third eyelid sweeping across now and then
  float mem = smoothstep(-0.05, 0.05, dot(d, normalize(vec3(EYE_A.z * uSide, 0.0, -EYE_A.x))) - 1.0 + uBlink * 2.0); vec3 mc = vec3(0.16, 0.12, 0.11) * (0.7 + 0.5 * shNoise(d * vec3(20.0, 6.0, 20.0))); c = mix(c, mc * (S * max(dot(n, s) + 0.3, 0.0) * 0.7 * under + shAmbient(N) * ao), mem * 0.88);
  // tears: a bright line where water gathers along the lids, then the mirror
  float men = smoothstep(-0.55, -0.12, bag); vec3 rim = normalize(vR * EYE_A.x * uSide + vU * EYE_A.y + vB * EYE_A.z); N = normalize(N + men * (rim * 0.9 + vU * 0.8 * sign(d.y - EYE_A.y)));
  N = normalize(N + 0.005 * (vec3(shNoise(d * 40.0), shNoise(d * 40.0 + 7.0), shNoise(d * 40.0 + 13.0)) - 0.5));
  float nv = max(dot(N, V), 0.02), F = 0.026 + 0.974 * pow(1.0 - nv, 5.0); vec3 R = reflect(-V, N); R.y = mix(R.y, abs(R.y), 0.6);
  c += shSky(normalize(R)) * F * mix(ao, 0.7, men) * (0.35 + 0.65 * smoothstep(0.75, 0.1, dot(R, vU)));
  vec3 H = normalize(V + uSunDir); float nh = max(dot(N, H), 0.0); c += S * under * (min(hGgx(nh, 0.0035), 900.0) * 0.20 + min(hGgx(nh, 0.05), 12.0) * 0.02) * (0.026 + 0.974 * pow(1.0 - max(dot(H, V), 0.0), 5.0)) * step(0.0, dot(N, uSunDir)) * 3.0;
  gl_FragColor = vec4(shAtmosphere(max(c, 0.0), vW), 1.0);
}`;

export class Eyes {
  constructor(ctx, spine) { this.ctx = ctx; this.spine = spine; this.f = { pos: new THREE.Vector3(), tan: new THREE.Vector3(), up: new THREE.Vector3(), right: new THREE.Vector3(), vel: new THREE.Vector3(), scale: 1, stretch: 1 }; this.w = new THREE.Vector3(); this.eyes = [1, -1].map(side => ({ side, axis: new THREE.Vector3(EYE.axis.x * side, EYE.axis.y, EYE.axis.z), goal: new THREE.Vector3(), gaze: new THREE.Vector3(), hold: 0 })); this.reset(); }
  build() {
    const g = new THREE.SphereGeometry(1, 112, 80), group = new THREE.Group();
    for (const e of this.eyes) { e.uniforms = { ...LIGHT_UNIFORMS, ...SELF, uSpineTex: U.uSpineTex, uSide: { value: e.side }, uGaze: { value: e.gaze }, uBlink: { value: 0 } }; const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: e.uniforms })); m.frustumCulled = false; group.add(m); }
    this.group = group; return group;
  }
  reset() { this.t = 0; for (const e of this.eyes) { e.goal.copy(e.axis); e.gaze.copy(e.axis); e.hold = 0; } }
  // Hold, then jump: living eyes do not track like a camera.
  step(dt) {
    this.t += dt; const f = this.spine.frame(EYE.c.z / L, this.f), p = this.ctx.flight?.pos; if (!p) return;
    for (const e of this.eyes) {
      const w = this.w.copy(p).sub(f.pos).addScaledVector(f.right, -EYE.c.x * e.side).addScaledVector(f.up, -EYE.c.y); w.set(w.dot(f.right), w.dot(f.up), -w.dot(f.tan)).normalize();
      let a = Math.acos(Math.min(Math.max(w.dot(e.axis), -1), 1)); const lim = 0.50; if (a > lim) { const k = Math.max(0, 1 - (a - lim) / 1.6); w.addScaledVector(e.axis, -w.dot(e.axis)).normalize().multiplyScalar(Math.sin(lim) * k).addScaledVector(e.axis, Math.cos(lim * k)).normalize(); }
      e.hold -= dt; if (e.goal.distanceTo(w) > 0.055 && e.hold < 0) { e.goal.copy(w); e.hold = 0.35; }
      e.gaze.lerp(e.goal, 1 - Math.exp(-dt * 7)).normalize();
      if (e.uniforms) { const c = (this.t + (e.side > 0 ? 0 : 3.1)) % 8.3; e.uniforms.uBlink.value = c < 1.1 ? Math.sin(Math.PI * c / 1.1) ** 2 : 0; }
    }
  }
}
