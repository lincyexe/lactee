// The story as HTML. Runs in the browser and at build time, so that the text is in the page without JavaScript.
import { t as translate } from '../i18n.js';
import { dateForm } from '../ui/date.js';
import { CHAPTERS, LIVES, UI } from './content.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function renderStory(lang) {
  const t = (v) => esc(translate(v, lang));
  const words = (b, id) => `${b.head ? `<h2${id ? ` id="h-${id}"` : ''}>${t(b.head)}</h2>` : ''}${b.text ? `<p>${t(b.text)}</p>` : ''}${b.data ? `<ul class="data">${translate(b.data, lang).map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}`;
  const kinds = {
    title: () => `<h1>${UI.name}</h1><p>${t(UI.tagline)}</p><div class="actions"><button class="button" data-do="play">${t(UI.start)}</button><span>${t(UI.scroll)}</span></div>`,
    mass: (b, c) => `${words(b, c.id)}<div class="masses" role="radiogroup" aria-labelledby="h-${c.id}">${Object.entries(LIVES).sort((x, y) => x[0] - y[0]).map(([m, l]) =>
      `<button class="mass" role="radio" aria-checked="${m === '10'}" tabindex="${m === '10' ? 0 : -1}" data-mass="${m}"><i></i>${t(l.size)}</button>`).join('')}</div><p class="life" aria-live="polite"></p>`,
    birth: (b, c) => `<div class="ask">${words(b, c.id)}<form class="birth">${dateForm({ title: UI.birthday, button: UI.find, hint: UI.privacy }, { lang, birthday: true })}</form></div><div class="result" aria-live="polite" hidden></div>`,
    end: (b, c) => `<h2 id="h-${c.id}">${t(UI.end)}</h2><p>${t(UI.endText)}</p><div class="actions"><button class="button" data-do="explore">${t(UI.explore)}</button><button class="link" data-do="again">${t(UI.again)}</button></div><p class="hint">${t(UI.by)} <button class="link" data-do="credits">${t(UI.credits)}</button></p>`,
  };
  return CHAPTERS.map((c, i) => `<section class="chapter" id="${c.id}" data-n="${c.screens}" aria-label="${t(c.title)}"><img class="still" src="./stills/${c.id}.webp" width="960" height="600" loading="lazy" alt="">${c.beats.map((b, k) =>
    `<div class="beat${b.kind ? ` beat--${b.kind}` : ''}" data-at="${i}.${k}">${(kinds[b.kind] ?? ((x) => words(x)))(b, c)}${c.know && k === c.beats.length - 1 ? `<button class="know" data-know="${c.id}">${t(UI.know)}</button>` : ''}</div>`).join('')}</section>`).join('\n');
}
