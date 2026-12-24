import * as THREE from 'three';
import { clamp, lerp, seg, smooth, smoother } from '../../engine/math.js';
import { createStar } from '../../shared/star.js';
import { createBlackHole, createRemnants } from './remnants.js';

const MASSES = [0.2, 1, 10, 30], BIRTH = 0.15, DEATH = 0.7;

// Milestones of each life: [p, radius, temperature (K), giant, activity, brightness]. Order of sizes is real, scale is not.
const LIVES = {
  0.2: [[0, 0.24, 2700, 0.35, 1, 2.0], [BIRTH, 0.52, 3150, 0, 1, 1.35], [1, 0.52, 3200, 0, 0.9, 1.45]],
  1: [[0, 0.32, 3300, 0.4, 1, 2.2], [BIRTH, 0.98, 5500, 0, 0.8, 1.4], [0.43, 1.02, 5772, 0, 0.55, 1.5], [0.50, 1.35, 4900, 0.25, 0.3, 1.45], [0.60, 2.65, 3500, 0.85, 0, 1.35], [0.69, 2.85, 3300, 1, 0, 1.35], [0.715, 1.1, 5200, 0.8, 0, 3], [0.76, 0.12, 30000, 0, 0, 14], [0.82, 0.035, 90000, 0, 0, 45], [1, 0.035, 80000, 0, 0, 38]],
  10: [[0, 0.42, 3600, 0.4, 0.6, 2.4], [0.10, 1.05, 4600, 0.3, 0.3, 5.0], [0.17, 1.35, 23000, 0, 0, 1.6], [0.42, 1.45, 25000, 0, 0, 1.7], [0.465, 1.9, 9000, 0.25, 0, 2.1], [0.50, 2.6, 4800, 0.75, 0, 1.45], [0.56, 3.3, 3600, 1, 0, 1.4], [DEATH, 3.45, 3450, 1, 0, 1.45], [1, 3.45, 3450, 1, 0, 1.45]],
  30: [[0, 0.5, 3800, 0.4, 0.4, 2.4], [0.10, 1.3, 5000, 0.3, 0.2, 5.0], [0.17, 1.75, 33000, 0, 0, 1.9], [0.40, 1.95, 37000, 0, 0, 2.0], [0.47, 2.4, 14000, 0.2, 0, 2.2], [0.52, 3.0, 6000, 0.6, 0, 2.1], [0.60, 3.75, 4000, 1, 0, 1.5], [DEATH, 3.9, 3800, 1, 0, 1.55], [1, 3.9, 3800, 1, 0, 1.55]],
};
// The words change with the picture: the cloud is gone, and a heavy star already blue, a little before BIRTH.
const PHASES = {
  0.2: [[0.14, 'protostar'], [1.01, 'main']],
  1: [[0.14, 'protostar'], [0.47, 'main'], [DEATH, 'giant'], [0.86, 'remnant'], [1.01, 'dwarf']],
  10: [[0.125, 'protostar'], [0.47, 'main'], [DEATH, 'supergiant'], [0.80, 'supernova'], [1.01, 'remnant']],
  30: [[0.125, 'protostar'], [0.45, 'main'], [DEATH, 'supergiant'], [0.80, 'supernova'], [1.01, 'remnant']],
};
// Distance of the camera. The same for the last three until they die, so that sizes can be compared; the red dwarf is seen from closer.
const EYES = [[0, 9.0], [BIRTH, 5.6], [0.42, 5.0], [0.6, 10.4]];
const DISTANCE = { 0.2: [[0, 7.5], [BIRTH, 4.0], [1, 3.0]], 1: [...EYES, [DEATH, 11.0], [1, 10.0]], 10: [...EYES, [DEATH, 14.0], [0.84, 14.5], [1, 7.6]] };
DISTANCE[30] = DISTANCE[10];

const along = (keys, p) => {
  let i = 0;
  while (i < keys.length - 2 && p > keys[i + 1][0]) i++;
  return [keys[i], keys[i + 1], smooth(seg(p, keys[i][0], keys[i + 1][0]))];
};

/** Everything that describes a star of a given mass at the moment p. */
function moment(mass, p) {
  const [a, b, t] = along(LIVES[mass], p), x = seg(p, DEATH, 1), heavy = mass >= 10;
  const [c, d, u] = along(DISTANCE[mass], p);
  const s = {
    distance: lerp(c[1], d[1], u), radius: Math.exp(lerp(Math.log(a[1]), Math.log(b[1]), t)), teff: Math.exp(lerp(Math.log(a[2]), Math.log(b[2]), t)), giant: lerp(a[3], b[3], t),
    activity: lerp(a[4], b[4], t), gain: lerp(a[5], b[5], t), fade: 1, bloom: 0.55, corona: 1 - 0.3 * lerp(a[3], b[3], t),
    cocoon: 1, supernova: 0, planetary: 0, pulsar: 0, hole: 0,
  };
  if (heavy && p > DEATH - 0.004) {
    // The shock reaches the surface: the whole star turns blinding, then the fireball thins out and lets the debris appear.
    const burst = smooth(seg(p, DEATH - 0.004, DEATH + 0.008)), cool = seg(p, DEATH + 0.008, DEATH + 0.075);
    s.teff = lerp(s.teff, lerp(26000, 4300, smooth(cool * 2.2)), burst);
    s.gain = lerp(s.gain, 26 * (1 - cool) ** 1.5 + 4, burst); s.corona = lerp(s.corona, 0.9, burst);
    s.radius *= 1 + 0.10 * burst - 0.22 * cool; s.giant = lerp(1, 0.4, burst);
    s.fade = 1 - smoother(seg(p, DEATH + 0.010, DEATH + 0.042));
    s.bloom = 0.55 + 0.55 * burst * (1 - cool);
    s.supernova = smooth(seg(p, DEATH + 0.012, DEATH + 0.032));
    if (mass === 10) s.pulsar = smooth(seg(x, 0.35, 0.7)); else s.hole = smooth(seg(x, 0.30, 0.55));
  }
  if (p < BIRTH) s.gain *= 1 + 7 * smooth(seg(p, BIRTH, 0.07)); // the young star has to shine through its cocoon
  if (mass === 1) s.planetary = smooth(seg(p, 0.69, 0.74));
  return s;
}

/** One star from birth to death. */
export async function createLife(ctx) {
  const group = new THREE.Group(), star = createStar(ctx, { seed: 5 }), clouds = await createRemnants(ctx), hole = createBlackHole(ctx);
  const sky = ctx.backdrop({ count: 6000, gain: 0.7, seed: 11 });
  // The neutron star: far too small to be seen as a disc, a point of blue-white light.
  const ember = createStar(ctx, { radius: 0.016, teff: 60000, activity: 0, corona: 0, gain: 60 });
  ember.group.children.forEach((m) => { m.renderOrder += 11; });
  group.add(sky, star.group, clouds.cocoon.mesh, clouds.planetary.mesh, clouds.supernova.mesh, hole.mesh, ember.group);

  const weights = new Map(MASSES.map((m) => [m, m === 10 ? 1 : 0]));
  let mass = 10, from = new Map(weights), k = 1, last = 0;
  const look = { exposure: 1, bloom: 0.55, spread: 0.72, vignette: 0.3, saturation: 1.05 };

  return {
    group, look,
    volumes: [clouds.cocoon, clouds.planetary, clouds.supernova],
    /** Changes the mass; the picture slides from one star to the other in about a second. */
    setMass(m) {
      if (!LIVES[m]) return;
      from = new Map(weights); mass = m; k = 0;
    },
    lifeInfo: () => ({ mass, phase: PHASES[mass].find(([end]) => last < end)[1] }),
    update({ p, time, dt, cut }, camera, target) {
      last = p; k = cut ? 1 : clamp(k + dt / 1.1);
      const e = smooth(k), s = {};
      for (const m of MASSES) {
        const w = lerp(from.get(m), m === mass ? 1 : 0, e); weights.set(m, w);
        if (w <= 0) continue;
        const o = moment(m, p);
        for (const key in o) s[key] = (s[key] ?? 0) + w * (key === 'radius' || key === 'teff' ? Math.log(o[key]) : o[key]);
      }
      s.radius = Math.exp(s.radius); s.teff = Math.exp(s.teff);
      const x = seg(p, DEATH, 1), age = p / BIRTH;
      star.set(s); star.update({ time, camera });
      clouds.cocoon.show(p < BIRTH * 1.05 ? 1 : 0, 4.6, clamp(age), s.radius * 0.99);
      clouds.supernova.show(s.supernova, 4.1 + 1.8 * (1 - (1 - x) ** 1.8), x);
      clouds.supernova.u.uPulsar.value = s.pulsar;
      clouds.planetary.show(s.planetary, 2.3 + 2.6 * (1 - (1 - x) ** 2), x);
      hole.show(s.hole, 0.13, time);
      ember.set({ fade: s.pulsar }); ember.update({ time });
      look.bloom = s.bloom;

      const d = s.distance, turn = -0.35 + 0.8 * p, up = 0.10 + 0.10 * Math.sin(p * 3);
      camera.position.set(Math.sin(turn) * Math.cos(up) * d, Math.sin(up) * d, Math.cos(turn) * Math.cos(up) * d);
      camera.up.set(0, 1, 0); target.set(0, 0, 0); camera.lookAt(target); camera.userData.fov = 40;
    },
    anchors: () => [{ id: 'star', at: new THREE.Vector3(), show: 1 }],
  };
}
