#!/usr/bin/env node
// Which step of the preparation of a scene blocks the graphics card: every step is timed alone, then the first real pictures.
//   node tools/steps.mjs neighbours [--over 40] [--shots orion:0.05,here:0.5]
import { chromium } from 'playwright-core';
import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2), after = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d), cache = join(homedir(), '.cache/ms-playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? join(cache, readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop(), 'chrome-linux/chrome'), headless: false,
  args: ['--headless=new', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu', '--hide-scrollbars'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log(String(e).slice(0, 300)));
await page.goto('http://127.0.0.1:8470/');
await page.waitForFunction(() => !document.body.classList.contains('is-loading'), null, { timeout: 60000 });
await page.evaluate(() => { window.lactee.hold = true; });
await page.waitForTimeout(800);
const lines = await page.evaluate(async ([id, over, shots]) => {
  const { engine } = window.lactee, r = engine.renderer, gl = r.getContext(), out = [], bare = { render: r.render, initTexture: r.initTexture, initRenderTarget: r.initRenderTarget };
  if (engine.entries.has(id)) { await engine.load(id); engine.release(id); }
  let on = true;
  const px = new Uint8Array(4), finish = () => { gl.finish(); gl.getError(); };
  const name = (m) => (m ? `${m.fragmentShader?.length} characters, ${Object.keys(m.uniforms ?? {}).filter((k) => !/^u(Time|View|Px|Res|Cam|Noise|InvProj|CamWorld|Jitter|Frame)/.test(k)).slice(0, 5).join(' ')}` : '');
  const timed = (kind, label, f) => { if (!on) return f(); finish(); const t = performance.now(), v = f(); finish(); const ms = performance.now() - t; if (ms > over) out.push(`${ms.toFixed(0).padStart(5)} ms  ${kind}  ${label()}`); return v; };
  r.render = (scene, camera) => timed('draw', () => { const l = []; scene.traverseVisible((o) => { if (o.material && o.layers.test(camera.layers)) l.push(o.material); }); return `${l.length} object(s): ${name(l[0])} -> ${r.getRenderTarget()?.width ?? 'screen'} x${r.getRenderTarget()?.samples ?? 0}`; }, () => bare.render.call(r, scene, camera));
  r.initTexture = (t) => timed('map ', () => `${t.image?.width}x${t.image?.height}`, () => bare.initTexture.call(r, t));
  r.initRenderTarget = (t) => timed('room', () => `${t.width}x${t.height} x${t.samples}`, () => bare.initRenderTarget.call(r, t));
  engine.render = new Proxy(engine.render, { apply: (f, self, a) => { on = false; try { return Reflect.apply(f, self, a); } finally { on = true; } } });
  await engine.load(id);
  out.push('--- first pictures');
  for (const s of shots) {
    const [shot, p] = s.split(':');
    for (const when of ['first', 'second']) {
      const state = { a: { scene: id, shot, p: Number(p) }, cut: true };
      finish(); const t = performance.now(); on = false; engine.draw('b', state.a, engine.frame(state, 1, 0.016)); finish(); on = true;
      out.push(`${(performance.now() - t).toFixed(0).padStart(5)} ms  ${s} ${when}`);
    }
  }
  return out;
}, [args[0], Number(after('--over', 40)), after('--shots', '').split(',').filter(Boolean)]);
console.log(lines.join('\n'));
await browser.close();
