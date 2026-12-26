// The boil: where the body tears through the cloud top, cloud and water are thrown up together and stand round it as one white, billowing
// mass, as the foam stands round a whale that leaps. It wells up at the line of the tear, heaps, spreads, sinks back and dissolves; round
// it hangs a wide thin haze that catches the low sun. One quad is one billow with its own ragged outline,
// lit as the cloud beside it is lit, and as one mass: its sunny side white, its far side in the blue of the sky.
import * as THREE from 'three';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { GLSL_NOISE } from '../core/shared.js';
import { GLSL_HISTORY } from './history.js';
import { GLSL_WATER, BODY, PREMUL } from './light.js';
import { GLSL_COVER } from './cover.js';

const VERT = '#define BALLS 2\n' + GLSL_LIGHT + GLSL_NOISE + GLSL_WATER + GLSL_HISTORY + GLSL_COVER + /* glsl */`
in vec4 iA;                                       // x: where round the body, y: its turn among the others, z: seconds it lasts, w: 0 a billow, 1 haze
flat out vec4 vP; flat out vec3 vL, vM, vSun, vAmb, vHaze, vThru; out vec2 vU; out vec4 vC;
void main() {
  float P = iA.z, f = uNow / P + iA.y, n = floor(f), age = (f - n) * P, tb = uNow - age; bool haze = iA.w > 0.5;
  vec3 r = shHash3(vec3(n * 1.7 + 3.0, iA.y * 911.0, iA.x * 57.0 + iA.w)), r2 = shHash3(r * 41.0 + 5.0);
  vec4 x = crossAt(0, tb), x1 = crossAt(1, tb); bool up = x.y > (x.y + x1.y) * r2.z; if (!up) x = x1;   // each serves a crossing that is under way
  float amount = x.y * smoothstep(15.0, 60.0, x.w); if (amount < 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // It grows with the body that comes through: little round the snout, so the head and its eye rise clear, the full mass round the trunk.
  Birth b = birthAt(x.x, tb); float R = max(girth(x.x), 0.55 * bulge(x.x)), big = mix(0.45, 1.0, smoothstep(8.0, 62.0, R)) * (up ? mix(0.45, 1.0, smoothstep(0.0, 0.10, x.x)) : 1.0);
  vec3 out_ = vec3(cos(iA.x), 0.0, sin(iA.x)), along = vec3(-out_.z, 0.0, out_.x); float D = (up ? 14.0 : 8.0) * r.y * big;   // out of the bowl the cloud has sunk to round the body
  vec3 p = b.pos - b.tan * (D / max(abs(b.tan.y), 0.35)) * sign(b.tan.y) + out_ * (cut(R, b.tan, out_) * (haze ? 0.9 + 0.9 * r.x : 0.78 + 0.50 * r.x) + 4.0); p.y = x.z - D + (10.0 + 26.0 * r2.y) * big;
  vec3 v0 = b.vel * (up ? 0.06 + 0.20 * r.z : 0.0) + big * (out_ * (up ? 6.0 + 22.0 * r2.x : 14.0 + 38.0 * r2.x) + along * (r2.y - 0.5) * 24.0 + vec3(0.0, up ? 22.0 + 60.0 * r.x * r.x : 26.0 + 60.0 * r.x * r.x, 0.0));
  // Thrown up, it is stopped by the air within a few lengths of itself, hangs, and sinks back slowly: vapour and fine drops, not a stone.
  float k = haze ? 0.55 : 0.80 + 0.5 * r2.z, e = (1.0 - exp(-k * age)) / k; vec3 c = p + v0 * e + vec3(1.6, 0.0, -0.9) * age; c.y -= (haze ? 1.5 : 4.0 + 3.0 * r.z) * (age - e);
  float w = haze ? (46.0 + 30.0 * r.y) * big + 16.0 * age : (20.0 + 14.0 * r.y + (34.0 + 30.0 * r2.x) * (1.0 - exp(-age / 2.4))) * big, d = distance(c, uCamPos);
  amount *= smoothstep(0.0, haze ? 1.5 : 0.4, age) * smoothstep(170.0, 480.0, d) * (haze ? 0.8 * smoothstep(260.0, 700.0, d) : 1.0) * smoothstep(w * 0.6, w * 1.6 + 30.0, d);   // close by it thins: a wall of white before the eye is no picture
  if (amount < 0.03) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 z = (uCamPos - c) / d, side = normalize(cross(vec3(0.0, 1.0, 0.0), z)), upv = cross(z, side); float turn = r2.y * 6.2832, cs = cos(turn), sn = sin(turn); vec3 sx = side * cs + upv * sn, sy = upv * cs - side * sn;
  vec3 at = c + (sx * position.x + sy * position.y) * w, mass = normalize(out_ + vec3(0.0, 0.35 + 1.1 * smoothstep(-20.0, 70.0, c.y - x.z), 0.0));   // which way the whole mass faces here
  vU = position.xy * (r2.x > 0.5 ? vec2(-1.0, 1.0) : vec2(1.0)); vC = before(at); vP = vec4(r.z * 37.0, r2.z * 53.0, age / P, min(amount, 1.0) + (haze ? 2.0 : 0.0));
  vL = vec3(dot(uSunDir, sx) * (r2.x > 0.5 ? -1.0 : 1.0), dot(uSunDir, sy), dot(uSunDir, z)); vM = vec3(dot(mass, sx) * (r2.x > 0.5 ? -1.0 : 1.0), dot(mass, sy), dot(mass, z));
  Lit l = lightWater(c, 1.0); float open = shCloudShadow(c) * bodyShade(c + mass * w * 0.5); vHaze = l.haze; vThru = l.thru;
  vec3 sc = shSunColor(); vSun = haze ? l.sun * 1.5 : mix(sc, vec3(dot(sc, vec3(0.333))), 0.35) * 1.12 * open;   // light that has passed many drops has lost some of its colour: white water is whiter than the cloud beside it
  vAmb = haze ? l.amb : l.amb * (0.60 + 0.35 * open) + dot(sc, vec3(0.333)) * 0.17 * vec3(0.75, 0.95, 1.30);   // in shade a mass of white water is lit from within itself, as the shaded cloud beside it: about a quarter of its sunlit side, and blue
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`;
const FRAG = GLSL_NOISE + GLSL_COVER + /* glsl */`
flat in vec4 vP; flat in vec3 vL, vM, vSun, vAmb, vHaze, vThru; in vec2 vU; in vec4 vC; layout(location = 0) out vec4 o;
void main() {
  float rr = dot(vU, vU); if (rr > 0.96) discard; bool haze = vP.w > 1.5; float old = vP.z, amount = vP.w - (haze ? 2.0 : 0.0), al, lit, rim = 0.0, body = 1.0, soft = (1.0 - rr) * (1.0 - rr);
  vec2 q = vU * 1.9 + vP.xy; float fine = shNoise(q * 6.3 + 4.0) * 0.6 + shNoise(q * 15.0 + 2.0) * 0.4, nz = shNoise(q) * 0.50 + shNoise(q * 2.7 + 9.0) * 0.28 + fine * 0.22;   // no billow is a ball: each has its own ragged outline and thin places
  if (haze) { al = amount * 0.34 * soft * (0.35 + 0.65 * nz) * smoothstep(1.0, 0.45, old); lit = 1.0; }
  else { float e = smoothstep(0.30, 1.0, old) * 0.9; body = clamp(soft * 1.15 + (nz - 0.5) * 0.9 * (1.0 - 0.5 * soft), 0.0, 1.0);
    al = smoothstep(e + 0.06, e + 0.46, body) * smoothstep(0.0, 0.22, soft) * min(amount * 1.7, 1.0) * 0.90; if (al < 0.01) discard;   // it goes as a cloud goes: from its thin parts inward
    vec3 n = normalize(vec3(vU * 0.7, sqrt(max(1.0 - 0.49 * rr, 0.0))) + vM * 0.9);
    lit = smoothstep(-0.70, 0.90, dot(n, vL)) * mix(0.75, 1.0, body); rim = max(-vL.z, 0.0) * (1.0 - body) * (1.0 - body) * 1.2; lit = (0.10 + 0.86 * lit) * (0.86 + 0.28 * fine) + rim; }
  if (al < 0.004) discard; float seen = cover(vC); if (seen < 0.02) discard; float solid, touch = contact(vC, 12.0, solid); al *= seen * touch * smoothstep(170.0, 70.0, behind(vC)); if (al < 0.004) discard;   // it wraps the foot of the body; an animal that stands far behind it stays clear: head and throat must read
  vec3 col = vSun * lit + vAmb * (haze ? 1.0 : 0.72 + 0.28 * body); o = vec4((col * vThru + vHaze) * al, al);
}`;
export class Foam {
  constructor(ctx, hist, rnd, shared, cover) {
    const A = [], K = ctx.quality === 'low' ? 0.6 : 1; for (let i = 0; i < 60 * K; i++) A.push((rnd() * 2 - 1) * Math.PI, rnd(), 6 + 2.5 * rnd(), 0); for (let i = 0; i < 10 * K; i++) A.push((rnd() * 2 - 1) * Math.PI, rnd(), 9 + 3 * rnd(), 1);
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 3, 0, 3, 2]); g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4)); g.instanceCount = A.length / 4;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, ...PREMUL, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...hist.uniforms, ...shared, ...cover.u }, vertexShader: VERT, fragmentShader: FRAG })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 22.2;
  }
}
