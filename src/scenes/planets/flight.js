// The route of the tour. Every number is relative to the planet it belongs to, so that light and framing are chosen, not suffered.
import * as THREE from 'three';
import { DEG, clamp, lerp, seg, smoother } from '../../engine/math.js';

export const STOPS = ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
const REST = 0.28; // the camera almost rests at +-REST around the middle of a stop, in stop lengths

/**
 * r: radius. d: distance to the Sun. bend: direction of this world seen from the previous one, in degrees from straight outwards;
 *    chosen so that the next world shows up beside the one we are leaving, and the camera never crosses an empty sky.
 * lean: direction in which the north pole leans, from the Sun's direction.
 * face: longitude of the map turned towards us at the middle of the stop.
 * milky: exposure of the Milky Way behind.
 * keys: q (-0.5..0.5 in the stop), phase (0 = Sun behind us, 180 = Sun in front), el (height above the ecliptic), dist (radii).
 */
export const PLAN = {
  sun: { milky: 0.30, r: 1, d: 0, bend: 0, keys: [
    { q: -0.5, phase: 54, el: 9, dist: 2.75, fov: 40 }, { q: -0.1, phase: 48, el: 7, dist: 3.1, fov: 40 }, { q: REST, phase: 42, el: 5, dist: 3.7, fov: 40 }] },
  mercury: { milky: 0.90, r: 0.5, d: 60, bend: 0, lean: 0, face: 20, keys: [
    { q: -REST, phase: 112, el: 6, dist: 3.9, fov: 40 }, { q: 0, phase: 97, el: 9, dist: 3.35, fov: 40 }, { q: REST, phase: 84, el: 14, dist: 2.9, fov: 40 }] },
  venus: { milky: 0.50, r: 0.95, d: 110, bend: -46, lean: 40, face: 0, keys: [
    { q: -REST, phase: 74, el: -4, dist: 4.1, fov: 40 }, { q: 0, phase: 56, el: 2, dist: 3.7, fov: 40 }, { q: REST, phase: 42, el: 8, dist: 3.8, fov: 40 }] },
  earth: { milky: 0.70, r: 1, d: 170, bend: 2, lean: 60, face: 48, keys: [
    { q: -REST, phase: 142, el: 6, dist: 3.5, fov: 40 }, { q: 0, phase: 100, el: 12, dist: 3.4, fov: 40 }, { q: REST, phase: 70, el: 20, dist: 3.6, fov: 40 }] },
  mars: { milky: 0.60, r: 0.6, d: 240, bend: -32, lean: 120, face: -76, keys: [
    { q: -REST, phase: 66, el: 12, dist: 4.0, fov: 38 }, { q: 0, phase: 54, el: 7, dist: 3.4, fov: 38 }, { q: REST, phase: 62, el: 2, dist: 2.6, fov: 40 }] },
  jupiter: { milky: 0.50, r: 3.6, d: 330, bend: -36, lean: 90, face: -48, keys: [
    { q: -REST, phase: 52, el: 4, dist: 3.4, fov: 42 }, { q: 0, phase: 40, el: -6, dist: 2.4, fov: 42 }, { q: REST, phase: 30, el: -12, dist: 2.1, fov: 42 }] },
  saturn: { milky: 0.70, r: 3.1, d: 430, bend: 10, lean: 22, face: 0, keys: [
    { q: -REST, phase: 58, el: 21, dist: 6.4, fov: 44 }, { q: 0, phase: 70, el: 17, dist: 5.7, fov: 44 }, { q: 0.19, phase: 96, el: 11, dist: 4.7, fov: 46 }] },
  uranus: { milky: 0.60, r: 1.7, d: 530, bend: -2, lean: -36, face: 0, keys: [
    { q: -0.24, phase: 58, el: 14, dist: 5.6, fov: 40 }, { q: 0, phase: 48, el: 8, dist: 5.0, fov: 40 }, { q: REST, phase: 62, el: 2, dist: 4.6, fov: 40 }] },
  neptune: { milky: 0.35, r: 1.65, d: 640, bend: -24, lean: 200, face: 196, keys: [
    { q: -REST, phase: 62, el: -6, dist: 3.9, fov: 40 }, { q: 0, phase: 84, el: -8, dist: 4.3, fov: 42 }, { q: REST, phase: 112, el: -9, dist: 5.6, fov: 46 }, { q: 0.5, phase: 155, el: -8, dist: 6.0, fov: 50 }] },
};

const UP = new THREE.Vector3(0, 1, 0);
const PLACES = {};
let angle = 205 * DEG, before = 0; // starting angle: puts Taurus and Orion behind most planets, away from the bright heart of the Milky Way
for (const id of STOPS) {
  const { d, bend } = PLAN[id], b = bend * DEG, step = -before * Math.cos(b) + Math.sqrt(d * d - (before * Math.sin(b)) ** 2);
  if (before) angle += Math.atan2(step * Math.sin(b), before + step * Math.cos(b));
  PLACES[id] = new THREE.Vector3(Math.cos(angle) * d, 0, -Math.sin(angle) * d); before = d;
}
export const place = (id) => PLACES[id].clone();

/** Axes of a stop: s towards the Sun, e sideways (the way we travel), y up. */
function frameOf(id) {
  const at = place(id), s = id === 'sun' ? place('mercury').negate().normalize() : at.clone().negate().normalize();
  return { at, s, e: new THREE.Vector3().crossVectors(s, UP).normalize() };
}

function pose(id, k) {
  const { at, s, e } = frameOf(id), r = PLAN[id].r, a = k.phase * DEG, h = k.el * DEG;
  const out = s.clone().multiplyScalar(Math.cos(a) * Math.cos(h)).addScaledVector(e, Math.sin(a) * Math.cos(h)).addScaledVector(UP, Math.sin(h));
  return { q: k.q, pos: out.multiplyScalar(k.dist * r).add(at), look: at, fov: k.fov, up: UP };
}

/** Direction from which a planet is seen at the middle of its stop, counted like a rotation around y. */
export function facing(id) { const at = place(id), k = PLAN[id].keys[1], v = pose(id, k).pos.sub(at); return Math.atan2(-v.z, v.x); }

/** Camera of the tour: apply(camera, p, target) -> { stop, q }. extra: more keys for a stop, { q, pos, look, up, fov } in world units. */
export function createFlight(extra = {}) {
  const lines = STOPS.map((id) => {
    const keys = PLAN[id].keys.map((k) => pose(id, k)).concat(extra[id] ?? []);
    return { id, at: place(id), r: PLAN[id].r, keys };
  });
  const m = new THREE.Matrix4(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const aim = (q, from, look, up) => q.setFromRotationMatrix(m.lookAt(from, look, up));
  const bezier = (out, p0, p1, p2, p3, u) => { const v = 1 - u; return out.set(0, 0, 0).addScaledVector(p0, v * v * v).addScaledVector(p1, 3 * v * v * u).addScaledVector(p2, 3 * v * u * u).addScaledVector(p3, u * u * u); };
  // From one stop to the next: leave along the current heading, arrive along the next one.
  const legs = lines.slice(0, -1).map((from, i) => {
    const to = lines[i + 1], p0 = from.keys.at(-1).pos, p3 = to.keys[0].pos, span = p0.distanceTo(p3);
    const ahead = p3.clone().sub(p0).normalize(), aside = p0.clone().sub(from.at).normalize();
    const p1 = p0.clone().addScaledVector(ahead, span * 0.25).addScaledVector(aside.addScaledVector(ahead, -aside.dot(ahead)), span * 0.10), p2 = p3.clone().addScaledVector(p3.clone().sub(to.at).normalize(), span * 0.12);
    return { p0, p1, p2, p3, k: 0.5 * Math.log((span / (from.r + to.r)) * 5) };
  });
  const curves = lines.map((l) => new THREE.CatmullRomCurve3(l.keys.map((k) => k.pos), false, 'centripetal'));

  return (camera, p, target) => {
    const x = clamp(p, 0, 1) * STOPS.length, i = Math.min(Math.floor(x), STOPS.length - 1), q = x - i - 0.5, line = lines[i], { keys } = line;
    const first = keys[0], last = keys.at(-1);
    let fov, focus;
    if ((q < first.q && i > 0) || (q > last.q && i < STOPS.length - 1)) {
      const j = q < first.q ? i - 1 : i, leg = legs[j], from = lines[j].keys.at(-1), to = lines[j + 1].keys[0];
      const t = (x - (j + 0.5 + from.q)) / (1 + to.q - from.q), s = smoother(t);
      // Speed follows the distance to the nearest world: slow near a planet, fast in the void.
      const u = 0.5 + (0.5 * Math.tanh(leg.k * (2 * s - 1))) / Math.tanh(leg.k);
      bezier(camera.position, leg.p0, leg.p1, leg.p2, leg.p3, u);
      aim(qa, camera.position, from.look, from.up); aim(qb, camera.position, to.look, to.up);
      camera.quaternion.slerpQuaternions(qa, qb, smoother(seg(t, 0.03, 0.46)));
      fov = lerp(from.fov, to.fov, s);
      focus = Math.min(camera.position.distanceTo(lines[j].at), camera.position.distanceTo(lines[j + 1].at));
    } else {
      let k = 0;
      while (k < keys.length - 2 && q > keys[k + 1].q) k++;
      const A = keys[k], B = keys[k + 1], t = seg(q, A.q, B.q), n = keys.length - 1;
      // Mostly even speed: the shot keeps breathing while the text is read.
      const w = k === 0 && i > 0 ? t * t * (2 - t) : k === n - 1 ? t + t * t - t * t * t : t;
      curves[i].getPoint((k + w) / n, camera.position);
      aim(qa, camera.position, A.look, A.up); aim(qb, camera.position, B.look, B.up);
      camera.quaternion.slerpQuaternions(qa, qb, w);
      fov = lerp(A.fov, B.fov, w);
      focus = a.copy(A.look).lerp(b.copy(B.look), w).distanceTo(camera.position);
    }
    camera.userData.fov = fov;
    target.set(0, 0, -focus).applyQuaternion(camera.quaternion).add(camera.position);
    return { stop: i, q };
  };
}
