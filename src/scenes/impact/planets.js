// Procedural high-resolution spheres for proto-Earth, its analytical atmosphere shell,
// Theia (with vertex shearing & dissolution), and the newborn Moon.
// Uses GPU-baked seamless spherical geology maps + live 3D micro-detail for planetarium sharpness at ~1 ms/frame.
import * as THREE from 'three';
import { COLOR, COMMON, NOISE } from '../../engine/glsl.js';
import { bakePlanetMaps } from './bake.js';
import { IMPACT_DIR, LAVA_GLSL, R_EARTH, R_MOON, R_THEIA, SHADOW_RING_GLSL, SUN_DIR } from './config.js';

const SAMPLE_SPHERE_GLSL = /* glsl */ `
vec2 sphereUv(vec3 n) {
  return vec2(atan(n.z, n.x) / TAU + 0.5, asin(clamp(n.y, -1.0, 1.0)) / PI + 0.5);
}
vec4 sampleSphere(sampler2D map, vec3 n) {
  vec2 uv = sphereUv(n);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= round(dx.x);
  dy.x -= round(dy.x);
  return textureGrad(map, uv, dx, dy);
}
`;

export function createPlanets(ctx) {
  const group = new THREE.Group();
  const maps = bakePlanetMaps(ctx);

  const shared = {
    uP: { value: 0 },
    uTime: ctx.uTime,
    uSun: { value: SUN_DIR.clone() },
    uImpactDir: { value: IMPACT_DIR.clone() }, // updated in index.js to lock onto Earth's local frame at p = 0.30!
    uImpactWorld: { value: IMPACT_DIR.clone() },
    uTheiaPos: { value: new THREE.Vector3(3, 0, 3) },
    uTheiaVel: { value: new THREE.Vector3(-0.5, 0, -0.86) },
    uTheiaShear: { value: 0 },
    uMoonPos: { value: new THREE.Vector3(4.35, 0, 0) },
    uMoonScale: { value: 0 },
    uNoise: { value: ctx.noise },
  };

  // =========================================================================
  // 1. PROTO-EARTH
  // =========================================================================
  const earthGeo = new THREE.SphereGeometry(R_EARTH, 128, 96);
  const earthMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...shared, uMap: { value: maps.earthMap } },
    vertexShader: /* glsl */ `
      uniform float uP;
      uniform vec3 uImpactDir;
      out vec3 vLocal, vWorldPos, vWorldN;
      flat out mat3 vRot;
      ${COMMON}
      void main() {
        vec3 n = normalize(position);
        vLocal = n;
        vRot = mat3(modelMatrix);

        // Travelling shock-wave crest + excavated impact basin locked to Earth's crust at p = 0.30.
        float theta = acos(clamp(dot(n, uImpactDir), -1.0, 1.0));
        float shockP = remap(uP, 0.298, 0.56, 0.0, 1.0);
        float frontTheta = 0.16 + shockP * PI * 1.04;
        float waveEnv = smoothstep(0.30, 0.325, uP) * (1.0 - smoothstep(0.49, 0.62, uP));
        float shockRing = exp(-sq((theta - frontTheta) / 0.085)) * 0.022 * waveEnv;
        float craterDep = -0.048 * exp(-sq(theta / 0.28)) * smoothstep(0.30, 0.355, uP) * (1.0 - smoothstep(0.46, 0.62, uP));
        vec3 displaced = position + n * (shockRing + craterDep);

        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = wp.xyz;
        vWorldN = normalize(mat3(modelMatrix) * n);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      precision highp sampler3D;
      in vec3 vLocal, vWorldPos, vWorldN;
      flat in mat3 vRot;
      out vec4 o;
      uniform float uP, uTime;
      uniform vec3 uSun, uImpactDir, uImpactWorld, uTheiaPos;
      uniform sampler2D uMap;
      uniform sampler3D uNoise;
      ${COMMON}${COLOR}${SHADOW_RING_GLSL}${LAVA_GLSL}${SAMPLE_SPHERE_GLSL}

      float earthElev(vec3 n) {
        vec4 m = sampleSphere(uMap, n);
        vec4 d0 = texture(uNoise, n * 2.1 + 0.1);
        vec4 d1 = texture(uNoise, n * 6.0 + d0.rgb * 0.08);
        return m.r + (d0.b - 0.5) * 0.08 + (d1.a - 0.5) * 0.04;
      }

      void main() {
        vec3 nL = normalize(vLocal);
        vec3 N = normalize(vWorldN);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSun);
        float p = uP;

        vec4 geo = sampleSphere(uMap, nL);
        vec4 micro0 = texture(uNoise, nL * 2.1 + 0.1);
        vec4 micro1 = texture(uNoise, nL * 6.0 + micro0.rgb * 0.08);

        vec3 upRef = abs(nL.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 T = normalize(cross(upRef, nL));
        vec3 B = cross(nL, T);
        const float eps = 0.0024;
        float h0 = geo.r + (micro0.b - 0.5) * 0.08 + (micro1.a - 0.5) * 0.04;
        float hx = earthElev(normalize(nL + T * eps));
        float hy = earthElev(normalize(nL + B * eps));
        vec3 Tw = normalize(vRot * T);
        vec3 Bw = normalize(vRot * B);

        // --- Phase 1: Tidal cracking concentrated on the Earth hemisphere facing Theia ---
        vec3 toTheia = normalize(uTheiaPos - vWorldPos);
        float tidalFace = smoothstep(-0.05, 0.88, dot(N, toTheia));
        float tidalRamp = smoothstep(0.04, 0.30, p) * (1.0 - smoothstep(0.35, 0.45, p));
        float tidalHeat = tidalFace * tidalRamp;

        // Razor-thin fractal volcanic rifts + micro-fissures (leaves 88% dark scarred basalt crust!).
        float fineCrack = pow(saturate(micro0.b * 0.62 + micro1.b * 0.54), 5.2);
        float crackNet = saturate(geo.g * 1.25 + fineCrack * 0.55 * smoothstep(0.14, 0.68, geo.g + tidalHeat * 0.55));
        float caldera = geo.b;

        // --- Phase 2: Curved fine shock front centered on impact point (<= 5% white!) ---
        float theta = acos(clamp(dot(nL, uImpactDir), -1.0, 1.0));
        // Subtle organic crustal warp keeps the front clearly a curved circular arc, not a vertical sawtooth.
        float thetaWarp = (micro0.r - 0.5) * 0.11 + (micro1.b - 0.5) * 0.055 + (geo.r - 0.5) * 0.06;
        float thetaJ = theta + thetaWarp;
        // Slower sweep so at p = 0.38 frontTheta ~ 1.0 rad (~57 deg) -> dramatic curved arc on Earth's visible face!
        float shockP = remap(p, 0.298, 0.56, 0.0, 1.0);
        float frontTheta = 0.16 + shockP * PI * 1.04;
        float shockActive = smoothstep(0.295, 0.312, p);
        float frontFade = 1.0 - smoothstep(0.48, 0.58, p);
        float behindFront = shockActive * smoothstep(frontTheta + 0.06, frontTheta - 0.05, thetaJ);
        // Fine razor-sharp glowing orange shock crest (sigma = 0.036, not a wide white wall!).
        float onFront = shockActive * exp(-sq((thetaJ - frontTheta) / 0.036)) * frontFade;
        // Dark crust fracturing violently with glowing orange-red cracks just AHEAD of the advancing shock front!
        float aheadBand = shockActive * frontFade * smoothstep(frontTheta - 0.02, frontTheta + 0.03, thetaJ) * (1.0 - smoothstep(frontTheta + 0.04, frontTheta + 0.26, thetaJ));
        float aheadCracks = aheadBand * smoothstep(0.24, 0.72, crackNet + fineCrack * 0.65);

        // Compact warm-white core near the impact site (covers <= 5% of Earth's surface, never blows out a whole hemisphere!).
        float flashRad = mix(0.10, 0.26, smoothstep(0.295, 0.345, p));
        float flashEnv = smoothstep(0.292, 0.310, p) * (1.0 - smoothstep(0.355, 0.43, p));
        float contactFlash = exp(-sq(theta / flashRad)) * flashEnv;
        // Warm orange-amber bounce glow on nearby dark crust from the contact flash.
        float flashBounce = exp(-sq(theta / 0.72)) * smoothstep(0.295, 0.315, p) * (1.0 - smoothstep(0.35, 0.44, p));

        // --- Phase 3 & 4: Textured magma ocean -> dark cooling basalt rafts -> cooling crust ---
        // Cool crust rafts cleanly through p = 0.44..0.88 so the banded ring shadow pops across Earth's sunlit belly!
        float cooling = smoothstep(0.42, 0.88, p);
        float lateCool = smoothstep(0.68, 0.98, p);

        vec4 conv0 = texture(uNoise, nL * 0.40 + vec3(uTime * 0.0035, -uTime * 0.0025, 0.12));
        vec4 conv1 = texture(uNoise, nL * 1.30 + conv0.rgb * 0.22);
        vec4 conv2 = texture(uNoise, nL * 3.6 - conv1.gbr * 0.14);
        float convField = conv0.r * 0.50 + conv1.g * 0.32 + conv2.b * 0.18;
        float convRift = pow(saturate(1.0 - abs(conv1.r * 2.0 - 1.0)), 4.0) * 0.85 + pow(conv2.b, 3.4) * 0.55;

        // Early Hadean Earth: sharp thin fiery fractures + localized caldera pools, intensifying on tidal face.
        float riftThresh = 0.42 - tidalHeat * 0.28;
        float earlyLava = saturate(
          smoothstep(riftThresh, riftThresh + 0.32, crackNet) * 0.95 +
          smoothstep(0.45 - tidalHeat * 0.18, 0.84, caldera * (0.72 + 0.45 * conv1.b)) * 0.82
        );

        // Global magma ocean behind shock front: dark foundering crust slabs + glowing magma rifts.
        float raftCut = mix(0.28, 0.88, cooling);
        float oceanPatch = smoothstep(raftCut - 0.15, raftCut + 0.13, convField * 0.65 + convRift * 0.45 + crackNet * 0.34);
        float magmaOcean = behindFront * saturate(oceanPatch + convRift * 0.42 * (1.0 - lateCool * 0.88));

        // Late fading ember cracks on dark cooled basalt (p 0.72..1.0).
        float lateCracks = smoothstep(0.48 + lateCool * 0.26, 0.92, crackNet) * (1.0 - lateCool * 0.68);
        float lateCaldera = smoothstep(0.66, 0.95, caldera) * (1.0 - lateCool * 0.82) * 0.48;

        float molten = max(earlyLava * (1.0 - behindFront * 0.78), max(magmaOcean, max(lateCracks, lateCaldera)));
        molten = saturate(molten + onFront * 0.95 + aheadCracks * 0.85 + contactFlash);

        float bumpScale = mix(0.32, 0.035, molten);
        vec3 Nb = normalize(N - (Tw * (hx - h0) + Bw * (hy - h0)) / eps * bumpScale);

        // --- Photographic dark Hadean basalt albedo (rich dark volcanic rock, crisp crater rims) ---
        vec3 basaltDark = vec3(0.018, 0.017, 0.018);
        vec3 basaltMid  = vec3(0.056, 0.048, 0.043);
        vec3 highland   = vec3(0.105, 0.090, 0.078);
        vec3 albedo = mix(basaltDark, basaltMid, smoothstep(0.24, 0.72, geo.r));
        albedo = mix(albedo, highland, smoothstep(0.58, 0.92, geo.r) * (0.40 + 0.60 * geo.a));
        albedo = mix(albedo, albedo * vec3(0.88, 0.95, 1.08), lateCool * 0.62);
        // Darken fractured crust just ahead of the shock front so orange cracks read sharply.
        albedo *= (1.0 - aheadBand * 0.45);

        // --- Physical Blackbody Thermal Emission ---
        float T_early = mix(760.0, 2250.0 + tidalHeat * 850.0, earlyLava) * (0.72 + 0.38 * conv1.b);
        float T_oceanBase = mix(2300.0, 1220.0, cooling);
        // Smooth radial thermal gradient behind shock front: hottest near impact core, molten orange behind front.
        float coreProximity = exp(-sq(theta / 0.46)) * frontFade;
        float T_ocean = (T_oceanBase + coreProximity * 850.0) * (0.52 + 0.54 * convRift + 0.24 * conv2.b) * smoothstep(0.10, 0.64, magmaOcean);
        float T_late = mix(800.0, 1620.0 - lateCool * 380.0, max(lateCracks, lateCaldera));

        float temp = max(T_early * (1.0 - behindFront * 0.86), T_ocean);
        temp = max(temp, max(lateCracks, lateCaldera) * T_late);
        // Gradient: warm white only at compact impact core, rich orange-gold along the fine curved shock front,
        // glowing red-orange stress fissures cracking the dark crust just ahead of the front!
        temp = max(temp, aheadCracks * 2150.0);
        temp = max(temp, onFront * (2650.0 + 550.0 * coreProximity));
        temp = max(temp, contactFlash * 4800.0);

        vec3 emission = lavaColor(temp);
        // Tight warm-white HDR punch strictly confined to the small impact core (<= 5% of disc).
        emission += blackbody(4600.0, 1.1) * contactFlash * 4.2;

        // --- Direct sunlight + crisp terminator + strong banded ring shadow ---
        float ndlRaw = dot(N, L);
        float ndlBump = max(dot(Nb, L), 0.0);
        float horizon = smoothstep(-0.04, 0.12, ndlRaw);
        float ringShad = ringShadowOnEarth(vWorldPos, L, p);
        float sunVis = horizon * ringShad;

        vec3 H = normalize(L + V);
        float spec = pow(max(dot(Nb, H), 0.0), 22.0) * 0.06 * (1.0 - molten);
        vec3 sunCol = vec3(1.06, 0.99, 0.92) * 3.05;
        vec3 litRock = (albedo * ndlBump + spec) * sunCol * sunVis * (1.0 - molten * 0.62);
        // Flash reflection onto Earth's dark crust next to the grazing impact.
        litRock += albedo * vec3(1.0, 0.64, 0.28) * flashBounce * 4.2;

        // --- Primordial steam & swirling first clouds (p = 0.72 -> 1.0) ---
        float cloudPresence = smoothstep(0.72, 0.96, p);
        vec3 cloudLayer = vec3(0.0);
        float cloudAlpha = 0.0;
        if (cloudPresence > 0.002) {
          float spin = uTime * 0.007;
          float twist = spin + nL.y * 0.90;
          float ct = cos(twist), st = sin(twist);
          vec3 cp = vec3(nL.x * ct - nL.z * st, nL.y * 1.55, nL.x * st + nL.z * ct);
          vec4 c0 = texture(uNoise, cp * 0.46 + vec3(0.15, 0.0, 0.25));
          vec4 c1 = texture(uNoise, cp * 1.45 + vec3(c0.r * 0.38, c0.g * 0.16, c0.b * 0.38));
          vec4 c2 = texture(uNoise, cp * 3.9 + c1.rgb * 0.14);
          float wisps = c0.r * 0.50 + c1.g * 0.32 + c2.b * 0.18;
          cloudAlpha = smoothstep(0.51, 0.79, wisps) * cloudPresence * 0.68;
          litRock *= (1.0 - cloudAlpha * 0.54);
          float cNdl = max(dot(N, L), 0.0);
          vec3 termTint = mix(vec3(1.15, 0.56, 0.30), vec3(0.86, 0.90, 0.96), smoothstep(0.0, 0.30, ndlRaw));
          vec3 cloudSun = termTint * cNdl * 1.62 * ringShad;
          vec3 cloudUnderGlow = emission * 0.18;
          cloudLayer = cloudSun + cloudUnderGlow;
        }

        vec3 color = mix(litRock + emission, cloudLayer + emission * 0.18, cloudAlpha);

        // --- On-surface smoky -> steam atmospheric limb ---
        float ndv = max(dot(N, V), 0.0);
        float fresnel = pow(1.0 - ndv, 3.8);
        float moltenAtmo = smoothstep(0.31, 0.46, p) * (1.0 - smoothstep(0.68, 0.92, p));
        vec3 atmoDay = mix(vec3(0.42, 0.30, 0.22), vec3(0.76, 0.38, 0.14), moltenAtmo);
        atmoDay = mix(atmoDay, vec3(0.34, 0.50, 0.72), lateCool);
        float atmoSun = smoothstep(-0.15, 0.40, ndlRaw) * mix(1.0, ringShad, 0.82);
        vec3 atmoMagma = vec3(0.95, 0.28, 0.06) * (0.03 + 0.38 * moltenAtmo) * fresnel;
        color += atmoDay * fresnel * atmoSun * 0.68 + atmoMagma;

        o = vec4(color, 1.0);
      }
    `,
  });
  const earth = new THREE.Mesh(earthGeo, earthMat);
  earth.renderOrder = 1;
  group.add(earth);
  ctx.own(earthGeo, earthMat);

  // =========================================================================
  // 2. EARTH ANALYTICAL ATMOSPHERE LIMB SHELL
  // =========================================================================
  const atmoR = R_EARTH * 1.088;
  const atmoGeo = new THREE.SphereGeometry(atmoR, 96, 64);
  const atmoMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...shared, uAtmoR: { value: atmoR } },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      out vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec3 vWorldPos;
      out vec4 o;
      uniform float uP, uAtmoR;
      uniform vec3 uSun;
      ${COMMON}${SHADOW_RING_GLSL}
      void main() {
        vec3 ro = cameraPosition;
        vec3 rd = normalize(vWorldPos - ro);
        vec2 hitOut = raySphere(ro, rd, vec3(0.0), uAtmoR);
        if (hitOut.y < 0.0) discard;
        float t0 = max(hitOut.x, 0.0);
        float t1 = hitOut.y;
        vec2 hitIn = raySphere(ro, rd, vec3(0.0), 0.998);
        if (hitIn.x > 0.0) t1 = min(t1, hitIn.x);
        if (t1 <= t0) discard;

        float dt = (t1 - t0) / 5.0;
        float moltenAtmo = smoothstep(0.31, 0.46, uP) * (1.0 - smoothstep(0.66, 0.92, uP));
        float lateCool = smoothstep(0.74, 0.98, uP);
        float scaleH = mix(0.022, 0.038, moltenAtmo);

        vec3 dayTint = mix(vec3(0.48, 0.31, 0.20), vec3(0.92, 0.40, 0.12), moltenAtmo);
        dayTint = mix(dayTint, vec3(0.34, 0.56, 0.92), lateCool);
        vec3 sunsetTint = mix(vec3(0.95, 0.28, 0.07), vec3(0.86, 0.42, 0.20), lateCool);

        vec3 acc = vec3(0.0);
        float phase = 0.55 + 1.8 * hg(dot(rd, uSun), 0.52);
        for (int i = 0; i < 5; i++) {
          vec3 pos = ro + rd * (t0 + (float(i) + 0.5) * dt);
          float h = max(length(pos) - 1.0, 0.0);
          float dens = exp(-h / scaleH);
          float sunAng = dot(normalize(pos), uSun);
          float sunLit = smoothstep(-0.15, 0.24, sunAng) * ringShadowOnEarth(pos, uSun, uP);
          vec3 scatterCol = mix(sunsetTint, dayTint, smoothstep(-0.08, 0.32, sunAng));
          vec3 hotGlow = vec3(0.95, 0.26, 0.05) * (0.02 + 0.44 * moltenAtmo) * exp(-h / (scaleH * 0.85));
          acc += (scatterCol * sunLit * phase * 0.65 + hotGlow) * dens * dt;
        }
        o = vec4(acc * 2.15, 1.0);
      }
    `,
  });
  const atmo = new THREE.Mesh(atmoGeo, atmoMat);
  atmo.renderOrder = 3;
  group.add(atmo);
  ctx.own(atmoGeo, atmoMat);

  // =========================================================================
  // 3. THEIA (Mars-sized redder cratered proto-planet; tidal lava cracks + shearing & dissolution)
  // =========================================================================
  const theiaGeo = new THREE.SphereGeometry(R_THEIA, 96, 72);
  const theiaMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...shared, uMap: { value: maps.theiaMap } },
    vertexShader: /* glsl */ `
      uniform float uP, uTheiaShear;
      uniform vec3 uTheiaPos, uTheiaVel;
      out vec3 vLocal, vWorldPos, vWorldN;
      out float vLead, vDissolve;
      flat out mat3 vRot;
      ${COMMON}${NOISE}
      void main() {
        vec3 n = normalize(position);
        vLocal = n;
        vRot = mat3(modelMatrix);

        vec3 fwd = normalize(uTheiaVel);
        vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
        vec3 up = cross(fwd, side);

        vec3 nW = normalize(mat3(modelMatrix) * n);
        float lead = dot(nW, fwd);
        vLead = lead;

        vec4 wp = modelMatrix * vec4(position, 1.0);

        if (uTheiaShear > 0.001) {
          float s = smoothstep(0.0, 1.0, uTheiaShear);
          float nose = max(lead, 0.0);
          wp.xyz -= fwd * nose * s * 0.36;

          float tail = max(-lead, 0.0);
          float tear = gnoise(n * 4.5 + vec3(uTheiaShear * 2.2));
          vec3 graze = normalize(fwd * 0.56 - side * 0.83);
          wp.xyz += graze * tail * tail * s * (0.90 + 0.36 * tear);
          wp.xyz += up * tear * tail * s * 0.20;

          float rW = length(wp.xyz);
          if (rW < 0.94) wp.xyz = normalize(wp.xyz) * mix(rW, 0.94, 0.70);
        }

        vDissolve = smoothstep(0.22, 0.96, uTheiaShear + max(-lead, 0.0) * 0.36 * smoothstep(0.18, 0.58, uTheiaShear));
        vWorldPos = wp.xyz;
        vWorldN = nW;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      precision highp sampler3D;
      in vec3 vLocal, vWorldPos, vWorldN;
      in float vLead, vDissolve;
      flat in mat3 vRot;
      out vec4 o;
      uniform float uP, uTheiaShear;
      uniform vec3 uSun, uImpactWorld;
      uniform sampler2D uMap;
      uniform sampler3D uNoise;
      ${COMMON}${COLOR}${SHADOW_RING_GLSL}${LAVA_GLSL}${SAMPLE_SPHERE_GLSL}

      float theiaElev(vec3 n) {
        vec4 m = sampleSphere(uMap, n);
        vec4 d0 = texture(uNoise, n * 2.2 + 0.3);
        return m.r + (d0.b - 0.5) * 0.075;
      }

      void main() {
        vec3 nL = normalize(vLocal);
        float erodeNoise = texture(uNoise, nL * 1.45 + 0.2).r * 0.72 + texture(uNoise, nL * 4.5).a * 0.22 + 0.06;
        if (vDissolve > erodeNoise) discard;

        vec3 N = normalize(vWorldN);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSun);

        vec4 geo = sampleSphere(uMap, nL);
        vec4 micro = texture(uNoise, nL * 2.2 + 0.3);

        vec3 upRef = abs(nL.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 T = normalize(cross(upRef, nL));
        vec3 B = cross(nL, T);
        const float eps = 0.003;
        float h0 = geo.r + (micro.b - 0.5) * 0.075;
        float hx = theiaElev(normalize(nL + T * eps));
        float hy = theiaElev(normalize(nL + B * eps));
        vec3 Tw = normalize(vRot * T);
        vec3 Bw = normalize(vRot * B);
        vec3 Nb = normalize(N - (Tw * (hx - h0) + Bw * (hy - h0)) / eps * 0.30);

        vec3 darkRust = vec3(0.044, 0.024, 0.018);
        vec3 ochre    = vec3(0.165, 0.078, 0.048);
        vec3 dustRim  = vec3(0.245, 0.132, 0.082);
        vec3 albedo = mix(darkRust, ochre, geo.b);
        albedo = mix(albedo, dustRim, geo.a * 0.45);

        // Tidal cracking strictly driven by Earth's approaching gravity (pitch-black rocky nightside at p = 0,
        // sharp glowing magma rifts opening on the Earth-facing side through p = 0.12..0.30!).
        vec3 toEarth = normalize(-vWorldPos);
        float tidalFace = smoothstep(0.05, 0.85, dot(N, toEarth));
        float tidalRamp = smoothstep(0.08, 0.28, uP);
        float tidalStress = tidalFace * tidalRamp;
        float fineCrack = pow(saturate(micro.b * 0.82), 5.0);
        float crackNet = saturate(geo.g * 1.45 + fineCrack * 0.40);
        float crackHeat = smoothstep(0.68 - tidalStress * 0.46, 0.92 - tidalStress * 0.30, crackNet) * tidalStress;

        // Darken charred basalt rims directly adjacent to active tidal lava cracks so fissures pop even on the sunlit side.
        albedo *= (1.0 - crackHeat * 0.55);

        // Plunging contact nose melts blinding white-hot; torn trailing edges glow fiercely!
        float noseMelt = smoothstep(0.0, 0.28, uTheiaShear) * smoothstep(0.05, 0.82, vLead);
        float tearEdge = smoothstep(erodeNoise - 0.14, erodeNoise, vDissolve) * smoothstep(0.06, 0.30, uTheiaShear);

        float temp = crackHeat * (1100.0 + tidalStress * 1950.0);
        temp = max(temp, noseMelt * 4800.0 + tearEdge * 4000.0);
        vec3 emission = lavaColor(temp);

        float ndlRaw = dot(N, L);
        float ndl = max(dot(Nb, L), 0.0) * smoothstep(-0.04, 0.12, ndlRaw);
        float eShadow = earthShadow(vWorldPos, L);
        vec3 sunCol = vec3(1.06, 0.99, 0.92) * 2.85;

        // Intense flash illumination cast from the grazing contact pinch onto Theia's flanks!
        vec3 toFlash = normalize(uImpactWorld * 1.05 - vWorldPos);
        float flashLit = max(dot(Nb, toFlash), 0.0) * smoothstep(0.295, 0.315, uP) * (1.0 - smoothstep(0.37, 0.45, uP));
        vec3 earthGlow = vec3(0.55, 0.18, 0.05) * max(dot(N, toEarth), 0.0) * (0.08 + 0.55 * smoothstep(0.26, 0.35, uP)) / max(dot(vWorldPos, vWorldPos), 1.3);

        vec3 color = albedo * (sunCol * ndl * eShadow + earthGlow + vec3(1.0, 0.62, 0.25) * flashLit * 5.2) + emission;

        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.4);
        color += vec3(0.52, 0.25, 0.14) * fresnel * smoothstep(-0.1, 0.4, ndlRaw) * 0.28 * eShadow;

        o = vec4(color, 1.0);
      }
    `,
  });
  const theia = new THREE.Mesh(theiaGeo, theiaMat);
  theia.renderOrder = 1;
  group.add(theia);
  ctx.own(theiaGeo, theiaMat);

  // =========================================================================
  // 4. NEWBORN MOON
  // =========================================================================
  const moonGeo = new THREE.SphereGeometry(R_MOON, 80, 60);
  const moonMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...shared, uMap: { value: maps.moonMap } },
    vertexShader: /* glsl */ `
      out vec3 vLocal, vWorldPos, vWorldN;
      flat out mat3 vRot;
      void main() {
        vLocal = normalize(position);
        vRot = mat3(modelMatrix);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldN = normalize(mat3(modelMatrix) * normalize(position));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      precision highp sampler3D;
      in vec3 vLocal, vWorldPos, vWorldN;
      flat in mat3 vRot;
      out vec4 o;
      uniform float uP;
      uniform vec3 uSun;
      uniform sampler2D uMap;
      uniform sampler3D uNoise;
      ${COMMON}${COLOR}${SHADOW_RING_GLSL}${LAVA_GLSL}${SAMPLE_SPHERE_GLSL}

      float moonElev(vec3 n) {
        vec4 m = sampleSphere(uMap, n);
        vec4 d0 = texture(uNoise, n * 2.5 + 0.4);
        return m.r + (d0.b - 0.5) * 0.07;
      }

      void main() {
        vec3 nL = normalize(vLocal);
        vec3 N = normalize(vWorldN);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSun);

        vec4 geo = sampleSphere(uMap, nL);
        vec4 micro = texture(uNoise, nL * 2.5 + 0.4);

        vec3 upRef = abs(nL.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 T = normalize(cross(upRef, nL));
        vec3 B = cross(nL, T);
        const float eps = 0.0035;
        float h0 = geo.r + (micro.b - 0.5) * 0.07;
        float hx = moonElev(normalize(nL + T * eps));
        float hy = moonElev(normalize(nL + B * eps));
        vec3 Tw = normalize(vRot * T);
        vec3 Bw = normalize(vRot * B);
        vec3 Nb = normalize(N - (Tw * (hx - h0) + Bw * (hy - h0)) / eps * 0.32);

        float maria = geo.g;
        float rille = geo.b;
        float rim = geo.a;

        // Dark lunar basaltic maria + realistic dark-grey cratered highlands.
        vec3 mariaCol = vec3(0.022, 0.022, 0.025);
        vec3 highCol  = vec3(0.108, 0.105, 0.102);
        vec3 ejecta   = vec3(0.175, 0.170, 0.165);
        vec3 albedo = mix(highCol, mariaCol, maria);
        albedo = mix(albedo, ejecta, rim * 0.45);

        // Real 3D cooling proto-Moon (p 0.74..1.0): NEVER a flat uniform orange disc!
        // Dark solidified basalt crust plates cover most of the sphere, cracked by glowing lava rifts
        // that progressively fade from p 0.75 -> 0.95 into a cratered dark grey Moon with a few glowing seas.
        float cool = smoothstep(0.74, 0.96, uP);
        vec4 mConv = texture(uNoise, nL * 1.15 + 0.22);
        float riftNet = pow(saturate(micro.b * 0.65 + mConv.b * 0.55), 3.4);
        // Solidified dark crust plates grow from ~45% at p=0.75 to ~95% at p=0.96.
        float plateThresh = mix(0.46, 0.88, cool);
        float activeFissures = smoothstep(plateThresh - 0.14, plateThresh + 0.14, riftNet * 0.75 + rille * 0.85 + mConv.r * 0.28);
        // Residual glowing magma pools inside the deepest maria.
        float seaPools = maria * smoothstep(0.34, 0.78, mConv.g * 0.55 + rille * 0.80 + maria * 0.20) * (1.0 - smoothstep(0.92, 1.02, uP) * 0.35);

        float lavaMask = saturate(max(activeFissures * (1.0 - cool * 0.65), seaPools * 0.85));
        float T_moon = mix(2250.0, 1580.0, cool) * (0.60 + 0.45 * riftNet) * smoothstep(0.12, 0.65, lavaMask);

        // Physical spherical limb darkening so even hot fissures wrap naturally around a solid 3D globe!
        float ndvGeom = max(dot(N, V), 0.0);
        float limbDark = 0.22 + 0.78 * pow(ndvGeom, 0.45);
        vec3 emission = lavaColor(T_moon) * limbDark * mix(0.95, 0.75, cool);

        // Same upper-left Sun direction as Earth, progressive smooth terminator + tactile crater relief.
        float ndlRaw = dot(N, L);
        float ndl = max(dot(Nb, L), 0.0);
        float ndv = max(dot(Nb, V), 0.05);
        float lommel = ndl / (ndl + ndv * 0.40 + 0.16);
        // Smooth terminator transition (no hard vertical cutoff line!).
        float term = smoothstep(-0.09, 0.24, ndlRaw);
        float sunVis = term * earthShadow(vWorldPos, L);
        vec3 sunCol = vec3(1.06, 0.99, 0.92) * 2.85;
        // Subtle limb darkening on rocky regolith enhances 3D sphericity at every p.
        float rockLimb = 0.55 + 0.45 * pow(ndvGeom, 0.30);

        // Subtle Earthshine on the Moon's Earth-facing nightside (keeps shadowed hemisphere faintly readable as a 3D sphere).
        vec3 toEarth = normalize(-vWorldPos);
        vec3 earthShine = mix(vec3(0.32, 0.13, 0.04), vec3(0.09, 0.12, 0.16), cool) * max(dot(N, toEarth), 0.0) * 0.34;

        vec3 litMoon = albedo * (sunCol * lommel * sunVis * rockLimb + earthShine * rockLimb) * (1.0 - lavaMask * 0.55);
        o = vec4(litMoon + emission, 1.0);
      }
    `,
  });
  const moon = new THREE.Mesh(moonGeo, moonMat);
  moon.renderOrder = 1;
  moon.visible = false;
  group.add(moon);
  ctx.own(moonGeo, moonMat);

  return { group, earth, atmo, theia, moon, uniforms: shared };
}
