// Shot "theia": the giant impact that formed the Moon.
// p 0..0.3: approach & tidal cracking; 0.3..0.45: oblique impact & molten ejecta;
// 0.45..0.75: magma ocean inside a glowing debris disc with mutual shadows;
// 0.75..1.0: clumps merge into the newborn Moon while Earth cools with steam and first clouds.
import * as THREE from 'three';
import { cameraPath, lerp, pulse, seg, smooth } from '../../engine/math.js';
import { IMPACT_DIR, R_EARTH, R_MOON, R_THEIA, moonState, theiaState } from './config.js';
import { createPlanets } from './planets.js';
import { createDebris } from './debris.js';
import { createImpactVolume } from './volume.js';

const Y_AXIS = new THREE.Vector3(0, 1, 0);

export async function create(ctx) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.08, 300);
  const target = new THREE.Vector3();

  // Real Milky Way night sky if available, safe fallback to procedural backdrop.
  let sky;
  try {
    sky = await ctx.sky({ milky: 0.5, gain: 0.9 });
  } catch {
    sky = ctx.backdrop({ count: 5500, gain: 0.9 });
  }
  scene.add(sky);

  const planets = createPlanets(ctx);
  scene.add(planets.group);

  const debris = createDebris(ctx);
  scene.add(debris.group);

  const vol = createImpactVolume(ctx);
  scene.add(vol.volume.mesh);

  // Slow, heavy camera path:
  // p 0..0.22: level view with zero negative roll keeps Theia well above the bottom-right clock (y < 78%).
  // p 0.33..0.66: smooth climb above the glowing debris disc; p 0.84..1.0: monumental two-body portrait.
  const path = cameraPath([
    { p: 0.00, pos: [3.18, 0.38, 6.10], look: [0.28, -0.02, 0.32], fov: 38, roll: 0.00 },
    { p: 0.22, pos: [1.44, 0.56, 6.12], look: [0.34, -0.02, 0.24], fov: 39, roll: -0.02 },
    { p: 0.34, pos: [0.60, 1.38, 6.15], look: [0.24, 0.02, 0.14], fov: 41, roll: -0.09 },
    { p: 0.46, pos: [-0.45, 2.85, 8.20], look: [0.00, 0.00, 0.00], fov: 44, roll: -0.14 },
    { p: 0.66, pos: [-1.45, 3.55, 10.25], look: [0.00, 0.00, 0.00], fov: 43, roll: -0.15 },
    { p: 0.84, pos: [1.35, 2.55, 9.85], look: [0.62, 0.00, 0.38], fov: 40, roll: -0.12 },
    { p: 1.00, pos: [2.75, 1.15, 8.35], look: [1.05, 0.00, 0.95], fov: 39, roll: -0.07 },
  ]);

  const look = { exposure: 1.05, bloom: 0.54, spread: 0.72, vignette: 0.28, saturation: 1.03, grain: 0.012 };
  const earthCenter = new THREE.Vector3(0, 0, 0);
  const earthAnchor = new THREE.Vector3();
  const theiaAnchor = new THREE.Vector3();
  const moonAnchor = new THREE.Vector3();
  const camRight = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const theiaPos = new THREE.Vector3();
  const theiaVel = new THREE.Vector3();
  const moonPos = new THREE.Vector3();
  const impactLocal = new THREE.Vector3(), beside = new THREE.Vector3();
  let progress = 0;
  let moonRadiusNow = R_MOON;

  return {
    scene,
    camera,
    target,
    shots: ['theia'],
    msaa: true,
    look,
    update({ p, time, reduced, portrait }) {
      progress = p;
      const tAnim = reduced ? 0 : time;

      path(camera, p, target);

      const earthRotY = p * 1.15 + tAnim * 0.022;
      planets.earth.rotation.y = earthRotY;
      planets.theia.rotation.y = -0.6 + p * 0.65 + tAnim * 0.030;

      // Lock Earth's local impact point so at p = 0.30 it aligns with world IMPACT_DIR.
      const rotAtContact = 0.30 * 1.15 + tAnim * 0.022;
      impactLocal.copy(IMPACT_DIR).applyAxisAngle(Y_AXIS, -rotAtContact);

      const th = theiaState(p, theiaPos, theiaVel);
      planets.theia.visible = th.visible;
      planets.theia.position.copy(th.pos);

      const mo = moonState(p, tAnim, reduced, moonPos);
      planets.moon.visible = mo.visible;
      planets.moon.position.copy(mo.pos);
      const mScale = Math.max(0.04, mo.scale);
      moonRadiusNow = R_MOON * mScale;
      planets.moon.scale.setScalar(mScale);
      planets.moon.rotation.y = mo.angle + Math.PI;

      if (portrait) { // a tall screen shows less on the sides: step back and look between the two worlds
        const before = 1 - smooth(seg(p, 0.20, 0.32)), after = smooth(seg(p, 0.70, 0.84)), two = Math.max(before, after);
        const aside = beside.copy(before > 0 ? th.pos : mo.pos).sub(target).multiplyScalar(0.36 * two);
        camera.position.sub(target).multiplyScalar(1 + 0.22 * two).add(target).add(aside); target.add(aside);
      }

      const pu = planets.uniforms;
      pu.uP.value = p;
      pu.uImpactDir.value.copy(impactLocal);
      pu.uTheiaPos.value.copy(th.pos);
      pu.uTheiaVel.value.copy(th.vel);
      pu.uTheiaShear.value = th.shear;
      pu.uMoonPos.value.copy(mo.pos);
      pu.uMoonScale.value = mo.scale;

      const showDebris = p > 0.294;
      debris.group.visible = showDebris;
      debris.uniforms.uP.value = p;
      debris.uniforms.uMoonAng.value = mo.angle;

      const showVol = p > 0.285 && p < 0.97;
      vol.volume.enabled = showVol;
      vol.volume.mesh.visible = showVol;
      vol.uniforms.uP.value = p;
      vol.uniforms.uTheiaPos.value.copy(th.pos);
      vol.uniforms.uTheiaVis.value = th.visible && th.shear < 0.65 ? 1 : 0;
      vol.uniforms.uMoonPos.value.copy(mo.pos);
      vol.uniforms.uMoonRad.value = mo.visible ? moonRadiusNow : 0;
      vol.uniforms.uMoonAng.value = mo.angle;

      const flashDip = pulse(p, 0.295, 0.335, 0.37, 0.50);
      const calmEnd = smooth(seg(p, 0.75, 1.0));
      look.exposure = lerp(1.06, 0.84, flashDip) * lerp(1.0, 1.06, calmEnd);
      look.bloom = lerp(0.52, 0.62, flashDip) * lerp(1.0, 0.88, calmEnd);
    },
    anchors: () => {
      // Place each label on the upper-right limb in camera space: center + 0.72 R * (right + up).
      camRight.setFromMatrixColumn(camera.matrixWorld, 0);
      camUp.setFromMatrixColumn(camera.matrixWorld, 1);
      earthAnchor.copy(earthCenter).addScaledVector(camRight, 0.72 * R_EARTH).addScaledVector(camUp, 0.72 * R_EARTH);
      theiaAnchor.copy(theiaPos).addScaledVector(camRight, 0.72 * R_THEIA).addScaledVector(camUp, 0.72 * R_THEIA);
      moonAnchor.copy(moonPos).addScaledVector(camRight, 0.72 * moonRadiusNow).addScaledVector(camUp, 0.72 * moonRadiusNow);
      return [
        { id: 'earth', at: earthAnchor, show: pulse(progress, 0.04, 0.08, 0.27, 0.31) },
        { id: 'theia', at: theiaAnchor, show: pulse(progress, 0.04, 0.08, 0.27, 0.31) },
        { id: 'moon', at: moonAnchor, show: smooth(seg(progress, 0.84, 0.88)) },
      ];
    },
  };
}
