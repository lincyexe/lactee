// The whole Solar System, free to explore: every planet at its real place for any date.
// Driven by src/explore/explorer.js, not by the scroll.
//
// Two scales, with a continuous change from one to the other (state.truth, 0 to 1):
//   0: distances follow the square root of the real ones and planets are enlarged, so that everything fits on a screen;
//   1: true proportions. Planets become invisible specks, only their light remains.
// The point we look at is always the origin of the 3D world, so that a planet 1/10,000 unit wide stays sharp.
import * as THREE from 'three';
import { DEG, TAU, clamp, damp, lerp, seg, smooth, smoother } from '../../engine/math.js';
import { createPlanet } from '../../shared/planet.js';
import { createGlare } from '../../shared/planet/glare.js';
import { createStar } from '../../shared/star.js';
import { heliocentric } from '../../data/orbits.js';

const AU = 149597870.7, DAY = 864e5, J2000 = Date.UTC(2000, 0, 1, 12);
const EDGE = 54.8, NEPTUNE = 30.07; // Neptune stays at the same distance in both scales
const ORDER = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];

// Equatorial radius (km), year (days), north pole of the spin (right ascension and declination, IAU), usual viewing distance (radii).
const PLANETS = {
  mercury: { km: 2440, year: 87.969, pole: [281.01, 61.41], view: 4.6 }, venus: { km: 6052, year: 224.701, pole: [92.76, -67.16], view: 4.6 },
  earth: { km: 6378, year: 365.256, pole: [0, 90], view: 4.6 }, mars: { km: 3396, year: 686.98, pole: [317.68, 52.89], view: 4.6 },
  jupiter: { km: 71492, year: 4332.59, pole: [268.06, 64.5], view: 5.2 }, saturn: { km: 60268, year: 10759.22, pole: [40.59, 83.54], view: 8.6 },
  uranus: { km: 25559, year: 30688.5, pole: [77.31, 15.18], view: 5.6 }, neptune: { km: 24764, year: 60190, pole: [299.36, 43.46], view: 4.8 },
};
// Radius and distance in radii of the planet, longitude (degrees) at `since` (Julian day) and degrees per day.
const MOONS = {
  moon: { of: 'earth', r: 0.2725, d: 60.3, at: 218.316, since: 2451545, rate: 13.176396 },
  io: { of: 'jupiter', r: 0.0255, d: 5.9, at: 106.077, since: 2443000.5, rate: 203.48895579 }, europa: { of: 'jupiter', r: 0.0218, d: 9.39, at: 175.732, since: 2443000.5, rate: 101.374724735 },
  ganymede: { of: 'jupiter', r: 0.0368, d: 14.97, at: 120.559, since: 2443000.5, rate: 50.317609207 }, callisto: { of: 'jupiter', r: 0.0337, d: 26.33, at: 84.445, since: 2443000.5, rate: 21.571071177 },
  titan: { of: 'saturn', r: 0.0427, d: 20.27, at: 120, since: 2451545, rate: 22.5769768 },
};
const SUN = { km: 695700, shown: 2.7, view: 4.2 };
const HOME = { yaw: -118 * DEG, pitch: 34 * DEG, dist: 118 };
const STEPS = 512; // points per orbit

/** Ecliptic longitude towards which a north pole leans. */
function leanOf([ra, dec]) {
  const e = 23.43929 * DEG, x = Math.cos(dec * DEG) * Math.cos(ra * DEG), y = Math.cos(dec * DEG) * Math.sin(ra * DEG), z = Math.sin(dec * DEG);
  return Math.atan2(Math.cos(e) * y + Math.sin(e) * z, x);
}

export async function create(ctx) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 0.1, 4000), target = new THREE.Vector3(), root = new THREE.Group();
  const sky = await ctx.sky({ gain: 0.8, milky: 0.6 });
  scene.add(sky, root);

  const sun = createStar(ctx, { radius: 1, teff: 5772, activity: 0.55 }), glare = createGlare(ctx);
  sun.group.renderOrder = 1; sun.group.add(glare.points);
  root.add(sun.group);

  const worlds = {}, state = { date: Date.now(), truth: 0, compare: false };
  let truth = 0;
  for (const id of [...ORDER, ...Object.keys(MOONS)]) {
    const w = worlds[id] = createPlanet(ctx, id, { defer: true, size: 1024 });
    w.group.renderOrder = 3; w.at = new THREE.Vector3(); w.r = 1;
    if (PLANETS[id]) {
      w.axis.rotation.y = leanOf(PLANETS[id].pole);
      w.spark = createGlare(ctx, w.uniforms.uMean.value.clone().multiplyScalar(1 / Math.max(...w.uniforms.uMean.value.toArray())).lerp(new THREE.Vector3(1, 1, 1), 0.35).toArray());
      w.spark.points.renderOrder = 4; w.group.add(w.spark.points);
    }
    root.add(w.group);
  }

  // ----- orbits: real ellipses, brighter just behind the planet, so that one sees which way it goes -----
  const t0 = Date.now(), lines = new THREE.Group();
  lines.renderOrder = 2;
  const shared = { uExpo: { value: 0.5 }, uScale: { value: 10 }, uFocus: { value: new THREE.Vector3() }, uClear: { value: 0 }, uView: ctx.uView, uPx: ctx.uPx };
  for (const id of ORDER) {
    const here = [], next = [], info = [], index = [], year = PLANETS[id].year * DAY;
    const points = Array.from({ length: STEPS + 1 }, (_, k) => { const [x, y, z] = heliocentric(id, new Date(t0 + (k / STEPS) * year)); return [x, z, -y]; });
    for (let k = 0; k < STEPS; k++) {
      for (const [a, b, s] of [[points[k], points[k + 1], k / STEPS], [points[k + 1], points[k + 2] ?? points[1], (k + 1) / STEPS]]) for (const side of [-1, 1]) { here.push(...a); next.push(...b); info.push(s, side); }
      const i = k * 4; index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(here, 3)); g.setAttribute('aNext', new THREE.Float32BufferAttribute(next, 3)); g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 2)); g.setIndex(index);
    const uniforms = { ...shared, uHead: { value: 0 }, uGlow: { value: 1 } };
    const m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        in vec3 aNext; in vec2 aInfo; uniform float uExpo, uScale, uHead, uGlow, uClear, uPx; uniform vec3 uFocus; uniform vec2 uView; out float vSide, vGlow;
        vec3 place(vec3 au) { return au * uScale * pow(length(au), uExpo - 1.0) - uFocus; }
        void main() {
          vec3 at = place(position);
          vec4 a = projectionMatrix * viewMatrix * vec4(at, 1.0), b = projectionMatrix * viewMatrix * vec4(place(aNext), 1.0);
          vec2 dir = normalize((b.xy * a.w - a.xy * b.w) * uView + 1e-9), n = vec2(-dir.y, dir.x);
          vSide = aInfo.y; a.xy += n * aInfo.y * 1.5 * uPx / uView * 2.0 * a.w * 0.5; gl_Position = a;
          vGlow = (0.10 + 0.55 * pow(1.0 - fract(uHead - aInfo.x), 5.0)) * uGlow * smoothstep(2.0, 9.0, length(at) / max(uClear, 1e-9));
        }`,
      fragmentShader: 'precision highp float; in float vSide, vGlow; out vec4 o; void main() { o = vec4(vec3(0.96, 0.95, 0.92) * vGlow * (1.0 - vSide * vSide), 1.0); }',
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.userData = { id, uniforms };
    ctx.own(g, m); lines.add(mesh);
  }
  scene.add(lines);

  // ----- places and sizes -----
  const scaleOf = (e) => EDGE / NEPTUNE ** e, trueUnit = scaleOf(1) / AU; // units per km in true proportions
  const grow = (km) => Math.exp(lerp(Math.log(0.44 * Math.sqrt(km / 6378)), Math.log(km * trueUnit), truth));
  const place = (id, date, out) => {
    const [x, y, z] = heliocentric(id, new Date(date)), e = lerp(0.5, 1, truth), k = scaleOf(e) * Math.hypot(x, y, z) ** (e - 1);
    return out.set(x * k, z * k, -y * k);
  };

  // ----- camera: turns around one body; flies to the next -----
  const view = { id: null, yaw: HOME.yaw, pitch: HOME.pitch, dist: HOME.dist, goalYaw: HOME.yaw, goalPitch: HOME.pitch, goalDist: HOME.dist };
  const toSun = new THREE.Vector3(), toEye = new THREE.Vector3(), origin = new THREE.Vector3(), start = new THREE.Vector3(), focus = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), tmp = new THREE.Vector3();
  let flight = null, azimuth = HOME.yaw, elevation = HOME.pitch;
  const body = (id) => (id === null ? { at: origin, r: 0 } : id === 'sun' ? { at: origin, r: sunRadius() } : worlds[id]);
  // Seen from a planet, the Sun gets back the size it has in that planet's sky.
  let near = 0;
  let inSky = 0.00465;
  const sunHome = () => Math.exp(lerp(Math.log(SUN.shown), Math.log(SUN.km * trueUnit), truth));
  const sunRadius = () => Math.exp(lerp(Math.log(sunHome()), Math.log(Math.max(focus.length(), 1e-6) * inSky), near));
  // Earth next to the body we look at, at the same scale. In radii of that body: Earth's radius and place, middle and half width of the pair.
  const pair = (id) => {
    const r = PLANETS.earth.km / (id === 'sun' ? SUN.km : PLANETS[id].km), edge = id === 'saturn' ? 2.3 : 1, x = edge + 0.12 + 1.5 * r;
    return { r, x, mid: (x + r - edge) / 2, half: (x + r + edge) / 2 };
  };
  const comparing = () => state.compare && view.id !== null && view.id !== 'earth' && !flight;
  let beside = 0; // 0 to 1: the camera looks at the middle of the pair
  // Planets are watched from a frame that follows them around the Sun, so that the light on them does not change.
  const base = (id) => (PLANETS[id] ? Math.atan2(worlds[id].at.z, -worlds[id].at.x) : 0);
  const shortest = (a) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  const range = (id) => (id === null ? [14, 210] : [body(id).r * (id === 'saturn' ? 2.6 : 1.5), Math.max(210, body(id).r * 40)]);

  function moons(date, show) {
    const days = date / DAY + 2440587.5;
    for (const [id, m] of Object.entries(MOONS)) {
      const w = worlds[id], p = worlds[m.of], a = (m.at + m.rate * (days - m.since)) * DEG;
      // Squeezed distances: from 3 to 5 planet radii. True ones: up to 60.
      const d = p.r * Math.exp(lerp(Math.log(1.6 + 0.9 * Math.log(m.d)), Math.log(m.d), truth));
      w.group.visible = view.id === m.of && show > 0.01;
      w.uniforms.uFade.value = show;
      w.r = p.r * m.r;
      if (id === 'moon') w.at.set(Math.cos(a), 0.0899 * Math.sin(a - 125 * DEG), -Math.sin(a)); // tilted by 5 degrees
      else w.at.set(Math.cos(a), 0, -Math.sin(a)).applyAxisAngle(tmp.set(0, 0, 1), p.axis.rotation.z).applyAxisAngle(tmp.set(0, 1, 0), p.axis.rotation.y); // in the plane of the equator
      w.at.multiplyScalar(d).add(p.at);
      w.axis.rotation.y = a; // always the same face towards the planet
    }
  }

  const all = ['sun', ...ORDER, ...Object.keys(MOONS)].map((id) => ({ id, at: new THREE.Vector3(), show: 0 }));
  let last = state.date, hurry = 0;

  const api = {
    scene, camera, target, shots: ['free'], msaa: false, state, view,
    look: { exposure: 1, bloom: 0.5, spread: 0.7, vignette: 0.22, saturation: 1.04, grain: 0.014 },

    update({ time, dt, reduced, portrait, height, width }) {
      const t = reduced ? 0 : time;
      truth = reduced ? state.truth : Math.abs(state.truth - truth) < 0.0005 ? state.truth : damp(truth, state.truth, 2.2, dt);
      hurry = Math.abs(state.date - last) / DAY / Math.max(dt, 1e-3); last = state.date; // days per second

      for (const id of ORDER) { place(id, state.date, worlds[id].at); worlds[id].r = grow(PLANETS[id].km); }
      moons(state.date, 1 - smooth(seg(hurry, 3, 14))); // too fast to be drawn honestly
      if (PLANETS[view.id]) inSky = 0.00465 / Math.hypot(...heliocentric(view.id, new Date(state.date)));

      // Where we look.
      const now = body(view.id), [closest, farthest] = range(view.id);
      view.goalDist = clamp(view.goalDist, closest, farthest);
      view.yaw = damp(view.yaw, view.goalYaw, reduced ? 1e3 : 9, dt); view.pitch = damp(view.pitch, view.goalPitch, reduced ? 1e3 : 9, dt);
      view.dist = Math.exp(damp(Math.log(view.dist), Math.log(view.goalDist), reduced ? 1e3 : 7, dt));
      let dist = view.dist;
      azimuth = view.yaw + base(view.id); elevation = view.pitch;
      if (flight) {
        flight.t = Math.min(1, flight.t + dt / flight.time);
        const e = smoother(flight.t), from = body(flight.from);
        focus.lerpVectors(start.copy(from.at), now.at, smoother(seg(flight.t, 0, 0.82)));
        const a0 = Math.log(flight.dist), a1 = Math.log(view.dist), gap = Math.log(Math.max(start.distanceTo(now.at) * 0.75, 1e-6));
        dist = Math.exp(lerp(a0, a1, e) + Math.max(0, gap - Math.max(a0, a1)) * Math.sin(Math.PI * flight.t) ** 2);
        azimuth = flight.azimuth + shortest(azimuth - flight.azimuth) * e;
        elevation = lerp(flight.elevation, elevation, e);
        if (flight.t === 1) flight = null;
      } else focus.copy(now.at);
      const guest = comparing(), open = !portrait ? 1 : view.id === null ? 1.25 : 1.5;
      beside = flight ? 0 : damp(beside, guest ? 1 : 0, reduced ? 1e3 : 3.2, dt);
      if (beside > 0.001 && view.id !== null && view.id !== 'earth') {
        // Both have to fit between the words and the list of planets.
        const two = pair(view.id), wide = Math.tan(camera.fov * DEG / 2) * camera.aspect * (portrait ? 0.88 : 0.46), room = (two.half * now.r) / wide / open;
        dist = lerp(dist, Math.max(dist, room), beside);
        focus.add(tmp.set(-Math.sin(azimuth), 0, -Math.cos(azimuth)).multiplyScalar(two.mid * now.r * beside)); // to the right of the screen
      }
      root.position.copy(focus).negate(); lines.position.set(0, 0, 0);
      camera.position.set(Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.sin(azimuth) * Math.cos(elevation)).multiplyScalar(dist * open);
      camera.up.set(0, 1, 0); camera.lookAt(origin); target.set(0, 0, 0);
      camera.near = dist * 0.02; camera.far = 4000; camera.userData.fov = 40;
      camera.updateMatrixWorld();

      const from = flight && PLANETS[flight.from] ? 1 : 0, to = PLANETS[view.id] ? 1 : 0, ahead = flight ? smooth(seg(flight.t, 0.25, 0.8)) : 1;
      near = lerp(flight ? from : to, to, ahead);
      const R = sunRadius(), e = lerp(0.5, 1, truth);
      shared.uExpo.value = e; shared.uScale.value = scaleOf(e); shared.uFocus.value.copy(focus); shared.uClear.value = Math.max(now.r, 1e-7);
      lines.children.forEach(({ userData: { id, uniforms } }) => {
        uniforms.uHead.value = (((state.date - t0) / DAY / PLANETS[id].year) % 1 + 1) % 1;
        uniforms.uGlow.value = damp(uniforms.uGlow.value, view.id === null ? 1 : view.id === id ? 0.9 : 0.4, 4, dt);
      });

      // Bodies. Below about one pixel, a point of light takes over.
      const px = (at, r) => (r / Math.max(tmp.copy(at).sub(focus).distanceTo(camera.position), 1e-9)) * (height / 2) / Math.tan(20 * DEG);
      sun.group.scale.setScalar(R); sun.group.position.set(0, 0, 0);
      sun.set({ corona: lerp(0.55, 1, smooth(seg(px(origin, R), 40, 200))) }); sun.update({ time: t });
      glare.flux.value = 40 * (1 - smooth(seg(px(origin, R), 1, 7)));
      const sunAt = tmp.clone().copy(focus).negate();
      for (const [id, w] of Object.entries(worlds)) {
        const m = MOONS[id];
        w.group.position.copy(w.at); w.group.scale.setScalar(w.r);
        if (id === 'earth' && guest) {
          // Earth visits the planet we look at, at the same scale.
          const two = pair(view.id);
          right.setFromMatrixColumn(camera.matrixWorld, 0);
          w.group.position.copy(now.at).addScaledVector(right, two.x * now.r);
          w.group.scale.setScalar(two.r * now.r);
        }
        if (w.spark) {
          const p = px(w.group.position, w.group.scale.x), lit = 0.5 + 0.5 * toSun.copy(w.at).negate().normalize().dot(toEye.copy(focus).add(camera.position).sub(w.at).normalize());
          w.spark.flux.value = 2.6 * lit * (1 - smooth(seg(p, 0.7, 2.4))); w.axis.visible = p > 0.35;
        }
        const au = m ? 1 : Math.max(0.3, (w.at.length() / shared.uScale.value) ** (1 / e));
        w.update({ time: t, sun: sunAt, size: 0.00465 / au });
      }
      const seen = (id) => tmp.copy(worlds[id].at).sub(focus).clone();
      // No shadow of the Moon on the Earth: with sizes this large it would draw an eclipse every month.
      worlds.jupiter.shadow(0, seen('io'), worlds.io.group.visible ? worlds.io.r : 0); worlds.jupiter.shadow(1, seen('ganymede'), worlds.ganymede.group.visible ? worlds.ganymede.r : 0);
      sharpen(px);
    },

    anchors() {
      right.setFromMatrixColumn(camera.matrixWorld, 0); up.setFromMatrixColumn(camera.matrixWorld, 1);
      const guest = comparing();
      for (const a of all) {
        const w = worlds[a.id], at = w ? w.group.position : origin, r = w ? w.group.scale.x : sunRadius(), m = MOONS[a.id];
        const visitor = guest && a.id === 'earth';
        a.at.copy(at).sub(focus).addScaledVector(right, r * 0.72).addScaledVector(up, r * 0.72);
        a.show = m ? (w.group.visible ? w.uniforms.uFade.value : 0) : visitor ? (r > body(view.id).r * 0.4 ? 0 : 1) : a.id === view.id ? 0 : view.id === null ? 1 : 0.7;
        // Hidden behind the body we look at: no name in the middle of its disc.
        const eye = camera.position.length(), far = tmp.copy(at === origin ? origin : w.group.position).sub(focus).sub(camera.position).length();
        if (a.id !== view.id && view.id !== null && far > eye && tmp.divideScalar(far).dot(toEye.copy(camera.position).divideScalar(-eye)) > Math.cos(Math.asin(Math.min(1, (body(view.id).r * 1.04) / eye)))) a.show = 0;
        if (view.id === null && PLANETS[a.id]) a.show *= 1 - smooth(seg(hurry / PLANETS[a.id].year, 0.35, 0.5)); // turns per second: too fast to be read
        if (flight) a.show *= smooth(seg(flight.t, 0.7, 1));
      }
      // The body we look at comes first, then its moons: when names collide, the first one stays.
      return [...all].sort((a, b) => (MOONS[b.id] ? 1 : 0) - (MOONS[a.id] ? 1 : 0));
    },

    /** Looks at a body, or at the whole system (null). */
    go(id, instant = false) {
      if (id === view.id && !flight) return;
      const from = view.id, was = { azimuth, elevation, dist: Math.max(camera.position.length(), 1e-9) };
      view.id = id;
      if (id === null) Object.assign(view, { goalYaw: HOME.yaw, goalPitch: HOME.pitch, goalDist: HOME.dist });
      else if (id === 'sun') Object.assign(view, { goalYaw: was.azimuth, goalPitch: 12 * DEG, goalDist: sunHome() * SUN.view });
      else {
        const b = base(id), rest = shortest(was.azimuth - b), side = rest < 0 ? -1 : 1;
        Object.assign(view, { goalYaw: side * 52 * DEG, goalPitch: (id === 'saturn' ? 17 : 9) * DEG, goalDist: worlds[id].r * PLANETS[id].view });
      }
      Object.assign(view, { yaw: view.goalYaw, pitch: view.goalPitch, dist: view.goalDist });
      flight = instant ? null : { from, t: 0, time: 2.6 + 0.16 * Math.abs(Math.log(view.goalDist / was.dist)), ...was };
      if (id && worlds[id]) { worlds[id].detail(); Object.keys(MOONS).filter((m) => MOONS[m].of === id).forEach((m) => worlds[m].detail()); }
    },
    get flying() { return !!flight; },
    turn(dx, dy) { view.goalYaw -= dx; view.goalPitch = clamp(view.goalPitch + dy, -85 * DEG, 85 * DEG); },
    zoom(k) { view.goalDist *= k; },
    /** Position (relative to the camera's world) and radius of what can be picked. */
    bodies: () => ['sun', ...ORDER].map((id) => { const w = worlds[id]; return { id, at: (w ? w.group.position.clone() : new THREE.Vector3()).sub(focus), r: w ? w.group.scale.x : sunRadius() }; }),
  };

  // Small maps for everybody first, one at a time. The sharp ones are fetched by go().
  let queue = null;
  function sharpen() {
    queue ??= (async () => { for (const id of ['jupiter', 'saturn', 'earth', 'mars', 'venus', 'neptune', 'uranus', 'mercury', ...Object.keys(MOONS)]) await worlds[id].load().catch((e) => console.error(e)); })();
  }
  return api;
}
