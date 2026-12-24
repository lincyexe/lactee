// Light around a black hole. Unit = the radius of the horizon (Schwarzschild radius).
// Each ray follows the exact path of light: x'' = -1.5 h^2 x / r^5, with h its angular momentum.
export const LIGHT = /* glsl */ `
uniform float uDisc, uSky, uPixel, uFade;
const float R0 = 30.0;    // beyond, light is almost straight
const float RIN = 3.0;    // last stable orbit
const float ROUT = 15.0;

// One star per cell on a cube map: sharp at any zoom, and stretched into arcs by the lens.
vec3 starCell(vec3 d, float cells, float gain, int seed) {
  vec3 a = abs(d); vec2 uv; int face;
  if (a.x > a.y && a.x > a.z) { uv = d.yz / a.x; face = d.x > 0.0 ? 0 : 1; }
  else if (a.y > a.z) { uv = d.zx / a.y; face = d.y > 0.0 ? 2 : 3; }
  else { uv = d.xy / a.z; face = d.z > 0.0 ? 4 : 5; }
  vec2 g = (uv * 0.5 + 0.5) * cells; ivec2 id = ivec2(floor(g));
  vec3 h = hash33i(ivec3(id, face * 77 + seed)), k = hash33i(ivec3(id + 913, face * 31 + seed));
  vec2 q = (fract(g) - 0.15 - 0.7 * h.xy) * 2.0 / cells;
  q /= 1.0 + 0.5 * dot(uv, uv);
  float flux = gain * min(pow(h.z + 1e-4, -0.62) - 0.9, 26.0), w = uPixel * (0.75 + 0.18 * sqrt(flux));
  float T = k.x < 0.72 ? mix(2700.0, 5200.0, k.y) : mix(8000.0, 22000.0, k.y);
  return blackbody(T, 1.35) * flux * exp(-dot(q, q) / (w * w));
}
vec3 sky(vec3 d) {
  vec4 n = texture(uNoise, d * 0.42 + 0.3), m = texture(uNoise, d * 1.7 + n.rgb * 0.2);
  float dust = smoothstep(0.42, 0.72, n.r * 0.7 + m.r * 0.3);
  vec3 c = starCell(d, 26.0, 0.9, 1) + starCell(d, 62.0, 0.32, 2) + starCell(d, 140.0, 0.13, 3);
  vec3 haze = mix(vec3(0.005, 0.003, 0.002), vec3(0.036, 0.017, 0.008), smoothstep(0.35, 0.7, n.g * 0.6 + m.b * 0.5));
  return (c * mix(1.0, 0.16, dust) + haze * (1.0 - 0.8 * dust)) * uSky;
}

// Matter turning around the hole. Two copies of the pattern take turns, so that it never winds up.
float gas(float r, float phi) {
  float speed = 5.0 * sqrt(0.5 / (r * r * r)), s = 0.0, l = log(r);
  for (int k = 0; k < 2; k++) {
    float c = fract(uTime / 46.0 + float(k) * 0.5), a = (phi - speed * (c - 0.5) * 46.0) / TAU, id = float(k) * 0.41;
    vec4 n = texture(uNoise, vec3(l * 0.9, a, 0.17 + id));
    vec4 m = texture(uNoise, vec3(l * 3.4 + n.r * 0.5, a * 2.0 + n.g * 0.12, 0.63 + id));
    vec4 f = texture(uNoise, vec3(l * 11.0 + m.r * 0.6, a * 4.0 + n.b * 0.1, 0.39 + id));
    float v = 0.55 * smoothstep(0.30, 0.78, n.r) + 0.75 * m.b * m.b + 0.42 * f.b - 0.16;
    s += max(v, 0.0) * (1.0 - abs(2.0 * c - 1.0));
  }
  return s;
}

void disc(vec3 a, vec3 b, vec3 v, inout vec3 sum, inout float T) {
  float dy = b.y - a.y, s = abs(dy) > 1e-5 ? clamp(-a.y / dy, 0.0, 1.0) : 0.5;
  vec3 p = mix(a, b, s); float r = length(p.xz);
  if (r < RIN * 0.92 || r > ROUT) return;
  float H = 0.024 * r;
  // Exact amount of a Gaussian layer crossed by this step, whatever its length.
  float cross = 0.886 * abs(tanh(1.2 * b.y / H) - tanh(1.2 * a.y / H)) / max(abs(dy), 1e-4) * length(b - a);
  if (cross < 1e-4) return;
  float edge = smoothstep(RIN * 0.92, RIN * 1.3, r) * smoothstep(ROUT, ROUT * 0.35, r);
  float g = gas(r, atan(p.z, p.x)), density = edge * (0.012 + 1.9 * g * g * g * g);
  // Speed of the gas, Doppler shift and gravitational redshift.
  float beta = sqrt(0.5 / (r - 1.0)), mu = dot(normalize(vec3(-p.z, 0.0, p.x)), -normalize(v));
  float shift = sqrt(1.0 - beta * beta) / (1.0 - beta * mu) * sqrt(1.0 - 1.0 / r);
  float heat = 5600.0 * pow(RIN / r, 0.62) * pow(shift, 0.8);
  vec3 c = blackbody(clamp(heat, 1400.0, 14000.0), 1.2) * pow(shift, 2.6) * pow(RIN / r, 1.5) * (0.12 + 1.9 * g * g);
  float alpha = 1.0 - exp(-density * min(cross, 6.0) * 1.15);
  sum += T * c * 1.9 * alpha * uDisc; T *= 1.0 - alpha * 0.85;
}

vec4 march(vec3 ro, vec3 rd, float jitter, inout float depth) {
  float d = length(ro);
  vec3 up = ro / d, x = ro, v = dot(rd, up) * up; v += (rd - v) / sqrt(1.0 - 1.0 / d); // what a still observer sees
  depth = d * 40.0;
  if (d > R0) {
    vec2 hit = raySphere(ro, rd, vec3(0.0), R0);
    float along = -dot(ro, rd);
    if (hit.y < 0.0 || along < 0.0) {
      vec3 near = ro + rd * max(along, 0.0); float b = length(near);
      return vec4(sky(normalize(rd - near / b * (along > 0.0 ? 2.0 / b : 0.0))) * uFade, 1.0);
    }
    x = ro + rd * hit.x; v = rd;
  }
  vec3 L = cross(x, v), sum = vec3(0.0); float h2 = dot(L, L), T = 1.0; bool hole = false;
  for (int i = 0; i < STEPS; i++) {
    float r2 = dot(x, x), r = sqrt(r2), dl = clamp(0.105 * (r - 0.55), 0.035, 2.8);
    if (i == 0) dl *= 0.3 + 0.7 * jitter;
    vec3 w = v - 0.75 * h2 * x / (r2 * r2 * r) * dl, y = x + w * dl;
    float q2 = dot(y, y), q = sqrt(q2);
    disc(x, y, w, sum, T);
    v = w - 0.75 * h2 * y / (q2 * q2 * q) * dl; x = y;
    if (q < 1.03) { hole = true; break; }
    if ((q > R0 && dot(x, v) > 0.0) || T < 0.01) break;
  }
  if (T < 0.6) depth = d;
  if (!hole) sum += T * sky(normalize(v));
  return vec4(sum * uFade, 1.0);
}
`;
