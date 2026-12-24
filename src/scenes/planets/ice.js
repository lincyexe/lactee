// The rings from inside: blocks of water ice, from snowballs to houses. They follow the camera like an endless field
// (positions wrap around it), so a few thousand are enough.
import * as THREE from 'three';
import { random } from '../../engine/math.js';
import { COMMON } from '../../engine/glsl.js';

const REACH = 0.24; // half size of the field, in planet radii

export function createIce(ctx, planet) {
  const rnd = random(11), camera_ = new THREE.Vector3(), inverse = new THREE.Matrix4();
  const uniforms = {
    uCam: { value: camera_ }, uL: planet.uniforms.uL, uSun: planet.uniforms.uSun, uPower: planet.uniforms.uPower, uNoise: { value: ctx.noise },
    uRing: planet.uniforms.uRing, uRingMap: planet.uniforms.uRingMap, uShow: { value: 0 }, uTime: { value: 0 },
  };
  const material = ctx.own(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms, transparent: true, blending: THREE.NoBlending,
    vertexShader: /* glsl */ `
      precision highp sampler3D;
      in vec4 aAt, aShape; uniform vec3 uCam; uniform sampler3D uNoise; uniform sampler2D uRing; uniform vec2 uRingMap; uniform float uShow, uTime;
      out vec3 vN, vP, vO; flat out vec4 vSeed;
      ${COMMON}
      mat3 spin(vec3 a, float t) { a = normalize(a); float c = cos(t), s = sin(t), k = 1.0 - c; return mat3(c + a.x * a.x * k, a.x * a.y * k + a.z * s, a.x * a.z * k - a.y * s, a.y * a.x * k - a.z * s, c + a.y * a.y * k, a.y * a.z * k + a.x * s, a.z * a.x * k + a.y * s, a.z * a.y * k - a.x * s, c + a.z * a.z * k); }
      float lump(vec3 n) { vec3 q = n * 0.11 + aShape.xyz; return 0.62 + 0.85 * (textureLod(uNoise, q, 0.0).r - 0.5) * 2.0 + 0.55 * (textureLod(uNoise, q * 2.7, 0.0).g - 0.45); }
      void main() {
        const float L = ${(REACH * 2).toFixed(3)};
        vec2 cell = fract(aAt.xz - uCam.xz / L + 0.5) - 0.5;
        vec3 at = vec3(uCam.x + cell.x * L, aAt.y, uCam.z + cell.y * L);
        float r = length(at.xz), dense = textureLod(uRing, vec2((r - uRingMap.x) / (uRingMap.y - uRingMap.x), 0.5), 0.0).a * step(uRingMap.x, r) * step(r, uRingMap.y);
        float d = length(at - uCam), size = aAt.w * uShow * smoothstep(0.5, 0.36, max(abs(cell.x), abs(cell.y))) * smoothstep(3.0, 8.0, d / aAt.w * (aAt.w < 0.0014 ? 0.2 : aAt.w < 0.003 ? 0.4 : 1.0)) * step(aShape.w, dense * 1.15);
        vec3 n = normalize(position), t = normalize(cross(n, vec3(0.31, 0.92, 0.22))), b = cross(n, t); const float e = 0.09;
        float h = lump(n); vec3 p = n * h, px = normalize(n + t * e) * lump(normalize(n + t * e)), py = normalize(n + b * e) * lump(normalize(n + b * e));
        vec3 flat_ = vec3(1.0, 0.72 + 0.25 * aShape.x, 0.80 + 0.2 * aShape.y);
        mat3 m = spin(aShape.xyz - 0.5, aShape.w * TAU + uTime * (0.02 + 0.10 * aShape.x));
        vN = m * (normalize(cross(px - p, py - p)) / flat_); if (dot(vN, m * n) < 0.0) vN = -vN;
        vO = p; vP = at + m * (p * flat_) * size; vSeed = aShape;
        gl_Position = size > 0.0 ? projectionMatrix * modelViewMatrix * vec4(vP, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float; precision highp sampler3D;
      in vec3 vN, vP, vO; flat in vec4 vSeed; out vec4 o; uniform vec3 uCam, uL, uSun, uPower; uniform sampler3D uNoise;
      ${COMMON}
      void main() {
        vec3 q = vO * 0.45 + vSeed.xyz, V = normalize(uCam - vP), down = -normalize(vP);
        vec3 g = vec3(texture(uNoise, q).a, texture(uNoise, q + 0.31).a, texture(uNoise, q + 0.63).a) - 0.43, f = vec3(texture(uNoise, q * 4.1).r, texture(uNoise, q * 4.1 + 0.31).r, texture(uNoise, q * 4.1 + 0.63).r) - 0.5;
        vec3 h = vec3(texture(uNoise, q * 13.0).a, texture(uNoise, q * 13.0 + 0.31).a, texture(uNoise, q * 13.0 + 0.63).a) - 0.43;
        vec3 N = normalize(normalize(vN) + g * 0.75 + f * 0.6 + h * 0.35 * smoothstep(0.03, 0.008, length(fwidth(q))));
        float mu = dot(N, uL), frost = texture(uNoise, q * 0.7).r, along = dot(vP, uSun);
        float shade = along > 0.0 ? 1.0 : smoothstep(0.985, 1.015, length(vP - uSun * along));
        shade *= mix(0.30, 1.0, smoothstep(0.007, -0.006, -vP.y * sign(uL.y))) * (0.6 + 0.4 * vSeed.z); // the layer shades itself
        vec3 ice = mix(vec3(0.62, 0.53, 0.44), vec3(0.93, 0.92, 0.90), smoothstep(0.32, 0.62, frost + f.x * 0.5));
        // Sunlight, a little of it diffusing through the ice, then the glow of Saturn itself.
        float seep = 0.10 * sq(saturate(0.5 - 0.5 * mu)) * (0.4 + saturate(dot(-V, uL)));
        float globe = saturate(dot(N, down) * 0.6 + 0.4) * saturate(0.25 + 0.75 * dot(-down, uL));
        vec3 c = ice * (max(mu, 0.0) * shade + seep * shade + vec3(1.0, 0.84, 0.58) * 0.13 * globe + vec3(1.0, 0.93, 0.84) * (0.05 + 0.12 * saturate(0.5 + 0.5 * N.y * sign(vP.y))));
        o = vec4(c * uPower * 1.2, 1.0);
      }`,
  }));
  const holder = new THREE.Object3D();
  const add = (count, detail, small, large, power) => {
    const base = new THREE.IcosahedronGeometry(1, detail), g = new THREE.InstancedBufferGeometry(), at = new Float32Array(count * 4), shape = new Float32Array(count * 4);
    g.setAttribute('position', base.getAttribute('position'));
    for (let i = 0; i < count; i++) {
      const size = small * (1 - rnd() * (1 - (small / large) ** power)) ** (-1 / power);
      at.set([rnd(), rnd.normal() * 0.0045 + (rnd() < 0.12 ? rnd.normal() * 0.012 : 0), rnd(), size], i * 4);
      shape.set([rnd(), rnd(), rnd(), rnd()], i * 4);
    }
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4)); g.setAttribute('aShape', new THREE.InstancedBufferAttribute(shape, 4));
    g.instanceCount = count;
    const mesh = new THREE.Mesh(g, material);
    mesh.frustumCulled = false; mesh.renderOrder = 5; ctx.own(g);
    holder.add(mesh);
  };
  add(ctx.quality.count(8000), 1, 0.00035, 0.0014, 1.7);
  add(ctx.quality.count(700), 3, 0.0014, 0.0030, 1.8);
  add(ctx.quality.count(110), 14, 0.0030, 0.0090, 1.9);
  holder.children.forEach((m) => {
    m.onBeforeRender = (_, __, camera) => { camera_.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse.copy(holder.matrixWorld).invert()); material.uniformsNeedUpdate = true; };
  });
  planet.axis.add(holder);
  return {
    /** show: 0..1, size of the blocks. */
    update(show, time) { holder.visible = show > 0; uniforms.uShow.value = show; uniforms.uTime.value = time; },
    holder,
  };
}
