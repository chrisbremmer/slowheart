// Small helpers for full-screen passes and raw 3D textures. three.js can only attach one 3D layer at a time,
// so volumes own their framebuffers and write up to 8 layers in one pass.
import * as THREE from 'three';
const HEAD = `precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;
`;
const VERT = HEAD + 'in vec3 position; out vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const tri = new THREE.BufferGeometry();
tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const cam = new THREE.Camera();

export class Pass {
  constructor(renderer, frag, uniforms, { outs = 1, defines = {} } = {}) {
    let o = ''; for (let i = 0; i < outs; i++) o += `layout(location = ${i}) out vec4 o${i};\n`;
    this.r = renderer; this.u = uniforms;
    this.mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, defines, vertexShader: VERT, fragmentShader: HEAD + o + 'in vec2 vUv;\n' + frag, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    this.scene = new THREE.Scene(); const m = new THREE.Mesh(tri, this.mat); m.frustumCulled = false; this.scene.add(m); this.scene.matrixWorldAutoUpdate = false;
  }
  draw(target, layer = 0) { this.r.setRenderTarget(target, layer); this.r.render(this.scene, cam); }
}
export const target = (w, h, { type = THREE.HalfFloatType, format = THREE.RGBAFormat, filter = THREE.LinearFilter, wrap = THREE.ClampToEdgeWrapping, count = 1, mips = false } = {}) =>
  new THREE.WebGLRenderTarget(w, h, { type, format, count, depthBuffer: false, minFilter: mips ? THREE.LinearMipmapLinearFilter : filter, magFilter: filter, wrapS: wrap, wrapT: wrap, generateMipmaps: mips });

// A 3D texture made with plain WebGL and wrapped so three.js can bind it, plus one framebuffer per group of layers.
export class Volume {
  constructor(renderer, nx, ny, nz, { half = false, mips = false, clampR = false, group = 8 } = {}) {
    const g = renderer.getContext(); this.g = g; this.nz = nz; this.mips = mips;
    this.group = group = Math.min(group, g.getParameter(g.MAX_DRAW_BUFFERS), g.getParameter(g.MAX_COLOR_ATTACHMENTS));
    const t = this.gl = g.createTexture(), levels = mips ? Math.log2(Math.max(nx, ny, nz)) + 1 : 1;
    renderer.state.activeTexture(g.TEXTURE0); renderer.state.bindTexture(g.TEXTURE_3D, t);
    g.texStorage3D(g.TEXTURE_3D, levels, half ? g.RGBA16F : g.RGBA8, nx, ny, nz);
    const P = (k, v) => g.texParameteri(g.TEXTURE_3D, k, v);
    P(g.TEXTURE_MIN_FILTER, mips ? g.LINEAR_MIPMAP_LINEAR : g.LINEAR); P(g.TEXTURE_MAG_FILTER, g.LINEAR);
    P(g.TEXTURE_WRAP_S, g.REPEAT); P(g.TEXTURE_WRAP_T, g.REPEAT); P(g.TEXTURE_WRAP_R, clampR ? g.CLAMP_TO_EDGE : g.REPEAT);
    this.tex = new THREE.Data3DTexture(null, nx, ny, nz); this.tex.version = 0;
    const p = renderer.properties.get(this.tex); p.__webglTexture = t; p.__webglInit = true;
    this.targets = [];
    for (let z = 0; z < nz; z += group) {
      const f = g.createFramebuffer(), bufs = []; renderer.state.bindFramebuffer(g.FRAMEBUFFER, f);
      for (let i = 0; i < group; i++) { g.framebufferTextureLayer(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0 + i, t, 0, z + i); bufs.push(g.COLOR_ATTACHMENT0 + i); }
      g.drawBuffers(bufs);
      const rt = new THREE.WebGLRenderTarget(nx, ny, { depthBuffer: false, generateMipmaps: false });
      renderer.setRenderTargetFramebuffer(rt, f); rt.raw = f; this.targets.push(rt);
    }
    renderer.setRenderTarget(null);
  }
  finish(renderer) { if (!this.mips) return; renderer.state.activeTexture(this.g.TEXTURE0); renderer.state.bindTexture(this.g.TEXTURE_3D, this.gl); this.g.generateMipmap(this.g.TEXTURE_3D); }
  // Reads one byte channel of a layer group back to the CPU.
  read(renderer, nx, ny, channel, out) {
    const g = this.g, buf = new Uint8Array(nx * ny * 4);
    this.targets.forEach((rt, k) => { renderer.state.bindFramebuffer(g.FRAMEBUFFER, rt.raw);
      for (let i = 0; i < this.group; i++) { g.readBuffer(g.COLOR_ATTACHMENT0 + i); g.readPixels(0, 0, nx, ny, g.RGBA, g.UNSIGNED_BYTE, buf); const o = (k * this.group + i) * nx * ny; for (let j = 0; j < nx * ny; j++) for (let c = 0; c < channel; c++) out[(o + j) * channel + c] = buf[j * 4 + c]; }
      g.readBuffer(g.COLOR_ATTACHMENT0); });
    renderer.setRenderTarget(null);
  }
}
export const layersMain = (n, call) => { let s = 'void main(){\n'; for (let i = 0; i < n; i++) s += `o${i} = ${call.replace('#', i)};\n`; return s + '}'; };
