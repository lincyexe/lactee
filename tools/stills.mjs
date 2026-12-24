#!/usr/bin/env node
// Still pictures: public/stills/<chapter>.webp (list of chapters, page without 3D) and public/og.jpg (link previews).
//   node tools/stills.mjs [intro,begin,...|og]      the dev server must be running
import { chromium } from 'playwright-core';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Chapter: scene, shot, moment, and an optional command for the scene.
const STILLS = {
  intro: ['galaxy', 'hero', 0.12], begin: ['cosmos', 'begin', 0.86], dawn: ['cosmos', 'dawn', 0.62], enceladus: ['merger', 'enceladus', 0.52],
  nebula: ['stars', 'nebula', 0.6], life: ['stars', 'life', 0.8, ['setMass', 10]], birth: ['disk', 'birth', 0.62], theia: ['impact', 'theia', 0.37],
  worlds: ['planets', 'tour', 0.7, ['loaded']], orion: ['neighbours', 'orion', 0.12], here: ['galaxy', 'here', 0.5], center: ['blackhole', 'sgra', 0.8],
  andromeda: ['merger', 'andromeda', 0.5], sunset: ['sunset', 'redgiant', 0.6, ['loaded']], you: ['neighbours', 'you', 0.62], end: ['galaxy', 'hero', 0.24],
};
const wanted = (process.argv[2] ?? [...Object.keys(STILLS), 'og'].join()).split(','), cache = join(homedir(), '.cache/ms-playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? join(cache, readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop(), 'chrome-linux/chrome'), headless: false,
  args: ['--headless=new', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu', '--hide-scrollbars'],
});
mkdirSync('public/stills', { recursive: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR' });
page.on('pageerror', (e) => console.log(String(e).slice(0, 300)));
for (const id of wanted.filter((w) => STILLS[w])) {
  const [scene, shot, p, action] = STILLS[id];
  await page.goto(`http://127.0.0.1:8470/lab.html?${new URLSearchParams({ scene, shot, bare: '1' })}`);
  await page.evaluate(() => window.lab.ready);
  await page.evaluate((o) => window.lab.run(o), { shot, p, t: 10, frames: 30, action });
  const data = await page.evaluate(async () => {
    const image = new Image(); image.src = await window.lab.png(); await image.decode();
    const c = Object.assign(document.createElement('canvas'), { width: 960, height: 600 }), g = c.getContext('2d');
    g.imageSmoothingQuality = 'high'; g.drawImage(image, 0, 0, 960, 600);
    return c.toDataURL('image/webp', 0.8).split(',')[1];
  });
  const bytes = Buffer.from(data, 'base64');
  writeFileSync(`public/stills/${id}.webp`, bytes);
  console.log(`${id}: ${Math.round(bytes.length / 1024)} kB`);
}
if (wanted.includes('og')) {
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.goto('http://127.0.0.1:8470/');
  await page.waitForFunction(() => !document.body.classList.contains('is-loading'), null, { timeout: 60000 });
  await page.addStyleTag({ content: '#top, #player, .actions { visibility: hidden !important; }' });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: 'public/og.jpg', type: 'jpeg', quality: 86 });
  console.log('og.jpg');
}
await browser.close();
