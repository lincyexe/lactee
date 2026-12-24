import * as THREE from 'three';
import { COMMON, COLOR, STAR } from './glsl.js';
import { loadStars } from './assets.js';

/** Equatorial J2000 (x: RA 0h, z: north pole) to the scene frame: y up = north of the ecliptic. */
export const EQUATORIAL_TO_SCENE = (() => {
  const e = 23.43929 * (Math.PI / 180), c = Math.cos(e), s = Math.sin(e);
  // ecliptic: X = x, Y = c y + s z, Z = -s y + c z ; scene: x = X, y = Z, z = -Y
  return new THREE.Matrix4().set(1, 0, 0, 0, 0, -s, c, 0, 0, -c, -s, 0, 0, 0, 0, 1);
})();

/**
 * The real night sky at infinity: catalogue stars seen from the Sun, plus the diffuse Milky Way.
 * Works for every scene that takes place in or near today's Solar System.
 * uniforms: uGain (stars), uMilky (Milky Way), both can be animated.
 */
export async function createSky(ctx, { count = ctx.quality.count(9000), gain = 1, milky = 1, twinkle = 0 } = {}) {
  const group = new THREE.Group();
  const uniforms = { uGain: { value: gain }, uMilky: { value: milky }, uPx: ctx.uPx, uTime: ctx.uTime, uTwinkle: { value: twinkle }, uFrame: { value: new THREE.Matrix3().setFromMatrix4(EQUATORIAL_TO_SCENE) } };
  const [stars, map] = await Promise.all([loadStars(), ctx.nightSky()]);
  const n = Math.min(count, stars.count), dir = new Float32Array(n * 3), data = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = stars.x[i], y = stars.y[i], z = stars.z[i], d = Math.hypot(x, y, z);
    dir.set([x / d, y / d, z / d], i * 3);
    const mag = stars.absMag[i] + 5 * Math.log10(d / 3.26156 / 10);
    data.set([10 ** (-0.4 * (mag - 2.6)), stars.teff[i]], i * 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(dir, 3));
  geometry.setAttribute('data', new THREE.BufferAttribute(data, 2));
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      in vec2 data; uniform float uGain, uPx, uTime, uTwinkle; uniform mat3 uFrame; out vec3 vColor; out float vCore;
      ${COMMON}${COLOR}${STAR}
      void main() {
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * (uFrame * position), 1.0);
        gl_Position = vec4(p.xy, p.w * 0.999999, p.w);
        float f = data.x * uGain * (1.0 + uTwinkle * 0.5 * sin(uTime * (3.0 + fract(position.x * 91.7) * 5.0) + position.y * 400.0));
        gl_PointSize = starSize(f, uPx, vCore);
        vColor = blackbody(data.y, 1.5);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float; in vec3 vColor; in float vCore; out vec4 o; ${STAR}
      void main() { o = vec4(vColor * starShape(gl_PointCoord, vCore), 1.0); }`,
  }));
  points.frustumCulled = false; points.renderOrder = -90;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: { ...uniforms, uMap: { value: map } }, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: /* glsl */ `
      out vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = vec4(p.xy, p.w * 0.999999, p.w); }`,
    fragmentShader: /* glsl */ `
      precision highp float; in vec3 vDir; out vec4 o; uniform sampler2D uMap; uniform mat3 uFrame; uniform float uMilky;
      ${COMMON}
      void main() {
        vec3 d = transpose(uFrame) * normalize(vDir);
        // NASA SVS celestial maps: centre = RA 0h, right ascension grows to the left.
        vec2 uv = vec2(0.5 - atan(d.y, d.x) / TAU, 0.5 + asin(clamp(d.z, -1.0, 1.0)) / PI);
        vec2 dx = dFdx(uv), dy = dFdy(uv); dx.x -= round(dx.x); dy.x -= round(dy.x);
        vec3 c = textureGrad(uMap, uv, dx, dy).rgb;
        o = vec4(c * c * 1.6 * uMilky, 1.0);
      }`,
  }));
  dome.frustumCulled = false; dome.renderOrder = -100;
  group.add(dome, points);
  group.userData.uniforms = uniforms;
  ctx.own(geometry, points.material, dome.geometry, dome.material);
  return group;
}

/** Far-away stars for scenes that are not our own sky (other times, other places). */
export function createBackdrop(ctx, { count = 5000, seed = 7, gain = 1, spread = 1 } = {}) {
  const n = ctx.quality.count(count), dir = new Float32Array(n * 3), data = new Float32Array(n * 2);
  let a = seed * 7919;
  const rnd = () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
  for (let i = 0; i < n; i++) {
    const z = rnd() * 2 - 1, t = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z);
    dir.set([r * Math.cos(t), z, r * Math.sin(t)], i * 3);
    data.set([0.07 * spread * rnd() ** -0.6, 3200 + 9000 * rnd() ** 2.2], i * 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(dir, 3));
  geometry.setAttribute('data', new THREE.BufferAttribute(data, 2));
  const uniforms = { uGain: { value: gain }, uPx: ctx.uPx };
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      in vec2 data; uniform float uGain, uPx; out vec3 vColor; out float vCore; ${COMMON}${COLOR}${STAR}
      void main() {
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = vec4(p.xy, p.w * 0.999999, p.w);
        gl_PointSize = starSize(min(data.x, 6.0) * uGain, uPx, vCore); vColor = blackbody(data.y, 1.4);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float; in vec3 vColor; in float vCore; out vec4 o; ${STAR}
      void main() { o = vec4(vColor * starShape(gl_PointCoord, vCore), 1.0); }`,
  }));
  points.frustumCulled = false; points.renderOrder = -90;
  points.userData.uniforms = uniforms;
  ctx.own(geometry, points.material);
  return points;
}
