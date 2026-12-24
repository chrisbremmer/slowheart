// Puts sky, sea, clouds and objects together at full resolution, then bloom, exposure, film curve, grade and dither.
import * as THREE from 'three';
import { Pass, rt, val } from './gpu.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS, CLOUD_TILE } from './lighting.js';
import { GLSL_NOISE, SUN_DIR } from '../core/shared.js';

const COMPOSE = GLSL_LIGHT + GLSL_NOISE + /* glsl */`
uniform sampler2D tCol, tDepth, tCC, tCD; uniform mat4 uCamM; uniform vec2 uTan, uFull, uHalf, uNF; out vec4 o;
vec4 cubicB(sampler2D s, vec2 uv, vec2 n){ // soft cubic sharpened a little: no stair steps from the half-size buffer
  vec2 p = uv * n, c = floor(p - 0.5) + 0.5, f = p - c, w0 = f * (-0.35 + f * (0.70 - 0.35 * f)), w3 = f * f * (-0.35 + 0.35 * f), w1 = 1.0 + f * f * (-2.35 + 1.35 * f) - 0.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 w = w1 + w2, a = (c - 1.0) / n, b = (c + w2 / w) / n, d = (c + 2.0) / n;
  vec4 r = textureLod(s, vec2(b.x, a.y), 0.0) * w.x * w0.y + textureLod(s, vec2(a.x, b.y), 0.0) * w0.x * w.y + textureLod(s, b, 0.0) * w.x * w.y + textureLod(s, vec2(d.x, b.y), 0.0) * w3.x * w.y + textureLod(s, vec2(b.x, d.y), 0.0) * w.x * w3.y;
  return max(r / (w.x * w0.y + w0.x * w.y + w.x * w.y + w3.x * w.y + w.x * w3.y), 0.0);
}
float viewZ(float z){ return uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)); }
vec3 sea(vec3 p, vec3 rd, float t){
  float w = uTime * 1.5; vec2 q = p.xz; float far = 1.0 - smoothstep(1500.0, 9000.0, t);
  vec2 g = vec2(shNoise(q * 0.021 + w * 0.05) - shNoise(q * 0.021 + 40.0 - w * 0.04), shNoise(q * 0.019 + 90.0 + w * 0.05) - shNoise(q * 0.019 + 140.0)) * 0.10 + (vec2(shNoise(q * 0.11 + w * 0.2), shNoise(q * 0.11 + 70.0 - w * 0.2)) - 0.5) * 0.16 * far;
  vec3 n = normalize(vec3(g.x, 1.0, g.y)), r = reflect(rd, n); r.y = abs(r.y); float f = 0.02 + 0.98 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
  float open = textureLod(tShShade, p.xz * ${(1 / CLOUD_TILE).toFixed(10)}, 0.0).a; vec3 h = normalize(uSunDir - rd); float nh = max(dot(n, h), 0.0);
  // The sea mirrors what is above it: nearly everywhere the dark underside of the deck, only here and there the sky.
  vec3 up = shAmbient(vec3(0, 1, 0)), lid = mix(up * vec3(0.10, 0.15, 0.22), shSky(r), 0.10 + 0.22 * open * smoothstep(0.35, 0.75, shNoise(q * 0.0016)));
  return vec3(0.005, 0.018, 0.032) * up + lid * f * 0.7 + shSunColor() * f * (0.15 + 0.85 * open) * (30.0 * pow(nh, 420.0) + 1.2 * pow(nh, 40.0));
}
void main(){
  vec3 rd = normalize(mat3(uCamM) * vec3((vUv * 2.0 - 1.0) * uTan, -1.0)), ro = uCamPos, fwd = -uCamM[2].xyz; float cz = dot(rd, fwd);
  vec4 ob = texture(tCol, vUv); float z = texture(tDepth, vUv).r;
  if (ob.a > 0.002 && ob.a < 0.998) { vec2 e = 1.0 / uFull; z = min(z, min(min(texture(tDepth, vUv + vec2(e.x, 0)).r, texture(tDepth, vUv - vec2(e.x, 0)).r), min(texture(tDepth, vUv + vec2(0, e.y)).r, texture(tDepth, vUv - vec2(0, e.y)).r))); }
  float dist = viewZ(z) / cz; vec4 cc = cubicB(tCC, vUv, uHalf); vec3 cd = texture(tCD, vUv).xyz; float T = clamp(cc.a, 0.0, 1.0);
  vec3 bg;
  if (rd.y < -0.002) { float t = (-1400.0 - ro.y) / rd.y; vec3 p = ro + rd * t; if (T > 0.004) { vec3 h = shHaze(p); bg = sea(p, rd, t) * h + shSky(vec3(rd.x, 0.05, rd.z)) * vec3(0.20, 0.25, 0.32) * (1.0 - h); } else bg = vec3(0.0); }
  else { bg = shSky(rd); float s = dot(rd, uSunDir), r = sqrt(max(2.0 - 2.0 * s, 0.0)); bg += shSunColor() * 420.0 * (1.0 - smoothstep(0.0050, 0.0062, r)) + shSunColor() * (0.55 * exp(-r * 20.0) + 0.10 * exp(-r * 6.0)); }
  // Haze in front of the cloud. Where towers shade the air it loses its sunlit part, which draws long soft shafts.
  vec3 cp = ro + rd * cd.y, hz = shHaze(cp), air = shSky(vec3(rd.x, max(rd.y, 0.012), rd.z)) * mix(0.62, 1.06, cd.z), cl = cc.rgb * hz + air * (1.0 - hz) * (1.0 - T);
  vec3 behind = bg * T + cl;
  vec3 col = behind;
  if (ob.a > 0.002) {
    // Share of the cloud that lies in front of the object, taking its depth as an exponential with the measured mean and spread.
    // Worked out for the four nearest cloud pixels one by one and then blended, so cloud outlines stay smooth on the body.
    vec2 g = vUv * uHalf - 0.5, f = fract(g); ivec2 b = ivec2(floor(g)), hi = ivec2(uHalf) - 1; vec3 front = vec3(0.0); float Td = 0.0;
    for (int i = 0; i < 4; i++) { ivec2 k = ivec2(i & 1, i >> 1), p = clamp(b + k, ivec2(0), hi); vec2 w = mix(1.0 - f, f, vec2(k)); vec4 c = texelFetch(tCC, p, 0); vec3 d = texelFetch(tCD, p, 0).xyz;
      float len = max(d.x, 0.004 * d.y + 1.5), t = max(c.a, exp(-max(dist - d.y + len, 0.0) / len)), share = c.a < 0.996 ? clamp((1.0 - t) / (1.0 - c.a), 0.0, 1.0) : 0.0;
      vec3 h = shHaze(ro + rd * min(d.y, dist)); front += w.x * w.y * share * (c.rgb * h + air * (1.0 - h) * (1.0 - c.a)); Td += w.x * w.y * t; }
    col = ob.rgb * Td + front * ob.a + behind * (1.0 - ob.a);
  }
  o = vec4(min(max(col, 0.0), vec3(6000.0)), 1.0);
}`;

const DOWN = /* glsl */`uniform sampler2D tS; uniform vec2 uPx; uniform float uFirst; out vec4 o;
vec3 s(vec2 d){ vec3 c = texture(tS, vUv + d * uPx).rgb; return uFirst > 0.5 ? c / (1.0 + max(c.r, max(c.g, c.b)) * 0.0002) : c; }
void main(){ o = vec4(s(vec2(0)) * 0.25 + (s(vec2(-1, -1)) + s(vec2(1, -1)) + s(vec2(-1, 1)) + s(vec2(1, 1))) * 0.125 + (s(vec2(-2, 0)) + s(vec2(2, 0)) + s(vec2(0, -2)) + s(vec2(0, 2))) * 0.0625, 1.0); }`;
const UP = /* glsl */`uniform sampler2D tS, tB; uniform vec2 uPx; uniform float uMix; out vec4 o;
void main(){ vec3 c = vec3(0.0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture(tS, vUv + vec2(x, y) * uPx).rgb * float((2 - abs(x)) * (2 - abs(y))) / 16.0; o = vec4(mix(texture(tB, vUv).rgb, c, uMix), 1.0); }`;
const FINAL = /* glsl */`uniform sampler2D tCol, tBloom; uniform float uExp, uSeed; uniform vec2 uFull; out vec4 o;
float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// Film response. Bright colours bleed into the other layers, so highlights go white instead of neon.
vec3 film(vec3 c){
  const mat3 A = mat3(0.86, 0.075, 0.045, 0.085, 0.85, 0.09, 0.055, 0.075, 0.865), B = mat3(1.142, -0.083, -0.040, -0.092, 1.156, -0.085, -0.050, -0.073, 1.125);
  c = A * c; c = pow(max(c, 0.0), vec3(1.22)); c = 1.035 * c / (c + 0.62); return max(B * c, 0.0);
}
void main(){
  vec2 d = vUv - 0.5; float r2 = dot(d, d); vec3 c = texture(tCol, vUv).rgb;
  c.r = mix(c.r, texture(tCol, vUv + d * r2 * 0.0035).r, 0.8); c.b = mix(c.b, texture(tCol, vUv - d * r2 * 0.0035).b, 0.8);
  c = mix(c, texture(tBloom, vUv).rgb, 0.09); c *= uExp * (1.0 - 0.42 * r2);
  c = film(c); float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 1.15); c *= mix(vec3(0.93, 1.0, 1.07), vec3(1.015, 1.0, 0.975), smoothstep(0.05, 0.75, l));
  c = clamp(c, 0.0, 1.0); c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  vec2 p = gl_FragCoord.xy + uSeed * 61.7; c += (vec3(h(p), h(p + 17.3), h(p + 41.9)) - vec3(h(p + 5.1), h(p + 23.7), h(p + 57.3))) / 255.0; o = vec4(c, 1.0);
}`;
const LEVELS = 6;
export class Post {
  constructor(scene, clouds) {
    this.hdr = rt(4, 4); this.full = new THREE.Vector2(); this.nf = new THREE.Vector2(1, 40000); this.clouds = clouds; this.n = 0;
    this.compose = new Pass(COMPOSE, { ...LIGHT_UNIFORMS, uCamM: clouds.cam.uCamM, uTan: clouds.cam.uTan, uHalf: clouds.cam.uHalf, uFull: val(this.full), uNF: val(this.nf), tCol: val(scene.texture), tDepth: val(scene.depthTexture), tCC: val(null), tCD: val(null) });
    this.down = Array.from({ length: LEVELS }, () => rt(4, 4)); this.up = Array.from({ length: LEVELS - 1 }, () => rt(4, 4));
    this.pd = new Pass(DOWN, { tS: val(null), uPx: val(new THREE.Vector2()), uFirst: val(0) }); this.pu = new Pass(UP, { tS: val(null), tB: val(null), uPx: val(new THREE.Vector2()), uMix: val(0.5) });
    this.final = new Pass(FINAL, { tCol: val(this.hdr.texture), tBloom: val(this.up[0].texture), uExp: val(0.25), uSeed: val(0), uFull: val(this.full) });
  }
  resize(w, h) { this.full.set(w, h); this.hdr.setSize(w, h); for (let i = 0; i < LEVELS; i++) { const a = Math.max(2, w >> (i + 1)), b = Math.max(2, h >> (i + 1)); this.down[i].setSize(a, b); if (i < LEVELS - 1) this.up[i].setSize(a, b); } }
  reset() { this.n = 0; }
  render(r, camera) {
    this.nf.set(camera.near, camera.far); this.compose.u.tCC.value = this.clouds.color; this.compose.u.tCD.value = this.clouds.depth; this.compose.run(r, this.hdr);
    let src = this.hdr; for (let i = 0; i < LEVELS; i++) { const u = this.pd.u; u.tS.value = src.texture; u.uPx.value.set(1 / src.width, 1 / src.height); u.uFirst.value = i ? 0 : 1; this.pd.run(r, this.down[i]); src = this.down[i]; }
    for (let i = LEVELS - 2; i >= 0; i--) { const u = this.pu.u; u.tS.value = src.texture; u.tB.value = this.down[i].texture; u.uPx.value.set(1 / src.width, 1 / src.height); u.uMix.value = 0.68; this.pu.run(r, this.up[i]); src = this.up[i]; }
    this.final.u.uSeed.value = this.n++ % 64;
    // The eye closes a little toward the sun.
    const e = camera.matrixWorld.elements, d = -(e[8] * SUN_DIR.x + e[9] * SUN_DIR.y + e[10] * SUN_DIR.z), k = Math.min(Math.max((d - 0.3) / 0.7, 0), 1); this.final.u.uExp.value = 0.27 - 0.075 * k * k * (3 - 2 * k); this.final.run(r, null);
  }
}
