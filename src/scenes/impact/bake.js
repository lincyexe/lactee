// Relief of the young Earth, Theia and the newborn Moon, drawn once on the graphics card from points of the unit sphere:
// no seam, no stretching at the poles. One shader for the three worlds, so that it is compiled only once.
import { BATCH } from '../../engine/glsl.js';
import { CRATER_GLSL } from './config.js';

const EARTH = 0, THEIA = 1, MOON = 2;

const GLSL = /* glsl */ `
uniform int uWorld;
${CRATER_GLSL}${BATCH}
// For each world: offset and scale of the base, offsets and scale of the warp, then offset and scale of three sizes of craters.
const vec4 BASE[3] = vec4[3](vec4(1.3, -0.7, 2.1, 2.1), vec4(-1.8, 0.9, 1.4, 2.4), vec4(0.7, -0.4, 1.9, 1.85));
const vec4 WARP[3] = vec4[3](vec4(3.1, -5.7, 9.2, 2.5), vec4(4.2, -2.1, 7.5, 2.8), vec4(1.1, -3.4, 6.2, 3.5));
const vec4 PITS[9] = vec4[9](
  vec4(0.32, -0.18, 0.51, 2.2), vec4(-0.67, 0.41, 0.14, 5.8), vec4(0.19, 0.83, -0.44, 13.0),
  vec4(0.45, -0.32, 0.21, 2.3), vec4(-0.22, 0.61, -0.53, 6.2), vec4(0.71, 0.14, 0.82, 14.5),
  vec4(-0.31, 0.48, 0.22, 2.4), vec4(0.62, -0.38, 0.33, 6.5), vec4(-0.14, -0.71, -0.48, 15.5));

vec4 bake(vec2 uv) {
  float lon = (uv.x - 0.5) * TAU, lat = (uv.y - 0.5) * PI;
  vec3 p = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));

  vec3 pit[3];
  for (int k = 0; k < 3; k++) { vec4 c = PITS[uWorld * 3 + k]; pit[k] = craterLayer(p + c.xyz, c.w); }

  vec4 base = BASE[uWorld], warp = WARP[uWorld];
  AT[0] = p * base.w + base.xyz; OCT[0] = 4;
  for (int k = 0; k < 3; k++) { AT[k + 1] = p * warp.w + warp[k]; OCT[k + 1] = 3; }
  AT[4] = p * 1.6 + vec3(-2.1, 1.4, 0.8); OCT[4] = 3;
  batch(5);
  float f0 = FB[0], land = FB[4]; vec3 w = vec3(FB[1], FB[2], FB[3]);

  if (uWorld == ${EARTH}) {
    vec3 q = p + w * 0.44;
    AT[0] = p * 5.8 + vec3(f0 * 1.1, -f0 * 0.7, f0 * 0.6); OCT[0] = 3;
    AT[1] = p * 4.2 + f0 * 0.65; OCT[1] = 3; AT[2] = q * 2.9; OCT[2] = 4; AT[3] = q * 8.2 + w * 0.55; OCT[3] = 3;
  } else {
    AT[0] = uWorld == ${THEIA} ? p * 6.5 + f0 * 0.8 : p * 5.8 + f0 * 0.6; OCT[0] = 3;
    AT[1] = uWorld == ${THEIA} ? (p + w * 0.38) * 3.5 : (p + w * 0.3) * 4.5; OCT[1] = uWorld == ${THEIA} ? 4 : 3;
  }
  batch(uWorld == ${EARTH} ? 4 : 2);
  float f1 = FB[0];

  if (uWorld == ${EARTH}) { // height, rifts, lava lakes, rims
    float mountains = RI[1], province = smoothstep(-0.22, 0.45, land);
    float rifts = pow(saturate(RI[2] * 1.14), 6.2), fine = pow(saturate(RI[3] * 1.16), 6.8);
    float cracks = saturate(rifts * (0.48 + 0.72 * province) + fine * (0.28 + 0.52 * province));
    float lakes = saturate(pit[0].z * smoothstep(0.18, 0.72, province) * 0.82 * smoothstep(0.15, 0.65, mountains));
    float craters = pit[0].x * 0.44 + pit[1].x * 0.30 + pit[2].x * 0.16;
    return vec4(saturate(0.52 + f0 * 0.26 + f1 * 0.12 + mountains * 0.14 + craters * 0.32 - cracks * 0.16), cracks, lakes,
      saturate(pit[0].y * 0.80 + pit[1].y * 0.70 + pit[2].y * 0.45));
  }
  if (uWorld == ${THEIA}) { // height, cracks, highlands, rims
    float craters = pit[0].x * 0.52 + pit[1].x * 0.30 + pit[2].x * 0.16, crack = pow(saturate(RI[1] * 1.16), 5.0);
    return vec4(saturate(0.52 + f0 * 0.24 + f1 * 0.10 + craters * 0.38 - crack * 0.12), crack, smoothstep(-0.32, 0.35, f0 + craters * 0.18),
      saturate(pit[0].y * 0.85 + pit[1].y * 0.65 + pit[2].y * 0.42));
  }
  // Moon: height, dark seas, cooling cracks, rims
  float craters = pit[0].x * 0.45 + pit[1].x * 0.30 + pit[2].x * 0.16, seas = smoothstep(0.02, -0.30, f0 + pit[0].x * 0.34 - p.z * 0.14);
  float high = 0.54 + f0 * 0.22 + f1 * 0.10 + craters * 0.36, low = 0.30 + pit[1].x * 0.12 + pit[2].x * 0.08 + f1 * 0.04;
  return vec4(saturate(mix(high, low, seas * 0.80)), seas, pow(saturate(RI[1] * 1.14), 4.2),
    saturate((pit[0].y * 0.82 + pit[1].y * 0.68 + pit[2].y * 0.46) * (1.0 - seas * 0.45)));
}`;

export function bakePlanetMaps(ctx) {
  const high = ctx.quality.tier === 'high', map = (world, size) => ctx.bake2D({ size, byte: true, glsl: GLSL, uniforms: { uWorld: { value: world } } });
  return { earthMap: map(EARTH, high ? [1024, 512] : [512, 256]), theiaMap: map(THEIA, high ? [768, 384] : [512, 256]), moonMap: map(MOON, high ? [768, 384] : [512, 256]) };
}
