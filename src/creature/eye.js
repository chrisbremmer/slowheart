// The eyes: a wet ball with a refracting cornea over a sunken iris, and heavy folded lids cut as a finer piece of hide.
import * as THREE from 'three';
import { U, BODY_LENGTH as L } from '../core/shared.js';
import { LIGHT_UNIFORMS } from '../env/lighting.js';
import { GLSL_RIDE, GLSL_SHADE } from './hide.js';
import { EYE, meanRadius, noise, sstep } from './shape.js';

const mix = (a, b, t) => a + (b - a) * t, gauss = (x, w) => Math.exp(-(x * x) / (w * w));
export const EYE_R = meanRadius(EYE.s);
// The hide around the socket, ignoring the bowl: averaged from a ring outside it.
function rim(body) { const o = []; const n = 48, r = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; body.at(EYE.s + Math.cos(a) * 27 / L, EYE.theta + Math.sin(a) * 21 / EYE_R, o); r.push(Math.hypot(o[0], o[1])); } return r; }

export function buildLids(body) {
  const A = 112, B = 44, V = (A + 1) * (B + 1), pos = new Float32Array(V * 6), nor = new Float32Array(V * 6), st = new Float32Array(V * 4), lid = new Float32Array(V * 8), uv = new Float32Array(V * 4), idx = [], ring = rim(body), o = [];
  const avg = ring.reduce((a, b) => a + b) / ring.length, Cr = avg - EYE.ball + 1.6;
  const place = (a, q, close, out) => {
    const c = Math.cos(a), s = Math.sin(a), up = s < 0; // theta grows downward, so negative is the upper lid
    let ex = EYE.rx * c * (1 - 0.06 * s), ey = EYE.ry * s * (up ? 0.86 : 0.92) * Math.pow(Math.abs(s) + 1e-4, 0.12) + 0.9 * c * c * c;
    const line = EYE.ry * 0.55 * (1 - c * c) + 0.9 * c * c * c; ey = mix(ey, up ? line + 0.25 : line - 0.1, close);
    const e = Math.pow(q, 1.25), dz = mix(ex, c * 27, e), dc = mix(ey, s * 21, e);
    const th = EYE.theta + dc / EYE_R, ss = EYE.s + dz / L, ballR = Cr + Math.sqrt(Math.max(4, (EYE.ball + 0.25) ** 2 - dz * dz - dc * dc));
    body.at(ss, th, o); const skin = Math.hypot(o[0], o[1]), i = ((a / (Math.PI * 2)) * 48 + 48) % 48, i0 = Math.floor(i), rm = mix(ring[i0 % 48], ring[(i0 + 1) % 48], i - i0);
    const outer = mix(rm, skin, sstep(0.62, 0.86, q)); let r = mix(ballR, outer, sstep(0.02, 0.72, q));
    // The lid is a thick wet roll, then folds that crowd together above the eye and loosen below it.
    const uw = sstep(-0.45, 0.45, -s), heavy = mix(0.85, 1.25, uw), n = 0.6 * noise(c * 2.2 + 3, s * 2.2, q * 5) + 0.3 * noise(c * 7, s * 7, q * 11 + 5); r += heavy * 1.9 * gauss(q - 0.115, 0.075) * (q < 0.03 ? q / 0.03 : 1) - (q < 0.02 ? 0.9 * (1 - q / 0.02) : 0);
    r = q > 0.03 ? Math.max(r, ballR + 0.35 + 1.2 * sstep(0.03, 0.2, q)) : r;
    const f = Math.sin((q * mix(4.3, 5.4, uw) + 0.55 * n + 0.12 * Math.sin(a * 3)) * Math.PI * 2), band = sstep(0.17, 0.27, q) * (1 - sstep(0.62, 0.9, q)); r += band * heavy * 1.05 * (Math.pow(0.5 + 0.5 * f, 0.55) * 2 - 1.25) + band * n * 0.9;
    r += mix(0.5, 1.6, uw) * gauss(q - 0.36, 0.17); r += mix(0.12, -0.45, sstep(0.93, 1, q));
    out[0] = Math.sin(th) * r; out[1] = Math.cos(th) * r; out[2] = 0; out[3] = ss; out[4] = th; out[5] = mix(1, 0.42 + 0.58 * Math.pow(0.5 + 0.5 * f, 0.5), band) * (q < 0.05 ? 0.45 + q * 11 : 1); return out;
  };
  const p = [], c = []; let k = 0;
  for (let side = 0; side < 2; side++) for (let j = 0; j <= B; j++) for (let i = 0; i <= A; i++, k++) {
    const a = (i % A) / A * Math.PI * 2, q = Math.pow(j / B, 1.25), m = side ? -1 : 1; place(a, q, 0, p); place(a, q, 1, c); const w = Math.pow(1 - sstep(0.0, 0.75, q), 1.2);
    pos[k * 3] = p[0] * m; pos[k * 3 + 1] = p[1]; pos[k * 3 + 2] = 0; st[k * 2] = p[3]; st[k * 2 + 1] = p[4] * m; uv[k * 2] = p[5]; uv[k * 2 + 1] = q;
    lid[k * 4] = (c[0] - p[0]) * m * w + 1.0 * m * w * gauss(q, 0.3); lid[k * 4 + 1] = (c[1] - p[1]) * w; lid[k * 4 + 2] = -(c[3] - p[3]) * L * w; lid[k * 4 + 3] = m;
  }
  const at = (n, j, i) => n * (A + 1) * (B + 1) + j * (A + 1) + ((i % A) + A) % A;
  for (let side = 0; side < 2; side++) for (let j = 0; j <= B; j++) for (let i = 0; i <= A; i++) {
    const P = v => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2] - st[v * 2] * L], l = P(at(side, j, i - 1)), r = P(at(side, j, i + 1)), d = P(at(side, Math.max(j - 1, 0), i)), u = P(at(side, Math.min(j + 1, B), i)), x1 = r[0] - l[0], y1 = r[1] - l[1], z1 = r[2] - l[2], x2 = u[0] - d[0], y2 = u[1] - d[1], z2 = u[2] - d[2], m = side ? -1 : 1, v = (side * (B + 1) + j) * (A + 1) + i;
    let x = y1 * z2 - z1 * y2, y = z1 * x2 - x1 * z2, z = x1 * y2 - y1 * x2; const q = Math.hypot(x, y, z) || 1, g = (x * m < 0 ? -1 : 1) / q; nor[v * 3] = x * g; nor[v * 3 + 1] = y * g; nor[v * 3 + 2] = z * g;
  }
  for (let side = 0; side < 2; side++) for (let j = 0; j < B; j++) for (let i = 0; i < A; i++) { const a = (side * (B + 1) + j) * (A + 1) + i, b = a + A + 1; if (!side) idx.push(a, b, a + 1, b, b + 1, a + 1); else idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('aST', new THREE.BufferAttribute(st, 2)); g.setAttribute('aLid', new THREE.BufferAttribute(lid, 4)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
  return { geometry: g, centre: [Math.sin(EYE.theta) * Cr, Math.cos(EYE.theta) * Cr, 0] };
}

export function buildBalls(centre, aux) {
  const sp = new THREE.SphereGeometry(1, 72, 48), n = sp.attributes.position.count, a = new Float32Array(n * 2), side = new Float32Array(n * 2), p = new Float32Array(n * 6), idx = [];
  for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) { p.set(sp.attributes.position.array.subarray(i * 3, i * 3 + 3), (k * n + i) * 3); side[k * n + i] = k ? -1 : 1; }
  for (let k = 0; k < 2; k++) for (const i of sp.index.array) idx.push(i + k * n);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aSide', new THREE.BufferAttribute(side, 1)); g.setIndex(idx);
  const uniforms = { ...LIGHT_UNIFORMS, uSpineTex: U.uSpineTex, uAux: { value: aux }, uGaze: { value: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0)] }, uCentre: { value: new THREE.Vector3(...centre) }, uPupil: { value: 0.5 }, uBlink: { value: new THREE.Vector2() } };
  const m = new THREE.ShaderMaterial({ uniforms, vertexShader: GLSL_RIDE + /* glsl */`
    attribute float aSide; uniform vec3 uGaze[2]; uniform vec3 uCentre; varying vec3 vW, vC, vG, vUp, vOut, vTan; 
    void main(){ vec3 c = uCentre; c.x *= aSide; Ride r = ride(${EYE.s.toFixed(5)}, c); vG = aSide > 0. ? uGaze[0] : uGaze[1]; vec3 n = normalize(position); float d = dot(n, vG); vW = r.pos + n*(${EYE.ball.toFixed(2)} + 1.25*smoothstep(.70, .95, d)); vC = r.pos; vUp = r.up; vTan = r.tan; vOut = normalize(r.right*c.x + r.up*c.y); gl_Position = projectionMatrix*viewMatrix*vec4(vW, 1.); }`,
  fragmentShader: GLSL_SHADE + /* glsl */`
    uniform float uPupil; varying vec3 vW, vC, vG, vUp, vOut, vTan;
    vec3 rad(float a, float k, float r){ return vec3(cos(a)*k, sin(a)*k, r); }
    void main(){
      const float R = ${EYE.ball.toFixed(2)}; vec3 v = normalize(uCamPos-vW), n0 = normalize(vW-vC), g = normalize(vG), ex = normalize(cross(vUp, g)), ey = cross(g, ex); float d = dot(n0, g), k = smoothstep(.70, .95, d);
      vec3 n = normalize(n0 - (n0-g*d)*1.0*k*(1.-k)*2.2); // the cornea stands proud of the ball
      vec3 p = vec3(dot(n0,ex), dot(n0,ey), d); float tear = (shNoise(p.xy*26.+uTime*.05)-.5)*.02; vec3 nw = normalize(n + (ex*tear + ey*tear));
      // White of the eye: dark, wet, threaded with vessels.
      float ang = atan(p.y, p.x), rr = length(p.xy); float vs = 0.; vec3 q = n0*4.; vs = pow(1.-abs(shNoise(rad(ang,9.,rr*3.)+shNoise(q*5.)*1.1)*2.-1.), 14.) + .5*pow(1.-abs(shNoise(rad(ang,19.,rr*7.)+shNoise(q*9.)+7.)*2.-1.), 12.);
      vec3 scl = mix(vec3(.0085,.0075,.0078)*(.7+.6*shNoise(n0*9.)), vec3(.034,.010,.009), clamp(vs,0.,1.)*.14); scl *= mix(1., .3, smoothstep(.82,.68,rr)); 
      // Look through the cornea at a disc set well behind it.
      vec3 rd = refract(-v, n, .75); float irR = .66*R, pl = .66*R, dn = dot(rd, g); vec3 ro = vW - vC; float t = (pl - dot(ro,g))/min(dn, -.05); vec3 h = ro + rd*max(t,0.); vec2 e = vec2(dot(h,ex), dot(h,ey))/irR; float r = length(e), a = atan(e.y, e.x);
      float fib = shNoise(rad(a,14.,r*2.2))*.55 + shNoise(rad(a,37.,r*3.5+4.))*.32 + shNoise(rad(a,83.,r*5.))*.2, cry = smoothstep(.45,.75, shNoise(rad(a,6.3,r*5.5)));
      vec2 pe = e/vec2(mix(.30,.60,uPupil), mix(.085,.30,uPupil)); float pr = pow(pow(abs(pe.x),2.4)+pow(abs(pe.y),2.0), .44) + .06*(shNoise(rad(a,9.,0.))-.5), pup = smoothstep(.94, 1.06, pr);
      vec3 iris = mix(vec3(.44,.225,.055), vec3(.15,.062,.018), smoothstep(.40,.92,r)); iris = mix(iris, vec3(.60,.42,.14), smoothstep(1.9,1.0,pr)*.75); iris *= .35+1.25*fib; iris *= 1.-.55*cry; iris = mix(iris, vec3(.012,.016,.020), smoothstep(.72,.97,r));
      float sh = shCloudShadow(vC), lid = smoothstep(.50,-.02, dot(n0,vUp)+.10*(shNoise(n0*7.)-.5))*.80+.20; vec3 sun = shSunColor()*sh;
      // Sun bent by the cornea lights the far side of the iris.
      float cau = .25 + 1.5*smoothstep(-.9,.9, dot(e, -vec2(dot(uSunDir,ex), dot(uSunDir,ey)))) ; float lit = smoothstep(-.15,.5, dot(g,uSunDir)); vec3 inner = iris*(sun*lit*cau*.40 + shAmbient(g)*.80)*pup; inner *= smoothstep(1.25,.9,r)*.9+.1; inner += vec3(.05,.10,.12)*pow(max(1.-pr,0.),2.)*.02;
      float lim = smoothstep(.695,.640, rr)*step(0., d); vec3 outer = scl*(sun*max(dot(n0,uSunDir)+.12,0.) + shAmbient(n0)); vec3 c = mix(outer, inner, lim)*lid;
      float nv = max(dot(nw,v),.02), F = .024+.976*pow(1.-nv,5.); vec3 H = normalize(v+uSunDir), rf = reflect(-v,nw); float up = smoothstep(.75,.15, dot(rf,vUp)); c += envLight(rf,.03)*F*mix(.25,1.,up)*1.15; 
      c += sun*max(dot(nw,uSunDir),0.)*min(dGGX(max(dot(nw,H),0.), .0045)*.25, 220.)*(.024+.976*pow(1.-max(dot(v,H),0.),5.))*.35;
      gl_FragColor = vec4(shAtmosphere(c, vW), 1.); }` });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; return mesh;
}
