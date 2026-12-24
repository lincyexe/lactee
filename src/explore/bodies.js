// Words and numbers of the explorer. Numbers: docs/FACTS.md, table F9 (NASA fact sheets, moons as of August 2026).
import { CHAPTERS } from '../story/content.js';

const words = Object.fromEntries(CHAPTERS.find((c) => c.id === 'worlds').beats.map((b) => [b.id, b]));

// km: diameter. earths: diameter in Earths. light: how long sunlight takes to get there. pull: gravity, Earth = 1. days: length of the year.
const FACTS = {
  sun: { km: 1391400, earths: 109, pull: 28, heat: { fr: '5 500 °C en surface', en: '5,500 °C at the surface' }, day: { fr: '25 jours à l’équateur', en: '25 days at the equator' } },
  mercury: { km: 4879, earths: 0.38, light: '3 min 13 s', pull: 0.378, days: 87.97, heat: { fr: 'de −180 à 430 °C', en: '−180 to 430 °C' }, day: { fr: '176 jours terrestres', en: '176 Earth days' }, year: { fr: '88 jours', en: '88 days' }, moons: 0 },
  venus: { km: 12104, earths: 0.95, light: '6 min 1 s', pull: 0.907, days: 224.7, heat: { fr: '464 °C', en: '464 °C' }, day: { fr: '117 jours terrestres', en: '117 Earth days' }, year: { fr: '225 jours', en: '225 days' }, moons: 0 },
  earth: { km: 12756, earths: 1, light: '8 min 19 s', pull: 1, days: 365.26, heat: { fr: '15 °C en moyenne', en: '15 °C on average' }, day: { fr: '24 h', en: '24 h' }, year: { fr: '365 jours et 6 heures', en: '365 days and 6 hours' }, moons: 1 },
  mars: { km: 6792, earths: 0.53, light: '12 min 41 s', pull: 0.377, days: 686.98, heat: { fr: '−65 °C en moyenne', en: '−65 °C on average' }, day: { fr: '24 h 40 min', en: '24 h 40 min' }, year: { fr: '687 jours', en: '687 days' }, moons: 2 },
  jupiter: { km: 142984, earths: 11.2, light: '43 min 17 s', pull: 2.36, days: 4331, heat: { fr: '−110 °C dans les nuages', en: '−110 °C in the clouds' }, day: { fr: '9 h 56 min', en: '9 h 56 min' }, year: { fr: '11,9 ans', en: '11.9 years' }, moons: 115 },
  saturn: { km: 120536, earths: 9.4, light: '1 h 20 min', pull: 0.916, days: 10747, heat: { fr: '−140 °C dans les nuages', en: '−140 °C in the clouds' }, day: { fr: '10 h 40 min', en: '10 h 40 min' }, year: { fr: '29 ans', en: '29 years' }, moons: 293 },
  uranus: { km: 51118, earths: 4, light: '2 h 39 min', pull: 0.889, days: 30589, heat: { fr: '−195 °C dans les nuages', en: '−195 °C in the clouds' }, day: { fr: '17 h 14 min', en: '17 h 14 min' }, year: { fr: '84 ans', en: '84 years' }, moons: 29 },
  neptune: { km: 49528, earths: 3.9, light: '4 h 11 min', pull: 1.12, days: 60189, heat: { fr: '−200 °C dans les nuages', en: '−200 °C in the clouds' }, day: { fr: '16 h 7 min', en: '16 h 7 min' }, year: { fr: '165 ans', en: '165 years' }, moons: 16 },
};

export const BODIES = Object.entries(FACTS).map(([id, f]) => ({ id, name: words[id].head, text: words[id].text, ...f }));

/** One question per planet, so that a full game visits them all. */
export const CHALLENGES = [
  {
    id: 'venus', ask: { fr: 'Trouve la planète la plus chaude.', en: 'Find the hottest planet.' },
    hint: { fr: 'Attention : ce n’est pas la plus proche du Soleil.', en: 'Careful: it is not the closest to the Sun.' },
    win: { fr: '464 °C, de jour comme de nuit. Mercure est plus près du Soleil, mais elle n’a pas d’air pour garder la chaleur.', en: '464 °C, day and night. Mercury is closer to the Sun, but it has no air to hold the heat.' },
  },
  {
    id: 'saturn', ask: { fr: 'Laquelle flotterait sur l’eau ?', en: 'Which one would float on water?' },
    hint: { fr: 'Cherche une géante de gaz, avec un accessoire bien visible.', en: 'Look for a gas giant with a very visible accessory.' },
    win: { fr: 'Saturne est moins dense que l’eau. Il ne manque qu’une baignoire assez grande.', en: 'Saturn is less dense than water. All you need is a big enough bathtub.' },
  },
  {
    id: 'uranus', ask: { fr: 'Laquelle roule, couchée sur le côté ?', en: 'Which one rolls along on its side?' },
    hint: { fr: 'C’est une des deux planètes bleu-vert, tout au fond.', en: 'It is one of the two blue-green planets, far out.' },
    win: { fr: 'Son axe est penché de 98°. Elle a sans doute été renversée par un choc géant.', en: 'Its axis is tilted by 98°. A giant impact probably knocked it over.' },
  },
  {
    id: 'mars', ask: { fr: 'Où se trouve le plus haut volcan du Système solaire ?', en: 'Where is the tallest volcano in the Solar System?' },
    hint: { fr: 'Sur une planète plus petite que la Terre.', en: 'On a planet smaller than Earth.' },
    win: { fr: 'Olympus Mons fait 22 km de haut. L’Everest, moins de 9.', en: 'Olympus Mons is 22 km high. Everest is less than 9.' },
  },
  {
    id: 'jupiter', ask: { fr: 'Laquelle a le jour le plus court ?', en: 'Which one has the shortest day?' },
    hint: { fr: 'Les plus grosses tournent plus vite que les petites.', en: 'The big ones spin faster than the small ones.' },
    win: { fr: 'Jupiter fait un tour en 9 h 56. À ce rythme, une nuit dure à peine cinq heures.', en: 'Jupiter spins once in 9 h 56 min. At that pace, a night lasts barely five hours.' },
  },
  {
    id: 'mercury', ask: { fr: 'Où fêterais-tu ton anniversaire tous les 88 jours ?', en: 'Where would you have a birthday every 88 days?' },
    hint: { fr: 'Plus on est près du Soleil, plus l’année est courte.', en: 'The closer to the Sun, the shorter the year.' },
    win: { fr: 'Mercure fait le tour du Soleil en 88 jours. En un an chez nous, elle en fait quatre.', en: 'Mercury goes around the Sun in 88 days: four laps for each of ours.' },
  },
  {
    id: 'neptune', ask: { fr: 'Laquelle a été découverte par le calcul ?', en: 'Which one was discovered by calculation?' },
    hint: { fr: 'Elle est si loin qu’on ne la voit jamais à l’œil nu.', en: 'It is so far away that the naked eye never sees it.' },
    win: { fr: 'Uranus déviait un peu de sa route. Urbain Le Verrier en a déduit où se cachait Neptune, en 1846.', en: 'Uranus was drifting off its path. In 1846, Urbain Le Verrier worked out where Neptune was hiding.' },
  },
  {
    id: 'earth', ask: { fr: 'Laquelle est la plus dense, la plus lourde à taille égale ?', en: 'Which one is the densest, the heaviest for its size?' },
    hint: { fr: 'Ce n’est pas une géante. Et tu la connais bien.', en: 'It is not a giant. And you know it well.' },
    win: { fr: 'La Terre : 5,5 fois plus dense que l’eau. Son cœur de fer pèse lourd. Mercure est juste derrière.', en: 'Earth: 5.5 times denser than water. Its iron core is heavy. Mercury is right behind.' },
  },
];

/** Speeds of time, in days per second. */
export const SPEEDS = [
  { days: 0, name: { fr: 'Pause', en: 'Pause' } }, { days: 1, name: { fr: '1 jour/s', en: '1 day/s' } },
  { days: 30.44, name: { fr: '1 mois/s', en: '1 month/s' } }, { days: 365.25, name: { fr: '1 an/s', en: '1 year/s' } },
];

export const TEXT = {
  whole: { fr: 'Le Système solaire', en: 'The Solar System' }, overview: { fr: 'Vue d’ensemble', en: 'Overview' },
  intro: { fr: 'Chaque planète est à sa vraie place, à la date affichée. Choisis-en une, ou accélère le temps.', en: 'Every planet is in its real place for the date shown. Pick one, or speed up time.' },
  squeezed: { fr: 'Les tailles et les distances sont resserrées pour tout voir.', en: 'Sizes and distances are squeezed so that you can see everything.' },
  truth: { fr: 'Vraies proportions', en: 'True proportions' },
  empty: { fr: 'Presque rien', en: 'Almost nothing' },
  emptyText: { fr: 'Voici les vraies proportions. Les planètes sont toujours là, mais trop petites pour être vues. L’espace est surtout vide.', en: 'These are the true proportions. The planets are still here, but too small to be seen. Space is mostly empty.' },
  compare: { fr: 'Poser la Terre à côté', en: 'Put Earth next to it' }, uncompare: { fr: 'Retirer la Terre', en: 'Take Earth away' },
  games: { fr: 'Défis', en: 'Challenges' }, quit: { fr: 'Arrêter les défis', en: 'Stop the challenges' }, skip: { fr: 'Passer', en: 'Skip' }, next: { fr: 'Défi suivant', en: 'Next challenge' },
  back: { fr: 'Retour à l’histoire', en: 'Back to the story' }, today: { fr: 'Aujourd’hui', en: 'Today' }, birth: { fr: 'Le jour de ta naissance', en: 'The day you were born' },
  pick: { fr: 'Choisir une date', en: 'Pick a date' }, leap: { fr: 'Y aller', en: 'Go' }, range: { fr: 'De l’an 1600 à l’an 2399.', en: 'From the year 1600 to 2399.' }, time: { fr: 'Vitesse du temps', en: 'Speed of time' }, list: { fr: 'Planètes', en: 'Planets' },
  size: { fr: 'Diamètre', en: 'Diameter' }, light: { fr: 'Lumière du Soleil', en: 'Sunlight takes' }, day: { fr: 'Un jour', en: 'One day' }, spin: { fr: 'Un tour sur lui-même', en: 'One spin' }, year: { fr: 'Une année', en: 'One year' },
  heat: { fr: 'Température', en: 'Temperature' }, moons: { fr: 'Lunes connues', en: 'Known moons' }, weight: { fr: '60 kg sur Terre', en: '60 kg on Earth' }, age: { fr: 'Ton âge là-bas', en: 'Your age there' },
  no: { fr: 'Non, pas ici.', en: 'No, not here.' }, yes: { fr: 'Trouvé !', en: 'Found it!' }, over: { fr: 'Tu as fait le tour', en: 'You have been everywhere' }, replay: { fr: 'Rejouer', en: 'Play again' },
};
