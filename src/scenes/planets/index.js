import * as THREE from 'three';
import { DEG, clamp, lerp, pulse, seg, smooth } from '../../engine/math.js';
import { createPlanet } from '../../shared/planet.js';
import { createGlare } from '../../shared/planet/glare.js';
import { createStar } from '../../shared/star.js';
import { createIce } from './ice.js';
import { PLAN, STOPS, createFlight, facing, place } from './flight.js';

const SUN = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const ORDER = ['mercury', 'venus', 'earth', 'moon', 'mars', 'jupiter', 'io', 'saturn', 'uranus', 'neptune'];
const HOME = { moon: 'earth', io: 'jupiter', spot: 'jupiter' }; // companions follow the stop of their planet
const SPOT = new THREE.Vector3().setFromSphericalCoords(1, 110 * DEG, 42.1 * DEG); // the Great Red Spot on the map of Jupiter: 20 degrees south

export async function create(ctx) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 0.05, 4000), target = new THREE.Vector3();
  const sky = await ctx.sky({ gain: 0.75, milky: 0.55 });
  sky.renderOrder = -2;
  const star = createStar(ctx, { radius: 1, teff: 5772, activity: 0.6 });
  star.group.renderOrder = -1;
  scene.add(sky, star.group);

  const worlds = {};
  for (const id of ORDER) {
    const w = (worlds[id] = createPlanet(ctx, id, { defer: true })), plan = PLAN[id];
    scene.add(w.group);
    if (!plan) continue;
    w.group.position.copy(place(id)); w.group.scale.setScalar(plan.r);
    const at = w.group.position, sunward = Math.atan2(at.z, -at.x); // direction of the Sun, counted like a rotation around y
    w.axis.rotation.y = sunward + plan.lean * DEG;
    w.spin = facing(id) - w.axis.rotation.y - plan.face * DEG;
    w.group.updateMatrixWorld(true);
  }
  const near = (id, phase, out, side, up) => { // a point around a planet, seen from the middle of its stop
    const at = place(id), s = at.clone().negate().normalize(), e = new THREE.Vector3().crossVectors(s, UP), a = phase * DEG;
    const view = s.multiplyScalar(-Math.cos(a)).addScaledVector(e, -Math.sin(a)), right = new THREE.Vector3().crossVectors(view, UP);
    return at.addScaledVector(view, out).addScaledVector(right, side).addScaledVector(UP, up);
  };
  worlds.moon.group.position.copy(near('earth', 100, 9, -3.6, 1.2)); worlds.moon.group.scale.setScalar(0.273);
  // Io floats between Jupiter and the Sun, so that its shadow falls on the clouds we are looking at.
  const jupiter = PLAN.jupiter.r, under = near('jupiter', PLAN.jupiter.keys[1].phase, -0.95 * jupiter, -0.10 * jupiter, 0.17 * jupiter);
  worlds.io.group.position.copy(under).addScaledVector(place('jupiter').normalize(), -0.5 * jupiter);
  worlds.io.group.scale.setScalar(jupiter * 0.0255);
  // Leaving Saturn, we dive through its rings. Points given in the frame of the rings: radius, angle from the Sun, height.
  const saturn = worlds.saturn, sunSide = saturn.axis.worldToLocal(new THREE.Vector3()).setY(0).normalize(), along = new THREE.Vector3(-sunSide.z, 0, sunSide.x);
  if (along.clone().transformDirection(saturn.axis.matrixWorld).dot(place('saturn').negate().cross(UP)) < 0) along.negate(); // the side we come from
  const inRings = (r, a, y) => saturn.axis.localToWorld(sunSide.clone().multiplyScalar(r * Math.cos(a * DEG)).addScaledVector(along, r * Math.sin(a * DEG)).setY(y));
  const north = UP.clone().transformDirection(saturn.axis.matrixWorld);
  worlds.jupiter.shadow(0, worlds.io.group.position, worlds.io.group.scale.x);
  const flight = createFlight({ saturn: [
    { q: 0.31, pos: inRings(2.12, 84, 0.10), look: inRings(1.2, 140, -0.03), up: north, fov: 50 },
    { q: 0.42, pos: inRings(1.96, 66, -0.035), look: inRings(1.3, 136, 0.04), up: north, fov: 50 },
  ] });
  const ice = createIce(ctx, saturn);

  // Far from the Sun its disc is smaller than a pixel: this point takes over, as bright as a star can be.
  const glare = createGlare(ctx);
  star.group.add(glare.points);

  // Maps arrive in the order of the visit, starting from where the visitor is. The Sun needs none, so the scene opens at once.
  let stop = 0, here = 0, queue = null;
  const pump = async () => {
    const left = new Set(ORDER);
    while (left.size) {
      const next = [...left].sort((a, b) => rank(a) - rank(b))[0];
      left.delete(next);
      await worlds[next].load().catch((e) => console.error(e));
    }
  };
  const rank = (id) => { const k = STOPS.indexOf(HOME[id] ?? id) - stop; return k < 0 ? 20 - k : k; };

  const anchors = [...STOPS, 'moon', 'io', 'spot'].map((id) => ({ id, at: new THREE.Vector3(), show: 0 })), right = new THREE.Vector3(), top = new THREE.Vector3(), seen = new THREE.Vector3(), ray = new THREE.Vector3();
  const api = {
    scene, camera, target, shots: ['tour'], msaa: false, moments: [0.5, 0.75],
    look: { exposure: 1, bloom: 0.5, spread: 0.7, vignette: 0.22, saturation: 1.04, grain: 0.014 },
    update({ p, time, reduced, portrait }) {
      const t = reduced ? 0 : time, now = flight(camera, p, target);
      stop = now.stop;
      if (portrait) camera.userData.fov *= 1.12; // keep a margin on both sides of the planet
      queue ??= pump();
      here = p * STOPS.length - 0.5;
      star.update({ time: t });
      const k = clamp(here, 0, STOPS.length - 1), i = Math.min(Math.floor(k), STOPS.length - 2);
      sky.userData.uniforms.uMilky.value = lerp(PLAN[STOPS[i]].milky, PLAN[STOPS[i + 1]].milky, smooth(k - i));
      glare.flux.value = 60 * smooth(seg(camera.position.length(), 40, 160));
      const deep = stop === 6 ? smooth(seg(now.q, 0.20, 0.27)) : stop === 7 ? 1 - smooth(seg(now.q, -0.47, -0.42)) : 0;
      ice.update(deep, t);
      api.msaa = deep > 0; // the blocks are the only solid geometry
      saturn.uniforms.uNear.value.set(0.04, 0.20).multiplyScalar(Math.max(deep, 1e-3));
      for (const id of ORDER) {
        const w = worlds[id], d = w.group.position.distanceTo(SUN), far = Math.abs(STOPS.indexOf(HOME[id] ?? id) - here);
        w.uniforms.uFade.value = 1 - smooth(seg(far, 0.72, 0.94)); w.group.visible = far < 0.94;
        w.update({ time: t, sun: SUN, size: 1 / d });
      }
      const gap = Math.min(...ORDER.filter((id) => worlds[id].group.visible).map((id) => camera.position.distanceTo(worlds[id].group.position) - worlds[id].group.scale.x), camera.position.length() - 1);
      camera.near = ice.holder.visible ? 0.006 : clamp(gap * 0.2, 0.01, 0.5);
    },
    anchors() {
      right.setFromMatrixColumn(camera.matrixWorld, 0); top.setFromMatrixColumn(camera.matrixWorld, 1);
      for (const a of anchors) {
        const q = here - STOPS.indexOf(HOME[a.id] ?? a.id);
        a.show = pulse(q, -0.5, -0.3, 0.3, 0.45);
        const w = worlds[a.id], r = w ? w.group.scale.x : 1;
        a.at.copy(w ? w.group.position : SUN).addScaledVector(right, r * 0.72).addScaledVector(top, r * 0.72);
      }
      const spot = anchors.at(-1), { mesh, group, uniforms } = worlds.jupiter;
      spot.at.copy(SPOT).applyAxisAngle(UP, uniforms.uSpin.value).applyMatrix4(mesh.matrixWorld);
      spot.show *= smooth(seg(seen.copy(spot.at).sub(group.position).normalize().dot(ray.copy(camera.position).sub(spot.at).normalize()), 0.15, 0.4)); // not from behind
      return anchors;
    },
    /** Resolves when every map is on the graphics card. */
    loaded: () => Promise.all(ORDER.map((id) => worlds[id].load())),
  };
  return api;
}
