import * as THREE from 'three';
import { STAR } from '../../engine/glsl.js';

/** One star too far away to show a disc, drawn like all the stars of the site. flux: 1 = a clearly visible star, 0 = off. */
export function createGlare(ctx, tint = [1, 0.96, 0.9]) {
  const flux = { value: 0 }, color = new THREE.Vector3(...tint);
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: { uPx: ctx.uPx, uFlux: flux, uColor: { value: color } }, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uPx, uFlux; out float vCore; ${STAR} void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = starSize(uFlux, uPx, vCore); }`,
    fragmentShader: `precision highp float; uniform vec3 uColor; in float vCore; out vec4 o; ${STAR} void main() { o = vec4(uColor * starShape(gl_PointCoord, vCore), 1.0); }`,
  }));
  points.frustumCulled = false; ctx.own(geometry, points.material);
  return { points, flux, color };
}
