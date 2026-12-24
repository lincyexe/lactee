import * as THREE from 'three';
import { DEG, TAU } from '../engine/math.js';
import { RING_MAP, WORLDS } from './planet/data.js';
import { rockTile } from './planet/detail.js';
import { VERTEX, fragment } from './planet/shader.js';

const SHELL = new THREE.SphereGeometry(1, 48, 24), RING = { repeat: false, anisotropy: 1 };
const SPEED = (TAU / 23.934) * 0.0042; // turning speeds keep their real ratios: one Earth day lasts 4 minutes

/**
 * One world of the Solar System. createPlanet(ctx, id, { defer, fate, size }) -> {
 *   group,          // place it, scale it: 1 = equatorial radius
 *   axis,           // inside the group, holds the real tilt (rotation order YXZ: y turns the direction in which the pole leans)
 *   uniforms, radius: 1, // uPower: colour and strength of the sunlight; uRay, uMie: thickness of the air; uFade: 0 = gone
 *   spin,           // longitude offset in radians, added to the rotation: spin = -longitude turns that meridian towards +x
 *   load(), ready,  // maps. Until they arrive the planet wears its mean colour. defer: wait for load(). detail(): sharper ones
 *   shadow(i, body, r), // body i (0 or 1), a world position and a radius, may hide the Sun. r = 0 removes it
 *   update({ time, sun, size }) // sun: position in the world, size: sine of its apparent radius
 * }
 * fate: adds uDry (oceans gone), uScorch (molten crust), both 0..1, and uEmber (glow of the lava). size: largest width of the maps.
 */
export function createPlanet(ctx, id, { defer = false, fate = false, size } = {}) {
  const w = WORLDS[id];
  if (!w) throw new RangeError(`Unknown world: ${id}`);
  const grey = ctx.own(new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1));
  grey.needsUpdate = true;
  const v3 = (a) => new THREE.Vector3(...a), a = w.air, uniforms = {
    uCam: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3(1, 0, 0) }, uL: { value: new THREE.Vector3(1, 0, 0) }, uMean: { value: v3(w.mean) },
    uOcc: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uK: { value: 1 - (w.flat ?? 0) }, uSpin: { value: 0 }, uSunSize: { value: 0.005 },
    uPixel: { value: 0.001 }, uTime: { value: 0 }, uReveal: { value: 0 }, uPower: { value: new THREE.Vector3().setScalar(w.power ?? 1.55) }, uGain: { value: w.gain ?? 1 }, uFade: { value: 1 }, uSaturation: { value: w.saturation ?? 1 }, uGrade: { value: v3(w.grade ?? [1, 1, 1]) },
    uShell: { value: 1.02 }, uNoise: { value: ctx.noise },
    ...Object.fromEntries(Object.keys(w.maps).map((k) => [k, { value: grey }])),
  };
  const defines = {};
  if (a) {
    defines.AIR = 1; defines.AIR_STEPS = ctx.quality.steps(12);
    Object.assign(uniforms, { uRay: { value: v3(a.ray) }, uOzone: { value: v3(a.ozone) }, uMie: { value: v3(a.mie) }, uTint: { value: v3(a.tint) }, uG: { value: a.g }, uHr: { value: a.hr }, uHm: { value: a.hm } });
    uniforms.uShell.value = 1.02 + 7 * Math.max(a.hr, a.hm);
  }
  if (w.kind === 'ROCK') {
    if (w.maps.uNormals) defines.HAS_NORMALS = 1;
    Object.assign(uniforms, { uTile: { value: rockTile(ctx) }, uRelief: { value: w.relief }, uCraters: { value: w.craters }, uLunar: { value: w.lunar } });
  }
  if (w.kind === 'EARTH') {
    defines.CLOUDS = 1; if (fate) defines.FATE = 1;
    Object.assign(uniforms, { uRelief: { value: w.relief }, uCloudTurn: { value: 0 }, uCloudGain: { value: 1 }, uLights: { value: 1 }, uDry: { value: 0 }, uScorch: { value: 0 }, uEmber: { value: 1.4 } });
    uniforms.uShell.value = 1.08;
  }
  if (w.minnaert) uniforms.uMinnaert = { value: w.minnaert };
  if (w.kind === 'GAS') uniforms.uJets = { value: v3(w.jets) };
  if (w.kind === 'ICE') uniforms.uVeil = { value: w.veil };
  if (w.rings) {
    defines.RINGS = w.rings;
    Object.assign(uniforms, { uNear: { value: new THREE.Vector2(0, 1e-3) }, uRingMap: { value: new THREE.Vector2(...RING_MAP) } });
    uniforms.uShell.value = 2.46;
  }

  const material = ctx.own(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms, defines, vertexShader: VERTEX, fragmentShader: fragment(w.kind, { hasAir: !!a, rings: !!w.rings }),
    transparent: true, side: THREE.BackSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  const mesh = new THREE.Mesh(SHELL, material), group = new THREE.Group(), axis = new THREE.Object3D(); // not a Group: it would reset the drawing order of its parent
  mesh.frustumCulled = false;
  mesh.scale.y = uniforms.uK.value;
  axis.rotation.order = 'YXZ'; axis.rotation.z = -w.tilt * DEG;
  axis.add(mesh); group.add(axis);

  const sun = new THREE.Vector3(), centre = new THREE.Vector3(), inverse = new THREE.Matrix4(), bodies = [null, null], buffer = new THREE.Vector2();
  // Runs once the camera is final, whatever the engine did to it (orbit, parallax, portrait lens).
  mesh.onBeforeRender = (renderer, _, camera) => {
    inverse.copy(mesh.matrixWorld).invert();
    uniforms.uCam.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse);
    centre.setFromMatrixPosition(mesh.matrixWorld);
    const s = uniforms.uSun.value.copy(sun).applyMatrix4(inverse).normalize();
    uniforms.uL.value.copy(s).multiply(mesh.scale).normalize();
    bodies.forEach((o, i) => {
      const u = uniforms.uOcc.value[i];
      if (!o || o.r <= 0) { u.w = 0; return; }
      centre.copy(o.at).applyMatrix4(inverse);
      u.set(centre.x, centre.y, centre.z, o.r / group.scale.x);
    });
    const target = renderer.getRenderTarget(), h = target ? target.height : renderer.getDrawingBufferSize(buffer).y;
    uniforms.uPixel.value = 2 / (camera.projectionMatrix.elements[5] * h);
    material.uniformsNeedUpdate = true;
  };

  let promise = null, sharp = null, loaded = false, last = null;
  const planet = {
    id, group, axis, mesh, uniforms, radius: 1, spin: 0, polar: uniforms.uK.value,
    load() {
      return (promise ??= Promise.all(Object.entries(w.maps).map(async ([k, name]) => {
        uniforms[k].value = await ctx.texture(name, { size, ...(k === 'uRing' ? RING : null) });
      })).then(() => { loaded = true; return planet; }));
    },
    get ready() { return planet.load(); },
    /** Sharper maps, for a close look at a world created with small ones. */
    detail() {
      return (sharp ??= planet.load().then(async () => {
        for (const [k, name] of Object.entries(w.maps)) {
          if (k === 'uRing') continue; // it only exists in one size
          const map = await ctx.texture(name), old = uniforms[k].value;
          if (map.image.width <= old.image.width) { map.dispose(); continue; }
          uniforms[k].value = map; old.dispose();
        }
      }));
    },
    shadow(i, at, r) { bodies[i] = { at, r }; },
    update({ time, sun: from, size: apparent }) {
      if (from) sun.copy(from);
      if (apparent !== undefined) uniforms.uSunSize.value = apparent;
      uniforms.uTime.value = time;
      uniforms.uSpin.value = (planet.spin + time * SPEED * (23.934 / w.day)) % TAU;
      if (uniforms.uCloudTurn) uniforms.uCloudTurn.value = -time * 0.00004;
      if (loaded && uniforms.uReveal.value < 1) uniforms.uReveal.value = Math.min(1, uniforms.uReveal.value + Math.min(Math.abs(time - (last ?? time)), 0.1) * 2.6);
      last = time;
    },
  };
  if (!defer) planet.load();
  return planet;
}
