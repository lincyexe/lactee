import { COMMON, NOISE } from '../../engine/glsl.js';

// The planet is not a mesh of triangles: a rough shell is drawn, and each pixel solves ray / unit sphere itself.
// Edges stay round and smooth at any distance. Oblate planets are spheres in a squashed local space (uK = polar radius).
export const VERTEX = /* glsl */ `
uniform float uShell; out vec3 vPos;
void main() { vPos = position * uShell; gl_Position = projectionMatrix * modelViewMatrix * vec4(vPos, 1.0); }
`;

const HEAD = /* glsl */ `
precision highp float; precision highp sampler3D;
in vec3 vPos; out vec4 o;
uniform mat4 projectionMatrix, modelViewMatrix;
uniform vec3 uCam, uSun, uL, uMean; uniform vec4 uOcc[2];
uniform vec3 uGrade; uniform float uSaturation, uK, uSpin, uSunSize, uPixel, uTime, uReveal, uGain, uFade; uniform vec3 uPower;
uniform sampler2D uMap; uniform sampler3D uNoise;
${COMMON}${NOISE}

vec2 lonLat(vec3 b) { return vec2(0.5 + atan(-b.z, b.x) / TAU, 0.5 + asin(clamp(b.y, -1.0, 1.0)) / PI); }
vec3 turn(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }
struct Uv { vec2 at, dx, dy; };
Uv uvOf(vec3 b) { Uv u; u.at = lonLat(b); u.dx = dFdx(u.at); u.dy = dFdy(u.at); u.dx.x -= round(u.dx.x); u.dy.x -= round(u.dy.x); return u; }
vec4 tex(sampler2D s, Uv u, vec2 shift) { return textureGrad(s, u.at + shift, u.dx, u.dy); }
// Light left at p by the two bodies that may stand in front of the Sun, with a soft edge.
float occluded(vec3 p) {
  float s = 1.0;
  for (int i = 0; i < 2; i++) {
    if (uOcc[i].w <= 0.0) continue;
    vec3 q = uOcc[i].xyz - p; float along = dot(q, uSun);
    if (along > 0.0) { float pen = along * uSunSize + 0.02 * uOcc[i].w; s *= smoothstep(uOcc[i].w - pen, uOcc[i].w + pen, length(q - uSun * along)); }
  }
  return s;
}
// Lambert's cosine for a Sun that is a disc, not a point.
float cosine(float mu) { float s = max(uSunSize, 0.004); return 0.5 * (mu + sqrt(mu * mu + s * s)) * smoothstep(-2.0 * s, s, mu); }
`;

// Single scattering. Optical depth towards the Sun: closed form of the Chapman function (C. Schueler, GPU Pro 3).
const AIR = /* glsl */ `
uniform vec3 uRay, uOzone, uMie, uTint; uniform float uG, uHr, uHm;
float chapman(float X, float h, float c) {
  float k = sqrt(X + h);
  if (c >= 0.0) return k / (k * c + 1.0) * exp(-h);
  float x0 = sqrt(max(1.0 - c * c, 0.0)) * (X + h);
  return 2.0 * sqrt(x0) * exp(min(X - x0, 30.0)) - k / (1.0 - k * c) * exp(-h);
}
vec3 sunlight(vec3 p) {
  float r = length(p), h = max(r - 1.0, 0.0), c = clamp(dot(p, uSun) / r + uSunSize * 0.5, -1.0, 1.0);
  return exp(-min((uRay + uOzone) * chapman(1.0 / uHr, h / uHr, c) + uMie * chapman(1.0 / uHm, h / uHm, c), vec3(60.0)));
}
vec3 air(vec3 ro, vec3 rd, float t0, float t1, out vec3 through) {
  const int N = AIR_STEPS;
  float dt = (t1 - t0) / float(N), c = dot(rd, uSun); vec3 tau = vec3(0.0), sum = vec3(0.0), soft = vec3(0.0);
  float ph = 0.75 * (1.0 + c * c) * 0.25, hg1 = PI * mix(hg(c, uG), hg(c, -0.2), 0.25);
  for (int i = 0; i < N; i++) {
    vec3 p = ro + rd * (t0 + (float(i) + 0.5) * dt); float h = max(length(p) - 1.0, 0.0);
    vec3 dr = exp(-h / uHr) / uHr * uRay * dt, dm = exp(-h / uHm) / uHm * uMie * dt, step = dr * (1.0 + uOzone / max(uRay, 1e-4)) + dm;
    vec3 sun = sunlight(p), T = exp(-tau - step * 0.5);
    sum += T * sun * (dr * ph + dm * uTint * hg1);
    soft += T * pow(sun, vec3(0.35)) * (dr + dm * uTint) * 0.035; // light scattered more than once: weak, reaches past the terminator
    tau += step;
  }
  through = exp(-tau);
  return (sum + soft * (0.2 + 0.8 * saturate(dot(normalize(ro + rd * min(t1, max(-dot(ro, rd), 0.0))), uSun) * 3.0 + 0.6))) * uPower;
}
`;

const RINGS = /* glsl */ `
uniform vec2 uNear;
float rim; // coverage of a pixel by the outer or inner edge of the rings
float umbra, umbraW; // distance to the axis of the shadow of the globe, and how much it changes across a pixel
float line(float x) { float i = floor(x), f = x - i; f = f * f * (3.0 - 2.0 * f); return mix(hash11(i), hash11(i + 1.0), f) - 0.5; }
#if RINGS == 1
uniform sampler2D uRing; uniform vec2 uRingMap;
// Optical depth and reflectance at radius r. w = width of a pixel on the ring, in planet radii.
float ringTau(float r, float w, out vec3 hue) {
  float u = (r - uRingMap.x) / (uRingMap.y - uRingMap.x);
  hue = vec3(0.0);
  rim = saturate((uRingMap.y - r) / w + 0.5) * saturate((r - uRingMap.x) / w + 0.5);
  if (rim <= 0.0) return 0.0;
  vec4 c = textureGrad(uRing, vec2(clamp(u, 0.001, 0.999), 0.5), vec2(w / (uRingMap.y - uRingMap.x), 0.0), vec2(0.0));
  float a = pow(c.a, 1.8) * 0.97, tau = -log(1.0 - a);
  float fine = line(r * 230.0) * 0.7 * smoothstep(0.006, 0.001, w) + line(r * 760.0 + 9.0) * 0.7 * smoothstep(0.0018, 0.0004, w) + line(r * 2900.0) * 0.6 * smoothstep(0.0005, 0.0001, w);
  tau *= exp(fine * 0.9);
  vec3 tan_ = c.rgb / max(luma(c.rgb), 0.02);
  hue = mix(vec3(1.0, 0.89, 0.745), tan_, 0.12) * mix(0.34, 0.68, smoothstep(0.35, 0.95, c.a)) * mix(0.66, 1.10, smoothstep(0.32, 0.80, luma(c.rgb))) * (1.0 + fine * 0.5);
  return tau * uReveal;
}
#else
// The ten narrow rings of Uranus: radius and width. Widths are stretched to stay visible, then dimmed to keep the total light right.
const vec3 LANES[10] = vec3[10](vec3(1.637, .0012, .5), vec3(1.652, .0012, .5), vec3(1.666, .0012, .5), vec3(1.750, .0022, .7), vec3(1.786, .0022, .7),
  vec3(1.834, .0010, .6), vec3(1.863, .0016, .8), vec3(1.900, .0020, .8), vec3(1.957, .0008, .2), vec3(2.006, .0085, 1.6));
float ringTau(float r, float w, out vec3 hue) {
  float cover = 0.0; rim = 1.0; hue = vec3(0.105, 0.102, 0.098);
  for (int i = 0; i < 10; i++) {
    float half_ = max(LANES[i].y, w * 1.1) * 0.5;
    cover += LANES[i].z * LANES[i].y / (2.0 * half_) * smoothstep(half_ + w * 0.6, max(half_ - w * 0.6, 0.0), abs(r - LANES[i].x));
  }
  return cover * 1.5 + 0.004 * smoothstep(1.55, 1.7, r) * smoothstep(2.02, 1.98, r);
}
#endif
float filtered(float x) { return abs(x) < 0.01 ? 1.0 - 0.5 * x : (1.0 - exp(-x)) / x; }
// Light seen from the ring at local point q. rgb is already multiplied by the opacity a.
vec4 ring(vec3 q, float w, vec3 rd, float t) {
  vec3 hue; float tau = ringTau(length(q.xz), w, hue);
  if (tau <= 0.0) return vec4(0.0);
  float mu = max(abs(rd.y), 0.004), mu0 = max(abs(uL.y), 0.02), a = 1.0 - exp(-min(tau / mu, 40.0)), c = dot(rd, uL);
  // Single scattering in a flat layer (Chandrasekhar): the lit face reflects, the other one only lets light filter through.
  float lit = rd.y * uL.y < 0.0
    ? 0.72 * mu0 / (mu0 + mu) * (1.0 - exp(-min(tau * (1.0 / mu0 + 1.0 / mu), 40.0)))
    : 1.6 * exp(-min(tau / mu0, 40.0)) * tau / mu * filtered(clamp(tau * (mu0 - mu) / (mu * mu0), -30.0, 40.0));
  float along = dot(q, uSun), pen = 0.004 + abs(along) * uSunSize + umbraW, shade = along > 0.0 ? 1.0 : smoothstep(1.0 - pen, 1.0 + pen, umbra);
  float phase = 0.85 + 0.35 * smoothstep(-0.2, -1.0, c) + 2.0 * hg(c, 0.72) * exp(-tau * 0.8);
  vec3 col = hue * (lit * phase * shade * occluded(q) * 1.3 + a * 0.004 * uGain) * uPower;
  float close_ = smoothstep(uNear.x, uNear.y, t);
  return vec4(col, a) * close_ * rim * smoothstep(1.1, 0.25, w);
}
float ringShade(vec3 p, float foot) { // foot: size of a pixel; a low Sun stretches the shadow, and the pixel with it
  float t = -p.y / uSun.y;
  if (t <= 0.0) return 1.0;
  vec3 hue; float tau = ringTau(length((p + uSun * t).xz), 0.004 + t * uSunSize + foot * (1.0 + 1.0 / max(abs(uSun.y), 0.02)), hue);
  return mix(1.0, exp(-tau / max(abs(uL.y), 0.06)), rim);
}
`;

const ROCK = /* glsl */ `
uniform sampler2D uNormals, uTile; uniform float uRelief, uCraters, uLunar;
float shine;
vec3 tile(vec3 b, vec3 n, float f) { // slope of the crater tile, projected along the three axes
  vec3 w = pow(abs(n), vec3(6.0)); w /= w.x + w.y + w.z;
  vec4 x = texture(uTile, b.zy * f), y = texture(uTile, b.xz * f + 0.31), z = texture(uTile, b.xy * f + 0.67);
  shine = x.b * w.x + y.b * w.y + z.b * w.z;
  return vec3(0.0, x.g, x.r) * w.x + vec3(y.r, 0.0, y.g) * w.y + vec3(z.r, z.g, 0.0) * w.z;
}
// Light sent back by dusty ground: between Lommel-Seeliger (the full Moon looks flat) and Lambert.
float ground(float mu0, float mu) { return mu0 * mix(1.0, 2.0 / max(mu0 + mu, 0.12), uLunar); }
`;

const SURFACE = {
  ROCK: /* glsl */ `
${ROCK}
vec3 surface(vec3 p, vec3 b, Uv u, vec3 N, vec3 E, vec3 A, vec3 V, float foot) {
  vec3 c = tex(uMap, u, vec2(0.0)).rgb, n = N;
  #ifdef HAS_NORMALS
    vec3 m = tex(uNormals, u, vec2(0.0)).xyz * 2.0 - 1.0;
    n = normalize(N + (E * m.x + A * m.y) / max(m.z, 0.2) * uRelief * uReveal);
  #else
    // No height map: brighter means facing the Sun in these mosaics, so the picture itself gives a hint of relief.
    vec2 e = vec2(0.6 / 4096.0, 0.6 / 2048.0);
    float gx = luma(tex(uMap, u, vec2(e.x, 0.0)).rgb) - luma(tex(uMap, u, vec2(-e.x, 0.0)).rgb), gy = luma(tex(uMap, u, vec2(0.0, e.y)).rgb) - luma(tex(uMap, u, vec2(0.0, -e.y)).rgb);
    n = normalize(N - (E * gx + A * gy) * uRelief * 1.6 * uReveal);
  #endif
  if (uCraters > 0.0) {
    float patch_ = 0.45 + 0.9 * texture(uNoise, b * 1.7).r;
    vec3 g = tile(b, b, 6.0); float s = shine;
    g += tile(b.yzx, b.yzx, 29.0).zxy * 0.8; s += shine * 0.7;
    g = turn(g, uSpin) * uCraters * patch_;
    n = normalize(n - (g - N * dot(g, N)));
    c *= 1.0 + s * 0.16 * uCraters;
  }
  c = mix(uMean, max(mix(vec3(luma(c)), c, uSaturation), 0.0) * uGrade * uGain, uReveal);
  float g0 = dot(N, uL), mu0 = max(dot(n, uL), 0.0) * smoothstep(-0.02, 0.10, g0 + uSunSize), mu = max(dot(N, V), 0.0);
  vec3 light = vec3(ground(mu0, mu));
  #ifdef AIR
    light *= sunlight(p * 1.0005); light += uMean * 0.05 * smoothstep(-0.12, 0.3, g0);
  #endif
  return c * (light * occluded(p) + 0.0012) * uPower;
}`,

  VENUS: /* glsl */ `
vec3 surface(vec3 p, vec3 b, Uv u, vec3 N, vec3 E, vec3 A, vec3 V, float foot) {
  float lat = asin(clamp(b.y, -1.0, 1.0));
  vec3 q = b * vec3(1.6, 4.5, 1.6); float w = texture(uNoise, q * 0.23).r - 0.5;
  vec2 bend = vec2(w * 0.010, (texture(uNoise, q * 0.31 + 0.4).r - 0.5) * 0.004);
  float m = luma(tex(uMap, u, bend).rgb), fine = texture(uNoise, q * 0.9 + w).r - 0.5 + 0.6 * (texture(uNoise, q * 2.7 + w * 2.0).r - 0.5);
  m = (m - 0.52) * 2.3 + fine * 0.10 * smoothstep(0.02, 0.003, foot);
  // In visible light the cloud deck is almost plain cream; the dark marks absorb blue first.
  vec3 c = vec3(0.90, 0.80, 0.625) * (1.0 + uReveal * m * vec3(0.38, 0.52, 0.80)) * mix(1.0, 1.05, smoothstep(0.9, 1.4, abs(lat)));
  float g0 = dot(N, uL), mu = max(dot(N, V), 0.0), s = 0.16;
  float mu0 = 0.5 * (g0 + sqrt(g0 * g0 + s * s)) * smoothstep(-0.32, 0.12, g0); // light seeps through the haze beyond the terminator
  float k = 0.90, lit = pow(mu0, k) * pow(max(mu, 0.05), k - 1.0) * mix(0.62, 1.0, pow(mu, 0.5));
  vec3 warm = mix(vec3(1.0, 0.72, 0.42), vec3(1.0), smoothstep(-0.05, 0.42, g0));
  return c * lit * warm * occluded(p) * uPower * 0.95;
}`,

  EARTH: /* glsl */ `
uniform sampler2D uClouds, uNight, uWater, uNormals; uniform float uRelief, uCloudTurn, uCloudGain, uLights, uDry, uScorch, uEmber;
const float DECK = 0.0032; // height of the clouds
Uv cu; vec3 cp;
float deck(vec3 q, Uv u, vec2 shift, float foot) {
  float c = tex(uClouds, u, shift).r;
  float n = texture(uNoise, q * 5.3).a - 0.42 + (texture(uNoise, q * 17.0).a - 0.42) * 0.6 * smoothstep(0.006, 0.0015, foot);
  return saturate(c * 1.3 + n * 0.55 * c * (1.0 - c) * 2.0 - 0.02);
}
vec3 surface(vec3 p, vec3 b, Uv u, vec3 N, vec3 E, vec3 A, vec3 V, float foot) {
  vec3 c = tex(uMap, u, vec2(0.0)).rgb, m = tex(uNormals, u, vec2(0.0)).xyz * 2.0 - 1.0;
  float water = tex(uWater, u, vec2(0.0)).r * uReveal;
  c = mix(uMean, c, uReveal);
  c = max(mix(vec3(luma(c)), c, uSaturation), 0.0) * uGrade;
  c = mix(c * 1.18, mix(c, vec3(0.006, 0.020, 0.052), 0.55), water);
  c *= 1.0 + (texture(uNoise, b * 14.0).a - 0.45) * 0.30 * (1.0 - water) * smoothstep(0.004, 0.0008, foot);
  vec3 n = normalize(N + (E * m.x + A * m.y) / max(m.z, 0.2) * uRelief * (1.0 - water) * uReveal);
  float ember = 0.0;
  #ifdef FATE
    float h1 = texture(uNoise, b * 0.62).r, h2 = texture(uNoise, b * 2.3).r, h3 = texture(uNoise, b * 8.0).r, land = h1 * 0.6 + h2 * 0.28 + h3 * 0.12;
    float low = smoothstep(uDry * 0.62 + 0.18, uDry * 0.62 + 0.24, 1.02 - land); // the sea shrinks towards its deepest basins
    float sea = water * mix(1.0, low, smoothstep(0.0, 0.15, uDry)) * step(uDry, 0.999);
    vec3 salt = mix(vec3(0.30, 0.23, 0.16), vec3(0.62, 0.56, 0.47), smoothstep(0.42, 0.62, h2 * 0.6 + h3 * 0.4));
    vec3 dust = mix(vec3(0.20, 0.115, 0.06), vec3(0.42, 0.27, 0.15), saturate(luma(c) * 2.4 + h3 * 0.5));
    c = mix(mix(c, dust, smoothstep(0.0, 0.7, uDry) * (1.0 - water)), salt, (water - sea) * smoothstep(0.0, 0.2, uDry)); water = sea;
    if (uScorch > 0.0) {
      vec3 q = b * 7.0 + (texture(uNoise, b * 1.3).rga - 0.5) * 1.6; vec2 w1 = worley(q), w2 = worley(q * 3.1 + 7.0);
      float e1 = w1.y - w1.x, e2 = w2.y - w2.x, crack = smoothstep(0.075, 0.0, e1) + 0.6 * smoothstep(0.10, 0.0, e2) * smoothstep(0.55, 0.40, h2);
      vec3 slag = mix(vec3(0.030, 0.024, 0.021), vec3(0.105, 0.080, 0.062), saturate(h3 * 1.3 - 0.2 + (h2 - 0.5)));
      vec3 g = normalize(vec3(texture(uNoise, b * 6.0 + 0.02).r, texture(uNoise, b * 6.0 + 0.35).r, texture(uNoise, b * 6.0 + 0.7).r) - 0.5) * 0.3;
      n = normalize(mix(n, N + turn(g, uSpin) - N * crack * 0.2, uScorch));
      c = mix(c, slag * (1.0 - 0.6 * saturate(crack)), uScorch);
      ember = saturate(crack) * uScorch * smoothstep(0.35, 0.65, h1 * 0.7 + h2 * 0.3);
      ember += uScorch * 0.16 * smoothstep(0.56, 0.75, h1);
    }
  #endif
  float g0 = dot(N, uL), mu = max(dot(N, V), 0.0), day = smoothstep(-0.03, 0.10, g0 + uSunSize);
  vec3 sun = sunlight(p * 1.0004) * occluded(p);
  // Clouds: their shadow on the ground, then the deck itself, seen slightly shifted because it floats above.
  float cg = uReveal * uCloudGain, cl = deck(b, cu, vec2(0.0), foot) * cg;
  vec2 to = vec2(dot(uL, E), dot(uL, A)) / vec2(TAU * max(length(p.xz), 0.05), PI);
  float shade = deck(b, u, vec2(uCloudTurn, 0.0) + to * DECK * 1.4 / max(g0, 0.16), 1.0) * cg;
  float mu0 = max(dot(n, uL), 0.0) * day;
  vec3 sky = uRay * 0.45 * smoothstep(-0.15, 0.5, g0);
  vec3 col = c * (sun * cosine(mu0) * (1.0 - 0.72 * shade) + sky);
  // Glint: the Sun mirrored by a rough sea.
  vec3 H = normalize(V + uL); float swell = texture(uNoise, b * 3.0 + uTime * 0.002).r, rough = mix(0.20, 0.32, swell), a2 = sq(rough * rough * 2.0 + 0.012);
  float nh = max(dot(N, H), 0.0), D = a2 / (PI * sq(nh * nh * (a2 - 1.0) + 1.0)), F = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
  col += water * sun * D * F * saturate(g0 * 4.0) / (4.0 * max(mu, 0.15)) * PI * 0.55 * (1.0 - shade) * (0.75 + 0.5 * swell);
  // City lights, on the dark side only, dimmed by the clouds.
  vec3 night = tex(uNight, u, vec2(0.0)).rgb; float glow = max(luma(night) - 0.012, 0.0);
  col += vec3(1.0, 0.70, 0.38) * (glow * 1.2 + glow * glow * 5.0) * uLights * uReveal * smoothstep(0.02, -0.10, g0) * (1.0 - 0.85 * cl);
  col += mix(c, vec3(0.05, 0.07, 0.12), 0.5) * 0.0028 * (1.0 - cl);
  float cl2 = deck(b, cu, to * 0.0045, foot) * cg, slope = (cl - cl2) * (1.0 - 0.6 * saturate(g0));
  float lit = cosine(max(g0 + 0.01, 0.0)) * smoothstep(-0.05, 0.10, g0 + uSunSize) * clamp(1.0 + slope * 1.6, 0.35, 1.5);
  vec3 white = vec3(0.86) * (sunlight(cp) * occluded(p) * lit * mix(0.86, 1.08, cl) + sky * 1.4) + vec3(0.5, 0.65, 1.0) * 0.0035;
  col = mix(col, white, cl * 0.96);
  #ifdef FATE
    return col * uPower + mix(vec3(1.0, 0.09, 0.008), vec3(1.0, 0.38, 0.06), ember) * ember * ember * uEmber;
  #endif
  return col * uPower;
}
// Aurora oval: a thin green curtain around the magnetic pole, only over the night side.
vec3 aurora(vec3 ro, vec3 rd, float t0, float t1, vec3 L) {
  vec3 pole = normalize(vec3(0.05, 0.985, 0.16)), sum = vec3(0.0); const int N = 10; float dt = (t1 - t0) / float(N);
  for (int i = 0; i < N; i++) {
    vec3 p = ro + rd * (t0 + (float(i) + 0.5) * dt); float r = length(p), h = r - 1.0;
    vec3 q = p / r, b = turn(q, -uSpin); float m = abs(dot(b, pole)), lat = asin(m);
    float wave = texture(uNoise, vec3(b.xz * 1.3, uTime * 0.004)).r - 0.5, rays = texture(uNoise, vec3(b.xz * 7.0 + wave, uTime * 0.012)).b;
    float oval = exp(-sq((lat - 1.17 - wave * 0.10) / 0.022)) * (0.25 + 1.3 * rays), dark = smoothstep(0.05, -0.30, dot(q, L));
    sum += oval * dark * dt * (vec3(0.10, 1.0, 0.38) * exp(-sq((h - 0.017) / 0.006)) + vec3(0.75, 0.12, 0.35) * 0.25 * exp(-sq((h - 0.034) / 0.011)));
  }
  return sum;
}`,

  GAS: /* glsl */ `
uniform vec3 uJets; uniform float uMinnaert;
float jet(float lat) { // east-west wind of each latitude, about -1..1
  return uJets.x * exp(-sq(lat / (0.12 + 0.2 * uJets.z))) + uJets.y * sin(lat * 21.0) * exp(-sq(lat / 1.0));
}
float ripple;
vec3 bands(vec3 b, Uv u, vec2 shift, float seed, float foot) {
  vec3 q = vec3(turn(b, -shift.x * TAU) * vec3(1.0, 2.6, 1.0));
  // Small eddies bend the map; they are strongest where two winds rub against each other.
  vec4 n1 = texture(uNoise, q * 1.9 + seed), n2 = texture(uNoise, q * 6.1 + n1.rgb * 0.2 + seed);
  float lat = asin(clamp(b.y, -1.0, 1.0)), rub = abs(jet(lat + 0.02) - jet(lat - 0.02)) * 4.0 + 0.35;
  vec2 bend = vec2(n1.r - 0.5, (n1.a - 0.42) * 0.55) * 0.0045 + vec2(n2.r - 0.5, (n2.a - 0.42) * 0.6) * 0.0020;
  ripple += 0.5 * ((n2.b - 0.32) * 0.5 + (texture(uNoise, q * 19.0 + n2.rgb * 0.35).r - 0.5) * smoothstep(0.004, 0.0008, foot) + (texture(uNoise, q * vec3(43.0, 60.0, 43.0) + n2.rgb * 0.8).r - 0.5) * 0.8 * smoothstep(0.0013, 0.0004, foot)) * min(rub, 1.4);
  return tex(uMap, u, shift + bend * min(rub, 1.6)).rgb;
}
vec3 surface(vec3 p, vec3 b, Uv u, vec3 N, vec3 E, vec3 A, vec3 V, float foot) {
  // Two copies of the map drift with the winds and fade into each other before either is stretched too far.
  float lat = asin(clamp(b.y, -1.0, 1.0)), t = uTime / 46.0, f1 = fract(t), f2 = fract(t + 0.5), w = abs(f1 * 2.0 - 1.0), v = jet(lat) * 0.0016;
  ripple = 0.0;
  vec3 c = mix(bands(b, u, vec2(-(f1 - 0.5) * v, 0.0), 0.0, foot), bands(b, u, vec2(-(f2 - 0.5) * v, 0.0), 0.5, foot), w);
  c = mix(uMean, c, uReveal);
  c = max(mix(vec3(luma(c)), c, uSaturation), 0.0) * uGrade; c *= mix(0.62, 1.06, smoothstep(0.10, 0.62, luma(c))); // the bands are softer in the map than in photographs
  c *= 1.0 + ripple * vec3(0.20, 0.26, 0.34);
  float g0 = dot(N, uL), mu0 = cosine(g0), mu = max(dot(N, V), 0.02);
  float lit = pow(mu0, uMinnaert) * pow(mu, uMinnaert - 1.0) * mix(0.55, 1.0, smoothstep(0.0, 0.55, mu));
  vec3 light = lit * sunlight(p) * occluded(p);
  #ifdef RINGS
    light *= ringShade(p, foot);
    light += vec3(1.0, 0.86, 0.66) * 0.018 * smoothstep(-0.1, 0.5, p.y * uSun.y > 0.0 ? 0.5 : abs(p.y) + 0.1) * (0.3 + mu); // rings light up the night side
  #endif
  return c * light * uGain * uPower;
}`,

  ICE: /* glsl */ `
uniform float uMinnaert, uVeil;
float streaks(vec3 b, float lat) { // thin methane clouds, stretched by the wind
  vec3 q = turn(b, uTime * 0.0006) * vec3(1.0, 9.0, 1.0); vec4 n = texture(uNoise, q * 0.42), d = texture(uNoise, q * 1.5 + n.rgb * 0.35);
  float zone = exp(-sq((lat + 0.60) / 0.16)) + 0.6 * exp(-sq((lat - 0.48) / 0.12)) + 0.35 * exp(-sq((lat + 1.18) / 0.10));
  return smoothstep(0.50, 0.86, n.r * 0.62 + d.b * 0.45 + d.a * 0.12) * zone;
}
vec3 surface(vec3 p, vec3 b, Uv u, vec3 N, vec3 E, vec3 A, vec3 V, float foot) {
  float lat = asin(clamp(b.y, -1.0, 1.0));
  vec3 q = b * vec3(1.0, 3.2, 1.0); float n = texture(uNoise, q * 0.8).r - 0.5, d = texture(uNoise, q * 3.0 + n).r - 0.5;
  float band = 0.030 * sin(lat * 9.0 + 0.6) + 0.022 * sin(lat * 23.0 + n * 2.5) + n * 0.05 + d * 0.022;
  float hood = smoothstep(0.55, 1.05, lat) * uVeil;              // Uranus: bright haze over the pole that has summer
  float m = luma(tex(uMap, u, vec2(n * 0.003, 0.0)).rgb);
  vec3 c = uMean * (1.0 + band * (1.0 - 0.45 * uVeil) * vec3(1.5, 1.0, 0.75));
  c = mix(c, vec3(0.70, 0.83, 0.82), hood * 0.42 + 0.10 * uVeil * smoothstep(0.35, 0.5, sin(lat * 14.0)) * smoothstep(0.2, 0.6, lat));
  float bright = 0.0;
  if (uVeil < 0.5) {
    // Neptune: keep only the shape of the dark storm from the map, and add white cirrus with a faint shadow.
    vec2 g = (u.at - vec2(0.545, 0.385)) / vec2(0.045, 0.034); float storm = exp(-pow(dot(g, g), 1.4));
    c *= 1.0 - storm * vec3(0.30, 0.20, 0.13);
    bright = streaks(b, lat) + 0.9 * smoothstep(0.35, 0.0, abs(length(g * vec2(0.85, 1.0)) - 1.15 + n * 0.8)) * smoothstep(0.2, -0.9, g.y) * smoothstep(0.35, 0.75, texture(uNoise, q * 2.2).b + 0.1);
    float under = streaks(normalize(b + turn(uL, -uSpin) * 0.012), lat);
    c *= 1.0 - 0.22 * saturate(under - bright);
    c = mix(c, vec3(0.86, 0.92, 0.95), saturate(bright) * 0.72);
  }
  c = mix(uMean, c, uReveal);
  float g0 = dot(N, uL), mu0 = cosine(g0), mu = max(dot(N, V), 0.02);
  float lit = pow(mu0, uMinnaert) * pow(mu, uMinnaert - 1.0) * mix(0.50, 1.0, smoothstep(0.0, 0.6, mu));
  vec3 light = lit * mix(vec3(0.86, 0.97, 1.0), vec3(1.0), smoothstep(0.0, 0.5, mu)) * occluded(p);
  #ifdef RINGS
    light *= mix(1.0, ringShade(p, foot), 0.5);
  #endif
  return c * light * uGain * uPower + c * 0.0008;
}`,
};

const MAIN = /* glsl */ `
void over(inout vec4 back, vec4 front) { back = front + back * (1.0 - front.a); }
float depthOf(vec3 p) { vec4 q = projectionMatrix * (modelViewMatrix * vec4(p, 1.0)); return q.z / q.w * 0.5 + 0.5; }
void main() {
  vec3 ro = uCam, rd = normalize(vPos - ro);
  float b = dot(ro, rd); vec3 pc = ro - b * rd; float d = length(pc), foot = max(-b, 1e-4) * uPixel;
  float th = -b - sqrt(max(1.0 - d * d, 0.0)), cover = b < 0.0 ? saturate((1.0 - d) / foot + 0.5) : 0.0;
  vec3 p = d < 1.0 ? ro + rd * th : pc / max(d, 1e-6), body = turn(p, -uSpin);
  Uv u = uvOf(body);
  vec3 L = uL, V = -normalize(rd * vec3(1.0, uK, 1.0));
  #ifdef CLOUDS
    float up = 1.0 + DECK; cp = d < up ? ro + rd * (-b - sqrt(max(up * up - d * d, 0.0))) : pc;
    vec3 cb = turn(normalize(cp), -uSpin); cu = uvOf(cb); cu.at.x += uCloudTurn;
  #endif
  vec4 col = vec4(0.0); float z = 1.0;
  #ifdef RINGS
    float tr = -ro.y / (abs(rd.y) < 1e-5 ? 1e-5 : rd.y); vec3 q = ro + rd * tr; float r = length(q.xz), w = max(fwidth(r), 1e-5);
    umbra = length(q - uSun * dot(q, uSun)); umbraW = fwidth(umbra);
    bool hasRing = tr > 0.0 && r < 2.4 && r > 1.1;
    vec4 rc = hasRing ? ring(q, w, normalize(rd * vec3(1.0, uK, 1.0)), tr) : vec4(0.0);
    bool front = tr < mix(-b, th, cover);
    if (hasRing && !front) { over(col, rc); if (rc.a > 0.3) z = depthOf(q); }
  #endif
  if (cover > 0.0) {
    vec3 N = normalize(p * vec3(1.0, 1.0 / uK, 1.0)), E = normalize(vec3(p.z, 0.0, -p.x) + vec3(1e-6, 0.0, 0.0)), A = cross(N, E);
    vec3 c = surface(p, body, u, N, E, A, V, foot);
    over(col, vec4(c, 1.0) * cover); z = depthOf(p);
  }
  #ifdef AIR
    vec2 shell = raySphere(ro, rd, vec3(0.0), 1.0 + 7.0 * max(uHr, uHm));
    if (shell.y > 0.0) {
      float t0 = max(shell.x, 0.0), t1 = mix(shell.y, max(th, t0), cover); vec3 through, s = air(ro, rd, t0, t1, through);
      col = vec4(col.rgb * through + s * occluded(p), 1.0 - (1.0 - col.a) * luma(through));
      if (cover <= 0.0 && z == 1.0 && col.a > 0.05) z = depthOf(pc);
    }
    #ifdef CLOUDS
      if (uLights > 0.0) {
        vec2 high = raySphere(ro, rd, vec3(0.0), 1.055);
        if (high.y > 0.0) { float t0 = max(high.x, 0.0); col.rgb += aurora(ro, rd, t0, mix(high.y, max(th, t0), cover), uSun) * 1.1 * uLights; }
      }
    #endif
  #endif
  #ifdef RINGS
    if (hasRing && front) { over(col, rc); if (rc.a > 0.3) z = depthOf(q); }
  #endif
  if (col.a <= 0.0 && luma(col.rgb) <= 0.0) discard;
  o = col * uFade; gl_FragDepth = clamp(z, 0.0, 1.0);
}`;

export const fragment = (kind, { hasAir, rings }) => [
  HEAD, hasAir ? AIR : '', rings ? RINGS : '', SURFACE[kind], MAIN,
].join('\n');
