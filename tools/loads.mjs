#!/usr/bin/env node
// How long each scene takes to load, and the longest time it freezes the page meanwhile.
//   node tools/loads.mjs [cosmos,merger,...] [--tier low]
import { chromium } from 'playwright-core';
import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2), tier = args.includes('--tier') ? args[args.indexOf('--tier') + 1] : null, cache = join(homedir(), '.cache/ms-playwright');
const ids = (args[0] && !args[0].startsWith('--') ? args[0] : 'cosmos,merger,stars,disk,impact,planets,neighbours,blackhole,sunset,system').split(',');
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? join(cache, readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop(), 'chrome-linux/chrome'), headless: false,
  args: ['--headless=new', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu', '--hide-scrollbars'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log(String(e).slice(0, 300)));
await page.goto(`http://127.0.0.1:8470/${tier ? `?tier=${tier}` : ''}`);
await page.waitForFunction(() => !document.body.classList.contains('is-loading'), null, { timeout: 60000 });
await page.evaluate(() => { window.lactee.hold = true; });
await page.waitForTimeout(800);
for (const id of ids) {
  const r = await page.evaluate(async (scene) => {
    const { engine } = window.lactee, gaps = [];
    if (engine.entries.has(scene)) { await engine.load(scene); engine.release(scene); }
    let last = performance.now(), run = true;
    const tick = () => { const now = performance.now(); if (now - last > 30) gaps.push([Math.round(last - t0), Math.round(now - last)]); last = now; if (run) requestAnimationFrame(tick); };
    const t0 = last, r = engine.renderer, compile = r.compileAsync, slow = [];
    requestAnimationFrame(tick);
    r.compileAsync = async (part, ...rest) => {
      const from = performance.now(), done = await compile.call(r, part, ...rest), ms = Math.round(performance.now() - from);
      let m; part.traverse((o) => { m ??= o.material; });
      if (ms > 140) slow.push(`${ms} ms: ${m.fragmentShader?.length} characters, ${Object.keys(m.uniforms ?? {}).filter((k) => !/^u(Time|View|Px|Res|Cam|Noise|InvProj|CamWorld|Jitter|Frame)/.test(k)).slice(0, 4).join(' ')}`);
      return done;
    };
    await engine.load(scene);
    r.compileAsync = compile;
    const total = performance.now() - t0;
    await new Promise((ok) => setTimeout(ok, 120));
    run = false;
    engine.release(scene);
    return { total: Math.round(total), worst: Math.max(0, ...gaps.map((g) => g[1])), over: gaps.filter((g) => g[1] > 100).length, slow };
  }, id);
  console.log(`${id.padEnd(10)} ${String(r.total).padStart(5)} ms | worst freeze ${r.worst} ms, ${r.over} over 100 ms${r.slow.map((x) => `\n             ${x}`).join('')}`);
}
await browser.close();
