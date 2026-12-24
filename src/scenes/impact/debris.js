// Ejecta particle swarm (analytical Keplerian arcs + coherent spiral curtain + clump merging)
// and instanced irregular charred-basalt/molten boulders.
import * as THREE from 'three';
import { COLOR, COMMON, NOISE } from '../../engine/glsl.js';
import { random } from '../../engine/math.js';
import { EJECTA_KINEMATICS_GLSL, LAVA_GLSL, SHADOW_RING_GLSL, SUN_DIR } from './config.js';

export function createDebris(ctx) {
  const group = new THREE.Group();
  const rnd = random(4207);

  const uniforms = {
    uP: { value: 0 },
    uTime: ctx.uTime,
    uPx: ctx.uPx,
    uSun: { value: SUN_DIR.clone() },
    uMoonAng: { value: 0 },
    uNoise: { value: ctx.noise },
  };

  // =========================================================================
  // 1. EJECTA PARTICLE SWARM (68,000 crisp grains on tier high — fast & silky)
  // =========================================================================
  const count = ctx.quality.count(68000);
  const posDummy = new Float32Array(count * 3);
  const params0 = new Float32Array(count * 4); // (tLaunch, kind, rFinal, eccInit)
  const params1 = new Float32Array(count * 4); // (phiOffset, incInit, clumpIdx, speedJitter)
  const meta = new Float32Array(count * 3);    // (powerLawSize, albedoSeed, tempBias)

  for (let i = 0; i < count; i++) {
    const u = rnd();
    let kind, tLaunch, rFinal, eccInit, phiOffset, incInit, clumpIdx, jitter;

    if (u < 0.22) {
      // Ballistic fallback fountain (arcs out and plunges back onto Earth)
      kind = 1.0;
      tLaunch = 0.296 + Math.pow(rnd(), 1.45) * 0.088;
      rFinal = 1.32 + Math.pow(rnd(), 0.72) * 2.35;
      eccInit = rnd();
      phiOffset = (rnd() - 0.5) * 0.82;
      incInit = (rnd() - 0.5) * 1.9;
      clumpIdx = 0.0;
      jitter = rnd() - 0.5;
    } else if (u < 0.68) {
      // Sweeping prograde spiral curtain -> circularising banded proto-lunar disc
      kind = 0.0;
      // 12 braided launch filaments create fluid Kegerreis-style streams instead of uniform scatter.
      const stream = Math.floor(rnd() * 12);
      tLaunch = 0.296 + (stream / 12.0) * 0.072 + (rnd() - 0.5) * 0.011;
      rFinal = 1.34 + Math.pow(rnd(), 0.78) * 3.90;
      eccInit = 0.14 + 0.38 * Math.pow(rnd(), 0.88);
      phiOffset = ((stream * 0.618) % 1.0 - 0.5) * 3.4 + rnd.normal() * 0.25;
      incInit = rnd.normal() * 0.44;
      clumpIdx = Math.floor(rnd() * 5);
      jitter = rnd() - 0.5;
    } else {
      // Outer-disc clump-forming material that gathers into 5 proto-moonlets and merges into the Moon
      kind = 2.0;
      tLaunch = 0.300 + Math.pow(rnd(), 1.15) * 0.085;
      rFinal = 2.85 + rnd() * 2.15;
      eccInit = 0.10 + 0.30 * rnd();
      clumpIdx = Math.floor(rnd() * 5);
      phiOffset = (clumpIdx - 2.0) * 0.92 + rnd.normal() * 0.30;
      incInit = rnd.normal() * 0.30;
      jitter = rnd() - 0.5;
    }

    params0.set([tLaunch, kind, rFinal, eccInit], i * 4);
    params1.set([phiOffset, incInit, clumpIdx, jitter], i * 4);

    // Steep power law: 95% crisp sub-pixel/fine silicate grains, tiny fraction of bright embers.
    const size = Math.min(0.48 * Math.pow(rnd() + 0.006, -0.40), 3.6);
    meta.set([size, rnd(), (rnd() - 0.5) * 2.0], i * 3);
  }

  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(posDummy, 3));
  pGeo.setAttribute('aP0', new THREE.BufferAttribute(params0, 4));
  pGeo.setAttribute('aP1', new THREE.BufferAttribute(params1, 4));
  pGeo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 3));

  const pMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    // Premultiplied alpha: emissive fire adds cleanly, cool rock acts as fine sunlit silicate dust.
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      in vec4 aP0, aP1;
      in vec3 aMeta;
      uniform float uP, uTime, uPx, uMoonAng;
      uniform vec3 uSun;
      out vec3 vEmissive;
      out vec3 vDiffuse;
      out float vAlpha;
      out float vHot;
      ${COMMON}${COLOR}${SHADOW_RING_GLSL}${LAVA_GLSL}${EJECTA_KINEMATICS_GLSL}

      void main() {
        EjectaState st = evalEjecta(aP0, aP1, uP, uTime, uMoonAng);
        if (st.alive < 0.004) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }

        vec4 mv = viewMatrix * vec4(st.pos, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = max(-mv.z, 0.25);

        // Keep grains crisp and fine (minimizes overdraw during compact impact curtain and avoids confetti).
        float worldSize = aMeta.x * 0.0080;
        float pxSize = clamp((worldSize / dist) * 480.0 * uPx, 1.0 * uPx, 2.6 * uPx);
        float subPix = saturate((worldSize / dist) * 480.0 / 1.0);
        gl_PointSize = pxSize;

        float sizeHeat = mix(-160.0, 240.0, saturate(aMeta.x / 3.0));
        float T = st.temp + sizeHeat + aMeta.z * 130.0;
        // Brighter incandescent punch during the dramatic ejecta curtain phase (p 0.30..0.49).
        float curtainBoost = mix(1.0, 2.8, smoothstep(0.296, 0.34, uP) * (1.0 - smoothstep(0.45, 0.56, uP)));
        vec3 emis = lavaColor(T) * 0.42 * curtainBoost;

        float shadow = earthShadow(st.pos, uSun);
        vec3 toCam = normalize(cameraPosition - st.pos);
        float phase = 0.52 + 0.58 * max(dot(toCam, -uSun), 0.0) + 0.22 * max(dot(toCam, uSun), 0.0);
        vec3 rockTint = mix(vec3(0.095, 0.085, 0.078), vec3(0.21, 0.185, 0.165), aMeta.y);

        float magmaEarth = smoothstep(0.32, 0.48, uP) * (1.0 - smoothstep(0.68, 0.90, uP));
        float r2 = max(dot(st.pos, st.pos), 1.3);
        vec3 earthLight = vec3(0.95, 0.32, 0.08) * magmaEarth * 0.48 / r2;
        vec3 diff = rockTint * (vec3(1.06, 0.99, 0.92) * 1.95 * shadow * phase + earthLight);

        vHot = smoothstep(1050.0, 2250.0, T);
        float baseAlpha = mix(0.40, 0.12, vHot) * st.alive * (0.24 + 0.76 * subPix);
        vEmissive = emis * st.alive * (0.22 + 0.78 * subPix);
        vDiffuse = diff * baseAlpha;
        vAlpha = baseAlpha;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec3 vEmissive, vDiffuse;
      in float vAlpha, vHot;
      out vec4 o;
      void main() {
        vec2 c = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(c, c);
        if (r2 > 1.0) discard;
        float core = mix(smoothstep(1.0, 0.18, r2), exp(-r2 * 5.0), vHot);
        vec3 col = vDiffuse * core + vEmissive * exp(-r2 * 5.5);
        o = vec4(col, vAlpha * core);
      }
    `,
  });

  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  points.renderOrder = 4;
  group.add(points);
  ctx.own(pGeo, pMat);

  // =========================================================================
  // 2. INSTANCED IRREGULAR MOLTEN/CHARRED BOULDERS (260 shaded macro-debris)
  // =========================================================================
  const blobCount = ctx.quality.count(260);
  const blobBase = new THREE.IcosahedronGeometry(1, 2);
  const blobGeo = new THREE.InstancedBufferGeometry();
  blobGeo.index = blobBase.index;
  blobGeo.attributes.position = blobBase.attributes.position;
  blobGeo.attributes.normal = blobBase.attributes.normal;
  blobGeo.instanceCount = blobCount;
  blobBase.dispose();

  const bP0 = new Float32Array(blobCount * 4);
  const bP1 = new Float32Array(blobCount * 4);
  const bMeta = new Float32Array(blobCount * 4);

  for (let i = 0; i < blobCount; i++) {
    const u = rnd();
    const kind = u < 0.18 ? 1.0 : u < 0.62 ? 0.0 : 2.0;
    const tLaunch = 0.305 + Math.pow(rnd(), 1.25) * 0.085;
    const rFinal = kind === 1.0 ? 1.45 + rnd() * 1.8 : kind === 2.0 ? 3.2 + rnd() * 1.7 : 1.65 + Math.pow(rnd(), 0.8) * 3.2;
    const eccInit = 0.14 + 0.35 * rnd();
    const clumpIdx = Math.floor(rnd() * 5);
    const phiOffset = kind === 2.0 ? (clumpIdx - 2.0) * 0.90 + rnd.normal() * 0.25 : rnd.normal() * 1.2;
    const incInit = rnd.normal() * 0.32;
    const jitter = rnd() - 0.5;
    bP0.set([tLaunch, kind, rFinal, eccInit], i * 4);
    bP1.set([phiOffset, incInit, clumpIdx, jitter], i * 4);
    // Restrained rocky boulder sizes (0.008 .. 0.032 R_E) — tactile scale without giant yellow balls!
    const scale = 0.008 + 0.026 * Math.pow(rnd(), 2.6);
    bMeta.set([scale, rnd() * 100.0, (rnd() - 0.5) * 1.4, 0.70 + rnd() * 0.72], i * 4);
  }

  blobGeo.setAttribute('aP0', new THREE.InstancedBufferAttribute(bP0, 4));
  blobGeo.setAttribute('aP1', new THREE.InstancedBufferAttribute(bP1, 4));
  blobGeo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(bMeta, 4));

  const blobMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    vertexShader: /* glsl */ `
      in vec4 aP0, aP1, aMeta;
      uniform float uP, uTime, uMoonAng;
      out vec3 vWorldPos, vWorldN, vLocal;
      out float vTemp, vSeed;
      ${COMMON}${NOISE}${SHADOW_RING_GLSL}${EJECTA_KINEMATICS_GLSL}

      mat3 rotAxis(vec3 a, float ang) {
        float c = cos(ang), s = sin(ang), t = 1.0 - c;
        return mat3(
          t*a.x*a.x + c,     t*a.x*a.y - s*a.z, t*a.x*a.z + s*a.y,
          t*a.x*a.y + s*a.z, t*a.y*a.y + c,     t*a.y*a.z - s*a.x,
          t*a.x*a.z - s*a.y, t*a.y*a.z + s*a.x, t*a.z*a.z + c
        );
      }

      void main() {
        EjectaState st = evalEjecta(aP0, aP1, uP, uTime, uMoonAng);
        if (st.alive < 0.02) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }

        float scale = aMeta.x * smoothstep(0.0, 0.25, st.alive);
        float seed = aMeta.y;
        vec3 n = normalize(position);
        vLocal = n;
        vSeed = seed;
        // Charred basalt exterior with molten core cracks (keep below white blowout!).
        vTemp = min(st.temp, 2900.0) + 180.0 * (1.0 - smoothstep(0.74, 0.94, uP));

        float d0 = gnoise(n * 2.1 + vec3(seed, seed * 0.37, -seed * 0.61));
        float d1 = gnoise(n * 4.6 + vec3(-seed * 0.5, seed * 0.8, seed * 0.2));
        vec3 shaped = n * (1.0 + d0 * 0.34 + d1 * 0.14);
        shaped.x *= aMeta.w;
        shaped.y *= 1.0 / sqrt(aMeta.w);

        vec3 axis = normalize(vec3(sin(seed), cos(seed * 1.7), sin(seed * 2.3) + 0.2));
        mat3 R = rotAxis(axis, seed + uP * 6.5 * aMeta.z + uTime * 0.32 * aMeta.z);
        vec3 wp = st.pos + (R * shaped) * scale;
        vWorldPos = wp;
        vWorldN = normalize(R * normalize(n + vec3(d1 * 0.38)));
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec3 vWorldPos, vWorldN, vLocal;
      in float vTemp, vSeed;
      out vec4 o;
      uniform float uP;
      uniform vec3 uSun;
      ${COMMON}${NOISE}${COLOR}${SHADOW_RING_GLSL}${LAVA_GLSL}

      void main() {
        vec3 N = normalize(vWorldN);
        vec3 L = normalize(uSun);
        float nDetail = ridged(vLocal * 4.8 + vSeed * 0.13, 2);

        // Dark charred basalt crust with thin incandescent cracks (never flat glowing balls!).
        vec3 rock = mix(vec3(0.030, 0.026, 0.025), vec3(0.11, 0.095, 0.085), nDetail);
        float crackMask = pow(nDetail, 2.6);
        float hotWeight = crackMask * 0.85 + smoothstep(2000.0, 2900.0, vTemp) * 0.25;
        vec3 emission = lavaColor(vTemp * (0.62 + 0.45 * hotWeight)) * 0.65;

        float shadow = earthShadow(vWorldPos, L);
        float ndl = max(dot(N, L), 0.0);
        vec3 sunLit = rock * vec3(1.06, 0.99, 0.92) * 2.5 * ndl * shadow;

        float magmaEarth = smoothstep(0.32, 0.48, uP) * (1.0 - smoothstep(0.68, 0.90, uP));
        vec3 toEarth = normalize(-vWorldPos);
        vec3 earthLight = rock * vec3(0.95, 0.32, 0.08) * max(dot(N, toEarth), 0.0) * magmaEarth * 0.65 / max(dot(vWorldPos, vWorldPos), 1.3);

        o = vec4(sunLit + earthLight + emission, 1.0);
      }
    `,
  });

  const blobs = new THREE.Mesh(blobGeo, blobMat);
  blobs.frustumCulled = false;
  blobs.renderOrder = 2;
  group.add(blobs);
  ctx.own(blobGeo, blobMat);

  return { group, points, blobs, uniforms };
}
