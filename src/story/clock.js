// The counter: years before or after today, then light travel time and light-years from the Sun.
import { clamp } from '../engine/math.js';
import { number, t } from '../i18n.js';
import { UI } from './content.js';

export function readClock(clock, p) {
  if (!clock) return null;
  const keys = clock.keys; let k = 0;
  while (k < keys.length - 2 && p > keys[k + 1][0]) k++;
  const [p0, a] = keys[k], [p1, b] = keys[Math.min(k + 1, keys.length - 1)], f = clamp((p - p0) / (p1 - p0 || 1));
  const v = clock.unit === 'light' && a > 0 && b > 0 ? a * (b / a) ** f : a + (b - a) * f;
  return clock.unit === 'light' ? light(v) : years(v);
}

function years(v) {
  const n = Math.round(Math.abs(v) / 1e6) * 1e6;
  if (n === 0) return [t(UI.today), ''];
  return [number(n), t(v < 0 ? UI.before : UI.after)];
}

function light(ly) {
  const fr = (a, b) => t({ fr: a, en: b }), sun = t(UI.fromSun), minutes = ly * 525960;
  if (minutes < 0.05) return [t(UI.atSun), ''];
  if (minutes < 1) return [`${Math.round(minutes * 60)} s`, fr(`de lumière ${sun}`, `of light travel ${sun}`)];
  if (minutes < 60) { const m = Math.floor(minutes), s = Math.round((minutes - m) * 60) % 60; return [`${m} min${m < 10 ? ` ${String(s).padStart(2, '0')} s` : ''}`, fr(`à la vitesse de la lumière ${sun}`, `at the speed of light ${sun}`)]; }
  if (minutes < 1440) { const h = Math.floor(minutes / 60), m = Math.round(minutes % 60) % 60; return [`${h} h ${String(m).padStart(2, '0')} min`, fr(`à la vitesse de la lumière ${sun}`, `at the speed of light ${sun}`)]; }
  if (ly < 0.1) { const d = Math.round(minutes / 1440); return [fr(`${d} jour${d > 1 ? 's' : ''}-lumière`, `${d} light-day${d > 1 ? 's' : ''}`), sun]; }
  const digits = ly < 10 ? 1 : 0, step = ly < 100 ? 1 : ly < 1000 ? 10 : ly < 10000 ? 100 : 1000;
  return [number(ly < 10 ? ly : Math.round(ly / step) * step, digits), fr(`année${ly >= 2 ? 's' : ''}-lumière ${sun}`, `light-years ${sun}`)];
}
