// Face-on map of the disc, drawn once on the graphics card.
// R: light of young stars. G: dust (optical depth through the disc in green light). B: glowing hydrogen. A: ripple of the old stars.
import * as THREE from 'three';
import { COMMON, NOISE } from '../../engine/glsl.js';
import { ARM_COLUMNS, ARM_COUNT, BETA_MAX, BETA_MIN, armTexture } from './arms.js';

/** Half side of the square covered by the map. */
export const MAP_HALF = 60;

/** Shared with the volume and the stars: the bar points 27 degrees away from the Sun-centre line. */
export const BAR = /* glsl */ `
const vec2 BAR_AXIS = vec2(-0.45399, 0.89101);
vec2 toBar(vec2 xz) { return vec2(dot(xz, BAR_AXIS), dot(xz, vec2(-BAR_AXIS.y, BAR_AXIS.x))); } // y > 0: side the bar moves to
`;

const FRAGMENT = /* glsl */ `
${COMMON}${NOISE}${BAR}
out vec4 o; uniform sampler2D uArms;
// Same noises as fbm() and ridged(), but the loops step by a uniform: the driver cannot unroll them, and compiling takes half the time.
uniform int uOne;
float mist(vec3 p, int octaves) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < octaves; i += uOne) { s += a * gnoise(p); p = _ROT * p * 2.03 + 17.3; a *= 0.5; }
  return s;
}
float threads(vec3 p, int octaves) {
  float a = 0.5, s = 0.0, w = 1.0;
  for (int i = 0; i < octaves; i += uOne) { float n = 1.0 - abs(gnoise(p)); n *= n; s += a * n * w; w = clamp(n * 1.6, 0.0, 1.0); p = _ROT * p * 2.07 + 11.1; a *= 0.5; }
  return s;
}
float lnR, beta;
// Coordinates that follow a spiral of a given pitch: noise becomes streaks along it, without any seam. k: detail across, m: detail along.
vec3 along(float cotPitch, float k, float m) { float s = beta + lnR * cotPitch; return vec3(cos(s) * k, sin(s) * k, lnR * m); }
vec4 arm(int row, float b) {
  float c = (b - ${(BETA_MIN * Math.PI / 180).toFixed(5)}) * ${((ARM_COLUMNS - 1) / ((BETA_MAX - BETA_MIN) * Math.PI / 180)).toFixed(5)};
  if (c < 0.0 || c > float(${ARM_COLUMNS - 2})) return vec4(0.0);
  int i = int(c); return mix(texelFetch(uArms, ivec2(i, row), 0), texelFetch(uArms, ivec2(i + 1, row), 0), fract(c));
}
// Scattered round knots: random sizes, one candidate per cell.
float knots(vec2 p, float keep, float seed) {
  vec2 c = floor(p); float s = 0.0;
  for (int y = -1; y <= 1; y += uOne) for (int x = -1; x <= 1; x += uOne) {
    vec2 q = c + vec2(x, y); vec3 h = hash33(vec3(q, seed));
    if (h.z > keep) continue;
    float size = mix(0.1, 0.42, pow(h.z / keep, 3.0)); vec2 d = p - q - 0.2 - 0.6 * h.xy;
    s += exp(-dot(d, d) / (size * size)) * (0.35 + size * 2.0);
  }
  return s;
}
void main() {
  vec2 xz = (vUv * 2.0 - 1.0) * ${MAP_HALF.toFixed(1)};
  float R0 = length(xz);
  if (R0 > 59.0) { o = vec4(0.0); return; }
  // Large and small wobbles, so that no arm is a perfect curve.
  vec2 wob = vec2(mist(vec3(xz * 0.055, 3.0), 3), mist(vec3(xz * 0.055, 9.0), 3)) * 2.6 + vec2(mist(vec3(xz * 0.32, 5.0), 4), mist(vec3(xz * 0.32, 15.0), 4)) * 0.75;
  vec2 q = xz + wob * smoothstep(3.0, 18.0, R0);
  float R = length(q); lnR = log(max(R, 0.3)); beta = atan(-q.x, q.y);

  float young = 0.0, lane = 0.0, old = 0.0, spur = 0.0, birth = 0.0;
  for (int a = 0; a < ${ARM_COUNT}; a += uOne) for (int k = -1; k <= 1; k += uOne) {
    float b = beta + TAU * float(k); vec4 t = arm(a, b);
    if (t.y + t.z <= 0.0) continue;
    float Ra = exp(t.x), d = (R - Ra) * 0.97, w = 0.55 + 0.034 * Ra;
    if (abs(d) > w * 6.0) continue;
    // Strength varies along every arm: bright stretches, near gaps.
    float vary = 0.62 + 1.1 * gnoise(vec3(b * 2.3, float(a) * 7.3, 1.0)) + 0.5 * gnoise(vec3(b * 6.1, float(a) * 7.3, 4.0)); vary = clamp(vary, 0.12, 1.6);
    float edge = d < 0.0 ? exp(-sq(d / (w * 0.62))) : exp(-pow(d / (w * 1.35), 1.5)); // sharp inside, trailing off outside
    young += t.y * vary * edge;
    birth += t.y * vary * exp(-sq((d + w * 0.1) / (w * 0.5)));
    lane += t.z * (0.55 + 0.45 * vary) * exp(-sq((d + w * 0.62) / (w * 0.3)));
    spur += t.z * smoothstep(-w, 0.0, d) * exp(-max(d, 0.0) / (w * 2.0));
    old += t.w * exp(-sq(d / (w * 1.5)));
  }

  // Dust: streaks along the arms, feathers leaving them at a steeper angle, and a net of fine clouds.
  float streak = threads(along(4.3, 6.0, 34.0) + 2.0 + 0.5 * mist(vec3(q * 0.3, 8.0), 3), 6);
  float feather = threads(along(1.1, 8.0, 9.0) + 31.0 + 0.45 * mist(vec3(q * 0.35, 18.0), 3), 5);
  float net = threads(vec3(q * 0.55, 21.0), 6);
  float soft = mist(vec3(q * 0.16, 40.0), 4);
  float fine = mist(vec3(xz * 1.7, 11.0), 5);
  float disc = smoothstep(4.0, 17.0, R) * exp(-sq(max(R - 18.0, 0.0) / 23.0));
  float thread = smoothstep(0.34, 0.85, mix(net * 1.05, streak * 0.75 + net * 0.35, smoothstep(12.0, 24.0, R)) + soft * 0.25);
  float dust = disc * (lane * (0.55 + 2.7 * smoothstep(0.25, 0.85, streak * 0.6 + net * 0.45))
    + spur * 1.7 * smoothstep(0.42, 0.9, feather + soft * 0.3) + thread * 0.85 + 0.10 + 0.25 * max(soft, 0.0));

  // Dust lanes of the bar: two thin curved lines on its leading sides, meeting in a small ring around the centre.
  vec2 bar = toBar(xz + wob * 0.25); float side = sign(bar.x), u = abs(bar.x);
  float curve = 0.35 + 1.75 * smoothstep(0.5, 6.0, u) - 0.5 * smoothstep(8.0, 15.0, u);
  float v = bar.y * side - curve, wv = 0.16 + 0.022 * u;
  float barDust = exp(-sq(v / wv)) * smoothstep(0.4, 1.4, u) * (1.0 - smoothstep(13.0, 17.0, u)) * (0.6 + 1.3 * net);
  barDust += 0.4 * smoothstep(0.5, 0.9, feather * 0.6 + net * 0.6) * exp(-sq(v / 1.8)) * smoothstep(1.0, 4.0, u) * (1.0 - smoothstep(11.0, 16.0, u));
  float ring = exp(-sq((length(bar * vec2(1.0, 1.35)) - 0.85) / 0.2));
  dust += barDust * 1.1 + ring * (0.12 + 0.35 * net);
  dust *= 1.0 + 0.9 * fine;

  // Young stars: clumps within clumps.
  float clump = mist(vec3(q * 0.42, 60.0), 5), cloud = smoothstep(-0.25, 0.5, clump);
  float assoc = knots(xz * 0.8, 0.5, 1.0) * 0.5 + knots(xz * 1.9 + 7.0, 0.55, 2.0) * 0.45 + knots(xz * 4.6 + 3.0, 0.5, 3.0) * 0.35;
  float outer = exp(-R / 17.0) * smoothstep(3.0, 17.0, R) * (1.0 - smoothstep(42.0, 56.0, R + soft * 9.0));
  float streaks = smoothstep(0.25, 0.85, threads(along(2.2, 9.0, 16.0) + 77.0 + 0.5 * mist(vec3(q * 0.5, 28.0), 4), 5));
  float grain = mist(vec3(xz * 3.1, 71.0), 5), dusted = exp(4.2 * grain + 1.4 * fine) * 0.85;   // star clouds: bright specks on a dim ground
  float light = young * (0.36 + 1.25 * cloud * cloud + 0.4 * streaks * cloud) + 0.085 * (0.3 + cloud) * (0.5 + streaks);
  light *= (0.8 + 1.8 * assoc * cloud) * dusted;
  light *= outer * 6.4;
  light += ring * 0.7 + exp(-R0 * 2.2) * 0.6;

  // Hydrogen glows where massive stars are being born: just outside the dust lane.
  float hii = birth * outer * cloud * (knots(xz * 1.15 + 30.0, 0.30, 5.0) * 1.2 + knots(xz * 2.7 + 11.0, 0.34, 6.0)) * (0.5 + 1.2 * max(net + fine, 0.0)) * 9.0;
  o = vec4(max(light, 0.0), max(dust, 0.0), max(hii, 0.0), old);
}`;

/** The pass that draws the map. Made apart so that every shader of the scene can compile at the same time. */
export const mapPass = (ctx) => ctx.pass({ fragment: FRAGMENT, uniforms: { uOne: { value: 1 }, uArms: { value: ctx.own(armTexture()) } } });

/** Drawn in tiles, one per turn of the event loop, so that nothing on the page stutters. */
export async function drawMap(ctx, pass) {
  const size = { high: 3072, mid: 2048, low: 1024 }[ctx.quality.tier], tiles = 6, part = Math.ceil(size / tiles);
  const target = ctx.target(size, size, { minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 });
  target.scissorTest = true;
  for (let i = 0; i < tiles * tiles; i++) {
    target.scissor.set((i % tiles) * part, Math.floor(i / tiles) * part, part, part);
    target.texture.generateMipmaps = i === tiles * tiles - 1;
    pass.render(ctx.renderer, target);
    ctx.renderer.setRenderTarget(null);
    await new Promise((next) => setTimeout(next));
  }
  return { texture: target.texture, size };
}
