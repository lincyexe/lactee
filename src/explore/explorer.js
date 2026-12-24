// The free exploration of the Solar System: what the visitor reads and touches. The picture is in src/scenes/system/.
import { clamp } from '../engine/math.js';
import { i18n, number, t } from '../i18n.js';
import { dateForm, fillDate, readDate } from '../ui/date.js';
import { BODIES, CHALLENGES, SPEEDS, TEXT } from './bodies.js';

const DAY = 864e5, FIRST = Date.UTC(1600, 0, 1), LAST = Date.UTC(2400, 0, 1);
const $ = (s, root) => root.querySelector(s), $$ = (s, root) => [...root.querySelectorAll(s)];
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const strip = matchMedia('(max-width: 760px), (max-height: 520px)'); // the list of planets lies under the menu: same rule in main.css

export class Explorer {
  constructor({ engine, root, labels, birth, onClose }) {
    Object.assign(this, { engine, root, labels, birth, onClose, open: false, speed: 0, game: null, veil: 1, shown: '', shift: [0.1, 0], fingers: new Map() });
    this.listen();
  }

  async enter() {
    const { engine } = this;
    // The maps of the planets are heavy: free the scenes of the story, except the one on screen until we are ready.
    for (const id of [...engine.entries.keys()]) if (id !== engine.frontId && id !== 'system') engine.release(id);
    this.scene = (await engine.load('system')).scene;
    this.scene.state.date = Date.now();
    this.speed = SPEEDS[1].days; this.veil = 1; this.game = null; this.open = true;
    this.scene.go(null, true); this.scene.state.compare = false; this.scene.state.truth = 0;
    this.root.hidden = false;
    this.write();
    $('h2', this.root).focus({ preventScroll: true });
  }

  close() {
    this.open = false; this.root.hidden = true; this.labels.top = 56;
    this.onClose();
  }

  // ---------- words ----------

  /** Everything again: at the start and after a change of language. */
  write() {
    if (!this.scene) return;
    this.root.innerHTML = `
      <div class="card" aria-live="polite"></div>
      <nav class="bodies" aria-label="${t(TEXT.list)}"><button data-body="">${t(TEXT.overview)}</button>${BODIES.map((b) => `<button data-body="${b.id}">${t(b.name)}</button>`).join('')}</nav>
      <div class="deck">
        <div class="date"><button data-act="pick" aria-expanded="false" title="${t(TEXT.pick)}"><span></span></button><form class="pick" hidden>${dateForm({ title: TEXT.pick, button: TEXT.leap, hint: TEXT.range })}</form></div>
        <div class="speeds" role="radiogroup" aria-label="${t(TEXT.time)}">${SPEEDS.map((s, i) => `<button role="radio" data-speed="${i}">${t(s.name)}</button>`).join('')}</div>
        <button data-act="today">${t(TEXT.today)}</button>${this.birth.given ? `<button data-act="birth">${t(TEXT.birth)}</button>` : ''}
        <span class="gap"></span>
        <button data-act="truth" aria-pressed="false">${t(TEXT.truth)}</button><button data-act="game">${t(TEXT.games)}</button><button data-act="back">${t(TEXT.back)}</button>
      </div>`;
    this.shown = ''; this.listed = undefined;
    this.paint(); this.say();
  }

  facts(b) {
    const here = [[TEXT.size, `${number(b.km)} km${b.id === 'earth' ? '' : ` <small>(${t({ fr: `${number(b.earths, b.earths < 10 ? 1 : 0)} ${b.earths >= 2 ? 'Terres' : 'Terre'}`, en: `${number(b.earths, b.earths < 10 ? 1 : 0)} Earth${b.earths > 1 ? 's' : ''}` })})</small>`}`]];
    if (b.light) here.push([TEXT.light, b.light]);
    here.push([b.id === 'sun' ? TEXT.spin : TEXT.day, t(b.day)]);
    if (b.year) here.push([TEXT.year, t(b.year)]);
    here.push([TEXT.heat, t(b.heat)]);
    if (b.moons !== undefined) here.push([TEXT.moons, number(b.moons)]);
    if (b.id !== 'earth') here.push([TEXT.weight, t({ fr: `${number(Math.round(60 * b.pull))} kg ici`, en: `${number(Math.round(60 * b.pull))} kg here` })]);
    if (this.birth.given && b.days) { const n = (Date.now() - this.birth.date) / DAY / b.days, digits = n < 10 ? 1 : 0; here.push([TEXT.age, t({ fr: `${number(digits ? n : Math.floor(n), digits)} an${n >= 2 ? 's' : ''}`, en: `${number(digits ? n : Math.floor(n), digits)} year${n === 1 ? '' : 's'}` })]); }
    return `<dl>${here.map(([k, v]) => `<div><dt>${t(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  }

  /** What the card says now. */
  say() {
    const { view, state } = this.scene, b = BODIES.find((x) => x.id === view.id), card = $('.card', this.root), g = this.game;
    let html;
    if (g?.over) {
      const n = g.first;
      html = `<h2 tabindex="-1">${t(TEXT.over)}</h2><p>${t({ fr: `Huit planètes, dont ${n} trouvée${n > 1 ? 's' : ''} du premier coup.`, en: `Eight planets, ${n} of them found on the first try.` })}</p><p class="row"><button class="button" data-act="game">${t(TEXT.replay)}</button><button class="link" data-act="quit">${t(TEXT.quit)}</button></p>`;
    } else if (g) {
      const q = g.list[g.at];
      html = `<p class="chapter-name">${t({ fr: `Défi ${g.at + 1} sur ${g.list.length}`, en: `Challenge ${g.at + 1} of ${g.list.length}` })}</p>`;
      html += g.found
        ? `<h2 tabindex="-1">${t(BODIES.find((x) => x.id === q.id).name)}</h2><p>${g.missed ? '' : `${t(TEXT.yes)} `}${t(q.win)}</p><p class="row"><button class="button" data-act="next">${t(TEXT.next)}</button><button class="link" data-act="quit">${t(TEXT.quit)}</button></p>`
        : `<h2 tabindex="-1">${t(q.ask)}</h2><p>${g.wrong ? `${t(TEXT.no)} ${t(q.hint)}` : t({ fr: 'Clique sur la bonne planète.', en: 'Click on the right planet.' })}</p><p class="row"><button class="link" data-act="skip">${t(TEXT.skip)}</button><button class="link" data-act="quit">${t(TEXT.quit)}</button></p>`;
    } else if (b) {
      html = `<h2 tabindex="-1">${t(b.name)}</h2><p>${t(b.text)}</p>${this.facts(b)}${b.id === 'earth' ? '' : `<p class="row"><button class="link" data-act="compare">${t(state.compare ? TEXT.uncompare : TEXT.compare)}</button></p>`}`;
    } else html = state.truth ? `<h2 tabindex="-1">${t(TEXT.empty)}</h2><p>${t(TEXT.emptyText)}</p>` : `<h2 tabindex="-1">${t(TEXT.whole)}</h2><p>${t(TEXT.intro)}</p><p class="hint">${t(TEXT.squeezed)}</p>`;
    const had = card.contains(document.activeElement), was = $('h2', card)?.textContent; // the button just pressed is about to go
    card.innerHTML = html;
    if (had) $('h2', card)?.focus({ preventScroll: true });
    if ($('h2', card).textContent !== was) card.scrollTop = 0;
    this.crowd();
  }

  /** Where the words of the page are: the names of the picture stay out of there. A card too tall for the screen scrolls. */
  crowd() {
    const { root } = this, card = $('.card', root), over = strip.matches ? 112 : 64;
    this.labels.top = strip.matches ? 108 : 56;
    root.style.setProperty('--over', `${over}px`); root.style.setProperty('--under', `${root.clientHeight - $('.deck', root).offsetTop + 12}px`);
    card.classList.remove('is-long'); card.classList.toggle('is-long', card.offsetTop < over);
    this.busy = ['.card', '.bodies', '.deck'].map((c) => { const { left, top, right, bottom } = $(c, this.root).getBoundingClientRect(); return { left, top, bottom, right: c === '.card' ? right : innerWidth }; });
  }

  /** Date and states of the buttons, every frame but only when something changed. */
  paint() {
    const { state, view } = this.scene, day = new Date(state.date).toLocaleDateString(i18n.lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const now = [day, this.speed, view.id, state.truth, !!this.game].join();
    if (now === this.shown) return;
    this.shown = now;
    $('.date span', this.root).textContent = day;
    $$('[data-speed]', this.root).forEach((b) => { const on = SPEEDS[b.dataset.speed].days === this.speed; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
    $$('[data-body]', this.root).forEach((b) => { if ((b.dataset.body || null) === view.id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
    $('[data-act=truth]', this.root).setAttribute('aria-pressed', String(!!state.truth)); $('[data-act=game]', this.root).setAttribute('aria-pressed', String(!!this.game));
    if (this.listed === view.id) return;
    // On a phone the list is a strip that slides: bring the chosen planet into sight.
    const list = $('.bodies', this.root), b = $('[aria-current]', list), still = this.listed === undefined || matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.listed = view.id;
    if (b) list.scrollTo({ left: b.offsetLeft - (list.clientWidth - b.offsetWidth) / 2, behavior: still ? 'instant' : 'smooth' });
  }

  // ---------- commands ----------

  select(id) {
    const g = this.game;
    if (g && !g.over && !g.found && id) {
      if (id !== g.list[g.at].id) { g.wrong = true; g.missed = true; this.say(); return; }
      this.find();
    } else if (g && !g.found) { this.scene.go(id); return; }
    this.scene.state.compare = false;
    this.scene.go(id);
    this.say();
  }

  find() { const g = this.game; g.found = true; if (!g.missed) g.first++; }

  act(name) {
    const { state } = this.scene, g = this.game;
    if (name === 'today') { state.date = Date.now(); if (this.speed > 2) this.speed = SPEEDS[1].days; } else if (name === 'birth') this.leap(this.birth.day); else if (name === 'pick') this.pick($('.pick', this.root).hidden); else if (name === 'back') this.close();
    else if (name === 'compare') { state.compare = !state.compare; this.say(); } else if (name === 'truth') {
      state.truth = state.truth ? 0 : 1;
      if (this.scene.view.id) this.scene.go(null);
      this.game = null; this.say();
    } else if (name === 'game') {
      const list = [...CHALLENGES]; for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
      this.game = { list, at: 0, first: 0 }; state.truth = 0; this.scene.go(null); this.say();
    } else if (name === 'skip') { g.missed = true; this.find(); this.scene.go(g.list[g.at].id); this.say(); } else if (name === 'next') {
      Object.assign(g, { at: g.at + 1, found: false, wrong: false, missed: false }); g.over = g.at === g.list.length; this.scene.go(null); this.say();
    } else if (name === 'quit') { this.game = null; this.scene.go(null); this.say(); }
  }

  /** Stops time on a day, '1969-07-20'. */
  leap(day) { this.scene.state.date = Date.parse(day) + DAY / 2; this.speed = 0; }

  /** Opens or shuts the small form above the date. */
  pick(open) {
    const form = $('.pick', this.root), b = $('[data-act=pick]', this.root), { day } = form.elements;
    if (form.hidden === !open) return;
    if (!open && form.contains(document.activeElement)) b.focus({ preventScroll: true });
    form.hidden = !open; b.setAttribute('aria-expanded', String(open));
    if (open) { fillDate(form, iso(this.scene.state.date)); day.focus({ preventScroll: true }); day.select(); }
  }

  /** The body under the pointer: its name or its disc. */
  hit(x, y) {
    const { scene } = this, named = this.labels.placed.find((r) => x > r.left - 8 && x < r.right + 8 && y > r.top - 6 && y < r.bottom + 6);
    if (named && BODIES.some((b) => b.id === named.id)) return named.id;
    let best = null, least = 1;
    for (const b of scene.bodies()) {
      const at = this.disc(b);
      if (!at.front) continue;
      const d = Math.hypot(at.x - x, at.y - y) / Math.max(at.r, 24);
      if (d < least) { least = d; best = b.id; }
    }
    return best;
  }

  /** Middle and radius of a body on screen, in pixels. */
  disc(b) {
    const { engine, scene } = this, at = engine.project(b.at, {});
    at.r = ((b.r / Math.max(scene.camera.position.distanceTo(b.at), 1e-9)) * engine.height) / 2 / Math.tan((scene.camera.fov * Math.PI) / 360);
    return at;
  }

  /** Where no name may go: the words of the page and, in the whole view, the Sun (labels keep 14 pixels away: a little less here). */
  taken() {
    if (this.scene.view.id !== null) return this.busy;
    const { x, y, r } = this.disc(this.scene.bodies().find((b) => b.id === 'sun')), k = r - 11;
    return [...this.busy, { left: x - k, right: x + k, top: y - k, bottom: y + k }];
  }

  listen() {
    const { root } = this, canvas = this.engine.canvas;
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.body !== undefined) this.select(b.dataset.body || null);
      else if (b.dataset.speed !== undefined) { this.speed = SPEEDS[b.dataset.speed].days; b.focus(); } else if (b.dataset.act) this.act(b.dataset.act);
    });
    root.addEventListener('submit', (e) => {
      e.preventDefault();
      const day = readDate(e.target, { first: iso(FIRST), last: iso(LAST - DAY), early: TEXT.range, late: TEXT.range });
      if (day) { this.leap(day); this.pick(false); }
    });
    document.addEventListener('pointerdown', (e) => { if (this.open && !e.target.closest('.date')) this.pick(false); });
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('.pick', root).hidden) { e.stopPropagation(); this.pick(false); }
      const n = { ArrowRight: 1, ArrowLeft: -1 }[e.key], b = e.target;
      if (n && b.dataset.speed !== undefined) { const next = $$('[data-speed]', root)[(Number(b.dataset.speed) + n + SPEEDS.length) % SPEEDS.length]; next.focus(); next.click(); }
    });
    document.addEventListener('keydown', (e) => {
      if (!this.open || document.querySelector('dialog[open]') || e.key !== 'Escape') return;
      if (this.scene.view.id && !this.game) this.select(null); else this.close();
    });

    canvas.addEventListener('pointerdown', (e) => {
      if (!this.open || e.button) return;
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.press = this.fingers.size === 1 ? { x: e.clientX, y: e.clientY, at: performance.now(), moved: false } : null;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.open) return;
      const f = this.fingers.get(e.pointerId);
      if (!f) { canvas.classList.toggle('is-over', e.pointerType === 'mouse' && this.hit(e.clientX, e.clientY) !== null); return; }
      const dx = e.clientX - f.x, dy = e.clientY - f.y;
      if (this.fingers.size === 1) this.scene.turn((dx / innerWidth) * 4.2, (dy / innerHeight) * 2.6);
      else { const spread = () => { const [a, b] = [...this.fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); }, was = spread(); Object.assign(f, { x: e.clientX, y: e.clientY }); this.scene.zoom(was / Math.max(spread(), 1)); }
      Object.assign(f, { x: e.clientX, y: e.clientY });
      if (this.press && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > 7) this.press.moved = true;
    });
    const end = (e) => {
      if (!this.fingers.delete(e.pointerId) || !this.press) return;
      const { moved, at } = this.press; this.press = null;
      if (this.open && e.type === 'pointerup' && !moved && performance.now() - at < 500) { const id = this.hit(e.clientX, e.clientY); if (id && id !== this.scene.view.id) this.select(id); }
    };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', (e) => { if (!this.open) return; e.preventDefault(); this.scene.zoom(Math.exp(clamp(e.deltaY, -120, 120) * 0.0016)); }, { passive: false });
    addEventListener('resize', () => { if (this.open) this.crowd(); });
  }

  // ---------- one frame ----------

  frame(time, dt, raw) {
    const { engine, scene } = this, portrait = engine.aspect < 0.9, whole = scene.view.id === null;
    const next = scene.state.date + this.speed * DAY * dt;
    if (next > FIRST && next < LAST) scene.state.date = next; else this.speed = 0;
    this.veil = Math.max(0, this.veil - dt / 0.9);
    const goal = portrait ? [0, whole ? 0.16 : 0.5] : [whole ? 0.03 : engine.aspect > 2 ? 0.27 : 0.23, whole ? 0.09 : 0.03];
    this.shift = this.shift.map((v, i) => v + (goal[i] - v) * Math.min(1, dt * 2.5));
    engine.render({ a: { scene: 'system', shot: 'free', p: 0 }, shift: this.shift, veil: this.veil > 0 ? [0, 0, 0, this.veil] : null }, time, dt);
    engine.watch(raw);
    this.labels.update(engine, this.taken(), 1 - this.veil);
    this.paint();
  }
}
