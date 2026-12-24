# Data Sources and Attributions

All datasets in `public/data/`, `public/textures/`, and `src/data/orbits.js` are reproduced or derived from freely reusable scientific and open-licensed sources. Reproducible build scripts live in `pipeline/`.

These files are **not** covered by the MIT licence of the code: each one keeps the licence of its source, given below.

---

## Star Catalogue & Constellations

### `public/data/stars.bin` & `public/data/stars.json`

- **Star catalogue:** HYG Star Database v4.4 (`hyg_v44.csv.gz`)
  - **Source URL:** https://codeberg.org/astronexus/hyg/media/branch/main/data/hyg/CURRENT/hyg_v44.csv.gz (repository: https://codeberg.org/astronexus/hyg)
  - **Author / Credit:** David Nash / AstroNexus (compiled from ESA Hipparcos, Yale Bright Star, and Gliese catalogues)
  - **Licence:** Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)
  - **Changes:** Dropped the Sun (`Sol`) and stars with placeholder distances (`>= 99,999 pc`). Selected 60,000 stars: all valid stars with apparent magnitude `<= 8.0` or within `110 ly`, plus all stars with a proper name or used in constellation lines, filled with the next brightest stars up to 60,000, sorted brightest-first. Converted positions to heliocentric equatorial J2000 light-years (`1 pc = 3.26156 ly`; `+X` towards RA 0h Dec 0°, `+Z` towards the north celestial pole). Derived effective temperatures (`teff`) from `B-V` via the Ballesteros (2012) formula (clamped to `2400–30000 K`), falling back to spectral type when `B-V` is missing. Deduplicated nearby star systems within `110 ly` (merging components within 1% distance and 0.1° angular separation, keeping the brightest).
  - **Distance overrides for Orion giants (outdated Hipparcos parallaxes):** Kept J2000 sky direction and apparent magnitude, scaled heliocentric `(x, y, z)` and recomputed `absMag`:
    - **Betelgeuse** (`HIP 27989`): `548 ly` — Joyce et al. (2020), *ApJ* 902, 63, [arXiv:2006.09837](https://arxiv.org/abs/2006.09837)
    - **Mintaka** (`HIP 25930`): `1243 ly`, **Alnilam** (`HIP 26311`): `1252 ly`, **Alnitak** (`HIP 26727`): `1262 ly` — Oplistilova et al. (2025), [arXiv:2507.02276](https://arxiv.org/abs/2507.02276)

- **Constellation lines & names:** Stellarium Modern Sky Culture (`skycultures/modern/index.json`)
  - **Source URL:** https://raw.githubusercontent.com/Stellarium/stellarium/master/skycultures/modern/index.json
  - **Author / Credit:** Stellarium team
  - **Licence:** Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)
  - **Changes:** Split polylines into unique undirected segment pairs `[i, j]` mapped from Hipparcos IDs (`hip`) to indices in `stars.bin` (skipping segments referencing the 6 HIP stars that have `100,000 pc` placeholder distances in HYG). Added official French names for all 88 IAU constellations; the Latin names serve in English.

---

## Planetary Orbits

### `src/data/orbits.js`

- **Source:** JPL *Approximate Positions of the Planets* — Table 2a (Keplerian elements & rates, valid 3000 BC to 3000 AD) and Table 2b (additional `b, c, s, f` mean-anomaly terms for Jupiter through Neptune)
- **Source URL:** https://ssd.jpl.nasa.gov/planets/approx_pos.html
- **Author / Credit:** E. M. Standish & J. G. Williams (1992), NASA Jet Propulsion Laboratory (JPL) Solar System Dynamics Group
- **Licence:** Public domain (NASA / U.S. Government work)
- **Changes:** Implemented as a zero-dependency ES module exporting `PLANETS` and `heliocentric(planetId, date)` returning `[x, y, z]` in AU in the J2000 mean ecliptic frame. Verified against live NASA JPL Horizons vectors on three epochs (`1969-07-20`, `2000-01-01`, `2026-06-21`); maximum angular error across all 8 planets is `< 0.35°`.

---

## Textures (`public/textures/`)

All planetary and lunar maps are equirectangular (`2:1`), north up, longitude `0°` at the horizontal centre (`-180°` left, `+180°` right), stored as WebP (`public/textures/manifest.json` lists available widths, extension, and colour-space flag).

### Sky (`sky-4096.webp`, `sky-2048.webp`)
- **Source URL:** https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004800/a004851/milkyway_2020_4k.exr (landing page: https://svs.gsfc.nasa.gov/4851/)
- **Author / Credit:** NASA/Goddard Space Flight Center Scientific Visualization Studio (Ernie Wright), *Deep Star Maps 2020* (diffuse Milky Way layer without bright stars, Gaia DR2 / Tycho-2)
- **Licence:** Public domain (NASA)
- **Coordinate mapping (RA / Dec to pixels):** Plate carrée (equirectangular) in ICRF / J2000 celestial coordinates. The horizontal centre (`u = 0.5`) is Right Ascension `0h` (`0°`), and **Right Ascension increases to the left** (`u = 0` and `u = 1` correspond to `12h` / `180°`; `RA = (0.5 - u) * 360° mod 360°`). Declination runs from `+90°` (north celestial pole) at the top (`v_img = 0`, WebGL `v = 1` with `flipY`) to `-90°` (south celestial pole) at the bottom (`v_img = 1`, WebGL `v = 0`).
- **Changes:** Converted from 16-bit float linear EXR to 8-bit sRGB WebP: sanitized non-finite values, subtracted a dark-sky floor (`0.0018`) to keep unlit space dark, applied soft filmic exposure (`2.2 * x / (1 + 0.55 * x)`), encoded to IEC sRGB with subtle triangular dithering to eliminate banding, and downscaled to 2048px for the half-res tier.

### Earth
- **`earth-day-4096.webp`, `earth-day-1024.webp`**
  - **Source URL:** https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/july/world.topo.bathy.200407.3x5400x2700.jpg
  - **Author / Credit:** NASA Earth Observatory — *Blue Marble: Next Generation* (July 2004, cloud-free, with bathymetry; Reto Stöckli)
  - **Licence:** Public domain (NASA)
  - **Changes:** Downscaled via Lanczos to 4096×2048 and 1024×512 WebP (quality 82).

- **`earth-night-4096.webp`, `earth-night-1024.webp`**
  - **Source URL:** https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144898/BlackMarble_2016_3km.jpg
  - **Author / Credit:** NASA Earth Observatory — *Black Marble 2016* (Suomi NPP VIIRS, Joshua Stevens / Miguel Román)
  - **Licence:** Public domain (NASA)
  - **Changes:** Downscaled from 13500×6750 to 4096×2048 and 1024×512 WebP (quality 82); removed the unlit blue-grey land/ocean backdrop so regions without artificial light are pure black `(0, 0, 0)` while preserving warm city lights.

- **`earth-clouds-4096.webp`, `earth-clouds-1024.webp`**
  - **Source URL:** https://www.solarsystemscope.com/textures/download/8k_earth_clouds.jpg
  - **Author / Credit:** Solar System Scope (derived from NASA Visible Earth cloud data)
  - **Licence:** CC BY 4.0 (https://www.solarsystemscope.com/textures/)
  - **Changes:** Converted to single-channel greyscale (`L`, white = cloud) and downscaled to 4096×2048 and 1024×512 WebP (quality 80).

- **`earth-water-2048.webp`, `earth-water-1024.webp`**
  - **Source URL:** https://www.solarsystemscope.com/textures/download/2k_earth_specular_map.tif
  - **Author / Credit:** Solar System Scope (derived from NASA elevation/bathymetry data)
  - **Licence:** CC BY 4.0 (https://www.solarsystemscope.com/textures/)
  - **Changes:** Converted to single-channel greyscale (`L`, white = ocean/water, black = land), stretched contrast cleanly while preserving antialiased shorelines, saved at 2048×1024 and 1024×512 WebP (quality 84).

- **`earth-normal-4096.webp`, `earth-normal-1024.webp`**
  - **Source URL:** https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/topography/gebco_08_rev_elev_5400x2700.tif
  - **Author / Credit:** NASA Earth Observatory / GEBCO_08 (derived from SRTM/GTOPO30 land elevation)
  - **Licence:** Public domain (NASA)
  - **Changes:** Computed OpenGL tangent-space normal maps (`+X` East, `+Y` North, `+Z` Up) directly from land elevation with periodic horizontal wrapping, latitude cosine scaling, polar taper above 82°, and moderate strength; saved at 4096×2048 and 1024×512 WebP (quality 90).

### Moon
- **`moon-4096.webp`, `moon-1024.webp`**
  - **Source URL:** https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004700/a004720/lroc_color_poles_8k.tif (landing page: https://svs.gsfc.nasa.gov/4720/)
  - **Author / Credit:** NASA's Scientific Visualization Studio — *CGI Moon Kit* (Ernie Wright; LROC WAC colour mosaic, ASU / NASA GSFC)
  - **Licence:** Public domain (NASA)
  - **Changes:** Downscaled from 8192×4096 to 4096×2048 and 1024×512 WebP (quality 82).

- **`moon-normal-4096.webp`, `moon-normal-1024.webp`**
  - **Source URL:** https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004700/a004720/ldem_16.tif (landing page: https://svs.gsfc.nasa.gov/4720/)
  - **Author / Credit:** NASA's Scientific Visualization Studio — *CGI Moon Kit* (LRO LOLA LDEM 16 ppd floating-point elevation)
  - **Licence:** Public domain (NASA)
  - **Changes:** Computed OpenGL tangent-space normal maps from the 32-bit float elevation grid with periodic horizontal wrapping, latitude scaling, and polar taper; saved at 4096×2048 and 1024×512 WebP (quality 90).

### Mars
- **`mars-4096.webp`, `mars-1024.webp`**
  - **Source URL:** https://www.solarsystemscope.com/textures/download/8k_mars.jpg
  - **Author / Credit:** Solar System Scope (derived from NASA Viking / Mars Global Surveyor imagery)
  - **Licence:** CC BY 4.0 (https://www.solarsystemscope.com/textures/)
  - **Changes:** Downscaled from 8192×4096 to 4096×2048 and 1024×512 WebP (quality 82).

- **`mars-normal-4096.webp`, `mars-normal-1024.webp`**
  - **Source URL:** https://pds-geosciences.wustl.edu/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/meg016/megt90n000eb.img (label: `megt90n000eb.lbl`)
  - **Author / Credit:** NASA Planetary Data System (PDS) Geosciences Node / MGS MOLA Science Team (MEGDR 16 ppd global topography)
  - **Licence:** Public domain (NASA / PDS)
  - **Changes:** Read 5760×2880 big-endian 16-bit signed metre elevation grid, shifted horizontally by 180° (2880 px) so longitude `0°` is centred to match `mars`, computed OpenGL tangent-space normal maps with periodic wrapping and polar taper; saved at 4096×2048 and 1024×512 WebP (quality 90).

### Inner & Giant Planets
- **`mercury-4096.webp`, `mercury-1024.webp`**
  - **Source URL:** https://www.solarsystemscope.com/textures/download/8k_mercury.jpg
  - **Author / Credit:** Solar System Scope (derived from NASA/JHUAPL/CIW MESSENGER data)
  - **Licence:** CC BY 4.0
  - **Changes:** Downscaled to 4096×2048 and 1024×512 WebP (quality 82).

- **`venus-clouds-4096.webp`, `venus-clouds-1024.webp`**
  - **Source URL:** https://www.solarsystemscope.com/textures/download/4k_venus_atmosphere.jpg
  - **Author / Credit:** Solar System Scope (derived from NASA Pioneer/Mariner/Magellan imagery)
  - **Licence:** CC BY 4.0
  - **Changes:** Converted to 4096×2048 and 1024×512 WebP (quality 82).

- **`venus-surface-4096.webp`, `venus-surface-1024.webp`**
  - **Source URL:** https://www.solarsystemscope.com/textures/download/8k_venus_surface.jpg
  - **Author / Credit:** Solar System Scope (derived from NASA Magellan radar mosaic)
  - **Licence:** CC BY 4.0
  - **Changes:** Downscaled to 4096×2048 and 1024×512 WebP (quality 82).

- **`jupiter-4096.webp`, `jupiter-1024.webp`**
  - **Source URL:** https://www.solarsystemscope.com/textures/download/8k_jupiter.jpg
  - **Author / Credit:** Solar System Scope (derived from NASA Cassini / Hubble imagery)
  - **Licence:** CC BY 4.0
  - **Changes:** Converted to 4096×2048 and 1024×512 WebP (quality 82).

- **`saturn-4096.webp`, `saturn-1024.webp`**
  - **Source URL:** https://www.solarsystemscope.com/textures/download/8k_saturn.jpg
  - **Author / Credit:** Solar System Scope (derived from NASA Cassini imagery)
  - **Licence:** CC BY 4.0
  - **Changes:** Converted to 4096×2048 and 1024×512 WebP (quality 82).

- **`saturn-ring-2048.webp`**
  - **Source URL:** https://www.solarsystemscope.com/textures/download/8k_saturn_ring_alpha.png
  - **Author / Credit:** Solar System Scope (derived from NASA Cassini ring observations)
  - **Licence:** CC BY 4.0
  - **Changes:** Cropped horizontally to columns `456..7704` so the left edge maps to the inner C ring (`74,500 km`) and the right edge to the outer A ring (`136,800 km`), with the Cassini Division (`117,580–122,170 km`) and Encke Gap (`133,589 km`) aligned to their physical radii. Averaged vertically, neutralized dark-gap colour spill, lifted water-ice albedo slightly, resampled to `2048×8` RGBA lossless WebP.

- **`uranus-2048.webp`, `uranus-1024.webp`**
  - **Source URL:** https://www.solarsystemscope.com/textures/download/2k_uranus.jpg
  - **Author / Credit:** Solar System Scope (derived from NASA Voyager 2 imagery)
  - **Licence:** CC BY 4.0
  - **Changes:** Saved at native 2048×1024 (no upscaling) and 1024×512 WebP (quality 82).

- **`neptune-2048.webp`, `neptune-1024.webp`**
  - **Source URL:** https://www.solarsystemscope.com/textures/download/2k_neptune.jpg
  - **Author / Credit:** Solar System Scope (derived from NASA Voyager 2 imagery)
  - **Licence:** CC BY 4.0
  - **Changes:** Saved at native 2048×1024 (no upscaling) and 1024×512 WebP (quality 82).

### Outer Moons & Pluto (2048 & 1024)
- **`io-2048.webp`, `io-1024.webp`**
  - **Source URL:** https://planetarymaps.usgs.gov/mosaic/Io_GalileoSSI-Voyager_Global_Mosaic_ClrMerge_1km.tif
  - **Author / Credit:** USGS Astrogeology Science Center / NASA JPL (Galileo SSI & Voyager global colour mosaic, 1 km)
  - **Licence:** Public domain (USGS / NASA)
  - **Changes:** Smoothly filled any pure-black unmapped no-data pixels, blended 180° seam if needed, downscaled to 2048×1024 and 1024×512 WebP (quality 82).

- **`europa-2048.webp`, `europa-1024.webp`**
  - **Source URL:** https://upload.wikimedia.org/wikipedia/commons/3/33/Moon_Europa_color_map.jpg
  - **Author / Credit:** NASA / JPL / USGS Galileo & Voyager global mosaic colour composite (via Wikimedia Commons)
  - **Licence:** CC0 1.0 Universal (Public Domain Dedication)
  - **Changes:** Downscaled to 2048×1024 and 1024×512 WebP (quality 82).

- **`ganymede-2048.webp`, `ganymede-1024.webp`**
  - **Source URL:** https://planetarymaps.usgs.gov/mosaic/Ganymede_Voyager_GalileoSSI_Global_ClrMosaic_1435m.tif
  - **Author / Credit:** USGS Astrogeology Science Center / NASA JPL (Voyager & Galileo SSI global colour mosaic, 1435 m)
  - **Licence:** Public domain (USGS / NASA)
  - **Changes:** Smoothly filled any pure-black unmapped no-data pixels, blended 180° seam if needed, downscaled to 2048×1024 and 1024×512 WebP (quality 82).

- **`callisto-2048.webp`, `callisto-1024.webp`**
  - **Source URL:** https://upload.wikimedia.org/wikipedia/commons/a/a1/Callisto_map_by_Askaniy.png
  - **Author / Credit:** Askaniy (compiled from NASA / JPL / USGS Voyager & Galileo SSI global mosaics, via Wikimedia Commons)
  - **Licence:** CC BY-SA 3.0
  - **Changes:** Downscaled from 8192×4096 to 2048×1024 and 1024×512 WebP (quality 82).

- **`titan-2048.webp`, `titan-1024.webp`**
  - **Source URL:** https://upload.wikimedia.org/wikipedia/commons/b/bc/PIA22770-SaturnMoon-Titan-Surface-20181206.jpg (NASA/JPL PIA22770)
  - **Author / Credit:** NASA / JPL-Caltech / University of Arizona / University of Idaho (Cassini VIMS global surface map)
  - **Licence:** Public domain (NASA / JPL)
  - **Changes:** Applied a natural Cassini golden-ochre haze/surface colour ramp to the monochrome near-IR surface albedo map, downscaled to 2048×1024 and 1024×512 WebP (quality 82).

- **`pluto-2048.webp`, `pluto-1024.webp`**
  - **Source URL:** https://upload.wikimedia.org/wikipedia/commons/a/ad/Pluto_color_mapmosaic.jpg (NASA/JHUAPL/SwRI PIA11707)
  - **Author / Credit:** NASA / Johns Hopkins University Applied Physics Laboratory / Southwest Research Institute (New Horizons Ralph/MVIC & LORRI)
  - **Licence:** Public domain (NASA)
  - **Changes:** Smoothly filled any unmapped southern polar no-data region, blended 180° seam if needed, downscaled to 2048×1024 and 1024×512 WebP (quality 82).
