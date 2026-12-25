// What a sheet turns into: threads, and veils of drops too small to see. Both are ribbons that face the eye, in two forms.
// Falls: a ribbon lies through all the water that left one place on the skin, one after another, so it hangs and trails as falling water does.
// Jets (the splash, the breath): a ribbon lies through the water that left at one moment, the fastest at the tip. So it shoots out, stretches, thins and sinks.
// The pattern on a ribbon belongs to the water and travels with it. Seen end on a ribbon would be a round blot, so it fades before that.
import * as THREE from 'three';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { GLSL_WATER, BODY, FRONT, PREMUL } from './light.js';
import { GLSL_SOURCE, LINE, FIN, UP, DOWN, BLOW } from './sources.js';

const VERT = '#define BALLS 1\n' + GLSL_LIGHT + GLSL_WATER + GLSL_SOURCE + /* glsl */`
attribute vec4 aA, aB, aC;       // aA: place (as in sources.js), kind, way along the ribbon 0..1.  aB: skin right, up, tangent; side of the ribbon, 1 thread or 2 veil.  aC: normal right, up; own number, life
uniform vec2 uRes; varying vec4 vCol, vT, vW;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vT = vW = vec4(0.0); float kind = aA.z, u = aA.w, sd = aC.z, life = aC.w, veil = abs(aB.w) - 1.0, r = sd, age, tb; vec2 at = aA.xy, nrm = aC.xy; vec3 off = aB.xyz; bool jet = kind > 2.5;
  if (kind > 4.5) { tb = uBlow.x + fract(sd * 13.7) * uBlow.y; age = uNow - tb; if (uBlow.w < 0.5 || age < 0.0 || age > life) return; }
  else if (jet) { float c = uNow / life + sd, n = floor(c); age = (c - n) * life; tb = uNow - age; r = fract(sd + n * 0.618); at.x += r * 6.2831853; }
  else { age = life * pow(u, 1.4); tb = uNow - age; }
  if (kind < 1.5 && fract(sd * 37.0) < 0.75 && eyeSide(at.x) * off.x < 0.0) { off.x = -off.x; nrm.x = -nrm.x; at.y = -at.y; }
  Leave l = leave(kind, at, off, nrm, r, tb); if (l.gone || (jet && l.amount < 0.01)) return;
  float a = fract(r * 57.31), b = fract(r * 91.7), c = fract(r * 173.3), k = l.k * (jet ? 0.85 + 0.6 * a : 0.92 + 0.25 * a) * (1.0 + 0.35 * veil); vec3 v0 = l.v + l.out_ * (jet ? 6.0 * (b - 0.5) : 5.0 * b * b * b) + (vec3(a, b, c) - 0.5) * (jet ? 8.0 : 1.2), v, p, way;
  // In a jet the fastest water leaves first and slower water follows for a second or two, so the tip has fallen longer than the root: the jet bows over instead of standing as a straight ray.
  float lag = jet ? (kind > 4.5 ? 0.5 : 1.0 + 1.6 * b) : 0.0, au = max(age - (1.0 - u) * lag, 0.0);
  if (jet) { vec3 w = kind > 4.5 ? l.from * 0.93 : vec3(0.0); k *= 1.0 + 0.4 * u; p = l.p + fell(w + (v0 - w) * mix(0.1, 1.0, u), k, l.h, au, v); way = (l.p + fell(w + (v0 - w) * mix(0.1, 1.0, u + 0.05), k * (1.0 + 0.02 / (1.0 + 0.4 * u)), l.h, max(age - (0.95 - u) * lag, 0.0), v) - p) * 20.0; p += eddy(kind, at + vec2(0.35 * u, 0.0), tb, au); }
  else { p = l.p + fell(v0, k, l.h, age, v) + eddy(kind, at, tb, age); way = v - l.from + l.out_ * 0.5; }
  vec3 eye = p - uCamPos; float d = length(eye), px = uRes.y * 0.5 * projectionMatrix[1][1] / d; vec4 e = projectionMatrix * viewMatrix * vec4(p, 1.0); if (e.w < 2.0) return; vec4 f = projectionMatrix * viewMatrix * vec4(p + way * 0.05, 1.0);
  vec2 dir = (f.xy / f.w - e.xy / e.w) * uRes; float run = length(dir) * 10.0; dir = run > 1e-2 ? normalize(dir) : vec2(0.0, 1.0);   // run: pixels that a second of water, or a whole jet, takes up
  float born = !jet ? 1.3 + 3.6 * c * c : kind > 4.5 ? 2.0 + 3.0 * c : 4.5 + 9.0 * c, grown = (born + (jet ? 1.2 + 1.8 * b : 0.6 + 1.5 * b) * age) * (jet ? 1.0 - 0.5 * u : 1.0);
  float thread = (0.34 + 0.55 * c * c * c) * pow(500.0 / clamp(d, 80.0, 1500.0), 0.3) * uRes.y / 1080.0, wide = mix(thread, grown * px, veil), half_ = max(wide, mix(0.55, 2.0, veil)), x = sign(aB.w);
  float amount = clamp(l.amount * 1.6 - 0.5 * a, 0.0, 1.0) * smoothstep(l.top - (jet ? 90.0 : 40.0), l.top + 5.0, p.y) * min(wide / half_, 1.0) * unhidden(uFrontVP * vec4(p, 1.0), d);
  amount *= jet ? smoothstep(0.0, 0.10, u) * pow(1.0 - u, 0.8) * smoothstep(0.0, 0.4, au) * smoothstep(life, life * 0.45, age) : smoothstep(0.0, 0.15 + 0.35 * veil, age) * smoothstep(1.0, 0.4, u);
  if (veil < 0.5) amount *= smoothstep(25.0, 90.0, d) * exp(-age * (0.10 + 0.4 * a)) * 0.45;
  else {
    // A flat ribbon must not be cut by the round body: it fades by the room it has, at its middle and at either edge. In front of dark skin it stays thin, or the animal would look like glass.
    vec3 side = (vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * -dir.y + vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) * dir.x) * x * half_ / px; float room = half_ / px * (jet ? 1.0 : 1.0 - 0.8 * smoothstep(0.2, 0.7, dot(l.out_, -eye) / d)) + 1.0;
    amount *= smoothstep(0.0, 1.0, clearOf(p) / room + (jet ? 0.0 : 0.25)) * smoothstep(0.0, 1.0, clearOf(p + side) / room + (jet ? 0.0 : 0.25)) * mix(1.0, kind > 2.5 ? 0.35 : 0.45, block(p, eye / d, 0.0));
    amount *= smoothstep(110.0, 380.0, d) * smoothstep(jet ? 0.8 : 0.35, jet ? 3.0 : 1.7, run / half_) * (!jet ? 0.80 * pow(born / grown, 0.5) : kind > 4.5 ? 0.62 : kind < 3.5 ? 0.80 : 1.0);
  }
  Lit s = lightWater(p, mix(1.1, 0.8, veil)); float high = !jet || kind > 4.5 ? 1.0 : 0.40 + 0.60 * smoothstep(0.0, 130.0, p.y - l.top); vCol = vec4((s.sun * mix(1.15, 0.80, veil) * high + s.amb * 1.1) * s.thru + s.haze, amount);
  half_ += 1.0; vT = vec4(x * half_, half_, jet ? 2.0 - 2.4 * u : tb, age); vW = vec4(r * 11.7, x * born / 96.0, veil, jet ? 0.45 : 0.30); e.xy += vec2(-dir.y, dir.x) * x * half_ * 2.0 / uRes * e.w; gl_Position = e;
}`;
const FRAG = /* glsl */`uniform sampler2D tFall; varying vec4 vCol, vT, vW;
void main() {
  if (vCol.a < 0.008) discard; float a, age = vT.w; vec2 q = vec2(vW.x, vT.z * 0.33);
  if (vW.z < 0.5) { float g = texture(tFall, q).g + 0.6 * texture(tFall, vec2(q.x * 3.0 + 0.4, q.y * 2.7)).g, tear = vW.w + 0.42 * smoothstep(0.0, 2.6, age); a = smoothstep(tear, tear + 0.40, g) * (1.0 - smoothstep(vT.y - 1.55, vT.y - 0.45, abs(vT.x))); }
  else {
    // Three things in a veil: streaks where the sheet still holds, mist where it is gone, and in both the grain of single drops.
    vec4 s = texture(tFall, q + vec2(vW.y, 0.0)), t = texture(tFall, vec2(q.x * 1.7 + vW.y * 2.6, q.y * 2.1)); float x = vT.x / vT.y + (t.a - 0.5) * 0.7, edge = max(1.0 - x * x, 0.0), old = smoothstep(0.3, 4.0, age), grain = max(s.b, 0.8 * t.b);
    float line = smoothstep(0.10, 0.85, s.g * 0.7 + t.g * 0.6), mist = smoothstep(0.30 + 0.12 * old, 0.72, s.a * 0.55 + t.a * 0.45); a = edge * edge * (mist * (0.22 + 0.30 * old) + line * mix(1.0, 0.35, old) * (0.4 + 0.6 * mist) + edge * grain * (0.35 + 0.65 * mist) * 1.1);
  }
  a *= vCol.a; if (a < 0.004) discard; gl_FragColor = vec4(vCol.rgb * a, a);
}`;
export function buildRibbons(skin, flow, falls, tex, hist, rnd, shared, quality) {
  const K = quality === 'low' ? 0.3 : quality === 'medium' ? 0.6 : 1, mat = new THREE.ShaderMaterial({ ...PREMUL, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...FRONT, ...hist.uniforms, ...shared, tFall: { value: tex } }, vertexShader: VERT, fragmentShader: FRAG });
  const mesh = (veils, threads, rows, make) => {
    const A = [], B = [], C = [], I = [], V = Math.round(veils * K), N = V + Math.round(threads * K);   // veils first: threads lie over them
    for (let i = 0, tries = 0; i < N && tries < 1e6; tries++) {
      const veil = i < V, s = make(i, veil); if (!s) continue; i++; const [at, kind, off, nrm, life] = s, sd = rnd(), o = A.length / 4;
      for (let j = 0; j <= rows; j++) for (const e of [-1, 1]) { A.push(at[0], at[1], kind, j / rows); B.push(off[0], off[1], off[2], e * (veil ? 2 : 1)); C.push(nrm[0], nrm[1], sd, life); }
      for (let j = 0; j < rows; j++) { const p = o + j * 2; I.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(A.length / 4 * 3), 3)); for (const [n, a] of [['aA', A], ['aB', B], ['aC', C]]) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(a), 4)); g.setIndex(I);
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 22; return m;
  };
  const side = () => rnd() < 0.5 ? -1 : 1, some = (a, b) => a + (b - a) * rnd(), O = [0, 0, 0];
  const body = mesh(520, 1100, 13, (i, veil) => {
    if (i % 9 === 0) { const f = Math.floor(rnd() * 6); return [[f, Math.sqrt(rnd()) * 0.98], FIN, O, O, some(3, 5)]; }
    if (i % 9 > (veil ? 3 : 1)) { const [s, th] = falls.near(rnd), p = skin.at(s, th); return [[s, th], LINE, [p[0], p[1], p[2]], [p[3], p[4]], veil ? some(5, 9) : 2.5 + 6.5 * rnd() ** 1.5]; }
    const jaw = i % 9 === 1 && !veil, back = i % 9 === 1 && veil, s = jaw ? 0.01 + 0.10 * rnd() : 0.01 + 0.94 * rnd() ** 1.1, th = jaw ? side() * some(1.6, 2.1) : back ? side() * 0.25 * rnd() : side() * (0.9 + 2.24 * Math.sqrt(rnd())), p = skin.at(s, th); if (rnd() > Math.max(flow(s, th), 0.3)) return null;
    return [[s, th], LINE, [p[0], p[1], p[2]], [p[3], p[4]], some(3.5, 7.5)];
  });
  const crown = kind => mesh(kind === UP ? 420 : 640, 420, 9, (i, veil) => [[rnd() * 6.2832, rnd()], kind, O, O, kind === UP ? some(5, 9) : some(8, 12.5)]);
  return { body, up: crown(UP), down: crown(DOWN), breath: mesh(90, 60, 7, () => [[rnd() * 6.2832, 0.24 * Math.sqrt(rnd())], BLOW, O, O, some(4, 6)]) };
}
