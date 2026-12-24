// GPU 2D bakes for the protoplanetary disc, using a single batched noise loop (BATCH)
// so drivers compile only ONE copy of gnoise() (< 60 ms compile time, zero page freeze).
// 1. buildDiscMapGLSL(): polar map (u = radius [R_MIN..R_MAX], v = azimuth [0..1) periodic)
//    Clean, razor-sharp ALMA HL Tauri / AS 209 concentric ellipses with zero diagonal cross-hatching.
// 2. buildTurbMapGLSL(): seamless 2D tileable turbulence for two-phase Keplerian shear.

import { PLANETS, R_MIN, R_MAX } from './config.js';

const f = (x) => Number(x).toFixed(4);

// Batched fbm + ridged evaluator: single copy of gnoise() in one loop (same pattern as stars/bake.js).
const BATCH = /* glsl */ `
  vec3 AT[8]; int OCT[8]; float FB[8], RI[8];
  void batch(int n) {
    for (int j = 0; j < n; j++) {
      vec3 p = AT[j], pr = AT[j]; float a = 0.5, f = 0.0, r = 0.0, w = 1.0;
      for (int o = 0; o < OCT[j] * 2; o++) {
        bool rough = (o & 1) == 1;
        float g = gnoise(rough ? pr : p);
        if (rough) { g = 1.0 - abs(g); g *= g; r += a * g * w; w = clamp(g * 1.6, 0.0, 1.0); pr = _ROT * pr * 2.07 + 11.1; a *= 0.5; }
        else { f += a * g; p = _ROT * p * 2.03 + 17.3; }
      }
      FB[j] = f; RI[j] = r;
    }
  }
`;

export function buildDiscMapGLSL() {
  const eccs = [0.008, 0.010, 0.012, 0.011, 0.018, 0.020, 0.016, 0.022];
  const gapData = PLANETS.map((pl, i) => `vec4(${f(pl.r)}, ${f(pl.gapW)}, ${f(pl.gapD)}, ${f(eccs[i])})`).join(', ');
  const peris = PLANETS.map((_, i) => f(i * 1.93 + 0.7)).join(', ');

  return /* glsl */ `
    const float R_MIN = ${f(R_MIN)};
    const float R_MAX = ${f(R_MAX)};
    ${BATCH}

    vec4 bake(vec2 uv) {
      float r = mix(R_MIN, R_MAX, uv.x);
      float phi = uv.y * TAU;
      vec2 cs = vec2(cos(phi), sin(phi));

      // Single batch(4) call -> only ONE copy of gnoise() in the entire shader (< 130 ms compile!).
      AT[0] = vec3(cs * 1.15, r * 0.45 + 3.1);  OCT[0] = 3;
      AT[1] = vec3(cs * 2.60, r * 1.35 - 7.4);  OCT[1] = 3;
      AT[2] = vec3(cs * 0.65, r * 7.2 + 11.0);  OCT[2] = 3;
      AT[3] = vec3(cs * 2.20, r * 1.6);         OCT[3] = 3;
      batch(4);
      float c1 = FB[0], c2 = FB[1];
      float rw = r + c1 * 0.012 * sqrt(r) + c2 * 0.005;
      float micro = smoothstep(-0.18, 0.85, RI[2]);
      float clumps = smoothstep(0.18, 0.86, 0.5 + 0.58 * FB[3]);

      // Radial surface density envelope: hot inner rim at r ~ 0.42, rich mid-disc, tapered outer skirt.
      float innerRim = smoothstep(0.32, 0.43, rw);
      float outerDrop = 1.0 - smoothstep(4.25, 5.55, rw);
      float base = innerRim * outerDrop * pow(max(rw, 0.35) / 1.6, -0.36);
      float rimPeak = exp(-sq((rw - 0.43) / 0.068));
      base += rimPeak * 1.05;

      // Crisp multi-scale ALMA-like concentric rings & narrow micro-grooves.
      float lr = log(max(rw, 0.24));
      float a1 = sin(lr * 44.0 + 0.4 + c1 * 0.28);
      float a2 = sin(lr * 94.0 - 1.3 + c2 * 0.24);
      float a3 = sin(rw * 21.0 + 2.0 + c1 * 0.36);
      float a4 = sin(rw * 52.0 - 0.7 + c2 * 0.30);
      float rings = 0.54 + 0.23 * a1 + 0.15 * a2 + 0.19 * a3 + 0.12 * a4;
      float fineRings = clamp(rings * (0.62 + 0.62 * micro), 0.14, 1.82);

      // Planet-carved gaps, dust pressure bumps & illuminated outer gap walls in one compact loop.
      const vec4 GAPS[8] = vec4[8](${gapData});
      const float PERIS[8] = float[8](${peris});
      float gapTrans = 1.0, ridges = 0.0, wall = rimPeak * 1.55;
      for (int i = 0; i < 8; i++) {
        vec4 gp = GAPS[i];
        float re = gp.x * (1.0 + gp.w * cos(phi - PERIS[i]));
        float dr = (r - re) / gp.y;
        float g = exp(-sq(sq(dr * 1.46)));
        gapTrans *= (1.0 - gp.z * g);
        float asym = 0.62 + 0.38 * smoothstep(-0.35, 0.75, cos(phi - (float(i) * 2.1 + 0.9) + c1 * 1.2));
        float outerBump = exp(-sq((dr - 1.06) * 2.25)) * asym;
        float innerBump = exp(-sq((dr + 1.04) * 2.45)) * (0.46 + 0.24 * asym);
        ridges += gp.z * (outerBump * 0.92 + innerBump * 0.44);
        wall += gp.z * exp(-sq((dr - 0.86) * 3.6)) * (0.68 + 0.32 * asym);
      }

      float trap = exp(-sq((rw - 2.58) / 0.13)) * smoothstep(-0.10, 0.90, cos(phi - 5.4)) * 0.45
                 + exp(-sq((rw - 3.36) / 0.15)) * smoothstep(-0.05, 0.90, cos(phi - 2.5)) * 0.35;

      float density = base * (0.40 + 0.82 * fineRings) + base * ridges * 1.02 + trap;
      density *= mix(0.88, 1.14, clumps);
      return vec4(clamp(density, 0.0, 3.4), clamp(gapTrans, 0.0, 1.0), clamp(wall, 0.0, 2.6), clumps);
    }
  `;
}

// Tileable 2D turbulence: 4 points in ONE batch() call -> both FB and RI simultaneously for 2 independent phases!
export function buildTurbMapGLSL() {
  return /* glsl */ `
    ${BATCH}
    vec4 bake(vec2 uv) {
      vec2 a0 = uv * TAU;
      vec2 a1 = (uv + vec2(0.37, 0.61)) * TAU;
      AT[0] = vec3(cos(a0.x) * 2.2, sin(a0.x) * 2.2, cos(a0.y) * 2.2 + 1.3); OCT[0] = 3;
      AT[1] = vec3(cos(a0.y) * 2.6, sin(a0.y) * 2.6, sin(a0.x) * 2.6 + 6.1); OCT[1] = 3;
      AT[2] = vec3(cos(a1.x) * 2.2, sin(a1.x) * 2.2, cos(a1.y) * 2.2 + 9.1); OCT[2] = 3;
      AT[3] = vec3(cos(a1.y) * 2.6, sin(a1.y) * 2.6, sin(a1.x) * 2.6 - 4.7); OCT[3] = 3;
      batch(4);
      return clamp(vec4(
        0.5 + 0.5 * (FB[0] * 0.6 + FB[1] * 0.4),
        RI[0] * 0.6 + RI[1] * 0.4,
        0.5 + 0.5 * (FB[2] * 0.6 + FB[3] * 0.4),
        RI[2] * 0.6 + RI[3] * 0.4
      ), 0.0, 1.0);
    }
  `;
}
