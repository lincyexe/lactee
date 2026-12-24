import * as THREE from 'three';
import { COMMON, COLOR } from '../../engine/glsl.js';
import { BATCH } from '../../engine/glsl.js';
import { bakeSlowly } from './bake.js';

// Smooth, warped fields. A filament is where two of them cross zero together: a true curve in space, as thin as we like at any distance.
const FIELDS = /* glsl */ `
  ${BATCH}
  vec4 bake(vec3 uvw) {
    vec3 p = (uvw * 2.0 - 1.0) * 1.08; float r = length(p); vec3 dir = p / max(r, 1e-3);
    for (int i = 0; i < 8; i++) OCT[i] = 1;
    AT[0] = p * 2.1 + 3.0; AT[1] = p * 2.1 + 41.0; AT[2] = p * 2.1 - 27.0; batch(3);
    vec3 w = vec3(FB[0], FB[1], FB[2]) * 2.0;
    vec3 a = p * 3.1 + w * 0.75, b = dir * (3.4 + 3.6 * r) + w * 0.9; // the second pair is drawn out along the radius, like fingers
    AT[0] = a; AT[1] = a + 61.0; AT[2] = b + 19.0; AT[3] = b - 83.0;
    AT[4] = a * 2.3 + 5.0; AT[5] = a * 2.3 - 13.0; AT[6] = b * 2.2 + 7.0; AT[7] = b * 2.2 - 31.0; batch(8);
    return 2.0 * vec4(FB[0], FB[1], FB[2], FB[3]) + 0.82 * vec4(FB[4], FB[5], FB[6], FB[7]);
  }`;

const HEAD = /* glsl */ `
  ${COLOR}
  uniform sampler3D uFields; uniform float uSize, uAge, uAmount, uStarR; uniform mat3 uTurn;
  vec4 fields(vec3 q) { return texture(uFields, q / 1.08 * 0.5 + 0.5); }
  // Part of the ray inside a sphere, stopped by the star.
  vec2 span(vec3 ro, vec3 rd, float size) {
    vec2 h = raySphere(ro, rd, vec3(0.0), size); if (h.y < 0.0) return vec2(1.0, 0.0);
    vec2 s = raySphere(ro, rd, vec3(0.0), uStarR); float end = s.x > 0.0 && s.x < s.y ? min(h.y, s.x) : h.y;
    return vec2(max(h.x, 0.0), end);
  }`;

/** Ejecta expand without changing shape: each knot keeps its own speed. So the cloud lives in coordinates divided by its size. */
const SUPERNOVA = /* glsl */ `
  ${HEAD} uniform float uPulsar;
  vec4 march(vec3 ro, vec3 rd, float jitter, inout float depth) {
    ro /= uSize; vec2 h = raySphere(ro, rd, vec3(0.0), 1.04);
    if (h.y < 0.0 || uAmount <= 0.0) return vec4(0.0);
    float t = max(h.x, 0.0), dt = (h.y - t) / float(STEPS), T = 1.0, zs = 0.0, ws = 0.0; t += dt * jitter; vec3 sum = vec3(0.0);
    float young = exp(-uAge * 11.0), thin = mix(40.0, 190.0, smoothstep(0.0, 0.5, uAge));
    vec3 ember = blackbody(mix(2600.0, 9000.0, young), 1.15);
    for (int i = 0; i < STEPS && T > 0.02; i++, t += dt) {
      vec3 q = uTurn * (ro + rd * t); float r = length(q); if (r < 0.03) continue; vec3 dir = q / r;
      if (r > 1.0) continue;
      vec4 low = texture(uNoise, q * 0.36 + 0.21);
      float edge = 0.90 + (low.r - 0.5) * 0.42, x = r / edge; // the blast wave is not a perfect sphere
      if (x > 1.04 || (x < 0.26 && uPulsar <= 0.0 && young < 0.02)) continue;
      vec4 mid = texture(uNoise, q * 1.35 + low.rgb * 0.2), fine = texture(uNoise, q * 4.3);
      vec4 f = fields(q) + (mid.rgar - vec4(0.5, 0.5, 0.45, 0.5)) * 0.22 + (fine.grbr - vec4(0.5, 0.5, 0.36, 0.5)) * 0.13;
      float a = dot(f.xy, f.xy), b = dot(f.zw, f.zw);
      float body = smoothstep(0.26, 0.62, x) * smoothstep(1.0, 0.86, x), shell = smoothstep(0.60, 0.80, x) * smoothstep(1.0, 0.90, x);
      float beads = 0.35 + 2.2 * sq(fine.a) * mid.a * 2.0;
      float patchy = 0.10 + 2.4 * sq(smoothstep(0.40, 0.68, mid.g * 0.55 + low.g * 0.50)); // a few bright regions, many faint ones
      float big = exp(-a * thin * 0.85) * body * patchy, small = exp(-b * thin * 1.2) * shell * patchy, sheet = exp(-abs(f.x) * 13.0) * shell * smoothstep(0.42, 0.62, mid.g);
      float knot = smoothstep(0.74, 0.86, fine.g * 0.55 + mid.g * 0.5) * shell;
      float rim = exp(-sq((x - 0.965) / 0.022)) * (0.25 + 1.3 * smoothstep(0.35, 0.65, mid.b));
      // Elements stay in layers and in patches: oxygen teal, sulphur and argon gold, hydrogen and nitrogen red.
      float oxygen = smoothstep(0.50, 0.62, low.g * 0.55 + mid.r * 0.45 + 0.04), outer = smoothstep(0.70, 0.95, x);
      vec3 gold = vec3(1.0, 0.36, 0.07), teal = vec3(0.05, 0.60, 0.64), red = vec3(1.0, 0.085, 0.07);
      vec3 tint = mix(mix(gold, red, outer * 0.75 + 0.2 * low.b), teal, oxygen * (1.0 - 0.35 * outer));
      tint = mix(tint, ember, young);
      vec3 c = tint * (big * 2.6 * beads + small * 3.4 * beads + knot * 1.5 + sheet * 0.10);
      c += vec3(0.30, 0.46, 0.85) * rim * 0.16 * (1.0 - young);
      c += mix(ember, vec3(0.65, 0.12, 0.09), 1.0 - young) * body * mix(0.008, 0.10, young) * (0.3 + 1.4 * low.g);
      c += ember * young * 1.8 * exp(-x * x * 3.0) * (0.3 + mid.g);
      // Wind of the young pulsar: a bluish glow with rings around its equator and two thin jets.
      if (uPulsar > 0.0) {
        vec3 u = vec3(q.x * 0.86 - q.y * 0.5, q.x * 0.5 + q.y * 0.86, q.z); float ro2 = length(u.xz), up = abs(u.y);
        float fill = exp(-r * r * 13.0) * (0.35 + 1.0 * mid.b), rings = (exp(-sq((ro2 - 0.115) / 0.012)) + 0.6 * exp(-sq((ro2 - 0.19) / 0.016)) + 0.35 * exp(-sq((ro2 - 0.27) / 0.02))) * exp(-sq(u.y / 0.018));
        float jet = exp(-sq(ro2 / (0.010 + up * 0.05))) * exp(-up * 5.5) * smoothstep(0.02, 0.06, up) * (0.4 + 1.2 * mid.r);
        c += vec3(0.42, 0.62, 1.0) * uPulsar * (fill * 0.30 + rings * 3.6 * (0.5 + mid.r) + jet * 6.0);
      }
      float dust = (big + small) * 6.0 + body * 0.5 + young * 6.0 * body, k = 1.0 - exp(-dust * dt * uAmount);
      float w = T * (luma(c) * dt + 1e-5); zs += w * t; ws += w;
      sum += T * c * dt * uAmount; T *= 1.0 - k;
    }
    if (ws > 0.0) depth = zs / ws * uSize;
    float fade = 2.0 * (1.0 + 1.6 * young);
    return vec4(sum * fade, (1.0 - T) * (1.0 - young));
  }`;

/** Layers shed by a Sun-like star: a barrel seen almost end on, as in the Ring and Helix nebulae. */
const PLANETARY = /* glsl */ `
  ${HEAD}
  vec4 march(vec3 ro, vec3 rd, float jitter, inout float depth) {
    ro /= uSize; vec2 h = raySphere(ro, rd, vec3(0.0), 1.05);
    if (h.y < 0.0 || uAmount <= 0.0) return vec4(0.0);
    float t = max(h.x, 0.0), dt = (h.y - t) / float(STEPS), T = 1.0, zs = 0.0, ws = 0.0; t += dt * jitter; vec3 sum = vec3(0.0);
    float young = exp(-uAge * 9.0);
    for (int i = 0; i < STEPS; i++, t += dt) {
      vec3 q = uTurn * (ro + rd * t); float r = length(q); vec3 dir = q / max(r, 1e-3);
      vec4 low = texture(uNoise, q * 0.42 + 0.6), mid = texture(uNoise, q * 1.5 + low.rgb * 0.18), fine = texture(uNoise, q * 4.6 + mid.rgb * 0.1);
      vec4 spoke = texture(uNoise, dir * 1.15 + r * 0.03 + 0.4), hair = texture(uNoise, dir * 3.1 + r * 0.05);
      vec4 f = fields(q * 0.95) + (mid.rgar - 0.5) * 0.16 + (fine.grbr - 0.45) * 0.10;
      float rho = length(q.xy), z = q.z;
      float lump = (low.r - 0.5) * 0.20 + (mid.r - 0.5) * 0.09;
      float e = length(vec2(rho, z * 0.60)) + lump, waist = exp(-z * z * 5.5);
      float web = exp(-dot(f.xy, f.xy) * 60.0) * 1.6 + exp(-dot(f.zw, f.zw) * 70.0) * 1.6 + 0.35 * exp(-abs(f.z) * 16.0) * mid.b;
      // From the inside out: helium blue, oxygen teal, then a thick braided ring of nitrogen and hydrogen.
      float blue = exp(-e * e * 16.0), teal = smoothstep(0.10, 0.40, e) * smoothstep(0.58, 0.42, e);
      float ring = smoothstep(0.42, 0.53, e) * smoothstep(0.74, 0.58, e), skin = exp(-sq((e - 0.60) / 0.035));
      float strands = 0.07 + 2.6 * web * (0.3 + low.g) + 1.0 * sq(sq(fine.b)) + 0.55 * sq(hair.b);
      vec3 c = vec3(0.16, 0.34, 0.80) * blue * 0.12 * (0.4 + 1.2 * mid.b) + vec3(0.03, 0.56, 0.60) * teal * (0.16 + 1.1 * sq(mid.b) + 1.2 * web * low.g) * (0.35 + 0.65 * waist);
      c += mix(vec3(1.0, 0.46, 0.13), vec3(1.0, 0.13, 0.08), smoothstep(0.47, 0.66, e)) * ring * strands * (0.10 + 0.9 * waist) * 1.5;
      c += vec3(1.0, 0.10, 0.09) * skin * (0.2 + 0.9 * web) * 0.9 * (0.2 + 0.8 * waist);
      // Cometary knots: dense drops on the inner edge, their tails pointing away from the star.
      float drop = smoothstep(0.60, 0.72, hair.a * 0.7 + spoke.a * 0.3), start = 0.36 + 0.18 * spoke.g;
      float tail = smoothstep(start, start + 0.015, e) * exp(-(e - start) * 13.0) * drop * waist;
      c += vec3(1.0, 0.42, 0.20) * tail * 4.5;
      // Faint outer halo, older wind lit through the gaps of the ring.
      float halo = smoothstep(0.60, 0.72, r) * smoothstep(1.03, 0.74, r) * (0.10 + 1.2 * sq(spoke.b)) * (0.5 + low.g);
      c += vec3(0.80, 0.11, 0.09) * halo * 0.13 + vec3(0.7, 0.13, 0.08) * exp(-sq((r - 0.93 - lump * 0.4) / 0.018)) * 0.12 * (0.3 + 1.4 * mid.b);
      c = mix(c, vec3(1.0, 0.45, 0.20) * (exp(-e * e * 5.0) * (0.4 + 2.0 * mid.b) + ring * strands), young);
      float k = 1.0 - exp(-(ring * strands * 1.0 + tail * 6.0) * dt * uAmount);
      float w = T * (luma(c) * dt + 1e-5); zs += w * t; ws += w;
      sum += T * c * dt * uAmount; T *= 1.0 - k;
    }
    if (ws > 0.0) depth = zs / ws * uSize;
    return vec4(sum * 0.82 * (1.0 + 1.0 * young), 1.0 - T);
  }`;

/** A star being born: light escapes through two openings in a dark cocoon (compare L1527 by JWST). uAge 0 -> 1 clears it. */
const COCOON = /* glsl */ `
  ${HEAD} uniform vec3 uWarm;
  vec4 march(vec3 ro, vec3 rd, float jitter, inout float depth) {
    vec2 h = span(ro, rd, uSize);
    if (h.y <= h.x || uAmount <= 0.0) return vec4(0.0);
    float t = h.x, len = h.y - h.x, dt = len / float(STEPS), T = 1.0, zs = 0.0, ws = 0.0; t += dt * jitter; vec3 sum = vec3(0.0);
    float open = mix(0.62, 1.7, smoothstep(0.15, 1.0, uAge)), left = 1.0 - smoothstep(0.35, 1.0, uAge);
    for (int i = 0; i < STEPS && T > 0.01; i++, t += dt) {
      vec3 p = ro + rd * t, q = uTurn * p / uSize; float r = length(q), up = abs(q.y), ro2 = length(q.xz);
      if (r > 0.97) continue;
      float swirl = 0.9 / (r + 0.25) - uAge * 1.5; vec3 s = q; s.xz = rot(swirl) * s.xz;
      vec4 low = texture(uNoise, s * 0.55 + 0.1), mid = texture(uNoise, s * 1.7 + low.rgb * 0.22), fine = texture(uNoise, s * 5.1 + mid.rgb * 0.12);
      float fold = (low.r - 0.5) * 1.1 + (mid.b - 0.36) * 0.75 + (fine.b - 0.36) * 0.45;
      // Openings: parabolic walls around the axis. The disc, seen from the side, stays black.
      float wall = ro2 - open * pow(up, 0.62) * 0.75 - 0.03 + fold * 0.16;
      float cloud = smoothstep(-0.02, 0.10, wall) * exp(-r * 2.2) * smoothstep(1.0, 0.55, r + fold * 0.25) * (0.55 + 2.6 * max(fold + 0.25, 0.0));
      float disc = exp(-sq(q.y / (0.018 + 0.10 * ro2))) * smoothstep(0.55, 0.15, ro2);
      float gas = smoothstep(0.06, -0.10, wall) * exp(-r * 3.0) * (0.15 + 0.9 * mid.b * mid.b);
      float k = (cloud * mix(1.5, 2.6, uAge) + disc * 6.0 + gas * 0.45) * left * uAmount;
      if (k < 1e-3) continue;
      float free = smoothstep(0.16, -0.05, wall), l2 = 1.0 / (0.012 + r * r);
      vec3 lit = mix(vec3(1.0, 0.32, 0.09), uWarm, smoothstep(0.75, 0.15, r)) * l2 * free * 0.22 * (0.5 + 0.9 * fold + 0.4);
      vec3 c = lit * (1.0 - 0.9 * disc) + vec3(0.0028, 0.0016, 0.0011);
      float a = 1.0 - exp(-k * dt * 1.6), w = T * a; sum += w * max(c, 0.0); zs += w * t; ws += w; T *= 1.0 - a;
    }
    if (ws > 0.0) depth = zs / ws;
    return vec4(sum * mix(3.0, 1.3, uAge), 1.0 - T);
  }`;

/** The three clouds of the shot, hidden (and free of cost) while their amount is 0. */
export async function createRemnants(ctx) {
  const n = ctx.quality.tier === 'high' ? 144 : 96, fields = await bakeSlowly(ctx, { size: [n, n, n], glsl: FIELDS });
  const make = (march, steps, sharp, turn, extra = {}) => {
    const uniforms = {
      uFields: { value: fields }, uSize: { value: 1 }, uAge: { value: 0 }, uAmount: { value: 0 }, uStarR: { value: 0 },
      uTurn: { value: new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn))) }, ...extra,
    };
    const v = ctx.volume({ march, steps, uniforms, renderOrder: 10, scale: ctx.quality.volumeScale * sharp });
    v.show = (amount, scale, age, star = 0) => {
      v.enabled = v.mesh.visible = amount > 0.003;
      uniforms.uAmount.value = amount; uniforms.uSize.value = scale; uniforms.uAge.value = age; uniforms.uStarR.value = star;
    };
    v.u = uniforms;
    return v;
  };
  return {
    supernova: make(SUPERNOVA, 56, 0.92, [0.3, 0.5, 0.1], { uPulsar: { value: 0 } }),
    planetary: make(PLANETARY, 52, 0.92, [0.42, -0.34, 0]),
    cocoon: make(COCOON, 36, 0.76, [0.10, 0, 0.42], { uWarm: { value: new THREE.Vector3(1, 0.7, 0.45) } }),
  };
}

/** A black hole with a thin hot disc. Light paths are bent in the shader, so the far side of the disc appears above and below the shadow. */
export function createBlackHole(ctx) {
  const uniforms = { uR: { value: 0.1 }, uShow: { value: 0 }, uClock: { value: 0 }, uNoise: { value: ctx.noise } };
  const geometry = new THREE.PlaneGeometry(2, 2), material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms, transparent: true, depthWrite: false, depthTest: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      uniform float uR; out vec3 vWorld;
      void main() {
        vec3 z = normalize(cameraPosition), x = normalize(cross(vec3(0.0, 1.0, 0.0), z)), y = cross(z, x);
        vWorld = (x * position.x + y * position.y) * uR * 13.0; gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float; precision highp sampler3D; in vec3 vWorld; out vec4 o; uniform float uR, uShow, uClock; uniform sampler3D uNoise; ${COMMON}${COLOR}
      void main() {
        const vec3 up = normalize(vec3(0.20, 0.97, 0.16)); const vec3 e1 = normalize(cross(up, vec3(0.0, 0.0, 1.0))), e2 = cross(up, e1);
        // Unit: the radius of the horizon.
        vec3 rd = normalize(vWorld - cameraPosition), p = cameraPosition / uR; float b0 = dot(p, rd), rim = length(vWorld) / (uR * 13.0);
        if (rim > 1.0) discard;
        p += rd * (-b0 - 16.0); vec3 v = rd, L = cross(p, v); float h2 = dot(L, L), T = 1.0, hole = 0.0; vec3 sum = vec3(0.0);
        for (int i = 0; i < 110; i++) {
          float r2 = dot(p, p), r = sqrt(r2);
          if (r < 1.0) { hole = 1.0; break; }
          if (r > 17.5 && dot(p, v) > 0.0) break;
          float ds = clamp(r * 0.13, 0.05, 1.4); vec3 q = p; float side = dot(p, up);
          v += -1.5 * h2 * p / (r2 * r2 * r) * ds; p += v * ds;
          float s2 = dot(p, up);
          if (side * s2 < 0.0) {
            vec3 x = mix(q, p, side / (side - s2)); float d = length(x);
            if (d > 2.6 && d < 11.0) {
              float a = atan(dot(x, e2), dot(x, e1)), turn = a + uClock * 1.1 * pow(d, -1.5) + 5.0 * pow(d, -0.5);
              float n = texture(uNoise, vec3(cos(turn) * 0.32, sin(turn) * 0.32, d * 0.11)).b, m = texture(uNoise, vec3(cos(turn) * 0.7, sin(turn) * 0.7, d * 0.34)).r;
              float speed = sqrt(0.5 / (d - 1.0)), mu = dot(normalize(cross(x, up)), normalize(v));
              float shift = sqrt(1.0 - speed * speed) / (1.0 + speed * mu) * sqrt(1.0 - 1.0 / d); // Doppler effect and gravity
              float heat = pow(2.9 / d, 0.75) * shift, dens = smoothstep(2.6, 3.3, d) * smoothstep(9.5, 3.5, d) * (0.05 + 2.4 * n * n * n + 0.8 * smoothstep(0.42, 0.72, m) * n);
              float k = 1.0 - exp(-dens * 1.7);
              sum += T * k * blackbody(clamp(5600.0 * heat, 1100.0, 20000.0), 1.2) * pow(shift, 3.5) * pow(3.0 / d, 1.7) * 2.6; T *= 1.0 - k;
            }
          }
        }
        float keep = uShow * smoothstep(1.0, 0.8, rim);
        o = vec4(sum * keep, (1.0 - T * (1.0 - hole)) * keep);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; mesh.renderOrder = 11; ctx.own(geometry, material);
  return { mesh, show(amount, radius, time) { mesh.visible = amount > 0.003; uniforms.uShow.value = amount; uniforms.uR.value = radius; uniforms.uClock.value = time; } };
}
