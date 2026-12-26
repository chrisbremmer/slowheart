// What stands before and behind water in the air, read from the frame before: the solids, for a soft touch, and the clouds, which are drawn
// after everything else and would let water shine through a crest that hides it.
import * as THREE from 'three';

// The clouds of the last frame come as a grid of single rays that shifts from frame to frame. This small picture steadies them: how far away the cloud is, what it lets through, and how near a buried solid is.
const FRAG = /* glsl */`precision highp float; uniform sampler2D tMeta, tFar, tFront; uniform vec2 uGrid, uJit; uniform vec3 uKeep; in vec2 vUv; layout(location = 0) out vec4 o;
void main() { vec2 p = vUv * uGrid - uJit; ivec2 hi = ivec2(uGrid) - 1; vec3 s = vec3(0.0); float shut = 0.0;
  for (int i = 0; i < 4; i++) { ivec2 c = clamp(ivec2(p) + (ivec2(i & 1, i >> 1) * 2 - 1), ivec2(0), hi); vec2 m = texelFetch(tMeta, c, 0).rg; bool solid = m.g < 50000.0; s += vec3(1.0 / max(m.r, 1.0), solid ? 1.0 : texelFetch(tFar, c, 0).a, 0.0) / 4.0; }   // before a solid the sky itself lays the cloud over it
  // Where the sea closes over the body, the sky lays its cloud over everything on those pixels, water before it as well: so water fades out before that line, or it would end in a hard edge along the buried body.
  for (int i = 0; i < 12; i++) { float a = float(i) * 2.39996, r = sqrt((float(i) + 0.5) / 12.0) * uGrid.y * 0.058; ivec2 c = clamp(ivec2(p + r * vec2(cos(a), sin(a))), ivec2(0), hi); if (texelFetch(tMeta, c, 0).g < 50000.0) shut += (1.0 - texelFetch(tFront, c, 0).a) / 12.0; }
  o = vec4(s.xy, smoothstep(0.50, 0.05, shut), uKeep.x); }`;
export const GLSL_COVER = /* glsl */`
uniform highp sampler2D tDepth, tCover; uniform mat4 uPrevVP; uniform vec4 uNF;
vec4 before(vec3 p) { return uPrevVP * vec4(p, 1.0); }   // where a place stood in the last picture
// How freely the eye sees that place past the clouds.
float cover(vec4 c) { if (uNF.w < 0.5 || c.w < 1.0) return 1.0; vec3 m = textureLod(tCover, c.xy / c.w * 0.5 + 0.5, 0.0).rgb; return mix(1.0, m.y, smoothstep(-35.0, 32.0, c.w - 1.0 / max(m.x, 1e-5))) * m.z; }
// Water thins out where it nears a solid behind it, or its flat sheets would cut into the skin. What stands well before it needs no help: the depth test hides the water there.
float contact(vec4 c, float far, out float solid) { solid = 0.0; if (uNF.z < 0.5 || c.w < 1.0) return 1.0; vec2 u = c.xy / c.w * 0.5 + 0.5; float z = textureLod(tDepth, u, 0.0).r; if (z >= 1.0) return 1.0;
  float gap = uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)) - c.w; solid = smoothstep(0.0, 8.0, gap); return max(smoothstep(0.0, far, gap), smoothstep(-14.0, -40.0, gap)); }
// Metres from a place to the solid behind it in the picture; 0 where there is none or it is not known.
float behind(vec4 c) { if (uNF.z < 0.5 || c.w < 1.0) return 0.0; float z = textureLod(tDepth, c.xy / c.w * 0.5 + 0.5, 0.0).r; return z >= 1.0 ? 0.0 : max(uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)) - c.w, 0.0); }
`;
export class Cover {
  constructor(ctx) {
    this.ctx = ctx; this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }); this.vp = new THREE.Matrix4(); this.none = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); this.none.needsUpdate = true;
    this.u = { tDepth: { value: this.none }, tCover: { value: this.rt.texture }, uPrevVP: { value: new THREE.Matrix4() }, uNF: { value: new THREE.Vector4(1, 40000, 0, 0) } };
    this.mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { tMeta: { value: this.none }, tFar: { value: this.none }, tFront: { value: this.none }, uGrid: { value: new THREE.Vector2(4, 4) }, uJit: { value: new THREE.Vector2() }, uKeep: { value: new THREE.Vector3(1, 0, 0) } }, vertexShader: 'out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); q.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.add(q); this.reset();
  }
  reset() { this.valid = this.seen = false; this.u.uNF.value.z = this.u.uNF.value.w = 0; }
  // Called once a frame with the final camera, before the main picture is begun: changing targets in its middle is dear.
  draw(r, camera, on) {
    const u = this.u, m = this.mat.uniforms, env = this.ctx.env, res = this.ctx.U.uRes.value; let dt = env.depthTexture; if (dt && (dt.image.width !== res.x || dt.image.height !== res.y)) { dt = null; this.valid = false; } // after a resize the sky must remake it first: read now, it would be made at the old size and stay so
    u.tDepth.value = dt || this.none; u.uNF.value.set(camera.near, camera.far, dt && this.valid ? 1 : 0, 0); u.uPrevVP.value.copy(this.vp); this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const rays = env.clouds?.lowRt, ok = on && this.valid && rays && rays.textures.length > 2 && !env.clouds.off; this.valid = !!dt; if (!ok) { this.seen = false; return; }
    const w = Math.max(4, rays.width >> 2), h = Math.max(4, rays.height >> 2); if (this.rt.width !== w || this.rt.height !== h) { this.rt.setSize(w, h); this.seen = false; }
    m.tFar.value = rays.textures[0]; m.tMeta.value = rays.textures[1]; m.tFront.value = rays.textures[2]; m.uGrid.value.set(rays.width, rays.height); m.uJit.value.copy(env.clouds.jit); m.uKeep.value.x = this.seen ? 0.3 : 1; this.seen = true; u.uNF.value.w = 1;
    const was = r.getRenderTarget(), a = r.autoClear; r.autoClear = false; r.setRenderTarget(this.rt); r.render(this.scene, camera); r.setRenderTarget(was); r.autoClear = a;
  }
}
