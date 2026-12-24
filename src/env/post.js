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
  vec3 col = uSunCol * vec3(1.0, 0.95, 0.92) * ph * (0.75 + 0.5 * f) + uSH[0] * 0.45;
  o = vec4(col * al * exp(-path * 0.05), al);
}`;
const COMPOSE = GLSL_LIGHT + /* glsl */`
layout(location=0) out vec4 o; uniform sampler2D tObj, tDepth, tCloud, tNear, tMeta, tCirrus; uniform mat4 uInvVP; uniform vec2 uJit, uLow, uRes;
float dist(float z) { vec4 p = uInvVP * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0); return length(p.xyz / p.w - uCamPos); }
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); vec4 obj = texelFetch(tObj, c, 0); float z = texelFetch(tDepth, c, 0).r, al = clamp(obj.a, 0.0, 1.0);
  vec4 h = uInvVP * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 rd = normalize(h.xyz / h.w - uCamPos); vec4 cl = texelFetch(tCloud, c, 0);
  vec3 bg = cl.rgb;
  if (cl.a > 0.001) {
    vec3 sky = shSky(vec3(rd.x, max(rd.y, 0.0004), rd.z)); vec4 ci = textureLod(tCirrus, vec2(atan(rd.z, rd.x) / 6.2831853 + 1.0, sqrt(max(rd.y, 0.0))), 0.0); sky = sky * (1.0 - ci.a) + ci.rgb;
    float m = dot(rd, uSunDir), ang = acos(min(m, 1.0)); sky += uSunCol * (90.0 * smoothstep(0.0062, 0.0050, ang) + 1.7 * exp(-ang * 24.0) + 0.26 * exp(-ang * 5.5)) * (1.0 - 0.7 * ci.a);
    bg += cl.a * sky;
  }
  vec3 col = bg;
  if (al > 0.0 || z < 1.0) {
    if (z >= 1.0 && al < 1.0) for (int i = 0; i < 9; i++) z = min(z, texelFetch(tDepth, clamp(c + ivec2(i % 3, i / 3) - 1, ivec2(0), ivec2(uRes) - 1), 0).r);
    vec4 nr = vec4(0.0, 0.0, 0.0, 1.0);
    if (z < 1.0) {
      float t = dist(z); vec2 q = vUv * uLow - uJit - 0.5, ip = floor(q), f = q - ip; vec4 s = vec4(0.0); float w = 0.0;
      for (int i = 0; i < 4; i++) {
        ivec2 k = ivec2(i & 1, i >> 1), n = clamp(ivec2(ip) + k, ivec2(0), ivec2(uLow) - 1); vec2 m = texelFetch(tMeta, n, 0).rg; vec2 b = mix(1.0 - f, f, vec2(k)); float g = b.x * b.y + 0.002;
        vec4 v = texelFetch(tNear, n, 0); float same = exp(-abs(m.g - t) / (t * 0.03 + 6.0) * 1.5) + 1e-4; if (m.g > t * 1.3 + 30.0) v = m.r > t ? vec4(0.0, 0.0, 0.0, 1.0) : v; s += v * g * same; w += g * same;
      }
      // A silhouette pixel whose four samples all missed the object: look one ring further before giving up.
      if (w < 0.05) for (int i = 0; i < 16; i++) {
        ivec2 n = clamp(ivec2(ip) + ivec2(i & 3, i >> 2) - 1, ivec2(0), ivec2(uLow) - 1); float g = texelFetch(tMeta, n, 0).g;
        if (abs(g - t) < t * 0.1 + 12.0) { s += texelFetch(tNear, n, 0) * 4.0; w += 4.0; }
      }
      if (w < 0.05) { s = vec4(0.0); w = 0.0; for (int i = 0; i < 4; i++) {   // thinner than the low-resolution grid: judge by the depth of the cloud itself
        ivec2 n = clamp(ivec2(ip) + ivec2(i & 1, i >> 1), ivec2(0), ivec2(uLow) - 1); float g = texelFetch(tMeta, n, 0).r, in_ = smoothstep(t + 45.0, t + 5.0, g); vec4 v = texelFetch(tNear, n, 0); s += mix(vec4(0.0, 0.0, 0.0, 1.0), v, in_); w += 1.0; } }
      nr = s / w;
    }
    vec3 ob = obj.rgb * nr.a + nr.rgb * al;
    // Blend edge pixels as the eye will see them, so a bright sky does not eat the antialiasing.
    float wo = 1.0 / (1.0 + dot(ob, vec3(0.3)) / max(al, 0.02)), wb = 1.0 / (1.0 + dot(bg, vec3(0.3)));
    col = al >= 0.999 ? ob : (ob * wo + bg * (1.0 - al) * wb) / (al * wo + (1.0 - al) * wb);
  }
  o = vec4(clamp(col, 0.0, 600.0), 1.0);
}`;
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
  vec2 d = vUv - .5; float r2 = dot(d, d); vec2 ca = d * r2 * .0011;
  vec3 c = vec3(texture(t, vUv + ca).r, texture(t, vUv).g, texture(t, vUv - ca).b), b = texture(tBloom, vUv).rgb;
  c = mix(c, b, .075) + b * .014; c *= uExp * (1. - r2 * .36);
  // Highlights drift toward white the way film does; colour is kept in the middle.
  float l = lum(c); c = mix(c, vec3(l) * vec3(1.12, 1., .74), .34 * smoothstep(2.0, 14., l));
  c = curve(c * 1.9) / curve(vec3(13.)); c = clamp(c, 0., 1.);
  l = lum(c); c = mix(vec3(l), c, 1.24 - .10 * l);
  c = mix(c, c * c * (3. - 2. * c), .32);
  // Split toning: shade leans to sea blue instead of violet, light to old gold.
  l = lum(c); c *= mix(mix(vec3(.92, .97, .96), vec3(.50, 1.05, 1.04), smoothstep(-.01, .06, c.b - c.r)), vec3(1.06, .99, .80), smoothstep(.02, .42, l)); c = max(c, 0.); c.g -= .22 * max(min(c.r, c.g) - c.b, 0.) * smoothstep(.62, .10, l);   // no olive where gold light meets blue shade
  c = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
  float n = hash(gl_FragCoord.xy) + hash(gl_FragCoord.xy + 71.3) - 1.; o = vec4(c + n * .75 / 255., 1.);
}`;
export class Post {
  constructor(ctx) { this.ctx = ctx; this.res = new THREE.Vector2(4, 4); }
  build(rt, clouds) {
    const r = this.ctx.renderer;
    this.cirrus = target(4096, 768, { wrapS: THREE.RepeatWrapping }); const m = pass({ ...LIGHT_UNIFORMS }, CIRRUS); draw(r, m, this.cirrus); m.dispose();
    this.hdr = target(4, 4);
    this.mips = Array.from({ length: 7 }, () => target(4, 4, { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat })); this.ups = this.mips.slice(0, 6).map(() => target(4, 4, { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat }));
    this.mc = pass({ ...LIGHT_UNIFORMS, tObj: { value: rt.texture }, tDepth: { value: rt.depthTexture }, tCloud: { value: null }, tNear: { value: clouds.lowRt.textures[2] }, tMeta: { value: clouds.lowRt.textures[1] }, tCirrus: { value: this.cirrus.texture }, uInvVP: { value: clouds.invVP }, uJit: { value: clouds.jit }, uLow: { value: clouds.low }, uRes: { value: this.res } }, COMPOSE);
    this.md = pass({ t: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } }, DOWN); this.mu = pass({ t: { value: null }, tBase: { value: null }, uPx: { value: new THREE.Vector2() }, uMix: { value: 0.6 } }, UP);
    this.mf = pass({ t: { value: this.hdr.texture }, tBloom: { value: this.ups[0].texture }, uRes: { value: this.res }, uExp: { value: 0.3 }, uSunVis: { value: 0 }, uSunUv: { value: new THREE.Vector2() } }, FINAL);
    this.f = new THREE.Vector3();
  }
  resize(w, h) { this.res.set(w, h); this.hdr.setSize(w, h); for (let i = 0; i < 7; i++) { const a = Math.max(1, w >> (i + 1)), b = Math.max(1, h >> (i + 1)); this.mips[i].setSize(a, b); if (i < 6) this.ups[i].setSize(a, b); } }
  render(cloud, camera) {
    const r = this.ctx.renderer; this.mc.uniforms.tCloud.value = cloud; draw(r, this.mc, this.hdr);
    let src = this.hdr; for (let i = 0; i < 7; i++) { this.md.uniforms.t.value = src.texture; this.md.uniforms.uPx.value.set(1 / src.width, 1 / src.height); this.md.uniforms.uFirst.value = i ? 0 : 1; draw(r, this.md, this.mips[i]); src = this.mips[i]; }
    for (let i = 5; i >= 0; i--) { this.mu.uniforms.t.value = src.texture; this.mu.uniforms.uPx.value.set(1 / src.width, 1 / src.height); this.mu.uniforms.tBase.value = this.mips[i].texture; draw(r, this.mu, this.ups[i]); src = this.ups[i]; }
    // The camera stops down a little when it looks into the sun.
    camera.getWorldDirection(this.f); const s = this.f.dot(U.uSunDir.value); this.mf.uniforms.uExp.value = 0.285 * (1 - (s > 0 ? 0.34 : 0.14) * s * s);
    draw(r, this.mf, null);
  }
}
