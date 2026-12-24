// GLSL3 shaders for Lactée merger scenes:
// Catmull-Rom snapshot interpolation, diffuse light + depth MRT,
// order-independent Beer-Lambert ridged dust filaments, instanced flow-aligned stars (STAR chunk),
// clumpy power-law HII knots, Sérsic galactic cores, and distant background galaxies.

import { COMMON, COLOR, STAR } from '../../engine/glsl.js';

const TRACER_COMMON = /* glsl */ `
uniform highp sampler2DArray uSnap;
uniform sampler2D uMeta0;
uniform sampler2D uMeta1;
uniform int uTexW;
uniform float uSnapMax;
uniform float uP;
uniform float uShotMode; // 0 = enceladus, 1 = andromeda
uniform float uMerged;
uniform float uBound1;
uniform float uTime;
uniform float uReduced;

void sampleTracer(int id, out vec3 pos, out vec3 vel, out float burst, out vec4 m0, out vec4 m1) {
  ivec2 uv = ivec2(id % uTexW, id / uTexW);
  m0 = texelFetch(uMeta0, uv, 0);
  m1 = texelFetch(uMeta1, uv, 0);

  float u = clamp(uP, 0.0, 1.0) * uSnapMax;
  int iMax = int(uSnapMax);
  int i1 = clamp(int(floor(u)), 0, iMax - 1);
  float t = clamp(u - float(i1), 0.0, 1.0);
  int i0 = max(i1 - 1, 0);
  int i2 = min(i1 + 1, iMax);
  int i3 = min(i1 + 2, iMax);

  vec4 p0 = texelFetch(uSnap, ivec3(uv, i0), 0);
  vec4 p1 = texelFetch(uSnap, ivec3(uv, i1), 0);
  vec4 p2 = texelFetch(uSnap, ivec3(uv, i2), 0);
  vec4 p3 = texelFetch(uSnap, ivec3(uv, i3), 0);

  float t2 = t * t;
  float t3 = t2 * t;
  vec4 a = 2.0 * p1;
  vec4 b = p2 - p0;
  vec4 c = 2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3;
  vec4 d = -p0 + 3.0 * p1 - 3.0 * p2 + p3;

  vec4 val = 0.5 * (a + b * t + c * t2 + d * t3);
  vec4 deriv = 0.5 * (b + 2.0 * c * t + 3.0 * d * t2);

  pos = val.xyz;
  vel = deriv.xyz;
  burst = max(val.w, 0.0);
}

void flowFrame(vec3 vel, float seed, out vec3 T, out vec3 N, out vec3 B) {
  float vl = length(vel);
  T = vl > 1e-4 ? vel / vl : normalize(vec3(cos(seed * TAU), 0.25, sin(seed * TAU)));
  vec3 ref = abs(T.y) < 0.85 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  N = normalize(cross(ref, T));
  B = cross(T, N);
}

// Astronomically motivated stellar population colour.
// Enceladus: ours = blue-white to warm gold; theirs = rich coral-rose (never blown out to white).
// Andromeda: two rich spirals -> blue-white starbursts -> warm antique-gold elliptical + shells.
vec3 populationColor(vec4 m0, vec4 m1, float burst, float seedVar) {
  float gi = m0.x;      // 0 = Milky Way, 1 = Gaia-Enceladus or Andromeda
  float comp = m0.y;    // 0 = gas/OB, 1 = bulge, 2 = disc, 3 = halo
  float temp = clamp(m0.z + (seedVar - 0.5) * 0.16, 0.0, 1.0);
  float initR = m1.y;
  float armStr = m1.z;

  if (uShotMode < 0.5) {
    // --- GAIA-ENCELADUS ---
    if (gi > 0.5) {
      // Theirs (Gaia-Enceladus): deep coral-crimson in inner structure -> warm rose-coral in outer streams/shells
      vec3 deepCoral = vec3(0.96, 0.24, 0.18);
      vec3 midCoral  = vec3(1.00, 0.42, 0.28);
      vec3 warmCoral = vec3(1.00, 0.58, 0.40);
      vec3 c = mix(deepCoral, midCoral, smoothstep(0.05, 0.55, temp));
      c = mix(c, warmCoral, smoothstep(0.55, 1.0, temp) * 0.58);
      // Keep bulge deeper coral so additive accumulation never shifts it to white during passage
      if (comp > 0.5 && comp < 1.5) c = mix(c, vec3(0.96, 0.30, 0.18), 0.55);
      return c;
    } else {
      // Ours (Young Milky Way): warm gold core -> crisp blue-white turbulent disc
      vec3 gold = blackbody(4400.0 + temp * 1200.0, 1.18);
      vec3 blueWhite = blackbody(10500.0 + temp * 11000.0, 1.38);
      float blueW = (comp > 0.5 && comp < 1.5) ? 0.05 :
                    (comp > 2.5 ? 0.32 : clamp(0.36 + 0.54 * initR + 0.22 * armStr, 0.0, 1.0));
      vec3 c = mix(gold, blueWhite, blueW);
      c = mix(c, blackbody(19000.0, 1.38), clamp(burst * 0.34, 0.0, 0.50));
      return c;
    }
  } else {
    // --- MILKY WAY + ANDROMEDA ---
    float age = smoothstep(0.66, 0.94, uP) * (0.45 + 0.55 * uMerged);
    vec3 oldGold = blackbody(3850.0 + temp * 950.0, 1.22);
    vec3 bulgeGold = blackbody(4350.0 + temp * 900.0, 1.15);
    vec3 armBlue = blackbody(10500.0 + temp * 12500.0, 1.40);
    vec3 burstHot = blackbody(24000.0, 1.35);

    vec3 spiralCol;
    if (comp > 0.5 && comp < 1.5) {
      spiralCol = bulgeGold;
    } else if (comp > 2.5) {
      spiralCol = mix(oldGold, vec3(0.84, 0.86, 0.96), 0.26);
    } else {
      float innerGold = gi > 0.5 ? smoothstep(0.20, 0.70, initR) : smoothstep(0.12, 0.52, initR);
      float youngW = clamp(innerGold * (0.44 + 0.56 * armStr) + (comp < 0.5 ? 0.32 : 0.0), 0.0, 1.0);
      spiralCol = mix(bulgeGold, armBlue, youngW);
    }

    float sb = clamp(burst * (1.0 - age * 0.96), 0.0, 1.25);
    spiralCol = mix(spiralCol, burstHot, clamp(sb * 0.62, 0.0, 0.82));

    // Final giant golden elliptical: rich warm gold core fading to soft champagne-gold outer shells
    vec3 ellipCol = mix(oldGold, blackbody(4850.0, 1.12), initR * 0.30);
    return mix(spiralCol, ellipCol, age);
  }
}

vec4 projectOrientedQuad(vec3 worldPos, vec3 vel, vec2 corner, float radiusW, float aspectStretch, out float viewDist) {
  vec4 mv = viewMatrix * vec4(worldPos, 1.0);
  viewDist = -mv.z;
  vec4 clip = projectionMatrix * mv;
  if (viewDist < 0.2) return vec4(2.0, 2.0, 2.0, 1.0);

  vec4 mv2 = viewMatrix * vec4(worldPos + normalize(vel + vec3(1e-5)) * 0.6, 1.0);
  vec4 clip2 = projectionMatrix * mv2;
  vec2 ndc0 = clip.xy / clip.w;
  vec2 ndc1 = clip2.xy / max(clip2.w, 0.05);
  vec2 dir = ndc1 - ndc0;
  float dl = length(dir);
  vec2 t2 = dl > 1e-4 ? dir / dl : vec2(1.0, 0.0);
  vec2 n2 = vec2(-t2.y, t2.x);

  float ndcY = (radiusW * projectionMatrix[1][1]) / viewDist;
  float aspect = projectionMatrix[1][1] / max(abs(projectionMatrix[0][0]), 1e-4);
  vec2 off = t2 * (corner.x * aspectStretch) + n2 * corner.y;
  off.x /= aspect;
  clip.xy += off * ndcY * clip.w;
  return clip;
}
`;

// 1. Diffuse Starlight + Luminosity-Weighted Mean Distance MRT pass
export const DIFFUSE_VERTEX = /* glsl */ `
in vec2 quadPos;
uniform int uStride;
uniform float uGain;
out vec2 vUv;
out vec3 vCol;
out float vViewDist;
out float vSeed;
out float vBurst;
${COMMON}${COLOR}${TRACER_COMMON}
void main() {
  int id = gl_InstanceID * uStride;
  vec3 pos, vel; float burst; vec4 m0, m1;
  sampleTracer(id, pos, vel, burst, m0, m1);

  float comp = m0.y;
  float initR = m1.y;
  float armStr = m1.z;
  vec3 col = populationColor(m0, m1, burst, m1.x);

  float isBulge = (comp > 0.5 && comp < 1.5) ? 1.0 : 0.0;
  float isHalo = comp > 2.5 ? 1.0 : 0.0;
  float age = uShotMode > 0.5 ? smoothstep(0.68, 0.94, uP) * (0.45 + 0.55 * uMerged) : 0.0;

  // Compact filaments in overlapping spiral discs; velvety smooth puffs in relaxed elliptical
  float radiusW = isBulge > 0.5 ? (0.42 + initR * 0.28) :
                  (isHalo > 0.5 ? 1.05 : (0.46 + initR * 0.44));
  float stretch = isBulge > 0.5 ? 1.18 : (1.58 + clamp(length(vel) * 0.58, 0.0, 1.35));

  float bright = isBulge > 0.5 ? 0.021 :
                 (isHalo > 0.5 ? 0.010 : (0.0155 + 0.020 * armStr) * (1.06 - 0.16 * initR));

  // In Andromeda's final elliptical, ease down inner bulge accumulation so the core stays rich gold (not white)
  if (uShotMode > 0.5) {
    float rWorld = length(pos);
    float coreTame = mix(1.0, 0.42 + 0.68 * smoothstep(0.6, 4.5, rWorld), age);
    bright *= coreTame;
    radiusW *= mix(1.0, 1.18, age);
    stretch = mix(stretch, 1.25 + clamp(length(vel) * 0.45, 0.0, 0.95), age);
  }

  bright *= 1.0 + burst * (1.0 - age * 0.95) * 1.10;

  // Enceladus: keep Gaia-Enceladus core rich coral (no white burnout across p=0.1..0.6)
  // while keeping stripped outer coral streams & shells luminous all the way to p=1.
  if (uShotMode < 0.5) {
    if (m0.x > 0.5) {
      float earlyPhase = 1.0 - smoothstep(0.58, 0.85, uP);
      float coreDamp = mix(1.0, 0.18 + 0.82 * smoothstep(0.10, 0.62, initR), earlyPhase);
      float bulgeDamp = isBulge > 0.5 ? mix(0.62, 0.20, earlyPhase) : 1.0;
      // Undo burst flare on Enceladus so passage through MW never blows out its coral core
      bright /= (1.0 + burst * 1.10);
      bright *= 1.52 * coreDamp * bulgeDamp;
      radiusW *= mix(1.04, 0.78, earlyPhase * isBulge);
    } else {
      if (isBulge > 0.5) bright *= 0.62;
    }
  }

  vUv = quadPos;
  vCol = col * bright * uGain;
  vSeed = m1.x * 113.0;
  vBurst = burst * (1.0 - age);
  gl_Position = projectOrientedQuad(pos, vel, quadPos, radiusW, stretch, vViewDist);
}
`;

export const DIFFUSE_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vUv;
in vec3 vCol;
in float vViewDist;
in float vSeed;
in float vBurst;
layout(location = 0) out vec4 outLight;
layout(location = 1) out vec4 outDepth;
${COMMON}

float dhash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.12);
  return fract(p.x * p.y);
}
float dnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dhash(i), dhash(i + vec2(1.0, 0.0)), f.x),
             mix(dhash(i + vec2(0.0, 1.0)), dhash(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  float r2 = dot(vUv, vUv);
  if (r2 > 1.0) discard;
  float r = sqrt(r2);
  float g = exp(-r2 * 4.4) * (1.0 - smoothstep(0.60, 1.0, r));
  // Subtle filamentary texture inside shocked gas during disc overlap (adds fine structure to bridges)
  if (vBurst > 0.12) {
    float n = dnoise(vUv * vec2(2.8, 4.8) + vec2(vSeed, vSeed * 0.61));
    g *= mix(1.0, 0.55 + 0.90 * n, clamp(vBurst * 0.75, 0.0, 0.7));
  }
  vec3 c = vCol * g;
  float w = luma(c);
  outLight = vec4(c, w);
  outDepth = vec4(w * vViewDist * 0.01, 0.0, 0.0, 0.0);
}
`;

// 2. Soft 9-tap blur on diffuse starlight
export const BLUR_FRAGMENT = /* glsl */ `
out vec4 o;
uniform sampler2D uMap;
uniform vec2 uTexel;
void main() {
  vec2 d = uTexel * 1.45;
  vec4 c = texture(uMap, vUv) * 4.0;
  c += (texture(uMap, vUv + vec2(d.x, 0.0)) + texture(uMap, vUv - vec2(d.x, 0.0))
      + texture(uMap, vUv + vec2(0.0, d.y)) + texture(uMap, vUv - vec2(0.0, d.y))) * 2.0;
  c += texture(uMap, vUv + d) + texture(uMap, vUv - d)
     + texture(uMap, vUv + vec2(d.x, -d.y)) + texture(uMap, vUv + vec2(-d.x, d.y));
  o = c * (1.0 / 16.0);
}
`;

// 3. Order-Independent Beer-Lambert Ridged Dark Dust Filaments Pass
export const DUST_VERTEX = /* glsl */ `
in vec2 quadPos;
uniform int uDustStride;
uniform float uDustGain;
out vec2 vUv;
out float vViewDist;
out float vTau;
out float vSeed;
out float vShock;
${COMMON}${COLOR}${TRACER_COMMON}
void main() {
  int id = gl_InstanceID * uDustStride;
  vec3 pos, vel; float burst; vec4 m0, m1;
  sampleTracer(id, pos, vel, burst, m0, m1);

  float age = uShotMode > 0.5 ? smoothstep(0.64, 0.88, uP) * (0.45 + 0.55 * uMerged) : 0.0;
  float dustW = m1.w * (1.0 - age * 0.98);

  // In Enceladus, keep fine internal dust structure inside Gaia-Enceladus while it is intact (p=0..0.55)
  // so its coral body shows dark mottled structure instead of a uniform glowing oval.
  if (uShotMode < 0.5 && m0.x > 0.5) {
    dustW *= mix(0.12, 0.72, uBound1);
  }

  // Slender, fine-structured dust veins along spiral arms & overlapping collision bridges
  float radiusW = (0.21 + m1.y * 0.25) * (0.78 + 0.42 * m1.x);
  float stretch = 2.5 + clamp(length(vel) * 1.15, 0.0, 2.2);

  vUv = quadPos;
  // Boost dust filament contrast where colliding discs compress gas (p=0.3..0.6)
  vTau = dustW * uDustGain * (1.0 + burst * 0.95);
  vSeed = m1.x * 137.0;
  vShock = clamp(burst, 0.0, 1.0);
  gl_Position = projectOrientedQuad(pos, vel, quadPos, radiusW, stretch, vViewDist);
  if (vTau < 0.005) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const DUST_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vUv;
in float vViewDist;
in float vTau;
in float vSeed;
in float vShock;
uniform sampler2D uDiffLight;
uniform sampler2D uDiffDepth;
out vec4 o;
${COMMON}

float vhash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(vhash(i), vhash(i + vec2(1.0, 0.0)), f.x),
             mix(vhash(i + vec2(0.0, 1.0)), vhash(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  float r2 = dot(vUv, vUv);
  if (r2 > 1.0) discard;
  float r = sqrt(r2);

  // Ridged + wispy 2-octave filament noise carves crisp dark tendrils across overlapping discs
  vec2 np = vUv * vec2(3.2, 6.2) + vec2(vSeed, vSeed * 0.73);
  float n1 = vnoise(np);
  float n2 = vnoise(np * 2.4 + vec2(n1 * 1.3, 7.3));
  float ridge = 1.0 - abs(2.0 * n1 - 1.0);
  ridge = ridge * ridge;
  float wisp = mix(0.55 * n1 + 0.45 * n2, 0.65 * ridge + 0.35 * n2, 0.55 + 0.35 * vShock);
  wisp = smoothstep(0.22, 0.82, wisp);

  float env = exp(-r2 * 4.5) * (1.0 - smoothstep(0.55, 1.0, r));
  float tau = vTau * env * (0.18 + 1.25 * wisp);
  if (tau < 0.002) discard;

  ivec2 px = ivec2(gl_FragCoord.xy);
  float w = texelFetch(uDiffLight, px, 0).a;
  float meanDist = w > 1e-5 ? (texelFetch(uDiffDepth, px, 0).r / w) * 100.0 : 1e5;
  float front = smoothstep(meanDist + 2.4, meanDist - 0.4, vViewDist);

  // Interstellar reddening: absorbs blue much more strongly than red -> mahogany-brown dust lanes
  vec3 ext = vec3(0.54, 1.0, 1.68) * tau * front;
  o = vec4(ext, tau * front);
}
`;

// 4. Fullscreen Composite of Diffuse Starlight attenuated by Beer-Lambert Dust
export const COMPOSITE_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uDiffSharp;
uniform sampler2D uDiffBlur;
uniform sampler2D uDust;
${COMMON}
void main() {
  vec3 sharp = texture(uDiffSharp, vUv).rgb;
  vec3 blur = texture(uDiffBlur, vUv).rgb;
  // Keep stronger sharp contribution so fine dust lanes & shocked gas filaments stay crisp
  vec3 diff = mix(sharp, blur, 0.38);
  vec4 dust = texture(uDust, vUv);

  vec3 trans = exp(-min(dust.rgb, vec3(3.8)));
  float lum = luma(diff);
  vec3 rim = vec3(0.40, 0.14, 0.04) * (1.0 - trans) * min(lum, 1.25) * 0.22;
  o = vec4(diff * trans + rim, 1.0);
}
`;

// 5. Compact Sérsic-profile Galactic Nuclei
export const CORE_VERTEX = /* glsl */ `
in vec2 quadPos;
uniform vec3 uPos;
uniform float uRadius;
out vec2 vUv;
void main() {
  vec4 mv = viewMatrix * vec4(uPos, 1.0);
  float dist = -mv.z;
  if (dist < 0.2) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 clip = projectionMatrix * mv;
  float ndcY = (uRadius * projectionMatrix[1][1]) / dist;
  float aspect = projectionMatrix[1][1] / max(abs(projectionMatrix[0][0]), 1e-4);
  clip.xy += vec2(quadPos.x / aspect, quadPos.y) * ndcY * clip.w;
  vUv = quadPos;
  gl_Position = clip;
}
`;

export const CORE_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vUv;
uniform vec3 uColor;
uniform float uIntensity;
out vec4 o;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  // Smooth Sérsic profile (gentler central peak prevents clipping to white)
  float sersic = exp(-pow(r * 4.4, 0.82)) * 0.72 + exp(-r * r * 36.0) * 0.85;
  float edge = 1.0 - smoothstep(0.55, 1.0, r);
  o = vec4(uColor * uIntensity * sersic * edge, 1.0);
}
`;

// 6. Crisp Full-Resolution Instanced Stars (uses contract STAR chunk, aligned along local flow)
export const STAR_VERTEX = /* glsl */ `
uniform int uCopies;
uniform float uPx;
uniform float uStarGain;
uniform sampler2D uDust;
out vec3 vColor;
out float vCore;
${COMMON}${COLOR}${STAR}${TRACER_COMMON}

vec3 hash3(float n) {
  vec3 p = fract(vec3(n) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

void main() {
  int id = gl_InstanceID / uCopies;
  int copy = gl_InstanceID - id * uCopies;

  vec3 pos, vel; float burst; vec4 m0, m1;
  sampleTracer(id, pos, vel, burst, m0, m1);

  vec3 h = hash3(m1.x * 913.7 + float(copy) * 19.37 + float(id % 97) * 0.013);
  vec3 T, N, B;
  flowFrame(vel, m1.x, T, N, B);

  float comp = m0.y;
  float initR = m1.y;
  float isBulge = (comp > 0.5 && comp < 1.5) ? 1.0 : 0.0;
  float age = uShotMode > 0.5 ? smoothstep(0.68, 0.94, uP) * (0.45 + 0.55 * uMerged) : 0.0;

  float spreadT = isBulge > 0.5 ? 0.30 : (0.48 + initR * 0.40 + clamp(length(vel) * 0.24, 0.0, 0.48));
  float spreadN = isBulge > 0.5 ? 0.26 : (0.15 + initR * 0.18);
  // In the relaxed elliptical, keep tangential spread along the curved shells and softer isotropic spread inside
  if (uShotMode > 0.5 && age > 0.05) {
    float rW = length(pos);
    float inShell = smoothstep(4.2, 5.2, rW);
    spreadT = mix(spreadT, mix(0.36, 0.52, inShell), age);
    spreadN = mix(spreadN, mix(0.34, 0.14, inShell), age);
  }

  if (copy > 0) {
    vec3 g = (h - 0.5) * 2.0;
    vec3 o = g * (0.45 + 0.55 * abs(g));
    pos += T * (o.x * spreadT) + N * (o.y * spreadN) + B * (o.z * spreadN);
  }

  float anim = 1.0 - uReduced;
  pos += T * (sin(uTime * 0.35 + m1.x * TAU) * 0.02 * anim);

  vec4 mv = viewMatrix * vec4(pos, 1.0);
  float viewDist = -mv.z;
  vec4 clip = projectionMatrix * mv;
  gl_Position = clip;
  if (viewDist < 0.25) { gl_PointSize = 0.0; vCore = 0.0; vColor = vec3(0.0); return; }

  vec3 col = populationColor(m0, m1, burst, h.x);

  float copyScale = copy == 0 ? 0.92 : (0.14 + 0.44 * pow(h.y, 2.2));
  float distFade = clamp(24.0 / (viewDist + 4.0), 0.35, 1.65);
  float burstBoost = 1.0 + burst * (1.0 - age * 0.95) * 1.15;
  float flux = m0.w * copyScale * distFade * burstBoost * uStarGain;

  // Keep Andromeda's relaxed elliptical core warm golden without white blowout
  if (uShotMode > 0.5 && age > 0.01) {
    float rW = length(pos);
    flux *= mix(1.0, 0.42 + 0.72 * smoothstep(0.8, 4.8, rW), age);
  }

  // Keep Gaia-Enceladus core rich coral across p=0.1..0.6 while outer coral streams & shells shine
  if (uShotMode < 0.5 && m0.x > 0.5) {
    float earlyPhase = 1.0 - smoothstep(0.58, 0.85, uP);
    float coreDamp = mix(1.0, 0.24 + 0.76 * smoothstep(0.14, 0.64, initR), earlyPhase);
    flux /= burstBoost;
    flux *= 1.24 * coreDamp;
  }

  flux *= 1.0 + anim * 0.12 * sin(uTime * (1.8 + h.z * 2.4) + m1.x * 120.0);

  // Stronger dust darkening on stars so crisp mahogany dust lanes cut cleanly through overlapping discs
  vec2 suv = clip.xy / clip.w * 0.5 + 0.5;
  if (all(greaterThanEqual(suv, vec2(0.0))) && all(lessThanEqual(suv, vec2(1.0)))) {
    vec3 dustTau = textureLod(uDust, suv, 0.0).rgb;
    vec3 atten = exp(-min(dustTau, vec3(3.2)) * 0.78);
    col *= atten;
    flux *= mix(1.0, (atten.r + atten.g + atten.b) * 0.333, 0.72);
  }

  gl_PointSize = starSize(min(flux, 2.8), uPx, vCore);
  vColor = col;
}
`;

export const STAR_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 vColor;
in float vCore;
out vec4 o;
${STAR}
void main() {
  float s = starShape(gl_PointCoord, vCore);
  if (s < 1e-4) discard;
  o = vec4(vColor * s, 1.0);
}
`;

// 7. Clumpy Power-Law HII Pink Hydrogen Knots & Starburst OB Associations
export const HII_VERTEX = /* glsl */ `
in vec2 quadPos;
uniform int uHiiStride;
uniform float uHiiGain;
uniform sampler2D uDust;
out vec2 vUv;
out vec3 vCol;
${COMMON}${COLOR}${TRACER_COMMON}
void main() {
  int id = gl_InstanceID * uHiiStride;
  vec3 pos, vel; float burst; vec4 m0, m1;
  sampleTracer(id, pos, vel, burst, m0, m1);

  float age = uShotMode > 0.5 ? smoothstep(0.62, 0.86, uP) * (0.45 + 0.55 * uMerged) : 0.0;
  float alive = 1.0 - age * 0.99;

  if (uShotMode < 0.5 && (m0.x > 0.5 || m1.y > 0.72)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vUv = vec2(0.0); vCol = vec3(0.0);
    return;
  }

  float seed = m1.x;
  float sub = fract(seed * 17.31);
  float sub2 = fract(seed * 43.17);

  // Enceladus: fewer HII knots, strictly gathered inside clumpy arm fragment hubs (high armStr),
  // with steep power-law sizes so they read as star-forming complexes instead of uniform confetti.
  float armGate;
  float keepMask = 1.0;
  if (uShotMode < 0.5) {
    armGate = smoothstep(0.66, 0.92, m1.z);
    keepMask = step(0.58, sub2);
  } else {
    // Andromeda: crisp starburst OB super-clusters & pink HII ridges during disc overlap
    armGate = smoothstep(0.38, 0.86, m1.z + burst * 0.62);
    keepMask = step(0.28, sub2);
  }

  float isPink = step(uShotMode < 0.5 ? 0.35 : 0.44, seed);
  vec3 pinkHii = vec3(1.0, 0.17, 0.38);
  vec3 obBlue = blackbody(24000.0, 1.42);
  vec3 col = mix(obBlue, pinkHii, isPink);
  col = mix(col, vec3(0.72, 0.92, 1.42), clamp(burst * 0.52, 0.0, 0.72) * (1.0 - isPink * 0.55));

  // Steep power-law brightness and compact jewel-like sizes (never big oval blobs during peak burst)
  float bCap = min(burst, 0.85);
  float pl = pow(sub, 3.0);
  float spark = armGate * keepMask * (0.18 + 1.45 * pl) * (0.35 + bCap * 1.65) * alive;
  float sizeVar = (0.026 + 0.072 * pl) * (1.0 + bCap * 0.28);
  float stretch = 1.12 + clamp(length(vel) * 0.22, 0.0, 0.45);

  float viewDist;
  vec4 clip = projectOrientedQuad(pos, vel, quadPos, sizeVar, stretch, viewDist);

  vec2 suv = clip.xy / clip.w * 0.5 + 0.5;
  if (all(greaterThanEqual(suv, vec2(0.0))) && all(lessThanEqual(suv, vec2(1.0)))) {
    vec3 dustTau = textureLod(uDust, suv, 0.0).rgb;
    col *= exp(-min(dustTau, vec3(2.4)) * 0.42);
  }

  vUv = quadPos;
  vCol = col * spark * uHiiGain;
  gl_Position = clip;
  if (spark < 0.03) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const HII_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vUv;
in vec3 vCol;
out vec4 o;
void main() {
  float r2 = dot(vUv, vUv);
  if (r2 > 1.0) discard;
  float r = sqrt(r2);
  float core = exp(-r2 * 24.0) * 1.25 + exp(-r2 * 6.5) * 0.26;
  float edge = 1.0 - smoothstep(0.55, 1.0, r);
  o = vec4(vCol * core * edge, 1.0);
}
`;

// 8. Distant Background Galaxies
export const BG_GALAXY_VERTEX = /* glsl */ `
in vec2 quadPos;
in vec3 aDir;
in vec4 aProps;
in vec3 aCol;
out vec2 vUv;
out vec3 vCol;
out vec4 vProps;
void main() {
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * aDir, 1.0);
  float aspect = projectionMatrix[1][1] / max(abs(projectionMatrix[0][0]), 1e-4);
  float ca = cos(aProps.z), sa = sin(aProps.z);
  vec2 rotP = vec2(quadPos.x * ca - quadPos.y * sa, quadPos.x * sa + quadPos.y * ca);
  p.xy += vec2(rotP.x / aspect, rotP.y) * aProps.x * p.w;
  gl_Position = vec4(p.xy, p.w * 0.999995, p.w);
  vUv = quadPos;
  vCol = aCol;
  vProps = aProps;
}
`;

export const BG_GALAXY_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vUv;
in vec3 vCol;
in vec4 vProps;
out vec4 o;
void main() {
  vec2 q = vec2(vUv.x, vUv.y / max(vProps.y, 0.22));
  float r = length(q);
  if (r > 1.0) discard;
  float core = exp(-r * r * 28.0) * 1.1;
  float disc = exp(-r * 3.8) * 0.42;
  float ang = atan(q.y, q.x);
  float arm = 1.0 + vProps.w * 0.32 * cos(2.0 * (ang + 3.2 * log(r + 0.08))) * smoothstep(0.12, 0.45, r);
  float edge = 1.0 - smoothstep(0.65, 1.0, r);
  vec3 c = mix(vCol, vec3(1.0, 0.88, 0.72), core / (core + disc + 1e-4) * 0.65);
  o = vec4(c * (core + disc * arm) * edge, 1.0);
}
`;
