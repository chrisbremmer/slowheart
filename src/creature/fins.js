// Fins: thin living sheets on springs. Rays and vessels show dark against the sun; the web between them glows.
import * as THREE from 'three';
import { U, BODY_LENGTH as L } from '../core/shared.js';
import { LIGHT_UNIFORMS } from '../env/lighting.js';
import { GLSL_RIDE, GLSL_SHADE } from './hide.js';
import { FINS, FIN_NODES } from './motion.js';

const FRAG = GLSL_SHADE + /* glsl */`
uniform sampler2D uFin, uLeather; varying vec3 vW, vN, vS; varying vec4 vF; // vF: u, v, chord metres, thickness 0..1  vS: tangent along the ray
void main(){
  vec3 v = normalize(uCamPos-vW), ng = normalize(vN); if (dot(ng,v) < 0.) ng = -ng; vec2 q = vF.xy; vec4 f = texture(uFin, vec2(q.x*vF.w, q.y)); 
  float rim = 1. - q.y - f.a; if (rim < 0.) discard; 
  vec4 d = texture(uLeather, vec2(q.x*vF.w*7., q.y*4.5)); vec3 t = normalize(vS - ng*dot(vS,ng)), b = cross(ng,t); float arm = smoothstep(.40,.12,q.y);
  vec3 n = normalize(ng - (t*(d.x-.5) + b*(d.y-.5))*mix(.13,.55,arm) + t*(texture(uFin, vec2(q.x*vF.w+.004, q.y)).r - texture(uFin, vec2(q.x*vF.w-.004, q.y)).r)*-.9*(1.-arm));
  float bone = smoothstep(.45,.85,f.r)*mix(1.,.45,q.y); float thick = mix(.62 - .28*q.y + 1.1*f.r*f.r + 2.2*bone + .55*f.g + .45*(f.b-.4), 13., arm) + .9*smoothstep(.022,.0,rim); 
  float sh = shCloudShadow(vW), ndl = dot(ng,uSunDir); vec3 sun = shSunColor()*sh;
  vec3 alb = mix(vec3(.030,.036,.046), vec3(.030,.034,.042), 1.-arm)*(.20+.40*d.z*d.w); alb = mix(alb, vec3(.12,.11,.10), smoothstep(.62,.78,f.b)*.16);
  vec3 c = wetSkin(alb, n, normalize(mix(ng,n,.45)), ng, v, mix(.85,1.,d.z), .50, .50*smoothstep(.35,.65,d.w), .24, sh, vec3(.16,.07,.045));
  // Light from behind: absorbed blue first, then green, so thin web burns orange and thick rays go deep red to black.
  vec3 T = exp(-thick*vec3(.62,1.65,2.9))*(1.-.8*smoothstep(.55,.95,f.r)*(1.-.5*q.y)); float fw = max(dot(-v,uSunDir),0.), ph = .42 + .62*pow(fw,3.) + .45*pow(fw,14.);
  float thru = smoothstep(.02,.55,-ndl) + .10*fw; c += sun*T*vec3(1.0,.62,.40)*ph*thru*.36; c += shSky(-ng)*T*vec3(.5,.30,.2)*.07;
  gl_FragColor = vec4(shAtmosphere(c, vW), 1.); }`;

// Rays fan back from the arm and fork; vessels wander between them; the rim is ragged. f.a is the tatter threshold.
export const FIN_BAKE = /* glsl */`
vec2 hh(vec2 i, vec2 n){ i = mod(i, n); vec3 q = fract(vec3(i.xyx)*vec3(.1031,.1030,.0973)+.71); q += dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float pn(vec2 p, vec2 n){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hh(i,n).x,hh(i+vec2(1,0),n).x,f.x), mix(hh(i+vec2(0,1),n).x,hh(i+vec2(1,1),n).x,f.x), f.y); }
float rid(float n){ return 1.-abs(n*2.-1.); }
vec4 bake(vec2 u){
  float w = .012*(pn(u*vec2(12.,3.),vec2(12.,64.))-.5), x = (u.x+w)*11., id = floor(x), fx = fract(x)-.5, y = u.y; vec2 h = hh(vec2(id,3.),vec2(11.,64.));
  // Each finger forks twice on its way out; the lines thin as they multiply.
  float f1 = smoothstep(.30,.62,y)*.17, r1 = abs(abs(fx)-f1), f2 = smoothstep(.55,.9,y)*.075, r2 = abs(r1-f2); float w1 = mix(.085,.018,smoothstep(.1,1.,y)); float ray = exp(-r2*r2/(w1*w1));
  float fine = abs(fract(x*7.)-.5)*2.; ray = max(ray, .34*exp(-fine*fine*14.)*smoothstep(.2,.5,y)*(.5+pn(vec2(u.x*77.,y*9.),vec2(77.,64.)))); ray *= .80+.35*pn(vec2(u.x*22.,y*70.),vec2(22.,128.));
  vec2 q = u*vec2(22.,9.); q += 1.1*vec2(pn(u*vec2(34.,16.),vec2(34.,64.)), pn(u*vec2(34.,16.)+9.,vec2(34.,64.))); float ve = pow(rid(pn(q,vec2(22.,64.))),16.) + .6*pow(rid(pn(q*vec2(3.,2.6)+3.,vec2(66.,64.))),12.);
  float mo = .6*pn(u*vec2(9.,4.),vec2(9.,64.))+.4*pn(u*vec2(37.,14.),vec2(37.,64.));
  // How far the web is cut back from the outer edge: arcs between fingers, frayed, with a few old tears.
  float te = .035 + .105*(1.-exp(-r1*r1*60.)) + .035*pn(u*vec2(60.,2.),vec2(60.,64.)) + .020*pn(u*vec2(170.,3.),vec2(170.,64.)); te += step(.80,h.x)*.26*h.y*smoothstep(.30,.10,abs(r1-.10)*3.);
  return vec4(clamp(ray,0.,1.), clamp(ve*(1.-.5*y),0.,1.), mo, clamp(te,0.,1.)); }`;

const COMMON = { side: THREE.DoubleSide, forceSinglePass: true };
export function buildFins(aux, tex) {
  // One closed sheet per fin: the front edge is a rounded fleshy arm, the rest thins to a web.
  const A = 66, B = 18, n = FINS.length, V = n * 2 * (A + 1) * (B + 1), at = new Float32Array(V * 4), dm = new Float32Array(V * 2), idx = []; let k = 0;
  const chordMax = [62, 62, 34, 34, 74, 74];
  for (let i = 0; i < n; i++) for (let side = 0; side < 2; side++) for (let a = 0; a <= A; a++) for (let b = 0; b <= B; b++, k++) { at[k * 4] = -0.11 + 1.11 * a / A; at[k * 4 + 1] = Math.pow(b / B, 1.35); at[k * 4 + 2] = i; at[k * 4 + 3] = side ? -1 : 1; dm[k * 2] = chordMax[i]; dm[k * 2 + 1] = FINS[i].len; if (a < A && b < B) { const p = k, q = k + B + 1; side ? idx.push(p, q, p + 1, q, q + 1, p + 1) : idx.push(p, p + 1, q, q, p + 1, q + 1); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(V * 3), 3)); g.setAttribute('aF', new THREE.BufferAttribute(at, 4)); g.setAttribute('aD', new THREE.BufferAttribute(dm, 2)); g.setIndex(idx);
  const uniforms = { ...LIGHT_UNIFORMS, uSpineTex: U.uSpineTex, uAux: { value: aux }, uFin: { value: tex.fin }, uLeather: { value: tex.leather } };
  const fins = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...COMMON, uniforms, vertexShader: GLSL_RIDE + /* glsl */`
    attribute vec4 aF; attribute vec2 aD; varying vec3 vW, vN, vS; varying vec4 vF; uniform float uTime;
    vec3 node(float u0, int row){ float u = u0; float f = clamp(u,0.,1.)*${(FIN_NODES - 1).toFixed(1)}; int i = int(min(floor(f),${(FIN_NODES - 2).toFixed(1)})); float t = f-float(i); vec3 b = texelFetch(uAux,ivec2(i,row),0).xyz, c = texelFetch(uAux,ivec2(i+1,row),0).xyz, a = i==0?2.*b-c:texelFetch(uAux,ivec2(i-1,row),0).xyz, d = i==${FIN_NODES - 2}?2.*c-b:texelFetch(uAux,ivec2(i+2,row),0).xyz; vec3 q = .5*(2.*b+(c-a)*t+(2.*a-5.*b+4.*c-d)*t*t+(3.*b-a-3.*c+d)*t*t*t); return u0 < 0. ? q + (c-b)*u0*${(FIN_NODES - 1).toFixed(1)} : q; }
    float chord(float u, float kind){ if (kind < 3.5) return .20+.80*smoothstep(-.10,.26,u) - .55*smoothstep(.2,1.,u) - .45*pow(u,6.); return .34 + .66*smoothstep(0.,.35,u) - .50*smoothstep(.35,1.,u) - .5*pow(u,5.); }
    vec3 surf(float u, float v, float sd, out vec3 nr){ int r = 2+int(aF.z)*2; vec3 p = node(u,r), t = normalize(node(max(u,0.)+.02,r)-node(max(u,0.)-.0,r)), c = node(u,r+1); c = normalize(c-t*dot(c,t)); nr = cross(t,c); float C = chord(u,aF.z)*aD.x;
      float scal = 1. + v*(.045*sin(u*41.+aF.z)+.02*sin(u*97.)) , lead = -.24 + .018*sin(u*52.+aF.z*2.)*(1.-v)*smoothstep(.1,.4,u); float x = (v*scal + lead); 
      float th = C*(.115*sqrt(max(v,0.))*exp(-v*5.2)*2.0 + .0035)*(1.-.55*u) * (1.-smoothstep(.97,1.,v)*.9) * (1. + 1.9*smoothstep(.13,-.04,u)); 
      float fl = v*v*C*(.115*sin(uTime*1.15 - u*7.5 - v*2.2 + aF.z*1.7) + .045*sin(uTime*2.1 - u*17. + v*3. + aF.z)) * smoothstep(0.,.35,u) + .075*C*v*(1.-v)*sin(u*69.1); float cam = -.16*C*v*v;
      p -= t*v*sqrt(v)*46.*(aD.y/345.)*(1.-smoothstep(-.11,.16,u)); // the root fairs into the flank
      return p + c*x*C*mix(1.,1.12,u) + nr*(th*sd + fl + cam); }
    void main(){ vec3 n, q; float u = min(aF.x,.995), v = aF.y; vec3 p = surf(u,v,aF.w,n), b = surf(u-.005,v,aF.w,q); float e = v > .5 ? -.014 : .014; vec3 c = surf(u,v+e,aF.w,q), a = p, d = p; vN = normalize(cross(a-b, (c-d)*sign(e)))*aF.w; if (dot(vN, vN) < .5) vN = n*aF.w; vS = a-b; vW = p; vF = vec4(aF.xy, aD.x, floor(aD.y/110.+.5)); gl_Position = projectionMatrix*viewMatrix*vec4(p,1.); }`, fragmentShader: FRAG }));
  fins.frustumCulled = false;

  // Ribbon along the back, and a low keel under the tail.
  const S = 470, H = 7, at2 = [], ix = []; let q = 0;
  for (const [s0, s1, dir, count] of [[0.255, 0.997, 1, S], [0.70, 0.997, -1, 150]]) for (let i = 0; i <= count; i++) for (let j = 0; j <= H; j++, q++) { at2.push(s0 + (s1 - s0) * i / count, j / H, dir, (i / count)); if (i < count && j < H) ix.push(q, q + 1, q + H + 1, q + H + 1, q + 1, q + H + 2); }
  const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.BufferAttribute(new Float32Array(q * 3), 3)); g2.setAttribute('aF', new THREE.BufferAttribute(new Float32Array(at2), 4)); g2.setIndex(ix);
  const base = new Float32Array(q); // height of the back under each point
  const rib = new THREE.Mesh(g2, new THREE.ShaderMaterial({ ...COMMON, uniforms, vertexShader: GLSL_RIDE + /* glsl */`
    attribute vec4 aF; attribute float aBase; varying vec3 vW, vN, vS; varying vec4 vF; uniform float uTime;
    float tall(float s, float e, float dir){ float z = s*${L.toFixed(1)}; float h = dir > 0. ? 31.*smoothstep(0.,.22,e)*(1.-.35*smoothstep(.45,.95,s)) : 15.*smoothstep(0.,.4,e); return h*(.84+.12*sin(z*.041)+.08*sin(z*.113+1.)) ; }
    vec3 surf(float s, float v, out vec3 rt){ float z = s*${L.toFixed(1)}, h = tall(s,aF.w,aF.z); float spine = abs(fract(z*.366667/3.)-.5)*2.; h *= 1.-.16*v*(1.-spine); Ride r = ride(s, vec3(0., aF.z*(aBase-1.2), 0.)); vec4 b = shAux(s,1); rt = r.right;
      float ln = (b.z*1.15 + .20*sin(uTime*1.25 - s*46.)*smoothstep(.2,.6,s) + .07*sin(uTime*2.7 - s*131.))*v; vec3 up = r.up*aF.z; vec3 d = up*cos(ln) + r.right*sin(ln); return r.pos + d*h*v*(1.-.10*v) - r.tan*h*(.75*v*v + .12*v) + r.right*.5*sin(z*.768)*v; }
    void main(){ vec3 rt; float s = aF.x, v = aF.y; vec3 p = surf(s,v,rt), b = surf(s-.0009,v,rt); float e = v > .5 ? -.08 : .08; vec3 c = surf(s,v+e,rt), a = p, d = p; vN = normalize(cross(a-b,(c-d)*sign(e))); vS = a-b; vW = p; vF = vec4(s*${L.toFixed(1)}/180., v*.80+.20, 30., 1.); gl_Position = projectionMatrix*viewMatrix*vec4(p,1.); }`, fragmentShader: FRAG }));
  rib.frustumCulled = false; g2.setAttribute('aBase', new THREE.BufferAttribute(base, 1));
  rib.userData.fill = body => { const o = []; for (let i = 0; i < q; i++) { body.at(at2[i * 4], at2[i * 4 + 2] > 0 ? 0 : Math.PI, o); base[i] = Math.abs(o[1]); } };
  return [fins, rib];
}
