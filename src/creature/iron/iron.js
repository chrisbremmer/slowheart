// Six old harpoons in the creature's back and the ship chains that trail from them.
//   buildIron(ctx, creature) -> { object, reset(), step(dt), update(dt), chainView(), nearest(p, out) }
// Call it at the end of Creature.build(), after surface() works; call reset/step/update after the spine has been written.
import * as THREE from 'three';
import { U, GLSL_SPINE, GLSL_NOISE, BODY_LENGTH } from '../../core/shared.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../../env/lighting.js';
import { HideTable, Ropes } from './rope.js';
import { Forge, LINK, linkGeometry, harpoonGeometry, woundGeometry, mulberry } from './forge.js';
import { makeRustMaps, GLSL_IRON } from './rust.js';

// s, theta: place on the body. lean: back toward the tail, side: round the body. d: bar thickness of the chain (a link is 6 d long).
export const HARPOONS = [
  { s: 0.250, theta: 0.76, lean: 0.86, side: 0.16, top: 25, r: 1.02, bend: [-0.20, 0.06, 0], pin: [0.415, 1.12], chain: 300, d: 1.12, turns: 9, ends: [9, 5.5], spin: 0.5 },
  { s: 0.152, theta: 0.32, lean: 0.98, side: -0.16, top: 21, r: 0.86, bend: [-0.10, -0.12, 0], chain: 150, d: 0.92, turns: 6, ends: [7, 4], spin: 1.4 },
  { s: 0.335, theta: 1.15, lean: 0.80, side: 0.30, top: 24, r: 0.96, bend: [-0.10, 0.16, 0], pin: [0.462, 1.52], chain: 240, d: 1.05, turns: 11, ends: [11, 6], spin: 2.2 },
  { s: 0.222, theta: -1.00, lean: 1.00, side: -0.20, top: 23, r: 0.92, bend: [-0.18, -0.05, 0], pin: [0.314, -1.42], chain: 180, d: 0.98, turns: 7, ends: [6, 8], spin: 0.1 },
  { s: 0.425, theta: 0.45, lean: 0.90, side: 0.12, top: 20, r: 0.82, bend: [-0.10, 0.08, 0], pin: [0.534, 0.95], chain: 210, d: 0.88, turns: 8, ends: [8, 3.5], spin: 2.8 },
  { s: 0.300, theta: -0.20, lean: 1.04, side: 0.18, top: 22, r: 0.90, bend: [-0.14, -0.10, 0], chain: 130, d: 0.95, turns: 5, ends: [5, 9], spin: 1.0 },
];
const ROWS = 5, TAPS = 7, X = THREE.Vector3, clamp = (x, a, b) => x < a ? a : x > b ? b : x, smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

// Link transforms live in one small texture, so links can shade each other and the hide under them.
// rows: 0 centre, bar thickness | 1 chain axis, seed | 2 width axis, wetness | 3 hide normal, height over the hide | 4 half length, ring radius (both in d), sun past the body, hide radius
const GLSL_LINKS = /* glsl */`
uniform highp sampler2D tLinks;
vec4 lk(int i, int r) { return texelFetch(tLinks, ivec2(i, r), 0); }
// Shadow (x) and closeness (y, metres) of link i for a ray from p toward the sun. tmin in bar widths skips the part the point sits on.
vec2 linkShade(int i, vec3 p, vec3 rd, float tmin) {
  vec4 a = lk(i, 0), b = lk(i, 1), c = lk(i, 2), e = lk(i, 4); vec3 w = p - a.xyz, Z = cross(b.xyz, c.xyz); float inv = 1.0 / a.w;
  vec3 o = vec3(dot(w, b.xyz), dot(w, c.xyz), dot(w, Z)) * inv, r = vec3(dot(rd, b.xyz), dot(rd, c.xyz), dot(rd, Z));
  float rz = abs(r.z) < 0.03 ? (r.z < 0.0 ? -0.03 : 0.03) : r.z, t = -o.z / rz; vec2 q = o.xy + r.xy * t;
  vec2 g = vec2(q.x - clamp(q.x, -e.x, e.x), q.y); float l = max(length(g), 1e-3); g /= l;
  float d = abs(l - e.y) * abs(rz) / sqrt(rz * rz + dot(r.xy, g) * dot(r.xy, g));
  if (e.x > 0.0 && abs(q.y) < e.y) d = min(d, 0.13 + abs(q.x) * abs(rz) / sqrt(rz * rz + r.x * r.x));
  float soft = 0.05 + 0.012 * max(t, 0.0), s = (1.0 - smoothstep(0.5 - soft, 0.5 + soft, d)) * smoothstep(tmin, tmin + 0.4, t);
  vec2 n = vec2(length(vec2(max(abs(o.x) - e.x, 0.0), o.y)) - e.y, o.z); return vec2(s, max(length(n) - 0.5, 0.0) * a.w);
}`;
// Pulls only the depth of a decal toward the camera, so it wins against hide that is up to a metre off.
const GLSL_BIAS = 'vec4 biased(vec3 p, float m){ vec4 a = projectionMatrix * viewMatrix * vec4(p, 1.0); vec3 v = cameraPosition - p; float l = length(v); vec4 b = projectionMatrix * viewMatrix * vec4(p + v / l * min(m, l * 0.25), 1.0); a.z = b.z / b.w * a.w; return a; }\n';
const VARY = 'varying vec3 vW, vN, vT, vO; varying vec2 vUv; varying vec4 vMat, vHide; varying vec4 vPart;\n';

export function buildIron(ctx, creature) {
  const object = new THREE.Group(), spine = creature.spine, hide = new HideTable(creature), count = HARPOONS.length, own = [];
  const [tA, tB] = makeRustMaps(ctx.renderer), light = { ...LIGHT_UNIFORMS, tRustA: { value: tA }, tRustB: { value: tB } };

  // ---- Chains
  const ropes = new Ropes(spine, hide, HARPOONS.map(h => { const n = Math.round((h.chain - 3) / (LINK.pitch * h.d)), seg = new Float32Array(n + 1).fill(LINK.pitch * h.d); seg[0] = 2.2 * h.d * 1.05; return { seg, clear: 1.30 * h.d, pin: h.pin }; }));
  const elems = ropes.count - count, width = elems + count * TAPS, data = new Float32Array(width * ROWS * 4), tex = new THREE.DataTexture(data, width, ROWS, THREE.RGBAFormat, THREE.FloatType); tex.minFilter = tex.magFilter = THREE.NearestFilter;
  const eChain = new Uint8Array(elems), eNode = new Uint16Array(elems), eKind = new Uint8Array(elems), eD = new Float32Array(elems), eRoll = new Float32Array(elems), eWet = new Float32Array(elems), eW = new Float32Array(elems * 3), first = []; { const rnd = mulberry(77); let e = 0;
    ropes.chains.forEach((c, k) => { first.push(e); for (let i = 0; i < c.n; i++, e++) { eChain[e] = k; eNode[e] = c.a + i; eKind[e] = i === 0 ? 1 : i === c.n - 1 ? 2 : 0; eD[e] = HARPOONS[k].d * (i === 0 ? 1.05 : 1); eRoll[e] = (i & 1 ? 1 : -1) * (Math.PI / 4) + (rnd() - 0.5) * 0.42;
      const o = 4 * e, W = width * 4; data[o + 3] = eD[e]; data[W + o + 3] = rnd(); data[4 * W + o] = i === 0 ? 0 : LINK.half; data[4 * W + o + 1] = i === 0 ? 1.6 : LINK.rad; } }); }
  const linkU = { ...light, tLinks: { value: tex } }, kinds = [];
  const linkMat = near => new THREE.ShaderMaterial({ uniforms: linkU, defines: near ? { NEAR: 1 } : {},
    vertexShader: GLSL_LINKS + VARY + `attribute vec3 aTan; attribute vec4 aMat; attribute float aId; varying vec4 vEnds;
      void main(){ int i = int(aId + 0.5); vec4 a = lk(i, 0), b = lk(i, 1), c = lk(i, 2), h = lk(i, 3), e = lk(i, 4); mat3 M = mat3(b.xyz, c.xyz, cross(b.xyz, c.xyz));
        vO = position * a.w; vW = a.xyz + M * vO; vN = M * normal; vT = M * aTan; vUv = uv; vMat = aMat; vHide = vec4(h.xyz, h.w + dot(vW - a.xyz, h.xyz)); vPart = vec4(b.w, c.w, e.z, e.w); vEnds = vec4(aId, 0.0, 0.0, 0.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
    fragmentShader: GLSL_LIGHT + GLSL_LINKS + GLSL_IRON + VARY + `varying vec4 vEnds;
      void main(){ vec3 N = normalize(vN), T = normalize(vT - N * dot(vT, N)), v = normalize(uCamPos - vW); int id = int(vEnds.x + 0.5);
        float near = vPart.w / (vPart.w + max(vHide.w, 0.0)); near *= near;
        float wet = clamp(vPart.y + 0.25 * smoothstep(0.3, -0.8, N.y) - 0.1, 0.0, 1.0);
        Iron m = iron(vUv, vO, T, cross(T, N), N, vMat.x, vMat.y, vMat.z, vPart.x, wet);
        float vis = vPart.z;
        #ifdef NEAR
        for (int k = -2; k <= 2; k++) { int j = id + k; if (j < 0 || j >= ${elems}) continue; vis *= 1.0 - linkShade(j, vW, uSunDir, k == 0 ? 0.9 : 0.05).x; }
        #endif
        // Underside of a link lying on the hide: the gap closes.
        float ao = vMat.w * mix(1.0, smoothstep(-0.1, 1.1, vHide.w), 0.75 * smoothstep(0.3, -0.7, dot(N, vHide.xyz)));
        gl_FragColor = vec4(shAtmosphere(lightIron(m, N, v, vW, vis, ao, vHide.xyz, near), vW), 1.0); }` });
  const mNear = linkMat(true), mFar = linkMat(false), LODS = [[48, 14], [24, 8], [14, 5], [8, 4], [6, 3]]; // bar thickness on screen: over 20 pixels, 9, 3, 1.3, less
  for (let kind = 0; kind < 3; kind++) kinds.push(LODS.map(([a, b], l) => {
    const src = linkGeometry(a, b, { ring: kind === 1 ? 1.6 : 0, broken: kind === 2, seed: 3 + kind }), g = new THREE.InstancedBufferGeometry(); g.setIndex(src.index); for (const n in src.attributes) g.setAttribute(n, src.attributes[n]);
    const ids = new THREE.InstancedBufferAttribute(new Float32Array(kind ? count : elems), 1); ids.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aId', ids); g.instanceCount = 0;
    const m = new THREE.Mesh(g, l ? mFar : mNear); m.frustumCulled = false; m.renderOrder = 4; object.add(m); own.push(g); return { m, g, ids, n: 0 }; }));

  // ---- Harpoons
  const poleVS = VARY + `attribute vec3 aTan; attribute vec4 aMat, aHang; uniform vec3 uHang; uniform float uTime; uniform vec4 uHideN;
      void main(){ mat3 M = mat3(modelMatrix); vO = position; vMat = aMat; vUv = uv; vPart = vec4(uHideN.w, 0.0, 0.0, 0.0);
        if (aHang.x + aHang.w > 0.0) { // loose rope: hangs along uHang, bellies out at the root and flutters toward the end
          float l = aHang.x, sd = aHang.z * 6.28; vec3 D = uHang, e1 = normalize(cross(D, vec3(0.21, 0.35, 0.91))), e2 = cross(D, e1);
          vec3 a = vec3(0.0); a += D * l * (1.0 - 0.06 * sin(l * 0.4 + sd)); float k = 0.16 * l * smoothstep(0.0, 5.0, l);
          a += e1 * k * (0.6 * sin(uTime * 3.1 - l * 0.75 + sd) + 0.5 * sin(l * 0.6 + sd * 3.0)) + e2 * k * (0.5 * sin(uTime * 2.3 - l * 0.62 + sd * 2.0) + 0.4 * cos(l * 0.8 + sd));
          float f = max(l - aHang.w, 0.0) * aHang.y; a += (e1 * cos(aTan.x) + e2 * sin(aTan.x)) * f * (0.7 + 0.3 * sin(uTime * 7.0 + aTan.x * 9.0)) * step(0.01, aHang.w);
          vN = e1 * normal.x + e2 * normal.y; vT = D; vW = (modelMatrix * vec4(position, 1.0)).xyz + a + vN * normal.z;
        } else { vN = M * normal; vT = M * aTan; vW = (modelMatrix * vec4(position, 1.0)).xyz; }
        vHide = vec4(uHideN.xyz, position.y); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
  const poleFS = GLSL_LIGHT + GLSL_IRON + VARY + `uniform vec3 uBodyP, uBodyT; uniform vec2 uBody; // radius, wetness
      void main(){ vec3 N = normalize(vN), T = normalize(vT - N * dot(vT, N)), B = cross(T, N), v = normalize(uCamPos - vW), hn = vHide.xyz;
        vec3 q = vW - uBodyP, l = uSunDir - uBodyT * dot(uSunDir, uBodyT); q -= uBodyT * dot(q, uBodyT); l /= max(length(l), 1e-3); float b = dot(q, l), r2 = dot(q, q), R = uBody.x, vis = b > 0.0 ? 1.0 : smoothstep(R - 2.5, R + 0.2, sqrt(max(r2 - b * b, 0.0)));
        float near = R / max(sqrt(r2), R); near *= near; Iron m; float ao = vMat.w;
        if (vMat.x < -0.5) { // three-strand rope, old and soaked
          float lay = vUv.x * 1.35 + vUv.y, s = fract(lay * 3.0), c = s * 2.0 - 1.0; float n1 = shNoise(vec2(vUv.x * 9.0 + vUv.y * 3.0, vUv.y * 26.0 - vUv.x * 14.0));
          float fine = smoothstep(9.0, 40.0, length(uCamPos - vW)); vec3 d = normalize(T * 0.6 + B * 0.8);
          m.n = normalize(N + d * c * 0.75 * (1.0 - fine)); m.alb = mix(vec3(0.085, 0.062, 0.040), vec3(0.17, 0.135, 0.095), n1) * mix(1.0, 0.45 + 0.55 * sqrt(max(1.0 - c * c, 0.0)), 1.0 - fine) * 0.62; m.rough = 0.8; m.metal = 0.0; m.coat = 0.12;
        } else {
          float wet = clamp(uBody.y + 0.4 * smoothstep(5.0, 0.0, vO.y) - 0.05, 0.0, 1.0);
          m = iron(vUv, vO, T, B, N, vMat.x, vMat.y, vMat.z, vPart.x, wet);
          float slime = smoothstep(2.6, 0.4, vO.y + 1.6 * shNoise(vO * 1.4)); m.alb = mix(m.alb, vec3(0.020, 0.013, 0.011), slime * 0.7); m.coat = max(m.coat, slime * 0.8);
        }
        gl_FragColor = vec4(shAtmosphere(lightIron(m, N, v, vW, vis, ao, hn, near), vW), 1.0); }`;
  const M4 = new THREE.Matrix4(), q = new THREE.Quaternion(), give = new THREE.Quaternion(), f = spine.constructor.makeFrame(), a = new X(), b = new X(), c = new X(), n = new X(), t = new X(), side = new X();
  const poles = HARPOONS.map((h, k) => {
    const shape = { seed: 11 + k * 7, top: h.top, bend: h.bend, r: h.r, kink: 5, socket: 5.2 + (k % 3) * 0.5, eye: h.r * 1.75, turns: h.turns, ropeAt: h.top - 4.6 + (k % 2) * 1.1 - h.turns * 0.31, ends: h.ends, barbs: [[0, -0.5 + 0.5 * (k % 2), 2.0]] /* deep in the flesh; one point has worked its way out again */ }, g = harpoonGeometry(shape), gl = harpoonGeometry(shape, true);
    const uni = { ...light, uHang: { value: new X(0, -1, 0) }, uHideN: { value: new THREE.Vector4(0, 1, 0, 0.2 + 0.6 * ((k * 0.618) % 1)) }, uBodyP: { value: new X() }, uBodyT: { value: new X(0, 0, 1) }, uBody: { value: new THREE.Vector2(50, 1) } };
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: uni, vertexShader: poleVS, fragmentShader: poleFS })); const ml = new THREE.Mesh(gl, m.material); ml.matrix = m.matrix; for (const x of [m, ml]) { x.matrixAutoUpdate = false; x.renderOrder = 4; object.add(x); own.push(x.geometry); } hide.at(h.s, h.theta);
    // Resting tilt in the frame (along the body, out, round), then a spin so the barbs face different ways.
    const tilt = new THREE.Quaternion().setFromUnitVectors(new X(0, 1, 0), new X(-Math.sin(h.lean), Math.cos(h.lean), h.side).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(new X(0, 1, 0), h.spin * 0.35));
    return { h, m, ml, uni, tilt, R: hide.R, eye: g.userData.eye, axis: g.userData.axis, eyeR: h.r * 1.75 - h.r * 0.5, line: g.userData.line, taps: [0.30, 0.42, 0.55, 0.68, 0.80, 0.93, 1.03].map(q => g.userData.line(q * h.top)), pull: new X(0, -1, 0), load: new X(0, -1, 0), pos: new X(), normal: new X(), eyeW: new X(), eyeN: new X(), hang: new X(0, -1, 0), vel: new X(), wet: 1, last: new X() };
  });
  // Pose of a harpoon on the present spine.
  function place(p) {
    spine.frame(p.h.s, f); const co = Math.cos(p.h.theta), si = Math.sin(p.h.theta); n.copy(f.up).multiplyScalar(co).addScaledVector(f.right, si); side.copy(f.up).multiplyScalar(-si).addScaledVector(f.right, co);
    p.pos.copy(f.pos).addScaledVector(n, p.R * f.scale); p.normal.copy(n); p.vel.copy(f.vel); M4.makeBasis(f.tan, n, side); q.setFromRotationMatrix(M4).multiply(p.tilt); a.set(0, 1, 0).applyQuaternion(q); b.crossVectors(a, p.load); const gs = b.length(); if (gs > 1e-3) q.premultiply(give.setFromAxisAngle(b.multiplyScalar(1 / gs), 0.50 * Math.atan2(gs, a.dot(p.load)) * smooth(-0.55, 0.15, n.dot(p.load)))); /* old flesh gives: the shaft leans over toward the weight it carries */ p.m.matrix.compose(p.pos, q, a.set(1, 1, 1)); p.m.matrixWorldNeedsUpdate = p.ml.matrixWorldNeedsUpdate = true;
    p.eyeW.copy(p.eye).applyMatrix4(p.m.matrix); p.eyeN.set(0, 0, 1).applyQuaternion(q); a.copy(p.axis).applyQuaternion(q); p.eyeN.addScaledVector(a, -p.eyeN.dot(a)).normalize();
    p.uni.uBodyP.value.copy(f.pos); p.uni.uBodyT.value.copy(f.tan); p.uni.uBody.value.x = p.R * f.scale;
  }

  // ---- Marks on the hide: torn collars, then shadows and grime multiplied over hide and collar alike.
  const woundMat = new THREE.ShaderMaterial({ uniforms: { ...LIGHT_UNIFORMS, uSpineTex: U.uSpineTex }, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, transparent: false,
    vertexShader: GLSL_SPINE + GLSL_BIAS + `attribute vec4 aRest, aMat; varying vec3 vW, vN, vT, vB; varying vec2 vUv; varying vec4 vMat; varying float vH;
      void main(){ SpineFrame f = shSpine(aRest.x); float c = cos(aRest.y), s = sin(aRest.y); vec3 n = f.up * c + f.right * s, sd = f.right * c - f.up * s; vW = f.pos + n * (aRest.z * f.scale + aRest.w);
        vN = f.tan * normal.x + n * normal.y + sd * normal.z; vT = f.tan; vB = sd; vUv = uv; vMat = aMat; vH = aRest.w; gl_Position = biased(vW, mix(1.1, 0.25, smoothstep(0.7, 1.0, aMat.z))); }`,
    fragmentShader: GLSL_NOISE + GLSL_LIGHT + `varying vec3 vW, vN, vT, vB; varying vec2 vUv; varying vec4 vMat; varying float vH;
      // Lumpy, knotted scar: soft lumps and a few crooked creases.
      float far = 0.0;
      float bump(vec2 p){ float a = atan(p.y, p.x), r = length(p); vec2 q = p + 0.55 * vec2(shNoise(p * 1.1), shNoise(p * 1.1 + 7.0)); float c = shNoise(vec2(a * 5.0 + 3.0 * shNoise(p * 0.5), r * 0.9)), k = shNoise(q * 1.6);
        return 0.66 * k + 0.12 * (1.0 - abs(2.0 * c - 1.0)) * smoothstep(7.0, 2.0, r) + 0.18 * shNoise(q * 5.5) + 0.09 * shNoise(q * 13.0); }
      void main(){ far = smoothstep(40.0, 200.0, length(uCamPos - vW)); float e = 0.035, h = bump(vUv), raw = smoothstep(0.15, 0.75, vMat.y + 0.35 * (shNoise(vUv * 3.1) - 0.5)); vec2 g = far > 0.98 ? vec2(0.0) : vec2(bump(vUv + vec2(e, 0)) - h, bump(vUv + vec2(0, e)) - h) / e * 0.09;
        vec3 n = normalize(mix(normalize(vN) - (vT * g.x + vB * g.y) * (1.0 - far), normalize(cross(vB, vT)), 0.75 * far)), v = normalize(uCamPos - vW);
        float scar = smoothstep(0.35, 0.95, vMat.x * 0.9 + 0.5 * (h - 0.45)) , r = length(vUv);
        vec3 alb = mix(vec3(0.008, 0.011, 0.017), vec3(0.024, 0.031, 0.043), h); float ring = smoothstep(9.5, 4.5, r + 2.5 * (shNoise(vUv * 0.45) - 0.5)) * smoothstep(0.9, 2.6, r); alb = mix(alb, mix(vec3(0.092, 0.072, 0.076), vec3(0.245, 0.215, 0.218), smoothstep(0.30, 0.75, h)), ring * (0.50 + 0.40 * scar)); /* proud pale scar round it */ alb = mix(alb, mix(vec3(0.060, 0.012, 0.010), vec3(0.200, 0.052, 0.040), h), raw);
        float rustRun = smoothstep(0.38, 0.72, shNoise(vec2(vUv.y * 1.3 + 0.8 * shNoise(vUv * 0.6), vUv.x * 0.10)) + 0.25 * h) * smoothstep(2.0, -3.0, vUv.x) * smoothstep(15.0, 3.0, r); alb = mix(alb, vec3(0.120, 0.054, 0.034), rustRun * 0.50 * (1.0 - raw)); // rust and old blood washed back along the skin
        float g0 = dot(alb, vec3(0.3, 0.5, 0.2)); alb = mix(alb, vec3(0.85, 0.98, 1.2) * g0 * 0.9, 0.7 * far * (1.0 - max(max(raw, ring), rustRun)));
        float ao = vMat.w, nl = max(dot(n, uSunDir), 0.0), nv = clamp(dot(n, v), 0.02, 1.0); vec3 sun = shSunColor() * shCloudShadow(vW) * smoothstep(0.1, 0.6, ao) * (1.0 - 0.7 * raw); // the lips shade the hole
        vec3 c = alb * (sun * nl + shAmbient(n) * ao), hh = normalize(uSunDir + v); float ro = mix(mix(0.42, 0.3, raw), 0.6, far), a2 = ro * ro * ro * ro, nh = max(dot(n, hh), 0.0), d = nh * nh * (a2 - 1.0) + 1.0;
        c += sun * nl * (0.03 + 0.97 * pow(1.0 - clamp(dot(v, hh), 0.0, 1.0), 5.0)) * a2 / (d * d) * 0.25; c += mix(shAmbient(n), shSky(reflect(-v, n)), 0.45) * (0.03 + 0.42 * pow(1.0 - nv, 5.0)) * ao;
        float cov = smoothstep(0.30, 0.95, vMat.z + 0.9 * (h - 0.55) * smoothstep(1.0, 0.8, vMat.z)); if (cov < 0.01) discard;
        gl_FragColor = vec4(shAtmosphere(c, vW), 1.0) * cov; }` });
  poles.forEach((p, k) => { const m = new THREE.Mesh(woundGeometry({ s: p.h.s, theta: p.h.theta, r: p.h.r, size: 11.5 + (k % 3) * 0.9, lift: 1.25 + 0.45 * ((k * 0.618) % 1), seed: 50 + k }, hide, BODY_LENGTH), woundMat); m.frustumCulled = false; m.renderOrder = 1; p.mw = m; object.add(m); own.push(m.geometry); });

  const MULT = { blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, transparent: false, depthWrite: false };
  // What is left of the light when the sun is blocked by `sh` and the sky by `ao`; haze in front of the hide is not darkened.
  const GLSL_DIM = 'vec3 dim(vec3 p, vec3 n, float sh, float ao, vec3 stain){ vec3 A = shAmbient(n) + 0.35 * shSky(reflect(normalize(p - uCamPos), n)), S = shSunColor() * max(dot(n, uSunDir), 0.0) * shCloudShadow(p); vec3 k = (A * ao + S * (1.0 - sh)) / (A + S) * stain; float T = clamp((shAtmosphere(vec3(1.0), p) - shAtmosphere(vec3(0.0), p)).g, 0.0, 1.0); return mix(vec3(1.0), k, T); }\n';
  const ribbon = new THREE.BufferGeometry(); { const at = [], idx = [], ACROSS = 6, SUB = 2; let base = 0;
    ropes.chains.forEach((ch, k) => { const e0 = first[k], last = e0 + ch.n - 1, na = (ch.n + 1) * SUB; for (let i = 0; i <= na; i++) { const x = e0 - 1 + i / SUB, i0 = clamp(Math.floor(x), e0, Math.max(e0, last - 1)); for (let j = 0; j <= ACROSS; j++) at.push(i0, x - i0, j / ACROSS * 2 - 1, i === 0 || i === na ? 0 : 1, e0, last); }
      for (let i = 0; i < na; i++) for (let j = 0; j < ACROSS; j++) { const p = base + i * (ACROSS + 1) + j, r = p + ACROSS + 1; idx.push(p, p + 1, r, r, p + 1, r + 1); } base += (na + 1) * (ACROSS + 1); });
    const buf = new THREE.InterleavedBuffer(new Float32Array(at), 6); ribbon.setAttribute('position', new THREE.InterleavedBufferAttribute(buf, 3, 0)); ribbon.setAttribute('aEnd', new THREE.InterleavedBufferAttribute(buf, 3, 3)); ribbon.setIndex(idx); own.push(ribbon); }
  const ribbonMesh = new THREE.Mesh(ribbon, new THREE.ShaderMaterial({ ...MULT, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, tLinks: { value: tex } },
    vertexShader: GLSL_LINKS + GLSL_BIAS + `attribute vec3 aEnd; varying vec3 vW, vN; varying vec4 vC; flat varying ivec3 vI;
      void main(){ int i = int(position.x), j = min(i + 1, int(aEnd.z)); float t = position.y, u = position.z; vec4 a0 = lk(i, 0), a1 = lk(j, 0), n0 = lk(i, 3), n1 = lk(j, 3); vec3 b0 = a0.xyz - n0.xyz * n0.w, b1 = a1.xyz - n1.xyz * n1.w;
        float tc = clamp(t, 0.0, 1.0); vec3 n = normalize(mix(n0.xyz, n1.xyz, tc)), ax = normalize(mix(lk(i, 1).xyz, lk(j, 1).xyz, tc)), sd = normalize(cross(n, ax)); vec3 off = uSunDirV() - n * dot(uSunDirV(), n);
        float R = lk(i, 4).w, x = u * 5.0, h = mix(n0.w, n1.w, t); vW = mix(b0, b1, t) + sd * x - n * (x * x / (2.0 * R)); vN = normalize(n + sd * x / R); vC = vec4(u, aEnd.x, h, t); vI = ivec3(i, int(aEnd.y), int(aEnd.z)); gl_Position = biased(vW, 0.9); }`.replace(/ vec3 off = .*?;/, ''),
    fragmentShader: GLSL_LIGHT + GLSL_LINKS + GLSL_DIM + `varying vec3 vW, vN; varying vec4 vC; flat varying ivec3 vI;
      void main(){ float edge = smoothstep(1.0, 0.7, abs(vC.x)) * smoothstep(0.0, 0.8, vC.y) * smoothstep(14.0, 8.0, vC.z) * smoothstep(900.0, 600.0, length(uCamPos - vW)); if (edge < 0.01) discard; vec3 n = normalize(vN); float sh = 1.0, ao = 1.0, close = 1e3; int c = vI.x + int(floor(vC.w + 0.5));
        int span = length(uCamPos - vW) < 160.0 ? 3 : 1; for (int k = c - span; k <= c + span; k++) { if (k < vI.y || k > vI.z) continue; vec2 s = linkShade(k, vW, uSunDir, 0.0); sh *= 1.0 - s.x; ao *= 1.0 - 0.80 * exp(-s.y * s.y * 0.35 - s.y * 0.75); close = min(close, s.y); }
        // Iron rubbed into the skin where it drags.
        float grime = exp(-close * 1.1) * 0.45; gl_FragColor = vec4(mix(vec3(1.0), dim(vW, n, (1.0 - sh) * smoothstep(0.0, 0.08, dot(n, uSunDir)), ao, mix(vec3(1.0), vec3(0.95, 0.66, 0.48), grime)), edge), 1.0); }` }));
  ribbonMesh.frustumCulled = false; ribbonMesh.renderOrder = 2; object.add(ribbonMesh);

  // The long low-sun shadow of each shaft, laid over the curve of the body.
  const strip = new THREE.BufferGeometry(); { const at = [], idx = [], NA = 28, NC = 6; for (let k = 0; k < count; k++) for (let i = 0; i <= NA; i++) for (let j = 0; j <= NC; j++) at.push(k, i / NA, j / NC * 2 - 1); for (let k = 0; k < count; k++) for (let i = 0; i < NA; i++) for (let j = 0; j < NC; j++) { const p = k * (NA + 1) * (NC + 1) + i * (NC + 1) + j, r = p + NC + 1; idx.push(p, p + 1, r, r, p + 1, r + 1); } strip.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); strip.setIndex(idx); own.push(strip); }
  const hideTex = new THREE.DataTexture(hide.r, hide.nt, hide.ns + 1, THREE.RedFormat, THREE.FloatType); hideTex.minFilter = hideTex.magFilter = THREE.NearestFilter; hideTex.needsUpdate = true;
  const vec4s = () => Array.from({ length: count }, () => new THREE.Vector4()), sU = { uRoot: { value: vec4s() }, uDir: { value: vec4s() }, uA: { value: vec4s() }, uB: { value: vec4s() }, uC: { value: vec4s() }, tHideR: { value: hideTex } };
  const stripMesh = new THREE.Mesh(strip, new THREE.ShaderMaterial({ ...MULT, side: THREE.DoubleSide, uniforms: { ...LIGHT_UNIFORMS, uSpineTex: U.uSpineTex, ...sU },
    vertexShader: GLSL_SPINE + GLSL_BIAS + `uniform vec4 uRoot[${count}], uDir[${count}], uA[${count}], uB[${count}], uC[${count}]; varying vec3 vW, vN; varying vec3 vC; flat varying vec4 fA, fB, fC; uniform highp sampler2D tHideR;
      float hideR(float s, float th) { float a = clamp(s, 0.0, 1.0) * float(${hide.ns}), b = fract(th / 6.2831853 + 0.5) * float(${hide.nt}); int i = min(int(a), ${hide.ns - 1}), j = int(b) % ${hide.nt}, l = (j + 1) % ${hide.nt}; vec2 f = vec2(a - float(i), fract(b)); return mix(mix(texelFetch(tHideR, ivec2(j, i), 0).r, texelFetch(tHideR, ivec2(l, i), 0).r, f.y), mix(texelFetch(tHideR, ivec2(j, i + 1), 0).r, texelFetch(tHideR, ivec2(l, i + 1), 0).r, f.y), f.x); }
      void main(){ int k = int(position.x + 0.5); vec4 r = uRoot[k], d = uDir[k]; float l = position.y * d.z - 1.0, x = position.z * (2.4 + l * 0.03); vec2 q = d.xy * l + vec2(-d.y, d.x) * x;
        SpineFrame f = shSpine(r.x - q.x / ${BODY_LENGTH.toFixed(1)}); float th = r.y + q.y / r.z; vN = f.up * cos(th) + f.right * sin(th); vW = f.pos + vN * hideR(r.x - q.x / ${BODY_LENGTH.toFixed(1)}, th) * f.scale; vC = vec3(position.yz, d.w); fA = uA[k]; fB = uB[k]; fC = uC[k]; float foot = 1.0 - smoothstep(1.0, 8.0, l); vW += vN * 1.1 * foot * foot; gl_Position = biased(vW, 1.5 + 0.9 * foot); }`,
    fragmentShader: GLSL_LIGHT + GLSL_DIM + `varying vec3 vW, vN; varying vec3 vC; flat varying vec4 fA, fB, fC;
      float bar(vec3 p, vec4 a, vec4 b){ vec3 u = b.xyz - a.xyz, w = p - a.xyz; float uu = dot(u, u), ud = dot(u, uSunDir), wu = dot(w, u), wd = dot(w, uSunDir), t = clamp((wu - wd * ud) / max(uu - ud * ud, 1e-3), 0.0, 1.0); vec3 q = w - u * t; float s = max(-dot(q, uSunDir), 0.0); float d = length(q + uSunDir * s), r = mix(a.w, b.w, t), k = 0.06 + s * 0.012; return 1.0 - smoothstep(r - k, r + k, d); }
      void main(){ vec3 n = normalize(vN); float sh = max(bar(vW, fA, fB), bar(vW, fB, fC)) * smoothstep(0.0, 0.06, dot(n, uSunDir)) * vC.z * smoothstep(1.0, 0.8, vC.x); if (sh < 0.01) discard; gl_FragColor = vec4(dim(vW, n, sh, 1.0 - 0.25 * sh, vec3(1.0)), 1.0); }` }));
  stripMesh.frustumCulled = false; stripMesh.renderOrder = 2; object.add(stripMesh);

  // ---- Water trailing off the iron. A stream is the path of drops shed over the last second or so: seen from the iron they fall and are blown back,
  // so p(t) = start + half * pull * t^2, whatever the iron itself is doing. Beads and gaps run down it.
  const wGeo = new THREE.InstancedBufferGeometry(), SEG = 9, STR = 5; { const at = [], idx = []; for (let k = 0; k < STR; k++) for (let i = 0; i <= SEG; i++) for (const x of [-1, 1]) at.push(x, i / SEG, k); for (let k = 0; k < STR; k++) for (let i = 0; i < SEG; i++) { const p = (k * (SEG + 1) + i) * 2; idx.push(p, p + 1, p + 2, p + 2, p + 1, p + 3); } wGeo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); wGeo.setIndex(idx); }
  const wIds = new THREE.InstancedBufferAttribute(new Float32Array(width), 1); wIds.setUsage(THREE.DynamicDrawUsage); wGeo.setAttribute('aId', wIds); wGeo.instanceCount = 0; own.push(wGeo);
  const wU = { ...LIGHT_UNIFORMS, tLinks: { value: tex }, uPull: { value: new X(0, -9.81, 0) } };
  const water = new THREE.Mesh(wGeo, new THREE.ShaderMaterial({ uniforms: wU, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: GLSL_NOISE + GLSL_LINKS + `attribute float aId; uniform vec3 uPull; varying vec3 vW; varying vec4 vC; varying vec2 vS;
      void main(){ int i = int(aId + 0.5); vec4 a = lk(i, 0), b = lk(i, 1), c = lk(i, 2); vec3 h = shHash3(vec3(aId * 1.37, position.z * 5.1, 3.7)), rs = shHash3(vec3(position.z * 2.9, aId * 0.73, 9.1));
        float wet = smoothstep(0.42 + 0.40 * h.x, 1.0, c.w); if (wet <= 0.0 || distance(cameraPosition, a.xyz) > 420.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        // Leave from the low side of the bar.
        vec3 D = normalize(uPull), s0 = a.xyz + b.xyz * (h.y - 0.5) * 4.4 * a.w; float dn = dot(D, c.xyz); s0 += c.xyz * (abs(dn) > 0.25 ? sign(dn) : h.z - 0.5) * 1.55 * a.w * sqrt(1.0 - pow(2.0 * abs(h.y - 0.5), 4.0)) + D * 0.40 * a.w;
        float t = position.y * mix(0.7, 1.75, rs.x) * (0.55 + 0.45 * wet); vec3 p = s0 + 0.5 * uPull * t * t + (shHash3(vec3(aId, position.z, 1.0)) - 0.5) * t * 0.9, v = normalize(uPull * (t + 0.15)), eye = cameraPosition - p; float dist = length(eye); vec3 sd = normalize(cross(v, eye));
        float w = mix(0.018, 0.055, rs.y * rs.y) * (1.0 + 0.9 * t), px = max(w, dist * 0.0008); vW = p + sd * px * position.x; vC = vec4(position.x, position.y, wet * w / px, rs.z); vS = vec2(t, length(p - s0)); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
    fragmentShader: GLSL_NOISE + GLSL_LIGHT + `varying vec3 vW; varying vec4 vC; varying vec2 vS;
      void main(){ // A thread at first, pulled apart into beads that keep their place in time since shedding, so they slide down as uTime grows.
        float q = (vS.x - uTime) * 11.0 + vC.w * 97.0, i = floor(q), y = q - i - 0.5, h = shHash(vec2(i, vC.w * 511.0)), bead = smoothstep(1.0, 0.45, length(vec2(vC.x / (0.35 + 0.5 * h), y / (0.20 + 0.28 * h)))) * step(0.30, h);
        float thread = exp(-5.0 * vC.x * vC.x) * (0.55 + 0.45 * shNoise(vec2(q * 1.7, vC.w * 9.0))), m = h, a = mix(thread, bead, smoothstep(0.08, 0.34, vC.y + 0.2 * (h - 0.5)));
        a *= smoothstep(1.0, 0.5, vC.y) * smoothstep(0.0, 0.02, vC.y) * vC.z * 0.62; if (a < 0.004) discard;
        vec3 d = normalize(vW - uCamPos); float f = max(dot(d, uSunDir), 0.0), core = smoothstep(0.55, 0.9, m);
        vec3 c = mix(shAmbient(vec3(0.0, 1.0, 0.0)), shSky(d), 0.4) * 0.75 + shSunColor() * shCloudShadow(vW) * (0.05 + 0.12 * core + 0.45 * pow(f, 10.0)); gl_FragColor = vec4(shAtmosphere(c, vW), 1.0) * a; }` }));
  water.frustumCulled = false; water.renderOrder = 6; object.add(water);

  // ---- State
  let fresh = true; const roots = HARPOONS.map(h => ({ s: h.s, theta: h.theta, height: 20 })), frustum = new THREE.Frustum(), ball = new THREE.Sphere(new X(), 5), seen = { p: new X(1e9), q: new THREE.Quaternion(), fov: 0 };
  function anchors(dt) {
    poles.forEach((p, k) => { place(p); const i = ropes.chains[k].a + 1; c.set(ropes.x[i + 3] - p.eyeW.x, ropes.y[i + 3] - p.eyeW.y, ropes.z[i + 3] - p.eyeW.z).normalize(); p.load.lerp(c, dt ? 1 - Math.exp(-dt / 1.3) : 0).normalize(); a.set(ropes.x[i], ropes.y[i], ropes.z[i]).sub(p.eyeW); a.addScaledVector(p.eyeN, -a.dot(p.eyeN)); if (a.lengthSq() < 1e-6) a.set(0, -1, 0); a.normalize();
      // The ring slides round inside the eye toward the pull, never the short way through the middle.
      if (dt === 0) p.pull.copy(a); else p.pull.lerp(a, 1 - Math.exp(-6 * dt)); p.pull.addScaledVector(p.eyeN, -p.pull.dot(p.eyeN)).normalize();
      ropes.anchor[k * 3] = p.eyeW.x + p.pull.x * p.eyeR; ropes.anchor[k * 3 + 1] = p.eyeW.y + p.pull.y * p.eyeR; ropes.anchor[k * 3 + 2] = p.eyeW.z + p.pull.z * p.eyeR; });
  }
  const bodySun = (x, y, z, i) => { // is the sun hidden by the body near node i?
    const g = ropes._frame(spine.data, ropes.s[i]), S = U.uSunDir.value, st = S.x * g[3] + S.y * g[4] + S.z * g[5]; let lx = S.x - g[3] * st, ly = S.y - g[4] * st, lz = S.z - g[5] * st; const ll = Math.sqrt(lx * lx + ly * ly + lz * lz) || 1e-3; lx /= ll; ly /= ll; lz /= ll;
    let dx = x - g[0], dy = y - g[1], dz = z - g[2]; const k = dx * g[3] + dy * g[4] + dz * g[5]; dx -= k * g[3]; dy -= k * g[4]; dz -= k * g[5]; const bb = dx * lx + dy * ly + dz * lz; if (bb > 0) return 1; const r2 = dx * dx + dy * dy + dz * dz, R = ropes.R[i]; return smooth(R - 2.5, R + 0.2, Math.sqrt(Math.max(r2 - bb * bb, 0))); };
  function links(dt) { // node positions -> link transforms
    const { x, y, z, nx, ny, nz, h } = ropes, W = width * 4;
    for (let e = 0; e < elems; e++) {
      const i = eNode[e], j = i + 1, o = e * 4, w = e * 3, head = eKind[e] === 1; let ax = x[j] - x[i], ay = y[j] - y[i], az = z[j] - z[i]; const l = 1 / (Math.sqrt(ax * ax + ay * ay + az * az) || 1e-6); ax *= l; ay *= l; az *= l;
      let hx = nx[j] + (head ? 0 : nx[i]), hy = ny[j] + (head ? 0 : ny[i]), hz = nz[j] + (head ? 0 : nz[i]); const hl = 1 / (Math.sqrt(hx * hx + hy * hy + hz * hz) || 1e-6); hx *= hl; hy *= hl; hz *= hl;
      const hh = head ? h[j] : (h[i] + h[j]) * 0.5, cx = (x[i] + x[j]) * 0.5, cy = (y[i] + y[j]) * 0.5, cz = (z[i] + z[j]) * 0.5; let tx, ty, tz, rate;
      if (head) { const p = poles[eChain[e]].eyeN; tx = p.x; ty = p.y; tz = p.z; rate = 1e3; }
      else { // free links keep a quarter turn to the one before; on the hide they settle on two edges, leaning in turn left and right
        const q = w - 3, px = eW[q], py = eW[q + 1], pz = eW[q + 2]; tx = ay * pz - az * py; ty = az * px - ax * pz; tz = ax * py - ay * px; if (tx * eW[w] + ty * eW[w + 1] + tz * eW[w + 2] < 0) { tx = -tx; ty = -ty; tz = -tz; }
        const on = smooth(3.2, 0.6, hh - 1.3 * eD[e]), k = hx * ax + hy * ay + hz * az; rate = 2.5 + 6 * on;
        if (on > 0) { let ux = hx - k * ax, uy = hy - k * ay, uz = hz - k * az; const ul = 1 / (Math.sqrt(ux * ux + uy * uy + uz * uz) || 1e-3); ux *= ul; uy *= ul; uz *= ul; const sx = ay * uz - az * uy, sy = az * ux - ax * uz, sz = ax * uy - ay * ux, co = Math.cos(eRoll[e]), si = Math.sin(eRoll[e]); let rx = ux * co + sx * si, ry = uy * co + sy * si, rz = uz * co + sz * si; if (rx * eW[w] + ry * eW[w + 1] + rz * eW[w + 2] < 0) { rx = -rx; ry = -ry; rz = -rz; } tx += (rx - tx) * on; ty += (ry - ty) * on; tz += (rz - tz) * on; }
      }
      const mix = dt ? 1 - Math.exp(-rate * dt) : 1; let wx = eW[w] + (tx - eW[w]) * mix, wy = eW[w + 1] + (ty - eW[w + 1]) * mix, wz = eW[w + 2] + (tz - eW[w + 2]) * mix; const k = wx * ax + wy * ay + wz * az; wx -= k * ax; wy -= k * ay; wz -= k * az; let wl = Math.sqrt(wx * wx + wy * wy + wz * wz); if (wl < 1e-3) { wx = ay; wy = -ax; wz = 0; wl = Math.hypot(ax, ay) || 1; } wx /= wl; wy /= wl; wz /= wl; eW[w] = wx; eW[w + 1] = wy; eW[w + 2] = wz;
      eWet[e] = cy < 10 ? Math.min(1, eWet[e] + dt * 2) : 0.20 + (eWet[e] - 0.20) * Math.exp(-dt / 9);
      data[o] = cx; data[o + 1] = cy; data[o + 2] = cz; data[W + o] = ax; data[W + o + 1] = ay; data[W + o + 2] = az; data[2 * W + o] = wx; data[2 * W + o + 1] = wy; data[2 * W + o + 2] = wz; data[2 * W + o + 3] = eWet[e];
      data[3 * W + o] = hx; data[3 * W + o + 1] = hy; data[3 * W + o + 2] = hz; data[3 * W + o + 3] = hh; data[4 * W + o + 2] = bodySun(cx, cy, cz, j); data[4 * W + o + 3] = ropes.R[j];
    }
    tex.needsUpdate = true;
  }
  function sort(cam) { // which links are in view, and how finely to draw them
    M4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); frustum.setFromProjectionMatrix(M4); seen.p.copy(cam.position); seen.q.copy(cam.quaternion); seen.fov = cam.fov;
    for (const k of kinds) for (const l of k) l.n = 0; const px = 1080 / (2 * Math.tan(cam.fov * Math.PI / 360));
    for (let e = 0; e < elems; e++) { const o = e * 4; ball.center.set(data[o], data[o + 1], data[o + 2]); ball.radius = 4 * eD[e] + 10; if (!frustum.intersectsSphere(ball)) continue; const s = eD[e] * px / Math.max(ball.center.distanceTo(cam.position), 1), L = kinds[eKind[e]][s > 20 ? 0 : s > 9 ? 1 : s > 3 ? 2 : s > 1.3 ? 3 : 4]; L.ids.array[L.n++] = e; }
    // Every detail level stays in the scene and is drawn once at the start (main.js), so nothing is left to upload in the air; what is not needed is hidden.
    for (const p of poles) {
      const zoom = Math.tan(cam.fov * Math.PI / 360), d = p.eyeW.distanceTo(cam.position) * zoom; p.m.visible = d < 75; p.ml.visible = d >= 75; p.ml.geometry.setDrawRange(0, d < 190 ? Infinity : p.ml.geometry.userData.core); // far off: no rope, straps or barb
      const w = p.pos.distanceTo(cam.position) * zoom, [full, rough] = p.mw.geometry.userData.cut; ball.center.copy(p.pos); ball.radius = 18; p.mw.visible = w < 420 && frustum.intersectsSphere(ball); if (w < 55) p.mw.geometry.setDrawRange(0, full); else p.mw.geometry.setDrawRange(full, rough);
    }
    let w = 0; for (let e = 0; e < width; e++) { const o = e * 4; if (data[2 * width * 4 + o + 3] < 0.43) continue; ball.center.set(data[o], data[o + 1], data[o + 2]); ball.radius = 22; if (ball.center.distanceTo(cam.position) < 420 && frustum.intersectsSphere(ball)) wIds.array[w++] = e; } wGeo.instanceCount = w; if (w) wIds.needsUpdate = true;
    for (const k of kinds) for (const l of k) { l.g.instanceCount = l.n; l.m.visible = l.n > 0; if (l.n) l.ids.needsUpdate = true; }
  }
  kinds[0][0].m.onBeforeRender = () => {}; ribbonMesh.onBeforeRender = (r, s, cam) => { if (cam === ctx.camera && (cam.position.distanceToSquared(seen.p) > 100 || Math.abs(cam.quaternion.dot(seen.q)) < 0.9995 || cam.fov !== seen.fov)) sort(cam); }; // a cut: corrected from the next frame on

  const api = {
    object, elems, ropes, poles,
    reset() {
      eWet.fill(1); eW.fill(0);
      poles.forEach((p, k) => { place(p); p.wet = 1; p.hang.set(0, -1, 0); p.load.set(0, -1, 0); place(p); roots[k].height = a.subVectors(p.eyeW, p.pos).dot(p.normal); roots[k].s = p.h.s + -a.dot(p.uni.uBodyT.value) / BODY_LENGTH; roots[k].theta = p.h.theta + p.h.side * 0.4; });
      ropes.reset(roots); anchors(0); fresh = true; this.update(0);
    },
    step(dt) { if (!(dt > 0)) return; anchors(dt); ropes.step(dt); },
    update(dt) {
      if (dt === 0 || fresh) { poles.forEach(place); }
      if (fresh || !ropes.asleep) links(fresh ? 0 : dt); fresh = false; const S = U.uSunDir.value;
      poles.forEach((p, k) => {
        const sp = p.vel.length(), u = p.uni; a.copy(p.vel).multiplyScalar(-0.0026 * sp); a.y -= 9.81; a.normalize(); p.hang.lerp(a, dt ? 1 - Math.exp(-2.2 * dt) : 1).normalize(); u.uHang.value.copy(p.hang);
        p.wet = p.pos.y < 0 ? Math.min(1, p.wet + dt * 2) : 0.24 + (p.wet - 0.24) * Math.exp(-dt / 9); u.uBody.value.y = p.wet; const N = u.uHideN.value; N.x = p.normal.x; N.y = p.normal.y; N.z = p.normal.z;
        for (let j = 0; j < TAPS; j++) { const o = (elems + k * TAPS + j) * 4, W = width * 4; b.copy(p.taps[j]).applyMatrix4(p.m.matrix); data[o] = b.x; data[o + 1] = b.y; data[o + 2] = b.z; data[o + 3] = 0.8; data[W + o] = 0; data[W + o + 1] = 0; data[W + o + 2] = 0; data[2 * W + o] = 0; data[2 * W + o + 1] = 0; data[2 * W + o + 2] = 0; data[2 * W + o + 3] = p.wet; }
        // Shadow strip: away from the sun over the skin, as far as the shaft can reach.
        const T = u.uBodyT.value, R = u.uBody.value.x, top = p.eyeW; side.crossVectors(T, p.normal); const st = -S.dot(T), ss = -S.dot(side), sn = S.dot(p.normal), l = Math.max(Math.hypot(st, ss), 1e-3); hide.at(p.h.s, p.h.theta);
        sU.uRoot.value[k].set(p.h.s, p.h.theta, p.R, -hide.ds / BODY_LENGTH); sU.uDir.value[k].set(st / l, ss / l, 62, smooth(0.0, 0.12, sn));
        c.copy(p.line(p.h.top * 0.55)).applyMatrix4(p.m.matrix); sU.uA.value[k].set(p.pos.x, p.pos.y, p.pos.z, p.h.r * 0.62); sU.uB.value[k].set(c.x, c.y, c.z, p.h.r * 0.95); sU.uC.value[k].set(top.x, top.y, top.z, p.h.r * 1.0);
      });
      const V = poles[0].vel; wU.uPull.value.copy(V).multiplyScalar(-0.0011 * V.length()).add(a.set(0, -9.81, 0)); sort(ctx.camera);
    },
    // Beside the best harpoon on the sunny flank, looking along the shaft and down its chain.
    chainView() {
      const p = poles[0]; spine.frame(p.h.s, f); side.crossVectors(f.tan, p.normal); const mid = p.pos.clone().lerp(p.eyeW, 0.52), pos = mid.clone().addScaledVector(side, 31).addScaledVector(p.normal, 9).addScaledVector(f.tan, 12), look = mid.addScaledVector(f.tan, -2.5);
      return { pos, look, fov: 52 };
    },
    // Gap in metres from a point to the nearest link, for skimming. out gets the link's velocity.
    nearest(p, out) { let best = 1e9, at = 0; const { x, y, z } = ropes; for (let e = 0; e < elems; e++) { const o = e * 4, q = (data[o] - p.x) ** 2 + (data[o + 1] - p.y) ** 2 + (data[o + 2] - p.z) ** 2; if (q < best) { best = q; at = eNode[e]; } } if (out) out.set(ropes.vx[at], ropes.vy[at], ropes.vz[at]); const j = at + 1, dx = x[j] - x[at], dy = y[j] - y[at], dz = z[j] - z[at], t = clamp(((p.x - x[at]) * dx + (p.y - y[at]) * dy + (p.z - z[at]) * dz) / (dx * dx + dy * dy + dz * dz), 0, 1); return Math.hypot(x[at] + dx * t - p.x, y[at] + dy * t - p.y, z[at] + dz * t - p.z) - 1.3; },
  };
  api.debug = { ropes, poles, data, kinds };
  return api;
}
