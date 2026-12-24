// The young Sun:
// - p 0.30..0.72: crisp small golden-white protostar (~4,500 K) behind the volume so foreground dust silhouettes cleanly.
// - p 0.72..1.00: too bright to have a hard circular edge — blazing HDR STAR glare (like shared/planet/glare.js)
//                 plus a compact, photographic golden-white optical corona halo (never washing out the whole sky!).

import * as THREE from 'three';
import { COMMON, COLOR, STAR } from '../../engine/glsl.js';

export function createYoungSun(ctx) {
  const uniforms = {
    uNoise: { value: ctx.noise },
    uTime: ctx.uTime,
    uTeff: { value: 4500 },
    uPower: { value: 0 },
  };

  // 1. Solid photosphere (used cleanly during p 0.30..0.72; fades out smoothly into optical glare during p > 0.72).
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    depthTest: true,
    depthWrite: true,
    vertexShader: /* glsl */ `
      out vec3 vNormal;
      out vec3 vLocal;
      out vec3 vWorld;
      void main() {
        vLocal = normalize(position);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      precision highp sampler3D;
      in vec3 vNormal;
      in vec3 vLocal;
      in vec3 vWorld;
      out vec4 o;
      uniform sampler3D uNoise;
      uniform float uTime, uTeff, uPower;
      ${COMMON}${COLOR}
      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(cameraPosition - vWorld);
        float mu = max(dot(n, v), 0.02);

        vec3 s = vLocal;
        s.xz = rot(uTime * 0.08) * s.xz;
        vec4 a = texture(uNoise, s * 1.4 + vec3(0.0, uTime * 0.008, 0.0));
        vec4 b = texture(uNoise, s * 4.8 + a.rgb * 0.25);
        float gran = (a.r - 0.5) * 0.14 + (b.g - 0.5) * 0.12 + (b.b - 0.4) * 0.08;
        float spot = 1.0 - 0.22 * smoothstep(0.68, 0.82, a.g * 0.65 + b.r * 0.35);

        float limb = pow(mu, 0.65);
        float T = clamp(uTeff * (1.0 + gran) * spot * mix(0.76, 1.05, limb), 2200.0, 6800.0);
        vec3 col = blackbody(T, 1.25) * (0.40 + 0.60 * limb) * uPower;
        o = vec4(col, 1.0);
      }
    `,
  });

  const geometry = new THREE.SphereGeometry(1, 48, 32);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 0;

  // 2. Optical HDR STAR glare point (same STAR formula as src/shared/planet/glare.js).
  const glareUniforms = {
    uPx: ctx.uPx,
    uFlux: { value: 0 },
    uColor: { value: new THREE.Vector3(1.0, 0.86, 0.58) },
  };
  const glareGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  const glareMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: glareUniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uPx, uFlux;
      out float vCore;
      ${STAR}
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = starSize(uFlux, uPx, vCore);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColor;
      in float vCore;
      out vec4 o;
      ${STAR}
      void main() { o = vec4(uColor * starShape(gl_PointCoord, vCore), 1.0); }
    `,
  });
  const glare = new THREE.Points(glareGeo, glareMat);
  glare.frustumCulled = false;
  glare.renderOrder = 5;

  // 3. Compact photographic optical PSF halo (blazing white-gold core fading cleanly into dark space, never full-screen wash!).
  const coronaUniforms = {
    uGain: { value: 0 },
    uSize: { value: 0.95 },
    uColor: { value: new THREE.Vector3(1.0, 0.72, 0.34) },
  };
  const coronaGeo = new THREE.PlaneGeometry(2, 2);
  const coronaMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: coronaUniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uSize;
      out vec2 vUv;
      void main() {
        vUv = position.xy;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 world = (right * position.x + up * position.y) * uSize;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec2 vUv;
      out vec4 o;
      uniform float uGain;
      uniform vec3 uColor;
      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;
        // Tight blazing core + crisp exponential dust corona, fading completely well before r = 1!
        float edge = smoothstep(1.0, 0.35, r);
        float core = exp(-r * r * 140.0) * 14.0;
        float inner = exp(-r * 16.0) * 2.4;
        float halo = exp(-r * 6.5) * 0.28;
        float dustStreak = exp(-abs(vUv.y) * 18.0) * exp(-abs(vUv.x) * 4.5) * 0.32;
        vec3 c = mix(uColor, vec3(1.0, 0.96, 0.88), smoothstep(0.16, 0.02, r));
        o = vec4(c * (core + inner + halo + dustStreak) * edge * uGain, 1.0);
      }
    `,
  });
  const corona = new THREE.Mesh(coronaGeo, coronaMat);
  corona.frustumCulled = false;
  corona.renderOrder = 5;

  ctx.own(geometry, material, glareGeo, glareMat, coronaGeo, coronaMat);

  return { mesh, glare, corona, uniforms, glareUniforms, coronaUniforms };
}
