// Lactée — Merger scene: Gaia-Enceladus (distant past) and Milky Way + Andromeda (distant future).
// Restricted N-body simulations run in parallel Web Workers and replay smoothly via Catmull-Rom
// interpolation of half-float snapshot textures.

import * as THREE from 'three';
import { cameraPath, clamp, lerp, random, seg, smooth } from '../../engine/math.js';
import { SNAPSHOTS } from './configs.js';
import {
  BG_GALAXY_FRAGMENT,
  BG_GALAXY_VERTEX,
  BLUR_FRAGMENT,
  COMPOSITE_FRAGMENT,
  CORE_FRAGMENT,
  CORE_VERTEX,
  DIFFUSE_FRAGMENT,
  DIFFUSE_VERTEX,
  DUST_FRAGMENT,
  DUST_VERTEX,
  HII_FRAGMENT,
  HII_VERTEX,
  STAR_FRAGMENT,
  STAR_VERTEX,
} from './shaders.js';
import { FULLSCREEN_VERTEX, fullscreenMesh } from '../../engine/passes.js';

function simulateInWorker(shotId, texW, texH) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./sim.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = (err) => {
      worker.terminate();
      reject(err);
    };
    worker.postMessage({ shotId, texW, texH });
  });
}

function createInstancedQuadGeometry(count) {
  const geo = new THREE.InstancedBufferGeometry();
  const verts = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
  geo.setAttribute('quadPos', new THREE.BufferAttribute(verts, 2));
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(18), 3));
  geo.instanceCount = count;
  return geo;
}

function createInstancedPointGeometry(count) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0]), 3));
  geo.instanceCount = count;
  return geo;
}

function createBackgroundGalaxies(ctx) {
  const rnd = random(90210);
  const n = ctx.quality.tier === 'low' ? 14 : 24;
  const geo = new THREE.InstancedBufferGeometry();
  const verts = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
  geo.setAttribute('quadPos', new THREE.BufferAttribute(verts, 2));
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(18), 3));

  const dir = new Float32Array(n * 3);
  const props = new Float32Array(n * 4);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const z = rnd.range(-0.92, 0.92), th = rnd.range(0, Math.PI * 2), r = Math.sqrt(1 - z * z);
    dir.set([r * Math.cos(th), z, r * Math.sin(th)], i * 3);
    const isSpiral = rnd() > 0.45 ? 1 : 0;
    const size = rnd.range(0.008, 0.022);
    const tilt = rnd.range(0.28, 0.85);
    const ang = rnd.range(0, Math.PI);
    props.set([size, tilt, ang, isSpiral], i * 4);
    const gain = rnd.range(0.08, 0.22);
    if (isSpiral) col.set([0.78 * gain, 0.84 * gain, 1.0 * gain], i * 3);
    else col.set([1.0 * gain, 0.82 * gain, 0.62 * gain], i * 3);
  }
  geo.setAttribute('aDir', new THREE.InstancedBufferAttribute(dir, 3));
  geo.setAttribute('aProps', new THREE.InstancedBufferAttribute(props, 4));
  geo.setAttribute('aCol', new THREE.InstancedBufferAttribute(col, 3));
  geo.instanceCount = n;

  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: BG_GALAXY_VERTEX,
    fragmentShader: BG_GALAXY_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -80;
  ctx.own(geo, mat);
  return mesh;
}

function buildShotData(ctx, sim) {
  const snapTex = new THREE.DataArrayTexture(sim.snapData, sim.texW, sim.texH, sim.snapshots);
  snapTex.type = THREE.HalfFloatType;
  snapTex.format = THREE.RGBAFormat;
  snapTex.minFilter = THREE.NearestFilter;
  snapTex.magFilter = THREE.NearestFilter;
  snapTex.generateMipmaps = false;
  snapTex.needsUpdate = true;

  const meta0Tex = new THREE.DataTexture(sim.meta0, sim.texW, sim.texH, THREE.RGBAFormat, THREE.FloatType);
  meta0Tex.minFilter = THREE.NearestFilter;
  meta0Tex.magFilter = THREE.NearestFilter;
  meta0Tex.generateMipmaps = false;
  meta0Tex.needsUpdate = true;

  const meta1Tex = new THREE.DataTexture(sim.meta1, sim.texW, sim.texH, THREE.RGBAFormat, THREE.FloatType);
  meta1Tex.minFilter = THREE.NearestFilter;
  meta1Tex.magFilter = THREE.NearestFilter;
  meta1Tex.generateMipmaps = false;
  meta1Tex.needsUpdate = true;

  ctx.own(snapTex, meta0Tex, meta1Tex);

  const S = sim.snapshots;
  const c0 = new THREE.Vector3(), c1 = new THREE.Vector3(), swarm = new THREE.Vector3();

  function sampleCenters(p) {
    const u = clamp(p, 0, 1) * (S - 1);
    const i1 = clamp(Math.floor(u), 0, S - 2);
    const t = clamp(u - i1, 0, 1);
    const i0 = Math.max(i1 - 1, 0), i2 = Math.min(i1 + 1, S - 1), i3 = Math.min(i1 + 2, S - 1);
    const t2 = t * t, t3 = t2 * t;
    const cr = (arr, stride, off) => {
      const p0 = arr[i0 * stride + off], p1 = arr[i1 * stride + off];
      const p2 = arr[i2 * stride + off], p3 = arr[i3 * stride + off];
      return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
    };
    c0.set(cr(sim.centers, 8, 0), cr(sim.centers, 8, 1), cr(sim.centers, 8, 2));
    c1.set(cr(sim.centers, 8, 4), cr(sim.centers, 8, 5), cr(sim.centers, 8, 6));
    swarm.set(cr(sim.swarm, 3, 0), cr(sim.swarm, 3, 1), cr(sim.swarm, 3, 2));
    const bound1 = clamp(cr(sim.centers, 8, 7), 0, 1);
    const dist = Math.max(0, cr(sim.diagnostics, 4, 0));
    const merged = clamp(cr(sim.diagnostics, 4, 2), 0, 1);
    return { c0, c1, swarm, bound1, dist, merged };
  }

  return {
    id: sim.shotId,
    texW: sim.texW,
    texH: sim.texH,
    count: sim.texW * sim.texH,
    gasCount: sim.gasCount,
    snapshots: S,
    snapTex,
    meta0Tex,
    meta1Tex,
    sampleCenters,
  };
}

export async function create(ctx) {
  const tier = ctx.quality.tier;
  // Total snapshot memory across both shots at tier high: 2 * 36864 * 48 * 8 B = 28.3 MB (< 40 MB budget).
  const texW = 256;
  const texH = tier === 'high' ? 144 : tier === 'mid' ? 96 : 60;
  const starCopies = tier === 'high' ? 5 : tier === 'mid' ? 4 : 3;
  const diffuseStride = tier === 'high' ? 4 : tier === 'mid' ? 3 : 3;
  const dustStride = tier === 'low' ? 2 : 1;
  const hiiStride = 3;
  const offScale = tier === 'high' ? 0.44 : tier === 'mid' ? 0.34 : 0.26;

  const [simEnc, simAnd] = await Promise.all([
    simulateInWorker('enceladus', texW, texH),
    simulateInWorker('andromeda', texW, texH),
  ]);

  const shotsData = {
    enceladus: buildShotData(ctx, simEnc),
    andromeda: buildShotData(ctx, simAnd),
  };

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.2, 400);
  const target = new THREE.Vector3();

  scene.add(ctx.backdrop({ count: 5200, seed: 31, gain: 0.72 }));
  scene.add(createBackgroundGalaxies(ctx));

  const shared = {
    uSnap: { value: shotsData.enceladus.snapTex },
    uMeta0: { value: shotsData.enceladus.meta0Tex },
    uMeta1: { value: shotsData.enceladus.meta1Tex },
    uTexW: { value: texW },
    uSnapMax: { value: SNAPSHOTS - 1 },
    uP: { value: 0 },
    uShotMode: { value: 0 },
    uMerged: { value: 0 },
    uBound1: { value: 1 },
    uTime: ctx.uTime,
    uReduced: { value: ctx.reduced ? 1 : 0 },
    uPx: ctx.uPx,
  };

  // --- Low-res diffuse + depth MRT scene ---
  const diffScene = new THREE.Scene();
  const diffGeo = createInstancedQuadGeometry(Math.floor((texW * texH) / diffuseStride));
  const diffMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: DIFFUSE_VERTEX,
    fragmentShader: DIFFUSE_FRAGMENT,
    uniforms: { ...shared, uStride: { value: diffuseStride }, uGain: { value: 1.0 } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const diffMesh = new THREE.Mesh(diffGeo, diffMat);
  diffMesh.frustumCulled = false;
  diffScene.add(diffMesh);
  ctx.own(diffGeo, diffMat);
  ctx.materials.push(diffMat);

  // --- Low-res Beer-Lambert dust optical-depth scene ---
  const dustScene = new THREE.Scene();
  const dustGeo = createInstancedQuadGeometry(Math.floor(shotsData.enceladus.gasCount / dustStride));
  const dustMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: DUST_VERTEX,
    fragmentShader: DUST_FRAGMENT,
    uniforms: {
      ...shared,
      uDustStride: { value: dustStride },
      uDustGain: { value: 1.0 },
      uDiffLight: { value: null },
      uDiffDepth: { value: null },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dustMesh = new THREE.Mesh(dustGeo, dustMat);
  dustMesh.frustumCulled = false;
  dustScene.add(dustMesh);
  ctx.own(dustGeo, dustMat);
  ctx.materials.push(dustMat);

  // --- Blur pass for smooth diffuse galaxy glow ---
  const blurPass = ctx.pass({
    fragment: BLUR_FRAGMENT,
    uniforms: { uMap: { value: null }, uTexel: { value: new THREE.Vector2(1, 1) } },
  });

  // --- Fullscreen composite mesh in main scene ---
  const compMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: COMPOSITE_FRAGMENT,
    uniforms: {
      uDiffSharp: { value: null },
      uDiffBlur: { value: null },
      uDust: { value: null },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const compMesh = fullscreenMesh(compMat);
  compMesh.renderOrder = 0;
  scene.add(compMesh);
  ctx.own(compMat);

  // --- Compact Sérsic galactic cores ---
  function makeCoreMesh() {
    const geo = createInstancedQuadGeometry(1);
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: CORE_VERTEX,
      fragmentShader: CORE_FRAGMENT,
      uniforms: {
        uPos: { value: new THREE.Vector3() },
        uRadius: { value: 2.0 },
        uColor: { value: new THREE.Color(1.0, 0.85, 0.64) },
        uIntensity: { value: 1.0 },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    m.renderOrder = 2;
    scene.add(m);
    ctx.own(geo, mat);
    return m;
  }
  const core0 = makeCoreMesh();
  const core1 = makeCoreMesh();

  // --- Crisp full-resolution instanced stars (contract STAR chunk) ---
  const starGeo = createInstancedPointGeometry(texW * texH * starCopies);
  const starMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: STAR_VERTEX,
    fragmentShader: STAR_FRAGMENT,
    uniforms: {
      ...shared,
      uCopies: { value: starCopies },
      uStarGain: { value: 0.30 },
      uDust: { value: null },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const starPoints = new THREE.Points(starGeo, starMat);
  starPoints.frustumCulled = false;
  starPoints.renderOrder = 10;
  scene.add(starPoints);
  ctx.own(starGeo, starMat);

  // --- Crisp, compact HII pink emission knots & OB starburst clusters ---
  const hiiGeo = createInstancedQuadGeometry(Math.floor(shotsData.enceladus.gasCount / hiiStride));
  const hiiMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: HII_VERTEX,
    fragmentShader: HII_FRAGMENT,
    uniforms: {
      ...shared,
      uHiiStride: { value: hiiStride },
      uHiiGain: { value: 0.42 },
      uDust: { value: null },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const hiiMesh = new THREE.Mesh(hiiGeo, hiiMat);
  hiiMesh.frustumCulled = false;
  hiiMesh.renderOrder = 12;
  scene.add(hiiMesh);
  ctx.own(hiiGeo, hiiMat);

  let rtW = 0, rtH = 0;
  let diffRT = null, diffBlurRT = null, dustRT = null;

  function ensureTargets(renderer) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(2, Math.round(size.x * offScale));
    const h = Math.max(2, Math.round(size.y * offScale));
    if (w === rtW && h === rtH && diffRT) return;
    diffRT?.dispose(); diffBlurRT?.dispose(); dustRT?.dispose();
    rtW = w; rtH = h;
    diffRT = new THREE.WebGLRenderTarget(w, h, {
      count: 2,
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.NoColorSpace,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
    diffBlurRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.NoColorSpace,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
    dustRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.NoColorSpace,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
    blurPass.uniforms.uMap.value = diffRT.textures[0];
    blurPass.uniforms.uTexel.value.set(1 / w, 1 / h);
    dustMat.uniforms.uDiffLight.value = diffRT.textures[0];
    dustMat.uniforms.uDiffDepth.value = diffRT.textures[1];
    compMat.uniforms.uDiffSharp.value = diffRT.textures[0];
    compMat.uniforms.uDiffBlur.value = diffBlurRT.texture;
    compMat.uniforms.uDust.value = dustRT.texture;
    starMat.uniforms.uDust.value = dustRT.texture;
    hiiMat.uniforms.uDust.value = dustRT.texture;
  }

  // Slow, stately camera paths: generous framing so full tidal tails & coral shells breathe in dark space
  const paths = {
    enceladus: cameraPath([
      { p: 0.0, pos: [2.0, 6.8, 17.8], look: [0.5, 0.1, 0.0], fov: 40 },
      { p: 0.35, pos: [3.2, 8.2, 18.6], look: [0.0, 0.0, 0.0], fov: 41 },
      { p: 0.70, pos: [-2.4, 9.2, 19.2], look: [0.0, 0.0, 0.0], fov: 41 },
      { p: 1.0, pos: [-4.8, 7.6, 19.6], look: [0.0, 0.0, 0.0], fov: 40 },
    ]),
    andromeda: cameraPath([
      { p: 0.0, pos: [1.5, 5.4, 29.5], look: [0.0, 0.0, 0.0], fov: 42 },
      { p: 0.28, pos: [3.0, 8.6, 25.4], look: [0.0, 0.0, 0.0], fov: 42 },
      { p: 0.54, pos: [6.4, 13.0, 27.2], look: [0.0, 0.0, 0.0], fov: 43 },
      { p: 0.80, pos: [3.4, 10.0, 22.8], look: [0.0, 0.0, 0.0], fov: 41 },
      { p: 1.0, pos: [-1.8, 7.4, 21.0], look: [0.0, 0.0, 0.0], fov: 40 },
    ]),
  };

  // Consistent brightness across quality tiers
  const countComp = (256 * 144) / (texW * texH);
  const diffComp = countComp * (diffuseStride / 4);
  const dustComp = countComp * (dustStride / 1);
  const copyComp = countComp * (5 / starCopies);

  const anchorA = new THREE.Vector3();
  const anchorB = new THREE.Vector3();
  const anchorS = new THREE.Vector3();
  let lastState = { shot: 'enceladus', p: 0, bound1: 1, dist: 10, merged: 0 };

  const look = { exposure: 1.0, bloom: 0.48, spread: 0.72, vignette: 0.28, saturation: 1.06, grain: 0.016 };

  return {
    scene,
    camera,
    target,
    shots: ['enceladus', 'andromeda'],
    msaa: false,
    look,
    update(frame) {
      const shotId = frame.shot === 'andromeda' ? 'andromeda' : 'enceladus';
      const data = shotsData[shotId];
      const p = clamp(frame.p, 0, 1);

      shared.uSnap.value = data.snapTex;
      shared.uMeta0.value = data.meta0Tex;
      shared.uMeta1.value = data.meta1Tex;
      shared.uP.value = p;
      shared.uShotMode.value = shotId === 'andromeda' ? 1.0 : 0.0;
      shared.uReduced.value = frame.reduced ? 1.0 : 0.0;

      dustGeo.instanceCount = Math.floor(data.gasCount / dustStride);
      hiiGeo.instanceCount = Math.floor(data.gasCount / hiiStride);

      const { c0, c1, swarm, bound1, dist, merged } = data.sampleCenters(p);
      shared.uMerged.value = merged;
      shared.uBound1.value = bound1;

      paths[shotId](camera, p, target);
      // In portrait (mobile), pull back slightly when the two galaxies span wide horizontally
      if (frame.portrait) {
        const pull = shotId === 'andromeda' ? lerp(1.34, 1.06, smooth(seg(p, 0.15, 0.75))) : 1.15;
        camera.position.sub(target).multiplyScalar(pull).add(target);
      }

      core0.material.uniforms.uPos.value.copy(c0);
      core1.material.uniforms.uPos.value.copy(c1);

      if (shotId === 'enceladus') {
        diffMat.uniforms.uGain.value = 1.78 * diffComp;
        dustMat.uniforms.uDustGain.value = 0.92 * dustComp;
        starMat.uniforms.uStarGain.value = 0.31 * copyComp;
        hiiMat.uniforms.uHiiGain.value = 0.34 * countComp;

        // Restrained cores: warm gold Milky Way + distinctly coral Gaia-Enceladus (no white burnout)
        core0.material.uniforms.uRadius.value = 1.60;
        core0.material.uniforms.uColor.value.setRGB(1.0, 0.84, 0.62);
        core0.material.uniforms.uIntensity.value = 0.52;

        core1.material.uniforms.uRadius.value = 0.95 * (0.45 + 0.55 * bound1);
        core1.material.uniforms.uColor.value.setRGB(0.98, 0.28, 0.18);
        core1.material.uniforms.uIntensity.value = 0.14 * Math.pow(bound1, 1.35);

        look.exposure = 1.04;
        look.bloom = 0.40;
        look.saturation = 1.10;
      } else {
        const ellipAge = smooth(seg(p, 0.66, 0.94)) * (0.45 + 0.55 * merged);
        diffMat.uniforms.uGain.value = lerp(1.88, 0.94, ellipAge) * diffComp;
        dustMat.uniforms.uDustGain.value = 1.95 * dustComp;
        starMat.uniforms.uStarGain.value = lerp(0.35, 0.25, ellipAge) * copyComp;
        hiiMat.uniforms.uHiiGain.value = 0.62 * countComp;

        const mergeFade = 1 - smooth(seg(p, 0.62, 0.76)) * 0.92;
        core0.material.uniforms.uRadius.value = lerp(1.80, 2.2, ellipAge);
        core0.material.uniforms.uColor.value.setRGB(1.0, 0.82, 0.58);
        core0.material.uniforms.uIntensity.value = 0.78 * mergeFade;

        // Round-ish warm antique-gold elliptical core (not white blown out)
        core1.material.uniforms.uRadius.value = lerp(2.6, 3.8, ellipAge);
        core1.material.uniforms.uColor.value.setRGB(1.0, lerp(0.80, 0.68, ellipAge), lerp(0.56, 0.35, ellipAge));
        core1.material.uniforms.uIntensity.value = lerp(1.02, 0.64, ellipAge);

        look.exposure = lerp(1.04, 1.0, ellipAge);
        look.bloom = lerp(0.46, 0.38, ellipAge);
        look.saturation = lerp(1.08, 1.12, ellipAge);
      }

      anchorA.copy(c0);
      anchorB.copy(c1);
      anchorS.copy(swarm);
      lastState = { shot: shotId, p, bound1, dist, merged };
    },

    prerender(renderer) {
      ensureTargets(renderer);

      renderer.setRenderTarget(diffRT);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, false, false);
      renderer.render(diffScene, camera);

      blurPass.render(renderer, diffBlurRT);

      renderer.setRenderTarget(dustRT);
      renderer.clear(true, false, false);
      renderer.render(dustScene, camera);

      renderer.setRenderTarget(null);
      renderer.setClearColor(0x000000, 1);
    },

    anchors() {
      const { shot, p, dist } = lastState;
      if (shot === 'enceladus') {
        // Once the small galaxy is dissolved, its name follows a swarm of its stars.
        const themPos = anchorB.clone().lerp(anchorS, smooth(seg(p, 0.64, 0.74)));
        return [
          { id: 'us', at: anchorA.clone(), show: 1 },
          { id: 'them', at: themPos, show: 1 },
        ];
      }
      const separate = smooth(seg(dist, 0.8, 2.6));
      return [
        { id: 'milkyway', at: anchorA.clone(), show: separate },
        { id: 'andromeda', at: anchorB.clone(), show: separate },
        { id: 'both', at: anchorA.clone().lerp(anchorB, 0.5), show: 1 - separate },
      ];
    },

    dispose() {
      diffRT?.dispose();
      diffBlurRT?.dispose();
      dustRT?.dispose();
    },
  };
}
