// Sculpts the animal on the graphics card, once, during build().
//   1 form    implicit anatomy (skull, jaw, brow, lids, muscle) -> resting surface point and normal
//   2 scars   strokes and rings painted over the surface
//   3 relief  pleats, folds, creases, crust, wounds -> height in metres plus masks
//   4 skin    slopes, colour, roughness, cavity; then the resting surface with relief, read back for collision
import * as THREE from 'three';
import { GLSL_BAKE } from './glsl.js';
import { GLSL_ANATOMY, PROFILE_N, profileTexture, uToG, gToU, rng, WOUNDS, FINS, EYE, L } from './anatomy.js';

export const REST_W = 2048, REST_H = 1024, CPU_W = 512, CPU_H = 256;
const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// ---------------------------------------------------------------- 1: implicit anatomy
const FORM = GLSL_BAKE + GLSL_ANATOMY + /* glsl */`
varying vec2 vUv; uniform sampler2D tProfile;
const float PI = 3.14159265;
vec4 prof(float a, int row){ float f = clamp(gToU(a), 0.0, 1.0) * ${(PROFILE_N - 1).toFixed(1)}; int i = int(min(floor(f), ${(PROFILE_N - 2).toFixed(1)})); return mix(texelFetch(tProfile, ivec2(i, row), 0), texelFetch(tProfile, ivec2(i + 1, row), 0), f - float(i)); }
// Rounded loft: superelliptic section that closes to a blunt cap over the first metres.
float loft(vec2 q, float a, float w, float h, float n, float a0, float cap){
  float s = pow(pow(abs(q.x) / w, n) + pow(abs(q.y) / h, n), 1.0 / n), t = max(cap - (a - a0), 0.0) / cap;
  return (pow(pow(s, 2.3) + pow(t, 2.3), 1.0 / 2.3) - 1.0) * min(min(w, h), cap);
}
float ball(vec3 p, vec3 c, vec3 r){ vec3 q = (p - c) / r; float k = length(q); return k * (k - 1.0) / max(length(q / r), 1e-4); }
float seg(vec3 p, vec3 a, vec3 b, float ra, float rb){ vec3 d = b - a; float t = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0); return length(p - a - d * t) - mix(ra, rb, t); }
float body(vec3 p){
  // nothing alive is symmetric: bend space a little before mirroring
  p.x += 1.6 * sin(p.z * 0.021 + 1.0) * smoothstep(300.0, 60.0, p.z) + 0.9 * gn(p * 0.018);
  p.y += 1.3 * gn(p * 0.021 + 9.0);
  float a = p.z, x = abs(p.x); vec3 q = vec3(x, p.yz); vec4 A = prof(a, 0), B = prof(a, 1);
  float trunk = loft(p.xy, a, A.x, p.y > 0.0 ? A.y : A.z, A.w, 5.0, 40.0);
  if (a > 460.0) {                                                     // plain eel body: paired back muscles and a keel
    float th = atan(x, p.y), m = smoothstep(460.0, 620.0, a) * A.x * 0.02;
    return trunk - m * (1.3 * gauss(th - 0.52, 0.26) - 1.5 * gauss(th - 1.42, 0.10) + 0.9 * gauss(th - 1.95, 0.34) - 1.1 * gauss(th - 0.16, 0.08));
  }
  // upper jaw: a broad arched plank with a central ridge and a hollow each side
  float d = trunk;
  d += 3.4 * gauss(x - 17.0, 8.5) * gauss(a - 58.0, 34.0) * ss(0.0, 14.0, p.y);
  d = smin(d, seg(q, vec3(0, 20.5, 18), vec3(0, 35.0, 96), 1.6, 6.5), 13.0);
  d = smin(d, seg(q, vec3(24, 14.5, 26), vec3(33, 25, 84), 3.5, 6.0), 9.0);        // edge of the plank running up to the brow
  // brow: a heavy overhanging shelf of bone, thick at the front, then a hollow temple
  d = smin(d, ball(q, vec3(35.5, 27.0, 111), vec3(15.5, 10.5, 30)), 9.0);
  d = smin(d, seg(q, vec3(43.5, 20.5, 104), vec3(46.0, 20.0, 138), 4.6, 4.0), 5.5);
  d = smax(d, -ball(q, vec3(58, 23, 166), vec3(13, 15, 25)), 14.0);
  d = smax(d, -ball(q, vec3(56, 5, 92), vec3(12.5, 10, 20)), 11.0);                   // hollow in front of the eye
  // splash guard and blowholes on top
  d = smin(d, ball(q, vec3(5.5, 36.5, 106), vec3(9.5, 8.6, 27)), 11.0);
  d = smax(d, -seg(q, vec3(2.4, 46.0, 98), vec3(6.8, 46.6, 113), 0.9, 1.5), 2.6);
  // neck: two thick straps from the skull into the back
  d = smin(d, ball(q, vec3(20, 38, 196), vec3(17, 15, 58)), 16.0);
  // lower jaw: wider than the upper, its lip standing proud, deep throat behind
  float ly = B.x, yc = max(ly - 11.0, -24.0), jh = p.y > yc ? max(ly - yc, 6.0) : B.z + yc;
  float jaw = loft(vec2(p.x, p.y - yc), a, B.y, jh, 2.35, 1.0, 44.0);
  jaw = smin(jaw, ball(q, vec3(43.5, -30, 152), vec3(13.5, 18, 32)), 12.0);              // jaw muscle
  float lip = p.y - ly; float along = ss(140.0, 78.0, a); jaw += 24.0 * ss(120.0, 300.0, a);
  jaw -= along * (1.5 * gauss(lip + 3.8, 2.7) - 0.9 * gauss(lip + 9.0, 2.6));
  d -= along * (1.0 * gauss(lip - 3.4, 2.3) - 0.7 * gauss(lip - 8.0, 2.4)) * ss(6.0, 30.0, a);
  d = smin(d, jaw, mix(1.8, 26.0, ss(62.0, 150.0, a)));
  d += along * 2.0 * gauss(lip, 1.15) * ss(14.0, 24.0, length(vec2(x, 0.0))) ;                 // the closed mouth
  // shoulder of the long fin, and the shoulder blade behind it
  float cs = cos(${FINS[0].th}), sn = sin(${FINS[0].th});
  d = smin(d, ball(q, vec3(sn, cs, 0) * 47.0 + vec3(0, 0, ${FINS[0].a + 4}.0), vec3(17, 14, 36)), 15.0);
  d = smin(d, ball(q, vec3(43, 12, 282), vec3(16, 27, 50)), 18.0);
  d -= ss(180.0, 330.0, a) * (1.4 * gauss(atan(x, p.y) - 0.55, 0.25) - 1.2 * gauss(atan(x, p.y) - 0.17, 0.09));
  // eye: a bony mound, lids wrapped round the ball, and the opening between them
  vec3 e = q - EYE_C; float re = length(e);
  d = smin(d, re - EYE_SHELL, 8.5);
  float bag = eyeOpen(e);
  if (re < 40.0) {
    d -= 0.95 * gauss(bag - 0.9, 0.85) * step(0.0, dot(e, EYE_A)) * ss(18.0, 13.0, re);     // rolled lid rims
    d = smax(d, -max(re - 22.0, bag * 0.85), 0.8);
    d = min(d, re - (EYE_R - 0.6));                                     // the socket floor sits just under the ball
  }
  return d;
}
void ray(vec2 uv, out vec3 o, out vec3 d){
  float g = uToG(uv.x), th = (uv.y - 0.5) * 2.0 * PI, ph = min(g / FAN, 1.0) * PI * 0.5;
  o = vec3(0, 0, max(g, FAN)); d = vec3(sin(th) * sin(ph), cos(th) * sin(ph), -cos(ph));
}`;
const F_FORM = FORM + /* glsl */`
void main(){
  vec3 o, d; ray(vUv, o, d); float r = 128.0;
  if (o.z > 460.0) r = 75.0;
  for (int i = 0; i < 54; i++) { float k = body(o + d * r); r -= k * 0.62; if (abs(k) < 0.004 || r < 0.05) break; }
  for (int i = 0; i < 3; i++) { float e = 0.25, k0 = body(o + d * (r - e)), k1 = body(o + d * (r + e)); r -= clamp((k0 + k1) * 0.5 / max((k1 - k0) / (2.0 * e), 0.15), -0.3, 0.3); }
  r = max(r, 0.05); vec3 p = o + d * r;
  // open space around the point: eye sockets, lips and creases under the brow go dark
  vec2 E = vec2(0.6, 0.0); vec3 n = normalize(vec3(body(p + E.xyy) - body(p - E.xyy), body(p + E.yxy) - body(p - E.yxy), body(p + E.yyx) - body(p - E.yyx)));
  float ao = 1.0; for (int i = 1; i <= 5; i++) { float h = float(i * i) * 0.9; ao -= clamp(h - body(p + n * h), 0.0, h) / h * 0.42 / float(i); }
  gl_FragColor = vec4(p, clamp(ao, 0.0, 1.0));
}`;
const F_NORMAL = FORM + /* glsl */`
uniform sampler2D tP; const vec2 T = vec2(1.0 / ${REST_W}.0, 1.0 / ${REST_H}.0);
void main(){
  vec4 c = texture(tP, vUv);
  vec3 du = texture(tP, vUv + vec2(T.x, 0)).xyz - texture(tP, vUv - vec2(T.x, 0)).xyz, dv = texture(tP, vUv + vec2(0, T.y)).xyz - texture(tP, vUv - vec2(0, T.y)).xyz;
  vec3 g = normalize(cross(du, dv)), n; vec2 E = vec2(0.45, 0.0); vec3 p = c.xyz; n = normalize(vec3(body(p + E.xyy) - body(p - E.xyy), body(p + E.yxy) - body(p - E.yxy), body(p + E.yyx) - body(p - E.yyx)));   // the gradient is far smoother than differences of the marched points
  n = vUv.x < 1.5 * T.x ? vec3(0, 0, -1) : dot(n, g) > 0.6 ? n : g;
  gl_FragColor = vec4(n, c.w);
}`;
// ---------------------------------------------------------------- 3: relief
const F_RELIEF = GLSL_BAKE + GLSL_ANATOMY + /* glsl */`
varying vec2 vUv; uniform sampler2D tP, tN, tScar; uniform vec4 uCol[28]; uniform vec4 uWound[6]; const float PI = 3.14159265;
void main(){
  vec4 P = texture(tP, vUv), N4 = texture(tN, vUv); vec3 p = P.xyz, n = normalize(N4.xyz); float a = p.z, R = length(p.xy);
  float th = atan(p.x, p.y), at = abs(th), x = abs(p.x); vec3 q = vec3(x, p.yz);
  float h = 0.0, pale = 0.0, grow = 0.0, raw = 0.0;
  float head = ss(230.0, 150.0, a), tail = ss(900.0, 1500.0, a), thin = clamp(R / 50.0, 0.12, 1.0);
  float eo = eyeOpen(q - EYE_C), ed = length(q - EYE_C), nearEye = ss(46.0, 14.0, ed), onLid = ss(16.0, 13.0, ed);
  // fat over muscle: soft uneven swelling, stretched along the body
  vec3 m = vec3(p.xy, p.z * 0.42);
  h += (gn(m * 0.055) * 1.5 + gn(m * 0.13 + 3.0) * 0.65) * thin * (1.0 - nearEye);
  // muscle blocks of the eel: shallow chevrons, clearer toward the tail
  float chev = a / 21.0 + 1.3 * abs(fract(at * 0.95) - 0.5) + 0.25 * gn(p * 0.03);
  h += (abs(fract(chev) - 0.5) - 0.25) * 1.5 * ss(420.0, 800.0, a) * thin * (0.6 + 0.6 * gn(p * 0.012 + 4.0));
  // knuckles of the backbone
  float kn = fract(a / 27.0 + 0.1 * gn(vec3(a * 0.05, 0, 0))) - 0.5; h += 2.4 * gauss(kn, 0.27) * gauss(th, 0.11) * ss(520.0, 760.0, a) * (0.4 + 0.6 * thin);
  // throat pleats: rounded ropes with narrow dark grooves, each ending where it likes
  float ph = (th > 0.0 ? th - PI : th + PI), g = ph * 10.5 + 0.35 * gn(vec3(a * 0.012, ph * 4.0, 1.0)) + 0.10 * gn(vec3(a * 0.06, ph * 12.0, 5.0)), id = floor(g), gf = fract(g) - 0.5;
  vec3 hr = h3(ivec3(int(id), 7, 3)); float edge = mix(1.98, 1.86, ss(110.0, 230.0, a));
  float zone = ss(edge - 0.03, edge + 0.10, at) * ss(8.0 + hr.x * 16.0, 30.0 + hr.x * 26.0, a) * (1.0 - ss(500.0 + hr.y * 130.0, 600.0 + hr.y * 150.0, a));
  float rope = sqrt(max(1.0 - 4.0 * gf * gf * 0.985, 0.0)); float groove = gauss(0.5 - abs(gf), 0.075);
  h += zone * ((rope - 0.72) * 1.55 - groove * 1.2); float cut = zone * groove;
  h += zone * 0.22 * gn(vec3(ph * 26.0, a * 0.23, 2.0));                                // the ropes are lumpy
  // rolls of fat behind the head, and long slack creases everywhere else
  float bendy = a + 0.42 * (p.y + 10.0) + 9.0 * gn(p * 0.022 + 2.0), nz = ss(150.0, 176.0, a) * ss(262.0, 226.0, a) * (1.0 - zone * 0.75) * ss(0.25, 0.8, at);
  float rl = fract(bendy / 13.5) - 0.5; h += nz * (sqrt(max(1.0 - 3.9 * rl * rl, 0.0)) - 0.75) * 2.1; cut += nz * gauss(0.5 - abs(rl), 0.05) * 0.8;
  float cr = gn(vec3(p.xy * 0.032, a * 0.115) + 1.4 * vec3(gn(p * 0.03), gn(p * 0.03 + 5.0), gn(p * 0.03 + 9.0))), ca = exp(-abs(cr) * 26.0) * ss(0.0, 0.35, gn(p * 0.017 + 11.0) + 0.12) * (1.0 - zone) * (1.0 - nearEye) * ss(1.0, 0.25, head * 0.9);
  h -= ca * 0.38 * thin; cut += ca * 0.22;
  // folds that ring the eye, thickest above, with crow's feet
  float fr = eo + 1.1 * gn(q * 0.16), rings = 0.5 + 0.5 * cos(6.2832 * pow(max(fr, 0.0), 0.86) / 2.15); float rw = ss(0.9, 2.4, eo) * ss(27.0, 5.0, eo);
  h += rw * (rings - 0.55) * (q.y > EYE_C.y ? 1.05 : 0.8); cut += rw * pow(1.0 - rings, 5.0) * 0.9;
  vec3 ey = q - EYE_C; float spoke = atan(ey.y, ey.z), cf = abs(gn(vec3(spoke * 9.0, ed * 0.06, 0.0))); h -= exp(-cf * 14.0) * 0.55 * ss(3.0, 7.0, eo) * ss(34.0, 14.0, eo) * ss(-4.0, 6.0, ey.z);
  // knobs with a hair pit each, on the snout and along the jaw
  vec3 kq = vec3(q.x, q.y * 1.0, q.z) / 13.0; vec3 kc = cell(kq + 0.4); float kz = ss(14.0, 24.0, a) * ss(118.0, 90.0, a) * max(ss(9.0, 17.0, p.y) * ss(8.0, 13.0, x), gauss(p.y + 12.0, 6.0) * ss(20.0, 30.0, x)) * step(0.45, kc.z);
  h += kz * (2.3 * ss(0.36, 0.08, kc.x) - 0.7 * ss(0.06, 0.02, kc.x));
  // lips: a crumpled edge
  // hide texture at metre scale: elephant-like plates, stronger on the head and flanks, stretched round the body
  vec3 w = p + 1.6 * vec3(gn(p * 0.21), gn(p * 0.21 + 3.0), gn(p * 0.21 + 6.0)); vec3 c1 = cell(w * vec3(0.23, 0.23, 0.36)), c2 = cell(w * vec3(0.62, 0.62, 0.86) + 4.0);
  float rough = 0.05 + 0.42 * ss(0.0, 0.5, gn(p * 0.02 + 20.0)) + 0.35 * nz; rough = mix(rough, 0.75, nearEye * (1.0 - onLid));
  float pl = rough * ss(-0.05, 0.3, gn(p * 0.11 + 8.0)); h -= pl * (0.10 * ss(0.20, 0.0, c1.y - c1.x) + 0.05 * rough * ss(0.16, 0.0, c2.y - c2.x)) * (1.0 - onLid * 0.75); cut += pl * 0.10 * ss(0.14, 0.0, c1.y - c1.x) * (1.0 - onLid * 0.6);
  h += 0.10 * fbm(p * 0.4, 2);
  // scars
  vec4 sc = texture(tScar, vUv) * ss(13.5, 19.0, ed); h += sc.b * 0.22 - sc.r * 0.42; pale += sc.g; cut += sc.r * 0.08;
  // barnacle crust: cones packed into colonies
  float col = 0.0; for (int i = 0; i < 28; i++) { vec4 k = uCol[i]; if (k.w <= 0.0) break; col = max(col, 1.0 - length(p - k.xyz) / k.w); }
  col = ss(0.12, 0.62, col + 0.42 * fbm(p * 0.11 + 2.0, 3));
  vec3 b1 = cell(p * 0.42 + 0.7), b2 = cell(p * 1.02 + 2.0);
  float cone = ss(0.50, 0.17, b1.x) - 0.75 * ss(0.17, 0.08, b1.x), con2 = ss(0.52, 0.2, b2.x) - 0.7 * ss(0.2, 0.09, b2.x);
  float has = col * step(b1.z, 0.25 + col * 0.8), ha2 = col * step(b2.z, 0.2 + col); h += has * cone * 1.15 + ha2 * con2 * 0.38; float crust = max(has * ss(0.54, 0.46, b1.x), ha2 * ss(0.55, 0.45, b2.x) * 0.85);
  // meadow along the back: soil caught between the muscle ridges
  float md = ss(250.0, 330.0, a) * ss(1330.0, 1150.0, a) * ss(0.62, 0.90, n.y) * ss(0.95, 0.35, at + 0.5 * gn(p * 0.02 + 30.0)); md = ss(0.30, 0.52, md * 0.78 + 0.50 * fbm(p * 0.045 + 8.0, 4) + 0.10 * gn(p * 0.4));
  h += md * (0.65 + 0.9 * fbm(p * 0.22, 3) + 0.35 * fbm(p * 1.1, 3)); grow = md;
  // old wounds: torn lips, dark flesh, the pale curve of ribs behind
  for (int i = 0; i < 3; i++) { vec4 W = uWound[i * 2], W2 = uWound[i * 2 + 1]; float dt = th - W.y; if (dt > PI) dt -= 2.0 * PI; if (dt < -PI) dt += 2.0 * PI;
    vec2 l = vec2(a - W.x, dt * R); if (abs(l.x) > W.z * 2.2) continue; float c = cos(W2.x), s = sin(W2.x); l = vec2(c * l.x + s * l.y, -s * l.x + c * l.y);
    float tear = 0.62 * fbm(p * 0.09 + float(i) * 5.0, 3); vec2 e = l / vec2(W.z, W.w * (1.0 + 0.25 * sin(l.x * 0.21))); float r = length(e) + tear * 0.75 + 0.06 * gn(p * 0.8);
    float in1 = ss(1.02, 0.80, r) * W2.y, rim = gauss(r - 1.12, 0.17), heal = ss(1.9, 1.15, r);
    float rib = fract((a + 0.30 * l.y + 0.030 * l.y * l.y + 0.5 * gn(p * 0.09)) / 8.6) - 0.5, web = fbm(p * vec3(0.22, 0.22, 0.5) + 3.0, 4); float bone = ss(0.20, 0.13, abs(rib)) * ss(0.98, 0.74, r + 0.22 * gn(p * 0.3)) * ss(0.42, 0.05, web);
    h = mix(h, h * 0.25 - 5.2 + 2.3 * sqrt(max(1.0 - rib * rib * 23.0, 0.0)) * ss(1.0, 0.7, r) + 0.8 * ridge(vec3(l.x * 0.12, l.y * 0.5, 1.0), 3) + 0.35 * bone * gn(p * vec3(1.6, 1.6, 0.5)) + 0.9 * web, in1); h += rim * 1.0 * W2.y; pale = max(pale * (1.0 - in1), max(heal * 0.10 * (1.0 - in1) * ss(-0.2, 0.3, gn(p * 0.3)), 0.0)); 
    raw = max(raw, in1 * (0.5 + 0.5 * bone)); md *= 1.0 - in1; grow *= 1.0 - heal; crust *= 1.0 - heal; cut = max(cut, gauss(r - 0.86, 0.10) * W2.y); }
  h = mix(h, min(h, 0.0) - 0.7, ss(0.25, -0.5, eo) * onLid);
  // channels: height, pale (scar) or crust as 2+, plants as sign-free 0..1, flesh and cut
  gl_FragColor = vec4(h, clamp(pale, 0.0, 1.0) + 2.0 * floor(crust * 15.0), grow, raw + 2.0 * floor(clamp(cut, 0.0, 1.0) * 31.0));
}`;
// ---------------------------------------------------------------- 4: finished maps
const HEAD4 = GLSL_BAKE + GLSL_ANATOMY + /* glsl */`
varying vec2 vUv; uniform sampler2D tP, tN, tH; uniform vec2 uT; const float PI = 3.14159265;
void unpackH(vec4 r, out float pale, out float crust, out float grow, out float raw, out float cut){ crust = floor(r.g * 0.5) / 15.0; pale = r.g - 2.0 * floor(r.g * 0.5); grow = r.b; cut = floor(r.a * 0.5) / 31.0; raw = r.a - 2.0 * floor(r.a * 0.5); }
`;
const F_SLOPE = HEAD4 + /* glsl */`
void main(){
  vec2 t = uT; vec3 pu = texture(tP, vUv + vec2(t.x, 0)).xyz - texture(tP, vUv - vec2(t.x, 0)).xyz, pv = texture(tP, vUv + vec2(0, t.y)).xyz - texture(tP, vUv - vec2(0, t.y)).xyz;
  vec3 n = normalize(texture(tN, vUv).xyz), B = normalize(cross(n, vec3(0, 0, 1)) + vec3(1e-6)), T = cross(B, n);
  float hu = texture(tH, vUv + vec2(t.x, 0)).r - texture(tH, vUv - vec2(t.x, 0)).r, hv = texture(tH, vUv + vec2(0, t.y)).r - texture(tH, vUv - vec2(0, t.y)).r;
  mat2 J = mat2(dot(pu, T), dot(pv, T), dot(pu, B), dot(pv, B)); float det = J[0][0] * J[1][1] - J[1][0] * J[0][1];
  vec2 s = abs(det) < 1e-7 ? vec2(0) : vec2(J[1][1] * hu - J[1][0] * hv, -J[0][1] * hu + J[0][0] * hv) / det;
  gl_FragColor = vec4(clamp(s, -3.0, 3.0), 0.0, 1.0);
}`;
const F_COLOUR = HEAD4 + /* glsl */`
void main(){
  vec4 P = texture(tP, vUv), r = texture(tH, vUv); vec3 p = P.xyz, n = normalize(texture(tN, vUv).xyz); float a = p.z, th = atan(p.x, p.y), at = abs(th), pale, crust, grow, raw, cut; unpackH(r, pale, crust, grow, raw, cut);
  float belly = ss(1.35, 2.5, at + 0.35 * gn(p * 0.02)), back = ss(1.1, 0.3, at);
  vec3 c = mix(vec3(0.019, 0.027, 0.037), vec3(0.009, 0.0135, 0.020), back); float pb = ss(-0.12, 0.10, fbm(p * vec3(0.045, 0.045, 0.02) + 31.0, 5) + 0.55 * (belly - 0.45)); c = mix(c, vec3(0.118, 0.130, 0.140), belly * pb * 0.9);
  // mottling: clouds of pigment, then hard-edged paint flecks along the flank
  float m1 = fbm(p * vec3(0.05, 0.05, 0.028), 5), m2 = fbm(p * 0.30 + 4.0, 4); c *= 1.0 + 0.75 * m1 + 0.45 * m2;
  vec3 k1 = cell(p * vec3(0.12, 0.12, 0.09) + 0.5 * gn(p * 0.2)); float fl = ss(0.34, 0.20, k1.x + 0.18 * m2) * step(0.55, k1.z) * ss(0.5, 1.2, at) * ss(2.6, 1.7, at) * ss(0.02, 0.22, m1 + 0.12); c = mix(c, vec3(0.085, 0.094, 0.10), fl * 0.5);
  float al = ss(0.05, 0.4, fbm(p * vec3(0.03, 0.03, 0.016) + 15.0, 5)) * ss(0.9, 1.7, at); c = mix(c, vec3(0.062, 0.052, 0.028), al * 0.32);       // film of algae
  c = mix(c, c * vec3(1.45, 1.05, 0.95), ss(3.0, 0.0, abs(eyeOpen(vec3(abs(p.x), p.yz) - EYE_C))) * 0.7); c *= mix(1.0, 0.55, ss(30.0, 16.0, length(vec3(abs(p.x), p.yz) - EYE_C)));                              // blood close under the lids
  c = mix(c, vec3(0.235, 0.238, 0.240) * (0.8 + 0.6 * m2), clamp(pale, 0.0, 1.0) * 0.82);
  c *= 1.0 - 0.72 * cut;
  float rough = 0.50 + 0.12 * m2 + 0.10 * cut;
  c = mix(c, mix(vec3(0.105, 0.072, 0.040), vec3(0.19, 0.165, 0.125), ss(-0.1, 0.3, fbm(p * 0.9, 3))) * (0.9 + 0.7 * fbm(p * 1.9, 3)), crust); rough = mix(rough, 0.86, crust);
  vec3 mo = mix(vec3(0.040, 0.050, 0.013), vec3(0.090, 0.078, 0.026), ss(-0.25, 0.35, fbm(p * 0.12 + 2.0, 4))); mo = mix(mo, vec3(0.018, 0.022, 0.009), ss(0.0, 0.5, fbm(p * 0.7, 3))); c = mix(c, mo, grow * 0.96); rough = mix(rough, 0.97, grow);
  float bone = ss(0.72, 0.95, raw), flesh = ss(0.02, 0.35, raw); c = mix(c, vec3(0.017, 0.0062, 0.0058) * (1.0 + 1.0 * m2), flesh); c = mix(c, vec3(0.105, 0.076, 0.047) * (0.55 + 1.1 * m2), bone * 0.9); rough = mix(rough, 0.34, flesh);
  gl_FragColor = vec4(sqrt(clamp(c, 0.0, 0.5) * 2.0), clamp(rough, 0.05, 1.0));
}`;
const F_MASK = HEAD4 + /* glsl */`
void main(){
  vec4 r = texture(tH, vUv), N = texture(tN, vUv); float pale, crust, grow, raw, cut; unpackH(texelFetch(tH, ivec2(vUv * vec2(textureSize(tH, 0))), 0), pale, crust, grow, raw, cut); float h = r.r, cav = 0.0;
  for (int i = 0; i < 5; i++) { float l = 1.5 + float(i) * 1.1; cav += clamp((textureLod(tH, vUv, l).r - h) / (0.10 * exp2(l)), -0.4, 1.0) * 0.30; }
  float ao = clamp(1.0 - max(cav, 0.0), 0.12, 1.0) * mix(1.0, N.w, 0.9);
  gl_FragColor = vec4(clamp(h / 14.0 + 0.6, 0.0, 1.0), ao * (1.0 - 0.35 * cut), max(grow, crust * 0.8), raw);
}`;
const F_REST = /* glsl */`
varying vec2 vUv; uniform sampler2D tP, tN, tH; void main(){ vec4 P = texture(tP, vUv), h = textureLod(tH, vUv, 1.6); gl_FragColor = vec4(P.xyz + normalize(texture(tN, vUv).xyz) * h.r, h.b); }`;

export function bakePass(renderer) {
  const scene = new THREE.Scene(), cam = new THREE.Camera(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; scene.add(quad);
  return {
    target(w, h, o = {}) {
      const mip = o.mip ?? false;
      const t = new THREE.WebGLRenderTarget(w, h, { type: o.type ?? THREE.UnsignedByteType, format: o.format ?? THREE.RGBAFormat, depthBuffer: false, generateMipmaps: mip, minFilter: o.filter ?? (mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter), magFilter: o.filter ?? THREE.LinearFilter, wrapS: o.wrapS ?? THREE.ClampToEdgeWrapping, wrapT: THREE.RepeatWrapping, colorSpace: THREE.NoColorSpace });
      t.texture.anisotropy = o.aniso ?? 1; return t;
    },
    draw(target, fragmentShader, uniforms) {
      const u = {}; for (const k in uniforms) u[k] = { value: uniforms[k] };
      const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms: u, depthTest: false, depthWrite: false }); quad.material = m;
      const old = renderer.getRenderTarget(); renderer.setRenderTarget(target); renderer.render(scene, cam); renderer.setRenderTarget(old); m.dispose();
    },
    scene(target, s) { const old = renderer.getRenderTarget(); renderer.setRenderTarget(target); renderer.clear(); renderer.render(s, cam); renderer.setRenderTarget(old); },
  };
}

// ---------------------------------------------------------------- 2: scars, painted as ribbons in texture space
function scarScene(rest) {
  const rand = rng(77), pos = [], att = [], idx = [];
  const metric = (u, v) => { const e = 0.004, p = rest(u - e, v).slice(), q = rest(u + e, v).slice(), r = rest(u, v - e).slice(), s = rest(u, v + e); return [Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) / (2 * e), Math.hypot(s[0] - r[0], s[1] - r[1], s[2] - r[2]) / (2 * e)]; };
  const stroke = (u, v, dir, len, wid, bend, deep, pale) => {
    const n = Math.max(6, Math.ceil(len / 4)), pts = []; let x = u, y = v, d = dir; const jit = rand() * 9;
    for (let i = 0; i <= n; i++) { const [mu, mv] = metric(x, y).map(m => Math.max(m || 0, 20)); pts.push([x, y, d, mu, mv]); x += Math.cos(d) * len / n / mu; y += Math.sin(d) * len / n / mv; d += bend / n + Math.sin(i * 1.3 + jit) * 0.03; if (x < 0.012 || x > 0.985) break; }
    if (pts.length < 4) return;
    for (const wrap of [-1, 0, 1]) {
      const b = pos.length / 3;
      pts.forEach(([x, y, d, mu, mv], i) => { const t = i / (pts.length - 1); for (const c of [-1, 1]) { pos.push((x - Math.sin(d) * c * wid / mu) * 2 - 1, (y + wrap + Math.cos(d) * c * wid / mv) * 2 - 1, 0); att.push(c, t, deep, pale); } if (i) { const k = b + i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); } });
    }
  };
  const ring = (u, v, r, pale) => { const [mu, mv] = metric(u, v).map(m => Math.max(m || 0, 20)); for (const wrap of [-1, 0, 1]) { const b = pos.length / 3; for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { pos.push((u + x * r / mu) * 2 - 1, (v + wrap + y * r / mv) * 2 - 1, 0); att.push(x, y, -1, pale); } idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); } };
  const v0 = th => th / (2 * Math.PI) + 0.5;
  // brow and snout: raked again and again
  for (let i = 0; i < 26; i++) { const side = rand() < 0.5 ? -1 : 1, g = 26 + rand() * 120, th = side * (0.1 + rand() * 1.0), d = rand() * 6.28, k = 2 + (rand() * 4 | 0), len = 14 + rand() * 42; for (let j = 0; j < k; j++) stroke(gToU(g + j * 3.2 * Math.sin(d) + rand()), v0(th + j * 0.055 * Math.cos(d)), d + (rand() - 0.5) * 0.12, len * (0.7 + rand() * 0.5), 0.9 + rand() * 0.9, (rand() - 0.5) * 0.6, 0.5 + rand() * 0.5, 0.5 + rand() * 0.5); }
  // flanks and jaw: long single slashes and rakes
  for (let i = 0; i < 64; i++) { const side = rand() < 0.5 ? -1 : 1, g = 60 + Math.pow(rand(), 1.3) * 1300, th = side * (0.5 + rand() * 1.5), d = (rand() - 0.5) * 2.2 + (rand() < 0.5 ? 0 : Math.PI), k = rand() < 0.45 ? 2 + (rand() * 3 | 0) : 1, len = 16 + rand() * rand() * 130; for (let j = 0; j < k; j++) stroke(gToU(g + j * 1.2), v0(th + j * 0.075), d + (rand() - 0.5) * 0.08, len * (0.7 + rand() * 0.45), 0.7 + rand() * 1.5, (rand() - 0.5) * 0.9, 0.4 + rand() * 0.6, 0.4 + rand() * 0.6); }
  for (let i = 0; i < 46; i++) { const side = rand() < 0.5 ? -1 : 1, g = 24 + rand() * rand() * 700, th = side * (0.35 + rand() * 2.2), sp = 6 + rand() * 16; for (let j = 0, k = 4 + (rand() * rand() * 34 | 0); j < k; j++) { const a = rand() * 6.28, r = Math.sqrt(rand()) * sp; ring(gToU(Math.max(g + Math.cos(a) * r, 16)), v0(th + Math.sin(a) * r / 50), 0.9 + rand() * rand() * 2.9, 0.5 + rand() * 0.55); } }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('aK', new THREE.Float32BufferAttribute(att, 4)); geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: 'attribute vec4 aK; varying vec4 vK; varying vec2 vQ; void main(){ vK = aK; vQ = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: GLSL_BAKE + /* glsl */`varying vec4 vK; varying vec2 vQ; void main(){ float wob = gn(vec3(vQ * vec2(260.0, 80.0), 1.0)), w2 = gn(vec3(vQ * vec2(1500.0, 460.0), 4.0));
      if (vK.z < 0.0) { float r = length(vK.xy) + 0.10 * wob; float k = gauss(r - 0.72, 0.12); gl_FragColor = vec4(k * 0.16, k * vK.w * (0.6 + 0.6 * wob) + 0.18 * ss(0.7, 0.4, r) * vK.w, gauss(r - 0.92, 0.10) * 0.25, 1.0); return; }
      float taper = ss(0.0, 0.10, vK.y) * ss(1.0, 0.72, vK.y), c = abs(vK.x + 0.30 * wob + 0.06 * w2) / max(taper, 0.02), brk = ss(-0.55, 0.05, wob + 0.4);
      float trough = ss(0.42, 0.05, c), rim = gauss(c - 0.55, 0.20);
      gl_FragColor = vec4(trough * vK.z * brk, clamp((trough * 0.75 + rim * 0.65) * vK.w * brk * (0.8 + 0.7 * w2), 0.0, 1.0), rim * brk * vK.z, 1.0) * taper; }` });
  const s = new THREE.Scene(), mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; s.add(mesh); return s;
}

// Colonies of barnacles: where they sit and how wide. Shared by the crust in the bake and by the big cones.
export function colonies(rest) {
  const rand = rng(1234), out = [];
  const put = (g, th, r) => { const p = rest(gToU(g), th / (2 * Math.PI) + 0.5); out.push(new THREE.Vector4(p[0], p[1], p[2], r)); };
  put(34, 0.55, 17); put(26, -0.8, 15); put(104, 0.86, 19); put(112, -0.80, 21); put(22, 2.3, 17); put(50, -1.95, 15); put(70, 1.88, 13); put(166, 0.95, 19); put(150, -2.2, 18); put(232, 1.55, 24); put(246, -1.45, 25); put(196, 2.6, 16);
  while (out.length < 28) { const side = rand() < 0.5 ? -1 : 1, g = 290 + rand() * 1000; put(g, side * (0.75 + rand() * 1.7), (11 + rand() * 19) * (g > 900 ? 0.6 : 1)); }
  return out;
}

export async function sculpt(renderer, quality = 'high', tick = () => {}) {
  const b = bakePass(renderer), F = THREE.FloatType, H = THREE.HalfFloatType, k = quality === 'low' ? 0.5 : 1, W = 8192 * k, HH = 2048 * k;
  const gl = renderer.getContext(); gl.getExtension('EXT_color_buffer_float'); gl.getExtension('OES_texture_float_linear'); gl.getExtension('EXT_float_blend');
  const pause = () => new Promise(r => setTimeout(r));
  const tProfile = profileTexture(), form = b.target(REST_W, REST_H, { type: F }), nrm = b.target(REST_W, REST_H, { type: H, mip: true });
  b.draw(form, F_FORM, { tProfile }); b.draw(nrm, F_NORMAL, { tP: form.texture, tProfile }); tick(0.25); await pause();
  // small copy for placing things
  const read = tex => { const t = b.target(CPU_W, CPU_H, { type: F, filter: THREE.NearestFilter }); b.draw(t, 'varying vec2 vUv; uniform sampler2D t; void main(){ vec2 e = 0.5 / vec2(textureSize(t, 0)); gl_FragColor = 0.25 * (textureLod(t, vUv + e, 0.0) + textureLod(t, vUv - e, 0.0) + textureLod(t, vUv + vec2(e.x, -e.y), 0.0) + textureLod(t, vUv + vec2(-e.x, e.y), 0.0)); }', { t: tex }); const a = new Float32Array(CPU_W * CPU_H * 4); renderer.readRenderTargetPixels(t, 0, 0, CPU_W, CPU_H, a); t.dispose(); return a; };
  const sampler = data => { const out = [0, 0, 0, 0]; return (u, v, o = out) => {
    const x = Math.min(Math.max(u * CPU_W - 0.5, 0), CPU_W - 1.001) || 0, y = v * CPU_H - 0.5, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, w = CPU_H, j0 = ((j % w) + w) % w, j1 = (j0 + 1) % w, A = (j0 * CPU_W + i) * 4, B = (j1 * CPU_W + i) * 4;
    for (let c = 0; c < 4; c++) o[c] = (data[A + c] * (1 - fx) + data[A + 4 + c] * fx) * (1 - fy) + (data[B + c] * (1 - fx) + data[B + 4 + c] * fx) * fy; return o; }; };
  const rough = sampler(read(form.texture)), cols = colonies(rough);
  const scar = b.target(W, HH, {}); const ss = scarScene(rough); b.scene(scar, ss); ss.children[0].geometry.dispose(); ss.children[0].material.dispose(); tick(0.35); await pause();
  const relief = b.target(W, HH, { type: H, mip: true }), wounds = []; for (const w of WOUNDS) wounds.push(new THREE.Vector4(w[0], w[1], w[2], w[3]), new THREE.Vector4(w[4], w[5], 0, 0));
  b.draw(relief, F_RELIEF, { tP: form.texture, tN: nrm.texture, tScar: scar.texture, uCol: cols, uWound: wounds }); scar.dispose(); tick(0.6); await pause();
  const src = { tP: form.texture, tN: nrm.texture, tH: relief.texture, uT: new THREE.Vector2(1 / W, 1 / HH) };
  const slope = b.target(W, HH, { type: H, format: THREE.RGFormat, mip: true, aniso: 8 }), colour = b.target(W, HH, { mip: true, aniso: 8 }), mask = b.target(W / 2, HH / 2, { mip: true, aniso: 4 }), restT = b.target(REST_W, REST_H, { type: F, filter: THREE.NearestFilter });
  b.draw(slope, F_SLOPE, src); b.draw(colour, F_COLOUR, src); b.draw(mask, F_MASK, src); b.draw(restT, F_REST, src); tick(0.8);
  const data = read(restT.texture); form.dispose(); relief.dispose(); tProfile.dispose();
  return { slope: slope.texture, colour: colour.texture, mask: mask.texture, normal: nrm.texture, rest: restT.texture, data, sample: sampler(data), colonies: cols, bake: b };
}
