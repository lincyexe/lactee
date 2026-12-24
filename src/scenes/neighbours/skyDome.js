// Diffuse Milky Way dome at infinity: uses the real sky map when delivered,
// and a scientifically aligned J2000 Galactic-plane fallback until manifest.json exists.
import * as THREE from 'three';
import { COMMON } from '../../engine/glsl.js';
import { EQUATORIAL_TO_SCENE } from '../../engine/sky.js';

// IAU J2000 Equatorial -> Galactic rotation matrix (columns stored in GLSL column-major order).
const EQ_TO_GAL = new THREE.Matrix3().set(
  -0.0548755604, -0.8734370902, -0.4838350155,
   0.4941094279, -0.4448296300,  0.7469822445,
  -0.8676661490, -0.1980763734,  0.4559837762,
);

const FRAME_3 = new THREE.Matrix3().setFromMatrix4(EQUATORIAL_TO_SCENE);

// Tiny 1x1 black placeholder texture so the sampler uniform is always valid.
function makeDummyTex() {
  const tex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  tex.needsUpdate = true;
  return tex;
}

export async function createMilkyDome(ctx, { useMap = true, milky = 1 } = {}) {
  let map = null;
  if (useMap) {
    try {
      map = await ctx.nightSky();
    } catch {
      map = null;
    }
  }
  const dummy = map ? null : makeDummyTex();
  if (dummy) ctx.own(dummy);

  const uniforms = {
    uMap: { value: map ?? dummy },
    uHasMap: { value: map ? 1 : 0 },
    uNoise: { value: ctx.noise },
    uFrame: { value: FRAME_3 },
    uEqToGal: { value: EQ_TO_GAL },
    uMilky: { value: milky },
  };

  const geo = new THREE.SphereGeometry(1, 48, 24);
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    vertexShader: /* glsl */ `
      out vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = vec4(p.xy, p.w * 0.999999, p.w);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      precision highp sampler3D;
      in vec3 vDir;
      out vec4 o;

      uniform sampler2D uMap;
      uniform sampler3D uNoise;
      uniform mat3 uFrame, uEqToGal;
      uniform float uHasMap, uMilky;
      ${COMMON}

      // Subtle photographic Milky Way glow in true Galactic coordinates (used only until sky texture arrives).
      vec3 proceduralMilkyWay(vec3 eqDir) {
        vec3 g = normalize(uEqToGal * eqDir); // x: Galactic center (l=0), y: l=90, z: north Galactic pole
        float b = asin(clamp(g.z, -1.0, 1.0));
        float lon = atan(g.y, g.x); // 0 = Galactic center, +-PI = anticenter (near Orion)

        // Brighter toward Galactic center, subtler silvery-blue band toward anticenter (Orion/Monoceros/Auriga).
        float centerFactor = 0.5 + 0.5 * cos(lon);
        float bulge = exp(-b * b * 18.0) * pow(centerFactor, 4.0);
        float bandWidth = mix(0.22, 0.14, centerFactor);
        float band = exp(-pow(b / bandWidth, 2.0));
        float halo = exp(-abs(b) * 3.0) * 0.12;

        // Multi-scale cloud structure and dark dust rifts from the engine's tileable 3D noise.
        vec3 p = g * vec3(1.4, 1.4, 3.0);
        vec4 n1 = texture(uNoise, p * 0.32 + vec3(0.13, 0.41, 0.27));
        vec4 n2 = texture(uNoise, p * 0.95 + n1.rgb * 0.16);
        vec4 n3 = texture(uNoise, p * 2.60 + n2.rgb * 0.09);

        float starCloud = (0.45 + 0.70 * n1.r) * (0.55 + 0.60 * n2.g) * (0.75 + 0.45 * n3.a);
        // Dark Great Rift & molecular dust lanes hugging the midplane (|b| < 6 deg).
        float riftMask = exp(-pow((b - (n1.r - 0.5) * 0.08) / 0.068, 2.0));
        float dust = smoothstep(0.32, 0.74, n2.b * 0.6 + n3.r * 0.4) * riftMask * (0.52 + 0.42 * centerFactor);

        // Deep cool starlight toward anticenter (Orion), restrained warm dust-veiled core toward Sagittarius.
        vec3 outerTint = vec3(0.42, 0.54, 0.80);
        vec3 innerTint = vec3(0.82, 0.62, 0.44);
        vec3 tint = mix(outerTint, innerTint, pow(centerFactor, 1.9) * 0.72);

        float intensity = (band * (0.42 + 0.28 * centerFactor) + halo * (0.20 + 0.15 * centerFactor) + bulge * 0.32) * starCloud;
        intensity *= (1.0 - dust * 0.84);

        // Keep deep sky genuinely black: photographic long-exposure restraint in every direction.
        return tint * intensity * 0.036;
      }

      void main() {
        vec3 eq = transpose(uFrame) * normalize(vDir);
        vec3 col;
        if (uHasMap > 0.5) {
          // Same convention as src/engine/sky.js (NASA SVS: centre = RA 0h, RA grows left).
          vec2 uv = vec2(0.5 - atan(eq.y, eq.x) / TAU, 0.5 + asin(clamp(eq.z, -1.0, 1.0)) / PI);
          vec2 dx = dFdx(uv), dy = dFdy(uv);
          dx.x -= round(dx.x);
          dy.x -= round(dy.x);
          vec3 c = textureGrad(uMap, uv, dx, dy).rgb;
          col = c * c * 1.55;
        } else {
          col = proceduralMilkyWay(eq);
        }
        o = vec4(col * uMilky, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  ctx.own(geo, mat);
  return { mesh, uniforms };
}
