// Hero forming protoplanet (p 0.68 -> 1.00): dark basaltic crust, procedural 3D craters with
// raking-light rim shadows, glowing molten impact basins & incandescent lava fissures,
// thin golden dusty limb glow, and aerial perspective into the disc's warm amber dust mist.

import * as THREE from 'three';
import { COMMON } from '../../engine/glsl.js';

export function createProtoplanet(ctx, shared) {
  const uniforms = {
    uNoise: { value: ctx.noise },
    uTime: shared.uFlowTime,
    uKeyLight: shared.uKeyLight,
    uSunColor: shared.uSunColor,
    uStarPower: shared.uStarPower,
    uInside: shared.uInside,
    uSpin: { value: 0 },
    uShow: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthTest: true,
    depthWrite: true,
    uniforms,
    vertexShader: /* glsl */ `
      out vec3 vNormal;
      out vec3 vWorld;
      out vec3 vLocal;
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
      in vec3 vWorld;
      in vec3 vLocal;
      out vec4 o;
      uniform sampler3D uNoise;
      uniform float uTime, uStarPower, uInside, uSpin, uShow;
      uniform vec3 uKeyLight, uSunColor;
      ${COMMON}

      // Procedural bowl craters + rough basaltic height + 5 glowing molten impact basins at unit sphere point s.
      vec2 surfaceField(vec3 s, bool full) {
        vec4 n0 = texture(uNoise, s * 0.90 + vec3(0.17, 0.31, 0.09));
        vec4 n1 = texture(uNoise, s * 2.8 + n0.rgb * 0.22);
        vec4 n2 = full ? texture(uNoise, s * 8.2 + n1.rgb * 0.16) : n1;

        float cBig = n0.g;
        float bowlBig = -smoothstep(0.54, 0.88, cBig) * 0.58 + exp(-sq((cBig - 0.52) / 0.085)) * 0.24;
        float cMed = n1.g;
        float bowlMed = -smoothstep(0.56, 0.90, cMed) * 0.42 + exp(-sq((cMed - 0.54) / 0.08)) * 0.20;
        float cFine = n1.a;
        float bowlFine = -smoothstep(0.60, 0.92, cFine) * 0.20 + exp(-sq((cFine - 0.57) / 0.08)) * 0.09;

        float h = (n0.r - 0.5) * 0.36 + (n1.b - 0.42) * 0.24 + (n2.r - 0.5) * 0.12 + bowlBig + bowlMed + bowlFine;

        // 5 fresh glowing molten impact basins distributed across both lit & shadow hemispheres.
        float heat = 0.0;
        const vec3 IMPACTS[5] = vec3[5](
          vec3( 0.55,  0.22,  0.80),
          vec3(-0.32, -0.44,  0.84),
          vec3( 0.78, -0.20, -0.58),
          vec3(-0.62,  0.46,  0.63),
          vec3( 0.24,  0.72, -0.65)
        );
        const float RADS[5] = float[5](0.22, 0.19, 0.21, 0.17, 0.16);
        for (int i = 0; i < 5; i++) {
          vec3 c = normalize(IMPACTS[i]);
          float d = length(s - c) / RADS[i];
          if (d < 1.85) {
            h += -smoothstep(1.05, 0.12, d) * 0.46 + exp(-sq((d - 1.02) / 0.17)) * 0.22;
            if (full) {
              float core = smoothstep(0.52, 0.08, d) * (0.45 + 0.55 * n2.b);
              float cracks = smoothstep(0.52, 0.82, n1.b * 0.55 + n2.b * 0.45) * smoothstep(1.70, 0.25, d);
              heat = max(heat, core * 0.85 + cracks * 0.72);
            }
          }
        }
        if (full) {
          float deepVein = smoothstep(0.74, 0.92, n1.b * 0.55 + n2.b * 0.45) * smoothstep(-0.08, -0.36, h);
          heat = clamp(max(heat, deepVein * 0.50), 0.0, 1.3);
        }
        return vec2(h, heat);
      }

      void main() {
        if (uShow < 0.004) discard;
        vec3 n = normalize(vNormal);
        vec3 v = normalize(cameraPosition - vWorld);

        // Local rotating sphere coords + world tangent basis (sphere has uniform scale & zero rotation -> n == vLocal).
        vec3 s = vLocal;
        s.xz = rot(uSpin) * s.xz;
        vec3 t1 = normalize(cross(abs(s.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0), s));
        vec3 t2 = cross(s, t1);

        // Single loop evaluates center + 2 tangent offsets -> surfaceField is compiled ONCE (fast shader compile!).
        const float eps = 0.012;
        vec2 f0 = vec2(0.0);
        float h1 = 0.0, h2 = 0.0;
        for (int k = 0; k < 3; k++) {
          vec3 q = k == 0 ? s : (k == 1 ? normalize(s + t1 * eps) : normalize(s + t2 * eps));
          vec2 res = surfaceField(q, k == 0);
          if (k == 0) f0 = res;
          else if (k == 1) h1 = res.x;
          else h2 = res.x;
        }

        // Rotate tangent basis back from spinning crust into world space.
        vec2 rT1 = rot(-uSpin) * t1.xz;
        vec3 wT1 = normalize(vec3(rT1.x, t1.y, rT1.y));
        vec3 wT2 = normalize(cross(n, wT1));
        wT1 = cross(wT2, n);
        float dh1 = (h1 - f0.x) / eps;
        float dh2 = (h2 - f0.x) / eps;
        vec3 bump = normalize(n - (wT1 * dh1 + wT2 * dh2) * 0.19);

        // Dark basaltic / iron-ochre crust with slightly paler dusty crater rims.
        vec4 rockTex = texture(uNoise, s * 1.9 + vec3(0.41));
        vec3 basalt = vec3(0.065, 0.055, 0.050);
        vec3 regolith = vec3(0.20, 0.14, 0.10);
        vec3 ejecta = vec3(0.36, 0.27, 0.20);
        vec3 albedo = mix(basalt, regolith, smoothstep(0.28, 0.78, rockTex.r));
        albedo = mix(albedo, ejecta, smoothstep(0.08, 0.34, f0.x) * 0.55);

        // Raking 60-deg golden side light: dramatic crater shadows & crisp terminator!
        vec3 l = normalize(uKeyLight);
        float macroLit = smoothstep(-0.08, 0.18, dot(n, l));
        float ndl = max(dot(bump, l), 0.0);
        float ndv = max(dot(bump, v), 0.08);
        float diff = ndl / (ndl + ndv * 0.55 + 0.12) * macroLit;
        vec3 keyCol = mix(uSunColor, vec3(1.0, 0.68, 0.30), 0.50);
        vec3 lit = albedo * keyCol * diff * 2.4 * uStarPower;

        // Thin dusty golden atmospheric/vapor rim along the sunlit limb.
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.4);
        float sunLimb = fres * smoothstep(-0.18, 0.65, dot(n, l));
        lit += vec3(1.0, 0.62, 0.28) * sunLimb * 0.62 * uStarPower;

        // Subtle warm golden dust bounce lifting the night hemisphere slightly so the crust stays dark & brooding.
        lit += albedo * vec3(0.90, 0.44, 0.16) * (0.04 + 0.04 * uInside) * (0.45 + 0.55 * (1.0 - abs(n.y)));

        // Glowing molten impact craters & incandescent lava cracks (deep crimson-orange magma, never flat yellow).
        float heat = f0.y;
        if (heat > 0.02) {
          float pulse = 0.92 + 0.08 * sin(uTime * 1.4 + rockTex.g * 9.0);
          vec3 lava = mix(vec3(0.85, 0.07, 0.01), vec3(1.0, 0.42, 0.06), smoothstep(0.22, 0.88, heat));
          lit += lava * pow(heat, 1.55) * 3.4 * pulse;
        }

        // Restrained warm golden-bronze aerial perspective blending the forming world into the disc mist.
        float dist = length(cameraPosition - vWorld);
        float dustFog = (1.0 - exp(-dist * 0.14 * uInside)) * 0.28;
        vec3 mistCol = vec3(0.24, 0.11, 0.04) * uStarPower;
        lit = mix(lit, mistCol, dustFog);

        o = vec4(lit, uShow);
      }
    `,
  });

  const geometry = new THREE.SphereGeometry(1, 64, 40);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 3;
  ctx.own(geometry, material);

  return { mesh, uniforms };
}
