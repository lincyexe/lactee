#!/usr/bin/env node
// Renders the music of the site faster than real time, one stretch per chapter, and measures it.
//   node tools/listen.mjs [intro,begin,...] [--seconds 9]      writes .review/sound/music.wav
import { chromium } from 'playwright-core';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2), each = args.includes('--seconds') ? Number(args[args.indexOf('--seconds') + 1]) : 9, cache = join(homedir(), '.cache/ms-playwright');
const ids = (args[0] && !args[0].startsWith('--') ? args[0] : 'intro,begin,dawn,life,theia,worlds,center,sunset,you').split(',');
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? join(cache, readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop(), 'chrome-linux/chrome'), headless: true,
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log(String(e).slice(0, 300)));
await page.goto('http://127.0.0.1:8470/favicon.svg');
const { wav, table } = await page.evaluate(async ([chapters, seconds]) => {
  const rate = 44100, total = chapters.length * seconds;
  let ctx;
  window.AudioContext = class { constructor() { ctx = new OfflineAudioContext(2, total * rate, rate); ctx.resume = async () => {}; ctx.suspendAt = OfflineAudioContext.prototype.suspend.bind(ctx); return ctx; } };
  const { Sound } = await import('/src/ui/sound.js'), s = new Sound(), at = (t) => { const k = Math.min(chapters.length - 1, Math.floor(t / seconds)); return { chapter: chapters[k], p: Math.min(1, (t - k * seconds) / seconds), mass: 10 }; };
  s.ring = () => {}; // bells are rung below, at the pace of the mood
  s.wanted = at(0); s.toggle();
  for (let t = 0.1; t < total - 0.2; t += 0.1) ctx.suspendAt(t).then(() => { s.update(at(t)); if (Math.random() < s.mood.bells / 600) s.bell(); OfflineAudioContext.prototype.resume.call(ctx); });
  const buffer = await ctx.startRendering(), [l, r] = [buffer.getChannelData(0), buffer.getChannelData(1)], db = (x) => Number((20 * Math.log10(Math.max(x, 1e-6))).toFixed(1)), rows = [];
  chapters.forEach((id, k) => {
    let sum = 0, peak = 0, jump = 0, dc = 0; const from = Math.floor(k * seconds * rate), to = Math.floor((k + 1) * seconds * rate);
    for (let i = from + 1; i < to; i++) { const v = (l[i] + r[i]) / 2; sum += v * v; dc += v; peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i])); jump = Math.max(jump, Math.abs(l[i] - l[i - 1])); }
    rows.push({ chapter: id, 'level (dB)': db(Math.sqrt(sum / (to - from))), 'peak (dB)': db(peak), 'largest step': Number(jump.toFixed(3)), offset: Number((dc / (to - from)).toFixed(4)) });
  });
  const out = new DataView(new ArrayBuffer(44 + l.length * 4)), text = (o, x) => [...x].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF'); out.setUint32(4, 36 + l.length * 4, true); text(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true); out.setUint32(24, rate, true); out.setUint32(28, rate * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); text(36, 'data'); out.setUint32(40, l.length * 4, true);
  for (let i = 0; i < l.length; i++) { out.setInt16(44 + i * 4, Math.max(-1, Math.min(1, l[i])) * 32767, true); out.setInt16(46 + i * 4, Math.max(-1, Math.min(1, r[i])) * 32767, true); }
  let binary = ''; const bytes = new Uint8Array(out.buffer); for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { wav: btoa(binary), table: rows };
}, [ids, each]);
mkdirSync('.review/sound', { recursive: true });
writeFileSync('.review/sound/music.wav', Buffer.from(wav, 'base64'));
console.table(table);
await browser.close();
