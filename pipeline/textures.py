#!/usr/bin/env -S uv run
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow", "scipy", "OpenEXR"]
# ///
"""Download and process all planetary, lunar, ring, and sky textures for Lactée."""

from __future__ import annotations

import json
import math
import urllib.request
from pathlib import Path

import numpy as np
import OpenEXR
from PIL import Image, ImageDraw
from scipy.ndimage import binary_dilation, distance_transform_edt, gaussian_filter, label

Image.MAX_IMAGE_PIXELS = None

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "raw"
OUT = ROOT / "public" / "textures"
UA = "LacteeDataPipeline/1.0 (educational 3D astronomy site)"

SOURCES: dict[str, str] = {
    "8k_mercury.jpg": "https://www.solarsystemscope.com/textures/download/8k_mercury.jpg",
    "4k_venus_atmosphere.jpg": "https://www.solarsystemscope.com/textures/download/4k_venus_atmosphere.jpg",
    "8k_venus_surface.jpg": "https://www.solarsystemscope.com/textures/download/8k_venus_surface.jpg",
    "world.topo.bathy.200407.3x5400x2700.jpg": "https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/july/world.topo.bathy.200407.3x5400x2700.jpg",
    "BlackMarble_2016_3km.jpg": "https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144898/BlackMarble_2016_3km.jpg",
    "8k_earth_clouds.jpg": "https://www.solarsystemscope.com/textures/download/8k_earth_clouds.jpg",
    "2k_earth_specular_map.tif": "https://www.solarsystemscope.com/textures/download/2k_earth_specular_map.tif",
    "gebco_08_rev_elev_5400x2700.tif": "https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/topography/gebco_08_rev_elev_5400x2700.tif",
    "lroc_color_poles_8k.tif": "https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004700/a004720/lroc_color_poles_8k.tif",
    "ldem_16.tif": "https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004700/a004720/ldem_16.tif",
    "8k_mars.jpg": "https://www.solarsystemscope.com/textures/download/8k_mars.jpg",
    "megt90n000eb.img": "https://pds-geosciences.wustl.edu/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/meg016/megt90n000eb.img",
    "8k_jupiter.jpg": "https://www.solarsystemscope.com/textures/download/8k_jupiter.jpg",
    "8k_saturn.jpg": "https://www.solarsystemscope.com/textures/download/8k_saturn.jpg",
    "8k_saturn_ring_alpha.png": "https://www.solarsystemscope.com/textures/download/8k_saturn_ring_alpha.png",
    "2k_uranus.jpg": "https://www.solarsystemscope.com/textures/download/2k_uranus.jpg",
    "2k_neptune.jpg": "https://www.solarsystemscope.com/textures/download/2k_neptune.jpg",
    "Io_GalileoSSI-Voyager_Global_Mosaic_ClrMerge_1km.tif": "https://planetarymaps.usgs.gov/mosaic/Io_GalileoSSI-Voyager_Global_Mosaic_ClrMerge_1km.tif",
    "Moon_Europa_color_map.jpg": "https://upload.wikimedia.org/wikipedia/commons/3/33/Moon_Europa_color_map.jpg",
    "Ganymede_Voyager_GalileoSSI_Global_ClrMosaic_1435m.tif": "https://planetarymaps.usgs.gov/mosaic/Ganymede_Voyager_GalileoSSI_Global_ClrMosaic_1435m.tif",
    "Callisto_map_by_Askaniy.png": "https://upload.wikimedia.org/wikipedia/commons/a/a1/Callisto_map_by_Askaniy.png",
    "PIA22770-SaturnMoon-Titan-Surface-20181206.jpg": "https://upload.wikimedia.org/wikipedia/commons/b/bc/PIA22770-SaturnMoon-Titan-Surface-20181206.jpg",
    "Pluto_color_mapmosaic.jpg": "https://upload.wikimedia.org/wikipedia/commons/a/ad/Pluto_color_mapmosaic.jpg",
    "milkyway_2020_4k.exr": "https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004800/a004851/milkyway_2020_4k.exr",
}


def ensure_raw(filename: str) -> Path:
    RAW.mkdir(parents=True, exist_ok=True)
    dest = RAW / filename
    if dest.exists() and dest.stat().st_size > 10_000:
        return dest
    url = SOURCES[filename]
    tmp = RAW / (filename + ".part")
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=240) as resp, tmp.open("wb") as f:
        while True:
            chunk = resp.read(1 << 18)
            if not chunk:
                break
            f.write(chunk)
    tmp.replace(dest)
    return dest


def save_manifest(manifest: dict[str, dict[str, object]]) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    tmp = OUT / "manifest.json.tmp"
    ordered = {k: manifest[k] for k in sorted(manifest)}
    tmp.write_text(json.dumps(ordered, indent=2) + "\n", encoding="utf-8")
    tmp.replace(OUT / "manifest.json")


def save_webp(img: Image.Image, path: Path, quality: int = 82, lossless: bool = False) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp.webp")
    if lossless:
        img.save(tmp, format="WEBP", lossless=True, method=6)
    else:
        img.save(tmp, format="WEBP", quality=quality, method=5)
    tmp.replace(path)


def resize_eq(img: Image.Image, width: int) -> Image.Image:
    height = width // 2
    if img.size == (width, height):
        return img
    return img.resize((width, height), Image.Resampling.LANCZOS)


def smooth_seam_rgb(img: Image.Image, blend_px: int = 4) -> Image.Image:
    """Subtle wrap-around blend across the 180-degree left/right seam to eliminate residual mismatch."""
    arr = np.asarray(img, dtype=np.float32)
    if arr.ndim != 3:
        return img
    left = arr[:, :blend_px, :]
    right = arr[:, -blend_px:, :]
    seam_diff = np.abs(left[:, 0, :] - right[:, -1, :]).mean()
    if seam_diff < 2.0:
        return img
    out = arr.copy()
    avg = 0.5 * (arr[:, 0:1, :] + arr[:, -1:, :])
    for i in range(blend_px):
        t = (blend_px - i) / (blend_px + 1.0) * 0.5
        out[:, i, :] = (1.0 - t) * arr[:, i, :] + t * avg[:, 0, :]
        out[:, -1 - i, :] = (1.0 - t) * arr[:, -1 - i, :] + t * avg[:, 0, :]
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode=img.mode)


def inpaint_black_nodata(img: Image.Image, thresh: int = 3) -> Image.Image:
    """Fill exact pure-black no-data holes (e.g. unmapped poles in spacecraft mosaics) smoothly."""
    arr = np.asarray(img, dtype=np.uint8)
    mask = np.all(arr <= thresh, axis=-1)
    frac = float(mask.mean())
    if frac < 1e-5 or frac > 0.45:
        return img
    # Tile horizontally by padding left/right so distance transform wraps seamlessly across 180 deg
    h, w, _ = arr.shape
    pad = min(256, w // 4)
    padded_arr = np.concatenate([arr[:, -pad:], arr, arr[:, :pad]], axis=1)
    padded_mask = np.concatenate([mask[:, -pad:], mask, mask[:, :pad]], axis=1)
    _, inds = distance_transform_edt(padded_mask, return_indices=True)
    filled = padded_arr[inds[0], inds[1]][:, pad : pad + w]
    # Softly blur only the filled regions so there are no sharp Voronoi creases
    soft = np.empty_like(filled, dtype=np.float32)
    for c in range(3):
        soft[:, :, c] = gaussian_filter(filled[:, :, c].astype(np.float32), sigma=6.0, mode=("nearest", "wrap"))
    dist = distance_transform_edt(padded_mask)[:, pad : pad + w]
    alpha = np.clip(dist / 8.0, 0.0, 1.0)[:, :, None]
    out = arr.astype(np.float32)
    out = np.where(mask[:, :, None], filled * (1.0 - alpha) + soft * alpha, out)
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGB")


def height_to_normal(height: np.ndarray, strength: float, smooth_sigma: float = 0.6) -> Image.Image:
    """Convert equirectangular 2D float32 heightmap (lon 0 center, north up) to OpenGL tangent-space normal map."""
    h = height.astype(np.float32)
    if smooth_sigma > 0:
        h = gaussian_filter(h, sigma=smooth_sigma, mode=("nearest", "wrap"))
    rows, cols = h.shape
    # Periodic horizontal derivative (+East), vertical derivative (+South -> negate for +North)
    dh_dx = 0.5 * (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1))
    dh_dy = np.gradient(h, axis=0)

    # Latitude cosine correction + polar taper above 82 deg to prevent polar pinching
    lats = np.linspace(math.pi / 2.0, -math.pi / 2.0, rows, dtype=np.float32)
    cos_lat = np.maximum(np.cos(lats), 0.20)[:, None]
    abs_lat_deg = np.abs(np.degrees(lats))
    polar_fade = np.clip((89.0 - abs_lat_deg) / 7.0, 0.0, 1.0)[:, None]

    # OpenGL/Three.js tangent space: R=+East (-dh/dx), G=+North (+dh/dy_img), B=+Up
    gx = (-dh_dx / cos_lat) * strength * polar_fade
    gy = (dh_dy) * strength * polar_fade
    gz = np.ones_like(gx, dtype=np.float32)

    inv_len = 1.0 / np.sqrt(gx * gx + gy * gy + gz * gz)
    nx = gx * inv_len
    ny = gy * inv_len
    nz = gz * inv_len

    rgb = np.empty((rows, cols, 3), dtype=np.uint8)
    rgb[:, :, 0] = np.clip(np.rint((nx * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    rgb[:, :, 1] = np.clip(np.rint((ny * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    rgb[:, :, 2] = np.clip(np.rint((nz * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    return Image.fromarray(rgb, mode="RGB")


def process_simple_color(
    name: str,
    src_file: str,
    sizes: list[int],
    manifest: dict[str, dict[str, object]],
    quality: int = 82,
    inpaint: bool = False,
    seam_blend: bool = True,
) -> None:
    p = ensure_raw(src_file)
    with Image.open(p) as im:
        src_w, src_h = im.size
        actual_sizes = [s for s in sizes if s <= src_w]
        top_w = max(actual_sizes)
        rgb = resize_eq(im.convert("RGB"), top_w)
    if inpaint:
        rgb = inpaint_black_nodata(rgb)
    if seam_blend:
        rgb = smooth_seam_rgb(rgb)
    for w in actual_sizes:
        save_webp(resize_eq(rgb, w), OUT / f"{name}-{w}.webp", quality=quality)
    manifest[name] = {"sizes": sorted(actual_sizes), "ext": "webp", "color": True}
    save_manifest(manifest)
    print(f"[OK] {name}: sizes={actual_sizes} (src {src_w}x{src_h})", flush=True)


def process_earth_night(manifest: dict[str, dict[str, object]]) -> None:
    p = ensure_raw("BlackMarble_2016_3km.jpg")
    with Image.open(p) as im:
        # Downscale first to 4096x2048 so city lights stay crisp and background noise averages cleanly
        rgb = resize_eq(im.convert("RGB"), 4096)
    arr = np.asarray(rgb, dtype=np.float32)
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    # Unlit NASA Black Marble land/ocean has a blue-slate tint (up to ~[45, 52, 85] with B > R).
    # Subtract the unlit blue-biased backdrop so unlit regions are pure (0,0,0) black while warm city lights pop.
    bg_est = np.minimum(r, b * 0.62)
    warm = np.maximum(0.0, r - bg_est)
    # Also retain bright neutral/white city cores where R > 52
    core = np.maximum(0.0, np.maximum(r, g) - 52.0)
    signal = np.maximum(warm * 1.15, core)
    # Smooth threshold gate to crush faint compression residual to exact zero
    gate = np.clip((signal - 6.0) / 14.0, 0.0, 1.0)
    # Subtract baseline backdrop proportionally where gate < 1
    out = np.empty_like(arr)
    out[:, :, 0] = np.clip((r - 36.0 * (1.0 - gate)) * gate * 1.12, 0, 255)
    out[:, :, 1] = np.clip((g - 42.0 * (1.0 - gate)) * gate * 1.06, 0, 255)
    out[:, :, 2] = np.clip((b - 72.0 * (1.0 - gate)) * gate * 0.92, 0, 255)
    # Ensure unlit pixels are strictly black
    clean = Image.fromarray(out.astype(np.uint8), mode="RGB")
    for w in (4096, 1024):
        save_webp(resize_eq(clean, w), OUT / f"earth-night-{w}.webp", quality=82)
    manifest["earth-night"] = {"sizes": [1024, 4096], "ext": "webp", "color": True}
    save_manifest(manifest)
    print("[OK] earth-night: sizes=[1024, 4096] (unlit crushed to pure black)", flush=True)


def process_earth_clouds(manifest: dict[str, dict[str, object]]) -> None:
    p = ensure_raw("8k_earth_clouds.jpg")
    with Image.open(p) as im:
        gray = im.convert("L")
    for w in (4096, 1024):
        save_webp(resize_eq(gray, w), OUT / f"earth-clouds-{w}.webp", quality=80)
    manifest["earth-clouds"] = {"sizes": [1024, 4096], "ext": "webp", "color": False}
    save_manifest(manifest)
    print("[OK] earth-clouds: sizes=[1024, 4096] (greyscale L)", flush=True)


def process_earth_water(manifest: dict[str, dict[str, object]]) -> None:
    p = ensure_raw("2k_earth_specular_map.tif")
    with Image.open(p) as im:
        gray = im.convert("L")
    # Clean contrast: ocean=255, land=0 (preserve antialiased coastline transitions)
    arr = np.asarray(gray, dtype=np.float32)
    arr = np.clip((arr - 16.0) * (255.0 / 223.0), 0, 255).astype(np.uint8)
    clean = Image.fromarray(arr, mode="L")
    for w in (2048, 1024):
        save_webp(resize_eq(clean, w), OUT / f"earth-water-{w}.webp", quality=84)
    manifest["earth-water"] = {"sizes": [1024, 2048], "ext": "webp", "color": False}
    save_manifest(manifest)
    print("[OK] earth-water: sizes=[1024, 2048] (white=ocean, black=land)", flush=True)


def process_earth_normal(manifest: dict[str, dict[str, object]]) -> None:
    p = ensure_raw("gebco_08_rev_elev_5400x2700.tif")
    with Image.open(p) as im:
        elev = im.convert("L")
    for w, strength, sigma in ((4096, 0.14, 0.7), (1024, 0.10, 0.5)):
        h = np.asarray(resize_eq(elev, w), dtype=np.float32)
        nrm = height_to_normal(h, strength=strength, smooth_sigma=sigma)
        save_webp(nrm, OUT / f"earth-normal-{w}.webp", quality=90)
    manifest["earth-normal"] = {"sizes": [1024, 4096], "ext": "webp", "color": False}
    save_manifest(manifest)
    print("[OK] earth-normal: sizes=[1024, 4096] (from NASA GEBCO elevation)", flush=True)


def process_moon_normal(manifest: dict[str, dict[str, object]]) -> None:
    p = ensure_raw("ldem_16.tif")
    with Image.open(p) as im:
        arr = np.asarray(im, dtype=np.float32)  # elevation in km (~-9..+11 km)
    elev_img = Image.fromarray(arr, mode="F")
    for w, strength, sigma in ((4096, 1.35, 0.55), (1024, 0.90, 0.4)):
        h = np.asarray(resize_eq(elev_img, w), dtype=np.float32)
        nrm = height_to_normal(h, strength=strength, smooth_sigma=sigma)
        save_webp(nrm, OUT / f"moon-normal-{w}.webp", quality=90)
    manifest["moon-normal"] = {"sizes": [1024, 4096], "ext": "webp", "color": False}
    save_manifest(manifest)
    print("[OK] moon-normal: sizes=[1024, 4096] (from NASA CGI Moon Kit LDEM)", flush=True)


def process_mars_normal(manifest: dict[str, dict[str, object]]) -> None:
    p = ensure_raw("megt90n000eb.img")
    # NASA PDS MOLA 16 ppd MEGDR: 2880 lines x 5760 samples, big-endian int16 (meters), lon 0 at left (0..360E)
    raw = np.fromfile(p, dtype=">i2").reshape(2880, 5760).astype(np.float32) / 1000.0  # km
    # Shift by 180 deg so longitude 0 is in the center (-180..+180E), matching 8k_mars.jpg
    centered = np.roll(raw, 5760 // 2, axis=1)
    elev_img = Image.fromarray(centered, mode="F")
    for w, strength, sigma in ((4096, 0.90, 0.55), (1024, 0.65, 0.4)):
        h = np.asarray(resize_eq(elev_img, w), dtype=np.float32)
        nrm = height_to_normal(h, strength=strength, smooth_sigma=sigma)
        save_webp(nrm, OUT / f"mars-normal-{w}.webp", quality=90)
    manifest["mars-normal"] = {"sizes": [1024, 4096], "ext": "webp", "color": False}
    save_manifest(manifest)
    print("[OK] mars-normal: sizes=[1024, 4096] (from NASA PDS MOLA 16ppd, lon 0 centered)", flush=True)


def process_pluto(manifest: dict[str, dict[str, object]]) -> None:
    """Process New Horizons Pluto color map and smoothly extrapolate its unmapped south polar night region."""
    p = ensure_raw("Pluto_color_mapmosaic.jpg")
    with Image.open(p) as im:
        rgb = resize_eq(im.convert("RGB"), 2048)
    arr = np.asarray(rgb, dtype=np.float32)
    h, w, _ = arr.shape

    # Identify unmapped black south-polar region (connected to the bottom edge, plus thin vertical streaks)
    dark = arr.max(axis=-1) < 22.0
    dark[: int(h * 0.58), :] = False
    labeled, _ = label(dark)
    bottom_labels = set(np.unique(labeled[-1, :])) - {0}
    mask = np.isin(labeled, list(bottom_labels))
    # Dilate slightly to remove the dark feathered edge & vertical projection streaks
    mask = binary_dilation(mask, iterations=10)
    mask[: int(h * 0.60), :] = False

    # Wrap horizontally before EDT so the filled south pole is 100% seamless at 180 deg
    pad = 256
    p_arr = np.concatenate([arr[:, -pad:], arr, arr[:, :pad]], axis=1)
    p_mask = np.concatenate([mask[:, -pad:], mask, mask[:, :pad]], axis=1)
    dist_full, inds = distance_transform_edt(p_mask, return_indices=True)
    nearest = p_arr[inds[0], inds[1]][:, pad : pad + w]
    dist = dist_full[:, pad : pad + w]

    # Multi-scale smooth blend of nearest valid rim into the unmapped polar cap (no harsh creases or streaks)
    soft_med = np.stack([gaussian_filter(nearest[:, :, c], sigma=18.0, mode=("nearest", "wrap")) for c in range(3)], axis=-1)
    soft_far = np.stack([gaussian_filter(nearest[:, :, c], sigma=64.0, mode=("nearest", "wrap")) for c in range(3)], axis=-1)
    t_med = np.clip(dist / 24.0, 0.0, 1.0)[:, :, None]
    t_far = np.clip((dist - 24.0) / 110.0, 0.0, 1.0)[:, :, None]
    filled = nearest * (1.0 - t_med) + soft_med * t_med
    filled = filled * (1.0 - t_far) + soft_far * t_far

    # Soft boundary transition over 8 px so mapped terrain blends cleanly into extrapolated cap
    blend = gaussian_filter(mask.astype(np.float32), sigma=4.0, mode=("nearest", "wrap"))[:, :, None]
    out = arr * (1.0 - blend) + filled * blend
    img = smooth_seam_rgb(Image.fromarray(np.clip(np.rint(out), 0, 255).astype(np.uint8), mode="RGB"))

    for width in (2048, 1024):
        save_webp(resize_eq(img, width), OUT / f"pluto-{width}.webp", quality=82)
    manifest["pluto"] = {"sizes": [1024, 2048], "ext": "webp", "color": True}
    save_manifest(manifest)
    print("[OK] pluto: sizes=[1024, 2048] (New Horizons PIA11707, unmapped south pole extrapolated)", flush=True)


def process_titan(manifest: dict[str, dict[str, object]]) -> None:
    p = ensure_raw("PIA22770-SaturnMoon-Titan-Surface-20181206.jpg")
    with Image.open(p) as im:
        gray = im.convert("L")
    # Apply authentic Cassini golden-ochre haze/surface color ramp to NASA/JPL Cassini global albedo map
    g = np.asarray(resize_eq(gray, 2048), dtype=np.float32) / 255.0
    # Dark hydrocarbon dune seas -> warm dark umber; bright icy/haze plains -> rich golden ochre
    r = np.clip(0.28 + 0.66 * np.power(g, 0.85), 0.0, 1.0)
    gr = np.clip(0.19 + 0.54 * np.power(g, 0.92), 0.0, 1.0)
    b = np.clip(0.08 + 0.28 * np.power(g, 1.15), 0.0, 1.0)
    rgb = np.stack([r, gr, b], axis=-1)
    img = Image.fromarray(np.rint(rgb * 255.0).astype(np.uint8), mode="RGB")
    img = smooth_seam_rgb(img)
    for w in (2048, 1024):
        save_webp(resize_eq(img, w), OUT / f"titan-{w}.webp", quality=82)
    manifest["titan"] = {"sizes": [1024, 2048], "ext": "webp", "color": True}
    save_manifest(manifest)
    print("[OK] titan: sizes=[1024, 2048] (from NASA/JPL PIA22770 with natural golden haze tint)", flush=True)


def process_saturn_ring(manifest: dict[str, dict[str, object]]) -> None:
    p = ensure_raw("8k_saturn_ring_alpha.png")
    with Image.open(p) as im:
        rgba = np.asarray(im.convert("RGBA"), dtype=np.float32)
    # Crop exact physical span: x=456 (inner C ring, 74,500 km) .. x=7704 (outer A ring, 136,800 km)
    # Average middle rows to suppress any vertical noise, then resample cleanly to 2048x8
    band = rgba[100:400, 456:7704, :].mean(axis=0, keepdims=True)  # (1, 7248, 4)
    # Clean bluish dark artefact in nearly-transparent gaps and gently brighten ring ice albedo
    alpha = band[:, :, 3:4] / 255.0
    rgb = band[:, :, :3]
    # Lift ring brightness slightly to realistic sunlit water-ice cream/gold while preserving subtle band hue
    rgb = np.clip(rgb * 1.48, 0, 255)
    # Neutralize low-alpha gap color so bilinear filtering near Cassini/Encke stays warm, not purple
    neutral = np.array([[[155.0, 145.0, 132.0]]], dtype=np.float32)
    weight = np.clip((alpha - 0.08) / 0.25, 0.0, 1.0)
    rgb = rgb * weight + neutral * (1.0 - weight)
    # Crisp up Cassini division (u ~ 0.691..0.765) and Encke gap (u ~ 0.9485) opacity floor slightly
    cleaned = np.concatenate([rgb, np.clip(alpha * 255.0, 0, 255)], axis=-1)
    strip_1d = Image.fromarray(np.rint(cleaned).astype(np.uint8), mode="RGBA")
    strip_2048 = strip_1d.resize((2048, 1), Image.Resampling.LANCZOS)
    # Replicate to 2048x8
    arr_8 = np.repeat(np.asarray(strip_2048), 8, axis=0)
    out_img = Image.fromarray(arr_8, mode="RGBA")
    save_webp(out_img, OUT / "saturn-ring-2048.webp", lossless=True)
    manifest["saturn-ring"] = {"sizes": [2048], "ext": "webp", "color": True}
    save_manifest(manifest)
    print("[OK] saturn-ring: 2048x8 lossless RGBA WebP (74,500..136,800 km)", flush=True)


def linear_to_srgb(x: np.ndarray) -> np.ndarray:
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-12), 1.0 / 2.4) - 0.055)


def process_sky(manifest: dict[str, dict[str, object]]) -> None:
    p = ensure_raw("milkyway_2020_4k.exr")
    exr = OpenEXR.File(str(p))
    lin = np.nan_to_num(exr.channels()["RGB"].pixels.astype(np.float32), nan=0.0, posinf=2.0, neginf=0.0)
    # Soft tone-map: subtract subtle dark-sky floor so empty sky stays dark, gentle shoulder preserves Milky Way core
    lin = np.maximum(0.0, lin - 0.0018)
    exposed = lin * 2.2
    mapped = exposed / (1.0 + 0.55 * exposed)
    srgb = linear_to_srgb(mapped)
    # Add tiny deterministic triangular dither (+-0.5 LSB) to prevent 8-bit banding in dark gradients
    rng = np.random.default_rng(42)
    dither = (rng.random(srgb.shape, dtype=np.float32) - rng.random(srgb.shape, dtype=np.float32)) * (0.6 / 255.0)
    u8 = np.clip(np.rint((srgb + dither) * 255.0), 0, 255).astype(np.uint8)
    img = Image.fromarray(u8, mode="RGB")
    save_webp(img, OUT / "sky-4096.webp", quality=86)
    save_webp(resize_eq(img, 2048), OUT / "sky-2048.webp", quality=86)
    manifest["sky"] = {"sizes": [2048, 4096], "ext": "webp", "color": True}
    save_manifest(manifest)
    print("[OK] sky: sizes=[2048, 4096] (NASA SVS 4851 milkyway_2020_4k.exr soft sRGB)", flush=True)


def build_contact_sheet(manifest: dict[str, dict[str, object]]) -> None:
    names = sorted(manifest.keys())
    cols = 4
    tw, th = 512, 256
    rows = math.ceil(len(names) / cols)
    sheet = Image.new("RGB", (cols * tw, rows * th), (18, 18, 22))
    draw = ImageDraw.Draw(sheet)
    for idx, name in enumerate(names):
        entry = manifest[name]
        w = max(entry["sizes"])
        fp = OUT / f"{name}-{w}.{entry['ext']}"
        with Image.open(fp) as im:
            tile = im.convert("RGB").resize((tw, th), Image.Resampling.LANCZOS)
        r, c = divmod(idx, cols)
        x0, y0 = c * tw, r * th
        sheet.paste(tile, (x0, y0))
        draw.rectangle([x0, y0, x0 + 230, y0 + 22], fill=(0, 0, 0))
        draw.text((x0 + 6, y0 + 5), f"{name} ({w}px)", fill=(255, 255, 255))
    sheet.save(RAW / "contact_sheet.jpg", quality=88)
    print(f"[OK] Contact sheet written to {RAW / 'contact_sheet.jpg'}", flush=True)


def main() -> None:
    manifest: dict[str, dict[str, object]] = {}
    if (OUT / "manifest.json").exists():
        try:
            manifest = json.loads((OUT / "manifest.json").read_text(encoding="utf-8"))
        except Exception:
            manifest = {}

    # 1. Core planets + Moon + Sky first (unblocks planets & sky agents quickly)
    process_sky(manifest)
    process_simple_color("earth-day", "world.topo.bathy.200407.3x5400x2700.jpg", [1024, 4096], manifest, quality=82)
    process_earth_night(manifest)
    process_earth_clouds(manifest)
    process_earth_water(manifest)
    process_earth_normal(manifest)
    process_simple_color("moon", "lroc_color_poles_8k.tif", [1024, 4096], manifest, quality=82)
    process_moon_normal(manifest)
    process_simple_color("mars", "8k_mars.jpg", [1024, 4096], manifest, quality=82)
    process_mars_normal(manifest)
    process_simple_color("mercury", "8k_mercury.jpg", [1024, 4096], manifest, quality=82)
    process_simple_color("venus-clouds", "4k_venus_atmosphere.jpg", [1024, 4096], manifest, quality=82)
    process_simple_color("venus-surface", "8k_venus_surface.jpg", [1024, 4096], manifest, quality=82)
    process_simple_color("jupiter", "8k_jupiter.jpg", [1024, 4096], manifest, quality=82)
    process_simple_color("saturn", "8k_saturn.jpg", [1024, 4096], manifest, quality=82)
    process_saturn_ring(manifest)
    process_simple_color("uranus", "2k_uranus.jpg", [1024, 2048], manifest, quality=82)
    process_simple_color("neptune", "2k_neptune.jpg", [1024, 2048], manifest, quality=82)

    # 2. Outer moons and Pluto (2048 & 1024)
    process_simple_color("io", "Io_GalileoSSI-Voyager_Global_Mosaic_ClrMerge_1km.tif", [1024, 2048], manifest, quality=82, inpaint=True)
    process_simple_color("europa", "Moon_Europa_color_map.jpg", [1024, 2048], manifest, quality=82)
    process_simple_color("ganymede", "Ganymede_Voyager_GalileoSSI_Global_ClrMosaic_1435m.tif", [1024, 2048], manifest, quality=82, inpaint=True)
    process_simple_color("callisto", "Callisto_map_by_Askaniy.png", [1024, 2048], manifest, quality=82)
    process_titan(manifest)
    process_pluto(manifest)

    build_contact_sheet(manifest)

    total_bytes = sum(f.stat().st_size for f in OUT.iterdir() if f.is_file())
    set_1024_bytes = sum(f.stat().st_size for f in OUT.glob("*-1024.webp"))
    print(f"Total public/textures: {total_bytes / 1e6:.2f} MB (limit 22 MB)")
    print(f"1024 set:              {set_1024_bytes / 1e6:.2f} MB (limit 3 MB)")


if __name__ == "__main__":
    main()
