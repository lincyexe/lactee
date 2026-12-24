// Ray-marched volume (ctx.volume): compact contact flash, smooth curved molten ejecta
// curtain, continuous anti-aliased orbital debris disc with Earth shadow & Earthshine,
// and analytical solid-planet occlusion.
import * as THREE from 'three';
import { COLOR } from '../../engine/glsl.js';
import { IMPACT_DIR, LAVA_GLSL, R_EARTH, R_THEIA, SHADOW_RING_GLSL, SUN_DIR } from './config.js';

export function createImpactVolume(ctx) {
  const uniforms = {
    uP: { value: 0 },
    uSun: { value: SUN_DIR.clone() },
    uImpactDir: { value: IMPACT_DIR.clone() },
    uTheiaPos: { value: new THREE.Vector3(3, 0, 3) },
    uTheiaVis: { value: 1 },
    uMoonPos: { value: new THREE.Vector3(4.35, 0, 0) },
    uMoonRad: { value: 0 },
    uMoonAng: { value: 0 },
  };

  const volume = ctx.volume({
    steps: 42,
    scale: ctx.quality.volumeScale,
    keep: 0.85,
    renderOrder: 5,
    uniforms,
    march: /* glsl */ `
      uniform float uP, uTheiaVis, uMoonRad, uMoonAng;
      uniform vec3 uSun, uImpactDir, uTheiaPos, uMoonPos;
      ${COLOR}${SHADOW_RING_GLSL}${LAVA_GLSL}

      void evalVolume(vec3 pos, out vec3 emitCol, out vec3 scatCol, out float dens) {
        emitCol = vec3(0.0);
        scatCol = vec3(0.0);
        dens = 0.0;

        float r3 = length(pos);
        if (r3 < 0.99 || r3 > 5.85) return;

        float r = length(pos.xz);
        float p = uP;

        // -----------------------------------------------------------------
        // 1. COMPACT CONTACT FLASH & SMOOTH CURVED EJECTA VAPOUR (p = 0.295 -> 0.49)
        // -----------------------------------------------------------------
        // Fade cleanly out before p = 0.50 so there is NEVER a sharp orange fold over the disc!
        float plumeEnv = smoothstep(0.292, 0.312, p) * (1.0 - smoothstep(0.40, 0.495, p));
        if (plumeEnv > 0.002) {
          float age = max(p - 0.295, 0.0);

          // Compact blinding HDR flash at contact pinch (peaks at p ~ 0.32, fades cleanly by p = 0.375
          // so it never forms a giant white ball blocking Earth at p = 0.38!).
          vec3 contactPt = uImpactDir * 1.08 + vec3(0.06, 0.04, 0.08);
          float dContact = length(pos - contactPt);
          float flashRad = mix(0.12, 0.34, smoothstep(0.295, 0.34, p));
          float flashFade = smoothstep(0.292, 0.306, p) * (1.0 - smoothstep(0.33, 0.38, p));
          float flash = exp(-sq(dContact / flashRad)) * flashFade;

          // Sweeping prograde molten rock-vapour curtain (azimuthal wrap smoothly tapered -> no kink!).
          float ang = atan(-pos.z, pos.x);
          float dAng = mod(ang - (-0.627) + TAU, TAU);
          float arcSpan = 0.35 + age * 26.0;
          // Broad soft angular fade both at leading and trailing ends eliminates any vertical crease.
          float inArc = smoothstep(0.0, 0.35, dAng) * (1.0 - smoothstep(arcSpan * 0.35, arcSpan + 0.95, dAng));
          float armFrac = clamp(dAng / max(arcSpan, 0.35), 0.0, 1.0);
          float rArm = 1.12 + pow(armFrac, 0.78) * (0.55 + age * 15.0);
          float rThick = 0.20 + armFrac * (0.34 + age * 3.0);
          float yThick = 0.16 + armFrac * (0.20 + age * 1.6);

          float sheet = exp(-sq((r - rArm) / rThick)) * exp(-sq(pos.y / yThick)) * inArc;

          float swirl = ang - r * 0.85 - uTime * 0.03;
          vec3 np = vec3(cos(swirl) * r, pos.y * 1.8, sin(swirl) * r) * 0.26;
          vec4 nA = texture(uNoise, np);
          vec4 nB = texture(uNoise, np * 2.3 + nA.rgb * 0.24);
          float fil = pow(smoothstep(0.18, 0.85, nA.r * 0.45 + nB.b * 0.55), 1.45);

          float dCurtain = sheet * fil * 1.95 * plumeEnv;
          float dFlash = flash * 2.1;
          float dTotal = dCurtain + dFlash;
          if (dTotal > 0.002) {
            dens += dTotal;
            float coreHot = exp(-sq((r - rArm) / (rThick * 0.45))) * (1.0 - armFrac * 0.48);
            float T = mix(1650.0, 3400.0, saturate(coreHot * (1.0 - smoothstep(0.32, 0.46, p) * 0.55)));
            T = max(T, saturate(dFlash) * 5200.0);
            emitCol += lavaColor(T) * (dCurtain * 0.58 + dFlash * 2.1);
            scatCol += vec3(0.38, 0.26, 0.18) * dCurtain * 0.38;
          }
        }

        // -----------------------------------------------------------------
        // 2. CONTINUOUS ORBITAL DEBRIS DISC (anti-aliased arcs, zero vertical banding!)
        // -----------------------------------------------------------------
        float discPresence = smoothstep(0.39, 0.52, p) * (1.0 - smoothstep(0.76, 0.965, p));
        if (discPresence > 0.002) {
          float hBase = mix(0.32, 0.048, smoothstep(0.41, 0.68, p));
          float hScale = hBase * (0.48 + 0.12 * r);
          float vert = exp(-sq(pos.y / hScale));
          if (vert > 0.015) {
            float profile = ringProfile(r, p);
            if (profile > 0.002) {
              float ang = atan(-pos.z, pos.x);
              float invR = inversesqrt(max(r, 1.2));
              float keplerPhase = ang - uTime * 0.045 * invR * invR * invR - p * 8.0 * invR * invR;

              // Smooth continuous orbital spiral arms (radial frequency stays well below step Nyquist!).
              float lr = log(max(r, 1.05));
              float sp2 = 0.5 + 0.5 * sin(2.0 * ang - 3.4 * lr - p * 4.5);
              float sp3 = 0.5 + 0.5 * sin(3.0 * ang - 5.2 * lr - p * 6.2 + 1.1);
              float spiral = 0.45 + 0.55 * (sp2 * 0.65 + sp3 * 0.35);

              // Sample noise smoothly along sheared orbital arcs (stretched azimuthally so arcs follow orbits).
              vec3 qArc = vec3(cos(keplerPhase * 0.5) * r * 0.16, pos.y * 1.6, sin(keplerPhase * 0.5) * r * 0.16);
              vec4 n0 = texture(uNoise, qArc);
              vec4 n1 = texture(uNoise, qArc * 2.1 + n0.rgb * 0.16);
              // Gentle orbital-streak modulation (never sharp high-frequency vertical stripes).
              float fil = (0.46 + 0.54 * n0.r) * (0.62 + 0.38 * n1.r) * spiral;

              // Tight elongated proto-moonlet arcs coalescing around r ~ 4.2 at p = 0.68..0.84.
              float clumpWeight = smoothstep(0.66, 0.77, p) * (1.0 - smoothstep(0.83, 0.91, p));
              float clumpBoost = 1.0;
              if (clumpWeight > 0.01 && r > 3.0 && r < 4.9) {
                float dM = atan(sin(ang - uMoonAng), cos(ang - uMoonAng));
                float arcKnots = exp(-sq(dM / 0.24)) + 0.65 * exp(-sq((dM - 0.88) / 0.20)) + 0.65 * exp(-sq((dM + 0.88) / 0.20));
                clumpBoost += clumpWeight * arcKnots * exp(-sq((r - 4.25) / 0.45)) * 1.4;
              }

              float dDisc = profile * vert * fil * clumpBoost * 1.55;
              dens += dDisc;

              float hotFade = 1.0 - smoothstep(0.50, 0.79, p);
              float innerHot = smoothstep(4.4, 1.28, r);
              float T = mix(820.0, 2250.0, hotFade * (0.38 + 0.62 * innerHot)) + n1.b * 200.0 * hotFade;
              emitCol += lavaColor(T) * dDisc * (0.26 + 0.30 * hotFade);

              vec3 dustAlbedo = mix(vec3(0.35, 0.26, 0.18), vec3(0.25, 0.23, 0.22), smoothstep(0.62, 0.90, p));
              scatCol += dustAlbedo * dDisc * 1.32;
            }
          }
        }
      }

      vec4 march(vec3 ro, vec3 rd, float jitter, inout float depth) {
        if (uP < 0.285 || uP > 0.97) return vec4(0.0);

        float boundR = mix(2.35, 5.85, smoothstep(0.30, 0.49, uP));
        vec2 hit = raySphere(ro, rd, vec3(0.0), boundR);
        if (hit.y < 0.0) return vec4(0.0);

        float t0 = max(hit.x, 0.0);
        float t1 = hit.y;

        vec2 hitE = raySphere(ro, rd, vec3(0.0), ${R_EARTH.toFixed(3)});
        if (hitE.x > 0.0) t1 = min(t1, hitE.x);
        if (uTheiaVis > 0.5) {
          vec2 hitT = raySphere(ro, rd, uTheiaPos, ${(R_THEIA * 0.72).toFixed(3)});
          if (hitT.x > 0.0) t1 = min(t1, hitT.x);
        }
        if (uMoonRad > 0.01) {
          vec2 hitM = raySphere(ro, rd, uMoonPos, uMoonRad * 0.98);
          if (hitM.x > 0.0) t1 = min(t1, hitM.x);
        }

        // Tight vertical slab bound concentrates all 42 ray steps directly inside the disc thickness ->
        // tiny step size dt (~0.08 units) and completely smooth, stripe-free orbital rings!
        float slabH = mix(1.05, 0.26, smoothstep(0.39, 0.58, uP));
        if (abs(rd.y) > 1e-4) {
          float ta = (-slabH - ro.y) / rd.y;
          float tb = ( slabH - ro.y) / rd.y;
          t0 = max(t0, min(ta, tb));
          t1 = min(t1, max(ta, tb));
        } else if (abs(ro.y) > slabH) {
          return vec4(0.0);
        }

        if (t1 <= t0) return vec4(0.0);

        float dt = (t1 - t0) / float(STEPS);
        float t = t0 + dt * jitter;

        float phase = 0.48 + 2.0 * hg(dot(rd, uSun), 0.34);
        vec3 sunCol = vec3(1.06, 0.99, 0.92) * 2.2;
        float magmaEarth = smoothstep(0.32, 0.46, uP) * (1.0 - smoothstep(0.68, 0.90, uP));

        vec3 sum = vec3(0.0);
        float T = 1.0;
        float zs = 0.0, ws = 0.0;

        for (int i = 0; i < STEPS && T > 0.015; i++, t += dt) {
          vec3 pos = ro + rd * t;
          vec3 emitCol, scatCol;
          float dens;
          evalVolume(pos, emitCol, scatCol, dens);
          if (dens < 0.0015) continue;

          float eShad = earthShadow(pos, uSun);
          float selfExt = exp(-dens * 0.50);

          float r2 = max(dot(pos, pos), 1.3);
          vec3 earthLight = vec3(0.98, 0.30, 0.07) * magmaEarth * 0.78 / r2;

          vec3 light = scatCol * (sunCol * eShad * phase * selfExt + earthLight) + emitCol;
          float a = 1.0 - exp(-dens * dt * 1.45);
          vec3 c = light * dt * 1.22;
          sum += T * c;
          float w = T * a;
          zs += w * t;
          ws += w;
          T *= (1.0 - a);
        }

        if (ws > 0.0) depth = zs / ws;
        return vec4(sum, 1.0 - T);
      }
    `,
  });

  return { volume, uniforms };
}
