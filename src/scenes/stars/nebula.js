import * as THREE from 'three';
import { COMMON, COLOR, STAR } from '../../engine/glsl.js';
import { BATCH } from '../../engine/glsl.js';
import { bakeSlowly } from './bake.js';
import { cameraPath, random, seg, smooth } from '../../engine/math.js';

// The nebula fills a box. Its cloud is stored as a distance to the surface of the dense gas (negative inside), so that edges stay sharp close up.
const HALF = new THREE.Vector3(7, 4.5, 7), CLUSTER = new THREE.Vector3(0.9, 1.9, -2.3);
const BOX = /* glsl */ `
  const vec3 HALF = vec3(7.0, 4.5, 7.0), CLUSTER = vec3(0.9, 1.9, -2.3);
  vec3 toUvw(vec3 p) { return p / HALF * 0.5 + 0.5; }`;

// Pillars: foot, head, radius at the foot, radius at the head. All point to the cluster, like the real ones.
const PILLARS = [
  [[-2.4, -4.4, -1.9], [-1.25, 0.95, -1.7], 0.74, 0.24],
  [[-1.0, -4.4, -2.3], [-0.25, -0.35, -1.9], 0.56, 0.18],
  [[0.6, -4.6, -1.6], [0.72, -1.25, -1.6], 0.46, 0.13],
  [[4.9, -4.2, -1.8], [2.9, 0.1, -1.6], 1.05, 0.34],
  [[4.2, -4.6, 3.4], [2.9, -0.9, 2.3], 0.80, 0.26],
  [[-4.8, -4.4, 3.6], [-3.0, -0.1, 2.5], 1.00, 0.36],
  [[-5.6, -2.6, -1.8], [-3.5, 1.1, -1.6], 1.00, 0.30],
  [[-4.0, 5.0, 1.6], [-2.1, 3.0, 0.4], 0.90, 0.22],
  [[4.6, 5.0, -3.0], [2.9, 3.0, -1.9], 0.90, 0.22],
];

const SHAPE = /* glsl */ `
  ${BOX}${BATCH}
  float cone(vec3 p, vec3 a, vec3 b, float ra, float rb, out float h) {
    vec3 d = b - a; h = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0);
    float r = mix(ra, rb, smoothstep(0.0, 1.0, h)); r *= 1.0 + 0.45 * smoothstep(0.72, 0.95, h); // the head shelters the column below it
    return length(p - a - d * h) - r;
  }
  float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
  vec4 bake(vec3 uvw) {
    vec3 p = (uvw * 2.0 - 1.0) * HALF;
    AT[0] = p * 0.42 + 3.1; AT[1] = p * 0.42 + 47.0; AT[2] = p * 0.42 - 21.0; OCT[0] = OCT[1] = OCT[2] = 3;
    AT[3] = p * 1.7 + 9.0; AT[4] = p * 1.7 - 33.0; AT[5] = p * 1.7 + 71.0; OCT[3] = OCT[4] = OCT[5] = 1;
    batch(6);
    vec3 w = vec3(FB[0], FB[1], FB[2]), v = vec3(FB[3], FB[4], FB[5]) * 2.0;
    vec3 q = p + w * vec3(1.15, 0.7, 1.15) + v * 0.10;
    // Radiation carves along straight lines from the cluster: noise in directions, stretched in distance.
    vec3 l = p - CLUSTER; float r = length(l); vec3 dir = l / max(r, 1e-3);
    AT[0] = dir * 6.5 + w * 0.7 + vec3(0.0, 0.0, log(r + 0.4) * 0.8); OCT[0] = 4;
    AT[1] = q * 0.8 + 5.0; OCT[1] = 4;
    AT[2] = q * 2.1 + v * 0.25; OCT[2] = 3;
    AT[3] = q * 0.62 + w * 1.6 + 13.0; OCT[3] = 5;
    AT[4] = p * 0.55 + w * 1.1 - 4.0; OCT[4] = 5;
    AT[5] = q * 0.55 - 7.0; OCT[5] = 4;
    batch(6);
    float comb = RI[0], rough = RI[1], fine = RI[2];
    float puff = 1.0 - worley(q * 1.5).x, puff2 = 1.0 - worley(q * 3.7 + v * 0.3).x;

    // An arch of dark cloud around the lens, wide open at the back, and a rugged ground that rises on the sides.
    float arch = 3.7 + 0.62 * max(1.5 - q.z, 0.0) - length((q.xy - vec2(0.3, 0.5)) * vec2(0.80, 1.12));
    vec2 bowl = q.xz - vec2(0.3, 1.2);
    float ground = q.y + 3.7 - 0.050 * bowl.x * bowl.x - 0.035 * sq(min(bowl.y, 0.0)) - 1.7 * (rough - 0.45);
    float d = smin(arch, ground, 0.9);
    d -= 0.85 * (comb - 0.42) + 0.25 * (puff - 0.45) + 0.16 * (puff2 - 0.45) + 0.42 * (fine - 0.42);
    float columns = 9.0, h;
    PILLARS_HERE
    d = smin(d, columns, 0.35);
    // Nothing touches the sides of the box.
    vec3 b = HALF - abs(p); float side = min(b.x, min(b.y, b.z));
    d = max(d, 0.35 - side);
    // Second channel: thin gas. It streams off the lit surfaces and fills the cavity in veils.
    float veil = smoothstep(0.25, 0.95, 0.42 + 0.9 * FB[3] + 0.55 * (RI[4] - 0.42) + 0.35 * (comb - 0.4));
    float haze = 0.5 * exp(-max(d, 0.0) * 5.0) + (0.10 + 1.6 * veil * veil) * exp(-max(d, 0.0) * 1.1) + 1.3 * veil * veil * smoothstep(-1.0, -5.0, p.z) + 0.10 * veil;
    haze *= smoothstep(0.0, 1.1, side) * smoothstep(-0.3, 1.0, r);
    float dust = clamp(0.5 + 0.9 * FB[5], 0.0, 1.0);
    return vec4(d, haze, dust, comb);
  }`;

// Light of the cluster that reaches each point (R), and light of the open sky around it (G).
const LIGHT = /* glsl */ `
  ${BOX} uniform sampler3D uShape;
  float thick(vec3 p) { vec4 s = texture(uShape, toUvw(p)); return smoothstep(0.03, -0.07, s.r) * 11.0 + s.g * 0.03; }
  vec4 bake(vec3 uvw) {
    vec3 p = (uvw * 2.0 - 1.0) * HALF, l = CLUSTER - p; float r = length(l), tau = 0.0; const int N = 72;
    for (int i = 0; i < N; i++) tau += thick(p + l * (float(i) + 0.5) / float(N));
    tau *= r / float(N);
    float open = 0.0;
    for (int i = 0; i < 14; i++) {
      float y = 1.0 - (float(i) + 0.5) / 7.0, a = float(i) * 2.39996; vec3 d = vec3(sqrt(1.0 - y * y) * vec2(cos(a), sin(a)), y).xzy;
      float t = 0.0; for (int k = 0; k < 7; k++) t += thick(p + d * (0.12 + 0.2 * float(k)));
      open += exp(-t * 0.2 * 1.1);
    }
    return vec4(exp(-tau), open / 14.0, exp(-tau * 0.22), 1.0);
  }`;

const MARCH = /* glsl */ `
  ${BOX}${COLOR}
  uniform sampler3D uShape, uLight;
  vec4 march(vec3 ro, vec3 rd, float jitter, inout float depth) {
    vec2 hit = rayBox(ro, rd, -HALF, HALF);
    if (hit.y <= max(hit.x, 0.0)) return vec4(0.0);
    float t = max(hit.x, 0.0), end = hit.y, T = 1.0, zs = 0.0, ws = 0.0; vec3 sum = vec3(0.0);
    t += jitter * 0.12;
    for (int i = 0; i < STEPS && t < end && T > 0.012; i++) {
      vec3 p = ro + rd * t, uvw = toUvw(p); vec4 s = texture(uShape, uvw);
      float floorStep = 0.030 + 0.0075 * t, d = s.r, soft = 0.07;
      vec3 l = CLUSTER - p; float r2 = dot(l, l), r = sqrt(r2); l /= r;
      // Fine relief, only near a surface: finer and finer as the lens gets closer.
      if (d < 0.22) {
        vec4 n = texture(uNoise, p * 0.62 + s.a * 0.10), m = texture(uNoise, p * 2.1 + n.rgb * 0.12);
        d -= (n.b - 0.36) * 0.24 + ((m.b - 0.36) * 0.13 + (m.g - 0.5) * 0.04) * smoothstep(11.0, 4.0, t);
        // Streaks combed by the starlight, and places where the edge frays into wisps.
        d -= (texture(uNoise, l * 2.3 + vec3(r * 0.035)).b - 0.36) * 0.17;
        soft = mix(0.05, 0.34, sq(smoothstep(0.42, 0.66, n.r)));
      }
      float dt = clamp(d * 0.55, floorStep, 0.36); dt *= 0.85 + 0.3 * jitter; dt = min(dt, end - t + 1e-3);
      float dense = smoothstep(0.02, -soft, d), haze = s.g * smoothstep(0.0, 1.5, t);
      vec4 L = texture(uLight, uvw);
      float flux = 6.5 / (1.0 + r2) * mix(1.0, 0.16, smoothstep(0.3, 4.2, p.z)); // the clouds next to the lens stay in silhouette
      vec3 c = vec3(0.0); float k = haze * 0.07;
      // Thin ionised gas: teal oxygen near the stars, pink-red hydrogen further out.
      float ion = smoothstep(2.4, 5.4, r + (s.b - 0.5) * 2.6);
      vec3 gas = mix(vec3(0.045, 0.21, 0.27), vec3(0.34, 0.085, 0.10), ion);
      c += gas * haze * (0.10 + 0.90 * L.r) * flux * 0.20;
      if (dense > 0.0) {
        // Slope towards the stars, from the same field: gives relief to the lit side.
        float ahead = texture(uShape, toUvw(p + l * 0.16)).r; float slope = saturate((ahead - s.r) / 0.16 * 0.65 + 0.35);
        float lit = L.r * sqrt(L.r) * slope;
        float skin = dense * (1.0 - dense * 0.72); // the front where starlight eats into the cloud
        vec3 dust = mix(vec3(0.40, 0.130, 0.045), vec3(0.52, 0.25, 0.10), s.b);
        c += dense * 30.0 * dust * (lit * flux * 0.46 + L.b * flux * 0.050 + L.g * L.g * vec3(0.050, 0.048, 0.050));
        c += skin * lit * flux * mix(vec3(1.0, 0.50, 0.23), vec3(1.0, 0.24, 0.18), ion) * 52.0;
        k += dense * 30.0;
      }
      float a = 1.0 - exp(-k * dt);
      vec3 add = c * (k > 1e-4 ? a / k : dt);
      sum += T * add; float w = T * a + 1e-4 * T; zs += w * t; ws += w; T *= 1.0 - a; t += dt;
    }
    if (ws > 0.0) depth = zs / ws;
    return vec4(sum, 1.0 - T);
  }`;

const f = (x) => Number(x).toFixed(4), v3 = (a) => `vec3(${a.map(f).join(',')})`;

/** The star-forming nebula: baked cloud, its light, the newborn cluster and the stars around. */
export async function createNebula(ctx) {
  const high = ctx.quality.tier === 'high', k = high ? 1 : ctx.quality.tier === 'mid' ? 0.72 : 0.55;
  const size = [224, 144, 224].map((n) => Math.round((n * k) / 4) * 4);
  const pillars = PILLARS.map(([a, b, ra, rb], i) => `{ float e = cone(p + w * 0.42 + v * 0.10, ${v3(a)}, ${v3(b)}, ${f(ra)}, ${f(rb)}, h);
      e -= (0.75 * (comb - 0.40) + 0.16 * (puff2 - 0.45) + 0.20 * (puff - 0.45) + 0.48 * (fine - 0.42)) * mix(1.0, 0.6, h) + ${f((i % 3) * 0.02)}; columns = smin(columns, e, 0.28); }`).join('\n');
  const shape = await bakeSlowly(ctx, { size, glsl: SHAPE.replace('PILLARS_HERE', pillars) });
  const light = await bakeSlowly(ctx, { size: size.map((n) => n / 2), glsl: LIGHT, uniforms: { uShape: { value: shape } } });

  const group = new THREE.Group();
  const volume = ctx.volume({ march: MARCH, steps: 80, renderOrder: 1, uniforms: { uShape: { value: shape }, uLight: { value: light } } });
  group.add(volume.mesh);

  // Stars: the hot cluster, its many small siblings, and the field in front of and behind the cloud. Each one is dimmed by the gas between it and us.
  const rnd = random(21), at = [], data = [], add = (x, y, z, flux, T) => { at.push(x, y, z); data.push(flux, T); };
  const hot = [[0, 0, 0, 42, 42000], [0.30, 0.16, 0.12, 20, 36000], [-0.24, 0.20, -0.1, 14, 33000], [0.12, -0.27, 0.2, 11, 30000], [-0.42, -0.14, 0.24, 7, 26000], [0.56, -0.12, -0.2, 6, 24000]];
  for (const [x, y, z, flux, T] of hot) add(CLUSTER.x + x, CLUSTER.y + y, CLUSTER.z + z, flux, T);
  for (let i = 0, n = ctx.quality.count(420); i < n; i++) {
    const r = 0.10 + 1.0 * rnd() ** 1.7 / (0.35 + rnd()), a = rnd.normal(), b = rnd.normal(), c = rnd.normal(), m = Math.hypot(a, b, c);
    const flux = Math.min(0.07 * rnd() ** -0.85, 5);
    add(CLUSTER.x + (a / m) * r, CLUSTER.y + (b / m) * r * 0.8, CLUSTER.z + (c / m) * r, flux, 3600 + 22000 * Math.min(1, flux * 0.7) ** 0.7);
  }
  for (let i = 0, n = ctx.quality.count(2600); i < n; i++) {
    const far = i > n * 0.25, d = far ? 9 + 26 * rnd() : 0;
    const x = far ? rnd.range(-1.1, 1.1) * d : rnd.range(-6, 6), y = far ? rnd.range(-0.8, 0.8) * d : rnd.range(-2, 4), z = far ? -d : rnd.range(-6, 5);
    add(x, y, z, Math.min(0.028 * rnd() ** -0.75, 2), 3300 + 9000 * rnd() ** 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); geometry.setAttribute('data', new THREE.Float32BufferAttribute(data, 2));
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    uniforms: { uShape: { value: shape }, uPx: ctx.uPx },
    vertexShader: /* glsl */ `
      precision highp sampler3D; in vec2 data; uniform sampler3D uShape; uniform float uPx; out vec3 vColor; out float vCore; ${COMMON}${COLOR}${STAR}${BOX}
      void main() {
        vec3 l = position - cameraPosition; float dist = length(l); l /= dist; vec2 hit = rayBox(cameraPosition, l, -HALF, HALF); float tau = 0.0;
        float t0 = max(hit.x, 0.0), t1 = min(hit.y, dist - 0.05);
        if (t1 > t0) { for (int i = 0; i < 40; i++) { vec4 s = textureLod(uShape, toUvw(cameraPosition + l * mix(t0, t1, (float(i) + 0.5) / 40.0)), 0.0); tau += smoothstep(0.06, -0.08, s.r) * 26.0 + s.g * 0.07; } tau *= (t1 - t0) / 40.0; }
        float flux = data.x * exp(-tau) * min(45.0 / (dist * dist), 5.0) * smoothstep(0.3, 1.2, dist);
        if (position.z < -8.5) flux = data.x * exp(-tau);
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); gl_PointSize = starSize(flux, uPx, vCore);
        vColor = blackbody(data.y, 1.35) * exp(-tau * vec3(0.0, 0.10, 0.28));
        if (flux < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: `precision highp float; in vec3 vColor; in float vCore; out vec4 o; ${STAR} void main() { o = vec4(vColor * starShape(gl_PointCoord, vCore), 1.0); }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false; points.renderOrder = 2;
  group.add(points); ctx.own(geometry, material);

  const path = cameraPath([
    { p: 0, pos: [0.6, 0.5, 9.6], look: [0.2, 0.15, 0], fov: 44 },
    { p: 0.35, pos: [-0.2, 0.3, 6.2], look: [0.0, 0.2, -1], fov: 46 },
    { p: 0.7, pos: [-0.1, 0.4, 3.1], look: [-0.05, 0.42, -2], fov: 50 },
    { p: 1, pos: [0.55, 0.75, 1.15], look: [-0.05, 1.0, -2.0], fov: 56 },
  ], { ease: (t) => t });
  return {
    group, volume,
    look: { exposure: 1.05, bloom: 0.5, spread: 0.7, vignette: 0.32, saturation: 1.08 },
    update({ p }, camera, target) { path(camera, p, target); },
    anchors: ({ p }) => [{ id: 'cluster', at: CLUSTER, show: smooth(seg(p, 0.1, 0.3)) }, { id: 'pillar', at: new THREE.Vector3(-1.35, 0.75, -1.9), show: smooth(seg(p, 0.15, 0.35)) * (1 - smooth(seg(p, 0.8, 0.95))) }],
  };
}
