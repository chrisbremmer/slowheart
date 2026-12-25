// Everything the glider is painted with. Materials output linear HDR radiance under the shared light model.
import { GLSL_NOISE } from '../core/shared.js';
import { GLSL_LIGHT } from '../env/lighting.js';

// How the craft moves, shared by the drawn, wire and shadow passes. All in glider space.
export const GLSL_RIG = /* glsl */`
uniform vec4 uWing;   // tip rise left, tip rise right, warp left, warp right
uniform vec4 uTail;   // pitch, twist, yaw, fin bend
uniform vec4 uBody;   // lean -1..1, pull -1..1, head turn, head nod
uniform vec4 uAir;    // billow, flutter, phase, breath
uniform vec4 uTip;    // how far the outer wings trail behind the inner ones, left and right; -, -
vec3 gRot(vec3 v, vec3 a, float t) { float c = cos(t), s = sin(t); return v * c + cross(a, v) * s + a * dot(a, v) * (1.0 - c); }
void gRig(inout vec3 p, inout vec3 n, float g) {
  if (g < 0.5) return;
  if (g < 1.5) {
    float s = clamp((abs(p.x) - 0.40) / 4.8, 0.0, 1.1), sd = sign(p.x), up = p.x < 0.0 ? uWing.x : uWing.y, wp = (p.x < 0.0 ? uWing.z : uWing.w) * s * s * (1.6 - 0.6 * s);
    float zc = mix(-0.75, 0.15, s * s), back = p.z - zc, sweep = up * 0.05 * s * back;
    float slope = up * (0.7 + 1.95 * s * s * 0.35) * s / 2.4;
    float late = (p.x < 0.0 ? uTip.x : uTip.y) * s * s; slope += late * s * 0.8;
    p.y += up * s * s * (0.7 + 0.3 * s) + late * s * s + wp * back - sweep; p.x -= sd * slope * slope * 0.35 * s;
    n = normalize(n + vec3(-sd * slope * n.y, sd * slope * n.x, -wp * n.y + 0.0) + vec3(0.0, wp * n.z, 0.0));
  } else if (g < 2.5) {
    vec3 h = vec3(0.0, 0.13, 2.46), q = p - h; float k = smoothstep(0.0, 1.2, length(q));
    vec3 ax = vec3(1.0, 0.0, 0.0), az = vec3(0.0, 0.0, 1.0); float pt = uTail.x * (0.7 + 0.5 * k), tw = uTail.y * (0.6 + 0.6 * k);
    q = gRot(gRot(q, ax, pt), az, tw); n = gRot(gRot(n, ax, pt), az, tw); p = h + q;
  } else if (g < 3.5) {
    float sh = smoothstep(0.75, -0.55, p.z), hd = smoothstep(-0.74, -0.86, p.z) * smoothstep(0.10, 0.20, p.y) * smoothstep(0.19, 0.13, abs(p.x)), grip = smoothstep(-0.95, -1.17, p.z) * smoothstep(0.15, 0.02, p.y);
    float legs = smoothstep(0.0, 0.75, p.z), tw = uBody.x * -0.30 * sh; vec3 q = p;
    float mv = sh * (1.0 - grip);
    q.x += uBody.x * (0.13 * mv + 0.07 * (1.0 - legs) - 0.09 * legs); q.z += uBody.y * 0.045 * mv; q.y += (abs(uBody.y) * 0.012 + uBody.y * 0.035) * mv + uAir.w * 0.004 * mv;
    vec3 az = vec3(0.0, 0.0, 1.0); q = mix(q, vec3(0.0, 0.10, 0.0) + gRot(q - vec3(0.0, 0.10, 0.0), az, tw), 1.0 - grip); n = gRot(n, az, tw * (1.0 - grip));
    q.x += sin(uAir.z * 0.31) * 0.006 * legs;
    vec3 nk = vec3(uBody.x * 0.10, 0.21, -0.82); float a = uBody.z * hd, b = uBody.w * hd; q = nk + gRot(gRot(q - nk, vec3(0.0, 1.0, 0.0), a), vec3(1.0, 0.0, 0.0), b); n = gRot(gRot(n, vec3(0.0, 1.0, 0.0), a), vec3(1.0, 0.0, 0.0), b);
    p = q;
  } else { p.y += uBody.x * p.x * 0.10 ; p.z += uBody.y * 0.0; }
}
// Cloth between two ribs: pushed up by lift, shivering toward the free edge.
float gCloth(float a, float v, float w, float seed) {
  float s = sin(3.14159265 * a), arch = s * (0.75 + 0.25 * s), k = max(v, 0.0);
  float bil = uAir.x * w * 0.052 * (0.60 + 0.95 * fract(seed * 7.77)) * arch * pow(k, 0.45) * (1.0 - 0.55 * k);
  float ph = uAir.z + seed * 40.0, fl = sin(ph - k * 7.0 + a * 2.0) * 0.6 + sin(ph * 1.73 - k * 12.0 - a * 3.0 + 1.0) * 0.4;
  return bil + uAir.y * w * 0.070 * s * fl * k * k * k;
}
void gClothMove(inout vec3 p, inout vec3 n, vec3 along, vec4 fab, vec4 bay) {
  float e = 0.02, w = max(bay.z, 0.02), h = gCloth(fab.x, fab.y, w, bay.x), ha = gCloth(fab.x + e, fab.y, w, bay.x), hv = gCloth(fab.x, fab.y + e, w, bay.x);
  vec3 across = cross(along, n) * (p.x < 0.0 && bay.w < 1.5 ? -1.0 : 1.0); if (bay.w < 0.5) across = -along.zxy;
  float flat_ = smoothstep(0.02, 0.10, w); p += n * h; n = normalize(n - across * (ha - h) / (e * w) * flat_ - along * (hv - h) / (e * 2.2));
}
`;
export const SHADOW_VERT = GLSL_RIG + /* glsl */`
#ifdef CLOTH
attribute vec3 aAlong; attribute vec4 aFab, aBay;
#else
attribute vec4 aInfo;
#endif
void main() { vec3 p = position, n = normal;
#ifdef CLOTH
  gClothMove(p, n, aAlong, aFab, aBay); gRig(p, n, aBay.w);
#else
  gRig(p, n, aInfo.y);
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`;
export const SHADOW_FRAG = 'void main(){ gl_FragColor = vec4(1.0); }';

const SHADE = /* glsl */`
uniform highp sampler2DShadow tShade; uniform float uShadeR; uniform vec4 uWet; // shadow depth range in metres; wet amount
float gShade(vec3 sc, float bias, float blur) {
  vec2 px = blur / vec2(textureSize(tShade, 0)); float z = sc.z - bias / uShadeR, r = 0.0;
  r += texture(tShade, vec3(sc.xy, z)) * 2.0;
  r += texture(tShade, vec3(sc.xy + px * vec2(1.0, 0.35), z)) + texture(tShade, vec3(sc.xy + px * vec2(-0.35, 1.0), z));
  r += texture(tShade, vec3(sc.xy + px * vec2(-1.0, -0.35), z)) + texture(tShade, vec3(sc.xy + px * vec2(0.35, -1.0), z));
  if (blur > 2.4) { px *= 0.5; r += texture(tShade, vec3(sc.xy + px * vec2(0.7, 0.7), z)) + texture(tShade, vec3(sc.xy + px * vec2(-0.7, 0.7), z)) + texture(tShade, vec3(sc.xy + px * vec2(-0.7, -0.7), z)) + texture(tShade, vec3(sc.xy + px * vec2(0.7, -0.7), z)); return r / 10.0; } // a wide blur needs an inner ring
  return r / 6.0;
}
// How many texels of the shadow map one pixel of the picture covers here. Shadows finer than a pixel are then averaged, where they would flash on and off.
float gFoot(vec3 sc, float least) { vec2 f = fwidth(sc.xy) * vec2(textureSize(tShade, 0)); return clamp(0.55 * max(f.x, f.y), least, 5.0); }
float gGGX(vec3 n, vec3 v, vec3 l, float r) {
  vec3 h = normalize(v + l); float a = r * r, a2 = a * a, nh = max(dot(n, h), 0.0), nv = max(dot(n, v), 1e-3), nl = max(dot(n, l), 0.0), d = nh * nh * (a2 - 1.0) + 1.0;
  return min(nl * a2 / (d * d) * 0.5 / max(mix(2.0 * nl * nv, nl + nv, a), 1e-3), 400.0);
}
vec2 gEnvAB(float nv, float r) { vec4 q = r * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04); float a = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y; return vec2(-1.04, 1.04) * a + q.zw; }
float gRough(vec3 n, float r) { vec3 a = dFdx(n), b = dFdy(n); return sqrt(sqrt(clamp(r * r * r * r + min(0.5 * (dot(a, a) + dot(b, b)), 0.25), 0.0, 1.0))); }
// Sky seen in a surface of this roughness, bent toward the diffuse light as it gets duller.
vec3 gSky(vec3 n, vec3 v, float r) { vec3 d = reflect(-v, n); return mix(shSky(normalize(mix(d, n, r * r * 0.7))), shAmbient(d), smoothstep(0.35, 0.95, r)); }
`;
const HEAD = GLSL_NOISE + GLSL_LIGHT + SHADE;

export const BODY_VERT = GLSL_RIG + /* glsl */`
attribute vec4 aInfo; uniform mat4 uShadeM; varying vec3 vW, vP, vCol; centroid varying vec3 vN, vSC; varying vec2 vT; varying vec4 vI, vProp; flat varying int vMat;
void main() {
  vec3 p = position, n = normal; gRig(p, n, aInfo.y); int m = int(aInfo.x + 0.5); vMat = m;
  // albedo, then roughness, metal, coat
  vec3 c = vec3(0.400, 0.262, 0.130); vec4 q = vec4(0.55, 0.0, 1.0, 0.0);
  if (m == 1) { c = vec3(0.80, 0.56, 0.23); q = vec4(0.30, 1.0, 0.0, 0.0); } else if (m == 2) { c = vec3(0.170, 0.088, 0.045); q = vec4(0.60, 0.0, 0.0, 0.0); }
  else if (m == 3) { c = vec3(0.150, 0.072, 0.033); q = vec4(0.60, 0.0, 0.0, 0.0); } else if (m == 4) { c = vec3(0.56, 0.44, 0.30); q = vec4(0.95, 0.0, 0.0, 1.0); }
  else if (m == 5) { c = vec3(0.400, 0.335, 0.225); q = vec4(0.92, 0.0, 0.0, 0.6); } else if (m == 6) { c = vec3(0.34, 0.25, 0.145); q = vec4(0.88, 0.0, 0.0, 0.3); }
  else if (m == 7) { c = vec3(0.42, 0.22, 0.145); q = vec4(0.5, 0.0, 0.0, 0.0); } else if (m == 8) { c = vec3(0.015, 0.02, 0.022); q = vec4(0.06, 0.0, 1.0, 0.0); }
  else if (m == 9) { c = vec3(0.35, 0.34, 0.33); q = vec4(0.42, 1.0, 0.0, 0.0); } else if (m == 10) { c = vec3(0.370, 0.350, 0.290); q = vec4(0.96, 0.0, 0.0, 0.8); } else if (m == 11) { c = vec3(0.190, 0.024, 0.015); q = vec4(0.95, 0.0, 0.0, 0.8); }
  else if (m == 12) { c = vec3(0.315, 0.172, 0.082); q = vec4(0.55, 0.0, 0.0, 0.0); } else if (m == 13) { c = vec3(0.066, 0.041, 0.027); q = vec4(0.60, 0.0, 0.0, 0.0); }
  vCol = c; vProp = q; vI = aInfo; vT = uv; vP = position; vSC = (uShadeM * vec4(p, 1.0)).xyz;
  vW = (modelMatrix * vec4(p, 1.0)).xyz; vN = mat3(modelMatrix) * n; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
export const BODY_FRAG = HEAD + /* glsl */`
varying vec3 vW, vP, vCol; centroid varying vec3 vN, vSC; varying vec2 vT; varying vec4 vI, vProp; flat varying int vMat; uniform mat3 uRot; // centroid: the figure's triangles are smaller than a pixel from the chase camera, and a normal or a shadow place stretched out to the pixel's middle belongs to another part of him
void main() {
  vec3 n = normalize(vN), v = normalize(uCamPos - vW), alb = vCol, bump = vec3(0.0); float px = length(fwidth(vP)), rough = vProp.x, metal = vProp.y, coat = vProp.z, fuzz = vProp.w, ao = vI.z, sd = vI.w, wet = uWet.x;
  float fine = 1.0 - smoothstep(0.002, 0.012, px), mid = 1.0 - smoothstep(0.010, 0.05, px), worn_ = 1.0 - smoothstep(0.007, 0.016, px); bool near_ = worn_ > 0.0; // wear of small parts: from the chase camera it could only flicker
  float far_ = smoothstep(0.012, 0.030, px); // from the chase camera a pixel is three centimetres and more: grain finer than that is left out of the normal, where it could only flash
  if (vMat == 0 && mid <= 0.0) { alb *= 0.80 + 0.45 * fract(sd * 7.31); coat *= 0.85; } // from afar only the tone of each stave is left
  else if (vMat == 0) { // varnished ash: long grain, darker pores, varnish worn through on the edges and gone grey
    vec2 g = vec2(vT.x * 1.7 + sd * 31.0, vT.y * 60.0 + sd * 17.0); float w = shNoise(vec2(g.x * 2.0, g.y * 0.35)), figure = shNoise(vec2(vT.x * 5.0 + sd * 70.0, vT.y * 26.0)), ring = 0.5 + 0.5 * sin(g.y * 1.5 + w * 9.0 + sd * 60.0), pore = smoothstep(0.62, 0.9, shNoise(vec2(vT.x * 14.0, vT.y * 520.0)));
    alb *= mix(vec3(0.74, 0.67, 0.58), vec3(1.22, 1.20, 1.14), ring * 0.75 + 0.25 * w) * (0.80 + 0.45 * fract(sd * 7.31)); alb *= 0.62 + 0.72 * figure; alb *= 1.0 - 0.38 * pore * fine;
    float worn = smoothstep(0.48, 0.72, shFbm(vec2(vT.x * 3.1 + sd * 90.0, vT.y * 22.0)) + 0.10 * shNoise(vec2(vT.x * 90.0, vT.y * 300.0)) * fine);
    alb = mix(alb, vec3(0.30, 0.240, 0.170) * (0.6 + 0.6 * figure), worn * 0.75); coat *= 1.0 - 0.85 * worn; rough = mix(0.5, 0.8, worn);
    bump += vec3(0.0, 1.0, 0.0) * (pore * 0.10 + (ring - 0.5) * 0.06) * fine;
  } else if (vMat == 1 || vMat == 9) { // brass: rubbed bright on edges, brown skin in between, green in the corners
    float t = near_ ? mix(0.45, shFbm(vP * 26.0 + sd * 40.0), worn_) : 0.45, f = near_ ? shNoise(vP * 210.0) : 0.5; float tar = smoothstep(0.36, 0.62, t + 0.16 * f), ver = near_ ? smoothstep(0.64, 0.74, shFbm(vP * 44.0 + 9.0)) * 0.7 * worn_ : 0.0;
    alb = mix(alb, vec3(0.34, 0.185, 0.075), tar * 0.72); rough = mix(0.24, 0.50, tar); metal = mix(1.0, 0.72, tar); alb = mix(alb, vec3(0.10, 0.22, 0.17), ver * 0.8); metal *= 1.0 - ver; rough = mix(rough, 0.9, ver);
    float sc = shNoise(vec2(dot(vP, vec3(40.0, 13.0, 8.0)), dot(vP, vec3(300.0, 700.0, 500.0)))); rough += (sc - 0.5) * 0.12 * fine;
  } else if (vMat == 2 || vMat == 3 || vMat >= 12) { // leather: creases gone pale, grain, rubbed shine
    float g = 0.30 + 0.40 * shNoise(vP * 6.0 + sd * 9.0), p = 0.5, c = 0.5; if (near_) { g = mix(g, shFbm(vP * 17.0 + sd * 9.0), worn_); p = shNoise(vP * 340.0); c = mix(0.5, shNoise(vP * vec3(70.0, 70.0, 95.0)), worn_); } alb *= 0.70 + 0.65 * g; float rub = smoothstep(0.50, 0.85, g + 0.10 * c); alb = mix(alb, alb * 1.7 + 0.014, rub * 0.7); wet *= 0.35; rough += 0.14 * (c - 0.5) - 0.06 * rub; alb *= 1.0 - 0.25 * p * fine; bump += (vec3(p, shNoise(vP.yzx * 340.0), 0.5) - 0.5) * 0.25 * fine + (vec3(c, shNoise(vP.zxy * 80.0), 0.5) - 0.5) * 0.22 * mid;
  } else if (vMat == 4) { float a = near_ ? mix(0.5, shNoise(vP * 120.0), worn_) : 0.5, b = near_ ? mix(0.5, shNoise(vP * 260.0), worn_) : 0.5; alb *= 0.62 + 0.55 * a + 0.2 * b; bump += (vec3(a, b, shNoise(vP.yzx * 150.0)) - 0.5) * 0.9 * mid; ao *= 0.75 + 0.35 * a; }
  else if (vMat == 5 || vMat == 10 || vMat == 11) { // wool cloth
    float tw = sin((vP.x + vP.z) * 900.0) * fine; alb *= 0.88 + 0.12 * tw + 0.30 * ((near_ ? shFbm(vP * 9.0) : shNoise(vP * 6.0)) - 0.5); if (vMat == 10) { float st = clamp((0.010 - abs(abs(vP.x) - 0.165)) / px + 0.5, 0.0, 1.0) * min(1.0, 0.020 / px) + clamp((0.0045 - abs(abs(vP.x) - 0.148)) / px + 0.5, 0.0, 1.0) * min(1.0, 0.009 / px); alb = mix(alb, vec3(0.060, 0.105, 0.125), st * 0.85); } bump += (vec3(shNoise(vP * 60.0), shNoise(vP.yzx * 60.0), shNoise(vP.zxy * 60.0)) - 0.5) * 0.25 * mid;
  } else if (vMat == 6 && near_) { alb *= 0.75 + 0.5 * mix(0.5, shNoise(vT * vec2(300.0, 100.0)), worn_); }
  rough = mix(rough, max(rough, 0.5), smoothstep(0.008, 0.02, px)); n = normalize(n + uRot * bump * (1.0 - far_)); float nv = clamp(dot(n, v), 0.0, 1.0); if (nv < 0.02) { n = normalize(n + v * (0.02 - nv)); nv = 0.02; }
  float nl = dot(n, uSunDir), sh = gShade(vSC, 0.004 + 0.006 * (1.0 - max(nl, 0.0)), gFoot(vSC, 1.6));
  vec3 open_ = shSunColor() * shCloudShadow(vW), sun = open_ * sh; wet *= 0.6 + 0.4 * n.y;
  alb *= mix(1.0, 0.72, wet * (1.0 - metal)); rough = mix(rough, rough * 0.6, wet); rough = gRough(n, clamp(rough, 0.05, 1.0));
  vec3 f0 = mix(vec3(0.04), alb, metal), dif = alb * (1.0 - metal), L = vec3(0.0);
  float wrap = fuzz * 0.25; L += dif * sun * max((nl + wrap) / (1.0 + wrap), 0.0); L += dif * shAmbient(n) * ao; L += dif * alb * sun * 0.10 * ao; L += dif * open_ * (1.0 - sh) * vec3(0.105, 0.070, 0.034) * ao; // what filters down through the canvas
  vec2 ab = gEnvAB(nv, rough); float so = clamp(pow(nv + ao, exp2(-16.0 * rough - 1.0)) - 1.0 + ao, 0.0, 1.0);
  L += gSky(n, v, rough) * (f0 * ab.x + ab.y * (1.0 - 0.6 * fuzz)) * so; vec3 hv = normalize(v + uSunDir); float fz = pow(1.0 - clamp(dot(v, hv), 0.0, 1.0), 5.0); L += sun * (f0 + max(vec3(1.0 - rough) - f0, 0.0) * fz) * gGGX(n, v, uSunDir, max(rough, 0.09)) * (1.0 - fuzz * 0.7);
  // The pilot's clothes: low sun creeping round sleeves, shoulders and legs. Wider from afar, where the bright edge itself is thinner than a pixel; it is what tells the figure from the cloud.
  if (vMat > 1 && vMat != 6 && vMat != 8 && vMat != 9) L += (dif * 0.35 + vec3(0.115, 0.095, 0.070)) * open_ * (0.25 + 0.75 * sh) * pow(1.0 - nv, mix(4.0, 1.5, smoothstep(0.008, 0.030, px))) * smoothstep(-0.35, 0.5, nl) * 1.1;
  L += fuzz * dif * (sun * max(nl * 0.5 + 0.5, 0.0) * 0.8 + shAmbient(n) * ao) * pow(1.0 - nv, 3.0) * 1.6;
  if (coat > 0.01) { float cr = gRough(n, mix(0.30, 0.22, wet)), F = 0.04 + 0.96 * pow(1.0 - nv, 5.0); L = L * (1.0 - coat * F) + coat * (gSky(n, v, cr) * F * so + sun * 0.045 * gGGX(n, v, uSunDir, max(cr, 0.12)) * (1.0 + 8.0 * F)); }
  gl_FragColor = vec4(shAtmosphere(max(L, 0.0), vW), 1.0);
}`;

export const CLOTH_VERT = GLSL_RIG + /* glsl */`
attribute vec3 aAlong; attribute vec4 aFab, aBay; attribute vec2 aGrain; uniform mat4 uShadeM; varying vec3 vW, vN, vP, vSC, vAl; varying vec4 vF, vB; flat varying vec2 vG;
void main() {
  vec3 p = position, n = normal; gClothMove(p, n, aAlong, aFab, aBay); gRig(p, n, aBay.w);
  vF = aFab; vB = aBay; vG = aGrain; vP = position; vAl = mat3(modelMatrix) * aAlong; vSC = (uShadeM * vec4(p, 1.0)).xyz;
  vW = (modelMatrix * vec4(p, 1.0)).xyz; vN = mat3(modelMatrix) * n; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
export const CLOTH_FRAG = HEAD + /* glsl */`
varying vec3 vW, vN, vP, vSC, vAl; varying vec4 vF, vB; flat varying vec2 vG; uniform vec4 uPatch[8]; uniform vec4 uPatchB[8]; // x, z, half w, half h; turn, tone, -, -
// Old folds: a cell may hold one short, nearly straight crease, sharp on top, dying away to its flanks and ends. Gives the slope and how far it is rubbed.
vec3 folds(vec2 p, float px) {
  vec2 i = floor(p), o = vec2(0.0); float rub = 0.0;
  for (int b = -1; b <= 1; b++) for (int a = -1; a <= 1; a++) {
    vec2 g = i + vec2(a, b); float h = shHash(g); vec4 r = fract(h * vec4(57.31, 191.7, 613.3, 1.0)); vec2 c = p - g - r.xy; float an = (r.z - 0.5) * 2.6, s = sin(an), k = cos(an), t = c.x * s + c.y * k, d = c.x * k - c.y * s + (h - 0.5) * 0.22 * t * t;
    float e = (1.0 - smoothstep(0.25, 1.0, abs(t) / (0.40 + 0.75 * h))) * smoothstep(0.35, 0.60, 0.5 * (r.x + h)); o += vec2(k, -s) * clamp(d / px, -1.0, 1.0) * exp(-abs(d) / 0.085) * e; rub = max(rub, e * exp(-abs(d) / max(0.012, px))); }
  return vec3(o, rub);
}
float soft_(vec2 p) { return shNoise(p) * 0.56 + shNoise(mat2(1.63, 1.21, -1.21, 1.63) * p + 5.2) * 0.29 + shNoise(mat2(0.9, 4.0, -4.0, 0.9) * p + 1.7) * 0.15; }
float line(float d, float w, float px) { return clamp((w - abs(d)) / max(px, 1e-4) + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / max(px, 1e-4)); }
float dashes(float s, float pitch, float px) { float f = abs(fract(s / pitch) - 0.5) * 2.0; return mix(smoothstep(0.30, 0.45, f), 0.62, smoothstep(0.12, 0.35, px / pitch)); }
void main() {
  bool under = !gl_FrontFacing; vec3 n = normalize(vN), v = normalize(uCamPos - vW), al = normalize(vAl); if (under) n = -n; vec3 ac = normalize(cross(al, n));
  float px = length(fwidth(vP)) * 0.7, rib = vF.z, edge = vF.w, along = vF.y * (edge / max(1.0 - min(vF.y, 0.999), 1e-3)), sd = vB.x; vec2 q = bay_(vP, vB.w);
  float fine = 1.0 - smoothstep(0.002, 0.010, px), mid = 1.0 - smoothstep(0.010, 0.05, px);
  // Cloths: every bay is pieced from two or three lengths, each its own batch of dye and wax.
  float cut = 0.34 + 0.30 * fract(sd * 9.7), cut2 = cut + 0.30, chord = edge + along, s1 = (vF.y - cut) * chord, s2 = (vF.y - cut2) * chord; vec3 of_ = vec3(1.0, 0.0, 0.0); of_ = mix(of_, vec3(0.0, 1.0, 0.0), clamp(s1 / px + 0.5, 0.0, 1.0)); of_ = mix(of_, vec3(0.0, 0.0, 1.0), clamp(s2 / px + 0.5, 0.0, 1.0)); // how much of the pixel lies on each
  float tone = dot(of_, fract(sd * 13.7 + vec3(0.0, 0.381, 0.762))), fresh = dot(of_, step(0.93, fract(sd * 5.77 + vec3(0.0, 0.713, 1.426))));
  // The red was dipped on from the tips: it wicked toward the root in tongues, straight through the seams, and the sun has had it since. A few lengths are newer than the rest.
  float wet_ = 4.0 * vB.y * (1.0 - vB.y), wick = shNoise(q * vec2(0.9, 2.7) + 3.7) - 0.5, dye = clamp(vB.y + wet_ * (wick * 0.70 + (tone - 0.5) * 0.08), 0.0, 1.0) * (1.0 - 0.6 * fresh), dried = (1.0 - smoothstep(0.0, 0.10, abs(dye - 0.22))) * wet_;
  float a1 = soft_(q * 2.3 + sd * 3.0), a2 = soft_(q * 8.0 + 4.0), sunned = smoothstep(0.52, 0.76, a1); // where the wax has gone, the sun has bleached
  // Barked linen, as fishermen boiled their sails in oak bark: darker and redder than any sunlit cloud, so the wing stands out against all of them.
  vec3 linen = mix(vec3(0.270, 0.128, 0.058), vec3(0.370, 0.190, 0.090), tone), tan_ = mix(vec3(0.200, 0.052, 0.027), vec3(0.255, 0.075, 0.038), tone), alb = mix(mix(linen, tan_, dye) * (1.0 - 0.16 * dried), vec3(0.420, 0.235, 0.125), sunned * 0.24 + fresh * 0.35);
  vec3 tr = mix(mix(vec3(0.36, 0.170, 0.074), vec3(0.41, 0.088, 0.034), dye), vec3(0.42, 0.200, 0.092), sunned * 0.25 + fresh * 0.30) * (0.92 + 0.16 * tone); float layers = 0.0, raise = 0.0, thread = 0.0;
  float seam = min(abs(s1), abs(s2)), sg = abs(s1) < abs(s2) ? s1 : s2;
  float felled = line(sg, 0.011, px); layers += felled; thread = max(thread, line(abs(sg) - 0.007, 0.0011, px) * dashes(vF.x * vB.z, 0.011, px));
  // Pinked tape over every rib, sewn down each side, and laced through to the wood.
  float tape = line(rib, 0.021 + 0.0022 * (abs(fract(along * 90.0) - 0.5) * 4.0 - 1.0) * fine, px); layers += tape; thread = max(thread, line(rib - 0.0145, 0.0012, px) * dashes(along, 0.012, px));
  float knot = line(rib, 0.009, px) * mix(smoothstep(0.86, 0.94, abs(fract(along / 0.085) - 0.5) * 2.0), 0.10, smoothstep(0.05, 0.16, px / 0.085)); raise += knot;
  // Hem with a cord in it.
  float hem = line(edge, 0.034, px), cord = smoothstep(0.010, 0.002, abs(edge - 0.006)); layers += hem * 1.3; thread = max(thread, line(edge - 0.030, 0.0012, px) * dashes(vF.x * vB.z, 0.012, px)); raise += cord;
  // Patches: different cloth, turned a little, whip-stitched round the rim.
  for (int i = 0; i < 8 && vB.w == 1.0; i++) { vec4 a = uPatch[i], b = uPatchB[i]; vec2 d = vP.xz - a.xy; if (dot(d, d) > 0.2) continue; float c = cos(b.x), s = sin(b.x); d = mat2(c, -s, s, c) * d + (vec2(shNoise(d * 40.0 + b.x), shNoise(d * 40.0 + 7.0)) - 0.5) * 0.006; vec2 e = a.zw - abs(d); float m = min(e.x, e.y), in_ = clamp(m / px + 0.5, 0.0, 1.0); if (in_ <= 0.0) continue;
    alb = mix(alb, mix(vec3(0.42, 0.30, 0.18), vec3(0.22, 0.10, 0.05), b.y) * (0.9 + 0.2 * b.y), in_ * 0.92); layers += in_; float along2 = e.x < e.y ? d.y : d.x; thread = max(thread, clamp((0.013 - m) / px + 0.5, 0.0, 1.0) * in_ * dashes(along2, 0.017, px)); }
  // Life: wax rubbed thin, water marks with a hard rim, soot and hand marks, streaks blown back from the front edge.
  float str = px < 0.055 ? soft_(vec2(q.x * 11.0, q.y * 1.1)) : 0.5; float tide = smoothstep(0.03, 0.0, abs(a1 - 0.52)) * smoothstep(0.35, 0.65, a1 * 0.4 + a2 * 0.6);
  alb *= 0.54 + 0.66 * a1 + 0.26 * a2; alb *= 1.0 - 0.22 * smoothstep(0.5, 0.75, str) * (0.4 + 0.6 * vF.y); alb *= 1.0 - 0.07 * tide; float grime = exp(-max(rib - 0.02, 0.0) * 34.0) * 0.20 + exp(-max(edge, 0.0) * 13.0) * 0.55 + 0.22 * exp(-max(along, 0.0) * 9.0); alb *= 1.0 - grime * (0.5 + a2); alb = mix(alb, alb * vec3(0.82, 0.88, 0.95) + 0.02, smoothstep(0.35, 0.85, a2) * 0.35);
  // Bracing threads: waxed cord stitched into the cloth, running out from every rib toward the hem and forking on the way, as the veins run out from the fingers of a bat's wing. Against the light they are dark. Their width is spread over the pixel, so from the chase camera they are faint lines and never flash.
  float bw = max(vB.z, 0.05), hb = rib / (0.5 * bw), vs = 0.30 + 0.16 * fract(sd * 3.3), into = smoothstep(0.04, 0.22, along);
  float v1 = abs(fract((along - rib * (1.25 + 0.9 * rib / bw)) / vs + (a1 - 0.5) * 0.6 + sd * 7.0 + (vF.x < 0.5 ? 0.0 : 0.37)) - 0.5) * vs, v2 = abs(fract((along - rib * 0.55) / vs + (a2 - 0.5) * 0.5 + sd * 3.0) - 0.5) * vs;
  float vein = max(line(v1 * 0.62, 0.0080, px) * smoothstep(0.012, 0.05, rib) * (1.0 - smoothstep(0.75, 1.0, hb)), 0.5 * line(v2 * 0.85, 0.0050, px) * smoothstep(0.06, 0.12, rib) * (1.0 - smoothstep(0.45, 0.85, hb))) * into;
  layers += 1.05 * vein; alb *= 1.0 - 0.24 * vein;
  // Dope laid on with a brush: thick here, thin there. The thin places are paler and let more light through.
  float mo = smoothstep(0.36, 0.64, a1 * 0.65 + a2 * 0.35); alb *= 0.95 + 0.10 * mo; tr *= 0.90 + 0.20 * mo;
  tr *= 0.60 + 0.55 * a1 + 0.25 * a2; vec2 warp = vec2(q.x * vG.y - q.y * vG.x, dot(q, vG)) + sd * 9.0; float weave = sin(warp.x * 2600.0) * sin(warp.y * 2600.0) * (1.0 - smoothstep(0.0004, 0.0012, px)); // the yarn runs dead straight, whatever the hem does alb *= 1.0 + 0.10 * weave;
  vec3 yarn = mix(vec3(0.60, 0.44, 0.27), vec3(0.50, 0.30, 0.17), dye); alb = mix(alb, yarn, thread * 0.40 * (0.35 + 0.65 * mid)); alb = mix(alb, vec3(0.20, 0.13, 0.07), knot * 0.7);
  // Tension: creases run from the lacing and fan out of the corners, plus slack puckers beside every seam.
  float across = vF.x * vB.z, w = max(vB.z, 0.05); vec2 hd = vec2(0.0);
  // What the chase camera can still see: broad folds, fanned out from the wrist and the root where the cloth is hauled tight.
  vec2 fan = vB.w == 1.0 ? vec2(abs(vP.x) - 2.70, vP.z + 1.42) : vec2(q.x, q.y + 2.0); float ray = atan(fan.x, fan.y + 0.35) * 9.0, far_ = length(fan); vec2 broad = vec2(shNoise(vec2(ray, far_ * 0.9 + 3.0)) - 0.5, shNoise(vec2(ray * 0.6 + 11.0, far_ * 1.6)) - 0.5) * 0.20 + (vec2(a1, a2) - 0.5) * 0.15;
  if (px < 0.020) { float ph = along * 40.0 + shNoise(vec2(along * 7.0, sd * 50.0)) * 11.0, fade = exp(-rib / 0.075), am = 0.15 * fade * smoothstep(0.25, 0.75, shNoise(vec2(along * 5.0 + 3.0, sd * 70.0))); hd.y += cos(ph + rib * 26.0) * am; hd.x += cos(ph + rib * 26.0) * am * 0.5 * (vF.x < 0.5 ? 1.0 : -1.0);
    float dg = (vF.x < 0.5 ? across : w - across) * 0.8 + (vF.y > 0.5 ? edge : along) * 0.6, k = shNoise(vec2(((vF.x < 0.5 ? across : w - across) - (vF.y > 0.5 ? edge : along) * 0.55) * 16.0 + sd * 90.0, dg * 1.3)); hd += vec2(0.8, -0.44) * (k - 0.5) * 0.26 * smoothstep(0.0, 0.08, rib) * exp(-dg * 1.6);
    hd += (vec2(shNoise(q * 21.0), shNoise(q * 21.0 + 31.0)) - 0.5) * 0.055 * mid ; hd.x += (shNoise(q * 150.0) - 0.5) * 0.045 * fine; hd.y += (shNoise(q * 150.0 + 5.0) - 0.5) * 0.045 * fine;
    float tb = smoothstep(0.004, 0.0, abs(rib - 0.0215)) * 0.55 + smoothstep(0.010, 0.0, abs(rib - 0.006)) * 0.25; hd.x += tb * 0.45 * (vF.x < 0.5 ? -1.0 : 1.0) * mid; hd.y += smoothstep(0.004, 0.0, abs(edge - 0.034)) * 0.5 * mid; }
  hd *= 1.0 - smoothstep(0.008, 0.020, px);
  // Close up only: yarn spun thick and thin, both ways of the cloth, and old folds rubbed pale. Each is gone before it gets as fine as two pixels, so nothing here can shimmer, and the chase camera pays nothing for it.
  if (px < 0.012) {
    float y1 = 1.0 - smoothstep(0.0022, 0.0060, px), y2 = 1.0 - smoothstep(0.0009, 0.0026, px), big = 1.0 - smoothstep(0.005, 0.012, px), small = (1.0 - smoothstep(0.0025, 0.0060, px)) * smoothstep(0.35, 0.70, shNoise(q * 1.7)); vec2 yn = vec2(0.0);
    if (y1 > 0.0) { vec2 c = warp, w = vec2(shNoise(c * vec2(13.0, 2.1)), shNoise(c * vec2(2.1, 13.0) + 7.0)); yn = (vec2(shNoise(vec2(c.x * 115.0 + w.x, c.y * 7.0)), shNoise(vec2(c.x * 7.0, c.y * 115.0 + w.y))) - 0.5) * y1;
      if (y2 > 0.0) yn += (vec2(shNoise(vec2(c.x * 250.0 + 2.0 * w.x, c.y * 12.0)), shNoise(vec2(c.x * 12.0, c.y * 250.0 + 2.0 * w.y))) - 0.5) * y2; }
    vec3 f1 = folds(q * 4.2 + 3.0, px * 4.2) * big, f2 = small > 0.0 ? folds(q * 10.5 + 9.0, px * 10.5) * small : vec3(0.0); float rub = max(f1.z, f2.z * 0.6);
    alb *= (1.0 + 0.16 * (yn.x + yn.y)) * (1.0 + 0.22 * rub); tr *= (1.0 - 0.20 * (yn.x + yn.y)) * (1.0 - 0.14 * rub); hd += f1.xy * 0.20 + f2.xy * 0.11 + yn * 0.09;
    vec2 wv = warp * 2600.0; hd += vec2(cos(wv.x) * sin(wv.y), sin(wv.x) * cos(wv.y)) * 0.30 * (1.0 - smoothstep(0.0004, 0.0010, px)); }
  hd += broad;
  float wet = uWet.x; n = normalize(n - (ac * hd.x + al * hd.y) * (under ? -1.0 : 1.0));
  float nv = min(dot(n, v), 1.0); if (nv < 0.03) { n = normalize(n + v * (0.03 - nv)); nv = 0.03; }
  // Light. The far side's light comes through the weave, less through every extra layer, and the ribs beneath draw their shadows on it.
  float nl = dot(n, uSunDir), nlg = dot(normalize(vN), uSunDir), cs = shCloudShadow(vW), blur = 2.2;
  float lit = gShade(vSC, 0.006 + 0.013 / max(abs(nlg), 0.09), blur); vec3 sun = shSunColor() * cs * lit; float ndl2 = max(-nl, 0.0), front = max(nl, 0.0);
  float slide = dot(uSunDir, ac) / max(abs(nlg), 0.16) * 0.016, dr = (vF.x < 0.5 ? rib : -rib) + slide * (under ? -1.0 : 1.0), soft0 = 0.004 + 0.30 * abs(slide), soft = soft0 + px;
  // Widths are those of the bars in frame.js: ribs deeper than wide, so that slanting light draws them broader; round fingers beyond the wrist; thin ones in the tail.
  // A shadow spread over a whole pixel is that much weaker, or the ribs seen from the chase camera turn into a dark grid.
  float rv = clamp(vF.y, 0.0, 1.0), rr = vB.w != 1.0 ? mix(0.0115, 0.0050, rv) : vP.x * vP.x > 7.29 ? mix(0.0150, 0.0065, rv) : 0.0085 + mix(0.0155, 0.0085, rv) * min(abs(slide) / 0.016, 1.5), wood = (1.0 - smoothstep(rr, rr + soft, abs(dr))) * (rr + 0.5 * soft0) / (rr + 0.5 * soft);
  float bat = (1.0 - smoothstep(0.005, 0.005 + soft, abs((vF.x - 0.5) * vB.z + slide * 0.5))) * (0.005 + 0.5 * soft0) / (0.005 + 0.5 * soft); if (vB.w == 1.0 && vP.x * vP.x < 7.29) wood = max(wood, bat * (0.50 + 0.40 * fract(sd * 7.1)));
  float rs = 0.0; if (vB.w == 1.0) { float vv = 0.60, ds = (vF.y - vv) * chord + dot(uSunDir, al) / max(abs(nlg), 0.16) * 0.03; if (vP.x * vP.x < 14.0) rs = (1.0 - smoothstep(0.016, 0.042 + px, abs(ds))) * 0.029 / (0.029 + 0.5 * px); }
  float block = 1.0 - max(wood, rs) * 0.90, thin = pow(0.58, layers); vec3 T = tr * thin * 1.05; bool top = !under; // wood is always on the lower side
  float fw = 0.75 + 2.2 * pow(max(dot(-v, uSunDir), 0.0), 3.0); vec3 L = alb * (sun * front * (top ? 1.0 : mix(1.0, block, 0.0)) + shAmbient(n) * vec3(top ? 1.0 : 0.80));
  L += T * (sun * ndl2 * fw * block + shAmbient(-n) * 0.75 * (0.45 + 0.55 * block)); L += alb * T * sun * 0.06;
  float rg = gRough(n, clamp(0.60 + 0.16 * (a2 - 0.5) - 0.17 * wet - 0.14 * smoothstep(0.3, 0.8, a1), 0.12, 1.0)); vec2 ab = gEnvAB(nv, rg);
  // Loose yarn catches far less light at a glancing angle than a smooth sheet would: with a full sheen the wing turns cream and is lost against sunlit cloud.
  L += gSky(n, v, rg) * (0.04 * ab.x + ab.y) * (0.40 + 0.25 * wet) * (1.0 - 0.4 * knot); L += sun * 0.04 * gGGX(n, v, uSunDir, rg) * 0.45;
  gl_FragColor = vec4(shAtmosphere(max(L, 0.0), vW), 1.0);
}`.replace('void main() {', 'vec2 bay_(vec3 p, float rig) { return rig < 0.5 ? p.zy + 20.0 : p.xz + rig * 7.0; }\nvoid main() {');

// Wires: strips that always face the camera, never thinner than a pixel; what is narrower fades instead of breaking up.
export const WIRE_VERT = GLSL_RIG + /* glsl */`
attribute vec3 aB; attribute vec4 aW; attribute vec3 aG; varying float vK; uniform vec2 uRes; uniform float uTime; varying vec3 vW, vT; varying vec2 vS; varying float vA, vL;
void main() {
  vec3 a = position, b = aB, n = vec3(0.0, 1.0, 0.0); gRig(a, n, aG.x); gRig(b, n, aG.y); float t = aW.x, len = length(b - a), bow = 4.0 * t * (1.0 - t);
  vec3 p = mix(a, b, t), d = normalize(b - a); p.y -= aW.w * bow; p += normalize(cross(d, vec3(0.3, 0.2, 1.0))) * sin(uAir.z * 6.0 + len * 9.0) * 0.0022 * uAir.y * bow * min(len, 2.0);
  vK = aG.z; if (vK > 0.0) { float k = uAir.z * (0.8 + 0.5 * vK) - t * 2.6 + vK * 40.0; p += vec3(sin(k), 0.7 * cos(k * 1.31 + 1.0), 0.0) * t * t * len * 0.14 * (0.4 + uAir.y); } // a loose thread, held at one end
  vec4 w = modelMatrix * vec4(p, 1.0); vT = normalize(mat3(modelMatrix) * d); vec3 v = cameraPosition - w.xyz; float dist = length(v);
  float px = dist * 2.0 / (projectionMatrix[1][1] * uRes.y), r = max(aW.z, px * 0.62); vA = aW.z / r; vS = vec2(aW.y, 0.0); vL = t * len; w.xyz += normalize(cross(vT, v)) * aW.y * r; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
}`;
export const WIRE_FRAG = GLSL_NOISE + GLSL_LIGHT + /* glsl */`
varying vec3 vW, vT; varying vec2 vS; varying float vA, vL, vK;
void main() {
  vec3 v = normalize(uCamPos - vW), side = normalize(cross(vT, v)), up = cross(side, vT); float x = clamp(vS.x, -0.98, 0.98), thin = 1.0 - smoothstep(0.35, 0.9, vA); vec3 n = normalize(side * x + up * sqrt(1.0 - x * x));
  float lay = sin((vL + x * 0.003) * 900.0) * (1.0 - thin); n = normalize(n + vT * lay * 0.3); vec3 sun = shSunColor() * shCloudShadow(vW), h = normalize(v + uSunDir);
  float th = dot(vT, h), kk = pow(max(1.0 - th * th, 0.0), 60.0) * mix(0.35, 0.16, thin), along = dot(vT, uSunDir), lt = sqrt(max(1.0 - along * along, 0.0)); vec3 f0 = vec3(0.30, 0.27, 0.23);
  vec3 c = f0 * 0.35 * (sun * max(dot(n, uSunDir), 0.0) * 0.5 + sun * lt * 0.06 + shAmbient(n)) + f0 * shSky(reflect(-v, n)) * 0.55 + sun * f0 * kk;
  if (vK > 0.0) c = vec3(0.34, 0.20, 0.10) * (sun * 0.45 + shAmbient(v));
  gl_FragColor = vec4(shAtmosphere(c, vW), 1.0) * vA;
}`;

// Bars as the chase camera sees them: strips that face it, whose edges fade over exactly one pixel, so a bar thinner than a pixel grows faint instead of breaking into beads.
export const ROD_VERT = GLSL_RIG + /* glsl */`
attribute vec3 aT; attribute vec4 aR; attribute vec2 aO; uniform vec2 uRes; uniform mat4 uShadeM; varying vec3 vW, vT, vSC, vCol; varying vec3 vR; varying float vAo;
void main() {
  vec3 p = position, q = position + aT * 0.03, n = vec3(0.0, 1.0, 0.0); gRig(p, n, aR.z); gRig(q, n, aR.z); vSC = (uShadeM * vec4(p, 1.0)).xyz; vec4 w = modelMatrix * vec4(p, 1.0); vT = normalize(mat3(modelMatrix) * (q - p));
  vec3 v = cameraPosition - w.xyz; float px = length(v) * 2.0 / (projectionMatrix[1][1] * uRes.y), R = aR.y / px, h = R + 0.6; vR = vec3(aR.x * h, R, h);
  vCol = (aO.y > 0.5 ? vec3(0.150, 0.072, 0.033) : vec3(0.345, 0.222, 0.112)) * (0.78 + 0.45 * fract(aR.w * 7.31)); vAo = aO.x; w.xyz += normalize(cross(vT, v)) * aR.x * h * px; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
}`;
export const ROD_FRAG = HEAD + /* glsl */`
varying vec3 vW, vT, vSC, vCol; varying vec3 vR; varying float vAo;
void main() {
  float d = abs(vR.x), a = clamp(min(d + 0.5, vR.y) - max(d - 0.5, -vR.y), 0.0, 1.0); if (a < 0.12) discard; // what is left also writes depth, so the faintest rim must not
  vec3 v = normalize(uCamPos - vW), side = normalize(cross(vT, v)), up = cross(side, vT); float x = clamp(vR.x / max(vR.y, 1.2), -0.9, 0.9);
  // Light over the whole round of the bar, leaning toward the side this pixel shows.
  vec3 n = normalize(side * x + up * sqrt(1.0 - x * x)), nb = normalize(side * 0.75 + up * 0.66), nc = normalize(side * -0.75 + up * 0.66); float dif = 0.5 * max(dot(n, uSunDir), 0.0) + 0.25 * (max(dot(nb, uSunDir), 0.0) + max(dot(nc, uSunDir), 0.0));
  vec3 all = shSunColor() * shCloudShadow(vW), h = normalize(v + uSunDir); float sh = gShade(vSC, 0.07, gFoot(vSC, 1.6)), th = dot(vT, h), kk = pow(max(1.0 - th * th, 0.0), 24.0) * 0.05 * smoothstep(0.0, 0.2, dif);
  vec3 c = vCol * (all * sh * dif + shAmbient(n) * vAo + all * (1.0 - sh) * vec3(0.105, 0.070, 0.034) * vAo) + all * sh * kk + shAmbient(up) * 0.03 * vAo;
  gl_FragColor = vec4(shAtmosphere(c, vW), 1.0) * a;
}`;
