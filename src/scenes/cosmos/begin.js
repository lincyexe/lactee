// Shot `begin`: Planck-like primordial afterglow cooling into fine ripples,
// then volumetric GPU-baked Zel'dovich cosmic web (Millennium / IllustrisTNG look)
// topped with crisp 1-2 px galaxy tracers.
import * as THREE from 'three';
import { COMMON, NOISE } from '../../engine/glsl.js';
import { FULLSCREEN_VERTEX, Pass, fullscreenMesh } from '../../engine/passes.js';
import { cameraPath, lerp, seg, smooth, smoother } from '../../engine/math.js';

const BOX = 24.0; // World units per periodic simulation box

function makeHalf3D(data, size) {
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.HalfFloatType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

function makeRG8Volume(G) {
  const rt = new THREE.WebGL3DRenderTarget(G, G, G, { depthBuffer: false });
  Object.assign(rt.texture, {
    format: THREE.RGFormat,
    type: THREE.UnsignedByteType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    wrapR: THREE.RepeatWrapping,
    generateMipmaps: false,
  });
  return rt;
}

export async function createBegin(ctx) {
  const tier = ctx.quality.tier;
  // Density volume bake specs per tier: (S stages, N^3 vertices, G^3 grid, TX x TY atlas tiles)
  const cfg = tier === 'high'
    ? { S: 14, N: 160, G: 160, TX: 16, TY: 10, galaxies: 280000, steps: 72 }
    : tier === 'mid'
      ? { S: 10, N: 128, G: 128, TX: 16, TY: 8, galaxies: 160000, steps: 56 }
      : { S: 8, N: 96, G: 96, TX: 12, TY: 8, galaxies: 90000, steps: 48 };

  const worker = new Worker(new URL('./zeldovich.worker.js', import.meta.url), { type: 'module' });
  const result = await new Promise((resolve, reject) => {
    worker.onmessage = (e) => resolve(e.data);
    worker.onerror = (e) => reject(e.error ?? new Error(e.message));
    worker.postMessage({ seed: 137, galaxyCount: cfg.galaxies });
  });
  worker.terminate();

  const psiTex = ctx.own(makeHalf3D(result.psiHalf, result.size));
  const infoTex = ctx.own(makeHalf3D(result.infoHalf, result.size));

  // ---------- 1. GPU Density Volumes baked at load time (1 stage per animation frame) ----------
  // Stages closer together near p = 1 where filaments are razor-sharp and camera is close
  const pStages = [];
  const dStages = [];
  for (let s = 0; s < cfg.S; s++) {
    const u = s / (cfg.S - 1);
    const pw = 1.0 - Math.pow(1.0 - u, 1.42);
    pStages.push(pw);
    dStages.push(0.14 + 2.32 * Math.pow(pw, 0.94));
  }

  const atlasW = cfg.TX * cfg.G;
  const atlasH = cfg.TY * cfg.G;
  const atlas = new THREE.WebGLRenderTarget(atlasW, atlasH, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    colorSpace: THREE.NoColorSpace,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    generateMipmaps: false,
  });

  // Zero-vertex-buffer N^3 Lagrangian lattice drawn strictly from gl_VertexID
  const latticeGeo = new THREE.BufferGeometry();
  latticeGeo.setDrawRange(0, cfg.N * cfg.N * cfg.N);
  const depositUniforms = {
    uPsi: { value: psiTex },
    uInfo: { value: infoTex },
    uD: { value: 0 },
  };
  const depositMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: depositUniforms,
    defines: { N_GRID: cfg.N, G_GRID: cfg.G, TX: cfg.TX, TY: cfg.TY },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    vertexShader: /* glsl */ `
      precision highp float;
      precision highp sampler3D;
      uniform sampler3D uPsi, uInfo;
      uniform float uD;
      out float vKnot;
      ${COMMON}${NOISE}

      void main() {
        int id = gl_VertexID;
        int ix = id % N_GRID;
        int iy = (id / N_GRID) % N_GRID;
        int iz = id / (N_GRID * N_GRID);

        // Jittered starting coordinate inside each Lagrangian cell (eliminates any grid moire)
        vec3 jit = hash33i(ivec3(ix, iy, iz));
        vec3 q = (vec3(ix, iy, iz) + jit) / float(N_GRID);

        vec3 psi = texture(uPsi, q).rgb;
        vec4 info = texture(uInfo, q);
        float lam1 = info.r, lam2 = info.g, lam3 = info.b;

        // Zel'dovich displacement with adhesion-like shell-crossing saturation
        float u = uD * max(lam1, 0.0);
        float sat = u > 0.62 ? (0.62 + 0.44 * tanh((u - 0.62) / 0.44)) / u : 1.0;
        vec3 x = fract(q + (uD * sat) * psi);

        ivec3 v = min(ivec3(floor(x * float(G_GRID))), ivec3(G_GRID - 1));
        int tx = v.z % TX;
        int ty = v.z / TX;
        vec2 px = vec2(float(tx * G_GRID + v.x) + 0.5, float(ty * G_GRID + v.y) + 0.5);
        gl_Position = vec4((px / vec2(float(TX * G_GRID), float(TY * G_GRID))) * 2.0 - 1.0, 0.0, 1.0);
        gl_PointSize = 1.0;

        // Mass-weighted knot-ness from deformation tensor eigenvalues (0 = sheet, 0.4 = filament, 1 = knot)
        float fil = smoothstep(-0.08, 0.48, lam2) * smoothstep(0.0, 0.65, lam1);
        float knot = smoothstep(0.02, 0.55, lam3) * fil;
        vKnot = saturate(fil * 0.34 + knot * 0.78);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in float vKnot;
      out vec4 o;
      void main() { o = vec4(1.0, vKnot, 0.0, 0.0); }
    `,
  });
  const depositPoints = new THREE.Points(latticeGeo, depositMat);
  depositPoints.frustumCulled = false;
  const depositScene = new THREE.Scene();
  depositScene.matrixWorldAutoUpdate = false;
  depositScene.add(depositPoints);
  const flatCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // Copy 2D atlas -> RG8 3D texture layer-by-layer with exact 3x3x3 periodic tent filter
  // Uses 4 hardware bilinear taps per z-slice inside tile interior (12 taps instead of 27!)
  const tentUniforms = { uAtlas: { value: atlas.texture }, uZ: { value: 0 } };
  const tentPass = new Pass({
    uniforms: tentUniforms,
    defines: { G_GRID: cfg.G, TX: cfg.TX, TY: cfg.TY },
    fragment: /* glsl */ `
      out vec4 o;
      uniform sampler2D uAtlas;
      uniform int uZ;

      vec2 sampleSliceInterior(vec2 fxy, int z) {
        vec2 tile = vec2(float(z % TX), float(z / TX)) * float(G_GRID);
        vec2 invAtlas = 1.0 / vec2(float(TX * G_GRID), float(TY * G_GRID));
        // 4 bilinear taps at +-0.5 texel offsets = exact 3x3 [1,2,1]x[1,2,1]/16 tent filter
        vec2 c0 = texture(uAtlas, (tile + fxy + vec2(-0.5, -0.5)) * invAtlas).rg;
        vec2 c1 = texture(uAtlas, (tile + fxy + vec2( 0.5, -0.5)) * invAtlas).rg;
        vec2 c2 = texture(uAtlas, (tile + fxy + vec2(-0.5,  0.5)) * invAtlas).rg;
        vec2 c3 = texture(uAtlas, (tile + fxy + vec2( 0.5,  0.5)) * invAtlas).rg;
        return 0.25 * (c0 + c1 + c2 + c3);
      }

      vec2 sampleSlicePeriodic(ivec2 xy, int z) {
        ivec2 tile = ivec2(z % TX, z / TX) * G_GRID;
        vec2 acc = vec2(0.0);
        for (int dy = -1; dy <= 1; dy++) {
          int ny = (xy.y + dy + G_GRID) % G_GRID;
          float wy = dy == 0 ? 0.5 : 0.25;
          for (int dx = -1; dx <= 1; dx++) {
            int nx = (xy.x + dx + G_GRID) % G_GRID;
            float wx = dx == 0 ? 0.5 : 0.25;
            acc += texelFetch(uAtlas, tile + ivec2(nx, ny), 0).rg * (wx * wy);
          }
        }
        return acc;
      }

      void main() {
        ivec2 p = ivec2(gl_FragCoord.xy);
        int zm = (uZ - 1 + G_GRID) % G_GRID;
        int zp = (uZ + 1) % G_GRID;
        bool interior = p.x > 0 && p.x < G_GRID - 1 && p.y > 0 && p.y < G_GRID - 1;

        vec2 s;
        if (interior) {
          vec2 fxy = vec2(p) + 0.5;
          s = 0.25 * sampleSliceInterior(fxy, zm)
            + 0.50 * sampleSliceInterior(fxy, uZ)
            + 0.25 * sampleSliceInterior(fxy, zp);
        } else {
          s = 0.25 * sampleSlicePeriodic(p, zm)
            + 0.50 * sampleSlicePeriodic(p, uZ)
            + 0.25 * sampleSlicePeriodic(p, zp);
        }

        // R = log density scaled to use full 8-bit RG8 dynamic range
        float logRho = clamp(log2(1.0 + 10.0 * s.r) / 9.8, 0.0, 1.0);
        // G = mass-weighted knot-ness (0..1)
        float knotness = clamp(s.g / max(s.r, 1e-4), 0.0, 1.0);
        o = vec4(logRho, knotness, 0.0, 1.0);
      }
    `,
  });

  const renderer = ctx.renderer;
  const stageVolumes = [];
  const nextFrame = () => new Promise((r) => requestAnimationFrame(r));

  for (let s = 0; s < cfg.S; s++) {
    depositUniforms.uD.value = dStages[s];
    renderer.setRenderTarget(atlas);
    renderer.clearColor();
    renderer.render(depositScene, flatCam);

    const volRT = ctx.own(makeRG8Volume(cfg.G));
    for (let z = 0; z < cfg.G; z++) {
      tentUniforms.uZ.value = z;
      tentPass.render(renderer, volRT, z);
    }
    stageVolumes.push(volRT.texture);

    renderer.setRenderTarget(null);
    // Yield once per stage so the browser never blocks > ~12 ms during load
    if (s < cfg.S - 1) await nextFrame();
  }

  // Free temporary baking resources immediately
  atlas.dispose();
  latticeGeo.dispose();
  depositMat.dispose();
  tentPass.dispose();

  // ---------- 2. Scene graph & Camera path ----------
  const group = new THREE.Group();
  const knot = new THREE.Vector3(result.knot[0] * BOX, result.knot[1] * BOX, result.knot[2] * BOX);

  // Slow cinematic drift inside the periodic box; p = 0.65..1 frames the great hub knot near centre
  // with 6-10 long converging filaments and foreground/background threads crossing
  const camOffset = (dx, dy, dz) => [knot.x + dx * BOX, knot.y + dy * BOX, knot.z + dz * BOX];
  const path = cameraPath([
    { p: 0.00, pos: camOffset(-0.52, -0.08, 0.68), look: camOffset(-0.08, -0.02, 0.08), fov: 50 },
    { p: 0.34, pos: camOffset(-0.36, -0.04, 0.51), look: camOffset(-0.04, -0.01, 0.04), fov: 48 },
    { p: 0.66, pos: camOffset(-0.22, 0.01, 0.36), look: [knot.x, knot.y, knot.z], fov: 46 },
    { p: 1.00, pos: camOffset(-0.145, 0.042, 0.275), look: [knot.x, knot.y, knot.z], fov: 45 },
  ], { ease: smoother });

  // ---------- 3. Planck-like primordial CMB background (p = 0 -> 0.34) ----------
  const bgUniforms = {
    uInfo: { value: infoTex },
    uInvProj: { value: new THREE.Matrix4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uCam: { value: new THREE.Vector3() },
    uP: { value: 0 },
    uBox: { value: BOX },
  };
  const bgMat = ctx.own(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FULLSCREEN_VERTEX,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    uniforms: bgUniforms,
    fragmentShader: /* glsl */ `
      precision highp float;
      precision highp sampler3D;
      in vec2 vUv;
      out vec4 o;
      uniform sampler3D uInfo;
      uniform mat4 uInvProj, uCamWorld;
      uniform vec3 uCam;
      uniform float uP, uBox;
      ${COMMON}

      void main() {
        vec4 h = uInvProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
        vec3 rd = normalize(mat3(uCamWorld) * (h.xyz / h.w));
        vec3 camBox = uCam / uBox;

        // Multi-octave Planck-like acoustic ripples from the SAME 3D density field:
        // characteristic ~1/25 screen-width speckles over gentler large-scale swells, low contrast
        float dLarge  = texture(uInfo, camBox + rd * 0.42).a;
        float dPeak1  = texture(uInfo, camBox + rd * 1.15 + vec3(0.13, 0.27, 0.41)).a;
        float dPeak2  = texture(uInfo, camBox + rd * 2.35 + vec3(0.57, 0.19, 0.73)).a;
        float dFine   = texture(uInfo, camBox + rd * 4.40 + vec3(0.31, 0.63, 0.11)).a;
        float lamHint = texture(uInfo, camBox + rd * 0.55).r;

        // Dominant acoustic peak at ~1/25 width (dPeak1 + dPeak2), subtle large-scale background
        float cmb = dLarge * 0.24 + dPeak1 * 0.40 + dPeak2 * 0.34 + dFine * 0.18;
        cmb = clamp(cmb, -2.2, 2.2);

        // Cooling curve: exact match (1.10, 0.62, 0.30) at p = 0 -> warm orange -> deep red -> black
        float cool = smoothstep(0.0, 0.28, uP);
        // Subtle, refined Planck-style contrast (no huge black holes / lava-lamp blobs!)
        float rippleAmt = smoothstep(0.02, 0.12, uP) * (1.0 - smoothstep(0.24, 0.34, uP));

        vec3 cStart   = vec3(1.10, 0.62, 0.30);
        vec3 cOrange  = vec3(0.76, 0.27, 0.068);
        vec3 cDeepRed = vec3(0.18, 0.024, 0.011);
        vec3 cEmber   = vec3(0.022, 0.004, 0.006);

        vec3 base;
        if (cool < 0.36) {
          base = mix(cStart, cOrange, smoothstep(0.0, 0.36, cool));
        } else if (cool < 0.72) {
          base = mix(cOrange, cDeepRed, smoothstep(0.36, 0.72, cool));
        } else {
          base = mix(cDeepRed, cEmber, smoothstep(0.72, 1.0, cool));
        }

        // Low-contrast Planck temperature modulation (warm amber crests, deeper crimson troughs, no hard blobs)
        vec3 hotTint  = vec3(1.16, 1.05, 0.88);
        vec3 coolTint = vec3(0.84, 0.72, 0.68);
        vec3 tint = mix(coolTint, hotTint, clamp(0.5 + 0.22 * cmb * rippleAmt, 0.0, 1.0));
        float lumMod = 1.0 + 0.26 * cmb * rippleAmt;

        // Smooth cooling to black as the volumetric cosmic web condenses out of the ripples
        float fadeOut = 1.0 - smoothstep(0.22, 0.33, uP);
        vec3 col = base * tint * lumMod * fadeOut;
        o = vec4(max(col, 0.0), 1.0);
      }
    `,
  }));
  const bgMesh = fullscreenMesh(bgMat);
  bgMesh.renderOrder = -10;
  group.add(bgMesh);

  // ---------- 4. Volumetric Ray-Marched Cosmic Web (`ctx.volume`) ----------
  const volUniforms = {
    uVolA: { value: stageVolumes[0] },
    uVolB: { value: stageVolumes[Math.min(1, stageVolumes.length - 1)] },
    uMix: { value: 0 },
    uWebFade: { value: 0 },
    uWarmMix: { value: 0 },
    uBox: { value: BOX },
  };

  const volume = ctx.volume({
    steps: cfg.steps,
    renderOrder: 1,
    keep: 0.88,
    uniforms: volUniforms,
    march: /* glsl */ `
      uniform sampler3D uVolA, uVolB;
      uniform float uMix, uWebFade, uWarmMix, uBox;

      // Millennium / IllustrisTNG log-density emission colour map:
      // Note: mean density (rho=1) sits at lr = log2(11)/9.8 = 0.353.
      // voids (lr < 0.34) truly black -> faint slate-blue sheets (0.34..0.46) ->
      // blue-violet filaments (0.46..0.62) -> magenta/rose dense filaments (0.62..0.77) ->
      // warm gold to white HDR knots (0.77..1.0)
      vec3 webColor(float lr, float knot, float warmMix) {
        vec3 cSheet   = vec3(0.06, 0.14, 0.42);
        vec3 cFil     = vec3(0.18, 0.32, 1.08);
        vec3 cViolet  = vec3(0.50, 0.22, 1.06);
        vec3 cMagenta = vec3(1.06, 0.22, 0.64);
        vec3 cRose    = vec3(1.42, 0.48, 0.44);
        vec3 cGold    = vec3(2.25, 1.32, 0.36);
        vec3 cWhite   = vec3(3.40, 3.00, 2.40);

        float kBoost = clamp(lr + knot * 0.09, 0.0, 1.0);
        vec3 c = mix(cSheet, cFil, smoothstep(0.36, 0.51, lr));
        c = mix(c, cViolet,  smoothstep(0.48, 0.61, lr));
        c = mix(c, cMagenta, smoothstep(0.59, 0.72, kBoost));
        c = mix(c, cRose,    smoothstep(0.70, 0.81, kBoost));
        c = mix(c, cGold,    smoothstep(0.79, 0.90, kBoost));
        c = mix(c, cWhite,   smoothstep(0.89, 0.99, kBoost));

        // Early condensation tint: deep crimson ripples sharpen seamlessly into slate-violet threads
        vec3 early = mix(vec3(0.38, 0.06, 0.10), vec3(0.78, 0.22, 0.48), smoothstep(0.40, 0.78, kBoost));
        return mix(c, early, warmMix);
      }

      vec4 march(vec3 ro, vec3 rd, float jitter, inout float depth) {
        if (uWebFade < 0.002) return vec4(0.0);

        const float tMin = 0.65;
        const float tMax = 38.0; // ~1.6 boxes deep -> hundreds of crisp threads on multiple depth planes
        const float span = tMax - tMin;
        const float invSteps = 1.0 / float(STEPS);

        vec3 sum = vec3(0.0);
        float T = 1.0, zs = 0.0, ws = 0.0;

        for (int i = 0; i < STEPS && T > 0.02; i++) {
          // Quadratic step distribution: fine steps near camera for crisp detail, wider steps in deep background
          float s = (float(i) + jitter) * invSteps;
          float t = tMin + span * (0.36 * s + 0.64 * s * s);
          float dt = span * invSteps * (0.36 + 1.28 * s);

          vec3 wp = ro + rd * t;
          vec3 uvw = wp / uBox;

          // Close-up fibrous detail: subtle curl-like warp along filaments when near
          float nearD = 1.0 - smoothstep(4.0, 12.5, t);
          vec4 nA = vec4(0.5);
          if (nearD > 0.01) {
            nA = texture(uNoise, wp * 0.24);
            uvw += (nA.rgb - 0.5) * (0.007 * nearD);
          }

          vec2 a = texture(uVolA, uvw).rg;
          vec2 b = texture(uVolB, uvw).rg;
          vec2 rg = mix(a, b, uMix);
          float lr = rg.r;
          float knot = rg.g;

          // Voids stay truly black and skip all shading math
          if (lr < 0.345) continue;

          if (nearD > 0.01 && lr > 0.43) {
            // Two-octave fibrous ridged modulation inside close filaments so they look thread-like, never blurry
            float nRidge = texture(uNoise, wp * 0.85 + nA.rgb * 0.22).b;
            float nFine  = texture(uNoise, wp * 1.85 - nA.gbr * 0.18).a;
            float fib = (nRidge * 1.40 - 0.56) * 0.26 + (nFine - 0.50) * 0.14;
            lr = clamp(lr + fib * nearD * smoothstep(0.43, 0.66, lr), 0.0, 1.0);
          }

          // Steep Millennium transfer curve:
          // - faint slate-blue interconnecting web stays readable between major highways
          // - crisp thin blue-violet / magenta filaments stand out cleanly
          // - compact blazing HDR gold-white supercluster knots without foggy blowout
          float faintWeb = 0.016 * pow(smoothstep(0.345, 0.54, lr), 1.7);
          float thinFil  = 0.46  * pow(smoothstep(0.47, 0.84, lr), 3.0);
          float hotKnot  = 2.25  * pow(smoothstep(0.77, 0.99, lr + knot * 0.08), 3.5);
          float em = (faintWeb + thinFil + hotKnot) * uWebFade;

          float nearFade = smoothstep(tMin, 2.6, t);
          float farFade  = 1.0 - smoothstep(23.0, tMax, t);
          float depthAtten = (1.0 / (0.85 + 0.0058 * t * t)) * nearFade * farFade;

          vec3 col = webColor(lr, knot, uWarmMix);
          // Farther threads become dimmer and cooler blue for rich multi-depth stratification
          col = mix(col, col * vec3(0.42, 0.68, 1.55), smoothstep(8.0, 32.0, t));

          // Mild self-absorption inside dense filaments/knots gives true foreground-over-background depth
          float sigma = (0.011 * smoothstep(0.44, 0.78, lr) + 0.055 * pow(smoothstep(0.72, 0.99, lr), 2.0)) * uWebFade;
          float alpha = 1.0 - exp(-sigma * dt);

          vec3 stepEmit = col * (em * depthAtten * dt);
          sum += T * stepEmit;
          float w = T * (em * depthAtten * dt);
          zs += w * t;
          ws += w;
          T *= 1.0 - alpha;
        }

        if (ws > 0.0) depth = zs / ws;
        return vec4(sum, 1.0 - T);
      }
    `,
  });
  group.add(volume.mesh);

  // ---------- 5. Crisp 1-2 px Galaxy Points on Top (NO soft discs / bokeh!) ----------
  const galGeo = ctx.own(new THREE.BufferGeometry());
  const galAttr = new THREE.BufferAttribute(result.tracers, 4, true);
  galGeo.setAttribute('aTracer', galAttr);
  galGeo.setAttribute('position', galAttr);

  const galUniforms = {
    uPsi: { value: psiTex },
    uInfo: { value: infoTex },
    uWrapCenter: { value: new THREE.Vector3() },
    uPx: ctx.uPx,
    uBox: { value: BOX },
    uGrowth: { value: 0 },
    uGalFade: { value: 0 },
    uDensityScale: { value: tier === 'high' ? 1.0 : tier === 'mid' ? 1.45 : 2.1 },
  };

  const galMat = ctx.own(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: galUniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      precision highp float;
      precision highp sampler3D;
      in vec4 aTracer;
      uniform sampler3D uPsi, uInfo;
      uniform vec3 uWrapCenter;
      uniform float uPx, uBox, uGrowth, uGalFade, uDensityScale;
      out vec3 vColor;
      ${COMMON}

      void main() {
        if (uGalFade < 0.002) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }

        vec3 q = aTracer.xyz;
        float rnd = aTracer.w;

        vec4 info = texture(uInfo, q);
        float lam1 = info.r, lam2 = info.g, lam3 = info.b;

        // Strictly no galaxies in voids
        float collapse = smoothstep(0.18, 0.70, lam1 + max(lam2, 0.0) * 0.5);
        if (collapse < 0.02) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }

        vec3 psi = texture(uPsi, q).rgb;
        float u = uGrowth * max(lam1, 0.0);
        float sat = u > 0.62 ? (0.62 + 0.44 * tanh((u - 0.62) / 0.44)) / u : 1.0;
        vec3 x = q + (uGrowth * sat) * psi;

        // Periodic wrap ahead of camera with smooth spherical horizon
        vec3 wrapBox = uWrapCenter / uBox;
        vec3 rel = fract(x - wrapBox + 0.5) - 0.5;
        float rWrap = length(rel);
        float farFade = 1.0 - smoothstep(0.32, 0.49, rWrap);
        if (farFade < 0.005) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }

        vec3 worldPos = uWrapCenter + rel * uBox;
        vec4 mv = viewMatrix * vec4(worldPos, 1.0);
        if (mv.z > -0.6) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        gl_Position = projectionMatrix * mv;

        float dist = -mv.z;
        float nearFade = smoothstep(0.8, 2.4, dist);
        float depthAtten = 1.0 / (0.55 + 0.028 * dist * dist);

        // Strictly crisp 1.0 to 2.0 CSS px galaxy pinpoints (zero soft discs / bokeh!)
        float pxCss = mix(1.0, 2.0, pow(rnd, 3.2));
        gl_PointSize = pxCss * uPx;

        // Power-law galaxy luminosity: many faint sparkles, few bright cluster galaxies
        float lum = 0.15 + 3.40 * pow(rnd, 4.0);

        // Gold in knots, crisp blue-white in filaments
        float knot = smoothstep(0.05, 0.50, lam3);
        vec3 colFil  = vec3(0.72, 0.84, 1.38);
        vec3 colKnot = vec3(1.85, 1.35, 0.62);
        vec3 colCore = vec3(2.40, 2.15, 1.70);
        vec3 col = mix(colFil, colKnot, smoothstep(0.0, 0.65, knot));
        col = mix(col, colCore, smoothstep(0.55, 0.95, knot) * step(0.82, rnd));
        // Farther galaxies cool slightly into blue
        col = mix(col, col * vec3(0.70, 0.84, 1.25), smoothstep(8.0, 20.0, dist));

        float pxNorm = 1.0 / (0.65 + 0.35 * uPx);
        vColor = col * (lum * collapse * farFade * nearFade * depthAtten * uGalFade * uDensityScale * pxNorm);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec3 vColor;
      out vec4 o;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r2 = dot(d, d) * 4.0;
        if (r2 > 1.0) discard;
        float g = exp(-r2 * 5.8) * (1.0 - r2);
        o = vec4(vColor * g, 1.0);
      }
    `,
  }));

  const galPoints = new THREE.Points(galGeo, galMat);
  galPoints.frustumCulled = false;
  galPoints.renderOrder = 2;
  group.add(galPoints);

  const tmpDrift = new THREE.Vector3();
  const tmpFwd = new THREE.Vector3();

  return {
    group,
    volume,
    update(camera, target, frame, look) {
      const { p, time, reduced } = frame;
      path(camera, p, target);

      if (!reduced) {
        const breath = 0.06 * smooth(seg(p, 0.18, 0.42));
        tmpDrift.set(Math.sin(time * 0.13) * breath, Math.cos(time * 0.11) * breath * 0.6, Math.sin(time * 0.09) * breath * 0.5);
        camera.position.add(tmpDrift);
      }

      // Map p in [0.14, 1.0] -> nearest two baked density stages with gently eased mix (no pulsing)
      const webP = seg(p, 0.14, 1.0);
      let idx = 0;
      while (idx < cfg.S - 2 && webP > pStages[idx + 1]) idx++;
      const frac = seg(webP, pStages[idx], pStages[idx + 1]);
      const easedMix = lerp(frac, smooth(frac), 0.25);

      const D = lerp(dStages[idx], dStages[idx + 1], easedMix);

      volUniforms.uVolA.value = stageVolumes[idx];
      volUniforms.uVolB.value = stageVolumes[idx + 1];
      volUniforms.uMix.value = easedMix;
      volUniforms.uWebFade.value = smooth(seg(p, 0.19, 0.36));
      volUniforms.uWarmMix.value = 1.0 - smooth(seg(p, 0.20, 0.38));

      bgMesh.visible = p < 0.35;
      bgUniforms.uP.value = p;

      galUniforms.uGrowth.value = D;
      galUniforms.uGalFade.value = smooth(seg(p, 0.28, 0.56));

      // Continuity with end of galaxy/hero: exact exposure 1.0 & bloom 0.55 at p = 0, then ease
      const webLook = smooth(seg(p, 0.06, 0.42));
      look.exposure = lerp(1.0, 1.04, webLook);
      look.bloom = lerp(0.55, 0.58, webLook);
      look.spread = lerp(0.72, 0.74, webLook);
      look.vignette = lerp(0.28, 0.30, webLook);
      look.saturation = lerp(1.06, 1.12, webLook);
      look.grain = 0.015;
    },
    syncCamera(camera) {
      bgUniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
      bgUniforms.uCamWorld.value.copy(camera.matrixWorld);
      bgUniforms.uCam.value.setFromMatrixPosition(camera.matrixWorld);
      camera.getWorldDirection(tmpFwd);
      galUniforms.uWrapCenter.value.copy(bgUniforms.uCam.value).addScaledVector(tmpFwd, BOX * 0.36);
    },
  };
}
