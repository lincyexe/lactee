import { t } from '../i18n.js';
import { CHAPTERS, UI } from '../story/content.js';
import { CREDITS } from '../story/credits.js';

const CROSS = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 3l14 14M17 3L3 17"/></svg>';

function open(className, html, label) {
  const d = document.createElement('dialog');
  d.className = className;
  d.setAttribute('aria-label', label);
  d.innerHTML = `<button class="shut" aria-label="${t(UI.close)}">${CROSS}</button><div>${html}</div>`;
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('.shut')) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}

const links = (list) => `<ul>${list.map(([name, href]) => `<li><a href="${href}" target="_blank" rel="noopener">${name}</a></li>`).join('')}</ul>`;

/** "How do we know?", with links to the sources. */
export function openKnow(id) {
  const c = CHAPTERS.find((x) => x.id === id);
  open('panel', `<h2>${t(UI.know)}</h2><p>${t(c.know.text)}</p>${links(c.know.links)}`, t(UI.know));
}

export function openCredits() {
  open('panel', `<h2>${t(UI.credits)}</h2>${CREDITS.map((s) => `<h3>${t(s.title)}</h3><p>${t(s.text)}</p>${s.links ? links(s.links) : ''}`).join('')}`, t(UI.credits));
}

/** All the chapters as a contact sheet. */
export function openChapters(current, go) {
  const d = open('sheet', `<h2>${t(UI.chapters)}</h2><ol class="grid">${CHAPTERS.filter((c) => c.id !== 'end').map((c) =>
    `<li><button data-go="${c.id}"><img src="./stills/${c.id}.webp" width="640" height="400" loading="lazy" alt=""><span${c.id === current ? ' class="is-now" aria-current="step"' : ''}>${t(c.title)}</span></button></li>`).join('')}</ol>`, t(UI.chapters));
  d.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) { d.close(); go(b.dataset.go); } });
  return d;
}
