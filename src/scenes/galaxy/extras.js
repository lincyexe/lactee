// Small things around the Galaxy: far galaxies in the background, the Sun and its orbit.
import * as THREE from 'three';
import { TAU, blackbody, random } from '../../engine/math.js';
import { STAR } from '../../engine/glsl.js';
import { SUN_RADIUS } from './arms.js';

const add = { glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending };

/** Other galaxies, far behind: tiny tilted discs and fuzzy ellipticals, never sharp points. */
export function createFarGalaxies(ctx, uGain) {
  const n = 900, rnd = random(41), dir = new Float32Array(n * 3), shape = new Float32Array(n * 4), color = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const y = rnd() * 2 - 1, a = rnd() * TAU, r = Math.sqrt(1 - y * y), spiral = rnd() < 0.65;
    dir.set([r * Math.cos(a), y, r * Math.sin(a)], i * 3);
    shape.set([Math.min(4.5 * (1 - rnd()) ** -0.55, 30), spiral ? 0.16 + 0.84 * rnd() : 0.6 + 0.4 * rnd(), rnd() * TAU, spiral ? 1 : 0], i * 4);
    const light = 0.1 + 0.45 * rnd() ** 2;
    color.set(blackbody(spiral ? 4600 + 4200 * rnd() : 3700 + 900 * rnd(), 1.2).map((c) => c * light), i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(dir, 3));
  geometry.setAttribute('shape', new THREE.BufferAttribute(shape, 4));
  geometry.setAttribute('tint', new THREE.BufferAttribute(color, 3));
  const material = new THREE.ShaderMaterial({
    ...add, uniforms: { uPx: ctx.uPx, uGain },
    vertexShader: /* glsl */ `
      in vec4 shape; in vec3 tint; uniform float uPx, uGain; out vec3 vTint; out vec4 vShape;
      void main() {
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = vec4(p.xy, p.w * 0.999999, p.w);
        gl_PointSize = shape.x * uPx; vTint = tint * uGain; vShape = shape;
      }`,
    fragmentShader: /* glsl */ `
      precision highp float; in vec3 vTint; in vec4 vShape; out vec4 o;
      void main() {
        vec2 q = (gl_PointCoord - 0.5) * 2.0; float edge = max(1.0 - dot(q, q), 0.0), c = cos(vShape.z), s = sin(vShape.z);
        q = vec2(q.x * c - q.y * s, q.x * s + q.y * c); q.y /= vShape.y; float r = length(q);
        float arms = 1.0 + vShape.w * 0.55 * smoothstep(0.1, 0.3, r) * sin(2.0 * atan(q.y, q.x) - 7.0 * log(r + 0.05));
        o = vec4(vTint * (2.2 * exp(-r * 11.0) + 0.7 * exp(-r * 3.6) * arms) * edge, 1.0);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false; points.renderOrder = -80;
  ctx.own(geometry, material);
  return points;
}

/** The path of the Sun around the centre: a ribbon that keeps the same width in pixels, drawn from the Sun onwards. */
export function createOrbit(ctx) {
  const n = 720, along = new Float32Array((n + 1) * 6), index = [];
  for (let i = 0; i <= n; i++) {
    along.set([i / n, -1, 0, i / n, 1, 0], i * 6);
    if (i < n) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(along, 3));
  geometry.setIndex(index);
  const uniforms = { uDrawn: { value: 0 }, uShow: { value: 0 }, uPx: ctx.uPx, uSize: { value: new THREE.Vector2(1, 1) } };
  const material = new THREE.ShaderMaterial({
    ...add, side: THREE.DoubleSide, uniforms,
    vertexShader: /* glsl */ `
      uniform float uPx; uniform vec2 uSize; out float vAlong, vSide;
      vec4 at(float k) { float a = k * ${TAU.toFixed(7)}; return projectionMatrix * viewMatrix * vec4(${SUN_RADIUS.toFixed(1)} * vec3(-sin(a), 0.0, cos(a)), 1.0); }
      void main() {
        vec4 p = at(position.x), q = at(position.x + 0.001); vec2 d = (q.xy / q.w - p.xy / p.w) * uSize;
        vec2 side = normalize(vec2(-d.y, d.x) + 1e-6) * position.y * 2.5 * uPx;
        gl_Position = min(p.w, q.w) < 0.1 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p.xy + side * 2.0 / uSize * p.w, 0.0, p.w);
        vAlong = position.x; vSide = position.y * 2.5;
      }`,
    fragmentShader: /* glsl */ `
      precision highp float; in float vAlong, vSide; out vec4 o; uniform float uDrawn, uShow;
      void main() {
        if (vAlong > uDrawn) discard;
        float line = 1.0 - smoothstep(0.35, 1.35, abs(vSide)), head = exp(-(uDrawn - vAlong) * 45.0) * step(uDrawn, 0.9999);
        o = vec4(vec3(1.0, 0.86, 0.62) * line * uShow * (0.62 + 2.2 * head), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; mesh.renderOrder = 5;
  mesh.userData.uniforms = uniforms;
  ctx.own(geometry, material);
  return mesh;
}

/** The Sun, a star like the others, only lit when we point at it. */
export function createSun(ctx, uShow) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, SUN_RADIUS]), 3));
  const material = new THREE.ShaderMaterial({
    ...add, uniforms: { uShow, uPx: ctx.uPx },
    vertexShader: `uniform float uShow, uPx; out float vCore; ${STAR} void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = starSize(2.6 * uShow, uPx, vCore); }`,
    fragmentShader: `precision highp float; in float vCore; out vec4 o; ${STAR} void main() { o = vec4(vec3(1.0, 0.86, 0.6) * starShape(gl_PointCoord, vCore), 1.0); }`,
  });
  const point = new THREE.Points(geometry, material);
  point.frustumCulled = false; point.renderOrder = 6;
  ctx.own(geometry, material);
  return point;
}
