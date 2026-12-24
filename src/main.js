import { Engine } from './engine/engine.js';
import { clamp, damp } from './engine/math.js';
import { scenes } from './scenes/index.js';
import { CHAPTERS, LIVES, UI } from './story/content.js';
import { renderStory } from './story/render.js';
import { Timeline } from './story/timeline.js';
import { readClock } from './story/clock.js';
import { OLDEST, describe, findStar } from './story/birth.js';
import { Labels } from './ui/labels.js';
import { fillDate, listenDates, readDate } from './ui/date.js';
import { openChapters, openCredits, openKnow } from './ui/dialogs.js';
import { Sound } from './ui/sound.js';
import { i18n, setLang, t } from './i18n.js';

const $ = (s, root = document) => root.querySelector(s), $$ = (s, root = document) => [...root.querySelectorAll(s)];
const canvas = $('#view'), story = $('#story'), root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const query = new URLSearchParams(location.search);
const timeline = new Timeline(CHAPTERS), labels = new Labels($('#labels'));
const index = (id) => CHAPTERS.findIndex((c) => c.id === id);

const ICON = {
  play: '<svg viewBox="0 0 17 17" aria-hidden="true"><path d="M3 1.2v14.6L15.6 8.5z"/></svg>',
  pause: '<svg viewBox="0 0 17 17" aria-hidden="true"><path d="M3 1.5h3.8v14H3zM10.2 1.5H14v14h-3.8z"/></svg>',
};

let engine, explorer = null, sound = null;
let y = 0, here = { i: 0, p: 0 }, time = 0, last = 0;
let auto = false, travel = null, cut = null, mass = 10;
let beats = [], active = null, busy = null, clockText = '', glow = 0;
const EMPTY = [];
const orbit = { yaw: 0, pitch: 0, goalYaw: 0, goalPitch: 0, x: 0, y: 0, held: false };
const birth = { given: false, date: new Date(Date.now() - 19 * 365.25 * 864e5), found: null };

// ---------- words ----------

function write() {
  root.lang = i18n.lang;
  document.title = t({ fr: 'Lactée, l’histoire de notre galaxie en 3D', en: 'Lactée, the story of our galaxy in 3D' });
  $('.skip').textContent = t(UI.skip);
  $('#top').innerHTML = `<a class="brand" href="./">${UI.name}</a><nav aria-label="${t({ fr: 'Menu', en: 'Menu' })}"><button class="link" data-do="chapters">${t(UI.chapters)}</button><button class="link" data-do="explore" aria-pressed="${!!explorer?.open}">${t(UI.exploreShort)}</button><button class="link" data-do="sound" aria-pressed="${!!sound?.on}">${t(UI.sound)}</button><button class="link" data-do="lang" lang="${i18n.lang === 'fr' ? 'en' : 'fr'}">${t(UI.language)}</button></nav>`;
  $('#player').innerHTML = `<button class="play" data-do="toggle"></button><div class="track">${CHAPTERS.map((c, i) => `<button data-go="${c.id}" data-n="${c.screens}" aria-label="${t(c.title)}"><span class="tip" aria-hidden="true">${t(c.title)}</span></button>`).join('')}</div><div class="clock" aria-hidden="true"><b></b><span></span></div>`;
  story.innerHTML = renderStory(i18n.lang);
  $$('[data-n]').forEach((e) => e.style.setProperty('--n', e.dataset.n));
  $$('.mass').forEach((e) => { const l = LIVES[e.dataset.mass]; const i = $('i', e); i.style.setProperty('--c', l.color); i.style.setProperty('--d', { 0.2: '7px', 1: '11px', 10: '17px', 30: '23px' }[e.dataset.mass]); });
  if (birth.given) fillDate($('.birth'), birth.day);
  beats = $$('.beat').map((e) => { const [i, k] = e.dataset.at.split('.').map(Number); return { e, i, k, beat: CHAPTERS[i].beats[k], show: -1 }; });
  labels.clear(); clockText = ''; active = null;
  setPlay(auto);
  if (birth.found) $('.result').innerHTML = describe(birth.found, birth.date, birth.given);
}

function setPlay(on) {
  auto = on;
  const b = $('.play');
  if (b) { b.innerHTML = on ? ICON.pause : ICON.play; b.setAttribute('aria-label', t(on ? UI.pause : UI.play)); }
}

// ---------- moving through the story ----------

const scrollGoal = (i, p) => timeline.scrollAt(i, p);

/** Close targets are reached by scrolling, distant ones by a short fade through black. */
function goTo(i, p = 0.1) {
  const goal = scrollGoal(i, p), far = Math.abs(goal - scrollY) > innerHeight * 2.6;
  setPlay(false); travel = null;
  if (far || reduced) cut = { goal, k: cut?.k ?? 0, done: false };
  else if (cut && !cut.done) cut.goal = goal;
  else travel = { from: scrollY, to: goal, t: 0, d: 0.7 + Math.min(1, Math.abs(goal - scrollY) / innerHeight) * 0.7 };
}

function step(direction) {
  const s = timeline.step(timeline.locate(timeline.playhead(travel?.to ?? scrollY)), direction);
  if (s) goTo(s.i, s.p);
}

const halt = () => { travel = null; if (auto) setPlay(false); };

function advance(dt) {
  if (travel) {
    travel.t = Math.min(1, travel.t + dt / travel.d);
    const e = travel.t < 0.5 ? 4 * travel.t ** 3 : 1 - (-2 * travel.t + 2) ** 3 / 2;
    scrollTo(0, travel.from + (travel.to - travel.from) * e);
    if (travel.t === 1) travel = null;
  } else if (auto) {
    // About eight seconds per idea. The tour of the planets and the last page set their own pace.
    advance.rest = (advance.rest ?? 0) + (innerHeight / 7.2) * dt;
    const px = Math.floor(advance.rest); advance.rest -= px;
    if (px) scrollBy(0, px);
    if (scrollY >= root.scrollHeight - innerHeight - 2) setPlay(false);
  }
}

// ---------- scenes: load ahead, free what is far ----------

const keep = () => ({ high: 6, mid: 3, low: 2 })[engine.quality.tier];
const failed = {}; // scene: how many times it could not be downloaded
let loading = false;

function supply(i) {
  if (loading || window.lactee.hold) return;
  const order = [i, i + 1, i + 2, i - 1].filter((k) => CHAPTERS[k]).map((k) => CHAPTERS[k].scene);
  const wanted = [...new Set(order)].slice(0, keep());
  const next = wanted.find((id) => !engine.entries.has(id) && !(failed[id] > 2));
  if (next) {
    loading = true;
    engine.load(next).then((e) => prepare(next, e.scene)).catch((e) => { console.error(e); failed[next] = (failed[next] ?? 0) + 1; return new Promise((ok) => setTimeout(ok, 2500)); }).finally(() => { loading = false; });
  } else if (engine.entries.size > keep()) {
    const distance = (id) => Math.min(...CHAPTERS.map((c, k) => (c.scene === id ? Math.abs(k - i) : 99)));
    const far = [...engine.entries.keys()].filter((id) => !wanted.includes(id) && engine.isReady(id)).sort((a, b) => distance(b) - distance(a))[0];
    if (far) engine.release(far);
  }
}

function prepare(id, scene) {
  if (id === 'stars') scene.setMass(mass);
  if (id === 'neighbours') showStar();
}

async function showStar() {
  birth.found ??= await findStar(birth.date);
  const { stars, star } = birth.found, shown = star ?? stars.near.reduce((a, b) => (b.ly < a.ly ? b : a)); // younger than the light of any star: show the nearest one
  await engine.get('neighbours')?.setStar?.(shown.i);
  labels.rename('neighbours', 'star', birth.given && star ? { fr: 'Ton étoile', en: 'Your star' } : shown.l);
  $('.result').innerHTML = describe(birth.found, birth.date, birth.given);
}

// ---------- one frame ----------

function paintWords(live) {
  let words = 0, top = null;
  for (const b of beats) {
    if (Math.abs(b.i - here.i) > 1 && b.show <= 0) continue;
    const { show, move } = timeline.beat(b.i, b.beat, here), v = Math.round(show * live * 1000) / 1000;
    if (v === b.show) { if (v > words) { words = v; top = b; } continue; }
    b.show = v;
    b.e.style.opacity = v;
    b.e.style.translate = `0 ${move.toFixed(1)}px`;
    b.e.classList.toggle('is-on', v > 0.5);
    if (v > words) { words = v; top = b; }
  }
  root.style.setProperty('--words', words.toFixed(3));
  if (top !== active) { active = top; busy = null; }
  if (active && !busy) busy = [active.e.getBoundingClientRect(), $('.clock').getBoundingClientRect()];
}

function paintLife() {
  const scene = engine.get('stars'), box = $('.life');
  if (!scene?.lifeInfo || !box) return;
  const { phase } = scene.lifeInfo(), l = LIVES[mass];
  const words = phase === 'protostar' ? l.protostar : phase === 'main' ? (mass === 0.2 && here.p > 0.55 ? l.late : l.main) : phase === 'dwarf' ? l.late ?? l.remnant : phase === 'giant' ? l.giant ?? l.supergiant : l[phase] ?? l.main;
  const text = t(words ?? l.main);
  if (box.textContent !== text) { box.textContent = text; busy = null; }
}

function paintBirth() {
  const c = CHAPTERS[here.i];
  if (c.id !== 'you') return;
  const arrived = here.p > 0.5;
  if ($('.ask').hidden === arrived) return;
  $('.ask').hidden = arrived; $('.result').hidden = !arrived;
  if (arrived && birth.tell) { birth.tell = false; $('.result h3')?.focus({ preventScroll: true }); }
}

/** In front of a bright veil, the menu and the clock turn dark: see --light in main.css. */
function paintGlow(k) {
  if (k === glow) return;
  glow = k; root.style.setProperty('--light', k.toFixed(3));
}

function paintPlayer() {
  const c = CHAPTERS[here.i], r = readClock(c.clock, here.p), text = r ? r.join('|') : '';
  if (text !== clockText) {
    clockText = text;
    const box = $('.clock');
    box.classList.toggle('is-off', !r || (here.i === 0 && here.p < 0.45));
    if (r) { box.children[0].textContent = r[0]; box.children[1].textContent = r[1]; }
  }
  if (here.i === 0) $('.clock').classList.toggle('is-off', here.p < 0.45);
  $$('.track button').forEach((b, i) => b.style.setProperty('--p', i < here.i ? 1 : i > here.i ? 0 : here.p.toFixed(4)));
}

function frame(now) {
  if (stopped) return;
  requestAnimationFrame(frame);
  const raw = Math.min(0.25, (now - last) / 1000), dt = Math.min(raw, 0.05);
  last = now;
  if ($('dialog.sheet')) return; // the picture is fully covered
  if (!reduced) time += dt;
  if (explorer?.open) { engine.moving = false; paintGlow(0); explorer.frame(time, dt, raw); sound?.update({ chapter: 'explore', p: 0 }); return; }

  advance(dt);
  const goal = timeline.playhead(scrollY);
  if (cut) {
    cut.k = clamp(cut.k + (cut.done ? -dt / 0.55 : dt / 0.3));
    if (!cut.done && cut.k === 1) { scrollTo(0, cut.goal); y = timeline.playhead(cut.goal); cut.done = true; cut.jumped = true; }
    if (cut.done && cut.k === 0) cut = null;
  } else y = reduced ? goal : damp(y, goal, auto ? 14 : 6.5, dt);

  here = timeline.locate(y);
  supply(here.i);
  const picture = timeline.picture(y), missing = !engine.isReady(picture.a.scene);
  engine.moving = !missing && !auto && Math.abs(goal - y) > 0.5; // new scenes are prepared between two movements
  if (missing) { waiting(true); if (cut) cut.k = 1; if (failed[picture.a.scene] > 2) trouble(UI.broken); return; }
  if (picture.b && !engine.isReady(picture.b.scene)) { picture.b = null; picture.mix = 0; }
  waiting(entering);

  // The hand turns the picture, scrolling brings it back.
  if (!orbit.held) { const back = Math.abs(goal - y) > 2 || auto ? 1.6 : 0.12; orbit.goalYaw = damp(orbit.goalYaw, 0, back, dt); orbit.goalPitch = damp(orbit.goalPitch, 0, back, dt); }
  orbit.yaw = damp(orbit.yaw, orbit.goalYaw + (reduced ? 0 : orbit.x * -0.045), 5, dt);
  orbit.pitch = damp(orbit.pitch, orbit.goalPitch + (reduced ? 0 : orbit.y * -0.028), 5, dt);

  const live = cut ? 1 - cut.k : 1, veil = cut ? [0, 0, 0, Math.max(cut.k, picture.veil?.[3] ?? 0)] : picture.veil;
  const portrait = engine.aspect < 0.9;
  engine.render({
    ...picture, veil, cut: !!cut?.jumped, orbit: [orbit.yaw, orbit.pitch], pointer: [orbit.x, orbit.y],
    shift: portrait ? [0, 0.24] : [Math.min(0.26, 0.17 * engine.aspect / 1.3) * picture.shift, 0.02],
  }, time, dt);
  if (cut) cut.jumped = false;
  engine.watch(raw);

  paintWords(live);
  paintGlow(veil?.[0] > 0 ? veil[3] : 0);
  paintPlayer();
  paintLife();
  paintBirth();
  labels.update(engine, busy ?? EMPTY, live * (picture.veil ? 1 - picture.veil[3] : 1));
  sound?.update({ chapter: CHAPTERS[here.i].id, p: here.p, mass });
}

/** Something that only a fresh start repairs: downloads that keep failing, a graphics card that gave up. */
let stopped = false;
function trouble(words) {
  if ($('.trouble')) return;
  const e = document.createElement('div');
  e.className = 'trouble'; e.setAttribute('role', 'alert');
  e.innerHTML = `<p>${t(words)}</p><button class="button" data-do="reload">${t(UI.reload)}</button>`;
  document.body.append(e);
}

let bar = null;
function waiting(on) {
  if (on && !bar) { bar = document.createElement('div'); bar.className = 'wait'; bar.setAttribute('role', 'status'); bar.setAttribute('aria-label', t(UI.loading)); document.body.append(bar); }
  if (!on && bar) { bar.remove(); bar = null; }
}

// ---------- commands ----------

const actions = {
  play: () => { setPlay(true); hintDrag(); },
  toggle: () => { if (!auto && scrollY >= root.scrollHeight - innerHeight - 4) goTo(0, 0); else setPlay(!auto); },
  chapters: () => { setPlay(false); openChapters(explorer?.open ? null : CHAPTERS[here.i].id, (id) => { if (explorer?.open) explorer.close(); goTo(index(id)); }); },
  explore: () => (explorer?.open ? explorer.close() : enterExplorer()),
  again: () => goTo(0, 0),
  credits: () => { setPlay(false); openCredits(); },
  reload: () => { history.replaceState(null, '', `#${explorer?.open ? 'explorer' : CHAPTERS[here.i].id}`); location.reload(); },
  lang: () => { const at = here; setLang(i18n.lang === 'fr' ? 'en' : 'fr'); write(); resize(at, true); explorer?.write?.(); $('[data-do=lang]').focus({ preventScroll: true }); },
  sound: () => {
    sound ??= new Sound();
    sound.toggle();
    $('[data-do=sound]').setAttribute('aria-pressed', String(sound.on));
  },
};

let entering = false;
async function enterExplorer() {
  if (entering || explorer?.open) return;
  const opener = document.activeElement;
  setPlay(false); entering = true;
  try {
    const { Explorer } = await import('./explore/explorer.js');
    explorer ??= new Explorer({ engine, root: $('#explorer'), labels, birth, onClose: leaveExplorer });
    labels.clear();
    await explorer.enter();
    explorer.opener = opener;
    document.body.classList.add('is-exploring');
    history.replaceState(null, '', '#explorer');
    $('[data-do=explore]').setAttribute('aria-pressed', 'true');
    root.style.setProperty('--words', 1);
  } catch (e) { console.error(e); trouble(UI.broken); } finally { entering = false; }
}

function leaveExplorer() {
  document.body.classList.remove('is-exploring');
  history.replaceState(null, '', location.pathname + location.search);
  $('[data-do=explore]').setAttribute('aria-pressed', 'false');
  engine.release('system'); labels.clear();
  cut = { goal: scrollY, k: 1, done: true, jumped: true }; // fade back in
  if (explorer.opener?.isConnected) explorer.opener.focus({ preventScroll: true });
}

function pickMass(m) {
  mass = m;
  $$('.mass').forEach((b) => { const on = Number(b.dataset.mass) === m; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
  engine.get('stars')?.setMass(m);
}

let hinted = false;
function hintDrag() {
  if (hinted || reduced) return;
  hinted = true;
  const e = document.createElement('div');
  e.className = 'toast'; e.textContent = t(UI.drag);
  document.body.append(e);
  setTimeout(() => e.classList.add('is-on'), 9000); setTimeout(() => e.classList.remove('is-on'), 14000); setTimeout(() => e.remove(), 15000);
}

/** The scroll is only touched when the chapters changed height: anything else would stop a finger in full swing. */
function resize(at = here, force = false) {
  const was = timeline.vh;
  engine?.resize();
  timeline.measure($('.chapter').offsetHeight / CHAPTERS[0].screens);
  if (force || timeline.vh !== was) { scrollTo(0, scrollGoal(at.i, at.p)); y = timeline.playhead(scrollY); }
  busy = null;
}

function clicks() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-do], [data-go], [data-know], [data-mass]');
    if (!b || b.closest('dialog')) return;
    if (b.dataset.do) actions[b.dataset.do]?.();
    else if (b.dataset.go) goTo(index(b.dataset.go));
    else if (b.dataset.know) { setPlay(false); openKnow(b.dataset.know); }
    else pickMass(Number(b.dataset.mass));
  });
}

function listen() {
  clicks(); listenDates();
  document.addEventListener('submit', async (e) => {
    if (!e.target.matches('.birth')) return;
    e.preventDefault();
    const now = new Date(), local = (d) => d.toLocaleDateString('sv'); // Swedes write 2007-03-29
    const day = readDate(e.target, { first: local(new Date(now - OLDEST * 365.25 * 864e5)), last: local(now), early: UI.early, late: UI.late });
    if (!day) return;
    document.activeElement.blur(); // the keyboard of a phone leaves the picture
    Object.assign(birth, { given: true, day, date: new Date(`${day}T12:00`), found: null });
    birth.tell = true; // the result takes the focus when it shows up
    await showStar();
    if (reduced) goTo(index('you'), 0.93); else { cut = null; travel = { from: scrollY, to: scrollGoal(index('you'), 0.93), t: 0, d: 9 }; }
  });
  document.addEventListener('keydown', (e) => {
    if (explorer?.open || $('dialog[open]') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.matches('.mass')) {
      const all = $$('.mass'), k = all.indexOf(e.target), n = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (n) { e.preventDefault(); const b = all[(k + n + all.length) % all.length]; b.focus(); pickMass(Number(b.dataset.mass)); }
      return;
    }
    if (e.target.matches('input, button, a')) return;
    const n = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1, ' ': e.shiftKey ? -1 : 1 }[e.key];
    if (n) { e.preventDefault(); step(n); } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) halt();
  });
  // Tabbing to a link that is not on screen yet brings its words to the screen.
  story.addEventListener('focusin', (e) => {
    if (e.target.matches('input')) setPlay(false); // the film waits while a date is typed
    const b = beats.find((x) => x.e.contains(e.target));
    if (b && b.show < 0.5 && !travel && !cut) { const at = b.beat.at; goTo(b.i, Math.min(0.95, (at[0] + Math.min(1, at[1])) / 2)); }
  });
  addEventListener('wheel', halt, { passive: true });
  addEventListener('touchmove', (e) => { if (e.target !== canvas || Math.abs(orbit.goalYaw) < 0.02) halt(); }, { passive: true });
  addEventListener('resize', () => {
    busy = null;
    if (canvas.clientWidth === engine.width && canvas.clientHeight === engine.height) return; // only the address bar of a phone
    resize.at ??= here; // the place before the page changed its height
    clearTimeout(resize.id); resize.id = setTimeout(() => { const at = resize.at; resize.at = null; resize(at); }, 80);
  });

  canvas.addEventListener('pointerdown', (e) => { if (e.button) return; orbit.held = true; orbit.from = [e.clientX, e.clientY, orbit.goalYaw, orbit.goalPitch]; canvas.setPointerCapture(e.pointerId); canvas.classList.add('is-held'); });
  canvas.addEventListener('pointermove', (e) => {
    if (!orbit.held) return;
    const [x0, y0, yaw, pitch] = orbit.from;
    orbit.goalYaw = clamp(yaw - ((e.clientX - x0) / innerWidth) * 3.4, -2.6, 2.6);
    if (e.pointerType === 'mouse') orbit.goalPitch = clamp(pitch - ((e.clientY - y0) / innerHeight) * 1.4, -0.6, 0.6);
  });
  const drop = () => { orbit.held = false; canvas.classList.remove('is-held'); };
  canvas.addEventListener('pointerup', drop); canvas.addEventListener('pointercancel', drop);
  if (matchMedia('(hover: hover)').matches) addEventListener('pointermove', (e) => { if (orbit.held) return; orbit.x = (e.clientX / innerWidth) * 2 - 1; orbit.y = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });
}

// ---------- start ----------

/** No WebGL 2: the story in still pictures, with the same words. */
function flat() {
  const sheet = document.createElement('link'), note = document.createElement('p');
  const lay = () => { note.textContent = t(UI.noWebgl); story.prepend(note); $$('[data-do=explore], [data-do=sound]').forEach((b) => { b.hidden = true; }); };
  sheet.rel = 'stylesheet'; sheet.href = './plain.css'; document.head.append(sheet);
  actions.chapters = () => openChapters(null, (id) => document.getElementById(id).scrollIntoView());
  actions.lang = () => { setLang(i18n.lang === 'fr' ? 'en' : 'fr'); write(); lay(); };
  document.body.classList.remove('is-loading');
  lay(); clicks();
}

async function start() {
  history.scrollRestoration = 'manual';
  write();
  try { engine = new Engine({ canvas, scenes, tier: query.get('tier'), reduced }); } catch (e) { console.warn(e); flat(); return; }
  const from = Math.max(0, index(location.hash.slice(1)));
  timeline.measure($('.chapter').offsetHeight / CHAPTERS[0].screens);
  if (location.hash && location.hash !== '#explorer') { scrollTo(0, scrollGoal(from, 0.1)); y = timeline.playhead(scrollY); }
  listen();
  waiting(true);
  canvas.addEventListener('webglcontextlost', () => { stopped = true; waiting(false); trouble(UI.stopped); });
  if (location.hash === '#explorer') await enterExplorer();
  else {
    here = { i: from, p: 0 };
    try { await engine.load(CHAPTERS[from].scene).then((e) => prepare(CHAPTERS[from].scene, e.scene)); } catch (e) { console.error(e); trouble(UI.broken); return; }
  }
  last = performance.now();
  requestAnimationFrame(frame);
  requestAnimationFrame(() => requestAnimationFrame(() => { waiting(false); document.body.classList.remove('is-loading'); }));
}

start();

// For automatic checks (tools/film.mjs).
window.lactee = { get engine() { return engine; }, timeline, chapters: CHAPTERS, get here() { return here; }, goTo, seek(i, p) { travel = cut = null; scrollTo(0, scrollGoal(i, p)); y = timeline.playhead(scrollY); }, pickMass };
