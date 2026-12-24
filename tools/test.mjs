#!/usr/bin/env node
// Uses the finished page like a visitor and checks that everything answers.
//   node tools/test.mjs [story,date,explore,phone,flat,noscript,lost] [--url http://127.0.0.1:8470/]
import { chromium } from 'playwright-core';
import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2), base = args.includes('--url') ? args[args.indexOf('--url') + 1] : 'http://127.0.0.1:8470/', cache = join(homedir(), '.cache/ms-playwright');
const wanted = (args[0] && !args[0].startsWith('--') ? args[0] : 'story,date,explore,phone,flat,noscript,lost').split(',');
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? join(cache, readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop(), 'chrome-linux/chrome'), headless: false,
  args: ['--headless=new', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required'],
});
let bad = 0, total = 0;
const check = (name, ok, detail = '') => { total++; if (!ok) bad++; console.log(`${ok ? '  ok ' : 'FAIL '} ${name}${ok || detail === '' ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`); };

async function open(hash = '', context = {}, ready = true) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR', ...context }), page = await ctx.newPage(), problems = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => problems.push(String(e.stack ?? e).slice(0, 500)));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
  if (context.init) await page.addInitScript(context.init);
  await page.goto(base + hash);
  if (ready && !(await until(page, () => !document.body.classList.contains('is-loading'), null, 60000))) throw new Error('the page never opened');
  return { page, problems, end: async () => { await spelled(page, 'at the end'); check('nothing wrong in the console', !problems.length, [...new Set(problems)].slice(0, 6)); await ctx.close(); } };
}
/** A missing word shows up as `undefined` or `NaN` in the page, names in the picture included. */
const spelled = async (page, when) => { const words = await page.evaluate(() => (document.body.textContent.match(/.{0,30}(undefined|NaN|\[object).{0,20}/g) ?? [])); check(`no missing word ${when}`, !words.length, words); };
const name = (page, words) => until(page, (w) => [...document.querySelectorAll('.label')].some((l) => l.innerText.startsWith(w) && Number(l.style.opacity) > 0.9), words, 4000);
const text = (page, s) => page.evaluate((x) => document.querySelector(x)?.innerText.trim() ?? null, s);
const where = (page) => page.evaluate(() => ({ id: window.lactee.chapters[window.lactee.here.i].id, i: window.lactee.here.i, p: window.lactee.here.p }));
// Asked again and again from outside: the security rules of the page (no eval) stay in place.
const until = async (page, f, arg, timeout = 15000) => { for (const end = Date.now() + timeout; Date.now() < end; await page.waitForTimeout(90)) if (await page.evaluate(f, arg)) return true; return false; };
const at = (page, id) => until(page, (x) => window.lactee.chapters[window.lactee.here.i].id === x && window.lactee.engine.isReady(window.lactee.chapters[window.lactee.here.i].scene) && !document.querySelector('.wait'), id, 20000);

/** Types a date the way a person does: a click in the first box, then the keys. */
const type = async (page, form, keys) => { await page.click(`${form} [name=day]`); for (const k of keys) await page.keyboard.press(k); };
const boxes = (page, form) => page.evaluate((f) => [...document.querySelectorAll(`${f} input`)].map((b) => b.value).join(' '), form);

const PARTS = {
  async story() {
    const { page, end } = await open();
    check('starts at the first chapter', (await where(page)).id === 'intro');
    const p0 = (await where(page)).p;
    await page.keyboard.press('ArrowRight');
    check('right arrow goes on', await until(page, (p) => window.lactee.here.i > 0 || window.lactee.here.p > p + 0.1, p0));
    await page.waitForTimeout(1500);
    const a = await page.evaluate(() => scrollY);
    await page.keyboard.press('Space'); await page.waitForTimeout(1700);
    const b = await page.evaluate(() => scrollY);
    await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(1700);
    check('space goes on, left arrow comes back', b > a + 50 && (await page.evaluate(() => scrollY)) < b - 50);

    await page.click('[data-do=toggle]');
    const c = await page.evaluate(() => scrollY); await page.waitForTimeout(1200);
    const d = await page.evaluate(() => scrollY);
    await page.click('[data-do=toggle]'); await page.waitForTimeout(150);
    const e = await page.evaluate(() => scrollY); await page.waitForTimeout(500);
    check('play scrolls by itself, pause stops', d > c + 60 && Math.abs((await page.evaluate(() => scrollY)) - e) < 3, [c, d, e]);

    await page.click('[data-do=chapters]');
    await page.waitForSelector('dialog.sheet[open]');
    await page.evaluate(() => document.querySelectorAll('dialog img').forEach((i) => { i.loading = 'eager'; }));
    check('fifteen chapters with their pictures', await until(page, () => { const l = [...document.querySelectorAll('dialog img')]; return l.length === 15 && l.every((i) => i.complete && i.naturalWidth === 960); }));
    await page.click('dialog [data-go=center]');
    check('a chapter opens from the list', await at(page, 'center') && !(await page.$('dialog')), await where(page));

    await page.click('[data-do=lang]');
    check('English', (await page.evaluate(() => document.documentElement.lang)) === 'en' && /story of our galaxy/.test(await page.title()) && (await where(page)).id === 'center');
    await page.click('[data-do=lang]');
    check('back to French', (await page.evaluate(() => document.documentElement.lang)) === 'fr');

    const known = await page.$$eval('[data-know]', (l) => l.map((x) => x.dataset.know));
    let empty = [];
    for (const id of new Set(known)) {
      await page.evaluate((x) => document.querySelector(`[data-know=${x}]`).click(), id);
      const ok = await page.evaluate(() => { const x = document.querySelector('dialog.panel'); return x && x.innerText.length > 150 && x.querySelectorAll('a[href^="https://"]').length > 0; });
      if (!ok) empty.push(id);
      await page.keyboard.press('Escape'); await page.waitForTimeout(30);
    }
    check(`"how do we know" answers in ${new Set(known).size} chapters`, known.length >= 12 && !empty.length, { known, empty });

    await page.evaluate(() => window.lactee.seek(window.lactee.chapters.findIndex((x) => x.id === 'life'), 0.12));
    check('stars open', await at(page, 'life'));
    await page.waitForTimeout(900);
    await page.focus('.mass[aria-checked=true]'); await page.keyboard.press('ArrowRight');
    const mass = await page.evaluate(() => document.querySelector('.mass[aria-checked=true]').dataset.mass);
    check('arrows change the mass of the star', mass === '30', mass);
    await page.click('.mass[data-mass="1"]');
    await page.evaluate(() => { document.activeElement.blur(); window.lactee.seek(window.lactee.chapters.findIndex((x) => x.id === 'life'), 0.55); });
    await page.waitForTimeout(700);
    check('the words follow the star', (await text(page, '.life') ?? '').length > 20, await text(page, '.life'));

    await page.evaluate(() => window.lactee.goTo(window.lactee.chapters.findIndex((x) => x.id === 'you'), 0.2));
    check('your star opens', await at(page, 'you'));
    await page.waitForTimeout(800);
    await spelled(page, 'beside your star');
    await type(page, '.birth', '14052007'); await page.click('.birth button');
    check('the star of a birth date', await until(page, () => window.lactee.here.p > 0.8 && !document.querySelector('.result').hidden && /années-lumière/.test(document.querySelector('.result').innerText) && document.querySelectorAll('.result li').length === 3, null, 14000), await text(page, '.result'));
    console.log(`       ${(await text(page, '.result')).replace(/\s+/g, ' ')}`);
    await page.click('[data-do=lang]'); await page.waitForTimeout(300);
    check('the answer replaces the question, in English too', await page.evaluate(() => document.querySelector('.ask').hidden && !document.querySelector('.result').hidden && /light-years/.test(document.querySelector('.result').innerText)));
    await page.click('[data-do=lang]');

    const seek = (id, p) => page.evaluate(([x, q]) => window.lactee.seek(window.lactee.chapters.findIndex((c) => c.id === x), q), [id, p]);
    await seek('sunset', 0.3); check('the end of the Sun opens', await at(page, 'sunset')); await page.waitForTimeout(400);
    await seek('sunset', 0.55);
    check('a name out of the picture comes back with its star', await name(page, 'Soleil'));

    await page.click('[data-do=sound]'); await page.waitForTimeout(700);
    check('sound on', (await page.getAttribute('[data-do=sound]', 'aria-pressed')) === 'true');
    await page.click('[data-do=sound]');

    const box = { x: 1100, y: 450 };
    await page.mouse.move(box.x, box.y); await page.mouse.down(); await page.mouse.move(box.x - 220, box.y - 30, { steps: 5 });
    check('the picture is held', await page.evaluate(() => document.querySelector('#view').classList.contains('is-held')));
    await page.mouse.up();

    await page.evaluate(() => window.lactee.goTo(window.lactee.chapters.length - 1, 0.6));
    check('the last page', await at(page, 'end'));
    await page.waitForTimeout(900);
    await page.click('#story [data-do=credits]');
    check('credits', (await page.$$('dialog.panel h3')).length >= 3 && (await page.$$('dialog.panel a')).length > 5);
    await page.click('dialog .shut');
    check('the cross closes', await until(page, () => !document.querySelector('dialog'), null, 1000)); // `close` is announced a moment after the click
    await end();

    const second = await open('#saturne-inconnu');
    check('an unknown address opens the start', (await where(second.page)).id === 'intro');
    await second.page.keyboard.press('Tab'); await second.page.keyboard.press('Tab');
    check('the keyboard reaches the menu', await second.page.evaluate(() => document.activeElement.closest('#top') !== null));
    await second.end();
  },

  /** In a browser set to American English, whose own date fields start with the month. */
  async date() {
    const { page, end } = await open('?lang=fr#you', { locale: 'en-US' }), form = '.birth';
    await at(page, 'you'); await page.waitForTimeout(700);
    const focus = () => page.evaluate(() => document.activeElement.name ?? document.activeElement.tagName), clear = () => page.evaluate(() => document.querySelectorAll('.birth input').forEach((b) => { b.value = ''; }));
    const cases = [
      ['29 stays in the day', '29', '29  ', 'month'], ['9 waits for the next key', '9', '9  ', 'day'], ['eight digits in a row', '29032007', '29 03 2007', 'year'],
      ['with slashes', '9/3/2007', '9 3 2007', 'year'], ['with slashes after full boxes', '29/03/2007', '29 03 2007', 'year'], ['letters are left out', '2a9', '29  ', 'month'],
      ['with the tab key', ['2', '9', 'Tab', '0', '3', 'Tab', '2', '0', '0', '7'], '29 03 2007', 'year'], ['tab after one digit', ['9', 'Tab', '3', 'Tab', '9', '8'], '9 3 98', 'year'],
      ['backspace goes back', ['2', '9', 'Backspace', '8'], '28  ', 'month'], ['arrows go from box to box', ['2', '9', 'ArrowLeft', '1', '7', '0'], '17 0 ', 'month'],
    ];
    for (const [title, keys, want, box] of cases) { await clear(); await type(page, form, keys); const got = [await boxes(page, form), await focus()]; check(title, got[0] === want && got[1] === box, got); }
    await clear(); await page.click(`${form} [name=day]`);
    for (const pasted of ['2007-03-29', '29/03/2007']) {
      await page.evaluate((x) => { const d = new DataTransfer(); d.setData('text', x); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, pasted);
      check(`${pasted} pasted`, (await boxes(page, form)) === '29 3 2007', await boxes(page, form));
      await clear();
    }

    const hint = await text(page, '.birth .hint'), next = new Date().getFullYear() + 1;
    for (const [keys, says, box] of [['', /jour, le mois et l.année/, 'day'], ['31022007', /n.existe pas/, 'day'], ['29132007', /n.existe pas/, 'month'], ['2903207', /année en entier/, 'year'], [`0101${next}`, /pas encore arrivée/, 'year'], ['01011850', /109\sans/, 'year']]) {
      await clear(); await type(page, form, keys); await page.keyboard.press('Enter');
      const got = [await text(page, '.birth .hint'), await focus(), await page.evaluate(() => document.querySelectorAll('.birth [aria-invalid]').length)];
      check(`${keys || 'nothing'}: ${got[0]}`, says.test(got[0]) && got[1] === box && got[2] === 1, got);
    }
    await clear(); await type(page, form, '29');
    check('the hint comes back', (await text(page, '.birth .hint')) === hint && !(await page.$('.birth [aria-invalid]')));

    await page.click('[data-do=toggle]'); await page.click(`${form} [name=day]`);
    check('the film waits', !/Pause/.test(await page.getAttribute('.play', 'aria-label')));
    await clear(); await type(page, form, '290307'); await page.keyboard.press('Enter');
    check('29 03 07 is the 29th of March 2007', await until(page, () => /années-lumière/.test(document.querySelector('.result').innerText) && document.querySelectorAll('.result li').length === 3) && (await boxes(page, form)) === '29 03 2007', await boxes(page, form));
    await page.click('[data-do=lang]');
    check('the date survives a change of language', (await boxes(page, form)) === '29 3 2007', await boxes(page, form));
    await end();
  },

  async explore() {
    const { page, end } = await open('#you');
    await page.waitForTimeout(700);
    await type(page, '.birth', '14052007'); await page.click('.birth button');
    await until(page, () => document.querySelectorAll('.result li').length === 3);
    await page.click('[data-do=explore]');
    check('opens from the menu', await until(page, () => document.body.classList.contains('is-exploring'), null, 25000));
    check('its address', (await page.evaluate(() => location.hash)) === '#explorer');
    check('the title has the focus', await page.evaluate(() => document.activeElement.matches('#explorer h2')));
    await page.waitForTimeout(1500);

    const wrong = [];
    for (const id of ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune']) {
      await page.click(`[data-body=${id}]`);
      const got = await page.evaluate(() => ({ title: document.querySelector('.card h2').innerText, facts: document.querySelectorAll('.card dt').length, now: document.querySelector('[aria-current]')?.dataset.body, name: document.querySelector('[aria-current]')?.innerText }));
      await page.waitForTimeout(80);
      if (got.title !== (await page.evaluate((x) => document.querySelector(`[data-body=${x}]`).innerText, id)) || got.facts < (id === 'sun' ? 4 : 6)) wrong.push([id, got]);
    }
    check('nine bodies, each with its card', !wrong.length, wrong);
    await spelled(page, 'around the planets');
    check('age on the planets once the date is known', await page.evaluate(() => /ans?$/.test([...document.querySelectorAll('.card dd')].at(-1).innerText)), await text(page, '.card dl'));
    await page.click('[data-act=compare]');
    check('beside the Earth', await page.evaluate(() => window.lactee.engine.get('system').state.compare === true));
    await page.click('[data-act=compare]');

    await page.keyboard.press('Escape'); await page.waitForTimeout(3200);
    check('escape goes back to the whole', (await page.evaluate(() => window.lactee.engine.get('system').view.id)) === null);
    const spot = await page.evaluate(() => { const { engine } = window.lactee, s = engine.get('system'), b = s.bodies().find((x) => x.id === 'jupiter'); return engine.project(b.at); });
    await page.mouse.click(spot.x, spot.y);
    check('a click on Jupiter opens Jupiter', await until(page, () => document.querySelector('.card h2')?.innerText === 'Jupiter', null, 3000), { spot, card: await text(page, '.card h2') });
    await page.click('[data-body=""]'); await page.waitForTimeout(600);

    await page.focus('[data-speed][aria-checked=true]');
    const v0 = await page.evaluate(() => document.querySelector('[data-speed][aria-checked=true]').dataset.speed);
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(60);
    const v1 = await page.evaluate(() => document.querySelector('[data-speed][aria-checked=true]').dataset.speed);
    check('arrows change the speed of time', Number(v1) === Number(v0) + 1, [v0, v1]);
    await page.click('[data-speed="0"]');
    await page.click('[data-act=pick]');
    const shown = await page.evaluate(() => { const n = new Date(window.lactee.engine.get('system').state.date); return `${n.getUTCDate()} ${n.getUTCMonth() + 1} ${n.getUTCFullYear()}`; });
    check('the date opens in three boxes', (await boxes(page, '.pick')) === shown && await page.evaluate(() => document.activeElement.name === 'day'), await boxes(page, '.pick'));
    for (const k of '20071969') await page.keyboard.press(k);
    await page.keyboard.press('Enter'); await page.waitForTimeout(150);
    check('a date', (await text(page, '.date span')) === '20 juillet 1969' && await page.evaluate(() => document.querySelector('.pick').hidden && document.activeElement.dataset.act === 'pick'), await text(page, '.date span'));
    await page.click('[data-act=pick]'); for (const k of '01012400') await page.keyboard.press(k);
    await page.keyboard.press('Enter');
    check('a year out of reach is refused', /1600/.test(await text(page, '.pick .hint')) && await page.evaluate(() => !document.querySelector('.pick').hidden && document.activeElement.name === 'year'), await text(page, '.pick .hint'));
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    check('escape shuts the form only', await page.evaluate(() => document.querySelector('.pick').hidden && document.body.classList.contains('is-exploring')) && (await text(page, '.date span')) === '20 juillet 1969');
    await page.click('[data-act=pick]'); await page.mouse.click(900, 300); await page.waitForTimeout(100);
    check('a click elsewhere too', await page.evaluate(() => document.querySelector('.pick').hidden));
    await page.click('[data-act=birth]'); await page.waitForTimeout(150);
    check('the day of birth', (await text(page, '.date span')) === '14 mai 2007', await text(page, '.date span'));
    await page.click('[data-act=today]'); await page.waitForTimeout(150);
    check('today', (await text(page, '.date span')) === new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }), await text(page, '.date span'));

    await page.click('[data-act=truth]'); await page.waitForTimeout(2500);
    check('true proportions', (await page.getAttribute('[data-act=truth]', 'aria-pressed')) === 'true' && /vide/i.test(await text(page, '.card')), await text(page, '.card'));
    await page.mouse.move(900, 450);
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -120);
    await page.waitForTimeout(500);
    await page.click('[data-act=truth]');

    // A whole game: the first answer is wrong, the others are right.
    await page.click('[data-act=game]');
    const seen = [];
    for (let k = 0; k < 8; k++) {
      const ask = (await text(page, '.card h2')).replace(/\s/g, ' ');
      const id = ANSWERS[ask];
      seen.push(id ?? ask);
      if (!id) break;
      if (k === 0) { await page.click(`[data-body=${id === 'mars' ? 'venus' : 'mars'}]`); check('a wrong answer gives a hint', (await text(page, '.card h2')).replace(/\s/g, ' ') === ask && !/Clique sur/.test(await text(page, '.card')), await text(page, '.card')); }
      await page.click(`[data-body=${id}]`);
      if (!(await page.$('[data-act=next]'))) { seen.push('not accepted'); break; }
      await page.click('[data-act=next]');
    }
    check('eight challenges, eight planets', new Set(seen).size === 8, seen);
    check('the score', /dont 7 trouvées du premier coup/.test(await text(page, '.card') ?? ''), await text(page, '.card'));
    await page.click('[data-act=quit]');

    await page.click('[data-do=lang]'); await page.waitForTimeout(200);
    check('English in the explorer', /Solar System/i.test(await text(page, '.card') ?? '') && (await page.$$('.bodies button')).length === 10, await text(page, '.card'));
    await page.click('[data-do=lang]'); await page.waitForTimeout(200);

    await page.click('[data-act=back]');
    check('back to the story, at the same place', await until(page, () => !document.body.classList.contains('is-exploring') && document.querySelector('#explorer').hidden && window.lactee.chapters[window.lactee.here.i].id === 'you' && window.lactee.engine.isReady('neighbours') && !document.querySelector('.wait'), null, 20000), await where(page));
    check('the maps of the planets are freed', await page.evaluate(() => !window.lactee.engine.entries.has('system')));
    await page.click('[data-do=explore]');
    check('opens a second time', await until(page, () => document.body.classList.contains('is-exploring'), null, 25000));
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    check('escape closes', await page.evaluate(() => !document.body.classList.contains('is-exploring')));
    await end();
  },

  async phone() {
    for (const [width, height] of [[390, 844], [320, 568], [844, 390], [667, 375]]) {
      const { page, end } = await open('', { viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      const wide = [], hidden = [];
      const n = await page.evaluate(() => window.lactee.chapters.length);
      await page.evaluate(() => { window.lactee.hold = true; });
      for (const lang of ['fr', 'en']) {
        if (lang === 'en') await page.evaluate(() => document.querySelector('[data-do=lang]').click());
        // Every text must fit between the menu and the player.
        const out = await page.evaluate(() => {
          const top = document.querySelector('#top').getBoundingClientRect(), player = document.querySelector('#player').getBoundingClientRect(), l = [];
          for (const e of document.querySelectorAll('.beat')) { const r = e.getBoundingClientRect(); if (r.right > innerWidth + 1 || r.left < 0 || r.height > player.top - top.bottom + 2) l.push([e.dataset.at, Math.round(r.left), Math.round(r.right), Math.round(r.height), Math.round(player.top - top.bottom)]); }
          return { l, scroll: document.documentElement.scrollWidth, menu: Math.max(...[...document.querySelectorAll('#top a, #top button')].map((b) => b.getBoundingClientRect().right)) };
        });
        if (out.scroll > width || out.menu > width) wide.push([lang, out.scroll, out.menu]);
        if (out.l.length) hidden.push([lang, out.l]);
      }
      check(`${width}x${height}: nothing sticks out`, !wide.length, wide);
      check(`${width}x${height}: the texts of ${n} chapters fit`, !hidden.length, hidden);
      if (width === 390) {
        await page.evaluate(() => { window.lactee.hold = false; document.querySelector('[data-do=explore]').click(); });
        check('explorer on a phone', await until(page, () => document.body.classList.contains('is-exploring'), null, 25000));
        await page.waitForTimeout(800);
        await page.tap('[data-body=mars]'); await page.waitForTimeout(500);
        check('a tap opens Mars', (await text(page, '.card h2')) === 'Mars');
        await page.evaluate(() => window.lactee.engine.get('system').go('neptune')); // chosen in the picture, not in the list
        check('the list slides to the chosen planet', await until(page, () => { const b = document.querySelector('.bodies [aria-current]'), r = b.getBoundingClientRect(); return b.dataset.body === 'neptune' && r.left > 0 && r.right < innerWidth - 40; }, null, 4000));
        const small = await page.evaluate(() => [...document.querySelectorAll('#explorer button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 32).map((b) => `${b.innerText} ${Math.round(b.getBoundingClientRect().height)}`));
        check('buttons are big enough for a finger', !small.length, small);
      }
      if (width === 667) {
        await page.evaluate(() => { window.lactee.hold = false; document.querySelector('[data-do=explore]').click(); });
        await until(page, () => document.body.classList.contains('is-exploring'), null, 25000);
        await page.tap('[data-body=saturn]'); await page.waitForTimeout(400);
        const rows = await page.evaluate(() => ['#top', '.bodies', '.card', '.deck'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }));
        check('on its side: the menu, the planets, the card and the commands do not touch', rows[0][0] >= 0 && rows[1][1] <= rows[2][0] + 1 && rows[2][1] <= rows[3][0] && rows[3][1] <= height, rows);
        check('the card scrolls to its end', await page.evaluate(() => { const c = document.querySelector('.card'); c.scrollTop = 9999; const b = c.querySelector('[data-act=compare]').getBoundingClientRect(), r = c.getBoundingClientRect(); return c.scrollTop > 0 && b.bottom <= r.bottom - 20; }));
      }
      await end();
    }
  },

  async flat() {
    const { page, problems } = await open('', { init: () => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function f(kind, ...rest) { return /webgl/.test(kind) ? null : get.call(this, kind, ...rest); }; } });
    await page.waitForTimeout(500);
    const seen = await page.evaluate(() => ({ note: document.querySelector('#story > p')?.innerText, words: [...document.querySelectorAll('.beat')].every((b) => getComputedStyle(b).opacity === '1'), pictures: [...document.querySelectorAll('#story img')].filter((i) => i.getBoundingClientRect().width > 200).length }));
    check('without WebGL 2: the words, the pictures, a note', seen.words && seen.pictures === 16 && /3D/.test(seen.note ?? ''), seen);
    await page.click('[data-do=chapters]'); await page.click('dialog [data-go=orion]'); await page.waitForTimeout(900);
    check('the list of chapters scrolls to the text', await page.evaluate(() => Math.abs(document.getElementById('orion').getBoundingClientRect().top) < innerHeight / 2));
    await page.click('[data-do=lang]');
    check('English', (await page.evaluate(() => document.documentElement.lang)) === 'en' && (await page.evaluate(() => document.querySelectorAll('#story img').length)) === 16);
    check('no crash', !problems.some((p) => /TypeError|ReferenceError/.test(p)), problems);
  },

  /** Only on a server that behaves like the real host: tools/serve.mjs, or the site online. */
  async lost() {
    const deep = new URL('nowhere/at/all', base).href, answer = await fetch(deep);
    if ((await (await fetch(base)).text()).includes('/@vite/client')) { console.log('  --  not on the development server'); return; }
    check('a wrong address answers 404', answer.status === 404, answer.status);
    const page = await browser.newPage(), failed = [];
    page.on('response', (r) => { if (r.status() >= 400 && r.url() !== deep) failed.push(r.url()); });
    await page.goto(deep);
    check('and shows its own page, with its styles', (await text(page, 'h1')) === 'Rien ici' && !failed.length && await page.evaluate(() => getComputedStyle(document.querySelector('.button')).borderRadius === '999px'), failed);
    await page.click('.button'); await page.waitForLoadState();
    check('and leads back to the start', new URL(page.url()).pathname === new URL(base).pathname);
    await page.close();
  },

  async noscript() {
    const { page } = await open('', { javaScriptEnabled: false }, false);
    await page.waitForTimeout(500);
    // Without JavaScript the page cannot be questioned from inside: read it from outside.
    const h = await page.locator('#story h2, #story h1').count(), body = await page.locator('#story').innerText().catch(() => ''), picture = await page.locator('#story img').first().boundingBox().catch(() => null);
    check('without JavaScript: the whole story is there', h >= 16 && body.length > 4000, [h, body.length]);
    check('and its pictures', !!picture && picture.width > 200, picture);
  },
};

const ANSWERS = {
  'Trouve la planète la plus chaude.': 'venus',
  'Laquelle flotterait sur l’eau ?': 'saturn',
  'Laquelle roule, couchée sur le côté ?': 'uranus',
  'Où se trouve le plus haut volcan du Système solaire ?': 'mars',
  'Laquelle a le jour le plus court ?': 'jupiter',
  'Où fêterais-tu ton anniversaire tous les 88 jours ?': 'mercury',
  'Laquelle a été découverte par le calcul ?': 'neptune',
  'Laquelle est la plus dense, la plus lourde à taille égale ?': 'earth',
};

for (const id of wanted) { console.log(`\n${id}`); try { await PARTS[id](); } catch (e) { check(`${id} runs to the end`, false, String(e.stack ?? e).slice(0, 600)); } }
console.log(`\n${total - bad} of ${total} checks passed`);
await browser.close();
process.exitCode = bad ? 1 : 0;
