// White water: the mass of it. Where the body goes through the cloud top it throws up far more water than single drops can show: from
// a distance that is a thick white body, lit like a cloud, which hides what stands behind it. A few dozen large soft balls stand for it.
// Each is born on the ring where the skin cuts the deck, is flung up and out, swells, tears at its rim and is left behind as mist that
// hangs for seconds. Drops and sheets (spray.js, mist.js) are only its outer edge. Birth, flight and death are one formula of time.
import * as THREE from 'three';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { GLSL_NOISE } from '../core/shared.js';
import { GLSL_HISTORY } from './history.js';
import { GLSL_COVER } from './cover.js';
import { GLSL_WATER, BODY, PREMUL } from './light.js';
import { GLSL_GUSH } from './mist.js';

const VERT = '#define BALLS 2\n' + GLSL_LIGHT + GLSL_NOISE + GLSL_WATER + GLSL_HISTORY + GLSL_COVER + GLSL_GUSH + /* glsl */`
attribute vec4 iA;                                // angle round the body, kind (0 core, 1 mist), seed, life in seconds
attribute float iW;                               // which crossing: 0 where it leaves the cloud, 1 where it dives back
varying vec2 vQ; varying vec4 vC, vI; varying vec3 vSun, vUp, vDown, vHaze, vThru, vL, vG; varying float vR;
void main() {
  float P = iA.w, n = floor(uNow / P + iA.z), age = (uNow / P + iA.z - n) * P, tb = uNow - age, kind = iA.y; bool up = iW < 0.5, mist = kind > 0.5;
  vec3 r = shHash3(vec3(n * 1.9 + 4.0, iA.z * 517.0, iA.x * 31.0 + kind)), r2 = shHash3(r * 47.0 + 9.0) - 0.5;
  vec4 x = crossAt(up ? 0 : 1, tb); Birth b = birthAt(x.x, tb); float R = bulge(x.x), big = mix(0.55, 1.0, smoothstep(8.0, 62.0, R));
  float th = iA.x + r2.y * 0.9, burst = gush(tb, th, up); vec3 out_ = vec3(cos(th), 0.0, sin(th));
  float amount = x.y * smoothstep(15.0, 55.0, x.w) * step(-0.5, x.x) * (mist ? 0.55 + 0.45 * burst : 0.70 + 0.30 * burst);
  // Born at the skin, a little inside the ring, so that the mass closes round the trunk; the dive throws it wider.
  float ring = cut(R, b.tan, out_) * (mist ? 0.9 + 0.6 * r.z : 0.84 + 0.34 * r.z * r.z) * (up ? 1.0 : 1.2);
  float lift = (mist ? 14.0 : 3.0 - 14.0 * r2.z) * big; if (!up) { float S = R * 2.35; ring = mix(max(ring, S * 0.45), S * 1.05, mist ? 0.5 + 0.5 * r.z : r.z); lift += 82.0 * exp(-pow((ring - S) / (0.42 * S), 2.0)) * smoothstep(0.0, 0.03, x.x); }   // the dive heaps the cloud up in a collar (mist.js): the white water stands on it
  vec3 p = vec3(b.pos.x, x.z + lift, b.pos.z) + out_ * ring;
  float tall = (0.25 + 0.75 * r.y) * (0.45 + 0.75 * burst), k = mist ? 0.55 : 0.85, e = (1.0 - exp(-k * age)) / k;
  vec3 v0 = vec3(b.vel.x, max(b.vel.y, 0.0), b.vel.z) * (up ? 0.10 + 0.22 * tall : 0.0) + big * (out_ * (mist ? 12.0 + 18.0 * r.x : 3.0 + 15.0 * r.x) + vec3(0.0, mist ? 20.0 + 30.0 * tall : (up ? 26.0 : 24.0) + 85.0 * tall * tall, 0.0)) + r2 * 9.0;
  p += v0 * e + AIR * age * (mist ? 2.2 : 1.2) - vec3(0.0, (mist ? 1.6 : 3.4) * age + 0.22 * age * age, 0.0);
  float Rp = big * R * (mist ? 0.50 + 0.35 * r.x : 0.14 + 0.40 * r.x * r.x) * (0.55 + (mist ? 1.1 : 0.85) * (1.0 - exp(-0.55 * age)) + (mist ? 0.05 : 0.02) * age);
  float fade = mist ? smoothstep(0.3, 2.4, age) * smoothstep(P, P * 0.35, age) : smoothstep(0.0, 0.45, age) * smoothstep(P, P * 0.50, age);
  float d = distance(p, uCamPos); amount *= fade * smoothstep(50.0, 230.0, d - Rp);   // never a white wall before the glider
  if (amount < 0.03) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 view = (uCamPos - p) / d, side = normalize(cross(vec3(0.0, 1.0, 0.0), view)), top = cross(view, side); float flip = r2.x > 0.0 ? 1.0 : -1.0;
  float lean = r2.z * 0.5; vec3 at = p + (side * (position.x * flip + lean * position.y) + top * position.y * (mist ? 1.0 : 1.45)) * Rp; vQ = position.xy; vR = Rp; vC = before(at);
  vI = vec4(amount, kind, r.x * 7.0 + iA.z * 13.0, age / P); vL = vec3(dot(uSunDir, side) * flip, dot(uSunDir, top), dot(uSunDir, view));
  vec3 gn = normalize(out_ + vec3(0.0, 0.9, 0.0)); vG = vec3(dot(gn, side) * flip, dot(gn, top), dot(gn, view));   // the whole mass is one heap: each ball is shaded as a part of it, or a splash against the sun becomes a froth of rings
  // Light. A thick mass of drops mixes the sunlight to near white, and the light finds its way round the body and under the towers: its shadows are soft and never black.
  vec3 s = shSunColor(); s = mix(s, vec3(dot(s, vec3(0.30, 0.59, 0.11))), 0.50); float open = shCloudShadow(at);
  vSun = s * mix(0.42, 1.0, bodyShade(at)) * mix(0.40, 1.0, open); vUp = shAmbient(vec3(0.0, 1.0, 0.0)); vDown = shAmbient(vec3(0.0, -1.0, 0.0)) * mix(0.6, 1.0, open);
  vHaze = shAtmosphere(vec3(0.0), at); vThru = shAtmosphere(vec3(1.0), at) - vHaze;
  // The quad stands at the front of the ball for the depth test: the soft fade below has gone to nothing before that test can cut.
  vec4 c = projectionMatrix * viewMatrix * vec4(at, 1.0), f = projectionMatrix * viewMatrix * vec4(at + view * min(Rp * 0.85, d - 2.0), 1.0); c.z = f.z / f.w * c.w; gl_Position = c;
}`;
const FRAG = GLSL_COVER + /* glsl */`
uniform sampler2D tPuff;
varying vec2 vQ; varying vec4 vC, vI; varying vec3 vSun, vUp, vDown, vHaze, vThru, vL, vG; varying float vR;
void main() {
  float r2 = dot(vQ, vQ); if (r2 > 1.0) discard; float z = sqrt(1.0 - r2), old = vI.w; bool mist = vI.y > 0.5;
  // Heaped lobes, coarse and fine; they drift slowly over the ball, so the mass boils.
  vec2 uv = vQ * (mist ? 0.15 : 0.17) + vI.z + vec2(0.0, -old * 0.10); vec4 a = texture2D(tPuff, uv), b = texture2D(tPuff, uv * 2.9 + 0.37 + vec2(0.0, -old * 0.16));
  float h = a.r * 0.62 + b.r * 0.38, fine = texture2D(tPuff, uv * 7.3 + 0.11).a; vec2 g = (a.gb - 0.5) + (b.gb - 0.5) * 0.8;
  // Thick in the middle, torn at the rim; with age the tearing eats inward and the fine wisps take over.
  float eat = mix(mist ? 0.9 : 0.85, mist ? 1.7 : 1.6, old) * (mist ? 1.0 : 0.8 + 0.4 * smoothstep(-0.6, 0.9, vQ.y)), dens = (1.0 - r2 * r2) * (mist ? 1.0 : 1.3) - (1.0 - h) * eat - (fine - 0.35) * (mist ? 0.35 : 0.85) * (0.4 + 0.6 * r2) - r2 * 0.25;
  float al = smoothstep(0.0, mist ? 0.85 : 0.70, dens) * (mist ? 0.45 : 1.0) * smoothstep(0.03, 0.40, vI.x); if (al < 0.01) discard;
  // What stands before it hides it softly: the ball is thick, and it thins out toward the skin it touches.
  float see = cover(vC), solid = 1.0; if (uNF.z > 0.5 && vC.w > 1.0) { float zs = textureLod(tDepth, vC.xy / vC.w * 0.5 + 0.5, 0.0).r; if (zs < 1.0) { float gap = uNF.x * uNF.y / (uNF.y - zs * (uNF.y - uNF.x)) - (vC.w - vR * 0.85 * z); solid = smoothstep(0.0, vR * 0.30, gap); } }
  al *= see * solid; if (al < 0.006) discard;
  vec3 N = normalize(vec3(vQ * 0.9, z * 0.8 + 0.2) + vG * 0.45 + vec3(g * 0.6, 0.0)); float d = dot(N, vL), lit = smoothstep(-0.55, 0.85, d), crease = mix(0.50, 1.0, smoothstep(0.10, 0.70, h)) * (0.86 + 0.28 * fine) * mix(0.60, 1.0, smoothstep(-0.9, 0.5, vQ.y));
  float glow = 0.30 * smoothstep(0.1, -0.9, vL.z);   // against the sun the light comes through all of it, evenly
  vec3 col = vSun * (0.10 + 0.80 * lit * crease + glow) + mix(vDown, vUp, N.y * 0.5 + 0.5) * (0.55 + 0.45 * crease);
  gl_FragColor = vec4((col * vThru + vHaze) * al, al);
}`;

// One tile of heaped lobes: r height (round tops, narrow dark creases), g b its slope, a a finer plain noise for the wisps.
function puffTexture(rnd) {
  const S = 256, H = new Float32Array(S * S), F = new Float32Array(S * S), fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  const layer = (out, n, gain, fold) => { const L = Float32Array.from({ length: n * n }, rnd); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S * n, v = y / S * n, i = Math.floor(u), j = Math.floor(v), a = fade(u - i), b = fade(v - j), i1 = (i + 1) % n, j1 = (j + 1) % n;
    const q = (L[j * n + i] * (1 - a) + L[j * n + i1] * a) * (1 - b) + (L[j1 * n + i] * (1 - a) + L[j1 * n + i1] * a) * b; out[y * S + x] += gain * (fold ? Math.min(Math.abs(2 * q - 1) * 2.2, 1) : q); } };
  layer(H, 3, 0.50, true); layer(H, 7, 0.27, true); layer(H, 15, 0.15, true); layer(H, 31, 0.08, true); layer(F, 9, 0.5, false); layer(F, 21, 0.3, false); layer(F, 47, 0.2, false);
  const d = new Uint8Array(S * S * 4), at = (x, y) => H[((y + S) % S) * S + (x + S) % S], c = v => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const o = (y * S + x) * 4; d[o] = c(at(x, y)); d[o + 1] = c(0.5 - (at(x + 2, y) - at(x - 2, y)) * 3.0); d[o + 2] = c(0.5 - (at(x, y + 2) - at(x, y - 2)) * 3.0); d[o + 3] = c(F[y * S + x]); }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

export function buildFoam(hist, rnd, shared, quality, cover) {
  const K = quality === 'low' ? 0.6 : 1, A = [], W = [], one = (kind, which, life) => { A.push((rnd() * 2 - 1) * Math.PI, kind, rnd(), life); W.push(which); };
  // Mist first, core after it: the thick water stands before its own haze. Instances are drawn in this order, and all of it after the sheets and drops, which show only beyond its rim.
  for (let w = 0; w < 2; w++) for (let i = 0; i < 10 * K; i++) one(1, w, 9.5 + 2 * rnd());
  for (let w = 0; w < 2; w++) for (let i = 0; i < 72 * K; i++) one(0, w, 4.5 + 3.5 * rnd());
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4)); g.setAttribute('iW', new THREE.InstancedBufferAttribute(new Float32Array(W), 1)); g.instanceCount = W.length;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...PREMUL, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...hist.uniforms, ...shared, ...cover.u, tPuff: { value: puffTexture(rnd) } }, vertexShader: VERT, fragmentShader: FRAG }));
  m.frustumCulled = false; m.renderOrder = 23; return m;
}
