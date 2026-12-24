// A date in three boxes: day, month, year. Browsers have a date field of their own, but it follows the language of the browser, not of the page:
// in American English it starts with the month, and a visitor who typed 29 got February, then 9.
import { t } from '../i18n.js';

const BOXES = [['day', 2, { fr: 'Jour', en: 'Day' }], ['month', 2, { fr: 'Mois', en: 'Month' }], ['year', 4, { fr: 'Année', en: 'Year' }]];
const WRONG = {
  empty: { fr: 'Écris le jour, le mois et l’année.', en: 'Type the day, the month and the year.' },
  short: { fr: 'Écris l’année en entier, comme 2007.', en: 'Type the whole year, like 2007.' },
  never: { fr: 'Cette date n’existe pas.', en: 'That date does not exist.' },
};

/** What goes inside the <form>. Runs at build time too. The last line holds the hint, or what is wrong with the date. */
export const dateForm = ({ title, button, hint }, { lang, birthday = false } = {}) => `<fieldset class="when"><legend>${t(title, lang)}</legend>${BOXES.map(([id, size, name]) =>
  `<label>${t(name, lang)}<input name="${id}" inputmode="numeric" maxlength="${size}" autocomplete="${birthday ? `bday-${id}` : 'off'}"></label>`).join('')}</fieldset><button class="button">${t(button, lang)}</button><p class="hint" role="status">${t(hint, lang)}</p>`;

const boxes = (form) => BOXES.map(([id]) => form.elements[id]);
const enter = (box, end = false) => { box.focus({ preventScroll: true }); if (end) box.setSelectionRange(4, 4); else box.select(); };

/** Puts '2007-03-29' in the boxes. */
export function fillDate(form, day) {
  const [y, m, d] = day.split('-').map(Number);
  boxes(form).forEach((b, i) => { b.value = [d, m, y][i]; });
}

/** Without words: the hint comes back. */
function say(form, words, box) {
  const line = form.querySelector('.hint');
  line.dataset.hint ??= line.textContent;
  line.textContent = words ?? line.dataset.hint;
  line.classList.toggle('is-wrong', !!words);
  for (const b of boxes(form)) if (b === box) b.setAttribute('aria-invalid', 'true'); else b.removeAttribute('aria-invalid');
  if (box) enter(box);
}

/** The date in the boxes, as '2007-03-29'. When it cannot be used, the form says why and the answer is null. */
export function readDate(form, { first, last, early, late }) {
  const [day, month, year] = boxes(form), no = (words, box) => { say(form, t(words), box); return null; };
  const blank = boxes(form).find((b) => !b.value);
  if (blank) return no(WRONG.empty, blank);
  if (year.value.length === 2) year.value = Number(year.value) + (Number(year.value) > new Date().getFullYear() % 100 ? 1900 : 2000);
  if (year.value.length < 4) return no(WRONG.short, year);
  const text = `${year.value}-${month.value.padStart(2, '0')}-${day.value.padStart(2, '0')}`, date = new Date(`${text}T12:00Z`);
  if (Number.isNaN(+date) || date.toISOString().slice(0, 10) !== text) return no(WRONG.never, Number(month.value) > 0 && Number(month.value) < 13 ? day : month);
  if (text < first) return no(early, year);
  if (text > last) return no(late, year);
  return text;
}

/** Typing. A full box leads to the next one, and only a full one. Called once, for every date of the page. */
export function listenDates() {
  let led = null; // the box the visitor was just led to
  const around = (e) => {
    const all = [...(e.target.closest?.('.when')?.querySelectorAll('input') ?? [])], k = all.indexOf(e.target);
    return k < 0 ? {} : { box: all[k], before: all[k - 1], after: all[k + 1] };
  };
  document.addEventListener('input', (e) => {
    const { box, after } = around(e);
    if (!box) return;
    const digits = box.value.replace(/\D/g, ''), ended = /[\s/.,-]/.test(box.value); // 9/3/2007: the slash ends the box
    if (digits !== box.value) box.value = digits;
    say(box.form);
    if (after && digits && /^insert(Composition)?Text$/.test(e.inputType) && (ended || digits.length === box.maxLength)) { enter(after); if (!ended) led = after; }
  });
  document.addEventListener('keydown', (e) => {
    const { box, before, after } = around(e), was = led;
    led = null;
    if (!box || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Tab' && !e.shiftKey && was === box) e.preventDefault(); // pressed out of habit after a full box: we are there already
    else if (e.key === 'Backspace' && before && !box.value) { e.preventDefault(); before.value = before.value.slice(0, -1); enter(before, true); }
    else if (e.key === 'ArrowLeft' && before && !box.selectionStart) { e.preventDefault(); enter(before); }
    else if (e.key === 'ArrowRight' && after && box.selectionEnd === box.value.length) { e.preventDefault(); enter(after); }
  });
  document.addEventListener('focusin', () => { led = null; });
  document.addEventListener('click', (e) => { around(e).box?.select(); });
  document.addEventListener('paste', (e) => {
    const { box } = around(e), text = box ? e.clipboardData.getData('text').trim() : '';
    const parts = /^(\d{4})\D(\d\d?)\D(\d\d?)$/.exec(text)?.slice(1) ?? /^(\d\d?)\D(\d\d?)\D(\d{4})$/.exec(text)?.slice(1).reverse();
    if (!parts) return;
    e.preventDefault(); fillDate(box.form, parts.join('-')); say(box.form); enter(boxes(box.form)[2], true);
  });
}
