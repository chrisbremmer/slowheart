// White water: the dense mass at the foot of a splash. Where the body goes through the cloud top it throws up so much water that no skin and no
// sky shows through it: here that is a few hundred soft balls of spray which lie many deep and cover what is behind them, as cloud does.
// They are born on the line where the skin meets the deck, take a share of the body's speed, swell, and the finest of them hang for seconds.
// Sheets (mist.js) and drops (spray.js) are the torn edge of this mass, not the mass itself.
import * as THREE from 'three';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { GLSL_NOISE } from '../core/shared.js';
import { GLSL_HISTORY } from './history.js';
import { GLSL_WATER, BODY, PREMUL } from './light.js';
import { GLSL_COVER } from './cover.js';
import { GLSL_GUSH } from './mist.js';

const VERT = '#define BALLS 2\n' + GLSL_LIGHT + GLSL_NOISE + GLSL_WATER + GLSL_HISTORY + GLSL_GUSH + GLSL_COVER + /* glsl */`
in vec4 iA; uniform vec2 uPix;                                     // angle round the body, seed, -, life
out vec2 vQ; out vec4 vC; flat out vec4 vU; flat out vec2 vG; flat out vec3 vSun, vAmb, vHaze, vThru, vL;
void main() {
  float P = iA.w, n = floor(uNow / P + iA.y), age = (uNow / P + iA.y - n) * P, tb = uNow - age; vec3 r = shHash3(vec3(n * 1.3 + 7.0, iA.y * 733.0, iA.x * 77.0)), r2 = shHash3(r * 63.0 + 2.0) - 0.5;
  vec4 x = crossAt(0, tb), x1 = crossAt(1, tb); bool up = x.y >= x1.y; if (!up) x = x1; Birth b = birthAt(x.x, tb);   // each ball serves the crossing that is under way
  float R = girth(x.x), big = mix(0.55, 1.0, smoothstep(8.0, 62.0, bulge(x.x))), th = iA.x + r2.y * 0.5, pulse = 0.40 + 0.60 * gush(tb, th, up); vec3 N = vec3(cos(th), 0.0, sin(th)), v;
  float amount = x.y * smoothstep(15.0, 60.0, x.w), ring = cut(R, b.tan, N) * (0.92 + 0.40 * r.z * r.z) + 4.0, lift = 6.0 * r2.x, D = up ? 20.0 * r.z * r.z : 0.0;
  if (!up) { float S = bulge(x.x) * 2.35; ring = mix(max(ring, S * 0.45), S * 1.05, r.z); lift += 82.0 * exp(-pow((ring - S) / (0.42 * S), 2.0)) * smoothstep(0.0, 0.03, x.x); }   // the collar round a dive, as in mist.js
  vec3 p = b.pos - b.tan * (D / max(abs(b.tan.y), 0.35)) * sign(b.tan.y) + N * ring; p.y = x.z - D + lift;
  vec3 v0 = b.vel * (up ? 0.06 + 0.22 * r.y * pulse : 0.0) + big * (N * (up ? 3.0 + 22.0 * r.x * r.x : 8.0 + 40.0 * r.x) + vec3(0.0, up ? 10.0 + 100.0 * r.y * r.y * pulse * pulse : 18.0 + 90.0 * r.y * pulse, 0.0)) + r2 * 8.0;
  float k = mix(0.55, 2.4, fract(r.z * 7.3 + r.x)); vec3 c = p + fell(v0, k, 1.0, age, v); float size = big * (8.0 + 11.0 * r.x) * (1.0 + 0.55 * sqrt(age) + 0.05 * age), d = distance(c, uCamPos);
  float fade = smoothstep(0.0, 0.25, age) * smoothstep(P, P * 0.40, age) * smoothstep(60.0, 170.0, d) * smoothstep(x.z - 80.0, x.z - 40.0, c.y), al = amount * fade * (0.55 + 0.45 * pulse) / (1.0 + 0.22 * age);
  if (al < 0.03) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 z = (uCamPos - c) / d, side = normalize(cross(vec3(0.0, 1.0, 0.0), z)), upv = cross(z, side), o = side * position.x + upv * position.y, vr = v - z * dot(v, z); float sp = length(vr); vr /= max(sp, 1e-3);
  vec3 at = c + (o + vr * dot(o, vr) * min(sp * 0.035, 1.4)) * size;   // while it flies it is a tongue, drawn out along its way; at rest a ball
  vQ = position.xy; vC = before(at); vU = vec4(r.xy * 7.0, 0.24 + 0.16 * r.z, al * 4.0); vL = vec3(dot(uSunDir, side), dot(uSunDir, upv), dot(uSunDir, z)); vG = vec2(size / 120.0, smoothstep(1.1, 0.45, d * uPix.x));   // drops keep their size in the world; too far to tell apart, they melt into the mass
  // Lit as a cloud is: sunlight mixed white on its way through many drops, the shade of the animal and of the towers, and the blue of the sky from above.
  vec3 s = shSunColor(), q = c + vec3(0.0, size * 0.6, 0.0) + uSunDir * size; s = mix(s, vec3(dot(s, vec3(0.333))), 0.9) * bodyShade(c) * mix(0.35, 1.0, shCloudShadow(q)) * mix(0.6, 1.0, smoothstep(x.z - 30.0, x.z + 50.0, c.y)) * (0.72 + 0.42 * r2.z + 0.21);
  vSun = s; vAmb = shAmbient(vec3(0.0, 1.0, 0.0)); vHaze = shAtmosphere(vec3(0.0), c); vThru = shAtmosphere(vec3(1.0), c) - vHaze; gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`;
const FRAG = GLSL_COVER + /* glsl */`
uniform sampler2D tFall, tGrain; uniform vec3 uFoam;
float seen(vec4 c) { if (uNF.w < 0.5 || c.w < 1.0) return 1.0; vec3 m = textureLod(tCover, c.xy / c.w * 0.5 + 0.5, 0.0).rgb; return mix(1.0, m.y, smoothstep(-35.0, 32.0, c.w - 1.0 / max(m.x, 1e-5))) * m.z; } in vec2 vQ; in vec4 vC; flat in vec4 vU; flat in vec2 vG; flat in vec3 vSun, vAmb, vHaze, vThru, vL; layout(location = 0) out vec4 o;
void main() {
  float f = 1.0 - dot(vQ, vQ); if (f <= 0.0) discard; vec2 uv = vQ * vU.z + vU.xy; float nz = smoothstep(0.28, 0.72, texture(tFall, uv).a), e = f * (0.22 + 1.18 * nz); if (e < 0.02) discard;
  // A soft full core; towards the rim it tears, first into lumps, then into single drops of every size.
  float core = smoothstep(0.26, 0.74, e), bead = texture(tGrain, vQ * vG.x + vU.yx).b, drop = smoothstep(0.0, 0.10, bead - 1.0 + 1.9 * min(e, 0.5)) * vG.y, a = max(core, drop * 0.9); if (a < 0.01) discard;
  float solid, al = min(vU.w * 0.45, 1.0) * a * contact(vC, 12.0, solid) * seen(vC); if (al < 0.004) discard;
  // Light: each ball is round, and its lumps catch the sun on the side that faces it.
  float bump = nz - smoothstep(0.28, 0.72, texture(tFall, uv + vL.xy * 0.018).a); vec3 nrm = normalize(vec3(vQ, sqrt(f)) + vec3(0.0, 0.0, 0.3)); float lit = clamp(0.5 + 0.5 * dot(nrm, vL) + 1.1 * bump, 0.0, 1.3); lit = lit * lit * (0.6 + 0.6 * nz) + 0.5 * drop * (1.0 - core);
  vec3 col = vSun * (uFoam.x + uFoam.y * lit) + vAmb * uFoam.z * (0.75 + 0.25 * nrm.y); o = vec4((col * vThru + vHaze) * al, al);
}`;
export function buildFoam(tex, hist, rnd, shared, quality, cover) {
  const n = quality === 'low' ? 500 : 900, A = new Float32Array(n * 4), g = new THREE.InstancedBufferGeometry(); for (let i = 0; i < n; i++) A.set([(rnd() * 2 - 1) * Math.PI, rnd(), 0, 4.5 + 4.5 * rnd() * rnd()], i * 4);
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4)); g.instanceCount = n;
  const u = new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('foam'), K = u ? u.split(',').map(Number) : [0.25, 2.0, 0.85];
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, ...PREMUL, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...hist.uniforms, ...shared, ...cover.u, tFall: { value: tex.fall }, tGrain: { value: tex.grain }, uFoam: { value: new THREE.Vector3(...K) } }, vertexShader: VERT, fragmentShader: FRAG }));
  m.frustumCulled = false; m.renderOrder = 19; return m;
}
