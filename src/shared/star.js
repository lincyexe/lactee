import * as THREE from 'three';
import { COMMON, NOISE, COLOR } from '../engine/glsl.js';
import { clamp, random, smooth, seg, TAU } from '../engine/math.js';

const SPOTS = 12, SITES = 11, REACH = 5; // REACH: size of the corona, in star radii

// Tileable convection cells: bright rounded granules between thin dark lanes. R: 8 cells per tile, G: 16, B: 4, A: distance to the cell centre (8).
const CELLS = /* glsl */ `
  vec3 cell(vec3 x, int per) {
    vec3 fl = floor(x), f = x - fl; ivec3 i = ivec3(fl); vec2 d = vec2(9.0); float id = 0.0;
    for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) {
      ivec3 o = ivec3(a, b, c), q = ((i + o) % per + per) % per; vec3 h = hash33i(q + per * 37), r = vec3(o) + h - f; float s = dot(r, r);
      if (s < d.x) { d.y = d.x; d.x = s; id = fract(h.x * 7.3 + h.y * 3.1); } else if (s < d.y) d.y = s;
    }
    d = sqrt(d); float lane = smoothstep(0.0, 0.34, d.y - d.x);
    return vec3(lane * (0.72 + 0.28 * id) * (1.0 - 0.28 * d.x), d.x, id);
  }
  vec4 bake(vec3 p) { vec3 a; vec2 bc; for (int i = 2; i >= 0; i--) { int n = i == 0 ? 8 : i == 1 ? 16 : 4; a = cell(p * float(n), n); if (i > 0) bc[i - 1] = a.x; } return vec4(a.x, bc, 1.0 - a.y); }`;

// Every part of the star is drawn on a plane that faces the camera; the sphere itself is solved per pixel, so there are no polygon edges.
const FACING_VERTEX = /* glsl */ `
  uniform float uRadius, uReach; out vec3 vWorld; flat out vec3 vCenter; flat out float vR; flat out mat3 vLocal;
  void main() {
    vCenter = modelMatrix[3].xyz; float s = length(modelMatrix[0].xyz); vR = uRadius * s;
    vLocal = transpose(mat3(modelMatrix) / s);
    vec3 z = cameraPosition - vCenter; float D = length(z); z /= D;
    vec3 x = normalize(cross(abs(z.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0), z)), y = cross(z, x);
    float a = asin(min(vR * uReach / D, 1.0));
    vWorld = vCenter + (x * position.x + y * position.y) * D * tan(min(a, 1.45));
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }`;

const HEAD = /* glsl */ `
  precision highp float; precision highp sampler3D;
  in vec3 vWorld; flat in vec3 vCenter; flat in float vR; flat in mat3 vLocal; out vec4 o;
  uniform sampler3D uNoise, uCells; uniform float uTeff, uActivity, uGiant, uGain, uClock, uSpin, uFade;
  ${COMMON}${COLOR}
  vec3 toLocal(vec3 n) { n = vLocal * n; n.xz = rot(uSpin) * n.xz; return n; }
  // Outline of the star: a perfect circle, except for supergiants, whose surface heaves.
  float outline(vec3 dir) {
    if (uGiant < 0.01) return 1.0;
    vec3 n = toLocal(dir);
    float a = texture(uNoise, n * 0.16 + uClock * 0.0011).r, b = texture(uNoise, n * 0.5 - uClock * 0.0016).r;
    return 1.0 + uGiant * ((a - 0.5) * 0.13 + (b - 0.5) * 0.035);
  }`;

const SURFACE = /* glsl */ `
  ${HEAD}
  uniform mat4 projectionMatrix, viewMatrix; uniform vec3 cameraPosition; uniform vec4 uSpots[${SPOTS}];
  void main() {
    vec3 rd = normalize(vWorld - cameraPosition), oc = cameraPosition - vCenter, q = oc - dot(oc, rd) * rd;
    float b = length(q) / vR, e = outline(q / max(length(q), 1e-6)), x = b / e;
    float w = max(fwidth(x), 1e-5);
    float alpha = 1.0 - smoothstep(1.0 - w, 1.0 + w, x);
    if (uGiant > 0.01) alpha = mix(alpha, 1.0 - smoothstep(0.955, 1.05 + w, x), smoothstep(0.0, 0.4, uGiant));
    alpha *= uFade;
    if (alpha <= 0.002) discard;
    float mu = sqrt(max(1.0 - x * x, 0.0));
    vec3 n = q / (vR * e) * min(1.0, 1.0 / max(x, 1e-6)) - rd * mu, s = toLocal(n);
    // Pixel size on the surface: small cells fade out before they can shimmer.
    float px = w / max(mu, 0.12);

    vec4 broad = texture(uNoise, s * 0.42 + vec3(0.0, uClock * 0.0008, 0.0)), mid = texture(uNoise, s * 1.7 + broad.rgb * 0.12);
    float hot = smoothstep(7000.0, 12000.0, uTeff), cool = smoothstep(4600.0, 3300.0, uTeff);

    // Convection. The sampling shell moves in and out through 3D cells, so granules are born, grow and split in place.
    float f = 12.0 * mix(1.0, 0.7, cool), boil = sin(uClock * 0.006) * 1.6;
    vec3 warp = (mid.rga - 0.5) * 0.035 + (texture(uNoise, s * 9.0).rgb - 0.5) * 0.016;
    vec3 g = s * (f + boil) + warp * f;
    float grain = 0.0;
    vec4 c0 = texture(uCells, g); grain += ((c0.r - 0.60) * 0.34 + (c0.a - 0.48) * 1.25) * (1.0 - smoothstep(0.25, 1.1, px * f * 8.0));
    grain += (texture(uCells, g * 0.27 + 0.3).r - 0.60) * 0.30;
    float near = 1.0 - smoothstep(0.2, 0.9, px * f * 27.0);
    if (near > 0.0) grain += ((texture(uCells, g * 3.4 + 0.17).r - 0.60) * 0.42 + (texture(uNoise, g * 2.3).a - 0.45) * 0.3) * near;
    float nearer = 1.0 - smoothstep(0.2, 0.9, px * f * 90.0);
    if (nearer > 0.0) grain += (texture(uCells, g * 11.0 + 0.4).g - 0.60) * 0.3 * nearer;
    grain += (mid.r - 0.5) * 1.3 + (broad.r - 0.5) * 1.5 + (texture(uNoise, s * 5.3 + mid.rgb * 0.15).b - 0.36) * 1.1;

    // Red supergiants: a handful of cells as wide as the star, themselves broken into smaller ones.
    float big = 0.0;
    if (uGiant > 0.01) {
      vec3 h = s * 0.20 + (broad.rgb - 0.5) * 0.07 + (mid.rgb - 0.5) * 0.015 + vec3(uClock * 0.0007, sin(uClock * 0.004) * 0.03, 0.2);
      vec4 c1 = texture(uCells, h), c2 = texture(uCells, h * 2.7 + mid.rgb * 0.05), c3 = texture(uCells, h * 7.1 + mid.gbr * 0.08);
      big = (c1.a - 0.62) * 2.1 + (c1.r - 0.6) * 0.5 + (c2.a - 0.5) * 0.8 + (c2.r - 0.6) * 0.35 + (c3.a - 0.5) * 0.40 + (c3.r - 0.6) * 0.16 + (broad.r - 0.5) * 1.6;
      big += (texture(uNoise, s * 3.1 + mid.rgb * 0.1).r - 0.5) * 0.5 + (texture(uCells, h * 19.0).a - 0.5) * 0.22;
    }
    float contrast = mix(0.075, 0.02, hot);
    float heat = mix(grain * contrast, big * 0.115, uGiant);
    // Hot stars have no convection at the surface, only wide, faint waves.
    heat += hot * (1.0 - uGiant) * ((broad.r - 0.5) * 0.16 + (mid.b - 0.4) * 0.035);

    // Sunspots: dark umbra, penumbra combed outwards, bright faculae around.
    float spot = 1.0, plage = 0.0;
    float act = uActivity * (1.0 - uGiant) * (1.0 - hot);
    if (act > 0.0) {
      vec3 sw = s + (mid.rgb - 0.5) * 0.045 + (texture(uNoise, s * 6.0).rgb - 0.5) * 0.012;
      for (int i = 0; i < ${SPOTS}; i++) {
        vec3 c = uSpots[i].xyz; float size = uSpots[i].w * sqrt(min(act * 1.6, 1.6)) * smoothstep(float(i) / ${SPOTS}.0, float(i + 1) / ${SPOTS}.0, act * 1.25 + 0.08);
        if (size < 1e-3 || dot(s, c) < 0.7) continue;
        vec3 d = sw - c; float r = length(d) / size;
        plage += exp(-r * r * 0.09);
        if (r > 1.9) continue;
        vec3 t1 = normalize(cross(vec3(0.0, 1.0, 0.0), c)), t2 = cross(c, t1), d0 = s - c;
        vec2 a = normalize(vec2(dot(d0, t1), dot(d0, t2)) + 1e-6);
        vec3 comb = vec3(a * 1.15, length(d0) / size * 0.10 + float(i) * 0.137 - uClock * 0.0012);
        float hair = texture(uNoise, comb).b * 0.65 + texture(uNoise, comb * vec3(2.6, 2.6, 1.7)).b * 0.45;
        float edge = 1.0 + (hair - 0.45) * 0.32, inner = 0.40 + (hair - 0.45) * 0.22;
        float pen = 1.0 - smoothstep(edge - 0.07, edge + 0.05, r), umb = 1.0 - smoothstep(inner - 0.05, inner + 0.10, r);
        float k = mix(1.0, 0.865 + (hair - 0.45) * 0.17, pen);
        spot *= mix(k, 0.665 + 0.03 * mid.g, umb);
        heat *= 1.0 - 0.85 * pen;
      }
      float net = texture(uNoise, s * 4.1 + mid.rgb * 0.22).b * 0.6 + texture(uNoise, s * 11.0 + mid.gbr * 0.2).b * 0.4;
      heat += smoothstep(0.40, 0.75, net) * min(plage, 1.3) * act * mix(0.085, 0.030, mu) * step(0.9, spot);
      heat += smoothstep(0.5, 0.8, net) * 0.018 * act * (1.0 - mu * 0.6);
    }

    // Towards the edge we see higher, cooler layers: darker, and of a deeper colour (after Hestroffer and Magnan 1998).
    float m = max(mu, 0.02), edge = pow(m, mix(mix(0.72, 0.80, cool), 0.55, hot) * mix(1.0, 1.35, uGiant));
    float T = uTeff * clamp((1.0 + heat) * spot, 0.35, 1.6);
    float seen = T * mix(mix(0.80, 1.0, hot), mix(0.585, 0.565, uGiant), cool) * mix(1.0, 0.66, (1.0 - hot) * pow(1.0 - m, 1.35));
    vec3 c = blackbody(seen, mix(1.45, 1.25, cool)) * mix(vec3(1.0), vec3(1.0, 0.80, 0.70), (1.0 - hot) * (1.0 - m));
    c = mix(c, c * c * vec3(1.0, 0.94, 1.0), hot * (1.0 - 0.75 * m)) * pow(T / uTeff, mix(6.5, 7.6, cool)) * edge * uGain * (1.0 + 0.7 * hot);
    o = vec4(c * alpha, alpha);
    vec3 hit = vCenter + n * vR * e;
    vec4 clip = projectionMatrix * viewMatrix * vec4(hit, 1.0);
    gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
  }`;

const CORONA = /* glsl */ `
  ${HEAD}
  uniform vec3 cameraPosition; uniform float uCorona;
  void main() {
    vec3 rd = normalize(vWorld - cameraPosition), oc = cameraPosition - vCenter, q = oc - dot(oc, rd) * rd;
    float b = length(q) / vR, e = outline(q / max(length(q), 1e-6)), x = b / e;
    if (dot(oc, rd) > 0.0 || x < mix(0.985, 0.94, uGiant) || b > ${REACH}.0) discard;
    float hot = smoothstep(7000.0, 12000.0, uTeff);
    float sum = 0.0, fine = 0.0;
    for (int i = -2; i <= 2; i++) {
      float t = float(i) * 0.34; vec3 pos = (q + rd * t * b * vR) / vR; float r = max(length(pos), 1.0); vec3 s = toLocal(pos / r);
      // Streamers: wide at the foot, drawn out into thin rays, denser around the equator.
      vec4 a = texture(uNoise, s * vec3(0.33, 0.52, 0.33) + vec3(0.13, uClock * 0.0005, 0.4));
      vec4 h = texture(uNoise, s * 1.25 + a.rgb * 0.10 + r * 0.012 - vec3(0.0, uClock * 0.0009, 0.0));
      vec4 k = abs(i) < 2 ? texture(uNoise, s * 3.7 + a.gbr * 0.12 + r * 0.02) : h.gbra;
      float belt = mix(1.0, 0.42, smoothstep(0.35, 0.95, abs(s.y)));
      float stream = pow(smoothstep(0.36, 0.72, a.r * 0.6 + a.g * 0.25 + h.r * 0.25), 1.0 + 0.55 * r) * belt;
      float rays = mix(1.0, 0.25 + 1.6 * smoothstep(0.22, 0.75, h.b) * (0.45 + 1.1 * k.b), 0.8);
      float falloff = 0.050 * pow(r, -8.0) + 0.020 * pow(r, -2.6);
      sum += rays * (0.12 + 1.9 * stream) * falloff * (1.0 - 0.22 * abs(float(i)));
    }
    float fade = sq(1.0 - smoothstep(0.35 * ${REACH}.0, ${REACH}.0, b));
    vec3 star = blackbody(uTeff, 1.0), tint = mix(star, vec3(0.94, 0.97, 1.0), 0.45);
    vec3 c = tint * sum * fade * uCorona * mix(1.0, 0.55, hot) * (1.0 - uGiant);
    vec3 s = toLocal(q / max(length(q), 1e-6)); float h = max(x - 1.0, 0.0);
    // Chromosphere: a carpet of fine jets, pink with hydrogen light.
    float jets = texture(uNoise, s * 5.0 + vec3(0.0, uClock * 0.004, 0.0)).b, needles = texture(uNoise, s * 17.0 + vec3(uClock * 0.006)).b;
    float height = 0.0035 + 0.011 * jets * jets + 0.005 * needles;
    vec3 pink = mix(vec3(1.0, 0.20, 0.17), star, 0.25);
    c += pink * exp(-h / height) * (0.55 + 0.9 * needles) * 0.6 * (1.0 - hot) * (1.0 - uGiant) * (0.5 + uActivity);
    // Supergiants: a puffed-up, uneven atmosphere that has no clear end.
    if (uGiant > 0.01) {
      float a = texture(uNoise, s * 0.42 + h * 0.10 - uClock * 0.0008).r, p = texture(uNoise, s * 1.1 + vec3(h * 0.35) - uClock * 0.001).r;
      float puff = exp(-h / (0.03 + 0.07 * sq(smoothstep(0.35, 0.75, a)))) * 0.38 + exp(-h / 0.30) * 0.035 * smoothstep(0.3, 0.7, a);
      c += uGiant * uCorona * blackbody(uTeff * 0.52, 1.1) * puff * (0.3 + 1.4 * p) * fade;
    }
    o = vec4(c * uGain * 0.8 * uFade, 0.0);
  }`;

// Prominences: hundreds of thin plasma threads hung on magnetic arches. Real 3D curves, so they bend with the limb.
const THREAD_VERTEX = /* glsl */ `
  in vec4 aSite, aAxis, aShape, aSeed; uniform float uRadius, uSpin, uClock, uActivity, uPx; uniform vec2 uView;
  out vec4 vData; out vec3 vWorld; flat out vec3 vCenter; flat out float vR;
  ${COMMON}
  vec3 arch(float t, vec3 n, vec3 a, vec3 side) {
    float ang = t * PI, lift = pow(sin(ang), 0.8), sway = sin(ang * 2.0 + aSeed.x * TAU) * 0.16 + sin(ang * 3.0 + aSeed.z * TAU) * 0.03 + sin(uClock * 0.05 + aSeed.y * TAU + t * 5.0) * 0.012;
    vec3 p = n + a * (-cos(ang)) * aShape.x * (1.0 + 0.35 * sin(ang)) + side * (aShape.z + sway * aShape.y);
    return normalize(p) * (0.998 + aShape.y * lift * (1.0 + 0.07 * sin(ang * 5.0 + aSeed.y * TAU) * sin(ang)) * (0.94 + 0.06 * sin(uClock * 0.03 + aSite.x * 9.0)));
  }
  void main() {
    vCenter = modelMatrix[3].xyz; vR = uRadius * length(modelMatrix[0].xyz);
    vec3 n = aSite.xyz, a = normalize(aAxis.xyz - n * dot(aAxis.xyz, n)), side = cross(n, a);
    float t = position.x; vec3 p = arch(t, n, a, side), d = arch(t + 0.01, n, a, side) - p;
    p.xz = rot(-uSpin) * p.xz; d.xz = rot(-uSpin) * d.xz;
    vec4 w = modelMatrix * vec4(p * uRadius, 1.0); vec3 dw = normalize(mat3(modelMatrix) * d), view = normalize(w.xyz - cameraPosition);
    float dist = length(w.xyz - cameraPosition), pixel = dist * 2.0 / (projectionMatrix[1][1] * uView.y);
    float width = vR * aShape.w * (0.6 + 0.8 * sin(t * PI)), wide = max(width, pixel * 0.75), thin = saturate(0.0032 / aShape.w);
    w.xyz += normalize(cross(view, dw)) * position.y * wide;
    vWorld = w.xyz; vData = vec4(t, position.y, aSeed.z, aSite.w * width / wide * mix(0.22, 1.0, thin));
    gl_Position = projectionMatrix * viewMatrix * w;
    if (uActivity * 1.3 + 0.1 < aSeed.w) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }`;

const THREAD = /* glsl */ `
  precision highp float; precision highp sampler3D;
  in vec4 vData; in vec3 vWorld; flat in vec3 vCenter; flat in float vR; out vec4 o;
  uniform sampler3D uNoise; uniform vec3 cameraPosition; uniform float uClock, uTeff, uGiant, uGain, uFade;
  ${COMMON}${COLOR}
  void main() {
    // Threads in front of the bright disc are lost in its light; those behind it are hidden.
    vec3 rd = normalize(vWorld - cameraPosition), oc = cameraPosition - vCenter; float x = length(oc - dot(oc, rd) * rd) / vR;
    float show = smoothstep(0.992, 1.004, x);
    if (show <= 0.0) discard;
    float flow = texture(uNoise, vec3(vData.x * 0.9 - uClock * 0.004, vData.z * 5.0, vData.z * 11.0)).b;
    float part = smoothstep(0.42, 0.62, texture(uNoise, vec3(vData.x * 0.33 + uClock * 0.0008, vData.z * 3.0, 0.7)).r); // most threads show only a part of their arch
    float knots = texture(uNoise, vec3(vData.x * 2.7 - uClock * 0.009, vData.z * 9.0, 0.3)).a;
    float body = exp(-vData.y * vData.y * 3.5) * (1.0 - vData.y * vData.y);
    float k = body * show * vData.w * (0.04 + 2.6 * flow * flow * flow + 1.1 * knots * flow) * (0.10 + 1.7 * part) * (1.0 - uGiant) * (1.0 - smoothstep(7000.0, 11000.0, uTeff));
    vec3 c = mix(vec3(1.0, 0.09, 0.10), mix(vec3(1.0, 0.28, 0.23), blackbody(uTeff, 1.0), 0.3), saturate(flow * 1.2 - 0.35));
    o = vec4(c * k * uGain * uFade * 0.5, 0.0);
  }`;

const cache = new WeakMap(); // one cell texture per scene, shared by its stars

/**
 * A living star. radius: scene units. teff: kelvin. activity: 0 (quiet) .. 1 (many spots and prominences).
 * giant: 0 .. 1, how much it is a bloated red (super)giant: few huge convection cells and a fuzzy edge.
 * gain: brightness of the centre of the disc. corona: strength of the corona, 0 hides it.
 * fade (through set): opacity of the whole star.
 * Drawn as transparent planes that write depth. Use group.renderOrder to place it among volumes.
 */
export function createStar(ctx, { radius = 1, teff = 5772, activity = 0.5, giant = 0, gain = 1.5, corona = 1, seed = 3 } = {}) {
  const group = new THREE.Group(), rnd = random(seed);
  if (!cache.has(ctx)) cache.set(ctx, ctx.bake3D({ size: ctx.quality.tier === 'high' ? 128 : 96, glsl: CELLS }));
  const spots = Array.from({ length: SPOTS }, () => new THREE.Vector4());
  for (let i = 0; i < SPOTS; i += 2) {
    // Spots come in pairs, in two belts on each side of the equator.
    const lat = (i % 4 ? -1 : 1) * rnd.range(0.12, 0.55), lon = (i / SPOTS) * TAU * 2.4 + rnd.range(0, 0.8), size = 0.045 + 0.075 * rnd() ** 2;
    const put = (v, la, lo, s) => v.set(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo), s);
    put(spots[i], lat, lon, size);
    put(spots[i + 1], lat + rnd.range(-0.05, 0.05), lon + size * 2.1 + rnd.range(0.03, 0.09), size * rnd.range(0.3, 0.65));
  }
  const uniforms = {
    uRadius: { value: radius }, uTeff: { value: teff }, uActivity: { value: activity }, uGiant: { value: giant }, uGain: { value: gain }, uCorona: { value: corona }, uFade: { value: 1 },
    uClock: { value: 0 }, uSpin: { value: 0 }, uSpots: { value: spots }, uNoise: { value: ctx.noise }, uCells: { value: cache.get(ctx) },
    uPx: ctx.uPx, uView: { value: new THREE.Vector2(1440, 900) },
  };
  const plane = new THREE.BufferGeometry();
  plane.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  plane.setIndex([0, 1, 2, 0, 2, 3]);
  const material = (vertexShader, fragmentShader, extra) => new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `precision highp float; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform vec3 cameraPosition;\n${vertexShader}`, fragmentShader, ...extra,
  });
  const part = (geometry, mat, order) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.frustumCulled = false; mesh.renderOrder = order;
    group.add(mesh); ctx.own(mat);
    return mesh;
  };
  const facing = `in vec3 position;${FACING_VERTEX}`;
  const halo = part(plane, material(facing, CORONA, { uniforms: { ...uniforms, uReach: { value: REACH } } }), 1);
  part(plane, material(facing, SURFACE, { uniforms: { ...uniforms, uReach: { value: 1.2 } }, depthWrite: true }), 2);

  const segments = 44, strip = new THREE.InstancedBufferGeometry(), at = [], index = [];
  for (let i = 0; i <= segments; i++) at.push(i / segments, -1, 0, i / segments, 1, 0);
  for (let i = 0; i < segments; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  strip.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); strip.setIndex(index);
  const site = [], axis = [], shape = [], seeds = [];
  for (let s = 0; s < SITES; s++) {
    const y = rnd.range(-0.75, 0.75), lon = (s / SITES) * TAU * 1.618 * 3, r = Math.sqrt(1 - y * y), n = [Math.cos(lon) * r, y, Math.sin(lon) * r];
    const dir = [rnd.range(-1, 1), rnd.range(-0.5, 0.5), rnd.range(-1, 1)], tall = 0.05 + 0.17 * rnd() ** 1.6, half = tall * rnd.range(0.55, 1.5), depth = rnd.range(0.05, 0.22);
    const threads = ctx.quality.count(110);
    for (let i = 0; i < threads; i++) {
      const u = rnd() * 2 - 1, k = 0.35 + 0.65 * Math.sqrt(rnd());
      site.push(...n, (0.25 + 0.75 * rnd() ** 2) * 0.8);
      axis.push(dir[0] + rnd.normal() * 0.07, dir[1] + rnd.normal() * 0.07, dir[2] + rnd.normal() * 0.07, 0);
      shape.push(half * k * rnd.range(0.7, 1.3), tall * k * (1 - 0.35 * u * u) * rnd.range(0.6, 1.1), u * depth, 0.0022 + 0.026 * rnd() ** 4);
      seeds.push(rnd(), rnd(), rnd(), s / SITES);
    }
  }
  const instanced = (name, data) => strip.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(data), 4));
  instanced('aSite', site); instanced('aAxis', axis); instanced('aShape', shape); instanced('aSeed', seeds);
  strip.instanceCount = site.length / 4;
  const threads = part(strip, material(`in vec3 position;${THREAD_VERTEX}`, THREAD, { uniforms, side: THREE.DoubleSide }), 3);
  ctx.own(plane, strip);

  const size = new THREE.Vector4();
  const star = {
    group, uniforms,
    set(v) {
      const put = (name, x) => { if (x !== undefined) uniforms[name].value = x; };
      put('uRadius', v.radius); put('uTeff', v.teff); put('uActivity', v.activity); put('uGiant', v.giant); put('uGain', v.gain); put('uCorona', v.corona); put('uFade', v.fade);
      group.visible = uniforms.uFade.value > 0;
      halo.visible = uniforms.uCorona.value > 0;
      threads.visible = uniforms.uActivity.value > 0 && uniforms.uGiant.value < 0.95 && uniforms.uTeff.value < 11000;
      return star;
    },
    /** time in seconds. Rotation is slow and never needed for the picture to be right. */
    update({ time = 0 } = {}) {
      uniforms.uClock.value = time; uniforms.uSpin.value = time * 0.006;
      ctx.renderer.getCurrentViewport(size); uniforms.uView.value.set(size.z, size.w);
    },
    dispose() { group.removeFromParent(); group.children.forEach((m) => m.material.dispose()); plane.dispose(); strip.dispose(); },
  };
  return star.set({});
}
