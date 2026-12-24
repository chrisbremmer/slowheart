// Noise used by the bakes: gradient noise, cell noise (free and repeating) and small helpers.
export const GLSL_BAKE = /* glsl */`
precision highp int;
uvec3 pcg(uvec3 v){ v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
vec3 h3(ivec3 i){ return vec3(pcg(uvec3(i))) * (1.0 / 4294967296.0); }
float gn(vec3 p){ ivec3 i = ivec3(floor(p)); vec3 f = fract(p), w = f*f*f*(f*(f*6.0-15.0)+10.0);
  #define G(x,y,z) dot(h3(i + ivec3(x,y,z)) * 2.0 - 1.0, f - vec3(x,y,z))
  return 1.25 * mix(mix(mix(G(0,0,0), G(1,0,0), w.x), mix(G(0,1,0), G(1,1,0), w.x), w.y), mix(mix(G(0,0,1), G(1,0,1), w.x), mix(G(0,1,1), G(1,1,1), w.x), w.y), w.z); }
float fbm(vec3 p, int n){ float a = 0.5, r = 0.0; for (int i = 0; i < n; i++) { r += a * gn(p); p = p.zxy * 2.03 + 7.1; a *= 0.5; } return r; }
float ridge(vec3 p, int n){ float a = 0.5, r = 0.0; for (int i = 0; i < n; i++) { float q = 1.0 - abs(gn(p)) * 2.0; r += a * q * q; p = p.zxy * 2.07 + 3.7; a *= 0.5; } return r; }
// F1, F2, id of nearest cell
vec3 cell(vec3 p){ ivec3 i = ivec3(floor(p)); vec3 f = fract(p); vec3 r = vec3(9.0, 9.0, 0.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) { ivec3 g = ivec3(x, y, z); vec3 h = h3(i + g), d = vec3(g) + h - f; float q = dot(d, d);
    if (q < r.x) r = vec3(q, r.x, fract(h.x * 7.13 + h.y * 3.7)); else if (q < r.y) r.y = q; }
  return vec3(sqrt(r.xy), r.z); }
int wrap(int a, int n){ return ((a % n) + n) % n; }
float pgn(vec2 p, ivec2 n, int seed){ ivec2 i = ivec2(floor(p)); vec2 f = fract(p), w = f*f*f*(f*(f*6.0-15.0)+10.0);
  #define PG(X,Y) dot(h3(ivec3(wrap(i.x + X, n.x), wrap(i.y + Y, n.y), seed)).xy * 2.0 - 1.0, f - vec2(X,Y))
  return 1.4 * mix(mix(PG(0,0), PG(1,0), w.x), mix(PG(0,1), PG(1,1), w.x), w.y); }
float pfbm(vec2 p, ivec2 n, int o, int seed){ float a = 0.5, r = 0.0; for (int i = 0; i < o; i++) { r += a * pgn(p, n, seed + i); p *= 2.0; n *= 2; a *= 0.5; } return r; }
vec3 pcell(vec2 p, ivec2 n, int seed){ ivec2 i = ivec2(floor(p)); vec2 f = fract(p); vec3 r = vec3(9.0, 9.0, 0.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) { ivec2 g = i + ivec2(x, y); vec3 h = h3(ivec3(wrap(g.x, n.x), wrap(g.y, n.y), seed)); vec2 d = vec2(x, y) + h.xy - f; float q = dot(d, d);
    if (q < r.x) r = vec3(q, r.x, h.z); else if (q < r.y) r.y = q; }
  return vec3(sqrt(r.xy), r.z); }
float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
float smax(float a, float b, float k){ return -smin(-a, -b, k); }
float ss(float a, float b, float x){ return smoothstep(a, b, x); }
float gauss(float x, float w){ x /= w; return exp(-x * x); }
`;
