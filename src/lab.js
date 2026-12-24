// Test bench: one scene alone, driven by hand or by tools/shot.mjs.
// lab.html?scene=galaxy&shot=hero&p=0.4   (?tier=low|mid|high, ?bare to hide the bar, ?shift=0.2,0)
import { Engine } from './engine/engine.js';
import { scenes } from './scenes/index.js';

const q = new URLSearchParams(location.search), $ = (id) => document.getElementById(id);
const canvas = $('view'), id = q.get('scene') ?? 'galaxy';
const engine = new Engine({ canvas, scenes, tier: q.get('tier'), reduced: q.has('reduced') });
const state = { a: { scene: id, shot: q.get('shot') ?? undefined, p: Number(q.get('p') ?? 0) }, shift: (q.get('shift') ?? '0,0').split(',').map(Number), orbit: [0, 0], pointer: [0, 0] };
const bare = q.has('bare');
document.body.classList.toggle('bare', bare);
let time = Number(q.get('t') ?? 0);

const ready = engine.load(id).then((e) => {
  const shots = e.scene.shots ?? ['main'];
  state.a.shot ??= shots[0];
  $('shot').append(...shots.map((s) => new Option(s, s, false, s === state.a.shot)));
  $('p').value = state.a.p;
  if (bare) return shots;
  $('shot').onchange = () => { state.a.shot = $('shot').value; };
  $('p').oninput = () => { state.a.p = Number($('p').value); };
  canvas.onpointermove = (ev) => { if (ev.buttons) { state.orbit[0] -= ev.movementX * 0.005; state.orbit[1] -= ev.movementY * 0.005; } };
  let last = performance.now(), avg = 16;
  const loop = (now) => {
    const dt = Math.min(0.1, (now - last) / 1000); avg += ((now - last) - avg) * 0.05; last = now; time += dt;
    engine.render(state, time, dt);
    $('info').textContent = `p ${state.a.p.toFixed(3)}  ${avg.toFixed(1)} ms  ${engine.W}x${engine.H}  ${engine.quality.tier}`;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return shots;
});
addEventListener('resize', () => engine.resize());

const gl = engine.renderer.getContext(), px = new Uint8Array(4);
const finish = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };

/** Used by tools/shot.mjs. */
window.lab = {
  ready, engine, state,
  /** Draws `frames` frames at a fixed step (volumes need about 24 to settle). Returns ms per frame, waiting for the GPU. */
  async run({ shot, p, t, frames = 24, step = 1 / 60, orbit, action } = {}) {
    await ready;
    if (shot) state.a.shot = shot;
    if (p !== undefined) state.a.p = p;
    if (t !== undefined) time = t;
    if (orbit) state.orbit = orbit;
    if (action) await engine.get(id)[action[0]](...action.slice(1));
    state.cut = true;
    for (let i = 0; i < frames; i++) { time += step; engine.render(state, time, step); state.cut = false; if (i % 8 === 7) { finish(); await new Promise((r) => setTimeout(r)); } }
    finish();
    const n = 12, t0 = performance.now();
    for (let i = 0; i < n; i++) { time += step; engine.render(state, time, step); finish(); }
    const ms = (performance.now() - t0) / n;
    engine.render(state, time, 0); finish();
    return { ms: Math.round(ms * 10) / 10, size: [engine.W, engine.H], tier: engine.quality.tier, gpu: engine.quality.gpu };
  },
  /** PNG of the current picture. */
  async png() { engine.render(state, time, 0); return canvas.toDataURL('image/png'); },
};
