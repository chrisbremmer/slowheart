// The skin: how a resting point is carried by the spine, and how wet living hide answers light.
import * as THREE from 'three';
import { U, GLSL_SPINE, GLSL_NOISE, SPINE_N, BODY_LENGTH as L } from '../core/shared.js';
import { GLSL_LIGHT, LIGHT_UNIFORMS } from '../env/lighting.js';
import { AUX_H } from './motion.js';

const F = x => Number(x).toFixed(5);
// Everything on the body rides through this, so nothing can slide against the skin.
export const GLSL_RIDE = GLSL_SPINE + /* glsl */`
uniform highp sampler2D uAux;
vec4 shAux(float s, int row){ float f = clamp(s,0.,1.)*${F(SPINE_N - 1)}; int i = int(min(floor(f), ${F(SPINE_N - 2)})); float t = f-float(i);
  vec4 a = texelFetch(uAux, ivec2(max(i-1,0),row),0), b = texelFetch(uAux, ivec2(i,row),0), c = texelFetch(uAux, ivec2(i+1,row),0), d = texelFetch(uAux, ivec2(min(i+2,${SPINE_N - 1}),row),0);
  return .5*(2.*b+(c-a)*t+(2.*a-5.*b+4.*c-d)*t*t+(3.*b-a-3.*c+d)*t*t*t); }
struct Ride { vec3 pos, right, up, tan; float stretch, wet; };
Ride ride(float s, vec3 off){ SpineFrame f = shSpine(s); vec4 a = shAux(s,0), b = shAux(s,1); Ride r; float l = max(length(off.xy), 1e-3);
  float w = (.3 + .7*smoothstep(.35, -.75, off.y/l)) * min(1., l/30.); vec2 o = off.xy*f.scale + a.xy*w;
  r.pos = f.pos + f.right*o.x + f.up*o.y + f.tan*off.z; r.right = f.right; r.up = f.up; r.tan = f.tan;
  r.stretch = f.stretch*(1. - (b.x*o.y + b.y*o.x)); r.wet = a.w; return r; }
`;
export const GLSL_SHADE = GLSL_NOISE + GLSL_LIGHT + /* glsl */`
float dGGX(float nh, float a){ float a2 = a*a, d = nh*nh*(a2-1.)+1.; return a2/(3.14159*d*d); }
float vSm(float nv, float nl, float a){ float k = a*.5; return .25/((nv*(1.-k)+k)*(nl*(1.-k)+k)); }
vec3 envLight(vec3 r, float rough){ vec3 a = shAmbient(r); return mix(shSky(normalize(vec3(r.x, max(r.y, .015), r.z))), a, clamp(rough*1.5 + smoothstep(.05,-.25,r.y), 0., 1.)); }
// Two layers: dull skin underneath, a thin broken sheet of water on top.
vec3 wetSkin(vec3 alb, vec3 n, vec3 nw, vec3 ng, vec3 v, float cav, float rough, float film, float filmRough, float shadow, vec3 sss){
  float ndl = dot(n, uSunDir), nv = max(dot(n, v), .02), nvw = max(dot(nw, v), .02); vec3 sun = shSunColor()*shadow, h = normalize(uSunDir+v); float ng_l = smoothstep(-.12, .16, dot(ng, uSunDir));
  vec3 w = sss, dif = max((vec3(ndl)+w)/((1.+w)*(1.+w)), 0.)*mix(vec3(ng_l), vec3(1.), w*1.2); 
  vec3 amb = shAmbient(n)*cav*mix(vec3(1.), vec3(1.0,.92,.86), 1.-cav);
  vec3 c = alb*(sun*dif*mix(.45,1.,cav) + amb);
  float so = clamp(pow(nv+cav, 1.5) - 1. + cav, 0., 1.)*cav;
  float nl = max(ndl, 0.), nh = max(dot(n,h),0.), fr = pow(1.-max(dot(v,h),0.),5.);
  c += sun*nl*ng_l*dGGX(nh, rough*rough)*vSm(nv, nl, rough*rough)*(.022+.978*fr)*cav*(1.-film*.6);
  vec3 r = reflect(-v, n); c += envLight(r, rough)*(.030+.35*pow(1.-nv,5.))*so*(1.-film*.7);
  if (film > .004) { float nlw = max(dot(nw,uSunDir),0.), nhw = max(dot(nw,h),0.), a = filmRough*filmRough; c = c*(1.-.18*film) + film*sun*nlw*ng_l*min(dGGX(nhw, a)*vSm(nvw, nlw, a), 60.)*(.028+.972*fr);
    vec3 rw = reflect(-v, nw); rw = normalize(rw + ng*max(0., -dot(rw,ng))*1.6); c += film*envLight(rw, filmRough)*(.055+.88*pow(1.-nvw,mix(3.6,4.6,smoothstep(.12,.35,filmRough))))*so; }
  return c; }
`;

export const HIDE_VERT = GLSL_RIDE + /* glsl */`
attribute vec2 aST; attribute vec4 aLid; uniform vec2 uBlink; varying vec3 vW, vN, vQ, vM, vTan, vUp; varying vec4 vS; varying vec2 vAO;
void main(){ vec3 p = position; float b = aLid.w > 0. ? uBlink.x : uBlink.y; if (aLid.w != 0.) p += aLid.xyz*b; Ride r = ride(aST.x, p); vW = r.pos; vN = r.right*normal.x + r.up*normal.y + r.tan*normal.z; vQ = vec3(p.xy, aST.x*${F(L)}-p.z); vM = normal; vTan = r.tan; vUp = r.up; vS = vec4(aST, r.stretch, r.wet);
#ifdef LID
  vAO = vec2(uv);
#else
  vAO = vec2(1., 0.);
#endif
  gl_Position = projectionMatrix*viewMatrix*vec4(vW, 1.); }`;

export const HIDE_FRAG = GLSL_SHADE + /* glsl */`
uniform sampler2D uMapA, uMapB, uLeather, uFolds, uCrust; uniform float uBeat; varying vec3 vW, vN, vQ, vM, vTan, vUp; varying vec4 vS; varying vec2 vAO;
vec3 gT, gR, gU, gM; vec3 dQx, dQy;
// Two best of three flat projections, in resting space. Returns the texel and adds its slope to g as a world-space gradient.
vec4 lay(sampler2D t, float inv, float amt, float flip, inout vec3 g){
  vec3 m = abs(gM); bool xx = m.x > m.y, sk = m.z > max(m.x, m.y); vec4 a; vec4 b; vec3 w = pow(m, vec3(7.)); 
  // main side/top pair, or the nose
  vec2 u1 = sk ? vQ.xy : (xx ? vQ.zy : vQ.zx), x1 = sk ? dQx.xy : (xx ? dQx.zy : dQx.zx), y1 = sk ? dQy.xy : (xx ? dQy.zy : dQy.zx);
  bool two = sk ? m.x > m.y : (xx ? m.y > m.z : m.x > m.z); // second best plane
  vec2 u2, x2, y2; float w1, w2; vec3 a1, b1, a2, b2;
  if (sk) { w1 = w.z; a1 = gR; b1 = gU; } else if (xx) { w1 = w.x; a1 = -gT; b1 = gU; } else { w1 = w.y; a1 = -gT; b1 = gR; }
  if (sk) { if (two) { u2 = vQ.zy; x2 = dQx.zy; y2 = dQy.zy; w2 = w.x; a2 = -gT; b2 = gU; } else { u2 = vQ.zx; x2 = dQx.zx; y2 = dQy.zx; w2 = w.y; a2 = -gT; b2 = gR; } }
  else if (two) { if (xx) { u2 = vQ.zx; x2 = dQx.zx; y2 = dQy.zx; w2 = w.y; a2 = -gT; b2 = gR; } else { u2 = vQ.zy; x2 = dQx.zy; y2 = dQy.zy; w2 = w.x; a2 = -gT; b2 = gU; } }
  else { u2 = vQ.xy; x2 = dQx.xy; y2 = dQy.xy; w2 = w.z; a2 = gR; b2 = gU; }
  a = textureGrad(t, u1*inv + flip, x1*inv, y1*inv); b = textureGrad(t, u2*inv + flip + .37, x2*inv, y2*inv); w1 = max(w1-w2*.35, 0.); float s = w1+w2; w1 /= s; w2 /= s;
  vec2 da = (a.xy-.5)*2.*w1, db = (b.xy-.5)*2.*w2; g += amt*(a1*da.x + b1*da.y + a2*db.x + b2*db.y); return a*w1 + b*w2; }
void main(){
  vec3 ng = normalize(vN), v = normalize(uCamPos-vW); gT = normalize(vTan); gU = normalize(vUp); gR = cross(gT, gU); gM = normalize(vM); dQx = dFdx(vQ); dQy = dFdy(vQ);
  float s = vS.x, th = vS.y, px = max(length(dQx), length(dQy)), R = max(length(vQ.xy), 1.); vec2 uv = vec2(s, th*.15915494+.5), ux = vec2(dQx.z*${F(1 / L)}, dFdx(th)*.15915494), uy = vec2(dQy.z*${F(1 / L)}, dFdy(th)*.15915494);
  vec4 A = textureGrad(uMapA, uv, ux, uy), B = textureGrad(uMapB, uv, ux, uy); vec3 cir = normalize(gR*cos(th)-gU*sin(th));
  // Hide bunches where the body curls and pulls smooth where it stretches.
  float sq = clamp(1. - vS.z, -.22, .30), rg = smoothstep(.40,.78,B.w), bunch = clamp(1. + sq*6., .30, 2.3);
  vec3 g = vec3(0.), gw; vec2 sA = (A.xy-.5)*2.*(1.-.35*smoothstep(.08,.6,px)); g += -gT*sA.x + cir*sA.y; gw = g*.55;
  vec4 fo = textureGrad(uFolds, vec2(vQ.z/58., th*.7957747), vec2(dQx.z/58., dFdx(th)*.7957747), vec2(dQy.z/58., dFdy(th)*.7957747)); vec2 sF = (fo.xy-.5)*2.*(bunch-.25)*mix(.35,1.,rg)*.62; vec3 gf = -gT*sF.x + cir*sF.y*(46./R); g += gf; gw += gf*.35;
  // Fine wavy ridges lying side by side, as on a rorqual's back. They pull highlights out along the flank.
  float ru = 1./13.; vec2 rk = vec2(.6366198, 4.4563384); vec4 ri = textureGrad(uFolds, vec2(vQ.z*ru + th*rk.x, th*rk.y), vec2(dQx.z*ru + dFdx(th)*rk.x, dFdx(th)*rk.y), vec2(dQy.z*ru + dFdy(th)*rk.x, dFdy(th)*rk.y)); vec2 sR = (ri.xy-.5)*2.*mix(.42,.20,rg)*mix(1.,bunch,.6); vec3 gr = -gT*sR.x + cir*sR.y*(58./R)*.6; g += gr; gw += gr*.45;
  float smoothSkin = 1.-A.w*.5; vec3 gd = vec3(0.);
  vec4 d1 = lay(uLeather, 1./21., mix(.24,.70,rg), 0., gd), d2 = vec4(.5,.5,.85,.5); float near2 = 1.-smoothstep(.16,.30,px); if (near2 > 0.) d2 = mix(d2, lay(uLeather, 1./5.3, mix(.26,.60,rg)*near2, .21, gd), near2); gd *= smoothSkin*mix(1., bunch, .5); g += gd; gw += gd*.12;
  float cav = A.z*mix(1., d1.z, .40*rg)*mix(1., d2.z, .22), crustH = 0.;
  if (px < .02) { vec4 d3 = lay(uLeather, 1./1.45, .42*smoothstep(.02,.008,px), .43, g); cav *= mix(1., d3.z, .22); }
  float tuft = .5; if (B.x > .02) { vec3 gm = vec3(0.); vec4 m1 = lay(uCrust, 1./3.3, .9, .6, gm), m2 = lay(uLeather, 1./2.3, 1.1, .1, gm); float mk = smoothstep(.1,.6,B.x); g = mix(g, (g-gd*.8) + gm, mk); tuft = .5*m1.z + .5*m2.z; cav *= mix(1., .45+.65*m1.z, mk); }
  if (B.y > .02) { vec3 gc = vec3(0.); vec4 c1 = lay(uCrust, 1./11., 2.2, 0., gc), c2 = lay(uCrust, 1./3.7, 1.6, .3, gc); float ck = smoothstep(.25,.55,B.y); g += gc*ck; gw += gc*ck*.7; crustH = ck*(.4+.6*max(c1.z, c2.z)); cav *= mix(1., (.35+.65*c1.z)*mix(.35,1.,c1.w), ck); }
  cav *= vAO.x;
#ifdef LID
  float lip = smoothstep(.10,.03,vAO.y);
#else
  const float lip = 0.;
#endif
  vec3 n = normalize(ng - (g - ng*dot(g,ng)));
  // Which way water runs here: down the flank, or along the body when it stands on end.
  vec3 dn = vec3(0.,-1.,0.) - ng*(-ng.y); float fa = dot(dn,-gT), fc = dot(dn,cir);
  vec4 r1 = texture(uFolds, vec2(vQ.z/21., th*1.9098593 - uTime*.055*sign(fc))), r2 = texture(uFolds, vec2(th*2.8647890, vQ.z/92. - uTime*.050*sign(fa)));
  float wc = fc*fc, wa = fa*fa, run = (r1.z*wc + r2.z*wa)/(wc+wa+.02)*smoothstep(.02,.35,wc+wa), blot = mix(r1.w, r2.w, wa/(wc+wa+.02));
  // Water lies in sheets with sharp edges; between them the hide is only damp. Runnels cross both.
  float wet = vS.w, tide = blot*.75 + .25*fo.w + .16*(d1.w-.5) + .10*(cav-1.), cut = mix(.66, .40, wet), sheet = smoothstep(cut-.025-px*.12, cut+.025+px*.12, tide); sheet = max(max(sheet, smoothstep(.25,.6,run)*wet), lip);
  float growth = max(B.x*.92, B.y*.6), film = mix(mix(.22,.55,wet), 1., sheet)*(1.-growth)*mix(.5, 1., cav)*(1.-.62*smoothstep(.08,.6,px)), filmR = mix(.36, .115, sheet) + .27*smoothstep(.04, .55, px);
  gw = mix(gw*1.25, gw*.30, sheet)*(1.-.45*smoothstep(.08,.6,px)); vec3 nw = normalize(ng - (gw - ng*dot(gw,ng)) - cir*r1.z*.05*wc - gT*r2.z*.05*wa);
  // Colour. Slate blue, darker above, a little paler under the throat; old wounds heal pale.
  float at = abs(th), belly = smoothstep(1.7, 2.6, at); vec3 alb = mix(vec3(.0085,.0135,.0210), vec3(.0290,.0415,.0590), B.w*B.w*1.2); alb *= .75+.5*d1.w;
  // Throat and belly are piebald: pale ridges in torn patches over black.
  float pie = belly*smoothstep(.42,.56, B.w + .30*(d1.w-.5) + .18*(d2.w-.5) + .10*smoothstep(.02,.12,s) - .14*smoothstep(.3,.6,s)); alb = mix(alb, vec3(.150,.158,.160)*(.65+.6*d2.w), pie*mix(.15,1.,smoothstep(.55,.95,A.z)));
  alb = mix(alb, vec3(.255,.245,.235)*(.6+.7*d2.w), clamp(A.w*1.05-.04, 0., 1.)*.85); alb *= mix(.62, 1., cav); alb = mix(alb, vec3(.13,.128,.122)*(.6+.8*d2.w), smoothstep(.03,.22,B.y)*(1.-smoothstep(.3,.5,B.y))*.6);
  vec3 sss = vec3(.22,.10,.06); float rough = mix(.50, .40, A.w) + .16*(1.-d1.z) + .12*smoothstep(.05,1.2,px);
  if (B.x > .01) { float t = B.x; vec3 mo = mix(vec3(.010,.015,.006), vec3(.046,.054,.020), clamp(tuft*1.25-.2+.5*(B.w-.5)+.3*(d2.w-.5),0.,1.)); mo = mix(mo, vec3(.052,.044,.024), smoothstep(.55,.75,d1.w)*.45); alb = mix(alb, mo, t); rough = mix(rough, .92, t); }
  if (B.y > .01) { float ck = smoothstep(.25,.55,B.y); vec3 cr = mix(vec3(.050,.032,.021), vec3(.225,.155,.100), crustH)*(.65+.7*d2.w); alb = mix(alb, cr, ck*.95); rough = mix(rough, .78, ck); }
  vec3 glow = vec3(0.);
  if (B.z > .01) { float f = fract((vQ.z + at*26. + 3.*(d1.w-.5))/11.5), rb = smoothstep(.30,.12,abs(f-.5)-.0) ; rb = (1.-smoothstep(.11,.22,min(f,1.-f)))*smoothstep(.34,.60,d1.w+.35*(B.w-.35))*smoothstep(.45,.95,B.z); vec3 fl = mix(vec3(.0095,.0050,.0052), vec3(.0045,.0038,.0046), d1.w), bone = vec3(.085,.074,.060)*(.40+.7*d2.w)*mix(.5,1.,d1.z);
    alb = mix(alb, mix(fl, bone, rb), B.z); rough = mix(rough, .34, B.z*(1.-rb)); sss = mix(sss, vec3(.30,.10,.06), B.z); glow = vec3(1.,.20,.045)*uBeat*(1.-rb)*smoothstep(.55,1.,B.z)*pow(d1.w,2.5)*.8; cav *= mix(1., mix(.55,1.,rb), B.z); }
  float shadow = shCloudShadow(vW);
  vec3 c = wetSkin(alb, n, nw, ng, v, cav, rough, film, filmR, shadow, sss) + glow;
  gl_FragColor = vec4(shAtmosphere(c, vW), 1.);
}`;
export function hideUniforms(tex, aux) { return { ...LIGHT_UNIFORMS, uSpineTex: U.uSpineTex, uAux: { value: aux }, uMapA: { value: tex.a }, uMapB: { value: tex.b }, uLeather: { value: tex.leather }, uFolds: { value: tex.folds }, uCrust: { value: tex.crust }, uBeat: { value: 0.3 }, uBlink: { value: new THREE.Vector2() } }; }
