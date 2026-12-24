// The stars drawn one by one. Their places are drawn at random on the graphics card, from the same map as the light and the dust.
import * as THREE from 'three';
import { COMMON, NOISE, COLOR, STAR } from '../../engine/glsl.js';
import { BAR, MAP_HALF } from './map.js';
import { REWIND } from './volume.js';
import { SUN_RADIUS } from './arms.js';

const WIDTH = 512, GLOBULARS = 150;
const MAP_UV = `* ${(0.5 / MAP_HALF).toFixed(7)} + 0.5`;

const PLACE = /* glsl */ `
${COMMON}${NOISE}${BAR}
layout(location = 0) out vec4 outPlace; layout(location = 1) out vec4 outKind;
uniform sampler2D uMap;
float serial;
vec3 next() { serial += 1.0; return clamp(hash33(vec3(gl_FragCoord.xy, serial)), 1e-6, 1.0 - 1e-6); }
float normal(vec2 h) { return sqrt(-2.0 * log(h.x)) * cos(TAU * h.y); }
float layer(float h, float x) { x = x * 2.0 - 1.0; return -sign(x) * h * log(1.0 - abs(x) * 0.999); }
void main() {
  serial = 0.0;
  float id = floor(gl_FragCoord.y) * ${WIDTH}.0 + floor(gl_FragCoord.x), pick = hash13(vec3(gl_FragCoord.xy, 0.5));
  vec3 p = vec3(0.0), h = next(); float T = 4200.0, L = 0.0;
  if (id < ${GLOBULARS}.0) {                                  // globular clusters: a sparse golden halo
    float r = 2.5 * pow(1.0 - h.x * 0.985, -0.72), c = h.y * 2.0 - 1.0;
    p = r * vec3(sqrt(1.0 - c * c) * cos(TAU * h.z), c, sqrt(1.0 - c * c) * sin(TAU * h.z)); T = 4300.0 + 900.0 * next().x; L = 0.16 + 0.5 * next().y * next().z;
  } else if (pick < 0.05) {                                   // more detail around the Sun, where the camera starts
    float r = 6.0 * pow(h.x, 0.6); vec3 d = normalize(vec3(normal(next().xy), normal(next().xy), normal(next().xy)));
    p = vec3(0.0, 0.0, ${SUN_RADIUS.toFixed(1)}) + d * r; p.y *= 0.22; T = 3900.0 + 9000.0 * pow(next().x, 2.4); L = -0.0012 * pow(next().y, -1.0); // negative: seen from nearby only
  } else if (pick < 0.46) {                                   // young stars, where the map is bright
    for (int i = 0; i < 40; i++) {
      h = next(); float R = 52.0 * sqrt(h.x), a = TAU * h.y; p = vec3(R * cos(a), 0.0, R * sin(a));
      if (textureLod(uMap, p.xz ${MAP_UV}, 0.0).r > h.z * 1.6) break;
    }
    h = next(); p.y = layer(0.22, h.x); T = 6500.0 + 17000.0 * pow(h.y, 2.0); L = 0.014 * pow(h.z, -0.62);
  } else if (pick < 0.475) {                                  // glowing hydrogen
    for (int i = 0; i < 60; i++) {
      h = next(); float R = 50.0 * sqrt(h.x), a = TAU * h.y; p = vec3(R * cos(a), 0.0, R * sin(a));
      if (textureLod(uMap, p.xz ${MAP_UV}, 0.0).b > 0.12 + h.z * 1.5) break;
    }
    h = next(); p.y = layer(0.12, h.x); T = 0.0; L = 0.04 * pow(h.y, -0.6);
  } else if (pick < 0.56) {                                   // bulge and bar
    vec3 g = vec3(normal(next().xy), normal(next().xy), normal(next().xy)); h = next();
    float inBar = step(0.5, h.x); vec3 b = mix(g * vec3(3.0, 1.9, 1.7) * (0.35 + 0.9 * h.y), vec3((h.y * 2.0 - 1.0) * 14.0, g.y * 0.6, g.z * 1.3), inBar);
    p = vec3(BAR_AXIS.x * b.x - BAR_AXIS.y * b.z, b.y, BAR_AXIS.y * b.x + BAR_AXIS.x * b.z);
    T = 3500.0 + 1300.0 * h.z; L = 0.0025 * pow(next().x, -0.5);
  } else {                                                    // old disc
    for (int i = 0; i < 12; i++) {
      h = next(); float R = -8.8 * log(h.x * h.y), a = TAU * h.z; p = vec3(R * cos(a), 0.0, R * sin(a));
      if (R < 56.0 && 0.35 + textureLod(uMap, p.xz ${MAP_UV}, 1.0).a > 1.3 * next().x) break;
    }
    h = next(); p.y = layer(0.75, h.x); T = 3400.0 + 2900.0 * h.y * h.y; L = 0.004 * pow(h.z, -0.55);
  }
  outPlace = vec4(p, clamp(L, -3.0, 3.0)); outKind = vec4(T, next());
}`;

const VERTEX = /* glsl */ `
precision highp sampler2D;
uniform sampler2D uPlace, uKind, uMap; uniform float uPx, uGain, uDust, uMelt, uStream, uFade, uFog; uniform vec3 uGlow, uEye;
out vec3 vColor; out float vCore;
${COMMON}${NOISE}${COLOR}${STAR}${REWIND}
void main() {
  ivec2 cell = ivec2(gl_VertexID % ${WIDTH}, gl_VertexID / ${WIDTH});
  vec4 place = texelFetch(uPlace, cell, 0), kind = texelFetch(uKind, cell, 0);
  vec3 p = place.xyz + (hash33i(ivec3(cell, 3)) - 0.5) * 0.03;           // hides the rounding of 16-bit positions
  bool gas = kind.x < 1.0;
  float R = length(p.xz);
  float go = smoothstep(0.0, 1.0, saturate(uStream * 1.9 - 0.65 * (1.0 - saturate(R / 45.0)) - 0.25 * kind.y));
  p.xz = turned(p.xz, -turnBack(R) - go * (0.9 - 0.012 * R));
  // Streaming out: every star leaves the disc along a widening spiral and joins the glow.
  vec3 far = normalize(vec3(p.x, mix(kind.z * 2.0 - 1.0, sin(atan(p.x, p.z) * 3.0 + R * 0.22), 0.6) * (18.0 + R), p.z) + 1e-3) * (30.0 + 130.0 * pow(kind.w, 0.6));
  p = mix(p, far, go * go);
  vec4 view = viewMatrix * vec4(p, 1.0);
  float d = max(-view.z, 0.02);
  gl_Position = projectionMatrix * view;
  vec2 ndc = abs(gl_Position.xy / gl_Position.w);
  if (view.z > -0.02 || max(ndc.x, ndc.y) > 1.03) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // Dust between the star and the eye, sampled along the part of the path that lies in the disc.
  vec3 toEye = uEye - p; float len = length(toEye); vec3 dir = toEye / len;
  float reach = min(len, 1.1 / max(abs(dir.y), 0.03)), tau = 0.0;
  for (int i = 0; i < 3; i++) {
    float t = reach * (float(i) + 0.5) / 3.0; vec3 q = p + dir * t;
    tau += textureLod(uMap, q.xz ${MAP_UV}, 0.5).g * exp(-abs(q.y) / 0.3) / 0.6 * reach / 3.0;
  }
  tau *= uDust * (1.0 - uMelt);
  float flux = (place.w < 0.0 ? -place.w * exp(-0.2 * length(uEye - vec3(0.0, 0.0, ${SUN_RADIUS.toFixed(1)}))) : place.w) * uGain * 6400.0 / (d * d + 2.0) * exp(-uFog * len * 0.6) * (1.0 + 4.5 * go) * uFade;
  flux = flux / (1.0 + flux * 0.12);
  if (gas) flux *= 1.0 - uMelt;
  gl_PointSize = starSize(flux * exp(-tau * 0.62), uPx, vCore);
  vec3 c = gas ? vec3(1.0, 0.16, 0.25) : blackbody(kind.x, 1.35);
  vColor = mix(c, uGlow / uGlow.r, max(go, uMelt * 0.6)) * exp(-min(tau, 1.3) * vec3(0.0, 0.32, 0.75));
}`;

/** The pass that draws lots for the places of the stars. */
export const placePass = (ctx) => ctx.pass({ fragment: PLACE, uniforms: { uMap: { value: null } } });

export function createStars(ctx, pass, map, uniforms) {
  const count = ctx.quality.count(230000), rows = Math.ceil(count / WIDTH);
  const target = ctx.target(WIDTH, rows, { count: 2, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  pass.uniforms.uMap.value = map;
  pass.render(ctx.renderer, target);
  ctx.renderer.setRenderTarget(null);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Uint8Array(count * 3), 3)); // only tells three how many points to draw
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    uniforms: { ...uniforms, uPlace: { value: target.textures[0] }, uKind: { value: target.textures[1] }, uMap: { value: map }, uPx: ctx.uPx },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      precision highp float; in vec3 vColor; in float vCore; out vec4 o; ${STAR}
      void main() { o = vec4(vColor * starShape(gl_PointCoord, vCore), 1.0); }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  ctx.own(geometry, material);
  return points;
}
