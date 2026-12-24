import * as THREE from 'three';
import { COMMON, NOISE } from '../../engine/glsl.js';
import { Pass } from '../../engine/passes.js';

const CAMERA = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), rest = () => new Promise((r) => setTimeout(r));

/** Same result as ctx.bake3D (half float, clamped), but the shader compiles in the background and the slices are spread over time, so the page never freezes. */
export async function bakeSlowly(ctx, { size: [w, h, d], glsl, uniforms = {} }) {
  const { renderer } = ctx, target = ctx.own(new THREE.WebGL3DRenderTarget(w, h, d, { depthBuffer: false })), wrap = THREE.ClampToEdgeWrapping;
  Object.assign(target.texture, {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    wrapS: wrap, wrapT: wrap, wrapR: wrap, generateMipmaps: false,
  });
  const uSlice = { value: 0 }, pass = new Pass({
    fragment: `${COMMON}${NOISE}\nuniform float uSlice;\nout vec4 o;\n${glsl}\nvoid main() { o = bake(vec3(vUv, uSlice)); }`, uniforms: { ...uniforms, uSlice },
  });
  await renderer.compileAsync(pass.scene, CAMERA);
  for (let z = 0; z < d;) {
    const previous = renderer.getRenderTarget();
    for (const start = performance.now(); z < d && performance.now() - start < 6; z++) { uSlice.value = (z + 0.5) / d; pass.render(renderer, target, z); }
    renderer.setRenderTarget(previous);
    await rest();
  }
  pass.dispose();
  return target.texture;
}
