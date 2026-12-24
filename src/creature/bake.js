// Textures made on the graphics card once, at build time. Two maps cover the whole hide in resting (s, theta) space;
// three small ones repeat for close-up detail. All have mip-maps, so detail fades with distance instead of shimmering.
import * as THREE from 'three';
import { GLSL_NOISE, BODY_LENGTH as L } from '../core/shared.js';
import { meanRadius, mouth, MOUTH_END, PLEATS, pleatPhase, WOUNDS, EYE, rng } from './shape.js';

const F = x => Number(x).toFixed(5);
const PERIODIC = /* glsl */`
vec2 pHash(vec2 i, vec2 n){ i = mod(i, n); vec3 q = fract(vec3(i.xyx) * vec3(.1031, .1030, .0973) + 0.137); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float pNoise(vec2 p, vec2 n){ vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.); return mix(mix(pHash(i,n).x, pHash(i+vec2(1,0),n).x, f.x), mix(pHash(i+vec2(0,1),n).x, pHash(i+vec2(1,1),n).x, f.x), f.y); }
float pGrad(vec2 p, vec2 n){ vec2 i = floor(p), f = p - i, w = f*f*f*(f*(f*6.-15.)+10.); 
  #define G2(o) dot(cos(6.2831853*pHash(i+o,n).x + vec2(0., 1.5708)), f-o)
  return clamp(.5 + .75*mix(mix(G2(vec2(0,0)),G2(vec2(1,0)),w.x), mix(G2(vec2(0,1)),G2(vec2(1,1)),w.x), w.y), 0., 1.); }
float pFbm(vec2 u, vec2 n){ float a=.5, r=0.; for(int i=0;i<5;i++){ r += a*pNoise(u*n, n); n *= 2.; a *= .5; u += .137; } return r; }
// distance to the wall between cells (x), nearest centre distance (y), cell id (z)
vec3 pCell(vec2 u, vec2 n, float j){ vec2 p = u*n, i = floor(p), f = p - i, mr = vec2(0), mg = vec2(0); float d = 9.; 
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g = vec2(x,y), r = g + .5 + (pHash(i+g,n)-.5)*j - f; float q = dot(r,r); if(q<d){ d=q; mr=r; mg=g; } }
  float w = 9.; for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){ vec2 g = mg + vec2(x,y), r = g + .5 + (pHash(i+g,n)-.5)*j - f; if(dot(mr-r,mr-r)>1e-5) w = min(w, dot(.5*(mr+r), normalize(r-mr))); }
  return vec3(w, sqrt(d), pHash(i+mg, n).y); }`;

const LEATHER = PERIODIC + /* glsl */`
float rid(float n){ return 1. - abs(n*2.-1.); }
// Fine crossing wrinkles between soft pads, with pores: worn wet skin seen close.
vec3 lines(vec2 u){ vec2 w = u + .020*vec2(pNoise(u*7.,vec2(7)), pNoise(u*7.+4.,vec2(7))) + .006*vec2(pNoise(u*23.,vec2(23)), pNoise(u*23.+9.,vec2(23)));
  return vec3(pow(rid(pGrad(w*vec2(14.,11.), vec2(14.,11.))), 12.), pow(rid(pGrad(w*vec2(33.,24.)+.4, vec2(33.,24.))), 9.), pow(rid(pGrad(w*vec2(79.,66.)+.7, vec2(79.,66.))), 6.)); }
float H(vec2 u){ vec3 l = lines(u), a = pCell(u + .014*vec2(pNoise(u*9.,vec2(9)), pNoise(u*9.+4.,vec2(9))), vec2(19., 13.), .95); float area = smoothstep(.30,.65,pFbm(u+.2,vec2(3.)));
  float h = -.0085*l.x - .0052*l.y*mix(.4,1.,area) - .0019*l.z + .0050*smoothstep(0., .5, a.x)*area;
  h += .030*pFbm(u, vec2(4.)) + .0035*pNoise(u*61., vec2(61.)) + .0012*pNoise(u*173., vec2(173.));
  vec3 q = pCell(u + .13, vec2(53.), .9); h -= .0032*smoothstep(.20, .05, q.y)*step(.55, q.z);
  return h; }
vec4 bake(vec2 u){ float e = 1./1024., h = H(u); vec2 g = vec2(H(u+vec2(e,0)) - H(u-vec2(e,0)), H(u+vec2(0,e)) - H(u-vec2(0,e)))/(2.*e);
  vec3 l = lines(u); float cav = clamp(1. - .55*l.x - .38*l.y - .16*l.z, 0., 1.); return vec4(g*.5+.5, cav, pFbm(u+.5, vec2(12.))); }`;
const FOLDS = PERIODIC + /* glsl */`
float rid(float n){ return 1. - abs(n*2.-1.); }
float H(vec2 u){ vec2 w = u + vec2(.030*pNoise(u*5.,vec2(5)) + .010*pNoise(u*17.,vec2(17)), 0.);
  float a = rid(pGrad(w*vec2(11.,4.), vec2(11.,4.))), b = rid(pGrad(w*vec2(29.,11.)+.5, vec2(29.,11.))), c = rid(pGrad(w*vec2(71.,29.), vec2(71.,29.)));
  float k = smoothstep(.35,.65,pFbm(u+.4,vec2(4.,3.))); return -.017*pow(a, 9.) - .0062*pow(b, 7.)*mix(.35,1.,k) - .0020*pow(c, 5.)*k; }
vec4 bake(vec2 u){ float e = 1./1024.; vec2 g = vec2(H(u+vec2(e,0)) - H(u-vec2(e,0)), H(u+vec2(0,e)) - H(u-vec2(0,e)))/(2.*e);
  vec2 w = u + vec2(.018*pNoise(u*vec2(4.,9.),vec2(4.,9.)) + .005*pNoise(u*vec2(12.,30.),vec2(12.,30.)), 0.);
  float r1 = pow(rid(pGrad(w*vec2(17.,2.), vec2(17.,2.))), 14.), r2 = pow(rid(pGrad(w*vec2(47.,3.)+.3, vec2(47.,3.))), 9.), film = pFbm(u, vec2(7.,3.));
  return vec4(g*.5+.5, clamp(r1 + .55*r2*smoothstep(.3,.6,film), 0., 1.), film); }`;
const CRUST = PERIODIC + /* glsl */`
float cone(vec2 u, vec2 n, float s){ vec3 c = pCell(u, n, .8); float R = .30 + .22*c.z, d = c.y/R; float h = d < .32 ? mix(.45, .95, d/.32) : 1. - smoothstep(.32, 1.15, d); return h*(.45+.55*c.z)*s*(1. + .12*sin(d*22.)); }
float H(vec2 u){ return .030*cone(u, vec2(9.), 1.) + .014*cone(u+.37, vec2(21.), 1.) + .010*pFbm(u, vec2(14.)); }
vec4 bake(vec2 u){ float e = 1./512., h = H(u); vec2 g = vec2(H(u+vec2(e,0)) - H(u-vec2(e,0)), H(u+vec2(0,e)) - H(u-vec2(0,e)))/(2.*e); vec3 c = pCell(u, vec2(9.), .8);
  return vec4(g*.35+.5, clamp(h/.05, 0., 1.), smoothstep(.08, .16, c.y)); }`;

// The body map. A: slope along and round the body, cavity, pale healed tissue. B: moss, crust, wound, tone.
const BODY = GLSL_NOISE + /* glsl */`
uniform sampler2D uLut; uniform vec4 uScar[96]; uniform vec4 uScarB[96]; uniform vec4 uCol[40];
const float L = ${F(L)}, PI = 3.14159265;
vec4 lut(float s){ float f = clamp(s,0.,1.)*2047., i = min(floor(f), 2046.); return mix(texelFetch(uLut, ivec2(int(i),0),0), texelFetch(uLut, ivec2(int(i)+1,0),0), f-i); }
float vnoise(vec2 p){ return shNoise(p); }
// Position on a cylinder, so patterns close round the belly without a seam.
vec3 cyl(vec2 q, float R){ return vec3(q.x, sin(q.y)*R, cos(q.y)*R); }
float rid(float n){ return 1. - abs(n*2.-1.); }
float gN(vec3 p){ vec3 i = floor(p), f = p - i, w = f*f*f*(f*(f*6.-15.)+10.);
  #define G3(o) dot(shHash3(i+o+37.)*2.-1., f-o)
  return clamp(.5 + .62*mix(mix(mix(G3(vec3(0,0,0)),G3(vec3(1,0,0)),w.x),mix(G3(vec3(0,1,0)),G3(vec3(1,1,0)),w.x),w.y), mix(mix(G3(vec3(0,0,1)),G3(vec3(1,0,1)),w.x),mix(G3(vec3(0,1,1)),G3(vec3(1,1,1)),w.x),w.y),w.z), 0., 1.); }
vec3 cellW(vec3 p){ vec3 i = floor(p), f = p - i; float a = 9., b = 9., id = 0.; for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec3 g = vec3(x,y,z), h = shHash3(i+g+91.), r = g+h*.9-f; float d = dot(r,r); if(d<a){ b=a; a=d; id=h.x; } else if(d<b) b=d; } return vec3(sqrt(b)-sqrt(a), sqrt(a), id); }
float pale, cav;
float pleat(float s, float at){ return smoothstep(.012,.035,s)*(1.-smoothstep(.37,.44,s)); }
float H(vec2 q, bool full){
  float s = q.x/L, th = q.y, at = abs(th); vec4 l = lut(s); float R = l.x, tp = clamp(R/40., .1, 1.), h = 0.; vec3 p = cyl(q, R); pale = 0.; cav = 1.;
  // Throat grooves: narrow cuts between rounded folds, wandering and ending unevenly.
  float edge = l.w, ph = th*${F(PLEATS / (2 * Math.PI))} + l.y, id = floor(ph), pm = pleat(s, at)*smoothstep(0., .1, at-edge-.05*shHash(vec2(id,3.)))*(1.-smoothstep(.0,.03, s-(.355+.075*shHash(vec2(id,7.)))));
  if (pm > 0.) { float w = abs(sin(ph*PI + .30*(shNoise(p/9.)-.5))), g = exp(-w*w*34.); h -= 1.5*tp*pm*g; cav *= 1.-.80*pm*exp(-w*w*20.); h += pm*.10*sin(q.x/2.1 + 5.*shNoise(p/6.))*(1.-g); }
  // Mouth.
  if (s < ${F(MOUTH_END + 0.004)}) { float d = (at-l.z)*R + .5*(shNoise(p/5.)-.5), k = 1.-smoothstep(${F(MOUTH_END - 0.01)}, ${F(MOUTH_END + 0.004)}, s); h -= 2.4*k*exp(-d*d/1.1); cav *= 1.-.93*k*exp(-d*d/3.2); float u = d-3.2; h -= .35*k*exp(-u*u/.5); }
  // Skin that has cracked into plates on the brow, lips and back; softer elsewhere.
  float hard = clamp(smoothstep(.13,.03,s)*smoothstep(2.0,1.0,at) + .45*smoothstep(.7,.2,at)*smoothstep(.12,.2,s) + .04, 0., 1.)*smoothstep(.35,.62,shNoise(p/27.+3.));
  vec3 c = cellW(p/vec3(9.,7.,7.) + .35*shNoise(p/4.)); float cr = 1.-smoothstep(0.,.10,c.x); h -= .34*tp*hard*cr; cav *= 1.-.32*hard*cr;
  // Long creases round the body and smaller broken ones.
  float a = rid(gN(p*vec3(1./10.,1./23.,1./23.) + vec3(.7*shNoise(p/17.),0.,0.))), b = rid(gN(p*vec3(1./3.6,1./7.,1./7.)+17.));
  float soft = (1.-.65*pm)*mix(.10, 1., smoothstep(.45,.72, shNoise(p/31.+11.))); h -= soft*tp*(.48*pow(a,16.) + .11*pow(b,11.)); cav *= 1.-soft*(.36*pow(a,16.)+.13*pow(b,11.));
  h += tp*(1.25*shNoise(p/11.) + .20*shNoise(p/4.1+9.) + .03*shNoise(p/1.5+3.));
  // Blubber dimples.
  float dm = shNoise(p/5.2+31.); h -= .30*tp*smoothstep(.62,.80,dm);
  // Scars: rakes, long cuts, ring marks. Pale and slightly raised at the edges, slick in the middle.
  for (int i = 0; i < 96; i++) { vec4 A = uScar[i], B = uScarB[i]; float dz = q.x-A.x, dt = th-A.y; dt -= 6.2831853*floor(dt/6.2831853+.5); vec2 d = vec2(dz, dt*max(R,3.)); float m = A.w; if (abs(d.x) > m || abs(d.y) > m) continue;
    float cs = cos(A.z), sn = sin(A.z); vec2 e = vec2(cs*d.x+sn*d.y, -sn*d.x+cs*d.y); 
    if (B.z > .5) { float r = length(e*vec2(1.,1.12)) + 1.5*(shNoise(p/3.4)-.5), k = abs(r-m*.80)/B.x + 1.6*smoothstep(.42,.70,shNoise(p/5.1+float(i))); h += .22*exp(-k*k) - .12*smoothstep(m*.8,m*.4,r); pale = max(pale, B.y*exp(-k*k*.7)); continue; }
    float along = e.x/m, bend = B.w*(along*along-.3)*m*.35 + .9*(shNoise(vec2(e.x*.11, float(i)))-.5); float wd = B.x*(1.-along*along)*(.75+.5*shNoise(vec2(e.x*.35,float(i)+5.))), y = (e.y+bend)/max(wd,.05); float k = exp(-y*y), rim = exp(-pow(abs(y)-1.5,2.)*3.);
    if (abs(along) < 1.) { h += (.34*rim - .55*k)*min(wd,1.4); pale = max(pale, B.y*clamp(k*1.1 + .45*rim*shNoise(p/.8), 0., 1.)); } }
  // Small round bites everywhere.
  for (int o = 0; o < 2; o++) { vec3 u = p/(o==0?15.:6.5)+float(o)*13., i = floor(u); vec3 hs = shHash3(i); float r = length(u-i-.3-.4*hs)*(o==0?15.:6.5), m = (o==0?1.7:.7)*(.6+.8*hs.y); if (hs.z > (o==0?.45:.35)) { float k = smoothstep(m, m*.55, r+.3*(shNoise(p/.6)-.5)); h -= .28*k*m*.6; pale = max(pale, .62*k*hs.x); } }
  // Rings left by old barnacles: small, pale, crowded in places and absent in others.
  float ck = smoothstep(.50,.62, shNoise(p/19.+53.) + .30*smoothstep(.13,.04,s) - .30*smoothstep(.5,.8,s) - .35*smoothstep(1.0,.5,at) - .5*smoothstep(34.,22.,length(vec2(q.x-${F(EYE.s * L)}, (at-${F(EYE.theta)})*R))));
  if (ck > 0.) for (int o = 0; o < 2; o++) { float cs = o==0 ? 4.7 : 3.3; vec3 u = p/cs + float(o)*7.3, i = floor(u), hs = shHash3(i+5.); if (hs.x > .30 + .7*(1.-ck)) { float r = length(u-i-.5-(hs-.5)*.36)*cs, r0 = cs*(.17+.13*hs.z), k = (r-r0+.25*(shNoise(p/.9)-.5))/(.13+.05*hs.y); float ring = exp(-k*k)*smoothstep(.15,.55,shNoise(p/1.7+hs.z*9.)); pale = max(pale, ring*(.22+.55*hs.y*hs.y)); h += .10*ring - .07*smoothstep(r0, r0*.6, r); } }
  return h;
}
vec4 bake(vec2 uv){
  vec2 q = vec2(uv.x*L, (uv.y*2.-1.)*PI); float R = max(lut(uv.x).x, .8), s = uv.x, at = abs(q.y); vec3 p = cyl(q, R);
#ifdef MAP_A
  const float e = .11; float hx = H(q+vec2(e,0.),false)-H(q-vec2(e,0.),false), hy = H(q+vec2(0.,e/R),false)-H(q-vec2(0.,e/R),false); H(q,true);
  return vec4(clamp(vec2(hx,hy)/(2.*e)*.5, -.5, .5)+.5, clamp(cav,0.,1.), clamp(pale,0.,1.));
#else
  float n = shFbm(p/38.), n2 = shFbm(p/11.+5.), n3 = shFbm(p/3.1+2.);
  // Moss follows the back, thins on the shoulders, and creeps down in tongues.
  float m = smoothstep(.10,.16,s)*(1.-smoothstep(.62,.80,s)); m *= smoothstep(1.05,.30, at + 1.3*(n-.5) + .55*(n2-.5)); m = smoothstep(.30,.62, m*(.55+.9*n2) + .22*(n3-.5));
  m = max(m, .8*smoothstep(.60,.72,n2+.15*(n3-.5))*smoothstep(.02,.05,s)*(1.-smoothstep(.10,.14,s))*smoothstep(.75,.25,at));
  float cr = 0.; for (int i = 0; i < 40; i++) { vec4 c = uCol[i]; float dt = q.y-c.y; dt -= 6.2831853*floor(dt/6.2831853+.5); float d = length(vec2(q.x-c.x, dt*R))/c.z; cr = max(cr, c.w*(1.-smoothstep(.45,1.15, d+.9*(n2-.5)+.5*(n3-.5)))); }
  float wd = 0.; ${WOUNDS.map((w, i) => `{ vec2 d = vec2((s-${F(w.s)})*L/${F(w.a)}, (q.y-(${F(w.theta)}))*R/${F(w.b)}); float k = length(d)+.35*(n3-.5); wd = max(wd, 1.-smoothstep(.72,.95,k)); }`).join('\n  ')}
  float tone = clamp(.5 + 1.5*(n-.5) + .7*(n2-.5) + .35*(n3-.5), 0., 1.);
  return vec4(m*(1.-wd)*(1.-cr*.7), cr*(1.-wd), wd, tone);
#endif
}`;

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export class Baker {
  constructor(renderer) { this.r = renderer; this.cam = new THREE.Camera(); this.scene = new THREE.Scene(); this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.scene.add(this.quad); }
  run(w, h, code, { uniforms = {}, defines = {}, wrapS = THREE.RepeatWrapping, wrapT = THREE.RepeatWrapping, aniso = 8 } = {}) {
    const rt = new THREE.WebGLRenderTarget(w, h, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS, wrapT, anisotropy: Math.min(aniso, this.r.capabilities.getMaxAnisotropy()) });
    const m = new THREE.ShaderMaterial({ uniforms, defines, depthTest: false, depthWrite: false, vertexShader: VERT, fragmentShader: code + '\nvarying vec2 vUv; void main(){ gl_FragColor = bake(vUv); }' });
    this.quad.material = m; const old = this.r.getRenderTarget(); this.r.setRenderTarget(rt); this.r.render(this.scene, this.cam); this.r.setRenderTarget(old); m.dispose(); return rt.texture;
  }
  leather() { return this.run(1024, 1024, LEATHER); }
  folds() { return this.run(1024, 1024, FOLDS); }
  crust() { return this.run(512, 512, CRUST); }
  body(colonies, size) {
    const lut = new Float32Array(2048 * 4); for (let i = 0; i < 2048; i++) { const s = i / 2047; lut[i * 4] = meanRadius(s); lut[i * 4 + 1] = pleatPhase(s, 0); lut[i * 4 + 2] = mouth(s); lut[i * 4 + 3] = Math.max(2.02 + 0.10 * Math.min(1, Math.max(0, (s - 0.1) / 0.3)), s < MOUTH_END ? mouth(s) + 0.17 : 0); }
    const t = new THREE.DataTexture(lut, 2048, 1, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true;
    const R = rng(4181), A = [], B = []; const add = (z, th, ang, len, wid, pale, ring, bend) => { if (A.length < 96) { A.push(new THREE.Vector4(z, th, ang, len)); B.push(new THREE.Vector4(wid, pale, ring, bend)); } };
    // Rakes across the brow and flank, long solitary cuts, ring marks from old fights.
    for (let g = 0; g < 9; g++) { const z = [70, 118, 92, 330, 395, 520, 300, 640, 210][g], th = [0.85, -0.9, 0.35, 1.25, -1.35, 1.1, -0.8, -1.0, 1.75][g], a = R() * 1.2 - 0.6 + (g % 2 ? 0.7 : -0.4), n = 3 + (R() * 3 | 0), len = 16 + R() * 26; for (let k = 0; k < n; k++) add(z + k * 4.6 * Math.sin(-a) + R() * 2, th + k * 4.6 * Math.cos(a) / 52, a + (R() - 0.5) * 0.09, len * (0.7 + R() * 0.4), 0.55 + R() * 0.5, 0.75 + R() * 0.25, 0, 0.25 * (R() - 0.3)); }
    for (let k = 0; k < 44; k++) add(30 + R() * 1100, (R() * 2 - 1) * 2.3, R() * Math.PI, 14 + R() * R() * 70, 0.45 + R() * 0.8, 0.45 + R() * 0.5, 0, (R() - 0.5) * 1.4);
    while (A.length < 96) add(30 + R() * 900, (R() * 2 - 1) * 2.2, R() * 6, 4 + R() * 6, 0.5 + R() * 0.4, 0.4 + R() * 0.4, 1, 0);
    const col = Array.from({ length: 40 }, (_, i) => colonies[i] ? new THREE.Vector4(colonies[i].s * L, colonies[i].theta, colonies[i].r, colonies[i].k) : new THREE.Vector4(-1e4, 0, 1, 0));
    const uniforms = { uLut: { value: t }, uScar: { value: A }, uScarB: { value: B }, uCol: { value: col } }, wrapS = THREE.ClampToEdgeWrapping;
    const a = this.run(size, size / 4, BODY, { uniforms, defines: { MAP_A: 1 }, wrapS, aniso: 16 }), b = this.run(size / 2, size / 8, BODY, { uniforms, wrapS, aniso: 8 }); t.dispose(); return [a, b];
  }
}
