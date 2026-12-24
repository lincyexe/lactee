const wanted = () => {
  const q = new URLSearchParams(location.search).get('lang');
  let saved; try { saved = localStorage.getItem('lang'); } catch { /* private mode */ }
  const l = q ?? saved ?? navigator.language ?? 'fr';
  return l.toLowerCase().startsWith('fr') ? 'fr' : 'en';
};

export const i18n = { lang: typeof location === 'undefined' ? 'fr' : wanted() };

/** Spaces that must not end a line in French: before ? ! ; : % and units, inside « », between thousands. */
const tie = (s) => s.replace(/(\d) (?=\d{3}(?!\d))/g, '$1\u202f').replace(/ ([?!;»%])/g, '\u202f$1').replace(/« /g, '«\u202f').replace(/ :/g, '\u00a0:')
  .replace(/(\d) (?=(?:km|cm|kg|m|°C|h|min|s|ans?|années|jours|lunes?|milliards?|millions?|fois|tours?)(?![\wà-ÿ]))/g, '$1\u00a0');

/** Text in the current language. Accepts a string or { fr, en }, or { fr: [...], en: [...] }. */
export const t = (v, lang = i18n.lang) => {
  if (v == null || typeof v === 'string') return v ?? '';
  const words = v[lang] ?? v.fr ?? '';
  return lang !== 'fr' ? words : Array.isArray(words) ? words.map(tie) : tie(String(words));
};

export function setLang(lang) {
  i18n.lang = lang;
  document.documentElement.lang = lang;
  try { localStorage.setItem('lang', lang); } catch { /* private mode */ }
}

/** 13800000000 -> "13 800 000 000" (fr) or "13,800,000,000" (en). */
export const number = (n, digits = 0, lang = i18n.lang) => n.toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB', { maximumFractionDigits: digits, minimumFractionDigits: digits });
