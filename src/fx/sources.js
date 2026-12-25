// Where water leaves the animal, and how fast. Sheets and loose drops ask the same function, so drops come off the sheets they belong to.
import * as THREE from 'three';
import { GLSL_HISTORY } from './history.js';

export const LINE = 0, RING = 1, FIN = 2, UP = 3, DOWN = 4, BLOW = 5;   // along the body, round it, off a fin, out of the cloud, back into it, breath
export const BREATH = { uBlow: { value: new THREE.Vector4(-100, 1.7, 0.07, 0) }, uBlowAt: { value: new THREE.Vector4(0, 50, 0, 0) } };   // start, length, place, on; offset right and up
export const GLSL_SOURCE = GLSL_HISTORY + /* glsl */`
uniform sampler2D tFall; uniform vec4 uBlow, uBlowAt;
struct Leave { vec3 p, v, from, along, out_; float amount, k, h, top, steep; bool gone; };   // place, speed, speed of the skin there, direction of the edge, outward, drag, share of it along the flight, cloud top, how upright the body is
float puff(vec2 q, float l) { return clamp(0.5 + 2.4 * (textureLod(tFall, q, l).a - 0.5), 0.0, 1.0); }
float bump(float s, float m, float w) { s = (s - m) / w; return exp(-s * s); }
float eyeSide(float s) { return uSide[int(clamp(s * 32.6, 0.0, 31.0))]; }   // which side of the body the eye is on: +1 right, -1 left (worked out in fx.js, once for each stretch of the body)
// Air does not fall straight: the older the water, the further eddies have carried it off. Neighbours are carried alike, so curtains stay curtains.
vec3 eddy(float kind, vec2 at, float tb, float age) { vec2 q = vec2(kind < 1.5 ? at.x * 11.0 + at.y * 0.5 : at.x * 0.9 + at.y * 0.3, tb * 0.21) + kind * 0.23; return (vec3(puff(q, 4.0), puff(q + 0.31, 4.0), puff(q + 0.63, 4.0)) - 0.5) * pow(age, 1.25) * vec3(3.4, 1.4, 3.4); }
// at: s and angle; angle and shell for the splash and the breath; number and place for a fin. off: skin from the centre line (right, up, tangent). nrm: outward (right, up).
Leave leave(float kind, vec2 at, vec3 off, vec2 nrm, float seed, float tb) {
  Leave o; o.gone = false; o.h = 0.45; o.steep = 0.5;
  if (kind < 1.5) {
    Birth b = birthAt(at.x, tb); o.steep = abs(b.tan.y); vec2 q = vec2(kind < 0.5 ? at.x * 4.7 : at.y * 0.4775, tb * 0.085); float g = puff(q, 5.0), f = puff(q * 1.7 + 0.37, 5.0);
    o.out_ = b.right * nrm.x + b.up * nrm.y; o.along = kind < 0.5 ? b.tan : cross(b.tan, o.out_); o.from = b.vel; o.top = b.top; o.k = mix(0.17, 0.36, g); o.p = b.pos + (b.right * off.x + b.up * off.y) * b.scale + b.tan * off.z;
    o.v = b.vel * 0.97 + o.out_ * (1.0 + 6.0 * f) + b.tan * (g - 0.5) * 6.0;
    o.amount = pour(b.dry) * (0.25 + 0.75 * smoothstep(0.24, 0.72, puff(q * 1.31 + vec2(0.11, 0.05) * tb * 0.3 + 0.71, 4.5)));
    o.gone = b.dry <= 0.0 && dryAt(at.x, tb + 1.1) < -0.3 && dryAt(at.x, tb - 1.1) < -0.3;   // no water well before and after, or the triangles beside it would stretch across the picture
  } else if (kind < 2.5) {
    vec3 w; vec4 f = finAt(at.x, at.y, tb, o.from), e = finAt(at.x, at.y + 0.07, tb, w); float g = puff(vec2(at.y * 1.3, tb * 0.11), 5.0); o.p = f.xyz; o.along = normalize(e.xyz - f.xyz + 1e-4); o.out_ = vec3(0.0); o.v = o.from * 0.94 + vec3(0.0, 1.0, 0.0); o.k = mix(0.18, 0.36, g); o.top = -40.0;
    o.amount = f.w > 0.0 ? smoothstep(0.0, 0.3, f.w) * (0.30 + 0.70 * exp(-f.w / 7.0)) * smoothstep(0.2, 0.7, g) : 0.0; o.gone = f.w < 0.0;
  } else if (kind < 4.5) {
    bool up = kind < 3.5; int w = up ? 0 : 1; vec4 x = crossAt(w, tb); Birth b = birthAt(x.x, tb); float th = at.x, u = th / 6.2831853, s = x.x; vec3 N = b.up * cos(th) + b.right * sin(th);
    float wide = pow(abs(sin(th)), 3.0) * (60.0 * bump(s, 0.20, 0.05) + 24.0 * bump(s, 0.58, 0.04) + 105.0 * bump(s, 0.975, 0.03)), level = x.z + (up ? -8.0 : 8.0) + 34.0 * fract(seed * 23.7);   // fins and flukes hit the cloud beside the body
    o.p = b.pos + N * (girth(s) + 1.0 + wide + (up ? 42.0 : 24.0) * at.y * at.y); if (abs(b.tan.y) > 0.2) o.p += b.tan * clamp((level - o.p.y) / b.tan.y, -150.0, 150.0); o.p.y = mix(o.p.y, level, 0.8);
    vec3 H = normalize(vec3(o.p.x - b.pos.x, 0.0, o.p.z - b.pos.z) + vec3(1e-3, 0.0, 0.0)); H = normalize(H + 0.6 * vec3(N.x, 0.0, N.z)); float a = puff(vec2(u * 2.0, tb * 0.11) + kind * 0.37 + at.y * 0.21, 5.0), c = puff(vec2(u * 5.0, tb * 0.19) + kind * 0.19 + 0.5, 5.2), J = a * 0.62 + c * 0.38;
    float force = smoothstep(12.0, 80.0, x.w) * (up ? 0.80 + 0.35 * smoothstep(0.16, 0.02, s) : 0.62 + 0.70 * smoothstep(0.24, 0.06, s) + 0.25 * bump(s, 0.56, 0.05) + 0.65 * smoothstep(0.92, 0.965, s));
    o.out_ = H; o.along = cross(vec3(0.0, 1.0, 0.0), H); o.from = vec3(0.0); o.v = b.vel * (up ? 0.08 + 0.20 * J * J : 0.0) + (H * (up ? 5.0 + 20.0 * J * (0.35 + at.y) : 9.0 + 46.0 * J * (0.30 + at.y)) + vec3(0.0, (up ? 16.0 + 46.0 * J * J * (1.0 - 0.3 * at.y) : 42.0 + 70.0 * J * J * (1.0 - 0.45 * at.y)) * (0.60 + 0.65 * fract(seed * 41.3)), 0.0)) * force;
    o.k = (up ? 0.17 : 0.12) + 0.13 * (1.0 - J); o.h = 0.8; o.top = x.z - 25.0; o.amount = x.y * smoothstep(0.0, 0.5, force) * smoothstep(0.16, 0.55, J); o.gone = tb < began(w) - 1.2;
  } else {
    Birth b = birthAt(uBlow.z, tb); float f = (tb - uBlow.x) / uBlow.y, th = at.x, g = puff(vec2(th / 6.2831853 * 2.0, tb * 0.9) + at.y, 4.0); vec3 S = b.right * cos(th) + b.tan * sin(th), N = normalize(b.up + S * at.y * (0.75 + 0.5 * g) - b.tan * 0.10);
    o.p = b.pos + b.up * uBlowAt.y + b.right * uBlowAt.x + S * 1.6; o.out_ = S; o.along = cross(b.up, S); o.from = b.vel; o.v = b.vel * 0.93 + N * (1.0 - 0.60 * f) * (62.0 + 74.0 * g); o.k = 0.72; o.h = 1.0; o.top = -500.0;
    o.amount = uBlow.w * smoothstep(-0.02, 0.10, f) * smoothstep(1.02, 0.6, f); o.gone = uBlow.w < 0.5;
  }
  return o;
}
`;
