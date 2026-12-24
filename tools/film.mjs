#!/usr/bin/env node
// Captures of the finished page (picture + words) at given moments of the story.
//   node tools/film.mjs intro:0.1,center:0.7 [--size 1440x900] [--dpr 1] [--mobile] [--lang en] [--tier low] [--sheet] [--name x] [--url http://127.0.0.1:8470/]
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2), opt = {}, pos = [];
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) { const k = args[i].slice(2); opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; } else pos.push(args[i]);
}
const mobile = !!opt.mobile, [w, h] = (opt.size ?? (mobile ? '390x844' : '1440x900')).split('x').map(Number);
const cache = join(homedir(), '.cache/ms-playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? join(cache, readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop(), 'chrome-linux/chrome'), headless: false,
  args: ['--headless=new', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu', '--hide-scrollbars'],
});
const context = await browser.newContext({ bypassCSP: true, viewport: { width: w, height: h }, deviceScaleFactor: Number(opt.dpr ?? (mobile ? 2 : 1)), isMobile: mobile, hasTouch: mobile, locale: opt.lang === 'en' ? 'en-GB' : 'fr-FR', reducedMotion: opt.reduced ? 'reduce' : 'no-preference' });
const page = await context.newPage(), problems = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(m.text().slice(0, 600)); });
page.on('pageerror', (e) => problems.push(String(e.stack ?? e).slice(0, 600)));
page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
const url = new URL(opt.url ?? 'http://127.0.0.1:8470/');
if (opt.lang) url.searchParams.set('lang', opt.lang);
if (opt.tier) url.searchParams.set('tier', opt.tier);
const t0 = Date.now();
await page.goto(url.href);
await page.waitForFunction(() => !document.body.classList.contains('is-loading'), null, { timeout: 60000 });
console.log(`first picture after ${Date.now() - t0} ms`);
const files = [];
mkdirSync('.review/page', { recursive: true });
for (const item of (pos[0] ?? 'intro:0.1').split(',')) {
  const [id, p = '0.5'] = item.split(':');
  await page.evaluate(([i, q]) => { const l = window.lactee; l.seek(l.chapters.findIndex((c) => c.id === i), q); }, [id, Number(p)]);
  await page.waitForFunction((i) => window.lactee.engine.isReady(window.lactee.chapters.find((c) => c.id === i).scene), id, { timeout: 60000 }).catch(() => problems.push(`${id}: not ready`));
  await page.waitForTimeout(Number(opt.wait ?? 900));
  const file = `.review/page/${id}-${p.replace('.', '_')}${opt.lang ? `-${opt.lang}` : ''}${opt.name ? `-${opt.name}` : ''}${mobile ? '-mobile' : ''}.png`;
  await page.screenshot({ path: file });
  files.push(file);
}
if (opt.sheet) {
  const cols = mobile ? Math.min(files.length, 6) : 2, cell = mobile ? 260 : 760, sheet = `.review/page/sheet${opt.name ? `-${opt.name}` : ''}${mobile ? '-mobile' : ''}.png`;
  const view = await browser.newPage({ viewport: { width: cols * cell, height: 400 } });
  await view.setContent(`<style>body{margin:0;background:#333;display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px}img{width:100%;display:block}</style>${files.map((f) => `<img src="data:image/png;base64,${readFileSync(f).toString('base64')}">`).join('')}`);
  await view.screenshot({ path: sheet, fullPage: true });
  console.log(`sheet: ${sheet}`);
} else console.log(files.join('\n'));
if (problems.length) console.log(`PROBLEMS:\n${[...new Set(problems)].slice(0, 15).join('\n---\n')}`);
await browser.close();
