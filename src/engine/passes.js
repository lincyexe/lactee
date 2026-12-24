import * as THREE from 'three';
import { COMMON, NOISE } from './glsl.js';

const TRIANGLE = new THREE.BufferGeometry();
TRIANGLE.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const FLAT = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

export const FULLSCREEN_VERTEX = /* glsl */ `
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export function fullscreenMesh(material) {
  const mesh = new THREE.Mesh(TRIANGLE, material);
  mesh.frustumCulled = false;
  return mesh;
}

/** A fragment shader drawn over a whole target. `fragment` declares its own outputs. */
export class Pass {
  constructor({ fragment, uniforms = {}, defines = {}, ...material }) {
    this.uniforms = uniforms;
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: `precision highp float;\nprecision highp sampler3D;\nin vec2 vUv;\n${fragment}`,
      uniforms, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...material,
    });
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.add(fullscreenMesh(this.material));
  }
  render(renderer, target, layer = 0) {
    renderer.setRenderTarget(target, layer);
    renderer.render(this.scene, FLAT);
  }
  dispose() { this.material.dispose(); }
}

export function hdrTarget(w, h, options = {}) {
  return new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.NoColorSpace,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false, ...options,
  });
}

const breath = () => new Promise((ok) => setTimeout(ok));

/**
 * Textures drawn once on the GPU. The texture exists at once, its content comes with run():
 * the shader is compiled in the background, then the slices are drawn a few at a time, so that the page never freezes.
 */
class Bake {
  constructor(target, pass, slices = 1, slice = null) { Object.assign(this, { target, pass, slices, slice }); }
  one(renderer, z) { if (this.slice) this.slice.value = (z + 0.5) / this.slices; this.pass.render(renderer, this.target, z); }
  compile(renderer) { return renderer.compileAsync(this.pass.scene, FLAT); }
  async draw(renderer) {
    for (let z = 0; z < this.slices;) {
      const previous = renderer.getRenderTarget();
      for (const start = performance.now(), stop = z + 12; z < Math.min(stop, this.slices) && performance.now() - start < 5; z++) this.one(renderer, z);
      renderer.setRenderTarget(previous);
      await breath();
    }
    this.pass.dispose();
  }
  async run(renderer) { await this.compile(renderer); await this.draw(renderer); }
}

/** `vec4 bake(vec2 uv)`, once. */
export function bake2D({ size, glsl, uniforms = {}, byte = false, mipmaps = true, wrap = 'repeat', defines }) {
  const [w, h] = Array.isArray(size) ? size : [size, size];
  const wrapping = wrap === 'repeat' ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  const target = hdrTarget(w, h, {
    type: byte ? THREE.UnsignedByteType : THREE.HalfFloatType, wrapS: wrapping, wrapT: wrapping,
    generateMipmaps: mipmaps, minFilter: mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, anisotropy: mipmaps ? 8 : 1,
  });
  return new Bake(target, new Pass({ fragment: `${COMMON}${NOISE}\nout vec4 o;\n${glsl}\nvoid main() { o = bake(vUv); }`, uniforms, defines }));
}

/** `vec4 bake(vec3 uvw)`, once per slice. The texture is a sampler3D. */
export function bake3D({ size, glsl, uniforms = {}, half = false, wrap = 'repeat', defines }) {
  const [w, h, d] = Array.isArray(size) ? size : [size, size, size];
  const target = new THREE.WebGL3DRenderTarget(w, h, d, { depthBuffer: false });
  const t = target.texture, wrapping = wrap === 'repeat' ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  Object.assign(t, {
    type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter, wrapS: wrapping, wrapT: wrapping, wrapR: wrapping, generateMipmaps: false,
  });
  const uSlice = { value: 0 };
  return new Bake(target, new Pass({
    fragment: `${COMMON}${NOISE}\nuniform float uSlice;\nout vec4 o;\n${glsl}\nvoid main() { o = bake(vec3(vUv, uSlice)); }`,
    uniforms: { ...uniforms, uSlice }, defines,
  }), d, uSlice);
}

/**
 * Tileable noise used by every volume. All channels 0..1.
 * R: soft Perlin fbm. G: billowy cells (1 = centre of a puff). B: ridged filaments. A: fine detail.
 */
export function bakeNoise(size) {
  return bake3D({
    size,
    glsl: /* glsl */ `
      vec3 gradT(ivec3 p, int per) { return hash33i(((p % per) + per) % per + per * 57) * 2.0 - 1.0; }
      float perlinT(vec3 x, int per) {
        vec3 fl = floor(x), f = x - fl, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); ivec3 i = ivec3(fl); ivec2 e = ivec2(0, 1);
        #define C(o) dot(gradT(i + o, per), f - vec3(o))
        return mix(mix(mix(C(e.xxx), C(e.yxx), u.x), mix(C(e.xyx), C(e.yyx), u.x), u.y),
                   mix(mix(C(e.xxy), C(e.yxy), u.x), mix(C(e.xyy), C(e.yyy), u.x), u.y), u.z) * 1.2;
      }
      float worleyT(vec3 x, int per) {
        vec3 fl = floor(x), f = x - fl; ivec3 i = ivec3(fl); float d = 9.0;
        for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) {
          ivec3 o = ivec3(a, b, c), q = ((i + o) % per + per) % per;
          vec3 r = vec3(o) + hash33i(q + per * 91) - f; d = min(d, dot(r, r));
        }
        return 1.0 - sqrt(d);
      }
      vec4 bake(vec3 p) {
        float f = 0.0, w = 0.0, r = 0.0, a = 0.5, k = 1.0, h = 0.0;
        for (int i = 0; i < 5; i++) {
          int per = 4 << i; vec3 q = p * float(per);
          float n = perlinT(q, per);
          f += a * n;
          float g = 1.0 - abs(perlinT(q + 0.37, per)); g *= g; r += a * g * k; k = clamp(g * 1.7, 0.0, 1.0);
          if (i < 3) w += (i == 0 ? 0.625 : i == 1 ? 0.25 : 0.125) * worleyT(q, per);
          if (i > 1) h += (i == 2 ? 0.55 : i == 3 ? 0.3 : 0.15) * worleyT(q, per);
          a *= 0.5;
        }
        return clamp(vec4(f * 0.9 + 0.5, w, r, h), 0.0, 1.0);
      }`,
  });
}

const HALTON = Array.from({ length: 16 }, (_, i) => {
  const h = (n, b) => { let f = 1, r = 0; while (n) { f /= b; r += f * (n % b); n = Math.floor(n / b); } return r; };
  return [h(i + 1, 2) - 0.5, h(i + 1, 3) - 0.5];
});

/**
 * Ray-marched volume, drawn at low resolution, cleaned up over time, then blended into the scene through `mesh`.
 * `march` must define: vec4 march(vec3 ro, vec3 rd, float jitter, inout float depth)
 *   returns premultiplied colour + opacity, and writes in `depth` a typical distance of what is seen
 *   (used to keep the picture sharp when the camera moves).
 * Available in the shader: COMMON, NOISE, uTime, uFrame, uCam, uRes, uNoise (sampler3D, see bakeNoise), STEPS.
 */
export class Volume {
  constructor(ctx, { march, uniforms = {}, defines = {}, steps = 64, scale = ctx.quality.volumeScale, keep = 0.9, renderOrder = 0 }) {
    this.scale = scale; this.keep = keep; this.enabled = true; this.fresh = true;
    const shared = {
      uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() },
      uRes: { value: new THREE.Vector2(1, 1) }, uJitter: { value: new THREE.Vector2() }, uTime: { value: 0 }, uFrame: { value: 0 },
      uNoise: { value: ctx.noise },
    };
    this.uniforms = Object.assign(uniforms, shared);
    this.marchPass = new Pass({
      uniforms: this.uniforms, defines: { STEPS: ctx.quality.steps(steps), ...defines },
      fragment: /* glsl */ `
        layout(location = 0) out vec4 outColor; layout(location = 1) out vec4 outDepth;
        uniform mat4 uInvProj, uCamWorld; uniform vec3 uCam; uniform vec2 uRes, uJitter; uniform float uTime, uFrame; uniform sampler3D uNoise;
        ${COMMON}${NOISE}${march}
        void main() {
          vec4 h = uInvProj * vec4((vUv + uJitter / uRes) * 2.0 - 1.0, 1.0, 1.0);
          vec3 rd = normalize(mat3(uCamWorld) * (h.xyz / h.w));
          float depth = 1e4;
          vec4 c = march(uCam, rd, ign(gl_FragCoord.xy, uFrame), depth);
          if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0);
          outColor = clamp(c, 0.0, 6e4); outDepth = vec4(min(depth, 6e4), 0.0, 0.0, 1.0);
        }`,
    });
    this.resolvePass = new Pass({
      uniforms: {
        uNow: { value: null }, uDepth: { value: null }, uPast: { value: null }, uPrev: { value: new THREE.Matrix4() }, uKeep: { value: 0 },
        uInvProj: shared.uInvProj, uCamWorld: shared.uCamWorld, uCam: shared.uCam, uRes: shared.uRes,
      },
      fragment: /* glsl */ `
        out vec4 o; uniform sampler2D uNow, uDepth, uPast; uniform mat4 uPrev, uInvProj, uCamWorld; uniform vec3 uCam; uniform vec2 uRes; uniform float uKeep;
        void main() {
          ivec2 px = ivec2(gl_FragCoord.xy), top = ivec2(uRes) - 1;
          vec4 c = texelFetch(uNow, px, 0), m = vec4(0.0), s = vec4(0.0);
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec4 q = texelFetch(uNow, clamp(px + ivec2(x, y), ivec2(0), top), 0); m += q; s += q * q; }
          m /= 9.0; s = sqrt(max(s / 9.0 - m * m, 0.0));
          vec4 h = uInvProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
          vec3 wp = uCam + normalize(mat3(uCamWorld) * (h.xyz / h.w)) * texelFetch(uDepth, px, 0).r;
          vec4 q = uPrev * vec4(wp, 1.0); vec2 uv = q.xy / q.w * 0.5 + 0.5;
          float keep = uKeep;
          if (q.w <= 0.0 || any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) keep = 0.0;
          vec4 past = clamp(texture(uPast, uv), m - 1.4 * s, m + 1.4 * s);
          o = mix(keep > 0.0 ? c : (c + m) * 0.5, past, keep);
        }`,
    });
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: FULLSCREEN_VERTEX, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { uMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } },
      fragmentShader: /* glsl */ `
        precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uMap; uniform vec2 uTexel; uniform float uGain;
        void main() {
          vec2 d = uTexel * 0.5;
          o = 0.25 * (texture(uMap, vUv + d) + texture(uMap, vUv - d) + texture(uMap, vUv + vec2(d.x, -d.y)) + texture(uMap, vUv + vec2(-d.x, d.y))) * uGain;
        }`,
    });
    this.mesh = fullscreenMesh(this.material);
    this.mesh.renderOrder = renderOrder;
    this.prev = new THREE.Matrix4();
    this.materials = [this.marchPass.material, this.resolvePass.material, this.material];
  }

  setSize(w, h) {
    const W = Math.max(2, Math.round(w * this.scale)), H = Math.max(2, Math.round(h * this.scale));
    if (this.now && this.now.width === W && this.now.height === H) return;
    this.freeTargets();
    this.now = hdrTarget(W, H, { count: 2, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.past = [hdrTarget(W, H), hdrTarget(W, H)];
    this.uniforms.uRes.value.set(W, H);
    this.material.uniforms.uTexel.value.set(1 / W, 1 / H);
    this.fresh = true;
  }

  /** Called by the engine before the scene is drawn, once the camera is final. */
  render(renderer, camera, frame) {
    const u = this.uniforms, j = HALTON[frame.index % 16];
    u.uInvProj.value.copy(camera.projectionMatrixInverse); u.uCamWorld.value.copy(camera.matrixWorld);
    u.uCam.value.setFromMatrixPosition(camera.matrixWorld);
    u.uTime.value = frame.time; u.uFrame.value = frame.index; u.uJitter.value.set(j[0], j[1]);
    this.marchPass.render(renderer, this.now);
    const r = this.resolvePass.uniforms, [out, past] = this.past;
    r.uNow.value = this.now.textures[0]; r.uDepth.value = this.now.textures[1]; r.uPast.value = past.texture;
    r.uPrev.value.copy(this.prev); r.uKeep.value = this.fresh || frame.cut ? 0 : this.keep;
    this.resolvePass.render(renderer, out);
    this.material.uniforms.uMap.value = out.texture;
    this.past.reverse();
    this.prev.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.fresh = false;
  }

  freeTargets() { this.now?.dispose(); this.past?.forEach((t) => t.dispose()); this.now = this.past = null; }
  dispose() { this.freeTargets(); this.materials.forEach((m) => m.dispose()); }
}
