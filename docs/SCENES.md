# Lactée: how the scenes are made

One page, one full-screen WebGL2 canvas, a story told by scrolling: 13.8 billion years of our galaxy, then our Solar System, then what comes next.
For curious people with no science background. The pictures must be stunning and true to science. French first, English too.

## Art direction (binding)
- **Photographic, not "sci-fi"**. Aim for Hubble, JWST, Cassini, ALMA pictures and planetarium films. No neon, no HUD, no grid floors, no lens-flare clichés, no cartoon colours.
- **Black is black.** Most of the frame stays dark, light comes from the subject. Highlights are HDR and glow through the engine's bloom: never paint fake glow with big flat sprites.
- **Colour has a meaning**: temperature for stars (red = cool, blue = hot), pink-red hydrogen, teal oxygen, brown-orange dust. Rich but restrained.
- **Depth**: several layers at different distances, foreground detail, parallax. Nothing should look like a flat texture or like uniform particle confetti. Vary sizes with power laws: many faint things, few bright ones.
- **Camera**: slow, heavy, one intention per shot. No shake, no spin. Every shot must be beautiful at every `p`: someone can stop scrolling anywhere.
- **Fine detail survives close-ups.** Add octaves when the camera is near. No visible tiling, banding, seams, popping, or polygon edges.

## How a scene works
A scene is a folder `src/scenes/<id>/` with `index.js` exporting `async create(ctx)`. Start with `src/scenes/sunset/index.js`, the shortest one, then `src/engine/passes.js` (volumes, bakes) and `src/engine/glsl.js`.
```
create(ctx) -> {
  scene, camera,             // THREE.Scene, PerspectiveCamera (set near/far yourself; field of view through camera.userData.fov)
  target,                    // Vector3 the visitor can orbit around (keep it up to date)
  shots: ['hero', 'here'],
  msaa: true,                // only if solid geometry has visible edges
  moments: [0.5, 0.75],      // only if msaa changes on the way: values of p that show both cases, see "Loading"
  look: { exposure, bloom, spread, vignette, saturation, grain },   // may be changed in update()
  update(frame),             // frame: { shot, p, time, dt, portrait, aspect, reduced, pointer }
  anchors(frame) -> [{ id, at: Vector3, show: 0..1 }],   // points the page will label. No text in 3D.
  prerender?(renderer, frame), dispose?(),
  ...actions                 // extra methods for interactive shots, listed below
}
```
- `p` goes 0 -> 1 with the scroll and can go backwards: **every picture is a pure function of `p`** (plus gentle ambient motion from `time`). No simulation that only runs forward. Precompute instead (GPU bake, or a Web Worker: `new Worker(new URL('./x.worker.js', import.meta.url), { type: 'module' })`).
- `frame.reduced`: no ambient motion.
- The engine does tone mapping, bloom, orbit by dragging, pointer parallax, portrait field of view and lens shift (the subject is moved aside for the text). So: keep the subject centred, build rays from the matrices given to volumes, never assume a symmetric frustum. Output linear HDR colour.
- Helpers on `ctx`: `volume()` (half-resolution ray marching cleaned up over time), `bake2D()`, `bake3D()`, `pass()`, `target()`, `texture(name)`, `stars()` (60,000 real stars), `sky()` (the real night sky), `nightSky()` (its map, shared by all scenes), `backdrop()` (invented distant stars), `quality.count(n)`, `quality.steps(n)`, `own(x)` (freed automatically), and shared uniforms `uPx` (device pixels per CSS pixel), `uView` (picture size in device pixels, for lines of constant width), `uTime`. Stars drawn as points use the `STAR` chunk, so that they look the same everywhere.
- Import only `three` and the project's own files. ES modules, WebGL 2, GLSL 3 (`glslVersion: THREE.GLSL3`).
- The page has a strict content security policy: no inline script or style, no eval, no blob worker.

## Loading
A scene is prepared while the previous one is on screen, one small step at a time, and between two movements of the visitor (`Engine.load`).
- `create()` builds objects and asks for maps. What a bake draws comes later: it cannot be read inside `create()`.
- A driver may need half a second to compile one big shader, and the picture stops meanwhile. Keep shaders short: a noise function called from thirty places is copied thirty times. Loop over it instead (`BATCH` in `src/engine/glsl.js`).
- At the end every object is drawn once in a tiny picture, even the hidden ones, so that nothing is compiled or sent in the middle of the story.
- Maps are sent to the graphics card in strips, one per frame.

## Budget
At 1440x900, on a laptop with an integrated GPU (Intel Arc 140V): **under 11 ms per frame, target 7**. No main-thread block over 50 ms (heavy loops go to a worker or the GPU). Must also run with `?tier=low` and on a phone.

## Checking (real GPU, no window)
The tools need a Chromium installed by Playwright and the dev server (`npm run dev`, http://127.0.0.1:8470).
```
node tools/shot.mjs <scene> <shot> 0,0.25,0.5,0.75,1 --sheet      # contact sheet of one scene, with ms per frame
node tools/shot.mjs <scene> <shot> 0.4 --dpr 1.5                  # one large picture, to check details
   --mobile   --tier low   --orbit 0.4,0.1   --t 30   --action setMass,10   --name before
node tools/film.mjs intro:0.1,center:0.7 --sheet                  # the finished page, with its words
node tools/explore.mjs whole,saturn,mars+compare                  # the explorer
node tools/test.mjs                                               # uses the page like a visitor and checks that everything answers
node tools/ride.mjs --from worlds --to orion --seconds 26         # frames that took too long while scrolling
node tools/loads.mjs merger,stars                                 # loading time and worst freeze of a scene
node tools/steps.mjs neighbours                                   # which step of its preparation blocks the graphics card
```
Pictures go to `.review/`. Compare them with real photographs of the subject. A scene is not finished because it runs.

## Storyboard
Text sits at the left, low; the engine shifts the subject to the right. On phones the text is at the bottom.

### galaxy
Units: 1 = 1,000 light-years. Galactic centre at the origin, disc in the xz plane, Sun at 26 from the centre. Real structure: central bar about 27 degrees from the Sun-centre line, half length 13 to 16; four arms as logarithmic spirals fitted by Reid et al. 2019 plus the short Local Arm where the Sun is; warm old bulge, blue young arms, pink hydrogen knots, brown dust lanes on the inner edge of the arms.
- `hero`: opening picture of the whole site, behind the title. 0 -> 0.55: three-quarter view, slow drift. 0.55 -> 1: time rewinds; the arms unwind, the disc evaporates, its stars stream back into a warm, almost uniform glow that fills the frame at p = 1 (about linear RGB 1.1, 0.62, 0.30).
- `here`: 0 -> 0.35: from inside the disc near the Sun, pull back and up until the whole galaxy is seen. 0.35 -> 0.57: the whole galaxy and its names. 0.57 -> 0.78: the Sun's orbit is drawn as a fine line. 0.79 -> 1: tilt to an edge-on view, then dive to the glowing centre (almost white-gold at p = 1). Anchors: `sun`, `center`, `perseus`, `sagittarius`, `scutum`.

### cosmos
- `begin`: 0: uniform hot glow, same colour as the end of galaxy/hero. 0 -> 0.25: it cools from orange to deep red to black, faint ripples appear (1 part in 100,000, exaggerated). 0.25 -> 1: gravity gathers matter into sheets, filaments and knots: the cosmic web (Zel'dovich approximation on a Gaussian random field, an exact function of time), the camera drifting inside.
- `dawn`: 0 -> 0.45: we approach one knot: cold dark gas, barely visible, falling inwards. 0.45 -> 0.6: the first star of the Universe lights up. 0.6 -> 1: its blue-white light carves a bubble in the gas, other first stars light up around. Anchor: `first`.

### merger
Restricted N-body: tracer stars in two moving galaxy potentials (disc + halo), orbit with dynamical friction, computed once in a worker, replayed from snapshots with smooth interpolation.
- `enceladus`: the young Milky Way, small, thick and turbulent, swallows Gaia-Enceladus (about 4 times lighter) on a nearly radial orbit; streams, shells; at p = 1 a calmer disc with a halo of captured stars. The two populations keep two distinct tints (ours blue-white to gold, theirs coral) so that a child sees who came from where. Anchors: `us`, `them` (follows a swarm of its stars once the small galaxy is dissolved).
- `andromeda`: 0 -> 0.3: Andromeda and the Milky Way face each other, two majestic spirals. 0.3 -> 0.8: they pass, tidal tails, starbursts. 0.8 -> 1: one giant golden elliptical galaxy with faint shells. Anchors: `milkyway`, `andromeda`, `both`.

### stars
- `nebula`: flight into a star-forming nebula (Orion, Eagle): dark pillars, glowing ridges, a newborn cluster that lights the cavity.
- `life` (interactive): one star seen close, from birth (p = 0) to death (p = 1). Action `setMass(0.2 | 1 | 10 | 30)`, default 10, animated change. Living surface (granulation, spots, limb darkening, corona, prominences), right colour and relative size. 0.2: small red dwarf, still shining at p = 1. 1: Sun, red giant, planetary nebula, white dwarf. 10: blue-white, red supergiant, supernova (blinding, then an expanding shell of filaments), neutron star. 30: blue, supergiant, collapse and supernova, black hole. Death happens around p = 0.7; the last 0.3 shows what remains.
- Shared module `src/shared/star.js`: `createStar(ctx, { radius, teff })` -> `{ group, uniforms, set({ radius, teff, activity }) }`, also used by other scenes.

### disk
- `birth`: 0 -> 0.3: a slowly turning cloud collapses and flattens. 0.3 -> 0.45: the young Sun lights up, two polar jets. 0.45 -> 0.8: disc of gas and dust, dark gaps carved by growing planets (think HL Tauri by ALMA, seen from close by). 0.8 -> 1: we skim the disc, grains and pebbles passing near the lens, the gas clears, the young planets remain. Anchors: `sun`, `gap`.

### impact
- `theia`: 0 -> 0.3: Theia, the size of Mars, closes in on the young Earth (dark crust cracked with lava). 0.3 -> 0.45: oblique impact, blinding contact, molten ejecta. 0.45 -> 0.75: the debris spread into a glowing disc around a molten Earth. 0.75 -> 1: the Moon gathers from the debris while the Earth cools. Anchors: `earth`, `theia`, `moon`.

### planets
Real maps through `ctx.texture()`. One light: the Sun. Real tilts, real relative rotation.
- `tour`: one continuous flight past Sun, Mercury, Venus, Earth, Mars, Jupiter, Saturn, Uranus, Neptune. 9 stops; stop i is centred on p = (i + 0.5) / 9, the camera almost rests within +-0.28/9 and travels in between. Each stop is a portrait worthy of a space agency: terminators, atmospheres, city lights and clouds and ocean glint for Earth, dust haze for Mars, drifting bands and storms for Jupiter, ring shadows and flight through the ring plane for Saturn, thin rings for Uranus. Distances are compressed, sizes adapted. Anchors: `sun`, `mercury`, ... `neptune`, `moon`, `io`, `spot`.
- Shared module `src/shared/planet.js`: `createPlanet(ctx, id)` -> `{ group, radius: 1, uniforms, update({ time, sun: Vector3 }) }` for each id, also used by the free exploration mode.

### sunset
- `redgiant`: 0 -> 0.25: blue Earth in front of today's Sun. 0.25 -> 0.42: on the day side, the oceans boil away. 0.42 -> 0.74: we turn back to the Sun, now a red giant; the Earth, dark cracked rock, ends inside it. 0.74 -> 1: the Sun sheds its layers, a planetary nebula with a white dwarf at its centre. Anchors: `sun`, `earth`, `burnt` (the Earth again, named from above once the giant rises), `dwarf`.

### neighbours
Real catalogue. Units: light-years, scene frame = `EQUATORIAL_TO_SCENE` (engine/sky.js), Sun at the origin.
- `orion`: 0 -> 0.25: the real sky seen from Earth, facing Orion, its figure drawn with fine lines. 0.25 -> 0.8: the camera leaves sideways; the figure stretches and falls apart because its stars are at 250 to 2,000 light-years; fine threads link the Sun to each star. 0.8 -> 1: pull back, all the real stars around us become a cloud. Anchors: `sun`, `betelgeuse`, `rigel`, `bellatrix`, `alnilam`, `alnitak`, `mintaka`, `saiph`, `belt` (portrait only: replaces `alnilam` once the figure is torn).
- `you` (interactive): action `setStar(index)`: from the Sun, a thread of light runs to that star, the camera follows it and stops nearby, the Sun a dot in the distance. p = travel, 0 -> 1. Anchors: `sun`, `star`.

### blackhole
- `sgra`: 0 -> 0.3: a crowd of old stars and the real orbit of S2 around nothing visible. 0.3 -> 1: we approach: shadow, thin glowing disc bent over and under it by gravity, photon ring, Doppler beaming, stars smeared into arcs. Null geodesics integrated in the shader. Ends almost black. Anchors: `s2`, `horizon`.
