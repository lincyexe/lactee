# Lactée

**À voir ici : [lactee.pages.dev](https://lactee.pages.dev)**

L’histoire de notre galaxie en 3D, dans le navigateur : 13,8 milliards d’années en 16 chapitres, de la première étoile jusqu’à celle dont la lumière est partie à ta naissance. On fait défiler, ou on appuie sur lecture et on regarde le film. À la fin, le Système solaire est ouvert : on choisit une planète, on change la date, on relève des défis.

*The story of our galaxy in real-time 3D, in the browser: 13.8 billion years in 16 chapters, from the first star to the one whose light left when you were born. Scroll, or press play and watch it like a film. Then explore the Solar System on any date. The site is in French and English.*

![La Voie lactée](public/og.jpg)

## Ce qu’on y voit

- **Tout est calculé en direct** par la carte graphique : nébuleuses, galaxies, étoiles, disque de gaz et trou noir n’existent qu’en code. Aucune vidéo, aucun modèle 3D téléchargé.
- **Les données sont vraies** : 60 000 étoiles à leur vraie place, cartes des planètes issues des sondes, position des planètes à la date choisie, orbites mesurées autour du trou noir central, bras de la galaxie d’après Reid et al. (2019).
- **La lumière se courbe vraiment** autour du trou noir : chaque rayon est suivi dans l’espace déformé.
- **Chaque chiffre a sa source** : le bouton « Comment on le sait ? » explique la méthode et donne les liens.
- La musique est fabriquée par le navigateur, note par note. Elle reste coupée tant qu’on ne la demande pas.

Le site s’adapte : qualité réglée selon l’appareil, téléphone, clavier, mouvement réduit, et une version en images fixes si le navigateur n’a pas WebGL 2 ou pas de JavaScript.

## Lancer le projet

```bash
npm install
npm run dev       # http://127.0.0.1:8470
npm run build     # écrit le site dans dist/
```

Le site est statique, hébergé sur Cloudflare Pages : `npx wrangler pages deploy dist --project-name lactee --branch main`.

Pour refaire les données (Python 3, sources téléchargées dans `raw/`, environ 750 Mo) :

```bash
uv run pipeline/stars.py      # étoiles et constellations
uv run pipeline/textures.py   # cartes des planètes et du ciel
uv run pipeline/check.py      # vérifie tout
```

## Comment c’est fait

- `src/engine/` : le moteur. Couleurs HDR, halo, gaz tracé au rayon à demi-résolution puis nettoyé dans le temps, textures dessinées une seule fois sur la carte graphique, qualité qui s’ajuste toute seule. [three.js](https://threejs.org/) sert de base, sans autre bibliothèque.
- `src/scenes/` : un dossier par scène. L’image ne dépend que de la position dans le chapitre : on peut avancer, reculer et s’arrêter n’importe où.
- `src/story/` : les textes, l’horloge et le montage. `src/explore/` : l’exploration du Système solaire.
- `tools/` : captures, mesures et tests sur la vraie carte graphique, sans ouvrir de fenêtre (`npm test` utilise la page comme un visiteur).
- `docs/FACTS.md` : les faits vérifiés, avec leurs sources. `docs/SCENES.md` : comment une scène est faite, chargée et vérifiée (en anglais).

## Ce qui est simplifié

Les distances entre les planètes sont raccourcies pendant le voyage ; le bouton « Vraies proportions » montre les vraies. Personne n’a photographié la Voie lactée de l’extérieur : sa forme suit les mesures, le détail est imaginé. Même chose pour les nuages, les collisions et les explosions, dessinés d’après ce que les télescopes montrent ailleurs. Les couleurs du trou noir sont ajoutées.

## Crédits

Cartes et données : NASA, [Solar System Scope](https://www.solarsystemscope.com/textures/) (CC BY 4.0), [catalogue HYG](https://codeberg.org/astronexus/hyg) et [Stellarium](https://stellarium.org/) (CC BY-SA 4.0), JPL. Le détail, fichier par fichier, est dans [docs/SOURCES.md](docs/SOURCES.md). Police : Jost (licence OFL).

Projet étudiant de Lincy, construit avec des agents IA (Claude et Gemini) sous sa direction. Code sous [licence MIT](LICENSE). Elle ne couvre pas les cartes (`public/textures/`) ni les données (`public/data/`), qui gardent la licence de leur source : CC BY-SA 4.0 pour celles tirées de HYG et de Stellarium.
