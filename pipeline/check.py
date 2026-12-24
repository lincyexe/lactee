#!/usr/bin/env -S uv run
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow"]
# ///
"""Verify all Lactée data deliverables: stars, textures, and planetary orbits."""

from __future__ import annotations

import json
import math
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "public" / "data"
TEX_DIR = ROOT / "public" / "textures"

REQUIRED_TEXTURES = {
    "mercury", "venus-clouds", "venus-surface",
    "earth-day", "earth-night", "earth-clouds", "earth-water", "earth-normal",
    "moon", "moon-normal",
    "mars", "mars-normal",
    "jupiter", "saturn", "saturn-ring", "uranus", "neptune",
    "io", "europa", "ganymede", "callisto", "titan", "pluto",
    "sky",
}

# Reference heliocentric J2000 ecliptic vectors [x, y, z] in AU from NASA JPL Horizons API (CENTER=500@10, ICRF/ECLIPTIC)
HORIZONS_REF = {
    "2000-01-01T12:00:00Z": {
        "mercury": [-0.130097, -0.447292, -0.024600],
        "venus": [-0.718332, -0.032668, 0.041034],
        "earth": [-0.177201, 0.967241, -0.000004],
        "mars": [1.390726, -0.013395, -0.034461],
        "jupiter": [4.001247, 2.938603, -0.101781],
        "saturn": [6.406410, 6.570040, -0.369103],
        "uranus": [14.431919, -13.734329, -0.238122],
        "neptune": [16.812041, -24.991807, 0.127164],
    },
    "2026-06-21T00:00:00Z": {
        "mercury": [-0.301029, -0.336795, 0.000109],
        "venus": [-0.705895, -0.140826, 0.038800],
        "earth": [-0.012478, -1.016131, 0.000051],
        "mars": [1.241483, 0.711820, -0.015548],
        "jupiter": [-2.867120, 4.424784, 0.045781],
        "saturn": [9.380424, 1.206325, -0.394412],
        "uranus": [9.288816, 17.099457, -0.056925],
        "neptune": [29.853283, 1.058478, -0.709815],
    },
    "1969-07-20T00:00:00Z": {
        "mercury": [-0.077867, 0.301894, 0.031819],
        "venus": [0.724962, 0.021614, -0.041566],
        "earth": [0.469745, -0.901122, -0.000055],
        "mars": [0.204109, -1.423764, -0.034778],
        "jupiter": [-5.357761, -1.008163, 0.124165],
        "saturn": [7.818414, 4.940174, -0.397157],
        "uranus": [-18.264798, -1.256903, 0.232362],
        "neptune": [-16.001301, -25.742840, 0.898611],
    },
}


def check_stars() -> None:
    meta = json.loads((DATA_DIR / "stars.json").read_text(encoding="utf-8"))
    n = meta["count"]
    assert 55_000 <= n <= 65_000, f"Unexpected star count: {n}"
    raw = np.fromfile(DATA_DIR / "stars.bin", dtype="<f4")
    assert raw.size == 5 * n, f"stars.bin size mismatch: {raw.size} != {5 * n}"
    assert np.all(np.isfinite(raw)), "stars.bin contains NaN or Inf"

    x, y, z, absmag, teff = raw.reshape(5, n)
    assert float(teff.min()) >= 2400.0 and float(teff.max()) <= 30000.0, f"teff out of range: {teff.min()}..{teff.max()}"

    # Check apparent magnitude sort order (first 1000 stars monotonic non-decreasing within float32 tolerance)
    dist_pc = np.sqrt(x * x + y * y + z * z) / 3.26156
    app_mag = absmag + 5.0 * (np.log10(dist_pc) - 1.0)
    assert float(np.min(np.diff(app_mag[:5000]))) > -0.02, "Stars not sorted brightest-first"

    named_by_n = {s["n"]: s for s in meta["named"]}
    checks = {
        # name: (expected_ly, tol_ly, expected_mag, expected_ra_h, expected_dec_deg)
        "Sirius": (8.60, 0.1, -1.44, 6.75, -16.72),
        "Vega": (25.04, 0.2, 0.03, 18.62, 38.78),
        "Betelgeuse": (548.0, 0.5, 0.45, 5.92, 7.41),
        "Rigel": (862.85, 2.0, 0.18, 5.24, -8.20),
        "Proxima Centauri": (4.23, 0.05, 11.01, 14.50, -62.68),
        "Polaris": (432.57, 2.0, 1.97, 2.53, 89.26),
        "Mintaka": (1243.0, 0.5, 2.25, 5.53, -0.30),
        "Alnilam": (1252.0, 0.5, 1.69, 5.60, -1.20),
        "Alnitak": (1262.0, 0.5, 1.74, 5.68, -1.94),
    }
    for name, (exp_ly, tol_ly, exp_mag, exp_ra, exp_dec) in checks.items():
        s = named_by_n[name]
        i = s["i"]
        d = math.sqrt(float(x[i] ** 2 + y[i] ** 2 + z[i] ** 2))
        ra_h = (math.degrees(math.atan2(float(y[i]), float(x[i]))) % 360.0) / 15.0
        dec_d = math.degrees(math.asin(float(z[i]) / d))
        assert abs(d - exp_ly) <= tol_ly, f"{name} dist {d:.2f} != {exp_ly}"
        assert abs(float(app_mag[i]) - exp_mag) <= 0.03, f"{name} mag {app_mag[i]:.2f} != {exp_mag}"
        assert abs(ra_h - exp_ra) <= 0.15, f"{name} RA {ra_h:.2f}h != {exp_ra}h"
        assert abs(dec_d - exp_dec) <= 0.5, f"{name} Dec {dec_d:.2f}° != {exp_dec}°"

    # Constellations
    cons = meta["constellations"]
    assert len(cons) == 88, f"Expected 88 constellations, got {len(cons)}"
    for code, c in cons.items():
        assert c["la"] and c["fr"], f"Missing name in {code}"
        assert len(c["lines"]) >= 1, f"Empty lines in {code}"
        for a, b in c["lines"]:
            assert 0 <= a < n and 0 <= b < n, f"Invalid index in {code}: {a}, {b}"

    ori_stars = {i for seg in cons["Ori"]["lines"] for i in seg}
    for req in ("Betelgeuse", "Rigel", "Bellatrix", "Mintaka", "Alnilam", "Alnitak", "Saiph"):
        assert named_by_n[req]["i"] in ori_stars, f"Orion missing {req}"
    belt_ids = {named_by_n[b]["i"] for b in ("Mintaka", "Alnilam", "Alnitak")}
    belt_segs = [seg for seg in cons["Ori"]["lines"] if seg[0] in belt_ids and seg[1] in belt_ids]
    assert len(belt_segs) >= 2, f"Orion belt incomplete: {belt_segs}"

    # Near stars
    near = meta["near"]
    assert len(near) > 3000, f"Too few near stars: {len(near)}"
    lys = [s["ly"] for s in near]
    assert lys == sorted(lys), "near list is not sorted by ly"
    assert max(lys) <= 110.05, f"near star beyond 110 ly: {max(lys)}"
    assert all(s["l"].strip() for s in near), "Empty label in near list"
    print(f"[PASS] Stars: N={n}, named={len(meta['named'])}, near={len(near)}, constellations=88, Orion & overrides OK")


def check_orbits() -> None:
    script = f"""
    import {{ PLANETS, heliocentric }} from '{(ROOT / 'src' / 'data' / 'orbits.js').as_uri()}';
    const ref = {json.dumps(HORIZONS_REF)};
    const out = {{}};
    for (const [d, planets] of Object.entries(ref)) {{
      out[d] = {{}};
      for (const id of Object.keys(planets)) {{
        if (!PLANETS[id]) throw new Error('Missing planet ' + id);
        out[d][id] = heliocentric(id, new Date(d));
      }}
    }}
    console.log(JSON.stringify(out));
    """
    res = subprocess.run(["node", "--input-type=module", "-e", script], check=True, capture_output=True, text=True)
    computed = json.loads(res.stdout)
    max_err = 0.0
    for d, planets in HORIZONS_REF.items():
        for pid, (hx, hy, hz) in planets.items():
            x, y, z = computed[d][pid]
            dot = (x * hx + y * hy + z * hz) / (math.hypot(x, y, z) * math.hypot(hx, hy, hz))
            err = math.degrees(math.acos(max(-1.0, min(1.0, dot))))
            max_err = max(max_err, err)
            assert err < 0.5, f"Orbit error too high for {pid} on {d}: {err:.4f}°"
    print(f"[PASS] Orbits: 8 planets x 3 dates vs JPL Horizons, max angular error = {max_err:.4f}° (< 0.5°)")


def check_textures() -> None:
    manifest = json.loads((TEX_DIR / "manifest.json").read_text(encoding="utf-8"))
    missing = REQUIRED_TEXTURES - set(manifest.keys())
    assert not missing, f"Missing textures in manifest: {missing}"

    total_bytes = sum(f.stat().st_size for f in TEX_DIR.iterdir() if f.is_file())
    set_1024_bytes = sum(f.stat().st_size for f in TEX_DIR.glob("*-1024.webp"))
    assert total_bytes <= 22_000_000, f"Total textures {total_bytes / 1e6:.2f} MB exceeds 22 MB"
    assert set_1024_bytes <= 3_000_000, f"1024 set {set_1024_bytes / 1e6:.2f} MB exceeds 3 MB"

    for name, entry in sorted(manifest.items()):
        ext = entry["ext"]
        for w in entry["sizes"]:
            fp = TEX_DIR / f"{name}-{w}.{ext}"
            assert fp.exists(), f"Missing file {fp}"
            with Image.open(fp) as im:
                iw, ih = im.size
                if name == "saturn-ring":
                    assert (iw, ih) == (2048, 8), f"saturn-ring wrong size: {iw}x{ih}"
                    assert im.mode == "RGBA", f"saturn-ring not RGBA: {im.mode}"
                    arr = np.asarray(im)
                    a = arr[4, :, 3]
                    # Check Cassini division (~0.69..0.76) and Encke gap (~0.94..0.96) have clear opacity dips
                    assert int(a[1400:1570].min()) < 40, "Cassini division not visible in saturn-ring"
                    assert int(a[1920:1965].min()) < 80, "Encke gap not visible in saturn-ring"
                else:
                    assert iw == w and ih == w // 2, f"{fp.name} wrong aspect/size: {iw}x{ih}"
                    if name.endswith("-normal"):
                        arr = np.asarray(im.convert("RGB"), dtype=np.float32)
                        assert arr[:, :, 2].mean() > 220.0, f"{fp.name} normal blue channel mean too low: {arr[:,:,2].mean():.1f}"
                    elif name == "earth-night" and w == 1024:
                        arr = np.asarray(im.convert("RGB"))
                        black_frac = float((arr.max(axis=-1) <= 3).mean())
                        assert black_frac > 0.70, f"earth-night not dark enough: {black_frac:.2f}"
                    elif name == "earth-water" and w == 1024:
                        arr = np.asarray(im.convert("L"))
                        ocean_frac = float((arr > 200).mean())
                        assert 0.55 < ocean_frac < 0.78, f"earth-water ocean fraction unexpected: {ocean_frac:.2f}"

    print(
        f"[PASS] Textures: {len(manifest)} entries, total={total_bytes / 1e6:.2f} MB (<=22 MB), "
        f"1024 set={set_1024_bytes / 1e6:.2f} MB (<=3 MB)"
    )


def main() -> None:
    check_stars()
    check_orbits()
    check_textures()
    print("ALL CHECKS PASSED.")


if __name__ == "__main__":
    main()
