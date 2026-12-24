#!/usr/bin/env node
// Captures of the explorer. Steps are done in order, one picture after each.
//   node tools/explore.mjs whole,saturn,earth,jupiter+compare,truth,game [--mobile] [--lang en] [--tier low] [--size 1440x900] [--name x] [--url http://127.0.0.1:8470/]
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2), opt = {}, pos = [];
for (let i = 0; i < args.length; i++) { if (args[i].startsWith('--')) { const k = args[i].slice(2); opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; } else pos.push(args[i]); }
const mobile = !!opt.mobile, [w, h] = (opt.size ?? (mobile ? '390x844' : '1440x900')).split('x').map(Number), cache = join(homedir(), '.cache/ms-playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? join(cache, readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop(), 'chrome-linux/chrome'), headless: false,
  args: ['--headless=new', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu', '--hide-scrollbars'],
});
const page = await (await browser.newContext({ bypassCSP: true, viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, locale: opt.lang === 'en' ? 'en-GB' : 'fr-FR' })).newPage(), problems = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(m.text().slice(0, 500)); });
page.on('pageerror', (e) => problems.push(String(e.stack ?? e).slice(0, 700)));
const url = new URL(opt.url ?? 'http://127.0.0.1:8470/');
if (opt.lang) url.searchParams.set('lang', opt.lang);
if (opt.tier) url.searchParams.set('tier', opt.tier);
url.hash = 'explorer';
const t0 = Date.now();
await page.goto(url.href);
await page.waitForFunction(() => document.body.classList.contains('is-exploring') && !document.body.classList.contains('is-loading'), null, { timeout: 40000 });
console.log(`open after ${Date.now() - t0} ms`);
const files = [];
mkdirSync('.review/explore', { recursive: true });
for (const step of (pos[0] ?? 'whole').split(',')) {
  for (const s of step.split('+')) {
    if (s === 'whole') await page.evaluate(() => document.querySelector('[data-body=""]').click());
    else if (/^(truth|compare|game|skip|next|quit|today|birth)$/.test(s)) await page.evaluate((a) => document.querySelector(`#explorer [data-act=${a}]`).click(), s);
    else if (/^speed\d$/.test(s)) await page.evaluate((k) => document.querySelector(`[data-speed="${k}"]`).click(), s.slice(5));
    else await page.evaluate((id) => document.querySelector(`[data-body="${id}"]`).click(), s);
  }
  await page.waitForTimeout(Number(opt.wait ?? 3600));
  const file = `.review/explore/${step.replaceAll('+', '-')}${opt.name ? `-${opt.name}` : ''}${mobile ? '-mobile' : ''}.png`;
  await page.screenshot({ path: file }); files.push(file);
}
const cols = mobile ? Math.min(files.length, 5) : 2, cell = mobile ? 280 : 760, sheet = `.review/explore/sheet${opt.name ? `-${opt.name}` : ''}${mobile ? '-mobile' : ''}.png`;
const view = await browser.newPage({ viewport: { width: cols * cell, height: 400 } });
await view.setContent(`<style>body{margin:0;background:#333;display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px}img{width:100%;display:block}</style>${files.map((f) => `<img src="data:image/png;base64,${readFileSync(f).toString('base64')}">`).join('')}`);
await view.screenshot({ path: sheet, fullPage: true });
console.log(`sheet: ${sheet}`);
if (problems.length) console.log(`PROBLEMS:\n${[...new Set(problems)].slice(0, 12).join('\n---\n')}`);
await browser.close();
