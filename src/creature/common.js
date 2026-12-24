// What every material on the animal shares: the lagging fin and ribbon data, its own sun shadow map, and the wet-surface terms.
import * as THREE from 'three';
import { U, GLSL_SPINE, GLSL_NOISE, SPINE_N } from '../core/shared.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';

export const CU = { uExtra: { value: null }, uShadow: { value: null }, uShadowM: { value: new THREE.Matrix4() }, uShadowOn: { value: 0 }, uHeart: { value: 0 }, tWater: { value: null }, tMoss: { value: null }, tHide: { value: null }, tSkin: { value: null } };
export const BASE_UNIFORMS = { ...LIGHT_UNIFORMS, uSpineTex: U.uSpineTex, uExtra: CU.uExtra };
export const LIT_UNIFORMS = { ...BASE_UNIFORMS, uShadow: CU.uShadow, uShadowM: CU.uShadowM, uShadowOn: CU.uShadowOn };

export const GLSL_ATTACH = GLSL_SPINE + /* glsl */`
uniform highp sampler2D uExtra;
vec4 exRow(float s, int row, int n) { float f = clamp(s, 0.0, 1.0) * float(n - 1); int i = int(min(floor(f), float(n - 2))); float t = f - float(i);
  vec4 b = texelFetch(uExtra, ivec2(i, row), 0), c = texelFetch(uExtra, ivec2(i + 1, row), 0), a = i == 0 ? 2.0 * b - c : texelFetch(uExtra, ivec2(i - 1, row), 0), d = i == n - 2 ? 2.0 * c - b : texelFetch(uExtra, ivec2(i + 2, row), 0);
  return b + 0.5 * t * (c - a + t * (2.0 * a - 5.0 * b + 4.0 * c - d + t * (3.0 * (b - c) + d - a))); }
float shDry(float s) { float f = clamp(s, 0.0, 1.0) * ${(SPINE_N - 1).toFixed(1)}; int i = int(f); return mix(texelFetch(uExtra, ivec2(i, 0), 0).w, texelFetch(uExtra, ivec2(min(i + 1, ${SPINE_N - 1}), 0), 0).w, fract(f)); }
`;
export const GLSL_LIT = GLSL_NOISE + GLSL_LIGHT + /* glsl */`
uniform highp sampler2DShadow uShadow; uniform mat4 uShadowM; uniform float uShadowOn;
// Shadow the animal throws on itself (its bends, fins, trees). n pushes the lookup off the surface.
float selfShadow(vec3 p, vec3 n) {
  if (uShadowOn < 0.5) return 1.0; vec4 q = uShadowM * vec4(p + n * 3.2 + uSunDir * 3.0, 1.0); vec3 c = q.xyz * 0.5 + 0.5; if (any(lessThan(c, vec3(0.002))) || any(greaterThan(c, vec3(0.998)))) return 1.0;
  float px = 1.0 / 2048.0, r = 0.0; r += texture(uShadow, c + vec3(-0.9, -0.4, 0.0) * px); r += texture(uShadow, c + vec3(0.4, -0.9, 0.0) * px); r += texture(uShadow, c + vec3(0.9, 0.4, 0.0) * px); r += texture(uShadow, c + vec3(-0.4, 0.9, 0.0) * px); return r * 0.25;
}
float ggx(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (d * d); } // times pi, since sun colour is irradiance over pi
float sunSpec(vec3 n, vec3 v, vec3 l, float rough, float f0) {
  vec3 h = normalize(v + l); float nl = max(dot(n, l), 0.0), nv = max(dot(n, v), 0.02), nh = max(dot(n, h), 0.0), vh = max(dot(v, h), 0.0), a = max(rough * rough, 0.012), k = a * 0.5 + 0.02;
  return min(ggx(nh, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * nl / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)), 14.0);
}
float fres(float nv, float f0, float rough) { return f0 + (max(1.0 - rough, f0) - f0) * pow(1.0 - clamp(nv, 0.0, 1.0), 5.0); }
`;

// Depth of the animal seen from the sun, one snapped 2048 map over the whole body.
export class SelfShadow {
  constructor() {
    this.rt = new THREE.WebGLRenderTarget(2048, 2048, { depthTexture: new THREE.DepthTexture(2048, 2048, THREE.UnsignedIntType), type: THREE.UnsignedByteType, format: THREE.RedFormat });
    const d = this.rt.depthTexture; d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; CU.uShadow.value = d;
    this.scene = new THREE.Scene(); this.size = 1900; this.cam = new THREE.OrthographicCamera(-950, 950, 950, -950, 10, 4200); this.c = new THREE.Vector3(); this.x = new THREE.Vector3(); this.y = new THREE.Vector3();
  }
  add(geometry, vertexShader, uniforms, fragmentShader = 'void main(){ gl_FragColor = vec4(1.0); }') { const m = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide })); m.frustumCulled = false; this.scene.add(m); return m; }
  update(renderer, spine, sun) {
    const d = spine.data, N = SPINE_N; let ax = 1e9, ay = 1e9, az = 1e9, bx = -1e9, by = -1e9, bz = -1e9;
    this.x.set(-sun.z, 0, sun.x).normalize(); this.y.crossVectors(sun, this.x).normalize(); if (this.y.y < 0) this.y.negate();
    for (let i = 0; i < N; i++) { const X = d[i * 4], Y = Math.max(d[i * 4 + 1], -160), Z = d[i * 4 + 2], u = X * this.x.x + Y * this.x.y + Z * this.x.z, v = X * this.y.x + Y * this.y.y + Z * this.y.z, w = X * sun.x + Y * sun.y + Z * sun.z; ax = Math.min(ax, u); bx = Math.max(bx, u); ay = Math.min(ay, v); by = Math.max(by, v); az = Math.min(az, w); bz = Math.max(bz, w); }
    const px = this.size / 2048, u = Math.round((ax + bx) / 2 / px) * px, v = Math.round((ay + by) / 2 / px) * px, w = (az + bz) / 2;
    this.c.set(0, 0, 0).addScaledVector(this.x, u).addScaledVector(this.y, v).addScaledVector(sun, w); this.cam.position.copy(this.c).addScaledVector(sun, 2100); this.cam.up.copy(this.y); this.cam.lookAt(this.c); this.cam.updateMatrixWorld();
    CU.uShadowM.value.multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse); CU.uShadowOn.value = 1;
    const o = renderer.getRenderTarget(); renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(this.scene, this.cam); renderer.setRenderTarget(o);
  }
}
