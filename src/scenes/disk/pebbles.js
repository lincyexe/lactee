// Cinema interior debris field (p 0.70 -> 1.00):
// 1. 6 hero high-detail craggy cratered boulders placed at staggered depths around the forming protoplanet
//    (cleanly clear of the protoplanet, lower-left text, and lower-right clock).
// 2. ~720 smaller irregular pebbles & dust grains sweeping through the sunlit golden disc plane.
// Both use raking golden side light (55-65 deg from view axis) so craters, ridges and mineral/frost colors
// read clearly, plus warm golden-bronze dust aerial perspective that smoothly fades distant rocks into the mist.

import * as THREE from 'three';
import { COMMON } from '../../engine/glsl.js';
import { TAU, random } from '../../engine/math.js';

const ROCK_FRAG = /* glsl */ `
  precision highp float;
  precision highp sampler3D;
  in vec3 vNormal;
  in vec3 vWorld;
  in vec3 vLocal;
  in float vIce;
  in float vFade;
  in float vSeed;
  in float vCamDist;
  out vec4 o;
  uniform sampler3D uNoise;
  uniform vec3 uKeyLight, uSunColor;
  uniform float uStarPower, uInside;
  ${COMMON}

  void main() {
    if (vFade < 0.008) discard;
    vec3 n = normalize(vNormal);
    vec3 v = normalize(cameraPosition - vWorld);
    vec3 l = normalize(uKeyLight);

    // Craggy regolith micro-relief & procedural craters on close/hero boulders.
    vec4 tex = texture(uNoise, vLocal * 2.4 + vec3(vSeed * 0.13));
    vec3 bump = n;
    float craterShade = 1.0;
    if (vCamDist < 2.8) {
      vec4 fine = texture(uNoise, vLocal * 6.8 + tex.rgb * 0.28);
      float pit = smoothstep(0.60, 0.90, tex.g) * 0.40 + smoothstep(0.64, 0.92, fine.a) * 0.25;
      float rim = exp(-sq((tex.g - 0.56) / 0.08)) * 0.28;
      bump = normalize(n + (fine.rgb - 0.5) * 0.58 + (tex.rgb - 0.5) * 0.28);
      craterShade = clamp(0.84 - pit + rim + (fine.b - 0.45) * 0.26, 0.36, 1.32);
    }

    // Rich mineral & frost palette: dark iron-basalt, warm rust-ochre silicate, dusty water-ice patches.
    vec3 ironRock = vec3(0.18, 0.13, 0.10);
    vec3 ochreRock = vec3(0.46, 0.30, 0.18);
    vec3 frostCol = vec3(0.58, 0.66, 0.76);
    vec3 baseRock = mix(ironRock, ochreRock, smoothstep(0.24, 0.78, tex.r)) * craterShade;
    float frostMask = smoothstep(0.38, 0.78, vIce * 0.80 + tex.b * 0.30 - 0.12);
    vec3 albedo = mix(baseRock, frostCol * (0.78 + 0.35 * tex.g), frostMask);

    // Raking 60-deg golden side light: crisp sunlit half with deep crater shadows, moody dark shadow half!
    float macroLit = smoothstep(-0.10, 0.18, dot(n, l));
    float ndl = max(dot(bump, l), 0.0);
    float ndv = max(dot(bump, v), 0.08);
    float regolith = ndl / (ndl + ndv * 0.52 + 0.12) * macroLit;
    float fres = pow(1.0 - max(dot(bump, v), 0.0), 3.2) * smoothstep(-0.04, 0.55, dot(n, l)) * 0.26;
    vec3 h = normalize(l + v);
    float glint = pow(max(dot(bump, h), 0.0), 40.0) * 0.16 * frostMask * smoothstep(0.08, 0.30, ndl);

    vec3 keyCol = mix(uSunColor, vec3(1.0, 0.68, 0.30), 0.50);
    vec3 lit = (albedo * (regolith * 2.15 + fres) + vec3(glint)) * keyCol * uStarPower;

    // Soft warm amber disc-bounce fill on the shadowed side (keeps shadows rich, never flat grey).
    lit += albedo * vec3(0.95, 0.48, 0.18) * (0.065 + 0.035 * (1.0 - abs(n.y))) * uStarPower;

    // Warm dark-bronze aerial perspective softly erasing distant pebbles into the golden dust mist!
    float fog = 1.0 - exp(-max(vCamDist - 0.40, 0.0) * 0.44);
    vec3 mistCol = mix(vec3(0.20, 0.09, 0.03), vec3(0.38, 0.19, 0.07), smoothstep(3.2, 0.8, length(vWorld))) * uStarPower;
    lit = mix(lit, mistCol, fog * 0.72);
    float distAlpha = 1.0 - smoothstep(2.3, 5.2, vCamDist);

    o = vec4(lit, vFade * distAlpha);
  }
`;

// Single loop for 3-tap finite-difference rock normal -> rockDisp compiled once!
const ROCK_VERT_HELPERS = /* glsl */ `
  float rockDisp(vec3 p, float s) {
    float l1 = sin(p.x * 2.5 + s * 1.3) * cos(p.y * 2.2 - s * 0.7) * sin(p.z * 2.7 + s * 2.1);
    float l2 = abs(sin(p.x * 4.8 - p.y * 4.2 + s * 2.9)) * 0.5 + abs(cos(p.z * 5.1 + p.x * 3.8 - s * 1.4)) * 0.5 - 0.5;
    float l3 = sin(p.y * 8.6 + p.z * 7.4 + s * 4.1) * cos(p.x * 8.1 - s * 2.3);
    return 1.0 + 0.28 * l1 - 0.19 * l2 + 0.07 * l3;
  }

  void displacedRock(vec3 p, float seed, float eps, out vec3 p0, out vec3 nLocal) {
    vec3 t1 = normalize(cross(abs(p.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0), p));
    vec3 t2 = cross(p, t1);
    vec3 pts[3];
    for (int k = 0; k < 3; k++) {
      vec3 q = k == 0 ? p : normalize(p + (k == 1 ? t1 : t2) * eps);
      pts[k] = q * rockDisp(q, seed);
    }
    p0 = pts[0];
    nLocal = normalize(cross(pts[1] - p0, pts[2] - p0));
    if (dot(nLocal, p) < 0.0) nLocal = -nLocal;
  }

  mat3 axisAngle(vec3 u, float a) {
    float c = cos(a), s = sin(a), t = 1.0 - c;
    return mat3(
      t*u.x*u.x + c,       t*u.x*u.y - s*u.z, t*u.x*u.z + s*u.y,
      t*u.x*u.y + s*u.z,   t*u.y*u.y + c,     t*u.y*u.z - s*u.x,
      t*u.x*u.z - s*u.y,   t*u.y*u.z + s*u.x, t*u.z*u.z + c
    );
  }
`;

export function createPebbles(ctx, shared) {
  const group = new THREE.Group();

  const uniforms = {
    uNoise: { value: ctx.noise },
    uTime: shared.uFlowTime,
    uP: shared.uP,
    uShow: { value: 0 },
    uKeyLight: shared.uKeyLight,
    uSunColor: shared.uSunColor,
    uStarPower: shared.uStarPower,
    uInside: shared.uInside,
  };

  // --- 1. Six hero craggy cratered boulders at staggered depths ---
  // Framed in P's orbital frame (tang, out, up) so they create rich 3D depth across center & right (15..75% height)
  // while leaving the forming protoplanet (at P, right third), the Sun (upper-left), text (lower-left) and clock (lower-right) clear!
  const HERO_SPECS = [
    // 1. Large near foreground boulder (lower-center, crisp cratered hero in the foreground!)
    { tang:  0.54, out:  0.22, up: -0.05, size: 0.052, ice: 0.25, seed: 11.4, spin:  0.18, stretch: [1.30, 0.84, 1.05] },
    // 2. Near-mid boulder upper-center (between Sun and protoplanet, upper third)
    { tang:  0.40, out:  0.02, up:  0.14, size: 0.040, ice: 0.55, seed: 27.2, spin: -0.22, stretch: [1.18, 0.92, 0.78] },
    // 3. Mid-ground boulder center-left (above the text box, framing the Sun's warm glow)
    { tang:  0.34, out: -0.26, up: -0.01, size: 0.038, ice: 0.35, seed: 41.8, spin:  0.15, stretch: [0.88, 1.22, 0.95] },
    // 4. Mid-distance boulder lower-right-center (strictly above the lower-right clock, inside 15..75% height!)
    { tang:  0.26, out:  0.14, up: -0.05, size: 0.040, ice: 0.30, seed: 58.6, spin: -0.14, stretch: [1.24, 0.78, 1.10] },
    // 5. Further boulder drifting between Sun & forming protoplanet (veiled by golden dust mist!)
    { tang: -0.16, out: -0.24, up:  0.06, size: 0.058, ice: 0.65, seed: 73.1, spin:  0.12, stretch: [1.14, 0.90, 1.26] },
    // 6. Far boulder flanking the upper-right edge past the protoplanet
    { tang: -0.18, out:  0.42, up:  0.16, size: 0.046, ice: 0.50, seed: 89.5, spin: -0.16, stretch: [0.92, 1.18, 0.82] },
  ];

  const heroBase = new THREE.IcosahedronGeometry(1, 3);
  const heroGeo = new THREE.InstancedBufferGeometry();
  heroGeo.index = heroBase.index;
  heroGeo.attributes.position = heroBase.attributes.position;
  heroGeo.attributes.normal = heroBase.attributes.normal;
  heroGeo.instanceCount = HERO_SPECS.length;
  heroBase.dispose();

  const hPos = new Float32Array(HERO_SPECS.length * 4);
  const hMeta = new Float32Array(HERO_SPECS.length * 4);
  const hStretch = new Float32Array(HERO_SPECS.length * 4);
  HERO_SPECS.forEach((b, i) => {
    hMeta.set([b.ice, b.spin, b.seed, 0], i * 4);
    hStretch.set([...b.stretch, 0], i * 4);
  });
  const hPosAttr = new THREE.InstancedBufferAttribute(hPos, 4);
  heroGeo.setAttribute('aCenter', hPosAttr);
  heroGeo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(hMeta, 4));
  heroGeo.setAttribute('aStretch', new THREE.InstancedBufferAttribute(hStretch, 4));

  const heroMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthTest: true,
    depthWrite: true,
    uniforms,
    vertexShader: /* glsl */ `
      in vec4 aCenter, aMeta, aStretch;
      uniform float uTime, uShow;
      out vec3 vNormal;
      out vec3 vWorld;
      out vec3 vLocal;
      out float vIce;
      out float vFade;
      out float vSeed;
      out float vCamDist;
      ${COMMON}${ROCK_VERT_HELPERS}

      void main() {
        vec3 center = aCenter.xyz;
        float camDist = length(center - cameraPosition);
        vFade = uShow * smoothstep(0.28, 0.62, camDist);
        if (vFade < 0.004) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }

        vec3 p0, nLocal;
        float seed = aMeta.z;
        displacedRock(normalize(position), seed, 0.035, p0, nLocal);

        vec3 ax = normalize(vec3(sin(seed), cos(seed * 1.7), sin(seed * 2.3)));
        mat3 R = axisAngle(ax, uTime * aMeta.y + seed);
        vec3 stretch = aStretch.xyz;
        vec3 worldPos = center + R * (p0 * stretch * aCenter.w);
        vNormal = normalize(R * (nLocal / stretch));
        vWorld = worldPos;
        vLocal = p0;
        vIce = aMeta.x;
        vSeed = seed;
        vCamDist = camDist;

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: ROCK_FRAG,
  });

  const heroMesh = new THREE.Mesh(heroGeo, heroMat);
  heroMesh.frustumCulled = false;
  heroMesh.renderOrder = 4;
  group.add(heroMesh);
  ctx.own(heroGeo, heroMat);

  // --- 2. Hundreds of smaller irregular pebbles & dust grains sweeping through the disc plane ---
  const count = ctx.quality.count(480);
  const swarmBase = new THREE.IcosahedronGeometry(1, 1);
  const swarmGeo = new THREE.InstancedBufferGeometry();
  swarmGeo.index = swarmBase.index;
  swarmGeo.attributes.position = swarmBase.attributes.position;
  swarmGeo.attributes.normal = swarmBase.attributes.normal;
  swarmGeo.instanceCount = count;
  swarmBase.dispose();

  const rnd = random(131);
  const aOrbit = new Float32Array(count * 4);
  const aRock = new Float32Array(count * 4);
  const aAxis = new Float32Array(count * 4);

  for (let i = 0; i < count; i++) {
    let r, phi0, yOff, size;
    if (i < count * 0.58) {
      r = rnd.range(1.15, 3.85);
      phi0 = rnd.range(4.15, 6.20);
      yOff = rnd.normal() * 0.19;
      size = Math.min(0.0025 * (rnd() + 0.015) ** -0.50, 0.024);
    } else {
      r = 0.85 + 4.35 * rnd() ** 0.78;
      phi0 = rnd() * TAU;
      yOff = rnd.normal() * (0.04 * r ** 1.25);
      size = Math.min(0.0023 * (rnd() + 0.016) ** -0.48, 0.020);
    }
    const omega = 0.095 * r ** -1.35;
    const ice = Math.min(1, Math.max(0, (r - 1.75) / 1.65 + rnd.range(-0.22, 0.22)));

    aOrbit.set([r, phi0, yOff, omega], i * 4);
    aRock.set([size, ice, rnd.range(0.16, 0.65) * (rnd() < 0.5 ? -1 : 1), rnd.range(1.0, 99.0)], i * 4);
    const ax = rnd.normal(), ay = rnd.normal(), az = rnd.normal(), m = Math.hypot(ax, ay, az) || 1;
    aAxis.set([ax / m, ay / m, az / m, rnd.range(0.62, 1.48)], i * 4);
  }

  swarmGeo.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(aOrbit, 4));
  swarmGeo.setAttribute('aRock', new THREE.InstancedBufferAttribute(aRock, 4));
  swarmGeo.setAttribute('aAxis', new THREE.InstancedBufferAttribute(aAxis, 4));

  const swarmMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthTest: true,
    depthWrite: true,
    uniforms,
    vertexShader: /* glsl */ `
      in vec4 aOrbit, aRock, aAxis;
      uniform float uTime, uP, uShow;
      out vec3 vNormal;
      out vec3 vWorld;
      out vec3 vLocal;
      out float vIce;
      out float vFade;
      out float vSeed;
      out float vCamDist;
      ${COMMON}${ROCK_VERT_HELPERS}

      void main() {
        float r = aOrbit.x;
        float phi = aOrbit.y + aOrbit.w * (uTime + uP * 3.5);
        vec3 center = vec3(cos(phi) * r, aOrbit.z, sin(phi) * r);
        float camDist = length(center - cameraPosition);

        vFade = uShow * smoothstep(0.28, 0.72, camDist);
        if (vFade < 0.004 || camDist > 5.3) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }

        vec4 clipCenter = projectionMatrix * viewMatrix * vec4(center, 1.0);
        vec2 ndc = clipCenter.xy / max(clipCenter.w, 0.001);
        float sizeBoost = smoothstep(0.005, 0.018, aRock.x);
        vFade *= 1.0 - 0.75 * smoothstep(-0.10, -0.58, ndc.x) * smoothstep(-0.08, -0.52, ndc.y) * sizeBoost;
        if (vFade < 0.004) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }

        vec3 p0, nLocal;
        float seed = aRock.w;
        displacedRock(normalize(position), seed, 0.05, p0, nLocal);

        vec3 stretch = vec3(aAxis.w, 1.0 / sqrt(aAxis.w), mix(0.70, 1.24, fract(seed * 0.37)));
        mat3 R = axisAngle(aAxis.xyz, uTime * aRock.z + seed);
        vec3 worldPos = center + R * (p0 * stretch * aRock.x);
        vNormal = normalize(R * (nLocal / stretch));
        vWorld = worldPos;
        vLocal = p0;
        vIce = aRock.y;
        vSeed = seed;
        vCamDist = camDist;

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: ROCK_FRAG,
  });

  const swarmMesh = new THREE.Mesh(swarmGeo, swarmMat);
  swarmMesh.frustumCulled = false;
  swarmMesh.renderOrder = 4;
  group.add(swarmMesh);
  ctx.own(swarmGeo, swarmMat);

  function updateHeroes(anchorPos, tang, out, time, reduced) {
    const t = reduced ? 0 : time;
    for (let i = 0; i < HERO_SPECS.length; i++) {
      const b = HERO_SPECS[i];
      const drift = Math.sin(t * 0.09 + b.seed) * 0.05;
      const dt = b.tang + drift;
      hPos[i * 4]     = anchorPos.x + tang.x * dt + out.x * b.out;
      hPos[i * 4 + 1] = anchorPos.y + b.up + Math.cos(t * 0.07 + b.seed) * 0.010;
      hPos[i * 4 + 2] = anchorPos.z + tang.z * dt + out.z * b.out;
      hPos[i * 4 + 3] = b.size;
    }
    hPosAttr.needsUpdate = true;
  }

  return { group, uniforms, updateHeroes };
}
