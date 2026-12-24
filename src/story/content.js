// The whole story: chapters, words and clock. Every number comes from docs/FACTS.md.
//
// Chapter: { id, scene, shot, screens, clock, veil, title, beats, know }
//   screens: length on the page, in screen heights.
//   clock:   { unit: 'years' | 'light', keys: [[p, value], ...] }   years < 0 = before today; light = light-years from the Sun.
//   range:   part of the shot to play, when not all of it.
//   shift:   how far the subject is moved away from the words (1 = normal).
//   veil:    how the picture changes into the NEXT chapter: 'mix' (cross-fade), 'dark' (through black) or [r, g, b] (through light).
// Beat: { at: [from, to], head, text, data, kind }  at = part of the chapter where the words are on screen.

const YEAR_LIGHT_MIN = 1 / 525960; // one light-minute in light-years
const min = (m) => m * YEAR_LIGHT_MIN;

export const CHAPTERS = [
  {
    id: 'intro', scene: 'galaxy', shot: 'hero', screens: 2.3, veil: 'mix',
    title: { fr: 'La Voie lactée', en: 'The Milky Way' },
    clock: { unit: 'years', keys: [[0, 0], [0.52, 0], [1, -13.8e9]] },
    beats: [
      { at: [0, 0.36], kind: 'title' },
      {
        at: [0.5, 0.94],
        head: { fr: 'On rembobine', en: 'Let’s rewind' },
        text: {
          fr: 'Voici notre galaxie, la Voie lactée. Pour comprendre d’où elle vient, il faut remonter 13,8 milliards d’années.',
          en: 'This is our galaxy, the Milky Way. To see where it comes from, we have to go back 13.8 billion years.',
        },
      },
    ],
  },
  {
    id: 'begin', scene: 'cosmos', shot: 'begin', screens: 3, veil: 'dark',
    title: { fr: 'Le début', en: 'The beginning' },
    clock: { unit: 'years', keys: [[0, -13.8e9], [0.3, -13.79e9], [1, -13.7e9]] },
    beats: [
      {
        at: [0.03, 0.27],
        head: { fr: 'Au début, tout est lumière', en: 'At first, everything is light' },
        text: { fr: 'L’Univers est brûlant et presque parfaitement lisse.', en: 'The Universe is scorching hot and almost perfectly smooth.' },
      },
      {
        at: [0.33, 0.6],
        head: { fr: 'Presque', en: 'Almost' },
        text: {
          fr: 'Par endroits, il y a un tout petit peu plus de matière. La différence est d’un cent-millième.',
          en: 'In some places there is a tiny bit more matter. The difference is one part in a hundred thousand.',
        },
      },
      {
        at: [0.66, 0.97],
        head: { fr: 'Cela suffit', en: 'That is enough' },
        text: {
          fr: 'La gravité rassemble la matière en fils, et les fils en nœuds. C’est là que naîtront les galaxies.',
          en: 'Gravity gathers matter into threads, and threads into knots. That is where galaxies will be born.',
        },
      },
    ],
    know: {
      text: {
        fr: 'La première lumière voyage encore. Le télescope spatial Planck en a dressé la carte : elle date de 380 000 ans après le Big Bang et donne l’âge de l’Univers, 13,8 milliards d’années. Le télescope James Webb, lui, voit les premières galaxies. La plus lointaine confirmée, MoM-z14, existait déjà 280 millions d’années après le Big Bang.',
        en: 'The first light is still travelling. The Planck space telescope mapped it: it dates from 380,000 years after the Big Bang and gives the age of the Universe, 13.8 billion years. The James Webb telescope sees the first galaxies. The most distant one confirmed, MoM-z14, already existed 280 million years after the Big Bang.',
      },
      links: [['ESA, Planck', 'https://www.esa.int/media/planck-s-view-of-the-cosmic-microwave-background'], ['MoM-z14 (arXiv)', 'https://arxiv.org/abs/2505.11263']],
    },
  },
  {
    id: 'dawn', scene: 'cosmos', shot: 'dawn', screens: 3, veil: 'mix',
    title: { fr: 'La première étoile', en: 'The first star' },
    clock: { unit: 'years', keys: [[0, -13.7e9], [1, -13.6e9]] },
    beats: [
      {
        at: [0.04, 0.36],
        head: { fr: 'Une nuit de cent millions d’années', en: 'A night a hundred million years long' },
        text: {
          fr: 'La lueur du début s’est effacée. Il ne reste que du gaz, froid et noir : de l’hydrogène, de l’hélium, et presque rien d’autre.',
          en: 'The glow of the beginning has faded from view. Only gas is left, cold and dark: hydrogen, helium, and almost nothing else.',
        },
      },
      {
        at: [0.43, 0.68],
        head: { fr: 'Une étoile s’allume', en: 'A star lights up' },
        text: {
          fr: 'Un nuage s’effondre sous son propre poids. Son cœur chauffe jusqu’à des millions de degrés, et quelque chose brille enfin.',
          en: 'A cloud collapses under its own weight. Its core heats up to millions of degrees, and at last something shines.',
        },
      },
      {
        at: [0.73, 0.97],
        text: {
          fr: 'D’autres suivent. Personne n’a encore vu une de ces premières étoiles avec certitude, mais le télescope James Webb tient des pistes sérieuses.',
          en: 'Others follow. Nobody has seen one of these first stars for certain yet, but the James Webb telescope has serious leads.',
        },
      },
    ],
    know: {
      text: {
        fr: 'Les premières étoiles se cachent très loin, donc très loin dans le passé. En 2025 et 2026, James Webb a repéré des amas qui semblent faits d’hydrogène et d’hélium seulement, comme LAP1-B et Hebe. Les astronomes vérifient encore s’ils sont vraiment sans aucun autre élément.',
        en: 'The first stars hide very far away, so very far in the past. In 2025 and 2026, James Webb spotted clusters that seem to be made of hydrogen and helium only, such as LAP1-B and Hebe. Astronomers are still checking whether they really contain nothing else.',
      },
      links: [['NASA, Webb', 'https://science.nasa.gov/missions/webb/evidence-stacks-up-nasas-webb-details-some-of-first-stars-to-form/'], ['LAP1-B (arXiv)', 'https://arxiv.org/abs/2506.11846']],
    },
  },
  {
    id: 'enceladus', scene: 'merger', shot: 'enceladus', screens: 3, veil: 'mix',
    title: { fr: 'La grande collision', en: 'The great merger' },
    clock: { unit: 'years', keys: [[0, -11e9], [1, -8.5e9]] },
    beats: [
      {
        at: [0.03, 0.3],
        head: { fr: 'Notre galaxie avale ses voisines', en: 'Our galaxy swallows its neighbours' },
        text: { fr: 'La jeune Voie lactée est petite, épaisse et agitée. C’est comme ça qu’elle grandit.', en: 'The young Milky Way is small, thick and restless. This is how it grows.' },
      },
      {
        at: [0.36, 0.66],
        head: { fr: 'Gaia-Encelade', en: 'Gaia-Enceladus' },
        text: {
          fr: 'Il y a environ 10 milliards d’années, une galaxie plus petite plonge dans la nôtre. Elle n’en ressortira pas.',
          en: 'About 10 billion years ago, a smaller galaxy plunges into ours. It never gets out.',
        },
      },
      {
        at: [0.72, 0.97],
        text: {
          fr: 'Ses étoiles sont toujours là, mêlées aux nôtres. En 2018, le satellite Gaia les a reconnues à leur trajectoire.',
          en: 'Its stars are still here, mixed with ours. In 2018, the Gaia satellite recognised them by the way they move.',
        },
      },
    ],
    know: {
      text: {
        fr: 'Pendant dix ans, le satellite européen Gaia a mesuré la position et le mouvement de près de deux milliards d’étoiles. En 2018, les équipes d’Amina Helmi et de Vasily Belokurov y ont trouvé une grande famille d’étoiles aux orbites très allongées et à la chimie différente : les restes de la galaxie avalée.',
        en: 'For ten years, Europe’s Gaia satellite measured the position and motion of nearly two billion stars. In 2018, the teams of Amina Helmi and Vasily Belokurov found among them a large family of stars with very stretched orbits and a different chemistry: the remains of the swallowed galaxy.',
      },
      links: [['Helmi et al. 2018', 'https://arxiv.org/abs/1806.06038'], ['ESA, Gaia', 'https://www.cosmos.esa.int/web/gaia/dr4']],
    },
  },
  {
    id: 'nebula', scene: 'stars', shot: 'nebula', screens: 2.4, veil: 'dark',
    title: { fr: 'La naissance des étoiles', en: 'Where stars are born' },
    clock: { unit: 'years', keys: [[0, -8.5e9], [1, -4.6e9]] },
    beats: [
      {
        at: [0.05, 0.45],
        head: { fr: 'Les étoiles naissent en groupe', en: 'Stars are born together' },
        text: {
          fr: 'Dans des nuages comme celui-ci, le gaz se tasse peu à peu, et des centaines d’étoiles s’allument.',
          en: 'In clouds like this one, gas slowly gathers, and hundreds of stars light up.',
        },
      },
      {
        at: [0.55, 0.97],
        text: {
          fr: 'Les plus chaudes sont bleues. Leur lumière creuse le nuage qui les a fait naître.',
          en: 'The hottest ones are blue. Their light carves the very cloud they were born from.',
        },
      },
    ],
    know: {
      text: {
        fr: 'Il existe des milliers de nuages comme celui-ci dans la galaxie. Le plus facile à voir est la nébuleuse d’Orion, sous la Ceinture du chasseur : des jumelles suffisent. Les télescopes Hubble et James Webb ont photographié des étoiles en train d’y naître.',
        en: 'There are thousands of clouds like this one in the galaxy. The easiest to see is the Orion Nebula, below the hunter’s Belt: binoculars are enough. The Hubble and James Webb telescopes have photographed stars being born there.',
      },
      links: [['NASA, étoiles / stars', 'https://science.nasa.gov/universe/stars/']],
    },
  },
  {
    id: 'life', scene: 'stars', shot: 'life', screens: 3.6, shift: 1.55, veil: 'dark',
    title: { fr: 'Vie d’une étoile', en: 'The life of a star' },
    clock: null, // this star lives its own life, out of the story's time
    beats: [
      {
        at: [0.03, 0.72], kind: 'mass',
        head: { fr: 'Tout dépend de sa masse', en: 'It all depends on mass' },
        text: { fr: 'Choisis une étoile, puis fais défiler pour la voir vieillir.', en: 'Pick a star, then scroll to watch it grow old.' },
      },
      {
        at: [0.78, 0.98],
        head: { fr: 'Tu viens de là', en: 'You come from there' },
        text: {
          fr: 'Le calcium de tes os et le fer de ton sang ont été fabriqués par des étoiles, comme environ 90 % de ta masse. Le reste, l’hydrogène, date du début de l’Univers.',
          en: 'The calcium in your bones and the iron in your blood were made by stars, like about 90% of your mass. The rest, hydrogen, dates from the beginning of the Universe.',
        },
      },
    ],
    know: {
      text: {
        fr: 'Chaque élément chimique laisse sa marque dans la lumière d’une étoile, comme un code-barres. En 1925, Cecilia Payne a su le lire : les étoiles sont surtout faites d’hydrogène et d’hélium. Et comme on observe des millions d’étoiles à tous les âges, on peut reconstituer une vie entière.',
        en: 'Each chemical element leaves its mark in the light of a star, like a barcode. In 1925, Cecilia Payne learned to read it: stars are mostly hydrogen and helium. And since we can observe millions of stars at every age, we can piece together a whole life.',
      },
      links: [['Cecilia Payne (APS)', 'https://www.aps.org/apsnews/2015/01/cecilia-payne-gaposchkin-universe-changed'], ['Supernovae (ESA)', 'https://www.esa.int/articles/about-us/directorates/science/integral/integral-identifies-supernova-rate-for-milky-way']],
    },
  },
  {
    id: 'birth', scene: 'disk', shot: 'birth', screens: 3, veil: 'dark',
    title: { fr: 'Un soleil s’allume', en: 'A sun lights up' },
    clock: { unit: 'years', keys: [[0, -4.57e9], [1, -4.55e9]] },
    beats: [
      {
        at: [0.03, 0.27],
        head: { fr: 'Un nuage de plus', en: 'One more cloud' },
        text: {
          fr: 'Il y a 4,57 milliards d’années, un nuage enrichi par des étoiles mortes s’effondre, tourne et s’aplatit.',
          en: '4.57 billion years ago, a cloud enriched by dead stars collapses, spins and flattens.',
        },
      },
      {
        at: [0.32, 0.56],
        head: { fr: 'Le Soleil', en: 'The Sun' },
        text: { fr: 'Au centre, une étoile s’allume. Elle garde 99,8 % de la matière.', en: 'In the centre, a star lights up. It keeps 99.8% of the matter.' },
      },
      {
        at: [0.62, 0.96],
        head: { fr: 'Et avec les miettes', en: 'And with the crumbs' },
        text: {
          fr: 'Des poussières se collent, deviennent des cailloux, puis des mondes. En grandissant, une planète peut creuser un sillon sombre dans le disque.',
          en: 'Specks of dust stick together, become pebbles, then worlds. As it grows, a planet can carve a dark furrow in the disc.',
        },
      },
    ],
    know: {
      text: {
        fr: 'Dans les plus vieilles météorites, on mesure de minuscules quantités d’uranium et de plomb. Elles donnent l’âge du Système solaire : 4,568 milliards d’années. Et au Chili, le réseau d’antennes ALMA photographie d’autres systèmes en train de naître, avec leurs anneaux, comme HL Tauri en 2014.',
        en: 'In the oldest meteorites, scientists measure tiny amounts of uranium and lead. They give the age of the Solar System: 4.568 billion years. And in Chile, the ALMA array photographs other systems being born, rings included, such as HL Tauri in 2014.',
      },
      links: [['HL Tauri (ESO)', 'https://www.eso.org/public/news/eso1436/'], ['Météorites / meteorites (ASU)', 'https://news.asu.edu/content/solar-system-may-be-2-million-years-older-we-thought']],
    },
  },
  {
    id: 'theia', scene: 'impact', shot: 'theia', screens: 3, veil: 'dark',
    title: { fr: 'La naissance de la Lune', en: 'The birth of the Moon' },
    clock: { unit: 'years', keys: [[0, -4.51e9], [1, -4.47e9]] },
    beats: [
      {
        at: [0.03, 0.27],
        head: { fr: 'Un monde de trop', en: 'One world too many' },
        text: { fr: 'La Terre vient de se former. Théia, un monde de la taille de Mars, croise sa route.', en: 'The Earth has just formed. Theia, a world the size of Mars, crosses its path.' },
      },
      {
        at: [0.35, 0.6],
        head: { fr: 'Le choc', en: 'The impact' },
        text: { fr: 'Les deux mondes fondent. Une partie de la roche est projetée tout autour de la Terre.', en: 'Both worlds melt. Part of the rock is thrown all around the Earth.' },
      },
      {
        at: [0.67, 0.96],
        head: { fr: 'La Lune', en: 'The Moon' },
        text: {
          fr: 'Les débris se rassemblent. C’est l’explication la plus solide de sa naissance. Depuis, elle s’éloigne de nous de 3,8 cm par an.',
          en: 'The debris gathers. This is the strongest explanation of how it was born. Since then it has been drifting away from us by 3.8 cm a year.',
        },
      },
    ],
    know: {
      text: {
        fr: 'Les astronautes d’Apollo ont rapporté 382 kg de roches lunaires. Leur oxygène est presque identique à celui de la Terre : un indice que les deux sont faites d’une matière commune. Ils ont aussi posé des miroirs. Depuis plus de 50 ans, on y fait rebondir un laser pour mesurer la distance de la Lune.',
        en: 'Apollo astronauts brought back 382 kg of lunar rock. Its oxygen is almost identical to Earth’s: a clue that both are made of shared material. They also left mirrors there. For over 50 years, lasers have been bounced off them to measure the distance to the Moon.',
      },
      links: [['NASA, Lune / Moon', 'https://science.nasa.gov/moon/facts/'], ['Roches lunaires / lunar rocks', 'https://curator.jsc.nasa.gov/lunar/']],
    },
  },
  {
    id: 'worlds', scene: 'planets', shot: 'tour', screens: 11, veil: 'mix',
    title: { fr: 'Le Soleil et ses huit mondes', en: 'The Sun and its eight worlds' },
    clock: {
      unit: 'light',
      keys: [[0, 0], [1 / 18 + 0.02, 0], [3 / 18, min(3.22)], [5 / 18, min(6.02)], [7 / 18, min(8.32)], [9 / 18, min(12.685)], [11 / 18, min(43.29)], [13 / 18, min(80)], [15 / 18, min(159)], [17 / 18, min(251)], [1, min(330)]],
    },
    stops: 9,
    beats: [
      {
        id: 'sun', head: { fr: 'Le Soleil', en: 'The Sun' },
        text: { fr: 'Une étoile ordinaire, vue de très près. Un million de Terres y tiendraient à l’aise.', en: 'An ordinary star, seen from very close. A million Earths would easily fit inside.' },
        data: { fr: ['5 500 °C en surface', '15 millions de degrés au centre'], en: ['5,500 °C at the surface', '15 million degrees in the centre'] },
      },
      {
        id: 'mercury', head: { fr: 'Mercure', en: 'Mercury' },
        text: { fr: 'Pas d’air, donc rien pour garder la chaleur : 430 °C le jour, −180 °C la nuit.', en: 'No air, so nothing to hold the heat: 430 °C by day, −180 °C at night.' },
        data: { fr: ['Un jour : 176 jours terrestres', 'Une année : 88 jours'], en: ['One day: 176 Earth days', 'One year: 88 days'] },
      },
      {
        id: 'venus', head: { fr: 'Vénus', en: 'Venus' },
        text: { fr: 'La plus chaude de toutes, de jour comme de nuit : 464 °C. Son air épais piège la chaleur. Et elle tourne à l’envers.', en: 'The hottest of all, day and night: 464 °C. Its thick air traps the heat. And it spins backwards.' },
        data: { fr: ['Une année : 225 jours', 'Un tour sur elle-même : 243 jours'], en: ['One year: 225 days', 'One spin: 243 days'] },
      },
      {
        id: 'earth', head: { fr: 'La Terre', en: 'Earth' },
        text: { fr: 'La lumière du Soleil met 8 minutes et 19 secondes pour arriver ici. C’est le seul endroit connu où il y a quelqu’un pour la voir.', en: 'Sunlight takes 8 minutes and 19 seconds to get here. It is the only known place where there is someone to see it.' },
        data: { fr: ['71 % d’océans', '15 °C en moyenne', '1 lune'], en: ['71% ocean', '15 °C on average', '1 moon'] },
      },
      {
        id: 'mars', head: { fr: 'Mars', en: 'Mars' },
        text: { fr: 'Un désert froid, avec un volcan géant : Olympus Mons, 22 km de haut, deux fois et demie l’Everest.', en: 'A cold desert with a giant volcano: Olympus Mons, 22 km high, two and a half times Everest.' },
        data: { fr: ['Un jour : 24 h 40', 'Une année : 687 jours', '2 lunes'], en: ['One day: 24 h 40 min', 'One year: 687 days', '2 moons'] },
      },
      {
        id: 'jupiter', head: { fr: 'Jupiter', en: 'Jupiter' },
        text: { fr: 'Deux fois et demie plus lourde que toutes les autres planètes réunies. Sa Grande Tache rouge est une tempête plus large que la Terre, suivie depuis 1831.', en: 'Two and a half times heavier than all the other planets together. Its Great Red Spot is a storm wider than Earth, tracked since 1831.' },
        data: { fr: ['Un jour : moins de 10 h', 'Une année : 12 ans', '115 lunes'], en: ['One day: under 10 h', 'One year: 12 years', '115 moons'] },
      },
      {
        id: 'saturn', head: { fr: 'Saturne', en: 'Saturn' },
        text: { fr: 'Ses anneaux font 280 000 km de large, pour une dizaine de mètres d’épaisseur. Ce sont des milliards de morceaux de glace.', en: 'Its rings are 280,000 km across but only about ten metres thick. They are billions of pieces of ice.' },
        data: { fr: ['Un jour : 10 h 40', 'Une année : 29 ans', '293 lunes'], en: ['One day: 10 h 40 min', 'One year: 29 years', '293 moons'] },
      },
      {
        id: 'uranus', head: { fr: 'Uranus', en: 'Uranus' },
        text: { fr: 'Elle roule, couchée sur le côté. À ses pôles, il fait jour pendant 42 ans, puis nuit pendant 42 ans.', en: 'It rolls along, lying on its side. At its poles, day lasts 42 years, then night lasts 42 years.' },
        data: { fr: ['Inclinaison : 98°', 'Une année : 84 ans', '29 lunes'], en: ['Tilt: 98°', 'One year: 84 years', '29 moons'] },
      },
      {
        id: 'neptune', head: { fr: 'Neptune', en: 'Neptune' },
        text: { fr: 'Trouvée par le calcul. En 1846, Urbain Le Verrier écrit où regarder, et un astronome de Berlin la voit le soir même.', en: 'Found with a pen. In 1846, Urbain Le Verrier wrote where to look, and an astronomer in Berlin saw it that very night.' },
        data: { fr: ['Vents : plus de 2 000 km/h', 'Une année : 165 ans', '16 lunes'], en: ['Winds: over 2,000 km/h', 'One year: 165 years', '16 moons'] },
      },
    ],
    know: {
      text: {
        fr: 'Des sondes sont allées voir. Voyager 2 est la seule à avoir survolé Uranus et Neptune. Cassini a passé 13 ans autour de Saturne, Juno a frôlé Jupiter des dizaines de fois, des robots roulent sur Mars. Les cartes utilisées ici viennent de leurs images. Les distances entre les planètes sont raccourcies, sinon tu ne verrais que du vide.',
        en: 'Space probes went to look. Voyager 2 is the only one to have flown past Uranus and Neptune. Cassini spent 13 years around Saturn, Juno skimmed Jupiter dozens of times, robots are driving on Mars. The maps used here come from their pictures. Distances between planets are shortened, otherwise you would only see empty space.',
      },
      links: [['NASA, fiches des planètes / fact sheets', 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/'], ['Neptune', 'https://science.nasa.gov/neptune/neptune-facts/']],
    },
  },
  {
    id: 'orion', scene: 'neighbours', shot: 'orion', screens: 3.2, veil: 'mix',
    title: { fr: 'Les étoiles voisines', en: 'The neighbouring stars' },
    clock: { unit: 'light', keys: [[0, min(330)], [0.1, 1 / 365.25], [0.3, 4.25], [0.62, 1260], [1, 3000]] },
    beats: [
      {
        at: [0.03, 0.27],
        head: { fr: 'Orion, le chasseur', en: 'Orion, the hunter' },
        text: { fr: 'Vues de la Terre, ces étoiles semblent côte à côte. Ce sont les vraies, à leur vraie place.', en: 'Seen from Earth, these stars seem to be side by side. They are the real ones, in their real places.' },
      },
      {
        at: [0.34, 0.64],
        head: { fr: 'Fais un pas de côté', en: 'Take a step to the side' },
        text: {
          fr: 'Le chasseur se déchire. Bellatrix est à 250 années-lumière, Rigel à 860. Seules les trois étoiles de la Ceinture sont vraiment voisines, vers 1 250.',
          en: 'The hunter falls apart. Bellatrix is 250 light-years away, Rigel 860. Only the three stars of the Belt are true neighbours, at about 1,250.',
        },
      },
      {
        at: [0.7, 0.97],
        head: { fr: 'Si loin', en: 'So far away' },
        text: {
          fr: 'En novembre 2026, Voyager 1 est devenu le premier objet humain à un jour-lumière de nous. L’étoile la plus proche est à 4,2 années-lumière : à sa vitesse, 75 000 ans de voyage.',
          en: 'In November 2026, Voyager 1 became the first human-made object one light-day away from us. The nearest star is 4.2 light-years away: at its speed, a 75,000-year trip.',
        },
      },
    ],
    know: {
      text: {
        fr: 'Quand la Terre tourne autour du Soleil, une étoile proche semble bouger un peu devant les étoiles lointaines. Cet écart donne sa distance. Les satellites Hipparcos et Gaia l’ont mesuré pour des millions d’étoiles. Pour les géantes d’Orion, trop brillantes, il reste une incertitude : Bételgeuse serait entre 500 et 720 années-lumière.',
        en: 'As the Earth goes around the Sun, a nearby star seems to shift a little against the distant ones. That shift gives its distance. The Hipparcos and Gaia satellites measured it for millions of stars. For the giants of Orion, which are too bright, some doubt remains: Betelgeuse lies between 500 and 720 light-years away.',
      },
      links: [['Voyager (NASA)', 'https://science.nasa.gov/mission/voyager/where-are-voyager-1-and-voyager-2-now/'], ['Bételgeuse / Betelgeuse', 'https://arxiv.org/abs/2006.09837'], ['Ceinture d’Orion / Orion’s Belt', 'https://arxiv.org/abs/2507.02276']],
    },
  },
  {
    id: 'here', scene: 'galaxy', shot: 'here', screens: 3.5, veil: [1.5, 1.0, 0.55],
    title: { fr: 'Tu es ici', en: 'You are here' },
    clock: { unit: 'light', keys: [[0, 3000], [0.35, 100000], [0.7, 100000], [1, 27000]] },
    beats: [
      {
        at: [0.03, 0.27],
        head: { fr: 'On prend du recul', en: 'Stepping back' },
        text: { fr: 'Presque toutes les étoiles que tu vois à l’œil nu tiennent dans ce petit coin de la galaxie.', en: 'Almost every star you can see with the naked eye fits in this small corner of the galaxy.' },
      },
      {
        at: [0.33, 0.56],
        head: { fr: 'Tu es ici', en: 'You are here' },
        text: {
          fr: '100 à 400 milliards d’étoiles, sur environ 100 000 années-lumière. Personne n’a jamais photographié la Voie lactée d’ici : cette vue est reconstruite à partir de mesures.',
          en: '100 to 400 billion stars, across about 100,000 light-years. Nobody has ever photographed the Milky Way from here: this view is rebuilt from measurements.',
        },
      },
      {
        at: [0.61, 0.83],
        head: { fr: 'Un tour de galaxie', en: 'Once around the galaxy' },
        text: { fr: 'Le Soleil en fait le tour en 230 millions d’années. À son dernier passage, les premiers dinosaures apparaissaient.', en: 'The Sun goes around it in 230 million years. Last time it passed here, the first dinosaurs were appearing.' },
      },
    ],
    know: {
      text: {
        fr: 'Nous vivons dedans, comme un arbre dans une forêt. Les radiotélescopes suivent le gaz des bras spiraux, Gaia mesure les étoiles une par une, et l’instrument GRAVITY a fixé notre distance au centre : 27 000 années-lumière. Les bras dessinés ici suivent ces mesures. Le détail, lui, est imaginé.',
        en: 'We live inside it, like a tree in a forest. Radio telescopes trace the gas in the spiral arms, Gaia measures stars one by one, and the GRAVITY instrument pinned down our distance to the centre: 27,000 light-years. The arms drawn here follow those measurements. The fine detail is imagined.',
      },
      links: [['GRAVITY (ESO)', 'https://www.eso.org/public/news/eso2119/'], ['Bras spiraux / spiral arms', 'https://arxiv.org/abs/1910.03357']],
    },
  },
  {
    id: 'center', scene: 'blackhole', shot: 'sgra', screens: 3.4, veil: 'mix',
    title: { fr: 'Au centre, un trou noir', en: 'In the centre, a black hole' },
    clock: { unit: 'light', keys: [[0, 27000], [1, 27000]] },
    beats: [
      {
        at: [0.09, 0.29],
        head: { fr: 'Elles tournent autour de rien', en: 'They circle around nothing' },
        text: { fr: 'Voici les vraies orbites des étoiles du centre. S2 fait le tour en 16 ans et passe à plus de 27 millions de km/h. Mais autour de quoi ?', en: 'These are the real orbits of the central stars. S2 goes around in 16 years and reaches more than 27 million km/h. But around what?' },
      },
      {
        at: [0.36, 0.57],
        head: { fr: 'Sagittarius A*', en: 'Sagittarius A*' },
        text: { fr: 'Un trou noir. Il pèse 4,3 millions de fois le Soleil et tiendrait dans l’orbite de Mercure.', en: 'A black hole. It weighs 4.3 million Suns and would fit inside Mercury’s orbit.' },
      },
      {
        at: [0.62, 0.89],
        head: { fr: 'La lumière se courbe', en: 'Light bends' },
        text: { fr: 'Son disque de gaz est plat. Si tu le vois aussi au-dessus et au-dessous, c’est que la gravité tord la lumière venue de derrière.', en: 'Its disc of gas is flat. You also see it above and below because gravity bends the light coming from behind.' },
      },
    ],
    know: {
      text: {
        fr: 'Pendant près de 30 ans, les équipes de Reinhard Genzel et d’Andrea Ghez ont suivi ces étoiles. Genzel et Ghez ont reçu pour cela le prix Nobel 2020, partagé avec Roger Penrose. En 2022, on a dévoilé l’image de l’anneau de lumière, prise en 2017 par huit observatoires reliés entre eux. Ici, la courbure est calculée. Les couleurs sont ajoutées, et le vrai disque est bien plus discret.',
        en: 'For nearly 30 years, the teams of Reinhard Genzel and Andrea Ghez followed these stars. For this work, Genzel and Ghez shared the 2020 Nobel Prize with Roger Penrose. In 2022, the picture of the ring of light was unveiled: eight linked observatories had taken it in 2017. Here, the bending is computed. The colours are added, and the real disc is much fainter.',
      },
      links: [['Prix Nobel 2020', 'https://www.nobelprize.org/prizes/physics/2020/summary/'], ['EHT (ESO)', 'https://www.eso.org/public/news/eso2208-eht-mw/'], ['Orbites / orbits', 'https://arxiv.org/abs/1611.09144']],
    },
  },
  {
    id: 'andromeda', scene: 'merger', shot: 'andromeda', screens: 3.2, veil: 'dark',
    title: { fr: 'Andromède', en: 'Andromeda' },
    clock: { unit: 'years', keys: [[0, 0], [0.2, 1e9], [1, 10e9]] },
    beats: [
      {
        at: [0.03, 0.28],
        head: { fr: 'Andromède approche', en: 'Andromeda is coming' },
        text: { fr: 'C’est la grande galaxie la plus proche : 2,5 millions d’années-lumière. Elle vient vers nous à 110 km par seconde.', en: 'It is the nearest large galaxy, 2.5 million light-years away. It is moving towards us at 110 km per second.' },
      },
      {
        at: [0.34, 0.66],
        head: { fr: 'Une chance sur deux', en: 'A coin toss' },
        text: { fr: 'On a longtemps cru la collision certaine. Depuis 2025, les calculs lui donnent une chance sur deux d’ici 10 milliards d’années. Elle ressemblerait à ça.', en: 'A collision was long thought to be certain. Since 2025, calculations give it one chance in two within 10 billion years. It would look like this.' },
      },
      {
        at: [0.72, 0.97],
        text: { fr: 'Les étoiles, elles, ne se toucheraient presque jamais. Il y a bien trop de vide entre elles.', en: 'The stars themselves would almost never touch. There is far too much empty space between them.' },
      },
    ],
    know: {
      text: {
        fr: 'Dans les années 1920, Edwin Hubble montre qu’Andromède est une autre galaxie. La couleur de sa lumière dit qu’elle approche. En 2025, l’équipe de Till Sawala a lancé 100 000 simulations à partir des mesures de Hubble et de Gaia : la fusion n’arrive qu’une fois sur deux.',
        en: 'In the 1920s, Edwin Hubble showed that Andromeda is another galaxy. The colour of its light tells us it is approaching. In 2025, Till Sawala’s team ran 100,000 simulations from Hubble and Gaia measurements: the merger happens only half of the time.',
      },
      links: [['ESA, Hubble et Gaia', 'https://www.esa.int/articles/about-us/directorates/science/hubble-and-gaia-revisit-fate-of-our-galaxy'], ['Sawala et al. 2025', 'https://arxiv.org/abs/2408.00064']],
    },
  },
  {
    id: 'sunset', scene: 'sunset', shot: 'redgiant', screens: 3, veil: 'dark',
    title: { fr: 'La fin du Soleil', en: 'The end of the Sun' },
    clock: { unit: 'years', keys: [[0, 0], [0.25, 1e9], [0.45, 5e9], [0.72, 7.6e9], [1, 7.7e9]] },
    beats: [
      {
        at: [0.03, 0.27],
        head: { fr: 'Dans un milliard d’années', en: 'In a billion years' },
        text: { fr: 'En vieillissant, le Soleil brille de plus en plus. Les océans de la Terre finiront par s’évaporer.', en: 'As it ages, the Sun shines brighter and brighter. Earth’s oceans will eventually evaporate.' },
      },
      {
        at: [0.34, 0.66],
        head: { fr: 'Une géante rouge', en: 'A red giant' },
        text: { fr: 'Dans 5 milliards d’années, il commence à enfler. À la fin, il sera plus de 200 fois plus large. Il avalera Mercure, Vénus, et sans doute la Terre.', en: 'In 5 billion years, it starts to swell. In the end it will be over 200 times wider. It will swallow Mercury, Venus, and probably Earth.' },
      },
      {
        at: [0.73, 0.97],
        head: { fr: 'Une braise', en: 'An ember' },
        text: { fr: 'Puis il souffle ses couches de gaz. Il reste une naine blanche, grande comme la Terre. Et ce gaz, un jour, fera d’autres étoiles.', en: 'Then it blows its layers of gas away. A white dwarf remains, the size of Earth. And one day, that gas will make other stars.' },
      },
    ],
    know: {
      text: {
        fr: 'On ne peut pas attendre 5 milliards d’années. Mais on observe des millions d’étoiles semblables au Soleil, des plus jeunes aux plus vieilles. Mises bout à bout, elles racontent son avenir, et les calculs de physique nucléaire donnent les dates.',
        en: 'We cannot wait 5 billion years. But we can observe millions of stars like the Sun, from the youngest to the oldest. Put end to end, they tell its future, and nuclear physics gives the dates.',
      },
      links: [['Schröder et Smith 2008', 'https://arxiv.org/abs/0801.4031'], ['NASA, étoiles / stars', 'https://science.nasa.gov/universe/stars/']],
    },
  },
  {
    id: 'you', scene: 'neighbours', shot: 'you', screens: 3, shift: 1.4, veil: 'mix',
    title: { fr: 'Ton étoile', en: 'Your star' },
    clock: null,
    beats: [
      {
        at: [0.04, 0.99], kind: 'birth',
        head: { fr: 'Et toi ?', en: 'What about you?' },
        text: {
          fr: 'La lumière des étoiles met des années à arriver. Quelque part, il y en a une dont la lumière est partie quand tu es venu au monde. Elle nous arrive maintenant.',
          en: 'Starlight takes years to get here. Somewhere, there is a star whose light left when you came into the world. It is reaching us now.',
        },
      },
    ],
    know: {
      text: {
        fr: 'Une année-lumière est la distance que la lumière parcourt en un an : 9 461 milliards de km. Une étoile à 20 années-lumière se montre donc telle qu’elle était il y a 20 ans. Les distances viennent du catalogue HYG, bâti sur les mesures du satellite Hipparcos. Ta date reste dans ton navigateur, elle n’est envoyée nulle part.',
        en: 'A light-year is the distance light covers in one year: 9,461 billion km. So a star 20 light-years away appears as it was 20 years ago. Distances come from the HYG catalogue, built on measurements by the Hipparcos satellite. Your date stays in your browser and is sent nowhere.',
      },
      links: [['HYG', 'https://codeberg.org/astronexus/hyg']],
    },
  },
  {
    id: 'end', scene: 'galaxy', shot: 'hero', range: [0.02, 0.3], screens: 1.6, veil: 'mix',
    title: { fr: 'Fin du voyage', en: 'End of the journey' },
    clock: null,
    beats: [{ at: [0.12, 1.2], kind: 'end' }],
  },
];

// The tour has one beat per stop, spread evenly.
for (const c of CHAPTERS) if (c.stops) c.beats.forEach((b, i) => { b.at = [(i + 0.14) / c.stops, (i + 0.86) / c.stops]; });

/** What the page says while a star lives and dies. Keys: mass, then phase given by the scene. */
export const LIVES = {
  0.2: {
    name: { fr: 'Naine rouge', en: 'Red dwarf' }, size: { fr: '0,2 Soleil', en: '0.2 Sun' }, color: '#ff8a4c',
    protostar: { fr: 'Un petit nuage se tasse.', en: 'A small cloud gathers.' },
    main: { fr: 'Petite et économe, elle brillera plus de mille milliards d’années.', en: 'Small and thrifty, it will shine for over a trillion years.' },
    late: { fr: 'Toujours là. L’Univers est trop jeune pour qu’une seule soit déjà morte.', en: 'Still here. The Universe is too young for a single one to have died.' },
  },
  1: {
    name: { fr: 'Comme le Soleil', en: 'Like the Sun' }, size: { fr: '1 Soleil', en: '1 Sun' }, color: '#fff1df',
    protostar: { fr: 'Un nuage s’effondre et chauffe.', en: 'A cloud collapses and heats up.' },
    main: { fr: 'Elle brille environ 10 milliards d’années.', en: 'It shines for about 10 billion years.' },
    giant: { fr: 'Son hydrogène s’épuise. Elle gonfle et rougit.', en: 'It runs out of hydrogen, swells and reddens.' },
    remnant: { fr: 'Elle souffle ses couches de gaz. Au centre, il reste une naine blanche.', en: 'It blows its layers of gas away. A white dwarf remains in the centre.' },
  },
  10: {
    name: { fr: 'Géante bleue', en: 'Blue giant' }, size: { fr: '10 Soleils', en: '10 Suns' }, color: '#b9d2ff',
    protostar: { fr: 'Un gros nuage s’effondre.', en: 'A big cloud collapses.' },
    main: { fr: 'Très chaude, donc bleue. Elle épuise son carburant en une vingtaine de millions d’années.', en: 'Very hot, so it is blue. It runs out of fuel in some twenty million years.' },
    supergiant: { fr: 'Elle enfle en supergéante rouge.', en: 'It swells into a red supergiant.' },
    supernova: { fr: 'Son cœur s’effondre. Supernova.', en: 'Its core collapses. Supernova.' },
    remnant: { fr: 'Il reste une étoile à neutrons : plus lourde que le Soleil, large comme une ville.', en: 'A neutron star remains: heavier than the Sun, as wide as a city.' },
  },
  30: {
    name: { fr: 'Monstre', en: 'Monster' }, size: { fr: '30 Soleils', en: '30 Suns' }, color: '#8fb4ff',
    protostar: { fr: 'Un nuage énorme s’effondre.', en: 'A huge cloud collapses.' },
    main: { fr: 'Si vorace qu’elle ne tient que quelques millions d’années.', en: 'So greedy that it only lasts a few million years.' },
    supergiant: { fr: 'Elle enfle et devient instable.', en: 'It swells and becomes unstable.' },
    supernova: { fr: 'Plus rien ne retient son cœur. Il s’effondre.', en: 'Nothing can hold its core any more. It collapses.' },
    remnant: { fr: 'Il reste un trou noir.', en: 'A black hole remains.' },
  },
};

/** Labels attached to points of the scenes. `sub` is a second, quieter line. */
export const LABELS = {
  galaxy: {
    sun: { fr: 'Le Soleil', en: 'The Sun', sub: { fr: 'et toi avec', en: 'and you with it' } },
    center: { fr: 'Centre', en: 'Centre', reach: [92, -104] }, perseus: { fr: 'Bras de Persée', en: 'Perseus Arm' },
    sagittarius: { fr: 'Bras du Sagittaire', en: 'Sagittarius Arm' }, scutum: { fr: 'Bras Écu-Croix', en: 'Scutum–Centaurus Arm' },
  },
  cosmos: { first: { fr: 'Première étoile', en: 'First star', reach: [104, -118] } },
  merger: {
    us: { fr: 'Voie lactée', en: 'Milky Way', reach: [-84, -148] }, them: { fr: 'Gaia-Encelade', en: 'Gaia-Enceladus', reach: [0, -112] },
    milkyway: { fr: 'Voie lactée', en: 'Milky Way', reach: [86, 128] }, andromeda: { fr: 'Andromède', en: 'Andromeda', reach: [-78, -132] },
    both: { fr: 'Les deux galaxies réunies', en: 'Both galaxies, merged', reach: [96, -118] },
  },
  disk: { sun: { fr: 'Jeune Soleil', en: 'Young Sun', reach: [92, -112] }, gap: { fr: 'Une planète grandit ici', en: 'A planet is growing here' } },
  impact: { earth: { fr: 'Terre', en: 'Earth', reach: [-56, -80] }, theia: { fr: 'Théia', en: 'Theia', reach: [0, -34] }, moon: { fr: 'Lune', en: 'Moon' } },
  planets: { moon: { fr: 'Lune', en: 'Moon' }, io: { fr: 'Io, une de ses lunes', en: 'Io, one of its moons' }, spot: { fr: 'Grande Tache rouge', en: 'Great Red Spot', reach: [122, -112] } },
  neighbours: {
    sun: { fr: 'Soleil', en: 'Sun' }, star: { fr: 'Ton étoile', en: 'Your star' },
    betelgeuse: { fr: 'Bételgeuse', en: 'Betelgeuse', ly: 550 }, rigel: { fr: 'Rigel', en: 'Rigel', ly: 860 }, bellatrix: { fr: 'Bellatrix', en: 'Bellatrix', ly: 250 },
    alnilam: { fr: 'La Ceinture', en: 'The Belt', ly: 1250 }, belt: { fr: 'La Ceinture', en: 'The Belt', ly: 1250, reach: [0, 60] }, saiph: { fr: 'Saiph', en: 'Saiph', ly: 650 },
  },
  blackhole: { s2: { fr: 'S2', en: 'S2', sub: { fr: 'une orbite en 16 ans', en: 'one orbit in 16 years' } } },
  sunset: {
    sun: { fr: 'Soleil', en: 'Sun' }, earth: { fr: 'Terre', en: 'Earth' }, burnt: { fr: 'Terre', en: 'Earth', reach: [0, -30] },
    dwarf: { fr: 'Naine blanche', en: 'White dwarf' },
  },
  system: {
    sun: { fr: 'Soleil', en: 'Sun', reach: [30, -26] }, mercury: { fr: 'Mercure', en: 'Mercury' }, venus: { fr: 'Vénus', en: 'Venus' }, earth: { fr: 'Terre', en: 'Earth' }, mars: { fr: 'Mars', en: 'Mars' },
    jupiter: { fr: 'Jupiter', en: 'Jupiter' }, saturn: { fr: 'Saturne', en: 'Saturn' }, uranus: { fr: 'Uranus', en: 'Uranus' }, neptune: { fr: 'Neptune', en: 'Neptune' },
    moon: { fr: 'Lune', en: 'Moon' }, io: 'Io', europa: { fr: 'Europe', en: 'Europa' }, ganymede: { fr: 'Ganymède', en: 'Ganymede' }, callisto: 'Callisto', titan: 'Titan',
  },
};

export const UI = {
  name: 'Lactée',
  tagline: { fr: 'L’histoire de notre galaxie, de la première étoile jusqu’à toi.', en: 'The story of our galaxy, from the first star to you.' },
  start: { fr: 'Lancer le voyage', en: 'Start the journey' }, scroll: { fr: 'ou fais défiler', en: 'or scroll' },
  drag: { fr: 'Fais glisser l’image pour tourner autour', en: 'Drag the picture to look around' },
  explore: { fr: 'Explorer le Système solaire', en: 'Explore the Solar System' }, exploreShort: { fr: 'Explorer', en: 'Explore' },
  chapters: { fr: 'Chapitres', en: 'Chapters' }, close: { fr: 'Fermer', en: 'Close' },
  play: { fr: 'Lecture', en: 'Play' }, pause: { fr: 'Pause', en: 'Pause' },
  sound: { fr: 'Son', en: 'Sound' },
  know: { fr: 'Comment on le sait ?', en: 'How do we know?' }, sources: { fr: 'Sources', en: 'Sources' },
  language: { fr: 'English', en: 'Français' },
  broken: { fr: 'Un morceau du voyage n’a pas pu être téléchargé.', en: 'Part of the journey could not be downloaded.' },
  stopped: { fr: 'La carte graphique a arrêté l’image 3D.', en: 'The graphics card stopped the 3D picture.' },
  reload: { fr: 'Recharger ici', en: 'Reload here' },
  loading: { fr: 'Chargement', en: 'Loading' },
  skip: { fr: 'Aller au texte', en: 'Skip to the text' },
  before: { fr: 'ans avant aujourd’hui', en: 'years before today' }, after: { fr: 'ans après aujourd’hui', en: 'years from today' }, today: { fr: 'aujourd’hui', en: 'today' },
  fromSun: { fr: 'depuis le Soleil', en: 'from the Sun' }, atSun: { fr: 'le Soleil', en: 'the Sun' },
  birthday: { fr: 'Ta date de naissance', en: 'Your date of birth' }, find: { fr: 'Trouver mon étoile', en: 'Find my star' },
  privacy: { fr: 'La date reste dans ton navigateur.', en: 'The date stays in your browser.' },
  early: { fr: 'Trop ancien : nos étoiles s’arrêtent à 109 ans.', en: 'Too long ago: our stars stop at 109 years.' }, late: { fr: 'Cette date n’est pas encore arrivée.', en: 'That date is still to come.' },
  end: { fr: 'À toi d’explorer', en: 'Now it’s your turn to explore' },
  endText: { fr: 'Le Système solaire est ouvert : choisis une planète, change la date, relève les défis.', en: 'The Solar System is open: pick a planet, change the date, take on the challenges.' },
  by: { fr: 'Fait par Lincy, étudiant à Epitech, avec des agents IA (Claude et Gemini).', en: 'Made by Lincy, a student at Epitech, with AI agents (Claude and Gemini).' },
  again: { fr: 'Revoir depuis le début', en: 'Watch again from the start' }, credits: { fr: 'Sources et crédits', en: 'Sources and credits' },
  noWebgl: {
    fr: 'Ton navigateur n’affiche pas la 3D (WebGL 2). Voici l’histoire en images fixes.',
    en: 'Your browser cannot display 3D (WebGL 2). Here is the story in still pictures.',
  },
};
