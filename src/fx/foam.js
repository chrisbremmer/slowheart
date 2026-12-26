// White water: where the body tears through the cloud top, cloud and water are thrown up together and stand round it as the foam stands
// round a whale that leaps. It is no smooth mound: it goes up in plumes with gaps between, each billow is torn at its edge into rags and
// loose drops, clots are flung clear of it, and all of it rises, spreads and falls back. Kinds: 0 a billow, 1 haze, 2 a clot thrown clear,
// 3 the wash along a back that lies in the deck. The billows are drawn far side first (sort), so the near ones stand before the far ones.
import * as THREE from 'three';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { GLSL_NOISE, SPINE_N } from '../core/shared.js';
import { GLSL_HISTORY } from './history.js';
import { GLSL_WATER, BODY, PREMUL } from './light.js';
import { GLSL_COVER } from './cover.js';

const VERT = '#define BALLS 2\n' + GLSL_LIGHT + GLSL_NOISE + GLSL_WATER + GLSL_HISTORY + GLSL_COVER + /* glsl */`
in vec4 iA;                                       // x: where round the body (wash: where along it), y: its turn among the others, z: seconds it lasts, w: kind
flat out vec4 vP, vK; flat out vec3 vL, vM, vSun, vAmb, vHaze, vThru; out vec2 vU; out vec4 vC;
void main() {
  float P = iA.z, f = uNow / P + iA.y, n = floor(f), age = (f - n) * P, tb = uNow - age, kind = iA.w; bool haze = kind > 0.5 && kind < 1.5, clot = kind > 1.5 && kind < 2.5;
  vec3 r = shHash3(vec3(n * 1.7 + 3.0, iA.y * 911.0, iA.x * 57.0 + kind)), r2 = shHash3(r * 41.0 + 5.0), p, v0, out_; float amount, big, k, w, sink, top;
  if (kind > 2.5) {   // the wash: at the line where the cloud top meets a back that lies in it, on both sides, as long as the animal moves
    Birth b = birthAt(iA.x, tb); float R = girth(iA.x), h = b.top - b.pos.y, sp = length(b.vel);
    amount = smoothstep(R * 0.95, R * 0.70, abs(h)) * smoothstep(0.70, 0.40, abs(b.tan.y)) * smoothstep(8.0, 30.0, sp) * smoothstep(6.0, 16.0, R) * 0.9;
    if (amount < 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    out_ = normalize(cross(b.tan, vec3(0.0, 1.0, 0.0)) + 1e-4) * (r.x > 0.5 ? 1.0 : -1.0); big = 0.5; top = b.top;
    p = vec3(b.pos.x, top + 1.0 + 3.0 * r2.y, b.pos.z) + out_ * (sqrt(max(R * R - h * h, 0.0)) + 1.0 + 4.0 * r.y);
    v0 = b.vel * 0.22 + out_ * (3.0 + 11.0 * r2.x) + vec3(0.0, 5.0 + 16.0 * r.z * r.z, 0.0); k = 1.2; sink = 6.0; w = 5.0 + 6.0 * r.y + (7.0 + 8.0 * r2.x) * (1.0 - exp(-age / 1.8));
  } else {
    vec4 x = crossAt(0, tb), x1 = crossAt(1, tb); bool up = x.y > (x.y + x1.y) * r2.z; if (!up) x = x1;   // each serves a crossing that is under way
    amount = x.y * smoothstep(15.0, 60.0, x.w); if (amount < 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    // It grows with the body that comes through: little round the snout, so the head and its eye rise clear, the full mass round the trunk.
    Birth b = birthAt(x.x, tb); float R = max(girth(x.x), 0.55 * bulge(x.x)); big = mix(0.45, 1.0, smoothstep(8.0, 62.0, R)) * (up ? mix(0.45, 1.0, smoothstep(0.0, 0.10, x.x)) : 1.0); top = x.z;
    out_ = vec3(cos(iA.x), 0.0, sin(iA.x)); vec3 along = vec3(-out_.z, 0.0, out_.x); float D = (up ? 14.0 : 8.0) * r.y * big;   // out of the bowl the cloud has sunk to round the body
    float g = shNoise(vec2(iA.x * 1.9 + (up ? 3.0 : 11.0), tb * 0.45)), jump = 0.30 + 1.6 * g * g;   // it does not come up evenly: plumes, and gaps between them
    p = b.pos - b.tan * (D / max(abs(b.tan.y), 0.35)) * sign(b.tan.y) + out_ * (cut(R, b.tan, out_) * (0.80 + 0.45 * r.x) + 3.0); p.y = top - D + (4.0 + 16.0 * r2.y) * big;
    if (clot) { v0 = b.vel * (up ? 0.10 + 0.25 * r.z : 0.0) + big * (out_ * (16.0 + 46.0 * r2.x) + along * (r2.y - 0.5) * 44.0 + vec3(0.0, (34.0 + 84.0 * r.x) * jump, 0.0)); k = 0.50 + 0.3 * r2.z; sink = 9.81 / k; w = (0.9 + 2.2 * r.y * r.y) * big * (1.0 + 0.35 * age); }
    else if (haze) { v0 = big * (out_ * (14.0 + 38.0 * r2.x) + vec3(0.0, 26.0 + 60.0 * r.x * r.x, 0.0)); k = 0.55; sink = 1.5; w = (40.0 + 26.0 * r.y) * big + 14.0 * age; }
    else { v0 = b.vel * (up ? 0.06 + 0.18 * r.z : 0.0) + big * (out_ * (up ? 6.0 + 20.0 * r2.x : 12.0 + 34.0 * r2.x) + along * (r2.y - 0.5) * 24.0 + vec3(0.0, (16.0 + 50.0 * r.x) * jump, 0.0)); k = 0.85 + 0.5 * r2.z; sink = 6.0 + 4.0 * r.z;
      w = (8.0 + 12.0 * r.y * r.y + (11.0 + 20.0 * r2.x) * (1.0 - exp(-age / 2.2))) * big; }
  }
  // Thrown up, it is stopped by the air, hangs a moment and falls back: the fine mass slowly, the clots as water falls.
  float ek = exp(-k * age), e = (1.0 - ek) / k; vec3 c = p + v0 * e + vec3(1.6, 0.0, -0.9) * age, v = v0 * ek; c.y -= sink * (age - e); v.y -= sink * (1.0 - ek); float d = distance(c, uCamPos);
  amount *= smoothstep(0.0, haze ? 1.5 : 0.3, age) * smoothstep(170.0, 480.0, d) * (haze ? 0.8 * smoothstep(260.0, 700.0, d) : 1.0) * smoothstep(w * 0.6, w * 1.6 + 30.0, d) * smoothstep(top - 40.0, top - 12.0, c.y);   // close by it thins: a wall of white before the eye is no picture
  if (amount < 0.03) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 z = (uCamPos - c) / d, sx = normalize(cross(vec3(0.0, 1.0, 0.0), z)), sy = cross(z, sx); float tall = 1.0;
  if (clot) { vec3 q = v - z * dot(v, z); float l = length(q); if (l > 1.0) { sy = q / l; sx = cross(sy, z); tall = 1.0 + min(l * 0.035, 1.8); } }   // a clot in flight is drawn out along its way
  vec3 at = c + (sx * position.x + sy * position.y * tall) * w, mass = normalize(out_ + vec3(0.0, 0.35 + 1.1 * smoothstep(-20.0, 70.0, c.y - top), 0.0));   // which way the whole mass faces here
  float turn = r2.y * 6.2832; vU = position.xy; vC = before(at); vP = vec4(r.z * 37.0, r2.z * 53.0, age / P, min(amount, 1.0)); vK = vec4(cos(turn), sin(turn), kind, 0.0);
  vL = vec3(dot(uSunDir, sx), dot(uSunDir, sy), dot(uSunDir, z)); vM = vec3(dot(mass, sx), dot(mass, sy), dot(mass, z));
  Lit l = lightWater(c, 1.0); float open = shCloudShadow(c) * bodyShade(c + mass * w * 0.5); vHaze = l.haze; vThru = l.thru;
  vec3 sc = shSunColor(); vSun = haze ? l.sun * 1.5 : mix(sc, vec3(dot(sc, vec3(0.333))), 0.35) * 0.95 * open;   // light that has passed many drops has lost some of its colour: white water is whiter than the cloud beside it
  vAmb = haze ? l.amb : l.amb * (0.60 + 0.35 * open) + dot(sc, vec3(0.333)) * 0.17 * vec3(0.62, 0.85, 1.35) * (0.15 + 0.85 * open);   // in shade a mass of white water is lit from within itself, as the shaded cloud beside it: about a quarter of its sunlit side, and blue; under a tower's shadow it is as dark as the deck round it
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`;
const FRAG = GLSL_NOISE + GLSL_COVER + /* glsl */`
flat in vec4 vP, vK; flat in vec3 vL, vM, vSun, vAmb, vHaze, vThru; in vec2 vU; in vec4 vC; layout(location = 0) out vec4 o;
const mat2 M2 = mat2(2.08, 1.56, -1.56, 2.08), M3 = mat2(2.9, -6.0, 6.0, 2.9);   // each finer layer of the noise lies turned against the coarser, or its square grid shows in the shading
void main() {
  float rr = dot(vU, vU), kind = vK.z, old = vP.z, amount = vP.w, soft = 1.0 - rr, al, lit = 1.0, deep = 1.0; bool haze = kind > 0.5 && kind < 1.5;
  vec2 q = (vK.xy * vU.x + vec2(-vK.y, vK.x) * vU.y) * 1.7 + vP.xy; float n1 = shNoise(q), n2 = shNoise(M2 * q + 9.0), n3 = haze ? 0.5 : shNoise(M3 * q + 4.0);
  // The height of the billow at this place. The noise outweighs the round quad, so no billow is a ball and none has a clean outline.
  if (rr > 1.0) discard; float nz = n1 * 0.56 + n2 * 0.32 + n3 * 0.12, h = soft * 0.80 + (nz - 0.5) * 1.5;
  if (haze) al = amount * 0.30 * soft * soft * (0.3 + 0.7 * (n1 * 0.6 + n2 * 0.4)) * smoothstep(1.0, 0.45, old);
  else { float e = 0.08 + 0.80 * smoothstep(0.25, 1.0, old), band = smoothstep(e - 0.34, e, h); al = smoothstep(e, e + 0.22, h); al = max(al, band * band * 0.30);   // it goes as foam goes: eaten from its thin places inward, torn
    if (al < 0.99) al = max(al, band * 0.8 * smoothstep(0.56, 0.72, shNoise(q * 27.0 + 7.0)) * smoothstep(0.35, 0.60, shNoise(q * 9.0 + 2.0)));   // and outside the edge it has broken into loose drops, in clusters
    al *= smoothstep(0.0, 0.10, soft) * min(amount * 1.7, 1.0) * (kind > 1.5 && kind < 2.5 ? 0.55 : 0.90); if (al < 0.01) discard; deep = smoothstep(e, e + 0.55, h);
    // Relief: the height a step nearer the sun tells whether this place faces the sun or lies in the shade of the lump beside it. Hollows and
    // the far side are blue, thin torn edges glow where the sun stands behind.
    vec2 s = vL.xy * 0.20, u = vU + s, qs = (vK.xy * u.x + vec2(-vK.y, vK.x) * u.y) * 1.7 + vP.xy; float hs = (1.0 - dot(u, u)) * 0.80 + (shNoise(qs) * 0.56 + shNoise(M2 * qs + 9.0) * 0.32 + n3 * 0.12 - 0.5) * 1.5;
    float face = smoothstep(-0.30, 0.30, h - hs + 0.06 * vL.z + 0.10 * dot(vM, vL));
    lit = (0.03 + 0.97 * face) * mix(0.50, 1.0, deep) + max(-vL.z, 0.0) * (1.0 - deep) * (1.0 - deep) * 0.8; }
  if (al < 0.004) discard; float seen = cover(vC); if (seen < 0.02) discard; float solid, touch = contact(vC, 12.0, solid); al *= seen * touch * smoothstep(170.0, 70.0, behind(vC)); if (al < 0.004) discard;   // it wraps the foot of the body; an animal that stands far behind it stays clear: head and throat must read
  vec3 col = vSun * lit + vAmb * (haze ? 1.0 : 0.50 + 0.40 * deep); o = vec4((col * vThru + vHaze) * al, al);
}`;
const TAU = Math.PI * 2;
export class Foam {
  constructor(ctx, hist, rnd, shared, cover) {
    const A = [], K = ctx.quality === 'low' ? 0.6 : 1, one = (a, life, kind) => A.push(a, rnd(), life, kind); this.ctx = ctx; this.hist = hist;
    for (let i = 0; i < 36 * K; i++) one(0.03 + 0.85 * rnd(), 3.5 + 2 * rnd(), 3); this.fixed = A.length / 4;   // the wash lies lowest and is drawn first
    for (let i = 0; i < 52 * K; i++) one((rnd() * 2 - 1) * Math.PI, 5.5 + 2.5 * rnd(), 0); for (let i = 0; i < 6 * K; i++) one((rnd() * 2 - 1) * Math.PI, 9 + 3 * rnd(), 1); for (let i = 0; i < 80 * K; i++) one((rnd() * 2 - 1) * Math.PI, 3 + 2 * rnd(), 2);
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 3, 0, 3, 2]);
    this.src = Float32Array.from(A); this.attr = new THREE.InstancedBufferAttribute(new Float32Array(A), 4); this.attr.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iA', this.attr); g.instanceCount = A.length / 4;
    this.order = Array.from({ length: A.length / 4 - this.fixed }, (_, i) => i + this.fixed); this.key = new Float32Array(A.length / 4); this.bearing = 100;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, ...PREMUL, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...hist.uniforms, ...shared, ...cover.u }, vertexShader: VERT, fragmentShader: FRAG })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 22.2;
  }
  // Far side first. The billows stand in a ring round the place where the body goes through, so the side of the ring tells how far each is from the eye.
  sort(camera) {
    const x = this.hist.cross, c = x[0].on >= x[1].on ? x[0] : x[1], d = this.ctx.creature.spine.data, i = Math.round(c.s * (SPINE_N - 1)) * 4, b = Math.atan2(camera.position.z - d[i + 2], camera.position.x - d[i]), turn = b - this.bearing;
    if (Math.abs(turn - TAU * Math.round(turn / TAU)) < 0.06) return; this.bearing = b; const s = this.src, k = this.key, a = this.attr.array;
    for (const j of this.order) k[j] = Math.cos(s[j * 4] - b); this.order.sort((p, q) => k[p] - k[q]); this.order.forEach((j, n) => { const o = (n + this.fixed) * 4; a[o] = s[j * 4]; a[o + 1] = s[j * 4 + 1]; a[o + 2] = s[j * 4 + 2]; a[o + 3] = s[j * 4 + 3]; }); this.attr.needsUpdate = true;
  }
}
