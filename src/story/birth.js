// "Your star": the one whose distance in light-years is your age.
import { loadStars } from '../engine/assets.js';
import { number, t } from '../i18n.js';

const YEAR = 365.25 * 864e5;
export const OLDEST = 109;

export async function findStar(birth, now = new Date()) {
  const stars = await loadStars(), age = (now - birth) / YEAR;
  if (age < 4.2) return { age, stars, star: null };
  // Within half a light-year, prefer a star that can be seen.
  const near = stars.near.filter((s) => Math.abs(s.ly - age) < 0.6);
  const star = (near.length ? near : stars.near).reduce((best, s) => { const score = Math.abs(s.ly - age) + Math.max(0, s.m - 4) * 0.07; return !best || score < best.score ? { ...s, score } : best; }, null);
  return { age, stars, star };
}

// French wants its article: du Lion, de la Lyre, de l’Aigle, des Poissons, d’Orion, de Persée.
const ARTICLES = [
  ['de la ', 'Ant Cam Car Cet Col Com CrA CrB Crt Cru Dor Gru Lib Lyr Men Mon Mus Nor Pup Pyx Sge UMa UMi Vir'], ['de l’', 'Aps Aql Ara Hor Hya Hyi Ind Oct Sct'],
  ['des ', 'CVn Gem Psc Vel'], ['d’', 'And Eri Her Oph Ori'], ['de ', 'Cas Cep Peg Per'],
];
const article = (id) => ARTICLES.find(([, list]) => list.split(' ').includes(id))?.[0] ?? 'du ';

const ESC = (s) => String(s).replace(/[&<>"]/g, '');

/** Words shown next to the star. `given` is false while the visitor has not typed a date. */
export function describe({ age, stars, star }, birth, given) {
  if (!star) {
    const months = Math.max(1, Math.ceil((4.25 - age) * 12));
    return `<h3 tabindex="-1">${t({ fr: 'Encore un peu de patience', en: 'Not quite yet' })}</h3><p>${t({
      fr: `L’étoile la plus proche est à 4,2 années-lumière. La lumière partie à cette date arrivera dans environ ${months} mois.`,
      en: `The nearest star is 4.2 light-years away. The light that left on that date will arrive in about ${months} months.`,
    })}</p>`;
  }
  const c = stars.constellations[star.c], place = c ? t({ fr: article(star.c) + c.fr, en: c.la }) : star.c, seen = star.m <= 6, turns = Math.floor(age), days = (age * YEAR) / 864e5;
  const ly = number(star.ly, 1), year = birth.getFullYear();
  const lead = given
    ? { fr: `Elle est à ${ly} années-lumière, dans la constellation ${place}. La lumière qui en arrive ce soir est partie autour de ta naissance.`, en: `It lies ${ly} light-years away, in the constellation ${place}. The light reaching us tonight left around the time you were born.` }
    : { fr: `Par exemple, pour quelqu’un né en ${year}. Elle est à ${ly} années-lumière, dans la constellation ${place}.`, en: `For example, for someone born in ${year}. It lies ${ly} light-years away, in the constellation ${place}.` };
  const eye = seen ? { fr: 'On la voit à l’œil nu, sous un ciel bien noir.', en: 'You can see it with the naked eye, under a dark sky.' } : { fr: 'Trop pâle pour l’œil nu : il faut des jumelles ou un télescope.', en: 'Too faint for the naked eye: you need binoculars or a telescope.' };
  const facts = given ? [
    { fr: `Tu as fait <b>${turns} tour${turns > 1 ? 's' : ''} du Soleil</b>, soit <b>${number(age * 0.94, 0)} milliards de km</b>.`, en: `You have gone <b>${turns} time${turns > 1 ? 's' : ''} around the Sun</b>: <b>${number(age * 0.94, 0)} billion km</b>.` },
    { fr: `Dans la galaxie, le Soleil t’a emmené <b>${number(age * 7.25, 0)} milliards de km</b> plus loin.`, en: `The Sun has carried you <b>${number(age * 7.25, 0)} billion km</b> further through the galaxy.` },
    { fr: `Sur Mars, tu aurais <b>${Math.floor(days / 686.98)} ans</b>. Sur Mercure, <b>${Math.floor(days / 87.97)}</b>.`, en: `On Mars you would be <b>${Math.floor(days / 686.98)}</b>. On Mercury, <b>${Math.floor(days / 87.97)}</b>.` },
  ] : [];
  return `<h3 tabindex="-1">${ESC(star.l)}</h3><p>${t(lead)} ${t(eye)}</p>${facts.length ? `<ul>${facts.map((f) => `<li>${t(f)}</li>`).join('')}</ul>` : ''}`;
}
