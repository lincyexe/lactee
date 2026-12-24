import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
/** Progress of p inside [a, b], clamped to 0..1. */
export const seg = (p, a, b) => clamp((p - a) / (b - a || 1e-6));
export const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
export const smoother = (t) => { t = clamp(t); return t * t * t * (t * (t * 6 - 15) + 10); };
export const easeIn = (t, n = 2) => clamp(t) ** n;
export const easeOut = (t, n = 2) => 1 - (1 - clamp(t)) ** n;
/** Rises over [a, b], holds, falls over [c, d]. */
export const pulse = (p, a, b, c, d) => smooth(seg(p, a, b)) * (1 - smooth(seg(p, c, d)));
/** Frame-rate independent damping towards a target. */
export const damp = (x, target, lambda, dt) => target + (x - target) * Math.exp(-lambda * dt);

/** Seeded random generator, so that a scene looks the same on every visit. */
export function random(seed = 1) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + (hi - lo) * next();
  next.normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(TAU * next());
  return next;
}

/** Colour of a black body, linear sRGB, brightest channel = 1. Same formula as blackbody() in glsl.js. */
export function blackbody(T, saturation = 1.25) {
  const u = (0.860117757 + 1.54118254e-4 * T + 1.28641212e-7 * T * T) / (1 + 8.42420235e-4 * T + 7.08145163e-7 * T * T);
  const v = (0.317398726 + 4.22806245e-5 * T + 4.20481691e-8 * T * T) / (1 - 2.89741816e-5 * T + 1.61456053e-7 * T * T);
  const d = 2 * u - 8 * v + 4, x = (3 * u) / d, y = (2 * v) / d;
  const X = x / y, Z = (1 - x - y) / y;
  let c = [3.2406 * X - 1.5372 - 0.4986 * Z, -0.9689 * X + 1.8758 + 0.0415 * Z, 0.0557 * X - 0.204 + 1.057 * Z];
  c = c.map((k) => Math.max(0, 1 + (k - 1) * saturation));
  const m = Math.max(...c);
  return c.map((k) => k / m);
}

/**
 * Camera path. keys = [{ p, pos: [x,y,z], look: [x,y,z], fov, roll }], p increasing.
 * Positions follow a centripetal Catmull-Rom spline; easing is applied between keys.
 * Returns apply(camera, p, outTarget).
 */
export function cameraPath(keys, { ease = smooth } = {}) {
  const v = (a) => new THREE.Vector3(...a);
  const pos = keys.map((k) => v(k.pos)), look = keys.map((k) => v(k.look ?? [0, 0, 0]));
  const curve = (pts) => (pts.length > 2 ? new THREE.CatmullRomCurve3(pts, false, 'centripetal') : null);
  const cp = curve(pos), cl = look.some((l) => l.distanceTo(look[0]) > 1e-6) ? curve(look) : null;
  const n = keys.length - 1, up = new THREE.Vector3(), tmp = new THREE.Vector3();
  return (camera, p, target) => {
    let i = 0;
    while (i < n - 1 && p > keys[i + 1].p) i++;
    const a = keys[i], b = keys[Math.min(i + 1, n)];
    const t = n ? ease(seg(p, a.p, b.p)) : 0;
    const u = n ? (i + t) / n : 0;
    if (cp) cp.getPoint(u, camera.position); else camera.position.lerpVectors(pos[i], pos[Math.min(i + 1, n)], t);
    if (cl) cl.getPoint(u, tmp); else tmp.lerpVectors(look[i], look[Math.min(i + 1, n)], t);
    const roll = lerp(a.roll ?? 0, b.roll ?? 0, t);
    camera.up.set(Math.sin(roll), Math.cos(roll), 0);
    camera.lookAt(tmp);
    camera.userData.fov = lerp(a.fov ?? 40, b.fov ?? a.fov ?? 40, t);
    if (target) target.copy(tmp);
    return up;
  };
}
