// Small helpers for full-screen passes and render targets.
import * as THREE from 'three';

export const HEAD = /* glsl */`precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;
#define PI 3.14159265359
`;
const VERT = `precision highp float; in vec3 position; out vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const tri = new THREE.BufferGeometry();
tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const cam = new THREE.Camera();

export class Pass {
  constructor(fragmentShader, uniforms, extra = {}) {
    this.u = uniforms;
    this.mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: HEAD + 'in vec2 vUv;\n' + fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });
    this.scene = new THREE.Scene(); this.mesh = new THREE.Mesh(tri, this.mat); this.mesh.frustumCulled = false;
    this.scene.matrixAutoUpdate = this.mesh.matrixAutoUpdate = false; this.scene.add(this.mesh);
  }
  run(r, target, layer = 0) { r.setRenderTarget(target, layer); r.render(this.scene, cam); }
}
export const dummyCam = cam;

export function rt(w, h, { count = 1, type = THREE.HalfFloatType, format = THREE.RGBAFormat, filter = THREE.LinearFilter, wrap = THREE.ClampToEdgeWrapping, internalFormat = null } = {}) {
  const t = new THREE.WebGLRenderTarget(w, h, { count, type, format, minFilter: filter, magFilter: filter, wrapS: wrap, wrapT: wrap, depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
  if (internalFormat) for (const x of t.textures) x.internalFormat = internalFormat;
  return t;
}
export const val = v => ({ value: v });
