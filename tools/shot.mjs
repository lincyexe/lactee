#!/usr/bin/env node
// Real-GPU captures of a scene, without opening a window.
//   node tools/shot.mjs <scene> <shot> <p,p,p> [--size 1440x900] [--dpr 1] [--tier high] [--t 12] [--orbit 0.4,0.1] [--shift 0.2,0]
//                       [--action name,arg] [--frames 24] [--mobile] [--name suffix] [--sheet]
// Writes .review/<scene>/<shot>-<p>.png, prints ms per frame, console errors and shader errors.
// --sheet also writes one contact sheet with all the pictures (cheaper to look at).
import { chromium } from 'playwright-core';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2), opt = {}, pos = [];
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) { const k = args[i].slice(2); opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; } else pos.push(args[i]);
}
const [scene, shot, ps = '0,0.5,1'] = pos;
if (!scene) { console.error('Usage: node tools/shot.mjs <scene> <shot> <p,p,p> [options]'); process.exit(1); }
const mobile = !!opt.mobile, [w, h] = (opt.size ?? (mobile ? '390x844' : '1440x900')).split('x').map(Number);
const base = process.env.LAB_URL ?? 'http://127.0.0.1:8470';
const cache = join(homedir(), '.cache/ms-playwright');
const chrome = process.env.CHROME ?? join(cache, readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop(), 'chrome-linux/chrome');
const browser = await chromium.launch({
  executablePath: chrome, headless: false,
  args: ['--headless=new', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu', '--hide-scrollbars'],
});
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: Number(opt.dpr ?? (mobile ? 2 : 1)), isMobile: mobile, hasTouch: mobile });
const problems = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(m.text().slice(0, 1500)); });
page.on('pageerror', (e) => problems.push(String(e.stack ?? e).slice(0, 1500)));
const query = new URLSearchParams({ scene, bare: '1', ...(shot ? { shot } : {}), ...(opt.tier ? { tier: opt.tier } : {}), ...(opt.shift ? { shift: opt.shift } : {}) });
const t0 = Date.now();
await page.goto(`${base}/lab.html?${query}`);
let failed = false;
const list = await page.evaluate(() => Promise.race([window.lab.ready, new Promise((_, no) => setTimeout(() => no(new Error('scene not ready after 60 s')), 60000))])).catch((e) => { failed = true; problems.push(String(e).slice(0, 1500)); });
if (!failed) {
  console.log(`shots: ${list.join(', ')}  (loaded in ${Date.now() - t0} ms)`);
  const dir = join('.review', scene), files = [];
  mkdirSync(dir, { recursive: true });
  const orbit = opt.orbit?.split(',').map(Number), action = opt.action?.split(',').map((v) => (v !== '' && !Number.isNaN(Number(v)) ? Number(v) : v));
  for (const p of ps.split(',').map(Number)) {
    const r = await page.evaluate((o) => window.lab.run(o), { shot, p, t: Number(opt.t ?? 10), frames: Number(opt.frames ?? 24), orbit, action });
    const file = join(dir, `${shot ?? list[0]}-${String(p).replace('.', '_')}${opt.name ? `-${opt.name}` : ''}${mobile ? '-mobile' : ''}.png`);
    writeFileSync(file, Buffer.from((await page.evaluate(() => window.lab.png())).split(',')[1], 'base64'));
    files.push(file);
    console.log(`${file}  ${r.ms} ms/frame at ${r.size.join('x')} (${r.tier})`);
  }
  if (opt.sheet && files.length > 1) {
    const cols = mobile ? Math.min(files.length, 5) : 2, cell = mobile ? 300 : 760;
    const { readFileSync } = await import('node:fs');
    await page.setViewportSize({ width: cols * cell, height: Math.ceil(files.length / cols) * Math.round((cell * h) / w) });
    await page.setContent(`<style>body{margin:0;background:#222;display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px}img{width:100%;display:block}</style>${files.map((f) => `<img src="data:image/png;base64,${readFileSync(f).toString('base64')}">`).join('')}`);
    const sheet = join(dir, `${shot ?? list[0]}-sheet${opt.name ? `-${opt.name}` : ''}${mobile ? '-mobile' : ''}.png`);
    await page.screenshot({ path: sheet, fullPage: true, scale: 'css' });
    console.log(`sheet: ${sheet}`);
  }
}
if (problems.length) console.log(`\nPROBLEMS (${problems.length}):\n${[...new Set(problems)].slice(0, 12).join('\n---\n')}`);
await browser.close();
process.exit(failed || problems.some((p) => /error/i.test(p)) ? 1 : 0);
