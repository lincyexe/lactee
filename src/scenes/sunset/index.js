import * as THREE from 'three';
import { DEG, blackbody, lerp, pulse, seg, smooth, smoother } from '../../engine/math.js';
import { createPlanet } from '../../shared/planet.js';
import { createGlare } from '../../shared/planet/glare.js';
import { createStar } from '../../shared/star.js';
import { NEBULA } from './nebula.js';

// The Earth is at the origin, the Sun stands 60 Earth radii away: distances are compressed, apparent sizes are right.
const WARM = [1, 0.95, 0.87], COLD = [0.76, 0.87, 1]; // today's Sun, and what will be left of it
const SUN = new THREE.Vector3(60, 0, 0), UP = new THREE.Vector3(0, 1, 0);
// phase: angle Sun - Earth - camera. turn: where we look, 0 = Earth, 1 = Sun.
// We open facing the Sun, swing round to watch the day side lose its oceans, and come back to find a giant behind the Earth.
// It swallows the Earth, then there is only the Sun to look at.
const KEYS = [
  { p: 0, phase: 146, el: 9, dist: 3.9, turn: 0.42, fov: 50 },
  { p: 0.12, phase: 136, el: 10, dist: 3.7, turn: 0.36, fov: 50 },
  { p: 0.27, phase: 82, el: 13, dist: 3.5, turn: 0, fov: 44 },
  { p: 0.39, phase: 78, el: 9, dist: 3.3, turn: 0, fov: 44 },
  { p: 0.50, phase: 142, el: 5, dist: 3.7, turn: 0.34, fov: 50 },
  { p: 0.62, phase: 156, el: 5, dist: 4.2, turn: 0.45, fov: 52 },
  { p: 0.72, phase: 158, el: 5, dist: 4.8, turn: 0.72, fov: 53 },
  { p: 0.84, phase: 156, el: 7, dist: 7, turn: 1, fov: 54 },
  { p: 1, phase: 152, el: 9, dist: 10.5, turn: 1, fov: 56 },
];

export async function create(ctx) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 0.3, 2000), target = new THREE.Vector3();
  const sky = await ctx.sky({ gain: 0.7, milky: 0.4 });
  sky.renderOrder = -2;
  const star = createStar(ctx, { radius: 0.62, teff: 5772, activity: 0.4 }), glare = createGlare(ctx);
  star.group.position.copy(SUN); star.group.renderOrder = -1;
  star.group.add(glare.points);

  const earth = createPlanet(ctx, 'earth', { fate: true }), e = earth.uniforms;
  earth.axis.rotation.y = 65 * DEG; earth.spin = -2.2;
  const air = { ray: e.uRay.value.clone(), ozone: e.uOzone.value.clone(), mie: e.uMie.value.clone() }, dust = new THREE.Vector3(1, 0.72, 0.46), clean = new THREE.Vector3(1, 1, 1);

  const uSize = { value: 1 }, uHot = { value: 0 }, uPuff = { value: 1 }, uGlow = { value: 0 };
  const tilt = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.35, 0, 0.95)));
  const nebula = ctx.volume({ steps: 32, renderOrder: -1, march: NEBULA, uniforms: { uCenter: { value: SUN }, uSize, uHot, uPuff, uGlow, uTilt: { value: tilt } } });
  scene.add(sky, star.group, nebula.mesh, earth.group);

  const curves = Object.fromEntries(['phase', 'el', 'dist', 'turn', 'fov'].map((k) => [k, monotone(KEYS.map((x) => x.p), KEYS.map((x) => x[k]))]));
  const toEarth = new THREE.Vector3(), toSun = new THREE.Vector3(), up = new THREE.Vector3(), right = new THREE.Vector3(), above = new THREE.Vector3();
  const anchors = [{ id: 'sun', at: SUN.clone(), show: 1 }, { id: 'earth', at: new THREE.Vector3(), show: 1 }, { id: 'dwarf', at: SUN, show: 0 }, { id: 'burnt', at: new THREE.Vector3(), show: 0 }];
  let edge = 0;

  const api = {
    scene, camera, target, shots: ['redgiant'], msaa: false,
    look: { exposure: 1, bloom: 0.55, spread: 0.74, vignette: 0.25, saturation: 1.04, grain: 0.014 },
    update({ p, time, reduced, portrait }) {
      const t = reduced ? 0 : time, el = curves.el(p) * DEG, dist = curves.dist(p) * (portrait ? 1.15 : 1);
      let phase = curves.phase(p);
      if (portrait) phase += (162 - phase) * 0.8 * smooth(seg(phase, 95, 130)); // on a tall screen, bring the Sun closer to the Earth
      phase *= DEG;
      camera.position.set(Math.cos(phase) * Math.cos(el), Math.sin(el), Math.sin(phase) * Math.cos(el)).multiplyScalar(dist);
      toEarth.copy(camera.position).negate().normalize(); toSun.copy(SUN).sub(camera.position).normalize();
      target.copy(toEarth).lerp(toSun, curves.turn(p)).normalize().multiplyScalar(dist).add(camera.position);
      camera.up.copy(UP); camera.lookAt(target); camera.userData.fov = curves.fov(p);

      // The Sun: a little brighter for a long time, then a red giant, then a bare white-hot core.
      const swell = smoother(seg(p, 0.36, 0.67)), shed = smoother(seg(p, 0.72, 0.86)), giant = swell * (1 - shed);
      const radius = 0.62 * (38 / 0.62) ** (swell ** 1.15) * (0.10 / 38) ** shed;
      const teff = shed > 0 ? lerp(3250, 30000, shed ** 2) : lerp(5772, 3250, smooth(seg(p, 0.36, 0.54)));
      star.set({ radius, teff, giant: 0.72 * smooth(seg(giant, 0.25, 0.8)), activity: 0.4 * (1 - swell), corona: (1 - swell) * (1 - shed), gain: lerp(1.6, 0.85, swell) * (1 + 3 * shed) });
      star.update({ time: t });
      glare.flux.value = p < 0.5 ? 46 * (1 - swell * 4) : 42 * smooth(seg(p, 0.80, 0.88)); glare.color.set(...(p < 0.5 ? WARM : COLD));

      // The Earth: oceans boil off well before the giant, the air leaves, the ground melts.
      const dry = seg(p, 0.24, 0.42), melt = smooth(seg(p, 0.46, 0.60)), gone = smooth(seg(p, 0.42, 0.54));
      e.uDry.value = dry;
      e.uScorch.value = melt; e.uEmber.value = 1.4;
      e.uFade.value = 1 - smooth(seg(p, 0.67, 0.74)); // the giant closes over it
      earth.group.visible = e.uFade.value > 0;
      e.uCloudGain.value = (1 + 0.35 * pulse(p, 0.25, 0.31, 0.33, 0.42)) * (1 - smooth(seg(p, 0.32, 0.43)));
      e.uLights.value = 1 - smooth(seg(p, 0.03, 0.09)); // nobody is left when the clock starts to run
      up.copy(clean).lerp(dust, smooth(seg(p, 0.25, 0.40)));
      e.uRay.value.copy(air.ray).multiplyScalar((1 - 0.75 * smooth(dry)) * (1 - gone)); e.uOzone.value.copy(air.ozone).multiplyScalar(1 - gone);
      e.uMie.value.copy(air.mie).multiplyScalar((1 + 5 * smooth(dry)) * (1 - gone) + 1e-4); e.uTint.value.copy(up);
      const c = blackbody(shed > 0.5 ? 12000 : Math.max(teff, 3250), 1), power = lerp(2, 1.5, swell) * lerp(1, 0.75, shed);
      e.uPower.value.set(c[0], c[1], c[2]).multiplyScalar(power);
      earth.update({ time: t, sun: SUN, size: Math.min(radius / 60, 0.75) });

      uSize.value = lerp(20, 32, seg(p, 0.70, 1) ** 0.8);
      uHot.value = smooth(seg(p, 0.78, 0.90)); uGlow.value = smooth(seg(p, 0.70, 0.80)) * lerp(0.15, 0.27, uHot.value); uPuff.value = 1 - 0.6 * uHot.value;
      nebula.enabled = nebula.mesh.visible = uGlow.value > 0;
      anchors[0].show = smooth(seg(phase, 105 * DEG, 125 * DEG)) * (1 - smooth(seg(p, 0.70, 0.75))); // out of the picture while we look at the day side
      anchors[2].show = smooth(seg(p, 0.82, 0.88)); edge = Math.min(radius, 9) * 0.72;
      anchors[1].show = 1 - smooth(seg(p, 0.43, 0.46)); anchors[3].show = smooth(seg(p, 0.47, 0.50)) * (1 - smooth(seg(p, 0.66, 0.70))); // the giant rises on the right: the name of the Earth goes on top
      sky.userData.uniforms.uGain.value = lerp(0.7, 0.35, giant); sky.userData.uniforms.uMilky.value = lerp(0.4, 0.1, giant);
    },
    anchors() { // the names of the Earth and of the young giant sit on their edges
      right.setFromMatrixColumn(camera.matrixWorld, 0); above.setFromMatrixColumn(camera.matrixWorld, 1);
      anchors[1].at.copy(right).add(above).multiplyScalar(0.72); anchors[3].at.copy(above);
      anchors[0].at.copy(SUN).addScaledVector(right, edge).addScaledVector(above, edge);
      return anchors;
    },
    /** Resolves when every map is on the graphics card. */
    loaded: () => earth.load(),
  };
  return api;
}

/** Smooth curve through points that never overshoots (Fritsch and Carlson). */
function monotone(x, y) {
  const n = x.length, s = [], m = [];
  for (let i = 0; i < n - 1; i++) s.push((y[i + 1] - y[i]) / (x[i + 1] - x[i]));
  for (let i = 0; i < n; i++) m.push(i === 0 || i === n - 1 ? 0 : s[i - 1] * s[i] <= 0 ? 0 : (2 * s[i - 1] * s[i]) / (s[i - 1] + s[i]));
  return (p) => {
    let i = 0;
    while (i < n - 2 && p > x[i + 1]) i++;
    const h = x[i + 1] - x[i], t = Math.min(1, Math.max(0, (p - x[i]) / h)), t2 = t * t, t3 = t2 * t;
    return y[i] * (2 * t3 - 3 * t2 + 1) + m[i] * h * (t3 - 2 * t2 + t) + y[i + 1] * (3 * t2 - 2 * t3) + m[i + 1] * h * (t3 - t2);
  };
}
