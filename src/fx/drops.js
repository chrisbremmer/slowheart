// Loose drops, tens of thousands: hard white dots close to the source, lost in the haze further on. They come in strings torn from one thread.
// Each is a single point to the graphics card. Birth, flight and death are one formula of time.
import * as THREE from 'three';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { GLSL_NOISE } from '../core/shared.js';
import { GLSL_WATER, BODY, FRONT, PREMUL } from './light.js';
import { GLSL_SOURCE, LINE, FIN, UP, DOWN, BLOW } from './sources.js';

const VERT = '#define BALLS 1\n' + GLSL_LIGHT + GLSL_NOISE + GLSL_WATER + GLSL_SOURCE + /* glsl */`
attribute vec4 aA, aB, aC;       // aA: place (as in sources.js), kind, period.  aB: skin right, up, tangent; seconds behind the head of its string.  aC: normal right, up; number of the string, own number
uniform vec3 uCamVel; uniform vec2 uRes; varying vec4 vCol; varying vec4 vS;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; vCol = vS = vec4(0.0); float kind = aA.z, P = aA.w, n = 0.0, age, tb;
  if (kind > 4.5) { tb = uBlow.x + (aC.z + aB.w * 0.05) * uBlow.y; age = uNow - tb; if (uBlow.w < 0.5 || age < 0.0 || age > P) return; } else { float c = uNow / P + aC.z; n = floor(c); age = (c - n) * P - aB.w; if (age < 0.0) return; tb = uNow - age; }
  vec3 g = shHash3(vec3(n * 1.7 + 3.0, aC.z * 911.0, aA.x * 57.0)), o = shHash3(vec3(aC.w * 733.0, n + 5.0, aC.z * 71.0)), own = o - 0.5;      // g: the same for the whole string, o: its own
  vec2 at = aA.xy, nrm = aC.xy; vec3 off = aB.xyz; if (kind < 1.5) at.x += (g.x - 0.5) * 0.016; else if (kind > 2.5 && kind < 4.5) at.x += g.x * 0.4;
  if (kind < 1.5 && g.y < 0.75) { if (eyeSide(at.x) * off.x < 0.0) { off.x = -off.x; nrm.x = -nrm.x; at.y = -at.y; } }   // most of what falls on the far side nobody would see: let it fall on this side
  // Most points show nothing at any one moment. Whatever can tell that cheaply comes first: not torn off yet, spent, or from a place that was dry or thin.
  float late = kind < 1.5 ? 0.15 + 1.2 * o.x : 0.0; if (age <= late || age >= P - aB.w) return;
  float thick = kind > 4.5 ? 0.7 : smoothstep(0.25, 0.75, puff(kind < 2.5 ? vec2(at.x * 19.0 + at.y * 0.6, tb * 0.17) : vec2(at.x * 1.43 + at.y * 0.7, tb * 0.31), 4.0));
  if (kind < 1.5) { float most = pour(dryBetween(at.x, tb)); if (most < 0.01 || g.z > most * (0.22 + 3.0 * thick * thick) + 0.02) return; }
  Leave l = leave(kind, at, off, nrm, aC.w, tb); if (l.gone || l.amount < 0.01) return; if (g.z > l.amount * (kind < 2.5 ? 0.22 + 3.0 * thick * thick : 0.30 + 2.4 * thick * thick) + 0.02) return;
  float loose = o.y * o.y; vec3 v0 = l.v + l.out_ * (kind < 1.5 ? 11.0 * g.y * g.y : 6.0 * own.x) + (g - 0.5) * (kind < 1.5 ? 5.0 : 9.0) + own * (kind < 1.5 ? 1.5 + 6.0 * loose : 3.0 + 8.0 * loose), v; float k = l.k * (0.85 + 0.9 * g.x + 0.5 * loose); if (kind > 2.5) { vec3 w = kind > 4.5 ? l.from * 0.93 : vec3(0.0); v0 = w + (v0 - w) * mix(0.12, 1.08, sqrt(o.z)); k *= 0.9; }
  vec3 p = l.p + fell(v0, k, l.h, age, v); p += eddy(kind, at, tb, age); float d = distance(p, uCamPos); vec4 c = projectionMatrix * viewMatrix * vec4(p, 1.0); if (c.w < 1.0 || any(greaterThan(abs(c.xy), vec2(c.w * 1.05)))) return;
  float keep = pow(420.0 / max(d, 420.0), kind < 2.5 ? 1.3 : 0.8) - fract(aC.w * 7.7); if (keep < 0.0) return;   // far off more of them share a pixel, or the body would turn white
  float amount = smoothstep(0.0, 0.08, keep) * smoothstep(0.0, 0.3, age - late)   // it takes a while until a sheet has torn into drops
     * smoothstep(P - aB.w, (P - aB.w) * 0.6, age) * smoothstep(l.top - 40.0, l.top + 5.0, p.y) * (0.15 + 0.85 * smoothstep(60.0, 260.0, d)); if (kind > 4.5) amount *= 0.6 * smoothstep(P, 1.0, age);
  // Seen from anywhere a thread breaks up into drops about as small as the eye can still part: nearer, they part further. So their size is told in pixels.
  // In the photos nearly all of them are hard white dots two or three pixels across, a few larger: a wide spread of sizes with most of them faint reads as snow.
  // Large and glinting ones only where the water is thick and young: alone on dark skin or far out in the air they read as snow.
  float dense = clamp(l.amount * (0.3 + 0.9 * thick) * 1.5, 0.0, 1.0) * smoothstep(5.0, 1.2, age), near = pow(500.0 / clamp(d, 340.0, 1500.0), 0.3) * mix(0.8, 1.0, smoothstep(100.0, 300.0, d)), r = (0.42 + 0.30 * o.x + (0.14 * o.x + 0.85 * pow(o.z, 10.0)) * dense) * near * uRes.y / 1080.0, wide = max(r, 0.55); amount *= pow(r / wide, 1.25) * (0.30 + 0.70 * pow(o.y, 1.5)) * (0.36 + 0.64 * dense) * unhidden(uFrontVP * vec4(p, 1.0), d); if (amount < 0.012) return;
  vec4 e = projectionMatrix * viewMatrix * vec4(p + (v - uCamVel) * 0.004, 1.0); vec2 move = e.w > 0.5 ? (e.xy / e.w - c.xy / c.w) * uRes * 0.5 : vec2(0.0); float len = min(length(move), 60.0); if (len > 0.3) amount *= mix(1.0, 2.0 * wide / (2.0 * wide + len), 0.6); else move = vec2(1.0, 0.0);
  Lit s = lightWater(p, 1.25); vec3 rd = (p - uCamPos) / d; float al = min(amount, 1.0); vCol = vec4(((s.sun * (1.5 + 2.4 * step(0.85, o.x) * (0.4 + 0.6 * dense) + 1.1 * bow(rd)) + s.amb * 1.7) * s.thru + s.haze) * al, al);
  gl_PointSize = 2.0 * (wide + len * 0.5) + 2.0; vS = vec4(normalize(move) * vec2(1.0, -1.0), wide, len * 0.5); gl_Position = c;
}`;
const FRAG = /* glsl */`varying vec4 vCol; varying vec4 vS;
void main() { vec2 q = (gl_PointCoord - 0.5) * (2.0 * (vS.z + vS.w) + 2.0); float l = max(abs(dot(q, vS.xy)) - vS.w, 0.0), c = dot(q, vec2(-vS.y, vS.x)), a = 1.0 - smoothstep(vS.z - 0.5, vS.z + 0.5, sqrt(l * l + c * c)); if (a < 0.01) discard; gl_FragColor = vCol * a; }`;
export function buildDrops(skin, flow, falls, tex, hist, rnd, shared, quality) {
  const K = quality === 'low' ? 0.3 : quality === 'medium' ? 0.6 : 1, mat = new THREE.ShaderMaterial({ ...PREMUL, uniforms: { ...LIGHT_UNIFORMS, ...BODY, ...FRONT, ...hist.uniforms, ...shared, tFall: { value: tex } }, vertexShader: VERT, fragmentShader: FRAG });
  const cloud = (count, make) => {
    const A = [], B = [], C = [], N = Math.round(count * K); let id = 0;
    while (A.length / 4 < N) { const s = make(id++); if (!s) continue; const [at, kind, life, off, nrm, n, gap] = s, phase = rnd(); for (let i = 0, lag = 0; i < n; i++, lag += gap * (0.4 + 1.2 * rnd())) { A.push(at[0], at[1], kind, life); B.push(off[0], off[1], off[2], lag); C.push(nrm[0], nrm[1], phase, rnd()); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(A.length / 4 * 3), 3)); for (const [n, a] of [['aA', A], ['aB', B], ['aC', C]]) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(a), 4)); const m = new THREE.Points(g, mat); m.frustumCulled = false; m.renderOrder = 22.3; return m;
  };
  const side = () => rnd() < 0.5 ? -1 : 1, some = (a, b) => a + (b - a) * rnd(), few = () => 1 + Math.floor(5 * rnd() ** 2);
  const body = cloud(100000, i => {
    if (i % 9 === 0) { const f = Math.floor(rnd() * 6); return [[f, Math.sqrt(rnd()) * 0.98], FIN, some(3.5, 6), [0, 0, 0], [0, 0], few(), 0.03]; }
    if (i % 9 > 4) { const [s, th] = falls.near(rnd), p = skin.at(s, th); return [[s, th], LINE, some(4, 8), [p[0], p[1], p[2]], [p[3], p[4]], few(), 0.05]; }
    const s = i % 27 === 1 ? 0.004 + 0.11 * rnd() : 0.004 + 0.95 * rnd() ** 1.15, th = i % 27 === 1 ? side() * some(1.6, 2.1) : i % 7 === 0 ? side() * 0.3 * rnd() : side() * (0.7 + 2.44 * Math.sqrt(rnd())), p = skin.at(s, th); if (rnd() > Math.max(flow(s, th), i % 7 === 0 ? 0.5 : 0.35)) return null;
    return [[s, th], LINE, some(3.5, 7), [p[0], p[1], p[2]], [p[3], p[4]], few(), 0.05];
  });
  const crown = kind => cloud(kind === UP ? 30000 : 40000, () => [[rnd() * 6.2832, rnd()], kind, kind === UP ? some(5, 9) : some(7, 12.5), [0, 0, 0], [0, 0], 1, 0]);
  const breath = cloud(6000, () => [[rnd() * 6.2832, 0.26 * Math.sqrt(rnd())], BLOW, 5.5, [0, 0, 0], [0, 0], 1, 0]);
  return { body, up: crown(UP), down: crown(DOWN), breath };
}
