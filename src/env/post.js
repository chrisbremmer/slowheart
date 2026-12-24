// Puts sky, ocean, clouds and objects together, then lens and film: bloom, a faint flare, exposure, tone curve, grade, dither.
import * as THREE from 'three';
import { Pass, target } from './gpu.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from './lighting.js';
import { GLSL_NOISE } from '../core/shared.js';
const COMP = GLSL_NOISE + GLSL_LIGHT + `uniform sampler2D tObj, tA, tB; uniform mat4 uInvVP; uniform vec2 uCS;
vec4 dec(vec4 c){ return vec4(max(c.rgb, vec3(0)), clamp(c.a, 0.0, 1.0)); }
vec4 cub(sampler2D t, vec2 uv, vec2 sz){ vec2 p = uv * sz, c = floor(p - 0.5) + 0.5, f = p - c, f2 = f * f, f3 = f2 * f; vec2 w0 = -0.5 * f3 + f2 - 0.5 * f, w1 = 1.5 * f3 - 2.5 * f2 + 1.0, w3 = 0.5 * f3 - 0.5 * f2, w2 = 1.0 - w0 - w1 - w3, w12 = w1 + w2, c0 = (c - 1.0) / sz, c12 = (c + w2 / w12) / sz, c3 = (c + 2.0) / sz;
  vec4 s = textureLod(t, vec2(c12.x, c0.y), 0.0) * w12.x * w0.y + textureLod(t, vec2(c0.x, c12.y), 0.0) * w0.x * w12.y + textureLod(t, c12, 0.0) * w12.x * w12.y + textureLod(t, vec2(c3.x, c12.y), 0.0) * w3.x * w12.y + textureLod(t, vec2(c12.x, c3.y), 0.0) * w12.x * w3.y;
  return s / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y); }
vec2 wv(vec2 p, float s){ float e = 0.35; float a = shNoise(p); return vec2(shNoise(p + vec2(e, 0)) - a, shNoise(p + vec2(0, e)) - a) * s; }
vec3 ocean(vec3 rd){ float t = (-1400.0 - uCamPos.y) / rd.y; vec3 p = uCamPos + rd * t; float lod = clamp(1.0 - t / 16000.0, 0.15, 1.0);
  vec2 q = p.xz + uTime * vec2(5.0, 3.0); vec2 g = wv(q * 0.011, 0.20) + wv(q.yx * 0.031 + 7.0, 0.22) + wv(q * 0.09 - uTime * 0.1, 0.26 * lod) + wv(q.yx * 0.27, 0.22 * lod * lod);
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y)), r = reflect(rd, n); r.y = abs(r.y); float f = 0.02 + 0.98 * pow(1.0 - max(dot(n, -rd), 0.0), 5.0), shd = exp(-0.5 * shLV(uLV1, vec3(p.x, -430.0, p.z), 96.0).g);
  vec3 h = normalize(uSunDir - rd); float s = pow(max(dot(n, h), 0.0), 900.0) * 60.0; vec3 c = vec3(0.006, 0.016, 0.027) * uAmb[0].b * 2.5 + shSky(r) * f * vec3(0.55, 0.8, 1.0) * (0.14 + 0.45 * shd) + uSunCol * s * shd * f * 6.0;
  // Only the air above the deck is sunlit; below it the haze is deep blue shade, brighter where the sun gets through.
  float k = clamp((uCamPos.y + 200.0) / max(uCamPos.y + 1400.0, 1.0), 0.0, 1.0) * t; vec3 T1 = shHazeT(uCamPos, rd, k), T2 = exp(-vec3(0.8, 1.0, 1.3) * (t - k) / 11000.0);
  return mix(shHazeCol(rd), mix(uAmb[0] * vec3(0.10, 0.17, 0.30) + uSunCol * 0.012 * shd, c, T2), T1); }
void main(){ vec4 fp = uInvVP * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 rd = normalize(fp.xyz / fp.w - uCamPos);
  vec4 ob = texture(tObj, vUv), A = dec(cub(tA, vUv, uCS)); vec3 bg = vec3(0);
  if (A.a > 0.004 && ob.a < 1.0) { if (rd.y > -0.012) { bg = shSkyRaw(normalize(vec3(rd.x, max(rd.y, 0.0) + 0.004, rd.z))); float m = dot(rd, uSunDir); float disc = smoothstep(0.99997, 0.999982, m); bg += uSunCol * (110.0 * disc + 1.3 * pow(max(m, 0.0), 2200.0) + 0.16 * pow(max(m, 0.0), 220.0) + 0.05 * pow(max(m, 0.0), 24.0)); } else bg = ocean(rd);
    bg = mix(shHazeCol(rd), bg, rd.y < 0.0 ? smoothstep(-0.012, -0.045, rd.y) : 1.0); }
  vec3 c = bg * A.a + A.rgb; if (ob.a > 0.0) { vec4 B = dec(textureLod(tB, vUv, 0.0)); c = c * (1.0 - ob.a) + ob.rgb * B.a + B.rgb * ob.a; }
  o0 = vec4(min(max(c, vec3(0)), vec3(600.0)), 1.0); }`;
const DOWN = `uniform sampler2D t; uniform vec2 e; uniform float first; vec3 s(vec2 o){ vec3 c = textureLod(t, vUv + o * e, 0.0).rgb; if (first > 0.5) { c = min(c, vec3(160.0)); } return c; }
void main(){ vec3 a = s(vec2(-1, -1)) + s(vec2(1, -1)) + s(vec2(-1, 1)) + s(vec2(1, 1)); vec3 b = s(vec2(-2, -2)) + s(vec2(2, -2)) + s(vec2(-2, 2)) + s(vec2(2, 2)), c = s(vec2(-2, 0)) + s(vec2(2, 0)) + s(vec2(0, -2)) + s(vec2(0, 2)), d = s(vec2(0)); o0 = vec4(a * 0.125 + b * 0.03125 + c * 0.0625 + d * 0.125, 1.0); }`;
const UP = `uniform sampler2D t, u; uniform vec2 e; uniform float k; void main(){ vec3 c = vec3(0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += textureLod(t, vUv + vec2(x, y) * e, 0.0).rgb * float((2 - abs(x)) * (2 - abs(y))); o0 = vec4(mix(textureLod(u, vUv, 0.0).rgb, c / 16.0, k), 1.0); }`;
const FILM = `uniform sampler2D tC, tBl; uniform float uExp, uAspect; uniform vec3 uSunS; uniform float uT;
float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// Filmic curve with a long shoulder: linear in the shadows, a gentle toe, and highlights that lose colour as film does.
vec3 curve(vec3 x){ const float a = 1.48, b = 0.93, c = 0.30, d = 0.60; x = max(x, vec3(0)); return pow(x, vec3(a)) / (pow(x, vec3(a * b)) * 0.97 + 0.225); }
void main(){ vec3 c = texture(tC, vUv).rgb, b = texture(tBl, vUv).rgb; c = mix(c, b, 0.12);
  vec2 q = vUv - 0.5; if (uSunS.z > 0.0) { vec2 s = uSunS.xy - 0.5; vec2 r = (q - s) * vec2(uAspect, 1.0); float d = length(r); c += b * 0.0 + vec3(1.0, 0.75, 0.5) * uSunS.z * 0.05 / (0.03 + d * d * 6.0) * 0.12;
    vec2 g = (q + s * 0.55) * vec2(uAspect, 1.0); c += vec3(0.35, 0.6, 1.0) * uSunS.z * 0.010 * smoothstep(0.10, 0.075, length(g)); g = (q + s * 1.1) * vec2(uAspect, 1.0); c += vec3(1.0, 0.55, 0.3) * uSunS.z * 0.008 * smoothstep(0.16, 0.05, length(g)); }
  c *= uExp * (1.0 - 0.42 * dot(q, q)); c *= vec3(0.88, 1.05, 1.14);                                        // white balance: a camera set for early morning
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(vec3(l), c, 1.12); c.g -= 0.75 * max(c.g - 0.5 * (c.r + c.b), 0.0); c = max(c, vec3(0)); float pk = max(c.r, max(c.g, c.b)); c = mix(c, vec3(l), smoothstep(1.2, 14.0, pk) * 0.42);
  c = curve(c); l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c += mix(vec3(-0.004, 0.0, 0.012), vec3(0.010, 0.003, -0.012), smoothstep(0.05, 0.8, l)) * (1.0 - l);
  c = clamp(c, 0.0, 1.0); c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  vec2 px = gl_FragCoord.xy; float n = h(px + 0.5) + h(px + 91.7) - 1.0; o0 = vec4(c + n / 255.0, 1.0); }`;
export class Post {
  constructor(r) {
    this.r = r; this.cu = { ...LIGHT_UNIFORMS, tObj: { value: null }, tA: { value: null }, tB: { value: null }, uInvVP: { value: new THREE.Matrix4() }, uCS: { value: new THREE.Vector2() } }; this.comp = new Pass(r, COMP, this.cu);
    this.du = { t: { value: null }, e: { value: new THREE.Vector2() }, first: { value: 0 } }; this.down = new Pass(r, DOWN, this.du); this.uu = { t: { value: null }, u: { value: null }, e: { value: new THREE.Vector2() }, k: { value: 0.6 } }; this.up = new Pass(r, UP, this.uu);
    this.fu = { tC: { value: null }, tBl: { value: null }, uExp: { value: 1 }, uAspect: { value: 1 }, uSunS: { value: new THREE.Vector3() }, uT: { value: 0 } }; this.film = new Pass(r, FILM, this.fu);
    this.hdr = target(4, 4); this.d = Array.from({ length: 6 }, () => target(4, 4)); this.b = Array.from({ length: 5 }, () => target(4, 4)); this.sun = new THREE.Vector3(); this.f = new THREE.Vector3();
  }
  resize(w, h) { this.hdr.setSize(w, h); this.fu.uAspect.value = w / h; this.d.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1)))); this.b.forEach((t, i) => t.setSize(this.d[i].width, this.d[i].height)); }
  draw(obj, view, camera, inv, exposure) {
    const c = this.cu; c.tObj.value = obj.texture; c.tA.value = view.A; c.tB.value = view.B; c.uInvVP.value.copy(inv); c.uCS.value.copy(view.ru.uOut.value); this.comp.draw(this.hdr);
    let s = this.hdr; this.d.forEach((t, i) => { this.du.t.value = s.texture; this.du.e.value.set(1 / s.width, 1 / s.height); this.du.first.value = i ? 0 : 1; this.down.draw(t); s = t; });
    for (let i = 4; i >= 0; i--) { this.uu.t.value = s.texture; this.uu.u.value = this.d[i].texture; this.uu.e.value.set(1 / s.width, 1 / s.height); this.up.draw(this.b[i]); s = this.b[i]; }
    const v = this.sun.copy(LIGHT_UNIFORMS.uSunDir.value).multiplyScalar(1000).add(camera.position).project(camera), on = camera.getWorldDirection(this.f).dot(LIGHT_UNIFORMS.uSunDir.value) > 0 && Math.abs(v.x) < 1.3 && Math.abs(v.y) < 1.3;
    this.fu.uSunS.value.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, on ? 1 : 0); this.fu.tC.value = this.hdr.texture; this.fu.tBl.value = s.texture; this.fu.uExp.value = exposure; this.film.draw(null);
  }
}
