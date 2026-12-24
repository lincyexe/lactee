// Shared constants, trajectories, and GLSL kinematics for the Theia giant-impact shot.
// Units: 1.0 = Earth radius. Orbital & impact plane = xz (y = 0), prograde = counter-clockwise from +y.
import * as THREE from 'three';
import { lerp, seg, smooth, smoother } from '../../engine/math.js';

export const R_EARTH = 1.0;
export const R_THEIA = 0.53;
export const R_MOON = 0.273;
export const MOON_ORBIT_R = 4.35;

// Sun from upper-left: casts crisp terminator and banded ring shadow across Earth's southern belly.
export const SUN_DIR = new THREE.Vector3(-0.76, 0.30, 0.58).normalize();

// Contact point on Earth's visible front-right-upper quadrant at p = 0.30 so the shock front
// reads clearly as a curved circular arc expanding from the impact site.
export const IMPACT_DIR = new THREE.Vector3(0.80, 0.14, 0.58).normalize();

// Prograde orbital angle of the newborn Moon at p = 1.0 (x = r cos a, z = -r sin a).
export const MOON_FINAL_ANGLE = -0.78;

/** Analytical Moon orbital angle as a function of p and ambient time. */
export function moonAngle(p, time, reduced) {
  const drift = reduced ? 0 : time * 0.015;
  const rewind = (1 - smooth(seg(p, 0.64, 1.0))) * 2.65;
  return MOON_FINAL_ANGLE - rewind + drift;
}

/** Analytical position, velocity direction, and deformation progress of Theia. */
export function theiaState(p, outPos = new THREE.Vector3(), outVel = new THREE.Vector3()) {
  const approach = seg(p, 0.0, 0.30);
  const aEase = approach * 0.72 + approach * approach * 0.28;

  if (p <= 0.30) {
    // Slightly elevated northern approach keeps Theia's disc cleanly above the bottom-right clock (y < 78%).
    const x = lerp(2.26, 1.216, aEase) + Math.sin(aEase * Math.PI) * 0.09;
    const y = lerp(0.56, 0.213, aEase);
    const z = lerp(2.86, 0.882, aEase) - Math.sin(aEase * Math.PI) * 0.07;
    outPos.set(x, y, z);
    outVel.set(-0.45, -0.15, -0.88).normalize();
  } else {
    // Post-contact oblique plunge & shearing around Earth's +x/-z limb.
    const k = seg(p, 0.30, 0.45);
    const ks = smooth(k);
    const x = lerp(1.216, 0.32, ks) - Math.sin(k * Math.PI) * 0.05;
    const y = lerp(0.213, 0.02, ks);
    const z = lerp(0.882, -0.92, k * 0.84 + ks * 0.16);
    outPos.set(x, y, z);
    outVel.set(-0.48 - 0.16 * ks, -0.08, -0.87 + 0.12 * ks).normalize();
  }

  return {
    pos: outPos,
    vel: outVel,
    shear: seg(p, 0.30, 0.44),
    visible: p < 0.455,
  };
}

/** Analytical Moon position, radius scale, and visibility. */
export function moonState(p, time, reduced, outPos = new THREE.Vector3()) {
  const ang = moonAngle(p, time, reduced);
  const grow = smoother(seg(p, 0.73, 0.86));
  const r = lerp(4.08, MOON_ORBIT_R, smooth(seg(p, 0.72, 0.96)));
  outPos.set(Math.cos(ang) * r, 0.0, -Math.sin(ang) * r);
  return {
    pos: outPos,
    angle: ang,
    orbitR: r,
    scale: grow,
    visible: p > 0.73,
  };
}

/** Shared GLSL: Earth shadow cylinder and anti-aliased proto-lunar ring optical depth (needs COMMON). */
export const SHADOW_RING_GLSL = /* glsl */ `
float earthShadow(vec3 pos, vec3 sunDir) {
  float proj = dot(pos, sunDir);
  if (proj >= 0.0) return 1.0;
  float dPerp = length(pos - sunDir * proj);
  float pen = 0.032 + 0.010 * (-proj);
  return smoothstep(1.0 - pen * 0.5, 1.0 + pen * 1.3, dPerp);
}

// Smooth orbital radial profile (frequencies kept well below ray-march Nyquist limit -> zero curtain banding).
float ringProfile(float r, float p) {
  float form = smoothstep(0.41, 0.54, p);
  float clear = 1.0 - smoothstep(0.76, 0.965, p);
  float presence = form * clear;
  if (presence < 0.001) return 0.0;
  float rIn = mix(1.26, 1.52, smoothstep(0.46, 0.86, p));
  float rOut = mix(5.35, 4.85, smoothstep(0.55, 0.92, p));
  float inner = smoothstep(rIn, rIn + 0.52, r);
  float outer = 1.0 - smoothstep(rOut - 1.1, rOut + 0.45, r);
  float peak = exp(-sq((r - 2.65) / 1.40)) * 0.82 + 0.30;
  // Gentle broad orbital bands (wavelength >= 0.75 units, never aliases at volume resolution).
  float bands = 0.72 + 0.18 * sin(r * 5.2 + 0.8) + 0.10 * cos(r * 8.6 - 0.5);
  float moonClear = smoothstep(0.75, 0.90, p);
  float gap = 1.0 - moonClear * 0.80 * exp(-sq((r - 4.35) / 0.52));
  return presence * inner * outer * peak * bands * gap;
}

float ringShadowOnEarth(vec3 worldPos, vec3 sunDir, float p) {
  if (p < 0.41 || sunDir.y <= 0.01) return 1.0;
  float t = -worldPos.y / sunDir.y;
  if (t <= 0.0) return 1.0;
  vec3 hit = worldPos + sunDir * t;
  float r = length(hit.xz);
  float tau = ringProfile(r, p) * 3.1;
  return exp(-tau);
}
`;

/** Physical lava radiance from temperature T (Kelvin) (needs COLOR). */
export const LAVA_GLSL = /* glsl */ `
vec3 lavaColor(float T) {
  if (T < 700.0) return vec3(0.0);
  vec3 col = blackbody(clamp(T, 950.0, 6200.0), 1.24);
  float redFade = smoothstep(700.0, 1280.0, T);
  col = mix(vec3(0.95, 0.045, 0.004), col, smoothstep(820.0, 1520.0, T));
  float normT = max((T - 680.0) / 1920.0, 0.0);
  float intensity = redFade * (0.045 * normT + 0.48 * pow(normT, 2.55));
  return col * min(intensity, 18.0);
}
`;

/** 3D spherical crater field (used only during one-time GPU bake; needs NOISE & COMMON). */
export const CRATER_GLSL = /* glsl */ `
vec3 craterLayer(vec3 p, float scale) {
  vec3 q = p * scale;
  vec3 fl = floor(q), f = q - fl;
  ivec3 id = ivec3(fl);
  float dMin = 9.0;
  float radBest = 0.35;
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      for (int z = -1; z <= 1; z++) {
        ivec3 o = ivec3(x, y, z);
        vec3 rnd = hash33i(id + o + ivec3(13, 29, 47));
        vec3 c = vec3(o) + 0.15 + 0.70 * rnd - f;
        float d = length(c);
        if (d < dMin) {
          dMin = d;
          radBest = 0.22 + 0.30 * rnd.x * rnd.x;
        }
      }
    }
  }
  float u = dMin / radBest;
  float bowl = -0.78 * smoothstep(1.0, 0.12, u) * (1.0 - smoothstep(0.0, 0.20, u) * 0.16);
  float rim = 0.44 * exp(-sq((u - 0.96) / 0.18));
  float floorMask = smoothstep(0.82, 0.24, u);
  float rimMask = exp(-sq((u - 0.96) / 0.14));
  return vec3(bowl + rim, rimMask, floorMask);
}
`;

/**
 * Shared GLSL vertex kinematics for ejecta particles and instanced boulders.
 */
export const EJECTA_KINEMATICS_GLSL = /* glsl */ `
struct EjectaState {
  vec3 pos;
  float temp;
  float alive;
  float age;
};

EjectaState evalEjecta(vec4 params0, vec4 params1, float p, float time, float moonAng) {
  EjectaState st;
  st.pos = vec3(0.0);
  st.temp = 700.0;
  st.alive = 0.0;
  st.age = 0.0;

  float t0 = params0.x;
  float kind = params0.y;
  float rFinal = params0.z;
  float ecc0 = params0.w;
  float phi0 = params1.x;
  float inc0 = params1.y;
  float clumpIdx = params1.z;
  float jitter = params1.w;

  if (p <= t0) return st;
  float age = p - t0;
  st.age = age;

  // Birth right at the grazing contact pinch & sheared prograde tail of Theia (matches IMPACT_DIR azimuth -0.627).
  float impactAng = -0.627;
  float birthAng = impactAng + max(t0 - 0.296, 0.0) * 6.4 + phi0 * 0.07;
  float birthR = 1.04 + 0.34 * smoothstep(0.296, 0.38, t0) + jitter * 0.08;
  float birthY = 0.14 * (1.0 - smoothstep(0.0, 0.14, age)) + inc0 * 0.14;

  if (kind > 0.5 && kind < 1.5) {
    float dur = 0.14 + 0.20 * ecc0;
    float u = age / dur;
    if (u >= 1.02) return st;
    float arc = sin(min(u, 1.0) * PI);
    float r = mix(birthR, rFinal, pow(arc, 0.68));
    float ang = birthAng + u * (1.25 + 1.95 * ecc0) + 0.24 * sin(u * PI);
    float y = birthY * (1.0 - u) + inc0 * (r - 0.96) * 0.56 * arc;
    st.pos = vec3(cos(ang) * r, y, -sin(ang) * r);
    float cool = exp(-u * 1.40);
    st.temp = 1350.0 + 3200.0 * cool + 450.0 * smoothstep(0.85, 0.99, u);
    float fadeIn = smoothstep(0.0, 0.03, u);
    float fadeOut = (1.0 - smoothstep(0.88, 1.0, u)) * smoothstep(0.96, 1.07, length(st.pos));
    st.alive = fadeIn * fadeOut;
    return st;
  }

  float circ = smoothstep(0.45, 0.68, p);
  float ecc = mix(ecc0, 0.024 + 0.028 * abs(jitter), circ);

  float invR = inversesqrt(max(rFinal, 1.25));
  float omega = 16.5 * invR * invR * invR;
  float ambSpin = time * 0.048 * invR * invR * invR;

  float spreadPhi = phi0 * smoothstep(0.39, 0.58, p);
  float orbitPhase = age * omega + ambSpin;
  float theta = birthAng + orbitPhase + spreadPhi;

  float expand = 1.0 - exp(-age * (13.5 + 4.5 * jitter));
  float a = mix(birthR, rFinal, smoothstep(0.0, 0.12, age) * 0.52 + expand * 0.48);
  float r = a * (1.0 - ecc * ecc) / (1.0 + ecc * cos(orbitPhase * 1.05 + phi0 * 0.55));
  r = max(r, 1.05);

  float thick = mix(0.44, 0.020, smoothstep(0.40, 0.68, p));
  float y = inc0 * thick * (0.38 + 0.56 * r) * sin(orbitPhase * 0.85 + phi0 * 1.8 + 0.5);
  y = mix(birthY, y, smoothstep(0.0, 0.05, age));

  float waveStrength = smoothstep(0.45, 0.56, p) * (1.0 - smoothstep(0.76, 0.90, p));
  float spiralPhase = 2.0 * theta - 3.6 * log(max(r, 1.08));
  r += 0.085 * waveStrength * sin(spiralPhase);

  float alive = smoothstep(0.0, 0.012, age);

  if (kind > 1.5 || rFinal > 2.50) {
    float gather1 = smoothstep(0.63, 0.77, p);
    float clumpDrift = (clumpIdx - 2.0) * 0.88 * (1.0 - smoothstep(0.73, 0.87, p));
    float clumpAng = moonAng + clumpDrift;
    float clumpR = mix(3.25 + fract(clumpIdx * 0.41) * 1.35, 4.35, smoothstep(0.71, 0.86, p));

    float dAng = atan(sin(clumpAng - theta), cos(clumpAng - theta));
    float wClump = (kind > 1.5) ? 0.98 : 0.76 * smoothstep(2.50, 3.40, rFinal);
    theta += dAng * gather1 * wClump;
    r = mix(r, clumpR + jitter * 0.18 * (1.0 - smoothstep(0.75, 0.88, p)), gather1 * wClump);
    y *= (1.0 - gather1 * wClump * 0.80);

    float captureStart = 0.74 + fract(clumpIdx * 0.31 + jitter * 0.42) * 0.12;
    float capture = smoothstep(captureStart, captureStart + 0.11, p);
    float dMoon = atan(sin(moonAng - theta), cos(moonAng - theta));
    theta += dMoon * capture * (kind > 1.5 ? 0.99 : 0.88);
    r = mix(r, 4.35 + jitter * 0.10, capture * (kind > 1.5 ? 0.98 : 0.84));
    y = mix(y, inc0 * 0.07, capture * 0.88);

    float accreted = smoothstep(captureStart + 0.06, captureStart + 0.13, p);
    if (kind > 1.5) {
      alive *= (1.0 - accreted);
    } else {
      alive *= mix(1.0, 0.035, smoothstep(0.80, 0.97, p));
    }
  } else {
    float drain = smoothstep(0.73, 0.97, p);
    r = mix(r, max(1.02, r * 0.80), drain);
    alive *= mix(1.0, 0.03, smoothstep(0.75, 0.96, p));
  }

  st.pos = vec3(cos(theta) * r, y, -sin(theta) * r);
  alive *= smoothstep(0.99, 1.07, length(st.pos));
  st.alive = alive;

  float radialCool = smoothstep(1.3, 4.7, r);
  float baseT = mix(4200.0, 2150.0, smoothstep(0.0, 0.14, age));
  baseT = mix(baseT, 1250.0 - 500.0 * radialCool, smoothstep(0.46, 0.72, p));
  baseT = mix(baseT, 300.0, smoothstep(0.70, 0.89, p));
  float clumpHeat = (kind > 1.5) ? 950.0 * smoothstep(0.68, 0.77, p) * (1.0 - smoothstep(0.82, 0.92, p)) : 0.0;
  st.temp = baseT + clumpHeat + jitter * 220.0 * (1.0 - smoothstep(0.72, 0.90, p));

  return st;
}
`;
