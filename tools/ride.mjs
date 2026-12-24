#!/usr/bin/env node
// Scrolls through the whole story like a visitor and lists the frames that took too long.
//   node tools/ride.mjs [--seconds 45] [--from intro] [--to end] [--tier low] [--size 1440x900] [--mobile] [--url http://127.0.0.1:8470/]
import { chromium } from 'playwright-core';
import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) { const k = args[i].slice(2); opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
const mobile = !!opt.mobile, [w, h] = (opt.size ?? (mobile ? '390x844' : '1440x900')).split('x').map(Number), cache = join(homedir(), '.cache/ms-playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? join(cache, readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop(), 'chrome-linux/chrome'), headless: false,
  args: ['--headless=new', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu', '--hide-scrollbars'],
});
const page = await (await browser.newContext({ bypassCSP: true, viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, locale: 'fr-FR' })).newPage(), problems = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(m.text().slice(0, 400)); });
page.on('pageerror', (e) => problems.push(String(e.stack ?? e).slice(0, 400)));
const url = new URL(opt.url ?? 'http://127.0.0.1:8470/');
if (opt.tier) url.searchParams.set('tier', opt.tier);
await page.goto(url.href);
await page.waitForFunction(() => !document.body.classList.contains('is-loading'), null, { timeout: 60000 });
await page.waitForTimeout(1500);
const result = await page.evaluate(([seconds, from, to]) => new Promise((done) => {
  const { chapters, timeline } = window.lactee, find = (id, other) => { const k = chapters.findIndex((c) => c.id === id); return k < 0 ? other : k; };
  const a = timeline.scrollAt(find(from, 0), 0), b = timeline.scrollAt(find(to, chapters.length - 1), 1), byChapter = {}, slow = [];
  scrollTo(0, a);
  let t0 = 0, last = 0;
  const wait = [];
  const tick = (now) => {
    if (!t0) t0 = now;
    const k = Math.min(1, (now - t0) / 1000 / seconds);
    if (last) {
      const ms = now - last, { i, p } = window.lactee.here, id = chapters[i].id;
      (byChapter[id] ??= []).push(ms);
      if (ms > 45) slow.push(`${id} ${p.toFixed(2)}: ${Math.round(ms)} ms`);
      if (document.querySelector('.wait')) wait.push(id);
    }
    last = now;
    scrollTo(0, a + (b - a) * k);
    if (k < 1) requestAnimationFrame(tick);
    else done({ slow, wait: Object.entries(wait.reduce((o, id) => ({ ...o, [id]: (o[id] ?? 0) + 1 }), {})), chapters: Object.entries(byChapter).map(([id, l]) => { l.sort((x, y) => x - y); return `${id.padEnd(10)} ${String(l.length).padStart(4)} frames, median ${l[l.length >> 1].toFixed(1)} ms, 95 % ${l[Math.floor(l.length * 0.95)].toFixed(1)}, worst ${l.at(-1).toFixed(0)}`; }), scale: window.lactee.engine.scale });
  };
  requestAnimationFrame(tick);
}), [Number(opt.seconds ?? 45), opt.from ?? 'intro', opt.to ?? 'end']);
console.log(result.chapters.join('\n'));
console.log(`resolution scale at the end: ${result.scale}`);
console.log(`frames over 45 ms (${result.slow.length}): ${result.slow.join(' | ') || 'none'}`);
if (result.wait.length) console.log(`frames spent waiting for a scene: ${result.wait.map(([id, n]) => `${id} ${n}`).join(', ')}`);
if (problems.length) console.log(`PROBLEMS:\n${[...new Set(problems)].slice(0, 12).join('\n---\n')}`);
await browser.close();
