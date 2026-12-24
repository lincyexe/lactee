// The 8 growing worlds in the ALMA disc:
// No mini-Saturn icon rings! Instead, each planet in its dark furrow appears as a crisp bright
// accretion point with a soft golden accretion halo (the wake in the ring is rendered in the volume).
// Planet #4 (`gap` anchor) hands off smoothly to the detailed hero Protoplanet as we dive in (p > 0.70).

import * as THREE from 'three';
import { COMMON, STAR } from '../../engine/glsl.js';
import { GAP_ANCHOR_INDEX, PLANETS, planetAngle } from './config.js';
import { seg, smooth } from '../../engine/math.js';

export function createPlanets(ctx, shared) {
  const group = new THREE.Group();
  const n = PLANETS.length;
  const posArr = new Float32Array(n * 3);
  const fluxArr = new Float32Array(n);
  const colArr = new Float32Array(n * 3);

  PLANETS.forEach((pl, i) => {
    // Warm golden-white accretion glow for giants & inner embryos; slightly cooler pearlescent for outer ice giants.
    const tint = i === GAP_ANCHOR_INDEX
      ? [1.0, 0.86, 0.56]
      : i >= 6
        ? [0.76, 0.86, 1.0]
        : [1.0, 0.78, 0.46];
    colArr.set(tint, i * 3);
  });

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(posArr, 3);
  const fluxAttr = new THREE.BufferAttribute(fluxArr, 1);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('aFlux', fluxAttr);
  geo.setAttribute('aColor', new THREE.BufferAttribute(colArr, 3));

  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uPx: ctx.uPx },
    vertexShader: /* glsl */ `
      in float aFlux;
      in vec3 aColor;
      uniform float uPx;
      out vec3 vColor;
      out float vCore;
      ${STAR}
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aFlux > 0.002 ? starSize(aFlux, uPx, vCore) * 1.15 : 0.0;
        vColor = aColor;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec3 vColor;
      in float vCore;
      out vec4 o;
      ${STAR}
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        if (r > 1.0) discard;
        // Crisp luminous accretion core + soft dusty accretion halo (no icon rings!).
        float core = starShape(gl_PointCoord, vCore);
        float halo = exp(-r * r * 3.4) * vCore * 0.16;
        vec3 col = mix(vColor * vec3(1.0, 0.72, 0.36), vec3(1.0, 0.95, 0.85), smoothstep(0.45, 0.05, r));
        o = vec4(col * (core + halo), 1.0);
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 3;
  group.add(points);
  ctx.own(geo, mat);

  // Also keep a delicate soft warm dust-halo sprite around the featured giant (index 4) during ALMA view.
  const haloGeo = new THREE.PlaneGeometry(2, 2);
  const haloUniforms = { uGain: { value: 0 }, uRadius: { value: 0.24 } };
  const haloMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: haloUniforms,
    vertexShader: /* glsl */ `
      uniform float uRadius;
      out vec2 vUv;
      void main() {
        vUv = position.xy;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 world = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz + (right * position.x + up * position.y) * uRadius;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec2 vUv;
      out vec4 o;
      uniform float uGain;
      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;
        float g = exp(-r * r * 5.2) * pow(1.0 - r, 2.0);
        o = vec4(vec3(1.0, 0.68, 0.30) * g * uGain, 1.0);
      }
    `,
  });
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.frustumCulled = false;
  haloMesh.renderOrder = 2;
  group.add(haloMesh);
  ctx.own(haloGeo, haloMat);

  const items = PLANETS.map((pl) => ({ pl, pos: new THREE.Vector3(), phi: pl.phi0 }));

  function update(p, time, reduced) {
    // Fade the point representation of planet #4 out as the close-up Protoplanet takes over (p > 0.72).
    const insideFade = 1 - smooth(seg(p, 0.70, 0.80));
    const otherFade = 1 - smooth(seg(p, 0.74, 0.86)) * 0.65;

    for (let i = 0; i < n; i++) {
      const it = items[i], pl = it.pl;
      const phi = planetAngle(pl, p, time, reduced);
      it.phi = phi;
      const inc = Math.sin(phi + i * 1.7) * 0.008 * pl.r;
      it.pos.set(Math.cos(phi) * pl.r, inc, Math.sin(phi) * pl.r);
      posArr[i * 3] = it.pos.x;
      posArr[i * 3 + 1] = it.pos.y;
      posArr[i * 3 + 2] = it.pos.z;

      const growth = smooth(seg(p, pl.grow, pl.grow + 0.24));
      // Featured growing planet in the right gap shines clearly; others are delicate glowing specks inside their furrows.
      const baseFlux = i === GAP_ANCHOR_INDEX ? 3.8 : pl.size > 0.05 ? 1.45 : pl.size > 0.03 ? 0.62 : 0.34;
      fluxArr[i] = growth * baseFlux * (i === GAP_ANCHOR_INDEX ? insideFade : otherFade);
    }

    posAttr.needsUpdate = true;
    fluxAttr.needsUpdate = true;

    const hero = items[GAP_ANCHOR_INDEX];
    haloMesh.position.copy(hero.pos);
    const heroGrowth = smooth(seg(p, hero.pl.grow, hero.pl.grow + 0.24));
    const haloGain = heroGrowth * insideFade * 0.65;
    haloMesh.visible = haloGain > 0.004;
    haloUniforms.uGain.value = haloGain;
  }

  return { group, items, update };
}
