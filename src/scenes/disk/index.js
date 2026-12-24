// Birth of the Solar System:
// - p 0.00..0.30: sculpted molecular cloud with star-lit volutes and a spinning amber heart.
// - p 0.30..0.56: young Sun ignition & crisp Herbig-Haro 211 bipolar jets.
// - p 0.50..0.72: razor-thin settled ALMA HL Tauri rings, eccentric furrows, glowing accretion points & wakes.
// - p 0.72..1.00: interior cinema shot inside the sunlit golden disc plane — blazing Sun glare, 6 hero craggy
//                 boulders + hundreds of pebbles in golden dust mist, and a forming cratered protoplanet on the right.

import * as THREE from 'three';
import { COMMON } from '../../engine/glsl.js';
import { blackbody, cameraPath, lerp, pulse, seg, smooth, smoother } from '../../engine/math.js';
import { GAP_ANCHOR_INDEX, PLANETS } from './config.js';
import { buildDiscMapGLSL, buildTurbMapGLSL } from './discMap.glsl.js';
import { buildVolumeGLSL } from './volume.glsl.js';
import { createYoungSun } from './sun.js';
import { createPlanets } from './planets.js';
import { createProtoplanet } from './protoplanet.js';
import { createPebbles } from './pebbles.js';

function createMolecularBackdrop(ctx) {
  const geo = new THREE.SphereGeometry(1, 40, 24);
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    uniforms: { uNoise: { value: ctx.noise } },
    vertexShader: /* glsl */ `
      out vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = vec4(p.xy, p.w * 0.999999, p.w);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      precision highp sampler3D;
      in vec3 vDir;
      out vec4 o;
      uniform sampler3D uNoise;
      ${COMMON}
      void main() {
        vec3 d = normalize(vDir);
        vec4 n = texture(uNoise, d * 0.45 + vec3(0.21, 0.37, 0.11));
        vec4 m = texture(uNoise, d * 1.35 + n.rgb * 0.22);
        float band = exp(-sq((d.y + 0.14 * sin(d.x * 2.2) - 0.08 * d.z) * 2.1));
        float veil = smoothstep(0.42, 0.84, n.r * 0.65 + m.b * 0.45) * band;
        float dust = smoothstep(0.48, 0.78, m.r * 0.7 + n.g * 0.3);
        vec3 col = mix(vec3(0.016, 0.0040, 0.0032), vec3(0.028, 0.0075, 0.0052), m.b) * veil * (1.0 - 0.68 * dust);
        o = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  ctx.own(geo, mat);
  return mesh;
}

export async function create(ctx) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.04, 160);
  camera.userData.fov = 40;
  const target = new THREE.Vector3();

  // 1. Distant sky: faint reddish molecular cloud + deep backdrop stars.
  scene.add(createMolecularBackdrop(ctx));
  scene.add(ctx.backdrop({ count: 6200, seed: 19, gain: 0.90 }));

  // 2. Bake 2D polar disc map + seamless 2D turbulence map once on the GPU.
  const mapSize = ctx.quality.tier === 'high' ? 1024 : 512;
  const discMap = ctx.bake2D({
    size: [mapSize, mapSize],
    wrap: 'repeat',
    mipmaps: true,
    glsl: buildDiscMapGLSL(),
  });
  const turbMap = ctx.bake2D({
    size: [256, 256],
    wrap: 'repeat',
    mipmaps: true,
    byte: true,
    glsl: buildTurbMapGLSL(),
  });

  // Shared uniforms across volume, planets, protoplanet and foreground pebbles.
  const shared = {
    uDiscMap: { value: discMap },
    uTurbMap: { value: turbMap },
    uP: { value: 0 },
    uFlatten: { value: 0 },
    uCloudW: { value: 1 },
    uDiscW: { value: 0 },
    uSettle: { value: 0 },
    uInside: { value: 0 },
    uStarPower: { value: 0 },
    uCoreHeat: { value: 0 },
    uGaps: { value: 0 },
    uJets: { value: 0 },
    uClear: { value: 0 },
    uClearR: { value: 0.3 },
    uSunR: { value: 0.02 },
    uSpin: { value: 0 },
    uFlowTime: { value: 0 },
    uSunColor: { value: new THREE.Vector3(1, 0.78, 0.5) },
    uCoreColor: { value: new THREE.Vector3(1, 0.45, 0.14) },
    uKeyLight: { value: new THREE.Vector3(-0.8, 0.3, 0.5).normalize() },
    uGiants: {
      value: Array.from({ length: 4 }, (_, i) => {
        const pl = PLANETS[4 + i];
        return new THREE.Vector4(pl.r, pl.phi0, pl.wake, 11.2 * pl.r ** -0.25);
      }),
    },
    uGiantLogR: {
      value: new THREE.Vector4(
        Math.log(PLANETS[4].r),
        Math.log(PLANETS[5].r),
        Math.log(PLANETS[6].r),
        Math.log(PLANETS[7].r),
      ),
    },
  };

  // 3. The young Sun (photosphere for p 0.3..0.72 + blazing HDR optical glare for p > 0.72).
  const sun = createYoungSun(ctx);
  scene.add(sun.mesh, sun.glare, sun.corona);

  // 4. Single volumetric ray marcher (collapsing cloud -> jets -> settled ALMA rings -> interior golden dust sea).
  const volume = ctx.volume({
    steps: 36,
    scale: { high: 0.44, mid: 0.38, low: 0.30 }[ctx.quality.tier],
    keep: 0.86,
    renderOrder: 1,
    uniforms: shared,
    march: buildVolumeGLSL(),
  });
  scene.add(volume.mesh);

  // 5. Eight growing worlds as glowing accretion points inside the ALMA furrows.
  const planets = createPlanets(ctx, shared);
  scene.add(planets.group);

  // 6. Hero forming cratered protoplanet (same world as the `gap` anchor, revealed up close for p 0.72..1.00!).
  const protoplanet = createProtoplanet(ctx, shared);
  scene.add(protoplanet.mesh);

  // 7. Interior cinema debris field: 6 hero craggy boulders + hundreds of pebbles in golden dust mist.
  const pebbles = createPebbles(ctx, shared);
  scene.add(pebbles.group);

  // Outer camera path for p 0.00 -> 0.72 (blends seamlessly into the protoplanet-locked interior camera for p 0.72 -> 1.00!).
  const outerPath = cameraPath([
    { p: 0.00, pos: [3.4,  9.4,  9.2], look: [0.0,  0.0,  0.0], fov: 40, roll: -0.04 },
    { p: 0.22, pos: [5.0,  5.6,  6.8], look: [0.0,  0.0,  0.0], fov: 40, roll: -0.06 },
    { p: 0.40, pos: [7.8,  2.3,  5.8], look: [0.0,  0.0,  0.0], fov: 42, roll: -0.07 },
    { p: 0.62, pos: [7.1,  3.55, 3.0], look: [0.0, -0.04, 0.0], fov: 39, roll: -0.08 },
    { p: 0.78, pos: [4.2,  1.25, -0.6], look: [0.4, -0.06, -0.9], fov: 41, roll: -0.05 },
  ], { ease: smoother });

  const look = { exposure: 1.06, bloom: 0.56, spread: 0.72, vignette: 0.25, saturation: 1.08, grain: 0.018 };
  const sunAnchor = new THREE.Vector3(0, 0, 0);
  const tmpCam = new THREE.Vector3(), tmpLook = new THREE.Vector3();
  const outDir = new THREE.Vector3(), tangDir = new THREE.Vector3();
  const camFwd = new THREE.Vector3(), camRight = new THREE.Vector3(), camUp = new THREE.Vector3();
  let progress = 0;

  return {
    scene,
    camera,
    target,
    look,
    shots: ['birth'],
    msaa: true,
    update({ p, time, portrait, reduced }) {
      progress = p;
      const t = reduced ? 0 : time;

      // Update planets first so the interior camera & boulders lock cleanly to the growing planet's live orbit!
      planets.update(p, time, reduced);
      for (let i = 0; i < 4; i++) {
        shared.uGiants.value[i].y = planets.items[4 + i].phi;
      }
      const heroPlanet = planets.items[GAP_ANCHOR_INDEX];
      const P = heroPlanet.pos;
      // Local orbital basis at the forming world: outDir (away from Sun), tangDir (trailing orbit direction).
      outDir.set(P.x, 0, P.z).normalize();
      tangDir.set(-outDir.z, 0, outDir.x); // at phi~5.2, out=(0.51,0,-0.86), tang=(0.86,0,0.51)

      // Pure functions of p for the physical phases of the system.
      const flatten = smoother(seg(p, 0.05, 0.45));
      const cloudW = 1 - smooth(seg(flatten, 0.28, 0.78));
      const discW = smooth(seg(flatten, 0.16, 0.54));
      const coreHeat = smooth(seg(p, 0.0, 0.34)) * (1 - smooth(seg(p, 0.33, 0.50)));
      const starPower = smooth(seg(p, 0.28, 0.44));
      // Bipolar Herbig-Haro jets (keep p=0.40 identical!).
      const jets = pulse(p, 0.30, 0.39, 0.47, 0.57);
      const gaps = smoother(seg(p, 0.36, 0.58));
      // Dust settles razor-thin during the ALMA ring reveal (p 0.48..0.74) -> clean concentric ellipses with zero crossing!
      const settle = pulse(p, 0.46, 0.55, 0.71, 0.80);
      // Interior cinema view inside the sunlit golden disc plane (p 0.72..1.00).
      const inside = smoother(seg(p, 0.70, 0.84));
      const clear = smoother(seg(p, 0.88, 1.00));
      const clearR = lerp(0.35, 2.2, clear);

      // Camera: outer choreography (p 0..0.72) smoothly blends into the P-locked interior cinema framing (p 0.72..1.00).
      outerPath(camera, Math.min(p, 0.78), target);
      const dive = smoother(seg(p, 0.68, 0.86));
      if (dive > 0.001) {
        // Gentle parallax glide from p=0.84 -> 1.00 past the forming protoplanet & 6 hero boulders.
        const glide = seg(p, 0.82, 1.00);
        const dTang = lerp(0.96, 0.82, glide);
        const dOut = lerp(0.86, 0.74, glide);
        const dUp = lerp(0.24, 0.20, glide);
        // Aim slightly toward the Sun from P and gently downward (-0.15) so the sunlit disc fills the lower half!
        const lookOut = portrait ? -0.22 : -0.34;
        const lookUp = portrait ? -0.06 : -0.15;
        const pullPort = portrait ? 1.18 : 1.0;

        tmpCam.copy(P)
          .addScaledVector(tangDir, dTang * pullPort)
          .addScaledVector(outDir, dOut * pullPort)
          .add(new THREE.Vector3(0, dUp * pullPort, 0));
        tmpLook.copy(P)
          .addScaledVector(outDir, lookOut)
          .add(new THREE.Vector3(0, lookUp, 0));

        camera.position.lerp(tmpCam, dive);
        target.lerp(tmpLook, dive);
        camera.up.set(Math.sin(lerp(-0.07, -0.03, dive)), Math.cos(lerp(-0.07, -0.03, dive)), 0);
        camera.lookAt(target);
        camera.userData.fov = lerp(camera.userData.fov, portrait ? 46 : 42, dive);
      } else if (portrait) {
        const pull = lerp(1.18, 1.12, smooth(seg(p, 0.35, 0.65)));
        camera.position.sub(target).multiplyScalar(pull).add(target);
      }

      // Compute the cheated 60-deg golden raking side-light direction for boulders & protoplanet (from the Sun's side!).
      camFwd.subVectors(target, camera.position).normalize();
      camRight.crossVectors(camFwd, camera.up).normalize();
      camUp.crossVectors(camRight, camFwd).normalize();
      // Rotate ~60 degrees from -camFwd toward -camRight (Sun is on the left!) and +16 degrees up:
      // cos(60°) = 0.50 toward camera, sin(60°) = 0.866 from the left, +0.26 from above!
      shared.uKeyLight.value.set(0, 0, 0)
        .addScaledVector(camFwd, -0.46)
        .addScaledVector(camRight, -0.85)
        .addScaledVector(camUp, 0.26)
        .normalize();

      // Young Sun temperature & optical glare (too bright to have a sharp edge in the interior view!).
      const teff = lerp(2500, 4550, smooth(seg(p, 0.28, 0.45))) + lerp(0, 650, smooth(seg(p, 0.74, 1.0)));
      const sunCol = blackbody(teff, 1.22);
      const sunR = lerp(0.025, 0.104, smooth(seg(p, 0.29, 0.45)));

      shared.uP.value = p;
      shared.uFlatten.value = flatten;
      shared.uCloudW.value = cloudW;
      shared.uDiscW.value = discW;
      shared.uSettle.value = settle;
      shared.uInside.value = inside;
      shared.uStarPower.value = starPower;
      shared.uCoreHeat.value = 0.56 + 0.62 * coreHeat;
      shared.uGaps.value = gaps;
      shared.uJets.value = jets;
      shared.uClear.value = clear;
      shared.uClearR.value = clearR;
      shared.uSunR.value = sunR;
      shared.uSpin.value = p * 1.40 + t * 0.030;
      shared.uFlowTime.value = t;
      shared.uSunColor.value.set(...sunCol);
      shared.uCoreColor.value.set(...blackbody(lerp(1950, 3250, shared.uCoreHeat.value), 1.32));

      // Update Sun: solid crisp photosphere for p 0.30..0.72, dissolving smoothly into blazing HDR glare for p > 0.72!
      const solidSunVis = starPower * (1 - smooth(seg(p, 0.72, 0.82)));
      sun.mesh.visible = solidSunVis > 0.005;
      sun.mesh.scale.setScalar(sunR);
      sun.uniforms.uTeff.value = teff;
      sun.uniforms.uPower.value = solidSunVis * 26;

      // Glare & diffraction corona (compact photographic PSF, too bright for a hard edge without washing out the sky).
      const glareW = starPower * smooth(seg(p, 0.68, 0.82));
      sun.glare.visible = glareW > 0.004;
      sun.glareUniforms.uFlux.value = glareW * 32;
      sun.glareUniforms.uColor.value.set(1.0, 0.86, 0.58);
      sun.corona.visible = glareW > 0.004;
      sun.coronaUniforms.uGain.value = glareW * 0.88;
      sun.coronaUniforms.uSize.value = 1.05;
      sun.coronaUniforms.uColor.value.set(1.0, 0.72, 0.34);

      // Update hero forming protoplanet (radius ~15-16% of screen height in the right third at p 0.84..1.00!).
      const protoShow = smooth(seg(p, 0.70, 0.81));
      protoplanet.mesh.visible = protoShow > 0.004;
      protoplanet.mesh.position.copy(P);
      protoplanet.mesh.scale.setScalar(lerp(0.055, 0.162, smooth(seg(p, 0.70, 0.88))));
      protoplanet.uniforms.uShow.value = protoShow;
      protoplanet.uniforms.uSpin.value = 0.65 + t * 0.055;

      // Update 6 hero craggy boulders + hundreds of pebbles in the interior golden dust sea!
      const pebbleShow = smooth(seg(p, 0.70, 0.81));
      pebbles.group.visible = pebbleShow > 0.004;
      pebbles.uniforms.uShow.value = pebbleShow;
      if (pebbleShow > 0.004) {
        pebbles.updateHeroes(P, tangDir, outDir, t, reduced);
      }

      // Exposure & bloom adaptation across cloud -> jets -> ALMA rings -> sunlit golden interior!
      look.exposure = lerp(1.18, 1.00, smooth(seg(p, 0.26, 0.54))) * lerp(1.0, 0.96, inside);
      look.bloom = lerp(0.46, 0.62, starPower) * lerp(1.0, 0.96, inside);
      look.spread = lerp(0.68, 0.74, starPower);
    },
    anchors: () => {
      const show = pulse(progress, 0.58, 0.62, 0.74, 0.79);
      return [
        { id: 'sun', at: sunAnchor, show },
        { id: 'gap', at: planets.items[GAP_ANCHOR_INDEX].pos, show },
      ];
    },
  };
}
