// From linear light to the screen: objects over clouds over sky, bloom, exposure, film curve, grading, dither.
import * as THREE from 'three';
import { U } from '../core/shared.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from './lighting.js';
import { GLSL_NOISE } from '../core/shared.js';
import { pass, draw, target } from './pass.js';

// High thin cloud, painted once into a panorama. u: azimuth, v: sqrt(elevation).
const CIRRUS = GLSL_NOISE + GLSL_LIGHT + /* glsl */`
layout(location=0) out vec4 o;
float ridge(vec2 p) { return 1.0 - abs(shNoise(p) * 2.0 - 1.0); }
void main() {
  float a = vUv.x * 6.2831853, y = vUv.y * vUv.y, c = sqrt(max(1.0 - y * y, 0.0)); vec3 d = vec3(cos(a) * c, y, sin(a) * c);
  float R = 6362.0, H = 6.5, t = -R * y + sqrt(R * R * y * y + 2.0 * R * H); vec2 p = d.xz * t;       // km on the shell
  mat2 rot = mat2(0.82, 0.57, -0.57, 0.82); p = rot * p;
  vec2 far = vec2(shFbm(p * 0.021 + 7.0), shFbm(p * 0.021 + 31.0)) - 0.5, near = vec2(shFbm(p * 0.11 + 3.0), shFbm(p * 0.11 + 17.0)) - 0.5;
  vec2 w = p * 0.042 + 1.5 * far + 0.30 * near;
  float cover = smoothstep(0.50, 0.74, shFbm(p * 0.017 + 43.0)) * smoothstep(0.30, 0.62, shFbm(p * 0.06 + 11.0));   // a few patches, empty sky between
  float f = 0.0, amp = 0.5; vec2 q = w * vec2(1.3, 5.2); for (int i = 0; i < 6; i++) { f += amp * ridge(q + f * 0.35); q = mat2(1.6, 0.75, -0.55, 1.95) * q + 5.7; amp *= 0.56; }
  float streak = smoothstep(0.58, 1.25, f) * cover;
  float mack = smoothstep(0.56, 0.85, shFbm(p * 0.031 + 90.0)) * smoothstep(0.36, 0.85, shNoise(p * 0.8 + 2.5 * near * 4.0) * 0.6 + 0.55 * shFbm(p * 1.7));
  float den = clamp(streak * 0.62 + mack * 0.30, 0.0, 1.0) * smoothstep(0.0, 0.10, y);
  float path = min(1.0 / max(y + 0.05, 0.05), 6.0); float al = 1.0 - exp(-den * 0.21 * path);
  float m = dot(d, uSunDir); float ph = 0.30 + 0.62 * pow(max(m, 0.0), 4.0) + 2.6 * pow(max(m, 0.0), 40.0);
  vec3 col = uSunCol * mix(vec3(1.06, 0.80, 0.74), vec3(1.04, 0.88, 0.76), smoothstep(0.75, 0.99, m)) * ph * (0.75 + 0.5 * f) + uSH[0] * 0.45;
  o = vec4(col * al * exp(-path * 0.05), al);
}`;
// Objects over clouds over sky. cl, nr: all cloud, and the cloud in front of the object. obj, z: the object in this pixel. a: bare sky away from the sun, for the grade.
export const GLSL_COMPOSE = /* glsl */`
uniform sampler2D tObj, tCirrus;
vec4 compose(vec4 cl, vec4 nr, vec4 obj, float z, vec3 rd) {
  float al = clamp(obj.a, 0.0, 1.0); vec3 bg = cl.rgb;
  if (cl.a > 0.001) {
    vec3 sky = shSky(vec3(rd.x, max(rd.y, 0.0004), rd.z)); vec4 ci = textureLod(tCirrus, vec2(atan(rd.z, rd.x) / 6.2831853 + 1.0, sqrt(max(rd.y, 0.0))), 0.0); sky = sky * (1.0 - ci.a) + ci.rgb;
    float m = dot(rd, uSunDir), ang = acos(clamp(m, -1.0, 1.0)); sky += uSunCol * (90.0 * smoothstep(0.0062, 0.0050, ang) + 1.7 * exp(-ang * 24.0) + 0.26 * exp(-ang * 5.5)) * (1.0 - 0.7 * ci.a);
    bg += cl.a * sky;
  }
  vec3 col = bg;
  if (al > 0.0 || z < 1.0) {
    nr = mix(vec4(cl.rgb, 0.0), nr, smoothstep(0.03, 0.22, nr.a));   // hidden by solid cloud: use the same picture as the pixels beside it, or the object's outline shows through
    vec3 ob = obj.rgb * nr.a + nr.rgb * al;
    // Blend edge pixels as the eye will see them, so a bright sky does not eat the antialiasing.
    float wo = 1.0 / (1.0 + dot(ob, vec3(0.3)) / max(al, 0.02)), wb = 1.0 / (1.0 + dot(bg, vec3(0.3)));
    col = al >= 0.999 ? ob : (ob * wo + bg * (1.0 - al) * wb) / (al * wo + (1.0 - al) * wb);
  }
  return vec4(clamp(col, 0.0, 600.0), cl.a * (1.0 - al) * smoothstep(0.35, -0.35, dot(rd, uSunDir)));
}
`;
// Without clouds (?q=noclouds, to measure what they cost).
const BARE = GLSL_LIGHT + GLSL_COMPOSE + /* glsl */`
layout(location=0) out vec4 o; uniform sampler2D tDepth; uniform mat4 uInvVP;
void main() { ivec2 c = ivec2(gl_FragCoord.xy); vec4 h = uInvVP * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); o = compose(vec4(0.0, 0.0, 0.0, 1.0), vec4(0.0, 0.0, 0.0, 1.0), texelFetch(tObj, c, 0), texelFetch(tDepth, c, 0).r, normalize(h.xyz / h.w - uCamPos)); }`;
// The glow starts at a quarter of the size; the 40 % that a half-size level would add is as good as the picture itself, and is counted there (FINAL).
const DOWN = `precision highp float; layout(location=0) out vec4 o; uniform sampler2D t; uniform vec2 uPx; uniform float uFirst;
void main(){ vec3 s = vec3(0.); float w = 0.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec3 c = texture(t, vUv + vec2(x, y) * uPx * 1.35).rgb; float k = (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); if (uFirst > .5) k /= 1. + max(c.r, max(c.g, c.b)) * .25; s += c * k; w += k; } o = vec4(s / w, 1.); }`;
const UP = `precision highp float; layout(location=0) out vec4 o; uniform sampler2D t, tBase; uniform vec2 uPx; uniform float uMix;
void main(){ vec3 s = texture(t, vUv).rgb * 4.; for (int i = 0; i < 4; i++) { float a = float(i) * 1.5707963; s += texture(t, vUv + vec2(cos(a), sin(a)) * uPx * 1.2).rgb * 2. + texture(t, vUv + vec2(cos(a + .785398), sin(a + .785398)) * uPx * 1.6).rgb; } o = vec4(mix(texture(tBase, vUv).rgb, s / 16., uMix), 1.); }`;
const FINAL = `precision highp float; layout(location=0) out vec4 o; uniform sampler2D t, tBloom; uniform vec2 uRes; uniform float uExp, uSunVis; uniform vec2 uSunUv;
float lum(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
// Film-like curve: a straight middle, a soft toe and a long shoulder that reaches white.
vec3 curve(vec3 x){ const float A = 0.24, B = 0.30, C = 0.12, D = 0.24, E = 0.015, F = 0.30; return ((x * (A * x + C * B) + D * E) / (x * (A * x + B) + D * F)) - E / F; }
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  float sk = texture(t, vUv).a;   // bare sky opposite the sun runs from rose to blue: cross over slowly, or the change shows as a line
  vec2 d = vUv - .5; float r2 = dot(d, d); vec2 ca = d * r2 * .0011;
  vec3 c = vec3(texture(t, vUv + ca).r, texture(t, vUv).g, texture(t, vUv - ca).b), b = texture(tBloom, vUv).rgb;
  c = c * .9606 + b * .0534; c *= uExp * (1. - r2 * .36);
  // Highlights drift toward white the way film does; colour is kept in the middle.
  float l = lum(c); c = mix(c, vec3(l) * vec3(1.12, 1., .74), .34 * smoothstep(2.0, 14., l));
  c = curve(c * 1.9) / curve(vec3(13.)); c = clamp(c, 0., 1.);
  l = lum(c); c = mix(vec3(l), c, 1.24 - .10 * l);
  c = mix(c, c * c * (3. - 2. * c), .32);
  // Split toning: shade leans to sea blue instead of violet, light to old gold.
  l = lum(c); c *= mix(mix(vec3(.92, .97, .96), vec3(.50, 1.05, 1.04), smoothstep(mix(-.01, -.03, sk), mix(.06, .20, sk), c.b - c.r)), vec3(1.05, .985, .83), smoothstep(.02, .42, l)); c = max(c, 0.); c.g -= .13 * max(min(c.r, c.g) - c.b, 0.) * smoothstep(.62, .10, l);   // no olive where gold light meets blue shade
  c = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
  float n = hash(gl_FragCoord.xy) + hash(gl_FragCoord.xy + 71.3) - 1.; o = vec4(c + n * .75 / 255., 1.);
}`;
export class Post {
  constructor(ctx, Q) { this.ctx = ctx; this.Q = Q; this.n = Q.bloom - 1; this.res = new THREE.Vector2(4, 4); }
  build(rt, clouds) {
    const r = this.ctx.renderer;
    this.cirrus = target(...this.Q.sky, { wrapS: THREE.RepeatWrapping }); const m = pass({ ...LIGHT_UNIFORMS }, CIRRUS); draw(r, m, this.cirrus); m.dispose();
    this.mips = Array.from({ length: this.n }, () => target(4, 4, { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat })); this.ups = this.mips.slice(0, this.n - 1).map(() => target(4, 4, { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat }));
    if (clouds.off) { this.hdr = target(4, 4); this.mc = pass({ ...LIGHT_UNIFORMS, tObj: { value: rt.texture }, tDepth: { value: rt.depthTexture }, tCirrus: { value: this.cirrus.texture }, uInvVP: { value: clouds.invVP } }, BARE); }
    this.md = pass({ t: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } }, DOWN); this.mu = pass({ t: { value: null }, tBase: { value: null }, uPx: { value: new THREE.Vector2() }, uMix: { value: 0.6 } }, UP);
    this.mf = pass({ t: { value: null }, tBloom: { value: this.ups[0].texture }, uRes: { value: this.res }, uExp: { value: 0.3 }, uSunVis: { value: 0 }, uSunUv: { value: new THREE.Vector2() } }, FINAL);
    this.f = new THREE.Vector3();
  }
  resize(w, h) { this.res.set(w, h); this.hdr?.setSize(w, h); for (let i = 0; i < this.n; i++) { const a = Math.max(1, w >> (i + 2)), b = Math.max(1, h >> (i + 2)); this.mips[i].setSize(a, b); if (i < this.n - 1) this.ups[i].setSize(a, b); } }
  // hdr: the finished scene in linear light.
  render(hdr, camera) {
    const r = this.ctx.renderer; if (!hdr) { draw(r, this.mc, this.hdr); hdr = this.hdr.texture; } this.mf.uniforms.t.value = hdr;
    let src = { texture: hdr, width: this.res.x, height: this.res.y }; for (let i = 0; i < this.n; i++) { this.md.uniforms.t.value = src.texture; this.md.uniforms.uPx.value.set(1 / src.width, 1 / src.height); this.md.uniforms.uFirst.value = i ? 0 : 1; draw(r, this.md, this.mips[i]); src = this.mips[i]; }
    for (let i = this.n - 2; i >= 0; i--) { this.mu.uniforms.t.value = src.texture; this.mu.uniforms.uPx.value.set(1 / src.width, 1 / src.height); this.mu.uniforms.tBase.value = this.mips[i].texture; draw(r, this.mu, this.ups[i]); src = this.ups[i]; }
    // The camera stops down a little when it looks into the sun.
    camera.getWorldDirection(this.f); const s = this.f.dot(U.uSunDir.value); this.mf.uniforms.uExp.value = 0.262 * (1 - (s > 0 ? 0.34 : 0.24) * s * s);
    draw(r, this.mf, null);
  }
}
