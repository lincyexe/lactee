/** Time the graphics card needs for a fixed amount of arithmetic, in ms. About 12 on the laptop this was made on (Intel Arc 140V). */
function measure(gl) {
  const program = gl.createProgram(), texture = gl.createTexture(), frame = gl.createFramebuffer(), pixel = new Uint8Array(4), size = 1024;
  const shaders = [
    [gl.VERTEX_SHADER, 'void main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0); }'],
    [gl.FRAGMENT_SHADER, 'precision highp float; out vec4 o; void main() { vec4 v = gl_FragCoord.xyxy * 0.001; for (int i = 0; i < 256; i++) v = fract(v * v.wxyz * 1.7 + v.yzwx + 0.3); o = v; }'],
  ].map(([type, source]) => { const s = gl.createShader(type); gl.shaderSource(s, `#version 300 es\n${source}`); gl.compileShader(s); gl.attachShader(program, s); return s; });
  gl.linkProgram(program); gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, texture); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, size, size);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.viewport(0, 0, size, size);
  let best = Infinity;
  for (let i = 0; i < 5 && (i < 2 || best < 60); i++) { // the first ones wake the card up; reading a pixel waits for the end of the drawing
    const start = performance.now();
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    best = Math.min(best, performance.now() - start);
  }
  gl.deleteFramebuffer(frame); gl.deleteTexture(texture); gl.deleteProgram(program); shaders.forEach((s) => gl.deleteShader(s));
  return best;
}

/** Picks a quality level once, then the engine lowers the resolution if frames are slow. `ms`: the measure, when the name of the card did not help. */
export function detectQuality(gl, forced) {
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('This device cannot draw in HDR.');
  const most = Math.max(0, ...(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) ?? []));
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  const touch = matchMedia('(pointer: coarse)').matches;
  const phone = touch && Math.min(screen.width, screen.height) < 820;
  let tier = phone ? 'mid' : 'high', ms;
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu)) tier = 'low';
  else if (/Mali-[4T]|Adreno \(TM\) [3-5]\d\d|PowerVR SGX/i.test(gpu)) tier = 'low';
  else if (!phone && /Intel|or similar/i.test(gpu)) { ms = measure(gl); tier = ms < 26 ? 'high' : ms < 60 ? 'mid' : 'low'; } // from tiny to fast under the same name, and Firefox hides which
  if (['low', 'mid', 'high'].includes(forced)) tier = forced;
  const k = { high: 1, mid: 0.55, low: 0.3 }[tier];
  return {
    tier, gpu, phone, touch, ms,
    /** Largest number of pixels drawn per frame. */
    maxPixels: { high: 3.4e6, mid: 1.7e6, low: 0.8e6 }[tier],
    volumeScale: { high: 0.5, mid: 0.45, low: 0.34 }[tier],
    samples: Math.min(most, { high: 4, mid: 2, low: 0 }[tier]),
    /** Scales a particle count written for a good desktop. */
    count: (n) => Math.round(n * k),
    /** Scales a number of ray-marching steps. */
    steps: (n) => Math.max(8, Math.round(n * { high: 1, mid: 0.7, low: 0.5 }[tier])),
  };
}
