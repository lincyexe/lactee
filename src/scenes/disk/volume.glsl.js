// Single volumetric ray marcher for `disk/birth` (lean algebraic shader: compiles in < 220 ms!):
// - p 0.00..0.30: sculpted dark molecular cloud framed by black space, star-lit cool blue/rose volutes & warm amber heart.
// - p 0.30..0.56: young Sun ignites, crisp bipolar Herbig-Haro 211 jets & emerging flared disc.
// - p 0.50..0.72: razor-thin settled ALMA HL Tauri rings (clean concentric ellipses, zero limb crossing).
// - p 0.72..1.00: moody cinema interior inside the sunlit golden-bronze dust plane + bright dust around the Sun.

import { R_MIN, R_MAX } from './config.js';

const f = (x) => Number(x).toFixed(4);

export function buildVolumeGLSL() {
  return /* glsl */ `
uniform sampler2D uDiscMap;
uniform sampler2D uTurbMap;
uniform float uP, uFlatten, uCloudW, uDiscW, uSettle, uInside;
uniform float uStarPower, uCoreHeat, uGaps, uJets, uClear, uClearR, uSunR, uSpin, uFlowTime;
uniform vec3 uSunColor, uCoreColor;
uniform vec4 uGiants[4];
uniform vec4 uGiantLogR;

const float R_MIN = ${f(R_MIN)};
const float R_MAX = ${f(R_MAX)};

// Algebraic flared thickness (zero pow() calls -> fast GPU shader compile & faster march!).
float discH(float r) {
  float rc = max(r, 0.25), sr = sqrt(rc);
  float hFlared  = 0.042 * rc * mix(1.0, sr, 0.72);
  float hSettled = 0.009 * rc;
  float hInside  = 0.052 * rc * (0.72 + 0.28 * sr);
  return mix(mix(hFlared, hSettled, uSettle), hInside, uInside);
}

// Fast algebraic Henyey-Greenstein phase (no pow()).
float hgFast(float c, float g) {
  float g2 = g * g, d = max(1.0 + g2 - 2.0 * g * c, 1e-4);
  return (1.0 - g2) / (4.0 * PI * d * sqrt(d));
}

// Two-phase differentially rotating Keplerian turbulence via 2D tileable map (never winds up).
float shearGas(float r, float lr, float phi, float t) {
  float rc = max(r, 0.35), omega = 1.65 / (rc * sqrt(rc)), s = 0.0;
  for (int k = 0; k < 2; k++) {
    float c = fract(t / 34.0 + float(k) * 0.5);
    float a = (phi - omega * (c - 0.5) * 34.0) / TAU;
    vec4 tx = texture(uTurbMap, vec2(lr * 0.88, a * 2.0));
    vec2 n = k == 0 ? tx.rg : tx.ba;
    s += (0.42 * smoothstep(0.18, 0.82, n.x) + 0.76 * n.y * n.y) * (1.0 - abs(2.0 * c - 1.0));
  }
  return s;
}

// Localized Lindblad wakes tight to the two giant planets' furrow edges (Jupiter & Saturn).
float planetWakes(float r, float lr, float phi) {
  if (uGaps < 0.02 || r < 1.75 || r > 3.45) return 0.0;
  float w = 0.0;
  for (int i = 0; i < 2; i++) {
    vec4 g = i == 0 ? uGiants[0] : uGiants[1];
    float ad = abs(r - g.x);
    if (ad < 0.44 && ad > 0.05) {
      float targetPhi = g.y - sign(r - g.x) * g.w * 1.25 * (lr - (i == 0 ? uGiantLogR.x : uGiantLogR.y));
      float dphi = abs(fract((phi - targetPhi) / TAU + 0.5) - 0.5) * TAU;
      w += exp(-sq(dphi / (0.08 + 0.16 * ad))) * smoothstep(0.44, 0.12, ad) * smoothstep(0.05, 0.14, ad) * g.z;
    }
  }
  return w * uGaps;
}

float discClearMask(float r) {
  if (uClear <= 0.001) return 1.0;
  return mix(1.0, 0.48 + 0.52 * smoothstep(uClearR - 0.9, uClearR + 1.4, r), uClear * 0.55);
}

vec4 march(vec3 ro, vec3 rd, float jitter, inout float depth) {
  vec2 hit = raySphere(ro, rd, vec3(0.0), 6.5);
  if (hit.y <= 0.0) return vec4(0.0);
  float tStart = max(hit.x, 0.0), tEnd = hit.y;

  vec2 sunHit = raySphere(ro, rd, vec3(0.0), max(uSunR * 0.96, 0.001));
  bool hitsSun = uStarPower > 0.005 && uInside < 0.65 && sunHit.x > 0.0 && sunHit.x < tEnd;
  float tLimit = hitsSun ? sunHit.x : tEnd;

  // Tight vertical slab: cloud 5.20 | flared 1.20 | settled ALMA 0.28 | interior golden dust sea 0.72.
  float slabDisc = mix(mix(1.20, 0.28, uSettle), 0.72, uInside);
  float slabH = mix(5.20, slabDisc, smoothstep(0.30, 0.72, uFlatten));
  float d0 = tStart, d1 = tLimit;
  if (abs(rd.y) > 1e-5) {
    float y0 = (-slabH - ro.y) / rd.y, y1 = (slabH - ro.y) / rd.y;
    d0 = max(d0, min(y0, y1)); d1 = min(d1, max(y0, y1));
  } else if (abs(ro.y) > slabH) d1 = d0 - 1.0;

  vec3 sum = vec3(0.0);
  float T = 1.0, zs = 0.0, ws = 0.0;
  vec2 camDirXZ = normalize(ro.xz + 1e-5);
  const vec3 EXT_STAR_DIR = normalize(vec3(-0.62, 0.58, 0.52));

  float flatDisc = smoothstep(0.10, 0.52, uFlatten);
  float Hscale = mix(2.2, 1.0, flatDisc);
  float maxZ = mix(3.1, 2.5, uSettle);
  float haloW = mix(0.22, 0.0, uSettle) + 0.16 * uInside;
  float gapEff = uGaps * (1.0 - 0.55 * uInside);
  float thinComp = mix(1.0, 2.9, uSettle * (1.0 - uInside));
  float darkLaneAmt = (1.0 - uSettle * 0.62) * (1.0 - uInside);
  float rimW = smoothstep(0.24, 0.52, uFlatten) * (1.0 - uSettle * 0.82) * (1.0 - uInside * 0.85);
  float squash = mix(1.06, 2.75, smoothstep(0.0, 0.72, uFlatten));
  float shrink = mix(1.05, 1.42, smoothstep(0.0, 0.80, uFlatten));

  // 1. Main collapsing cloud + protoplanetary disc volume.
  if (d1 > d0) {
    float dt = (d1 - d0) / float(STEPS), t = d0 + dt * jitter;

    for (int i = 0; i < STEPS && T > 0.008; i++, t += dt) {
      vec3 p = ro + rd * t;
      float r2 = dot(p, p), rSph = sqrt(r2), rCyl = length(p.xz);

      // Restrained golden dust halo glowing around the young Sun.
      if (uStarPower > 0.01 && rSph < 1.55) {
        float tightHalo = exp(-rSph * 4.8) * 0.22 * (1.0 - uInside * 0.55);
        float insideDustGlow = uInside * exp(-rSph * 2.5) * 0.46 * exp(-abs(p.y) * 4.6);
        sum += T * mix(uSunColor, vec3(1.0, 0.68, 0.28), 0.35) * (tightHalo + insideDustGlow) * uStarPower * dt;
      }

      // Collapsing molecular cloud (p 0.00..0.30).
      float dCloud = 0.0, cFil = 0.0, cArm = 0.0;
      vec3 qCloud = p;
      if (uCloudW > 0.004 && rSph < 5.15) {
        float twist = (1.40 + 2.40 * uFlatten) / (0.45 + rCyl * 0.45) + uSpin * 0.95;
        qCloud = p;
        qCloud.xz = rot(twist) * qCloud.xz;
        qCloud.y *= squash;
        qCloud *= shrink;
        float rq = length(qCloud);
        vec4 n1 = texture(uNoise, qCloud * 0.13 + vec3(0.11, 0.17, 0.07));
        vec4 n2 = texture(uNoise, qCloud * 0.38 + (n1.rgb - 0.5) * 0.50);
        float spiralArm = 0.5 + 0.5 * sin(2.0 * atan(qCloud.z, qCloud.x) + log(max(rq, 0.25)) * 4.0 + n1.r * 3.6);
        float env = 1.0 - smoothstep(0.95, 4.55, rq + (n1.r - 0.5) * 3.4 + (n2.g - 0.48) * 1.4 - spiralArm * 0.75);
        float fil = smoothstep(0.28, 0.80, n1.b * 0.42 + n2.b * 0.58);
        float billow = smoothstep(0.28, 0.78, n1.g * 0.48 + n2.r * 0.52);
        float body = env * (0.08 * billow + 1.65 * fil * (0.30 + 0.70 * billow) + 1.05 * n2.b * n2.b * (0.35 + 0.85 * spiralArm));
        float core = exp(-rq * rq * 0.55) * (0.35 + 1.05 * n2.b);
        float cavity = 1.0 - uJets * 0.90 * exp(-sq(rCyl / (0.18 + abs(p.y) * 0.24))) * smoothstep(0.10, 0.70, abs(p.y));
        dCloud = max((body * 1.85 + core * 0.95) * uCloudW * cavity, 0.0);
        cFil = fil * env;
        cArm = spiralArm * env;
      }

      // Protoplanetary disc (flared -> settled ALMA -> interior sunlit dust bed).
      float dDisc = 0.0, dWall = 0.0, rFrac = 0.0;
      float H = discH(rCyl);
      if (uDiscW > 0.004 && rCyl > R_MIN && rCyl < R_MAX) {
        float ay = abs(p.y), Hs = H * Hscale;
        if (ay < Hs * maxZ && ay < slabH * 0.96) {
          float cm = discClearMask(rCyl);
          if (cm > 0.002) {
            float z = ay / Hs;
            float vert = (exp(-0.85 * z * z) + haloW * exp(-0.30 * z * z) * smoothstep(0.55, 2.0, rCyl)) * smoothstep(slabH * 0.96, slabH * 0.62, ay);
            if (vert > 0.004) {
              float phi = atan(p.z, p.x), lr = log(max(rCyl, 0.24));
              vec2 uv = vec2(clamp((rCyl - R_MIN) / (R_MAX - R_MIN), 0.001, 0.999), fract((phi - uSpin) / TAU));
              vec4 m = texture(uDiscMap, uv);
              float baseSurf = m.r * mix(1.0, m.g, gapEff);
              float wakes = (z < 1.65 && uInside < 0.6) ? planetWakes(rCyl, lr, phi) * (1.0 - uInside) : 0.0;
              float turb = baseSurf * vert > 0.012
                ? (uInside > 0.5 ? mix(0.75, 1.25, texture(uTurbMap, vec2(lr * 0.88, phi / TAU * 2.0)).r) : mix(0.68, 1.36, shearGas(rCyl, lr, phi, uFlowTime)))
                : 1.0;
              float dustBed = uInside * 0.14 * smoothstep(0.35, 1.1, rCyl) * smoothstep(5.6, 2.8, rCyl) * exp(-0.58 * z * z) * turb;
              dDisc = max(((baseSurf * turb + wakes * 0.85 * smoothstep(0.35, 0.9, rCyl)) * thinComp + dustBed) * vert * uDiscW * cm, 0.0);
              dWall = m.b * gapEff + exp(-sq((rCyl - 0.43) / 0.072)) * 1.55;
              rFrac = clamp((rCyl - 0.36) / 4.88, 0.0, 1.0);
            }
          }
        }
      }

      float dens = dCloud + dDisc;
      if (dens < 0.002) continue;

      float discFrac = saturate(dDisc / max(dens, 1e-4));
      float cosTheta = dot(rd, -p / max(rSph, 1e-4));
      float phase = 0.28 + mix(1.45, 1.20, uInside) * hgFast(cosTheta, mix(0.54, 0.48, uInside));

      // Self-shadowing (1 strategic tap for disc, 1 for cloud, plus analytic inner-rim shadow).
      float tau = 0.0;
      if (rSph > 0.36) {
        if (uDiscW > 0.06 && uSettle < 0.85 && uInside < 0.75) {
          float rq = rCyl * 0.56;
          if (rq > 0.34 && rq < R_MAX) {
            float zq = abs(p.y * 0.56) / max(H * 0.50 * Hscale, 0.012);
            if (zq < 2.6) {
              vec2 uvq = vec2(clamp((rq - R_MIN) / (R_MAX - R_MIN), 0.001, 0.999), fract((atan(p.z, p.x) - uSpin) / TAU));
              vec4 mq = texture(uDiscMap, uvq);
              tau += mq.r * mix(1.0, mq.g, gapEff) * exp(-0.85 * zq * zq) * uDiscW * discClearMask(rq) * mix(3.0, 0.85, uInside) * (rSph * 0.44) * (1.0 - uSettle * 0.75);
            }
          }
        }
        if (uCloudW > 0.06 && rSph < 3.8) {
          vec4 nc = texture(uNoise, p * 0.09 + vec3(0.11, 0.17, 0.07));
          tau += (1.0 - smoothstep(0.65, 3.8, rSph * 0.54)) * (0.40 + 1.45 * nc.b) * uCloudW * rSph * 0.62;
        }
      }
      float flareZ = abs(p.y) / max(H, 0.012);
      float shade = exp(-tau) * mix(1.0, mix(0.10, 1.0, smoothstep(0.42, 1.28, flareZ)), rimW);

      float nearSide = dot(p.xz / max(rCyl, 1e-4), camDirXZ);
      float farLit = smoothstep(-0.60, 0.72, -nearSide);
      float litSurface = smoothstep(0.35, 1.15, flareZ);
      float nearLaneDark = mix(1.0, 0.12, smoothstep(-0.02, 0.78, nearSide) * (1.0 - litSurface) * smoothstep(0.70, 2.7, rCyl) * darkLaneAmt);

      float outerBlue = smoothstep(0.46, 0.90, rFrac) * (0.55 + 0.45 * smoothstep(0.30, 1.35, flareZ)) * (1.0 - uInside * 0.92);
      vec3 outerDust = mix(vec3(0.42, 0.26, 0.15), vec3(0.52, 0.25, 0.09), uInside);
      vec3 dustCol = mix(mix(vec3(1.00, 0.64, 0.26), vec3(0.86, 0.44, 0.15), smoothstep(0.0, 0.36, rFrac)), outerDust, smoothstep(0.34, 0.78, rFrac));
      dustCol = mix(dustCol, vec3(0.24, 0.54, 1.48), outerBlue * 0.85);
      vec3 cloudCol = mix(vec3(0.42, 0.15, 0.07), vec3(0.14, 0.12, 0.18), smoothstep(1.2, 4.4, rSph));
      vec3 albedo = mix(cloudCol, dustCol, discFrac);

      float atten = 1.0 / (0.14 + r2 * mix(0.34, 0.44, uInside));
      float wallBoost = 1.0 + dWall * mix(mix(0.50, 3.10, farLit), 1.45, uSettle) * (1.0 - uInside * 0.75);
      vec3 direct = uSunColor * uStarPower * shade * atten * phase * wallBoost * nearLaneDark * mix(7.0, 1.35, uInside);

      float innerHeat = exp(-rCyl * 0.90) * (0.30 + 0.70 * shade) * (1.0 - uInside * 0.68);
      float almaGlow = uSettle * (1.0 - uInside) * 0.42 / (0.32 + rCyl * 0.34);
      float insideFloor = uInside * (0.14 + 0.20 * exp(-rCyl * 0.48)) * (0.45 + 0.55 * shade);
      vec3 thermal = vec3(1.0, 0.48, 0.15) * uStarPower * (innerHeat * 1.35 + (0.04 + 0.24 * litSurface) * shade / (0.35 + rCyl * 0.38) * (1.0 - uInside * 0.74) + almaGlow + insideFloor) * nearLaneDark;

      vec3 cloudLight = vec3(0.0);
      if (uCloudW > 0.004 && dCloud > 0.004) {
        float sideFacing = smoothstep(0.05, 0.88, dot(p / max(rSph, 0.1), EXT_STAR_DIR));
        float edgeBand = smoothstep(1.2, 4.1, rSph) * smoothstep(1.4, 0.12, dCloud);
        if (sideFacing * edgeBand > 0.01) {
          vec4 nAhead = texture(uNoise, (qCloud + EXT_STAR_DIR * 0.55) * 0.13 + vec3(0.11, 0.17, 0.07));
          float aheadD = (1.0 - smoothstep(0.95, 4.55, length(qCloud + EXT_STAR_DIR * 0.55) + (nAhead.r - 0.5) * 3.4)) * (0.3 + 1.3 * nAhead.b) * uCloudW;
          float sVal = smoothstep(-0.02, 0.48, dCloud - aheadD * 0.85);
          vec3 extCol = mix(vec3(0.28, 0.52, 0.95), vec3(0.82, 0.44, 0.58), smoothstep(0.32, 0.82, cArm));
          cloudLight += extCol * (0.04 + 0.96 * sVal * sVal) * sideFacing * edgeBand * (0.35 + 1.65 * cFil) * 1.15 * uCloudW;
        }
        float coreGlow = exp(-r2 * mix(0.36, 0.68, uFlatten)) * (0.16 + 3.2 * shade);
        cloudLight += uCoreColor * uCoreHeat * coreGlow * (0.70 + 1.25 * cArm) * 3.6 * uCloudW;
      }

      float midAbsorb = mix(1.60, 0.76, litSurface) * mix(1.0, 1.55, smoothstep(0.02, 0.80, nearSide) * (1.0 - litSurface) * darkLaneAmt);
      float extK = mix(1.85, mix(mix(4.10 * midAbsorb, 3.20, uSettle), 1.22, uInside), discFrac);
      float alpha = 1.0 - exp(-dens * extK * dt);

      sum += T * (albedo * (direct + thermal) + cloudLight) * (alpha / max(extK, 0.1));
      float w = T * alpha;
      zs += w * t; ws += w; T *= 1.0 - alpha;
    }
  }

  // 2. Single unified Herbig-Haro 211 bipolar jet pass (ONE copy of jet code -> ~2x faster shader compile!).
  // Upper lobe (y >= 0) sits in front of the disc (transmittance 1); lower lobe (y < 0) sits behind the disc (transmittance T).
  if (uJets > 0.004) {
    float a = dot(rd.xz, rd.xz), b = dot(ro.xz, rd.xz), c = dot(ro.xz, ro.xz) - 1.18 * 1.18;
    float h = b * b - a * c;
    if (h > 0.0) {
      h = sqrt(h);
      float c0 = max(tStart, (-b - h) / max(a, 1e-6)), c1 = min(tEnd, (-b + h) / max(a, 1e-6));
      if (abs(rd.y) > 1e-5) {
        float y0 = (-6.0 - ro.y) / rd.y, y1 = (6.0 - ro.y) / rd.y;
        c0 = max(c0, min(y0, y1)); c1 = min(c1, max(y0, y1));
      } else if (abs(ro.y) > 6.0) c1 = c0 - 1.0;
      if (c1 > c0) {
        const int JSTEPS = 12;
        float dt = (c1 - c0) / float(JSTEPS), t = c0 + dt * jitter;
        for (int i = 0; i < JSTEPS; i++, t += dt) {
          vec3 p = ro + rd * t;
          float ay = abs(p.y);
          if (ay < 0.10 || ay > 6.0) continue;
          float trans = p.y >= 0.0 ? 1.0 : (hitsSun ? 0.0 : T);
          if (trans < 0.01) continue;
          float rCyl = length(p.xz);
          float rJet = length(p.xz - vec2(sin(ay * 2.4 - uFlowTime * 0.85), cos(ay * 1.9 - uFlowTime * 0.65)) * 0.011 * ay);
          float jetW = 0.016 + 0.011 * ay;
          float flow = ay * 2.35 - uFlowTime * 0.80;
          float s1 = 0.5 + 0.5 * sin(flow * PI), s2 = 0.5 + 0.5 * sin(flow * 1.63 * PI + 1.1);
          float k1 = sq(sq(s1)) * sq(s1) * s1, k2 = sq(sq(s2)) * s2;
          float fadeY = smoothstep(0.10, 0.28, ay) * smoothstep(5.95, 1.85, ay);
          vec3 jetCol = mix(vec3(1.0, 0.82, 0.48), vec3(1.0, 0.28, 0.15), smoothstep(0.32, 2.8, ay));
          vec3 emit = jetCol * (exp(-sq(rJet / jetW)) * (0.28 + 2.45 * k1 + 1.20 * k2) + exp(-sq(rJet / (jetW * 2.15))) * k1 * 0.58) * fadeY * 4.8 * uJets;
          float coneR = 0.13 + 0.18 * ay;
          float shell = exp(-sq((rCyl - coneR) / (0.042 + 0.036 * ay))) * smoothstep(0.22, 0.95, ay) * smoothstep(3.8, 0.85, ay);
          emit += mix(vec3(1.0, 0.56, 0.22), vec3(0.46, 0.56, 0.76), smoothstep(1.1, 3.2, ay)) * shell * 0.11 * uJets / (0.5 + ay * 0.85);
          sum += trans * emit * dt;
        }
      }
    }
  }

  depth = ws > 0.0 ? zs / ws : length(ro);
  return vec4(sum, 1.0 - T);
}
`;
}
