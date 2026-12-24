import * as THREE from 'three';

const url = (path) => new URL(path, document.baseURI).href;
const jsonCache = new Map();

export function fetchJson(path) {
  if (!jsonCache.has(path)) {
    const file = fetch(url(path)).then((r) => { if (!r.ok) throw new Error(`${path}: ${r.status}`); return r.json(); });
    file.catch(() => jsonCache.delete(path)); // the next try asks again
    jsonCache.set(path, file);
  }
  return jsonCache.get(path);
}

let line = Promise.resolve();
const ROWS = 512, box = new THREE.Box2(), at = new THREE.Vector2();
const turn = () => (line = line.then(() => new Promise((ok) => requestAnimationFrame(ok)))); // one strip per frame, whoever asks

/**
 * Loads public/textures/<name> at the right size for the device.
 * Decoded off the main thread, then sent to the graphics card strip by strip: a whole 4096 map would block it for 100 ms.
 * Colour maps are read as sRGB, data maps as they are.
 */
export async function loadTexture(renderer, name, quality, { size, repeat = true, anisotropy = 8 } = {}) {
  const entry = (await fetchJson('textures/manifest.json'))[name];
  if (!entry) throw new Error(`Unknown texture: ${name}`);
  const want = size ?? (quality.tier === 'high' ? 4096 : 1024);
  const sizes = [...entry.sizes].sort((a, b) => a - b);
  const pick = sizes.filter((s) => s <= want).pop() ?? sizes[0];
  const response = await fetch(url(`textures/${name}${entry.sizes.length > 1 || !entry.single ? `-${pick}` : ''}.${entry.ext ?? 'webp'}`));
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const { width, height } = bitmap, make = (image) => {
    const t = new THREE.Texture(image);
    t.flipY = false; t.colorSpace = entry.color === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = anisotropy; t.needsUpdate = true;
    return t;
  };
  const source = make(bitmap), texture = make({ width, height });
  texture.source.dataReady = false; // room is made on the card, the picture follows
  await turn();
  renderer.initTexture(texture);
  for (let y = 0; y < height; y += ROWS) {
    await turn();
    const end = Math.min(y + ROWS, height);
    texture.generateMipmaps = end === height;
    renderer.copyTextureToTexture(source, texture, box.set(at.set(0, y), new THREE.Vector2(width, end)), at.set(0, y));
  }
  bitmap.close?.();
  return texture;
}

let stars;

/**
 * Real star catalogue: { count, x, y, z, absMag, teff, named, near, constellations }.
 * Positions in light-years from the Sun, equatorial J2000 (z = north celestial pole), brightest in our sky first.
 */
export function loadStars() {
  stars ??= Promise.all([fetch(url('data/stars.bin')).then((r) => { if (!r.ok) throw new Error(`stars.bin: ${r.status}`); return r.arrayBuffer(); }), fetchJson('data/stars.json')]).then(([buffer, json]) => {
    const n = json.count, at = (k) => new Float32Array(buffer, k * n * 4, n);
    return { ...json, x: at(0), y: at(1), z: at(2), absMag: at(3), teff: at(4) };
  }).catch((e) => { stars = null; throw e; });
  return stars;
}
