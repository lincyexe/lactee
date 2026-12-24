import * as THREE from 'three';
import { Pass, hdrTarget } from './passes.js';
import { COMMON, TONEMAP } from './glsl.js';

const LEVELS = 7;

/** Default finish. A scene overrides any of these through `scene.look`. */
export const LOOK = {
  exposure: 1,      // multiplier before tone mapping
  bloom: 0.55,      // glow strength
  spread: 0.72,     // 0 = tight glow, 1 = wide glow
  vignette: 0.28,
  saturation: 1.06,
  grain: 0.018,
};

/** Bloom, exposure, tone mapping, vignette, grain and dithering. */
export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    this.mips = [];
    this.down = new Pass({
      uniforms: { uMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } },
      fragment: /* glsl */ `
        out vec4 o; uniform sampler2D uMap; uniform vec2 uTexel; uniform float uFirst;
        vec3 s(float x, float y) { return min(texture(uMap, vUv + uTexel * vec2(x, y)).rgb, vec3(400.0)); }
        float k(vec3 c) { return uFirst > 0.5 ? 1.0 / (1.0 + max(c.r, max(c.g, c.b)) * 0.25) : 1.0; } // calms lone hot pixels
        void main() {
          vec3 a = s(-2., 2.), b = s(0., 2.), c = s(2., 2.), d = s(-2., 0.), e = s(0., 0.), f = s(2., 0.), g = s(-2., -2.), h = s(0., -2.), i = s(2., -2.);
          vec3 j = s(-1., 1.), l = s(1., 1.), m = s(-1., -1.), n = s(1., -1.);
          vec3 A = (j + l + m + n) * 0.25, B = (a + b + d + e) * 0.25, C = (b + c + e + f) * 0.25, D = (d + e + g + h) * 0.25, E = (e + f + h + i) * 0.25;
          float ka = k(A) * 0.5, kb = k(B) * 0.125, kc = k(C) * 0.125, kd = k(D) * 0.125, ke = k(E) * 0.125;
          o = vec4((A * ka + B * kb + C * kc + D * kd + E * ke) / (ka + kb + kc + kd + ke), 1.0);
        }`,
    });
    this.up = new Pass({
      uniforms: { uMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uK: { value: 1 } },
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, transparent: true,
      fragment: /* glsl */ `
        out vec4 o; uniform sampler2D uMap; uniform vec2 uTexel; uniform float uK;
        vec3 s(float x, float y) { return texture(uMap, vUv + uTexel * vec2(x, y)).rgb; }
        void main() {
          vec3 c = s(0., 0.) * 4. + (s(-1., 0.) + s(1., 0.) + s(0., -1.) + s(0., 1.)) * 2. + s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.);
          o = vec4(c / 16. * uK, 1.0);
        }`,
    });
    this.mix = new Pass({
      uniforms: { uA: { value: null }, uB: { value: null }, uK: { value: 0 } },
      fragment: 'out vec4 o; uniform sampler2D uA, uB; uniform float uK; void main() { o = mix(texture(uA, vUv), texture(uB, vUv), uK); }',
    });
    this.final = new Pass({
      uniforms: {
        uMap: { value: null }, uGlow: { value: null }, uBloom: { value: 0 }, uExposure: { value: 1 }, uVignette: { value: 0 }, uSaturation: { value: 1 },
        uGrain: { value: 0 }, uVeil: { value: new THREE.Vector4() }, uFrom: { value: new THREE.Vector2(0.5, 0.5) }, uSeed: { value: 0 }, uAspect: { value: 1 },
      },
      fragment: /* glsl */ `
        out vec4 o; uniform sampler2D uMap, uGlow; uniform float uBloom, uExposure, uVignette, uSaturation, uGrain, uSeed, uAspect; uniform vec4 uVeil; uniform vec2 uFrom;
        ${COMMON}${TONEMAP}
        float h(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        void main() {
          vec3 c = texture(uMap, vUv).rgb + texture(uGlow, vUv).rgb * uBloom;
          vec2 q = (vUv - 0.5) * vec2(min(uAspect, 1.6), 1.0);
          c *= uExposure * (1.0 - uVignette * smoothstep(0.25, 1.05, length(q)));
          float k = uVeil.a;
          if (uVeil.r > 0.0) { // light: it grows out of the subject until it fills the picture
            vec2 wide = vec2(uAspect, 1.0);
            k = smoothstep(0.0, 1.0, k * 2.3 - 1.3 * length((vUv - uFrom) * wide) / length(max(uFrom, 1.0 - uFrom) * wide));
          }
          c = mix(c, uVeil.rgb, k);
          c = aces(c);
          c = saturate(mix(vec3(luma(c)), c, uSaturation));
          c = toSrgb(c);
          vec2 p = gl_FragCoord.xy + uSeed * 61.7;
          float n = h(p) + h(p + 17.13) - 1.0;                    // triangular noise: hides banding in dark gradients
          c += n * (1.0 / 255.0 + uGrain * (0.25 + luma(c)) * (1.0 - luma(c) * 0.6));
          o = vec4(c, 1.0);
        }`,
    });
  }

  setSize(w, h) {
    this.W = w; this.H = h;
    this.mips.forEach((t) => t.dispose());
    this.mips = [];
    for (let i = 0; i < LEVELS; i++) {
      w = Math.max(2, w >> 1); h = Math.max(2, h >> 1);
      this.mips.push(hdrTarget(w, h));
    }
    this.blend?.dispose(); this.blend = hdrTarget(this.W, this.H);
    this.renderer.initRenderTarget(this.blend);
  }

  /** The cross-fade is first needed in the middle of a move: its shader is prepared with the first scene. */
  compile() { return this.renderer.compileAsync(this.mix.scene, new THREE.Camera()); }

  /** Cross-fade of two pictures. Returns the target that holds the result. */
  combine(a, b, k) {
    const u = this.mix.uniforms;
    u.uA.value = a.texture; u.uB.value = b.texture; u.uK.value = k;
    this.mix.render(this.renderer, this.blend);
    return this.blend;
  }

  render(source, look, { veil, shift = [0, 0], seed = 0 } = {}) {
    const r = this.renderer, d = this.down.uniforms, u = this.up.uniforms;
    let from = source;
    this.mips.forEach((mip, i) => {
      d.uMap.value = from.texture; d.uTexel.value.set(1 / from.width, 1 / from.height); d.uFirst.value = i === 0 ? 1 : 0;
      this.down.render(r, mip); from = mip;
    });
    for (let i = this.mips.length - 1; i > 0; i--) {
      const mip = this.mips[i];
      u.uMap.value = mip.texture; u.uTexel.value.set(1 / mip.width, 1 / mip.height); u.uK.value = look.spread;
      this.up.render(r, this.mips[i - 1]);
    }
    const f = this.final.uniforms;
    f.uMap.value = source.texture; f.uGlow.value = this.mips[0].texture;
    // Keep the overall glow energy stable whatever the spread.
    const total = (1 - look.spread ** LEVELS) / (1 - Math.min(look.spread, 0.999));
    f.uBloom.value = look.bloom / total; f.uExposure.value = look.exposure; f.uVignette.value = look.vignette;
    f.uSaturation.value = look.saturation; f.uGrain.value = look.grain; f.uSeed.value = seed % 97; f.uAspect.value = source.width / source.height;
    if (veil) f.uVeil.value.set(...veil); else f.uVeil.value.set(0, 0, 0, 0);
    f.uFrom.value.set(0.5 + shift[0] / 2, 0.5 + shift[1] / 2);
    this.final.render(r, null);
  }
}
