// Shared GLSL. Import the pieces you need and concatenate them in front of your shader body.

export const COMMON = /* glsl */ `
#define PI 3.14159265359
#define TAU 6.28318530718
#define saturate(x) clamp(x, 0.0, 1.0)
float remap(float x, float a, float b, float c, float d) { return c + (d - c) * clamp((x - a) / (b - a), 0.0, 1.0); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float sq(float x) { return x * x; }
// Interleaved gradient noise, animated. Good dithering for ray marching.
float ign(vec2 px, float frame) { px += 5.588238 * mod(frame, 64.0); return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715)))); }
// Henyey-Greenstein phase function.
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5)); }
// Ray / sphere at c: distances (near, far), near > far when missed.
vec2 raySphere(vec3 ro, vec3 rd, vec3 c, float r) {
  vec3 o = ro - c; float b = dot(o, rd), h = b * b - dot(o, o) + r * r;
  if (h < 0.0) return vec2(1e9, -1e9);
  h = sqrt(h); return vec2(-b - h, -b + h);
}
// Ray / axis-aligned box.
vec2 rayBox(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax) {
  vec3 inv = 1.0 / rd, a = (bmin - ro) * inv, b = (bmax - ro) * inv, lo = min(a, b), hi = max(a, b);
  return vec2(max(max(lo.x, lo.y), lo.z), min(min(hi.x, hi.y), hi.z));
}
`;

export const NOISE = /* glsl */ `
uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 hash33i(ivec3 p) { return vec3(pcg3d(uvec3(p))) * (1.0 / 4294967295.0); }
vec3 hash33(vec3 p) { return hash33i(ivec3(floatBitsToInt(p.x), floatBitsToInt(p.y), floatBitsToInt(p.z))); }
float hash13(vec3 p) { return hash33(p).x; }
float hash12(vec2 p) { return hash33(vec3(p, 7.0)).x; }
float hash11(float p) { return hash33(vec3(p, 3.0, 5.0)).x; }
vec3 _grad(ivec3 p) { return hash33i(p) * 2.0 - 1.0; }
// Gradient noise, about -1..1.
float gnoise(vec3 x) {
  vec3 fl = floor(x), f = x - fl, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  ivec3 i = ivec3(fl); ivec2 e = ivec2(0, 1);
  return mix(
    mix(mix(dot(_grad(i + e.xxx), f - vec3(e.xxx)), dot(_grad(i + e.yxx), f - vec3(e.yxx)), u.x),
        mix(dot(_grad(i + e.xyx), f - vec3(e.xyx)), dot(_grad(i + e.yyx), f - vec3(e.yyx)), u.x), u.y),
    mix(mix(dot(_grad(i + e.xxy), f - vec3(e.xxy)), dot(_grad(i + e.yxy), f - vec3(e.yxy)), u.x),
        mix(dot(_grad(i + e.xyy), f - vec3(e.xyy)), dot(_grad(i + e.yyy), f - vec3(e.yyy)), u.x), u.y), u.z) * 1.2;
}
const mat3 _ROT = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
float fbm(vec3 p, int octaves) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < octaves; i++) { s += a * gnoise(p); p = _ROT * p * 2.03 + 17.3; a *= 0.5; }
  return s;
}
float ridged(vec3 p, int octaves) {
  float a = 0.5, s = 0.0, w = 1.0;
  for (int i = 0; i < octaves; i++) { float n = 1.0 - abs(gnoise(p)); n *= n; s += a * n * w; w = clamp(n * 1.6, 0.0, 1.0); p = _ROT * p * 2.07 + 11.1; a *= 0.5; }
  return s;
}
// Distances to the two nearest feature points.
vec2 worley(vec3 x) {
  vec3 fl = floor(x), f = x - fl; ivec3 i = ivec3(fl); vec2 d = vec2(9.0);
  for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) {
    ivec3 o = ivec3(a, b, c); vec3 r = vec3(o) + hash33i(i + o) - f; float q = dot(r, r);
    if (q < d.x) { d.y = d.x; d.x = q; } else if (q < d.y) d.y = q;
  }
  return sqrt(d);
}
vec3 curl(vec3 p) {
  const float e = 0.05; vec3 dx = vec3(e, 0, 0), dy = vec3(0, e, 0), dz = vec3(0, 0, e);
  #define _P(q) vec3(gnoise(q), gnoise(q + 31.416), gnoise(q - 47.853))
  vec3 x0 = _P(p - dx), x1 = _P(p + dx), y0 = _P(p - dy), y1 = _P(p + dy), z0 = _P(p - dz), z1 = _P(p + dz);
  return vec3(y1.z - y0.z - z1.y + z0.y, z1.x - z0.x - x1.z + x0.z, x1.y - x0.y - y1.x + y0.x) / (2.0 * e);
}
`;

/**
 * fbm() and ridged() for many points at once. Drivers copy a noise function at every place it is called, and compiling a dozen copies
 * can take a second; here there is one copy, in one loop. Fill AT (position) and OCT (octaves), call batch(n), read FB and RI.
 */
export const BATCH = /* glsl */ `
  vec3 AT[8]; int OCT[8]; float FB[8], RI[8];
  void batch(int n) {
    for (int j = 0; j < n; j++) {
      vec3 p = AT[j], pr = AT[j]; float a = 0.5, f = 0.0, r = 0.0, w = 1.0;
      for (int o = 0; o < OCT[j] * 2; o++) {
        bool rough = (o & 1) == 1; float g = gnoise(rough ? pr : p); // each octave is read twice: once for fbm, once for ridged
        if (rough) { g = 1.0 - abs(g); g *= g; r += a * g * w; w = clamp(g * 1.6, 0.0, 1.0); pr = _ROT * pr * 2.07 + 11.1; a *= 0.5; }
        else { f += a * g; p = _ROT * p * 2.03 + 17.3; }
      }
      FB[j] = f; RI[j] = r;
    }
  }`;

export const COLOR = /* glsl */ `
// Black body colour, linear sRGB, brightest channel = 1. sat > 1 exaggerates the hue a little.
vec3 blackbody(float T, float sat) {
  float u = (0.860117757 + 1.54118254e-4 * T + 1.28641212e-7 * T * T) / (1.0 + 8.42420235e-4 * T + 7.08145163e-7 * T * T);
  float v = (0.317398726 + 4.22806245e-5 * T + 4.20481691e-8 * T * T) / (1.0 - 2.89741816e-5 * T + 1.61456053e-7 * T * T);
  float d = 2.0 * u - 8.0 * v + 4.0, x = 3.0 * u / d, y = 2.0 * v / d;
  vec3 X = vec3(x / y, 1.0, (1.0 - x - y) / y);
  vec3 c = vec3(dot(X, vec3(3.2406, -1.5372, -0.4986)), dot(X, vec3(-0.9689, 1.8758, 0.0415)), dot(X, vec3(0.0557, -0.2040, 1.0570)));
  c = max(vec3(0.0), 1.0 + (c - 1.0) * sat);
  return c / max(c.r, max(c.g, c.b));
}
`;

// One look for every star drawn as a point, in every scene.
// Vertex: gl_PointSize = starSize(flux, uPx, core); pass core to the fragment shader.
// Fragment: color * starShape(gl_PointCoord, vCore), additive blending, no depth write.
export const STAR = /* glsl */ `
// flux: linear brightness, 1 = a clearly visible star. px: device pixels per CSS pixel.
float starSize(float flux, float px, out float core) {
  float size = clamp(1.9 + 3.4 * pow(max(flux, 0.0), 0.36), 1.9, 30.0) * px;
  float s = max(size, 2.0), k = s / (1.9 * px);
  core = 3.2 * flux * (1.0 + 2.0 / (k * k)) / (0.35 + 0.65 * k); // faint stars stay crisp, bright ones grow and glow
  return s;
}
float starShape(vec2 pc, float core) {
  float r = length(pc - 0.5) * 2.0;
  if (r > 1.0) return 0.0;
  float g = exp(-r * r * 9.0) + 0.10 * pow(1.0 - r, 3.0);
  return core * g;
}
`;

export const TONEMAP = /* glsl */ `
vec3 aces(vec3 c) {
  c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0);
}
vec3 toSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
`;
