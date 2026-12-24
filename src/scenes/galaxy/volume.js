// Light and dust of the disc, the bar and the bulge, marched through a thin slab.
import { BAR, MAP_HALF } from './map.js';

/** Time running backwards, shared by the volume and the stars. The inner disc turns faster, so rewinding opens the arms. */
export const REWIND = /* glsl */ `
uniform float uWind;   // angle by which the disc is turned back
float turnBack(float R) { R *= R; return uWind * (1.0 - 0.8 * log(sqrt(R * R + 38000.0) / 400.0)); }
vec2 turned(vec2 xz, float a) { float c = cos(a), s = sin(a); return vec2(xz.x * c - xz.y * s, xz.x * s + xz.y * c); } // a > 0: the way the Galaxy turns
`;

export const MARCH = /* glsl */ `
uniform sampler2D uMap; uniform float uTexel, uPixel, uBoost;
uniform float uDust, uMelt, uRise, uFog, uFront, uReach, uSlab; uniform vec3 uGlow;
${BAR}${REWIND}
const vec3 REDDEN = vec3(0.62, 1.0, 1.52);           // dust stops blue light more than red light
const vec3 OLD = vec3(1.0, 0.67, 0.42), CORE = vec3(1.0, 0.76, 0.47), YOUNG = vec3(0.42, 0.63, 1.0), HYDROGEN = vec3(1.0, 0.25, 0.46);
float sech2(float x) { float c = cosh(min(abs(x), 20.0)); return 1.0 / (c * c); }

vec4 march(vec3 ro, vec3 rd, float jitter, inout float depth) {
  vec2 hit = raySphere(ro, rd, vec3(0.0), uReach);
  if (hit.y < 0.0) return vec4(0.0);
  float vy = abs(rd.y) < 1e-4 ? 1e-4 : rd.y, a = (-uSlab - ro.y) / vy, b = (uSlab - ro.y) / vy;
  float t0 = max(max(hit.x, min(a, b)), 0.0), t1 = min(hit.y, max(a, b));
  if (t1 <= t0) return vec4(0.0);
  // Steps are gathered where the ray crosses the thin dust layer; for a ray lying in the disc, around the centre.
  float w = mix(0.42, 9.0, uRise) / abs(vy), flat_ = smoothstep(4.0, 24.0, w);
  float tc = clamp(mix(-ro.y / vy, -dot(ro, rd), flat_), t0, t1); w = min(w, 24.0);
  int n0 = int(mix(0.38, 1.0, max(flat_, 0.4 * uRise)) * float(STEPS)); // a ray that crosses the disc steeply needs fewer steps
  float u0 = asinh((t0 - tc) / w), du = (asinh((t1 - tc) / w) - u0) / float(n0);
  vec3 sum = vec3(0.0), T = vec3(1.0); float zs = 0.0, ws = 0.0;
  float hd = 0.22 + 5.0 * uRise, hy = 0.17 + 6.0 * uRise, ho = 1.05 + 11.0 * uRise, spread = 1.0 + 1.3 * uRise;
  float edgeOn = flat_ * smoothstep(30.0, 70.0, length(ro)); // seen from outside, exactly from the side, the thin young layer hides itself
  float thick = (0.16 + 3.0 * uRise) * (1.0 - abs(rd.y)); // details finer than the layer is thick would show as vertical curtains
  for (int i = 0; i < n0; i++) {
    float u = u0 + du * (float(i) + jitter), t = tc + w * sinh(u), dt = w * cosh(u) * du;
    vec3 p = ro + rd * t;
    vec4 n = textureLod(uNoise, p * vec3(0.19, 0.24, 0.19), 0.0), f = textureLod(uNoise, p * vec3(0.83, 0.9, 0.83) + 0.3, 0.0);
    vec3 s = p;
    if (uRise > 0.0) s += (textureLod(uNoise, p * 0.011 + 0.2, 0.0).rgb - 0.5) * vec3(26.0, 22.0, 26.0) * uRise + (n.rgb - 0.5) * 6.0 * uRise;
    vec3 core = p; core.xz = uWind > 0.0 ? turned(p.xz, turnBack(0.0)) : p.xz; core /= 1.0 + 2.2 * uRise;   // the centre swells, it does not tear
    s.xz /= spread;
    float R = length(s.xz), y = abs(s.y);
    if (uWind > 0.0) s.xz = turned(s.xz, turnBack(R));
    float lod = log2(max(t * uPixel, thick) / uTexel + 1.0) + uMelt * 5.0;
    vec4 m = textureLod(uMap, s.xz * ${(0.5 / MAP_HALF).toFixed(7)} + 0.5, lod);

    // Dust: thin, torn into clouds, a few plumes standing above the disc.
    float torn = 0.2 + 3.4 * sq(smoothstep(0.15, 0.95, n.b * 0.65 + f.g * 0.45));
    float lift = hd * (0.55 + 2.6 * n.r * n.r);
    float kd = m.g * uDust * (1.0 - uMelt) * torn * exp(-abs(s.y + (n.r - 0.5) * 0.9) / lift) / (2.0 * lift);
    // Light.
    float disc = exp(-R / 8.6) * (1.0 - smoothstep(44.0, 60.0, R));
    float inner = 0.0;
    float rc = dot(core, core);
    if (rc < 600.0) {
      vec2 q = toBar(core.xz);
      float eb = length(vec3(q.x / 1.75, q.y / 1.2, core.y / 1.05));
      inner = 1.9 * exp(-1.5 * eb) + 0.03 * exp(-0.6 * eb) + 4.0 * exp(-sqrt(rc) * 3.2);
      inner += 0.19 * (1.0 - uMelt) * exp(-sq(sq(q.x / 14.5)) - 1.5 * length(vec2(q.y / 1.7, core.y))) * (0.35 + smoothstep(2.0, 11.0, abs(q.x)));
      inner *= (1.0 - 0.9 * uRise) * mix(1.0 - smoothstep(4.0, 8.0, y), 1.0, smoothstep(0.0, 0.1, uRise));
    }
    float old = 0.40 * disc * (0.5 + 0.5 * smoothstep(3.0, 17.0, R)) * (0.62 + 0.85 * m.a * (1.0 - uMelt)) * sech2(s.y / ho) / (2.0 * ho);
    float near = 1.0 - smoothstep(3.0, 24.0, t);
    float yng = m.r * mix(1.0, 0.2 + 3.2 * sq(f.b), near) * (0.55 + 0.9 * f.r) * exp(-y / hy) / (2.0 * hy);
    float hii = m.b * exp(-sq(y / 0.22)) / 0.39 * (1.0 - uMelt) * mix(1.0, 0.35, edgeOn);
    vec3 j = mix(OLD, vec3(0.95, 0.86, 0.76), smoothstep(8.0, 32.0, R)) * old + mix(YOUNG, uGlow, min(uMelt * 1.7, 1.0)) * yng * 0.55 * mix(1.0, 0.3, edgeOn) + HYDROGEN * hii * 0.6;
    j = (j * smoothstep(-0.5, 4.0, t) + CORE * inner) * uBoost;   // close to the eye, the disc breaks up into single stars
    vec3 k = REDDEN * kd;
    if (uFog > 0.0) {
      // Warm gas in broad spiral streams. The streams even out when the glow is everywhere.
      vec3 g = vec3(turned(p.xz, 1.9 * log(length(p.xz) + 12.0)), p.y * 1.6);
      float full = smoothstep(0.004, 0.08, uFog), stream = textureLod(uNoise, g.xzy * 0.012, 0.0).b * 0.72 + n.b * 0.28;
      float veil = uFog * mix(0.05 + 3.5 * sq(smoothstep(0.38, 0.8, stream)), 1.0, full);
      veil *= 1.0 - smoothstep(0.45, 1.0, length(p) / uFront + (stream - 0.5) * 1.1 * (1.0 - full));   // the glow spreads from the centre
      j += mix(vec3(1.15, 0.46, 0.16), uGlow, full) * veil; k += veil;
    }
    vec3 tr = exp(-k * dt), c = j * mix(vec3(dt), (1.0 - tr) / max(k, 1e-5), step(1e-4, k * dt));
    sum += T * c;
    float g = luma(T * c) + 1e-4 * luma(1.0 - tr); zs += g * t; ws += g;
    T *= tr;
    if (T.r < 0.004) break;
  }
  if (ws > 0.0) depth = zs / ws;
  return vec4(sum, 1.0 - luma(T));
}`;


/**
 * The volume is drawn at half resolution. This pass gives back the finest threads of the map at full resolution:
 * it multiplies the picture by (sharp map / same map as blurred by the volume), where the line of sight crosses the disc.
 */
export const SHARPEN = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o;
uniform sampler2D uMap; uniform float uTexel, uPixel, uSharp; ${REWIND} uniform mat4 uUnproject; uniform vec3 uEye;
void main() {
  o = vec4(1.0);
  vec4 h = uUnproject * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 rd = normalize(h.xyz / h.w - uEye);
  float t = -uEye.y / rd.y; vec2 xz = uEye.xz + rd.xz * t;
  if (t <= 0.0 || dot(xz, xz) > 3400.0) return;
  float lod = log2(t * uPixel / uTexel + 1.0), blurred = log2(max(t * uPixel, 0.16 * (1.0 - abs(rd.y))) / uTexel + 1.0), steep = smoothstep(0.12, 0.45, abs(rd.y));
  float bulge = 1.0 - exp(-length(xz) / 5.0);
  if (uWind > 0.0) xz = turned(xz, turnBack(length(xz)));
  vec2 uv = xz * ${(0.5 / MAP_HALF).toFixed(7)} + 0.5;
  vec4 a = textureLod(uMap, uv, max(lod - 1.2, 0.0)), b = textureLod(uMap, uv, blurred + 1.1);
  float light = (a.r + 0.45) / (b.r + 0.45);
  vec3 ratio = exp(-(a.g - b.g) * vec3(0.8, 1.2, 1.6)) * light + vec3(1.0, 0.15, 0.25) * (a.b - b.b) / (b.r + 0.6);
  o = vec4(mix(vec3(1.0), clamp(ratio, 0.25, 4.0), uSharp * steep * bulge), 1.0);
}`;
