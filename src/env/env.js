// BASELINE environment: a painted sky and flat cloud deck, only good enough to develop other parts against.
import * as THREE from 'three';
import { U, GLSL_NOISE } from '../core/shared.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from './lighting.js';
const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export class Env {
  constructor(ctx) { this.ctx = ctx; }
  async build() {
    const quad = new THREE.PlaneGeometry(2, 2);
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...LIGHT_UNIFORMS, tCol: { value: this.rt.texture }, tDepth: { value: this.rt.depthTexture }, uInvVP: { value: new THREE.Matrix4() } },
      vertexShader: VERT, depthTest: false, depthWrite: false,
      fragmentShader: GLSL_NOISE + GLSL_LIGHT + `varying vec2 vUv; uniform sampler2D tCol, tDepth; uniform mat4 uInvVP;
      vec3 wpos(float z){ vec4 p = uInvVP * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
      void main(){
        float z = texture(tDepth, vUv).r; vec3 far = wpos(1.0), rd = normalize(far - uCamPos);
        float dist = z >= 1.0 ? 1e9 : length(wpos(z) - uCamPos);
        vec3 col = z >= 1.0 ? shSky(rd) + shSunColor() * 6.0 * smoothstep(0.99985, 0.99992, dot(rd, uSunDir)) : texture(tCol, vUv).rgb;
        float t = -uCamPos.y / rd.y;
        if (t > 0.0 && rd.y < -0.0005) {
          vec2 p = (uCamPos + rd * t).xz; float n = shFbm(p * 0.0035), n2 = shFbm(p * 0.0035 + uSunDir.xz * 0.12);
          vec3 c = shAmbient(vec3(0, 1, 0)) * 0.8 + shSunColor() * 0.14 * clamp(0.5 + (n - n2) * 5.0, 0.0, 1.0);
          float a = smoothstep(0.25, 0.42, n) * smoothstep(0.0, 40.0, dist - t);
          col = mix(col, shAtmosphere(c, uCamPos + rd * t), a);
        }
        col *= 0.62; col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
        gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
      }` });
    this.quad = new THREE.Mesh(quad, this.mat); this.quad.frustumCulled = false;
    this.post = new THREE.Scene(); this.post.add(this.quad); this.cam = new THREE.Camera();
  }
  resize(w, h) { this.rt.setSize(w, h); }
  reset() {}                                  // camera cut or time jump: drop temporal history
  update(dt) {}                               // once per simulated frame, drawn or not (wake field, weather)
  cloudHeight(x, z) { return 0; }             // approximate cloud-top height, for play and particles
  cloudDensity(p) { return p.y < 0 ? 1 : 0; } // approximate 0..1, for wind, mist on the lens and skim charge
  render(scene, camera) {
    const r = this.ctx.renderer;
    this.mat.uniforms.uInvVP.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    r.setRenderTarget(this.rt); r.clear(); r.render(scene, camera);
    r.setRenderTarget(null); r.render(this.post, this.cam);
  }
}
