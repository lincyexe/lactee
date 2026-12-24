// Shot `dawn`: cold primordial gas filaments falling into a dark minihalo,
// then ignition of the first Population III star carving an irregular ionised
// bubble with shadowed light rays, followed by other first stars at varied depths.
import * as THREE from 'three';
import { COMMON, COLOR, STAR } from '../../engine/glsl.js';
import { cameraPath, lerp, random, seg, smooth, smoother } from '../../engine/math.js';

export function createDawn(ctx) {
  const group = new THREE.Group();
  const firstPos = new THREE.Vector3(0, 0, 0);

  // Slow, heavy glide into the dark collapsing knot, then easing around the carved ionised bubble
  const path = cameraPath([
    { p: 0.00, pos: [0.55, 0.35, 8.4], look: [0, 0, 0], fov: 40 },
    { p: 0.45, pos: [0.16, 0.12, 5.2], look: [0, 0, 0], fov: 41 },
    { p: 0.72, pos: [-0.85, 0.25, 5.6], look: [0, 0, 0], fov: 43 },
    { p: 1.00, pos: [-2.05, 0.48, 6.8], look: [0, 0, 0], fov: 46 },
  ], { ease: smoother });

  // Secondary nearby Pop III stars at clearly different depths and staggered ignition times
  const siblingDefs = [
    { pos: new THREE.Vector3(3.05, 1.45, -1.65), pOn: 0.61, flux: 16.0, teff: 29000 },
    { pos: new THREE.Vector3(-2.75, -1.40, 1.35), pOn: 0.68, flux: 13.0, teff: 27000 },
    { pos: new THREE.Vector3(2.25, -1.85, -3.15), pOn: 0.75, flux: 12.0, teff: 26000 },
    { pos: new THREE.Vector3(-3.45, 1.70, -2.10), pOn: 0.82, flux: 14.0, teff: 28000 },
  ];

  const volUniforms = {
    uInfall: { value: 0 },
    uEmber: { value: 0 },
    uStarPower: { value: 0 },
    uLightR: { value: 0 },
    uIonR: { value: 0 },
    uSibPos0: { value: siblingDefs[0].pos },
    uSibPos1: { value: siblingDefs[1].pos },
    uSibPos2: { value: siblingDefs[2].pos },
    uSibPow: { value: new THREE.Vector3(0, 0, 0) },
    uDrift: { value: 0 },
  };

  // 36 steps + 2 lean exponential shadow taps + temporal resolve -> crisp volumetric rays at ~6-8 ms
  const volume = ctx.volume({
    steps: 36,
    renderOrder: 1,
    uniforms: volUniforms,
    march: /* glsl */ `
      uniform float uInfall, uEmber, uStarPower, uLightR, uIonR, uDrift;
      uniform vec3 uSibPos0, uSibPos1, uSibPos2, uSibPow;
      ${COLOR}

      // 5 asymmetric primordial filaments converging into the central minihalo
      float filamentField(vec3 p) {
        const vec3 d0 = normalize(vec3( 0.88,  0.34, -0.32));
        const vec3 d1 = normalize(vec3(-0.82, -0.40,  0.40));
        const vec3 d2 = normalize(vec3( 0.14,  0.90,  0.41));
        const vec3 d3 = normalize(vec3(-0.46,  0.22, -0.86));
        const vec3 d4 = normalize(vec3( 0.34, -0.80, -0.49));

        float m = 1e6, t, q2;
        vec3 q;
        t = max(dot(p, d0), 0.0); q = p - d0 * t; q2 = dot(q, q) * (2.6 + 0.14 * t) + t * 0.15; m = min(m, q2);
        t = max(dot(p, d1), 0.0); q = p - d1 * t; q2 = dot(q, q) * (2.8 + 0.15 * t) + t * 0.16; m = min(m, q2);
        t = max(dot(p, d2), 0.0); q = p - d2 * t; q2 = dot(q, q) * (3.2 + 0.16 * t) + t * 0.19; m = min(m, q2);
        t = max(dot(p, d3), 0.0); q = p - d3 * t; q2 = dot(q, q) * (2.9 + 0.15 * t) + t * 0.18; m = min(m, q2);
        t = max(dot(p, d4), 0.0); q = p - d4 * t; q2 = dot(q, q) * (3.2 + 0.16 * t) + t * 0.19; m = min(m, q2);
        return exp(-m);
      }

      // Detailed primordial gas density (infalling filaments + compact minihalo + dense clumps)
      vec3 gasRaw(vec3 p) {
        float r = length(p);
        vec3 dir = r > 1e-4 ? p / r : vec3(0.0, 1.0, 0.0);
        // Outward UV drift makes gas visibly stream inward toward the central knot
        vec3 flow = dir * (uInfall * 0.60 + uDrift * 0.035);
        vec4 n0 = texture(uNoise, p * 0.125 + flow * 0.16);
        vec3 warped = p + (n0.rgb - 0.5) * 0.96;
        vec4 n1 = texture(uNoise, warped * 0.27 + flow * 0.28);

        float fil = filamentField(warped);
        // Compact spherical core so the 5 converging filaments clearly read in both dark and lit phases
        float halo = exp(-r * 0.95) * 1.10;
        float ridge = n1.b * n1.b;
        float clump = n1.g;

        float base = max(fil * 1.02, halo) + fil * halo * 0.35;
        float d = base * (0.32 + 1.46 * ridge + 0.48 * clump) - 0.27 - r * 0.030;
        float knots = smoothstep(0.54, 0.88, clump) * base * 1.50;
        return vec3(max(d + knots, 0.0) * 1.48, n0.r, clump * base);
      }

      // Ultra-fast 1-tap shadow density (single texture fetch, no domain warp) -> keeps dawn < 8 ms
      float gasShadow(vec3 p) {
        float r = length(p);
        vec4 n = texture(uNoise, p * 0.24);
        float base = max(exp(-r * 0.78) * 1.15, filamentField(p) * 0.95);
        float rawD = max(base * (0.34 + 1.35 * n.b * n.b + 0.65 * n.g) - 0.25 - r * 0.030, 0.0) * 1.45;
        if (rawD < 0.008) return 0.0;
        if (uIonR > 0.01) {
          float rEff = r + rawD * 0.75 + (n.r - 0.5) * 1.15 - 0.25;
          rawD *= mix(0.015, 1.0, smoothstep(uIonR - 0.38, uIonR + 0.16, rEff));
        }
        return rawD;
      }

      vec4 march(vec3 ro, vec3 rd, float jitter, inout float depth) {
        vec2 hit = raySphere(ro, rd, vec3(0.0), 5.6);
        if (hit.y < 0.0) return vec4(0.0);
        float t0 = max(hit.x, 0.0), t1 = hit.y;
        float dt = (t1 - t0) / float(STEPS);
        float t = t0 + dt * jitter;

        // First star: ~90,000 K Pop III (clamped to 30,000 K in blackbody())
        vec3 starCol = blackbody(30000.0, 1.35);
        vec3 ionEdgeCol = mix(blackbody(22000.0, 1.3), vec3(0.30, 0.78, 1.0), 0.45);
        vec3 hAlphaHint = vec3(0.94, 0.22, 0.42);

        vec3 sum = vec3(0.0);
        float T = 1.0, zs = 0.0, ws = 0.0;

        for (int i = 0; i < STEPS && T > 0.025; i++, t += dt) {
          vec3 p = ro + rd * t;
          float r = length(p);
          vec3 g = gasRaw(p);
          float rawD = g.x, nLow = g.y, clump = g.z;

          // Finite speed-of-light sphere expanding from (0,0,0)
          float litMask = uStarPower > 0.001 ? (1.0 - smoothstep(uLightR - 0.38, uLightR + 0.08, r)) : 0.0;

          // Irregular ionised bubble: UV punches far into low-density gaps, stalls on dense filaments
          float carve = 1.0;
          float frontGlow = 0.0;
          if (uIonR > 0.01) {
            float rEff = r + rawD * 0.75 + (nLow - 0.5) * 1.15 - 0.25;
            float innerClear = smoothstep(uIonR * 0.22, uIonR * 0.52 + 0.14, r);
            carve = smoothstep(uIonR - 0.38, uIonR + 0.16, rEff) * innerClear;
            float rimDist = abs(rEff - uIonR);
            frontGlow = exp(-rimDist * rimDist * 34.0) * smoothstep(0.06, 0.70, rawD) * litMask * innerClear;
          }

          float d = rawD * mix(0.014, 1.0, carve);
          // Localized scattering mist inside r < 4.2 so god-rays shine without taxing empty outer space
          float scatterHaze = 0.024 * exp(-r * 0.36) * smoothstep(4.5, 2.0, r) * litMask * (0.35 + 0.65 * smoothstep(0.0, 0.85, uIonR));
          float dTotal = d + scatterHaze;

          if (dTotal < 0.004 && frontGlow < 0.005) continue;

          vec3 col = vec3(0.0);

          // 1. Cold dark primordial gas: almost black, sculpted blue-grey rim along infalling tendrils
          if (d > 0.006) {
            float skin = smoothstep(0.02, 0.20, d) * exp(-d * 1.30);
            float grazing = 0.40 + 0.60 * saturate(dot(normalize(p + 1e-4), normalize(vec3(0.5, 0.7, 0.4))) * 0.5 + 0.5);
            float coreShade = 0.42 + 0.58 * exp(-r * 0.34);
            col += vec3(0.026, 0.040, 0.066) * (0.12 + 1.95 * skin) * grazing * coreShade * (1.0 - 0.80 * litMask);

            // Subtle deep-crimson protostellar core warming right before ignition (p ~ 0.34..0.46)
            if (uEmber > 0.001 && r < 1.1) {
              col += vec3(0.52, 0.13, 0.03) * exp(-r * r * 5.2) * uEmber;
            }
          }

          // 2. First star illumination + 2-sample exponential shadows -> crisp volumetric light rays
          if (litMask > 0.005) {
            float r2 = r * r + 0.28;
            vec3 toStar = r > 1e-4 ? -p / r : vec3(0.0, 0.0, 1.0);

            float sh = gasShadow(p * 0.66) + gasShadow(p * 0.30);
            float stepLen = min(r, 4.0) * 0.44;
            float shadow = exp(-sh * stepLen * 2.60);

            float mu = dot(rd, toStar);
            float phase = 0.22 + 2.40 * hg(mu, 0.58) + 0.40 * hg(mu, -0.15);

            float wave = exp(-sq((r - uLightR + 0.14) * 3.4)) * smoothstep(0.25, 1.4, uLightR) * (1.0 - smoothstep(4.2, 5.6, uLightR));

            vec3 direct = starCol * uStarPower * litMask * shadow * (phase / r2) * (1.0 + 0.85 * wave);
            vec3 multi = vec3(0.09, 0.22, 0.58) * uStarPower * litMask * (0.055 / (0.85 + r2)) * (0.25 + 0.75 * shadow);

            col += direct * (0.52 + 0.58 * smoothstep(0.0, 0.65, d)) + multi;

            if (frontGlow > 0.005) {
              float rimShadow = 0.22 + 0.78 * shadow;
              vec3 rimTint = mix(ionEdgeCol, hAlphaHint, smoothstep(0.04, 0.42, clump) * 0.44);
              col += rimTint * frontGlow * rimShadow * uStarPower * (1.22 / (0.55 + r * 0.48));
            }
          }

          // 3. Delicate local blue-white kiss on gas near secondary Pop III stars
          if (d > 0.006) {
            if (uSibPow.x > 0.001) {
              float s0 = dot(p - uSibPos0, p - uSibPos0);
              if (s0 < 2.2) col += starCol * uSibPow.x * (0.09 / (0.14 + s0 * 1.8)) * exp(-s0 * 1.5);
            }
            if (uSibPow.y > 0.001) {
              float s1 = dot(p - uSibPos1, p - uSibPos1);
              if (s1 < 2.2) col += starCol * uSibPow.y * (0.08 / (0.14 + s1 * 1.8)) * exp(-s1 * 1.5);
            }
            if (uSibPow.z > 0.001) {
              float s2 = dot(p - uSibPos2, p - uSibPos2);
              if (s2 < 2.2) col += starCol * uSibPow.z * (0.075 / (0.14 + s2 * 1.8)) * exp(-s2 * 1.5);
            }
          }

          float sigma = d * 1.55 + scatterHaze * 0.62;
          float a = 1.0 - exp(-sigma * dt);
          vec3 emit = col * a + ionEdgeCol * frontGlow * 0.14 * dt * uStarPower;

          sum += T * emit;
          float w = T * a;
          zs += w * t;
          ws += w;
          T *= 1.0 - a;
        }

        if (ws > 0.0) depth = zs / ws;
        return vec4(sum, 1.0 - T);
      }
    `,
  });
  group.add(volume.mesh);

  // 2. First Star + nearby sibling Pop III stars (engine STAR chunk, crisp HDR pinpoints)
  const heroStarCount = 1 + siblingDefs.length;
  const heroPos = new Float32Array(heroStarCount * 3);
  const heroMeta = new Float32Array(heroStarCount * 3);
  heroPos.set([0, 0, 0], 0);
  heroMeta.set([1.0, 30000, 0], 0);
  siblingDefs.forEach((s, i) => {
    heroPos.set([s.pos.x, s.pos.y, s.pos.z], (i + 1) * 3);
    heroMeta.set([s.flux, s.teff, i + 1], (i + 1) * 3);
  });

  const heroGeo = ctx.own(new THREE.BufferGeometry());
  heroGeo.setAttribute('position', new THREE.BufferAttribute(heroPos, 3));
  heroGeo.setAttribute('aMeta', new THREE.BufferAttribute(heroMeta, 3));

  const heroUniforms = {
    uPx: ctx.uPx,
    uFirstFlux: { value: 0 },
    uSibFlux: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
  const heroStars = new THREE.Points(heroGeo, ctx.own(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: heroUniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      in vec3 aMeta;
      uniform float uPx, uFirstFlux;
      uniform vec4 uSibFlux;
      out vec3 vColor;
      out float vCore;
      ${COMMON}${COLOR}${STAR}
      void main() {
        int id = int(aMeta.z + 0.5);
        float flux = id == 0 ? uFirstFlux
          : id == 1 ? uSibFlux.x
          : id == 2 ? uSibFlux.y
          : id == 3 ? uSibFlux.z
          : uSibFlux.w;
        if (flux < 0.005) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = starSize(flux, uPx, vCore);
        vColor = blackbody(aMeta.y, 1.35);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec3 vColor;
      in float vCore;
      out vec4 o;
      ${STAR}
      void main() { o = vec4(vColor * starShape(gl_PointCoord, vCore), 1.0); }
    `,
  })));
  heroStars.frustumCulled = false;
  heroStars.renderOrder = 2;
  group.add(heroStars);

  // 3. Distant newborn Pop III stars lighting up across the deep black cosmos (p = 0.58 -> 0.96)
  const farCount = ctx.quality.count(260);
  const farPos = new Float32Array(farCount * 3);
  const farData = new Float32Array(farCount * 3);
  const rng = random(409);
  for (let i = 0; i < farCount; i++) {
    const z = rng.range(-1, 1);
    const phi = rng.range(0, Math.PI * 2);
    const rxy = Math.sqrt(1 - z * z);
    const dist = rng.range(10, 50);
    farPos.set([rxy * Math.cos(phi) * dist, z * dist, rxy * Math.sin(phi) * dist], i * 3);
    const flux = 0.55 + 14.0 * Math.pow(rng(), 2.8);
    const teff = rng.range(18000, 30000);
    const pBirth = rng.range(0.58, 0.93);
    farData.set([flux, teff, pBirth], i * 3);
  }
  const farGeo = ctx.own(new THREE.BufferGeometry());
  farGeo.setAttribute('position', new THREE.BufferAttribute(farPos, 3));
  farGeo.setAttribute('aData', new THREE.BufferAttribute(farData, 3));

  const farUniforms = { uPx: ctx.uPx, uP: { value: 0 } };
  const farStars = new THREE.Points(farGeo, ctx.own(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: farUniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      in vec3 aData;
      uniform float uPx, uP;
      out vec3 vColor;
      out float vCore;
      ${COMMON}${COLOR}${STAR}
      void main() {
        float on = smoothstep(aData.z, aData.z + 0.06, uP);
        if (on < 0.005) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = starSize(aData.x * on, uPx, vCore);
        vColor = blackbody(aData.y, 1.35);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec3 vColor;
      in float vCore;
      out vec4 o;
      ${STAR}
      void main() { o = vec4(vColor * starShape(gl_PointCoord, vCore), 1.0); }
    `,
  })));
  farStars.frustumCulled = false;
  farStars.renderOrder = 0; // behind volume so dark foreground tendrils silhouette in front
  group.add(farStars);

  return {
    group,
    volume,
    firstPos,
    update(camera, target, frame, look) {
      const { p, time, reduced } = frame;
      path(camera, p, target);

      if (!reduced) {
        camera.position.x += Math.sin(time * 0.14) * 0.05;
        camera.position.y += Math.cos(time * 0.11) * 0.035;
        camera.lookAt(target);
      }

      const infall = smooth(seg(p, 0.0, 0.50));
      const ember = smooth(seg(p, 0.34, 0.45)) * (1.0 - smooth(seg(p, 0.45, 0.50)));

      // First star ignition at p = 0.45 -> 0.58: blazing burst, then crisp sustained brilliance
      const ign = smooth(seg(p, 0.45, 0.56));
      const flash = Math.exp(-Math.pow((p - 0.50) / 0.04, 2)) * smooth(seg(p, 0.45, 0.485));
      const starPower = ign * 1.85 + flash * 1.75;

      // Finite speed-of-light front races outward from p = 0.45
      const lightT = seg(p, 0.45, 0.94);
      const lightR = 6.8 * Math.pow(lightT, 0.76);

      // Irregular ionisation bubble opens slightly earlier so clumps & core read clearly by p = 0.75
      const ionT = seg(p, 0.46, 1.0);
      const ionR = 1.86 * Math.pow(smooth(ionT), 0.72);

      volUniforms.uInfall.value = infall;
      volUniforms.uEmber.value = ember;
      volUniforms.uStarPower.value = starPower;
      volUniforms.uLightR.value = lightR;
      volUniforms.uIonR.value = ionR;
      volUniforms.uDrift.value = reduced ? 0 : time;

      // Pinpoint blinding HDR core of the first star
      heroUniforms.uFirstFlux.value = ign * 28.0 + flash * 36.0;

      const s0 = smooth(seg(p, siblingDefs[0].pOn, siblingDefs[0].pOn + 0.07));
      const s1 = smooth(seg(p, siblingDefs[1].pOn, siblingDefs[1].pOn + 0.07));
      const s2 = smooth(seg(p, siblingDefs[2].pOn, siblingDefs[2].pOn + 0.07));
      const s3 = smooth(seg(p, siblingDefs[3].pOn, siblingDefs[3].pOn + 0.07));
      heroUniforms.uSibFlux.value.set(
        s0 * siblingDefs[0].flux,
        s1 * siblingDefs[1].flux,
        s2 * siblingDefs[2].flux,
        s3 * siblingDefs[3].flux,
      );
      volUniforms.uSibPow.value.set(s0 * 1.25, s1 * 1.05, s2 * 0.95);
      farUniforms.uP.value = p;

      look.exposure = lerp(1.0, 1.02, ign);
      look.bloom = lerp(0.42, 0.66, ign) + flash * 0.20;
      look.spread = lerp(0.65, 0.78, ign);
      look.vignette = lerp(0.30, 0.24, ign);
      look.saturation = 1.08;
      look.grain = 0.017;
    },
    anchorShow(p) {
      return smooth(seg(p, 0.46, 0.56));
    },
  };
}
