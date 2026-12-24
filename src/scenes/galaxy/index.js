// The Milky Way: opening picture of the site (`hero`), then our place in it (`here`).
import * as THREE from 'three';
import { DEG, lerp, pulse, seg, smooth, smoother } from '../../engine/math.js';
import { SUN_RADIUS, armPoint, polar } from './arms.js';
import { MAP_HALF, drawMap, mapPass } from './map.js';
import { MARCH, SHARPEN } from './volume.js';
import { FULLSCREEN_VERTEX, fullscreenMesh } from '../../engine/passes.js';
import { createStars, placePass } from './stars.js';
import { createFarGalaxies, createOrbit, createSun } from './extras.js';

const VIEW = 104; // distance from which the whole Galaxy is seen
const SUN = polar(0, SUN_RADIUS), CENTRE = new THREE.Vector3();
const PERSEUS = armPoint('perseus', 62), SAGITTARIUS = armPoint('sagittarius', -46), SCUTUM = armPoint('scutum', -42);
const GLOW = new THREE.Vector3(1.1, 0.62, 0.3); // first picture of the next chapter

export async function create(ctx) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 1, 0.02, 1000), target = new THREE.Vector3();
  const u = {
    uWind: { value: 0 }, uMelt: { value: 0 }, uRise: { value: 0 }, uStream: { value: 0 }, uFog: { value: 0 }, uGlow: { value: GLOW },
    uGain: { value: 1 }, uFade: { value: 1 }, uEye: { value: new THREE.Vector3() },
    uMap: { value: null }, uTexel: { value: 1 }, uPixel: { value: 0.001 },
    uDust: { value: 1 }, uBoost: { value: 1 }, uFront: { value: 30 }, uReach: { value: 62 }, uSlab: { value: 8 },
  };
  const disc = ctx.volume({ steps: 42, renderOrder: 1, uniforms: { ...u }, march: MARCH });
  const drawing = mapPass(ctx), placing = placePass(ctx);
  await Promise.all([drawing.scene, placing.scene, disc.marchPass.scene].map((s) => ctx.renderer.compileAsync(s, camera)));
  const map = await drawMap(ctx, drawing);
  u.uMap.value = map.texture; u.uTexel.value = (2 * MAP_HALF) / map.size;
  const sharpen = fullscreenMesh(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: FULLSCREEN_VERTEX, fragmentShader: SHARPEN, transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
    uniforms: { uMap: u.uMap, uTexel: u.uTexel, uPixel: u.uPixel, uEye: u.uEye, uWind: u.uWind, uSharp: { value: 1 }, uUnproject: { value: new THREE.Matrix4() } },
  }));
  sharpen.renderOrder = 1.5; ctx.own(sharpen.material);
  const stars = createStars(ctx, placing, map.texture, u);
  stars.renderOrder = 2;
  const uSky = { value: 1 }, backdrop = ctx.backdrop({ count: 2600, gain: 0.45 }), orbit = createOrbit(ctx), sun = createSun(ctx, orbit.userData.uniforms.uShow);
  scene.add(backdrop, createFarGalaxies(ctx, uSky), disc.mesh, sharpen, stars, orbit, sun);

  const look = { exposure: 1, bloom: 0.55 }, dir = new THREE.Vector3(), aim = new THREE.Vector3();

  /** Camera on a sphere around `centre`: distance, height above the disc and azimuth in degrees. */
  function place(centre, distance, height, azimuth, roll, fov) {
    const e = height * DEG, a = azimuth * DEG;
    dir.set(-Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
    camera.position.copy(centre).addScaledVector(dir, distance);
    camera.up.set(0, 1, 0); camera.lookAt(centre); camera.rotateZ(roll * DEG);
    camera.userData.fov = fov; target.copy(centre);
  }

  function hero(p, sway, back) {
    const calm = smooth(seg(p, 0, 0.55)), q = seg(p, 0.55, 1);
    place(CENTRE, (lerp(96, 86, calm) - 18 * smooth(q)) * back, lerp(35, 41, calm) + 6 * smooth(q), lerp(-38, -30, calm) + sway - 16 * smooth(q), -13, 36);
    u.uWind.value = 2.3 * q ** 1.4;
    u.uMelt.value = smooth(seg(q, 0.3, 0.8));
    u.uRise.value = smooth(seg(q, 0.2, 1)) ** 1.2;
    u.uStream.value = seg(q, 0.12, 0.95);
    u.uFog.value = 0.12 * Math.exp((q - 1) * 13) * smooth(seg(q, 0.15, 0.45));
    u.uFront.value = lerp(24, 420, smooth(seg(q, 0.35, 1)) ** 1.5);
    u.uFade.value = 1 - smooth(seg(q, 0.75, 0.98));
    u.uGain.value = u.uBoost.value = u.uDust.value = 1;
    look.exposure = lerp(1.3, 1, smooth(q));
  }

  function here(p, sway, back) {
    const tilt = smoother(seg(p, 0.79, 0.9)), dive = seg(p, 0.9, 1);
    if (p < 0.35) {
      // From the Sun the distance grows by the same factor at every moment: an even flight whatever the scale.
      // The eye first looks at the centre through the disc, then rises above it.
      const out = smooth(seg(p, 0.02, 0.35)), far = smooth(seg(p, 0.05, 0.35));
      place(aim.lerpVectors(SUN, CENTRE, far), 0.6 * ((VIEW * back) / 0.6) ** out, lerp(2, 58, smooth(seg(p, 0.03, 0.29))), 0, 0, lerp(58, 36, out));
      target.copy(aim);
      camera.lookAt(aim.lerpVectors(CENTRE, aim, far));
    } else place(CENTRE, back * lerp(VIEW, 98, tilt) * 0.01 ** (dive ** 1.6), lerp(58, 0.3, tilt) + 9 * smooth(dive), 24 * tilt + 40 * smooth(dive) + sway * smooth(seg(p, 0.35, 0.45)), 0, 36);
    u.uWind.value = u.uMelt.value = u.uRise.value = u.uStream.value = u.uFog.value = 0;
    u.uFade.value = 1;
    look.exposure = lerp(lerp(lerp(0.8, 1.1, smooth(seg(p, 0.2, 0.34))), 2.1, tilt), 0.36, smooth(seg(dive, 0, 0.6)));
    // Seen from the inside, the band of light is dim and the dust thick: longer exposure, thinner dust. Same for the final dive.
    const inside = 1 - smooth(seg(p, 0.05, 0.2));
    u.uGain.value = lerp(0.32, 1, smooth(seg(p, 0.16, 0.34))); u.uBoost.value = 1 + 2 * inside;
    u.uDust.value = 1 - 0.76 * (1 - smooth(seg(p, 0.08, 0.26))) - 0.88 * smooth(seg(dive, 0.15, 0.7));
  }

  return {
    scene, camera, target, look, shots: ['hero', 'here'],
    update({ shot, p, time, reduced, portrait, width, height }) {
      const back = portrait ? 1.22 : 1; // on a phone, step back so that the arms stay in the picture
      const sway = reduced ? 0 : 1.6 * Math.sin(time * 0.06);
      if (shot === 'here') here(p, sway, back); else hero(p, sway, back);
      const rise = u.uRise.value;
      u.uReach.value = lerp(62, 190, rise); u.uSlab.value = lerp(8, 170, rise ** 1.5);
      u.uPixel.value = (2 * Math.tan((camera.userData.fov * DEG) / 2)) / Math.max(2, height * ctx.uPx.value * disc.scale);
      sharpen.material.uniforms.uSharp.value = 1 - smooth(seg(u.uWind.value, 0.15, 0.8));
      sharpen.visible = sharpen.material.uniforms.uSharp.value > 0;
      uSky.value = 1 - smooth(seg(u.uFog.value, 0, 0.03));
      backdrop.userData.uniforms.uGain.value = 0.45 * uSky.value;
      const o = orbit.userData.uniforms;
      o.uSize.value.set(width * ctx.uPx.value, height * ctx.uPx.value);
      o.uDrawn.value = shot === 'here' ? smooth(seg(p, 0.57, 0.77)) : 0;
      o.uShow.value = shot === 'here' ? pulse(p, 0.33, 0.36, 0.8, 0.87) : 0;
      orbit.visible = sun.visible = o.uShow.value > 0;
    },
    prerender() {
      u.uEye.value.setFromMatrixPosition(camera.matrixWorld);
      sharpen.material.uniforms.uUnproject.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    },
    anchors({ shot, p }) {
      if (shot !== 'here') return [];
      const us = pulse(p, 0.34, 0.39, 0.77, 0.81), show = pulse(p, 0.34, 0.39, 0.55, 0.59); // the arms step back while the orbit is drawn
      return [
        { id: 'sun', at: SUN, show: us },
        { id: 'center', at: CENTRE, show: us },
        { id: 'perseus', at: PERSEUS, show },
        { id: 'sagittarius', at: SAGITTARIUS, show },
        { id: 'scutum', at: SCUTUM, show },
      ];
    },
  };
}
