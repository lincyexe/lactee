#!/usr/bin/env -S uv run
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy"]
# ///
"""Build public/data/stars.bin and public/data/stars.json from HYG v4.4 and Stellarium modern sky culture."""

from __future__ import annotations

import csv
import gzip
import json
import math
import re
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "raw"
OUT_DIR = ROOT / "public" / "data"

HYG_URL = "https://codeberg.org/astronexus/hyg/media/branch/main/data/hyg/CURRENT/hyg_v44.csv.gz"
STELLARIUM_URL = "https://raw.githubusercontent.com/Stellarium/stellarium/master/skycultures/modern/index.json"
USER_AGENT = "lactee-data-pipeline/1.0"

PC_TO_LY = 3.26156
TARGET_STARS = 60_000
MAX_MAG_REQUIRED = 8.0
MAX_LY_REQUIRED = 110.0  # covers both <=100 ly selection and <=110 ly 'near' list

# Modern distance overrides (light-years) for Orion giants whose Hipparcos parallaxes are outdated:
# Betelgeuse: Joyce et al. 2020 (arXiv:2006.09837)
# Belt stars (Mintaka, Alnilam, Alnitak): Oplistilova et al. 2025 (arXiv:2507.02276)
DISTANCE_OVERRIDES_LY: dict[int, float] = {
    27989: 548.0,   # Betelgeuse
    25930: 1243.0,  # Mintaka
    26311: 1252.0,  # Alnilam
    26727: 1262.0,  # Alnitak
}

# IAU 3-letter code -> (French name, Latin genitive)
CONSTELLATION_META: dict[str, tuple[str, str]] = {
    "And": ("Andromède", "Andromedae"),
    "Ant": ("Machine pneumatique", "Antliae"),
    "Aps": ("Oiseau de paradis", "Apodis"),
    "Aqr": ("Verseau", "Aquarii"),
    "Aql": ("Aigle", "Aquilae"),
    "Ara": ("Autel", "Arae"),
    "Ari": ("Bélier", "Arietis"),
    "Aur": ("Cocher", "Aurigae"),
    "Boo": ("Bouvier", "Boötis"),
    "Cae": ("Burin", "Caeli"),
    "Cam": ("Girafe", "Camelopardalis"),
    "Cnc": ("Cancer", "Cancri"),
    "CVn": ("Chiens de chasse", "Canum Venaticorum"),
    "CMa": ("Grand Chien", "Canis Majoris"),
    "CMi": ("Petit Chien", "Canis Minoris"),
    "Cap": ("Capricorne", "Capricorni"),
    "Car": ("Carène", "Carinae"),
    "Cas": ("Cassiopée", "Cassiopeiae"),
    "Cen": ("Centaure", "Centauri"),
    "Cep": ("Céphée", "Cephei"),
    "Cet": ("Baleine", "Ceti"),
    "Cha": ("Caméléon", "Chamaeleontis"),
    "Cir": ("Compas", "Circini"),
    "Col": ("Colombe", "Columbae"),
    "Com": ("Chevelure de Bérénice", "Comae Berenices"),
    "CrA": ("Couronne australe", "Coronae Australis"),
    "CrB": ("Couronne boréale", "Coronae Borealis"),
    "Crv": ("Corbeau", "Corvi"),
    "Crt": ("Coupe", "Crateris"),
    "Cru": ("Croix du Sud", "Crucis"),
    "Cyg": ("Cygne", "Cygni"),
    "Del": ("Dauphin", "Delphini"),
    "Dor": ("Dorade", "Doradus"),
    "Dra": ("Dragon", "Draconis"),
    "Equ": ("Petit Cheval", "Equulei"),
    "Eri": ("Éridan", "Eridani"),
    "For": ("Fourneau", "Fornacis"),
    "Gem": ("Gémeaux", "Geminorum"),
    "Gru": ("Grue", "Gruis"),
    "Her": ("Hercule", "Herculis"),
    "Hor": ("Horloge", "Horologii"),
    "Hya": ("Hydre", "Hydrae"),
    "Hyi": ("Hydre mâle", "Hydri"),
    "Ind": ("Indien", "Indi"),
    "Lac": ("Lézard", "Lacertae"),
    "Leo": ("Lion", "Leonis"),
    "LMi": ("Petit Lion", "Leonis Minoris"),
    "Lep": ("Lièvre", "Leporis"),
    "Lib": ("Balance", "Librae"),
    "Lup": ("Loup", "Lupi"),
    "Lyn": ("Lynx", "Lyncis"),
    "Lyr": ("Lyre", "Lyrae"),
    "Men": ("Table", "Mensae"),
    "Mic": ("Microscope", "Microscopii"),
    "Mon": ("Licorne", "Monocerotis"),
    "Mus": ("Mouche", "Muscae"),
    "Nor": ("Règle", "Normae"),
    "Oct": ("Octant", "Octantis"),
    "Oph": ("Ophiuchus", "Ophiuchi"),
    "Ori": ("Orion", "Orionis"),
    "Pav": ("Paon", "Pavonis"),
    "Peg": ("Pégase", "Pegasi"),
    "Per": ("Persée", "Persei"),
    "Phe": ("Phénix", "Phoenicis"),
    "Pic": ("Peintre", "Pictoris"),
    "Psc": ("Poissons", "Piscium"),
    "PsA": ("Poisson austral", "Piscis Austrini"),
    "Pup": ("Poupe", "Puppis"),
    "Pyx": ("Boussole", "Pyxidis"),
    "Ret": ("Réticule", "Reticuli"),
    "Sge": ("Flèche", "Sagittae"),
    "Sgr": ("Sagittaire", "Sagittarii"),
    "Sco": ("Scorpion", "Scorpii"),
    "Scl": ("Sculpteur", "Sculptoris"),
    "Sct": ("Écu de Sobieski", "Scuti"),
    "Ser": ("Serpent", "Serpentis"),
    "Sex": ("Sextant", "Sextantis"),
    "Tau": ("Taureau", "Tauri"),
    "Tel": ("Télescope", "Telescopii"),
    "Tri": ("Triangle", "Trianguli"),
    "TrA": ("Triangle austral", "Trianguli Australis"),
    "Tuc": ("Toucan", "Tucanae"),
    "UMa": ("Grande Ourse", "Ursae Majoris"),
    "UMi": ("Petite Ourse", "Ursae Minoris"),
    "Vel": ("Voiles", "Velorum"),
    "Vir": ("Vierge", "Virginis"),
    "Vol": ("Poisson volant", "Volantis"),
    "Vul": ("Petit Renard", "Vulpeculae"),
}

GREEK_NAMES: dict[str, str] = {
    "Alp": "Alpha",
    "Bet": "Beta",
    "Gam": "Gamma",
    "Del": "Delta",
    "Eps": "Epsilon",
    "Zet": "Zeta",
    "Eta": "Eta",
    "The": "Theta",
    "Iot": "Iota",
    "Kap": "Kappa",
    "Lam": "Lambda",
    "Mu": "Mu",
    "Nu": "Nu",
    "Xi": "Xi",
    "Omi": "Omicron",
    "Pi": "Pi",
    "Rho": "Rho",
    "Sig": "Sigma",
    "Tau": "Tau",
    "Ups": "Upsilon",
    "Phi": "Phi",
    "Chi": "Chi",
    "Psi": "Psi",
    "Ome": "Omega",
}

# Approximate main-sequence B-V for spectral classes (class0..class9)
SPECT_BV_ANCHORS: dict[str, tuple[float, float]] = {
    "O": (-0.33, -0.31),
    "B": (-0.30, -0.07),
    "A": (-0.02, 0.27),
    "F": (0.30, 0.56),
    "G": (0.58, 0.78),
    "K": (0.81, 1.35),
    "M": (1.40, 2.00),
    "L": (2.10, 2.40),
    "T": (2.40, 2.50),
    "C": (1.80, 2.50),
    "S": (1.60, 2.00),
    "R": (1.20, 1.80),
    "N": (2.00, 2.60),
    "W": (-0.30, -0.20),
    "D": (0.00, 0.50),
}


def download(url: str, dest: Path) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 1024:
        return dest
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as resp, dest.open("wb") as out:
        out.write(resp.read())
    return dest


def bv_from_spect(spect: str) -> float:
    s = spect.strip().upper()
    if not s:
        return 0.656  # Solar fallback
    m = re.search(r"([OBAFGKMLTCSRNWD])(\d(?:\.\d+)?)?", s)
    if not m:
        return 0.656
    cls = m.group(1)
    sub = float(m.group(2)) if m.group(2) else 5.0
    lo, hi = SPECT_BV_ANCHORS.get(cls, (0.656, 0.656))
    t = max(0.0, min(1.0, sub / 9.0))
    return lo + t * (hi - lo)


def teff_ballesteros(bv: float) -> float:
    # Ballesteros (2012) formula, clamped to [2400, 30000] K
    d1 = 0.92 * bv + 1.7
    d2 = 0.92 * bv + 0.62
    if d1 <= 0.05 or d2 <= 0.05:
        return 30000.0
    t = 4600.0 * (1.0 / d1 + 1.0 / d2)
    return max(2400.0, min(30000.0, t))


def format_bayer(bayer: str) -> str:
    bayer = bayer.strip()
    if not bayer:
        return ""
    m = re.match(r"^([A-Za-z]+)(?:-?(\d+))?$", bayer)
    if not m:
        return bayer
    stem, num = m.group(1), m.group(2)
    greek = GREEK_NAMES.get(stem, stem)
    return f"{greek}{num}" if num else greek


def best_near_label(row: dict[str, str]) -> str:
    con = row["con"].strip()
    gen = CONSTELLATION_META[con][1] if con in CONSTELLATION_META else con

    proper = row["proper"].strip()
    if proper:
        # Expand Gould designations like "82 G. Eri" to "82 Eridani"
        mg = re.match(r"^(\d+)\s+G\.\s+([A-Za-z]+)$", proper)
        if mg and mg.group(2) in CONSTELLATION_META:
            return f"{mg.group(1)} {CONSTELLATION_META[mg.group(2)][1]}"
        return proper

    bayer = row["bayer"].strip()
    flam = row["flam"].strip()
    if bayer and gen:
        return f"{format_bayer(bayer)} {gen}"
    if flam and gen:
        return f"{flam} {gen}"

    gl = row["gl"].strip()
    if gl:
        # Strip component suffix (e.g., "Gl 570A" -> "Gliese 570", "GJ 1061" -> "Gliese 1061")
        mgl = re.match(r"^(?:Gl|GJ)\s+([0-9]+(?:\.[0-9]+)?)", gl)
        if mgl:
            return f"Gliese {mgl.group(1)}"
        return gl

    hd = row["hd"].strip()
    if hd:
        return f"HD {hd}"

    hip = row["hip"].strip()
    if hip:
        return f"HIP {hip}"

    return f"HYG {row['id']}"


def deduplicate_near(near_entries: list[tuple[int, dict[str, str], float, float, float, float, float]]) -> list[tuple[int, dict[str, str], float, float]]:
    """Collapse multi-star systems within 1% distance and 0.1 deg separation, keeping the brightest."""
    # Sort brightest first so the brightest component always becomes the cluster representative
    by_bright = sorted(near_entries, key=lambda item: item[6])
    cos_thresh = math.cos(math.radians(0.1))

    kept: list[tuple[int, dict[str, str], float, float, float, float, float]] = []
    for item in by_bright:
        _, _, ly, ux, uy, uz, _ = item
        merged = False
        for k in kept:
            _, _, kly, kux, kuy, kuz, _ = k
            if abs(ly - kly) / max(ly, kly) <= 0.01:
                dot = ux * kux + uy * kuy + uz * kuz
                if dot >= cos_thresh:
                    merged = True
                    break
        if not merged:
            kept.append(item)

    # Return sorted by distance (ly) ascending
    kept.sort(key=lambda item: item[2])
    return [(idx, row, ly, mag) for idx, row, ly, _, _, _, mag in kept]


def main() -> None:
    hyg_path = download(HYG_URL, RAW_DIR / "hyg_v44.csv.gz")
    stel_path = download(STELLARIUM_URL, RAW_DIR / "stellarium_modern.json")

    with stel_path.open("r", encoding="utf-8") as f:
        stel_data = json.load(f)

    line_hips: set[int] = set()
    for c in stel_data["constellations"]:
        for poly in c.get("lines", []):
            for h in poly:
                if isinstance(h, int):
                    line_hips.add(h)

    valid_rows: list[dict[str, str]] = []
    with gzip.open(hyg_path, "rt", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            if row["proper"] == "Sol" or row["id"] == "0":
                continue
            dist_s = row["dist"].strip()
            mag_s = row["mag"].strip()
            if not dist_s or not mag_s:
                continue
            dist_pc = float(dist_s)
            if dist_pc <= 0.0 or dist_pc >= 99999.0:
                continue
            valid_rows.append(row)

    required: list[dict[str, str]] = []
    optional: list[dict[str, str]] = []
    for row in valid_rows:
        mag = float(row["mag"])
        ly = float(row["dist"]) * PC_TO_LY
        hip = int(row["hip"]) if row["hip"].strip() else None
        is_req = (
            mag <= MAX_MAG_REQUIRED
            or ly <= MAX_LY_REQUIRED
            or (hip is not None and hip in line_hips)
            or bool(row["proper"].strip())
        )
        if is_req:
            required.append(row)
        else:
            optional.append(row)

    optional.sort(key=lambda r: float(r["mag"]))
    remaining = max(0, TARGET_STARS - len(required))
    selected = required + optional[:remaining]
    # Sort brightest first
    selected.sort(key=lambda r: (float(r["mag"]), float(r["dist"])))

    n = len(selected)
    xs = np.empty(n, dtype="<f4")
    ys = np.empty(n, dtype="<f4")
    zs = np.empty(n, dtype="<f4")
    abs_mags = np.empty(n, dtype="<f4")
    teffs = np.empty(n, dtype="<f4")

    hip_to_idx: dict[int, int] = {}
    named_list: list[dict[str, object]] = []
    near_raw: list[tuple[int, dict[str, str], float, float, float, float, float]] = []

    for i, row in enumerate(selected):
        dist_pc = float(row["dist"])
        ly = dist_pc * PC_TO_LY
        x_ly = float(row["x"]) * PC_TO_LY
        y_ly = float(row["y"]) * PC_TO_LY
        z_ly = float(row["z"]) * PC_TO_LY
        mag = float(row["mag"])
        hip_val = int(row["hip"]) if row["hip"].strip() else None

        if hip_val in DISTANCE_OVERRIDES_LY:
            new_ly = DISTANCE_OVERRIDES_LY[hip_val]
            scale = new_ly / (math.sqrt(x_ly * x_ly + y_ly * y_ly + z_ly * z_ly) or 1.0)
            x_ly *= scale
            y_ly *= scale
            z_ly *= scale
            ly = new_ly
            dist_pc = ly / PC_TO_LY
            absmag = mag - 5.0 * (math.log10(dist_pc) - 1.0)
        else:
            absmag = float(row["absmag"]) if row["absmag"].strip() else mag - 5.0 * (math.log10(dist_pc) - 1.0)

        bv = float(row["ci"]) if row["ci"].strip() else bv_from_spect(row["spect"])

        xs[i] = x_ly
        ys[i] = y_ly
        zs[i] = z_ly
        abs_mags[i] = absmag
        teffs[i] = teff_ballesteros(bv)

        if hip_val is not None:
            hip_to_idx[hip_val] = i

        proper = row["proper"].strip()
        if proper:
            named_list.append({
                "i": i,
                "n": proper,
                "c": row["con"].strip(),
                "ly": round(ly, 2),
                "m": round(mag, 2),
                "s": row["spect"].strip(),
            })

        if ly <= MAX_LY_REQUIRED:
            r_norm = math.sqrt(x_ly * x_ly + y_ly * y_ly + z_ly * z_ly) or 1.0
            near_raw.append((i, row, ly, x_ly / r_norm, y_ly / r_norm, z_ly / r_norm, mag))

    near_dedup = deduplicate_near(near_raw)
    near_list = [
        {
            "i": idx,
            "l": best_near_label(row),
            "c": row["con"].strip(),
            "ly": round(ly, 2),
            "m": round(mag, 2),
            "s": row["spect"].strip(),
        }
        for idx, row, ly, mag in near_dedup
    ]

    constellations: dict[str, dict[str, object]] = {}
    for c in sorted(stel_data["constellations"], key=lambda x: x["id"].split()[-1]):
        code = c["id"].split()[-1]
        cn = c.get("common_name", {})
        la = cn.get("native", code)  # also the English name: "in the constellation Libra"
        fr = CONSTELLATION_META[code][0]

        seen_segs: set[tuple[int, int]] = set()
        lines: list[list[int]] = []
        for poly in c.get("lines", []):
            for a, b in zip(poly, poly[1:]):
                if isinstance(a, int) and isinstance(b, int) and a in hip_to_idx and b in hip_to_idx:
                    ia, ib = hip_to_idx[a], hip_to_idx[b]
                    if ia == ib:
                        continue
                    key = (min(ia, ib), max(ia, ib))
                    if key not in seen_segs:
                        seen_segs.add(key)
                        lines.append([ia, ib])

        constellations[code] = {
            "la": la,
            "fr": fr,
            "lines": lines,
        }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bin_path = OUT_DIR / "stars.bin"
    with bin_path.open("wb") as f:
        for arr in (xs, ys, zs, abs_mags, teffs):
            f.write(arr.tobytes())

    json_path = OUT_DIR / "stars.json"
    payload = {
        "count": n,
        "named": named_list,
        "near": near_list,
        "constellations": constellations,
    }
    with json_path.open("w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))

    print(
        f"Wrote {bin_path} ({bin_path.stat().st_size:,} bytes) and {json_path} ({json_path.stat().st_size:,} bytes): "
        f"count={n}, named={len(named_list)}, near={len(near_list)} (from {len(near_raw)}), "
        f"constellations={len(constellations)}, mag_range=[{selected[0]['mag']}, {selected[-1]['mag']}]"
    )


if __name__ == "__main__":
    main()
