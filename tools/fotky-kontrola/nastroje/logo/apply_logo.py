#!/usr/bin/env python3
"""Přidá oficiální znak MCVV nebo avatar V do rohu fotky.

Určeno pro generování importního balíčku (zatím nespouštět na celou sadu).
Pravidla z brandmanuálu MCVV (1. vydání, 15. 11. 2026, str. 6, 7 a 12):
- znak (varianta logo): na obrazovce nejméně 120 px šířky; ochranná zóna = výška písmene M
  (u znaku je to výška kresby)
- pod 120 px se má použít avatar V (varianta avatar)
- u avataru manuál nestanoví minimální velikost na fotce (jen favicon nejméně 32 px);
  výchozí průměr 64 px (horní mez doporučeného rozmezí 48–64 px, stejná jako větší favicon)
- na tmavém a fotografickém podkladu: logo/avatar pro tmavý podklad
- na světlém podkladu: logo/avatar pro světlý podklad
- kruhový avatar se ořezává jako kruh (str. 7)
- bez stínu, obrysu, záře a 3D (str. 12)
- řez profilem tratě u znaku zůstává průhledný

Výchozí umístění: vpravo dole. Při kolizi s osobou, obličejem nebo startovním číslem
se zkusí ostatní rohy: vpravo dole → vlevo dole → vpravo nahoře → vlevo nahoře.
"""
from __future__ import annotations
import argparse, json, sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageChops, ImageStat

HERE = Path(__file__).resolve().parent
ASSETS = HERE / "assets"
# oficiální SVG z brand exportu 15. 11. 2026
# logo je i v repu origin/develop: src/assets/print/ a public/images/logo/
# avatar V v repu jako SVG není; PWA ikony public/icons/mcvv-192.png a mcvv-512.png
# jsou tmavá čtvercová varianta téhož znaku V
LOGO_DARK_BG = ASSETS / "mcvv-logo-barevne-na-tmave.svg"     # světlá/oranžová
LOGO_LIGHT_BG = ASSETS / "mcvv-logo-barevne-na-svetle.svg"    # forest/oranžová
AVATAR_DARK_BG = ASSETS / "mcvv-avatar-kruh-svetly.svg"       # světlý kruh na tmavý podklad
AVATAR_LIGHT_BG = ASSETS / "mcvv-avatar-kruh-tmavy.svg"       # tmavý kruh na světlý podklad

# ink bounding box dle brandmanuálu: cap height M = výška kresby
# (clearspace-measure.txt: ink=793x272, x_unit=cap_height=272)
ASPECT = 793 / 272
CORNERS = ("br", "bl", "tr", "tl")
LIGHT_LUMA = 150
DEFAULT_AVATAR_PX = 64  # zvolená velikost, viz docstring
# u avataru manuál zónu zvlášť neurčuje; čtvrtina průměru, nejméně 16 px
AVATAR_ZONE_RATIO = 0.25
AVATAR_ZONE_MIN = 16


def _rasterize(svg: Path, width: int = 1600, circle: bool = False) -> Image.Image:
    import io
    cached = svg.with_suffix(".png")          # předrenderované PNG (bez závislosti na cairosvg)
    if cached.exists():
        png = io.BytesIO()
        _c = Image.open(cached).convert("RGBA")
        _c = _c.resize((width, round(_c.height * width / _c.width)), Image.Resampling.LANCZOS) if _c.width != width else _c
        _c.save(png, "PNG"); png = png.getvalue()
    else:
        import cairosvg
        png = cairosvg.svg2png(url=str(svg), output_width=width)
    im = Image.open(io.BytesIO(png)).convert("RGBA")
    if circle:
        s = min(im.size)
        im = im.resize((s, s), Image.Resampling.LANCZOS) if im.size != (s, s) else im
        # antialiasing: maska ve 2× rozlišení
        big = s * 2
        mask = Image.new("L", (big, big), 0)
        ImageDraw.Draw(mask).ellipse((1, 1, big - 2, big - 2), fill=255)
        mask = mask.resize((s, s), Image.Resampling.LANCZOS)
        im.putalpha(ImageChops.multiply(im.getchannel("A"), mask))
        return im
    a = im.getchannel("A")
    bbox = a.getbbox()
    if bbox:
        im = im.crop(bbox)
    return im


_CACHE: dict[str, Image.Image] = {}


def mark_of(variant: str, kind: str) -> Image.Image:
    key = f"{variant}:{kind}"
    if key not in _CACHE:
        if variant == "avatar":
            path = AVATAR_DARK_BG if kind == "tmavy_podklad" else AVATAR_LIGHT_BG
            _CACHE[key] = _rasterize(path, width=512, circle=True)
        else:
            path = LOGO_DARK_BG if kind == "tmavy_podklad" else LOGO_LIGHT_BG
            _CACHE[key] = _rasterize(path)
    return _CACHE[key]


def luma_of(im: Image.Image, box: tuple[float, float, float, float]) -> float:
    x, y, w, h = box
    x0, y0 = max(0, int(x)), max(0, int(y))
    x1, y1 = min(im.width, int(x + w)), min(im.height, int(y + h))
    if x1 <= x0 or y1 <= y0:
        return 128.0
    crop = im.convert("RGB").crop((x0, y0, x1, y1))
    r, g, b = ImageStat.Stat(crop).mean[:3]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _rect(corner: str, W: int, H: int, lw: int, lh: int, margin: int):
    x = W - margin - lw if corner[1] == "r" else margin
    y = H - margin - lh if corner[0] == "b" else margin
    return x, y


def _overlap(a, b) -> bool:
    ax, ay, aw, ah = a
    bx, by, bw, bh = b
    return not (ax + aw <= bx or bx + bw <= ax or ay + ah <= by or by + bh <= ay)


def _area_overlap(a, b) -> float:
    ax, ay, aw, ah = a
    bx, by, bw, bh = b
    x0, y0 = max(ax, bx), max(ay, by)
    x1, y1 = min(ax + aw, bx + bw), min(ay + ah, by + bh)
    if x1 <= x0 or y1 <= y0:
        return 0.0
    return (x1 - x0) * (y1 - y0)


def place_logo(
    photo: Image.Image,
    boxes: list,
    frac: float | None = 0.16,
    width: int | None = None,
    variant: str = "logo",
    prefer: str = "br",
    force_kind: str | None = None,
) -> tuple[Image.Image, dict]:
    """Vrátí kopii fotky se znakem nebo avatarem a slovník o umístění.

    variant: 'logo' (znak MCVV) nebo 'avatar' (kruhové V).
    width: absolutní šířka/průměr v px; má přednost před frac.
    frac: šířka znaku jako podíl kratší strany (jen varianta logo, když není width).
    boxes: (x, y, w, h) v pixelech výsledné fotky (osoby, obličeje, čísla).
    """
    if variant not in ("logo", "avatar"):
        raise ValueError("variant musí být 'logo' nebo 'avatar'")
    im = photo.convert("RGB")
    W, H = im.size
    short = min(W, H)
    if variant == "avatar":
        side = int(width) if width else DEFAULT_AVATAR_PX
        lw = lh = max(1, side)
        margin = max(AVATAR_ZONE_MIN, int(round(lw * AVATAR_ZONE_RATIO)))
    else:
        if width:
            lw = max(1, int(width))
        else:
            lw = max(1, int(round((frac if frac is not None else 0.16) * short)))
        lh = max(1, int(round(lw / ASPECT)))
        margin = lh  # ochranná zóna = výška M = výška kresby
    if 2 * margin + lw > W or 2 * margin + lh > H:
        margin = max(4, min((W - lw) // 2, (H - lh) // 2))

    def trial(corner: str):
        x, y = _rect(corner, W, H, lw, lh, margin)
        L = luma_of(im, (x, y, lw, lh))
        kind = force_kind or ("svetly_podklad" if L >= LIGHT_LUMA else "tmavy_podklad")
        ink = (x, y, lw, lh)
        hits = [b for b in boxes if _overlap(ink, b)]
        area = sum(_area_overlap(ink, b) for b in hits)
        return dict(corner=corner, x=x, y=y, lw=lw, lh=lh, margin=margin, luma=round(L, 1),
                    kind=kind, hits=len(hits), area=area)

    order = [prefer] + [c for c in CORNERS if c != prefer]
    trials = [trial(c) for c in order]
    chosen = next((t for t in trials if t["hits"] == 0), min(trials, key=lambda t: t["area"]))

    mark = mark_of(variant, chosen["kind"]).resize((lw, lh), Image.Resampling.LANCZOS)
    out = im.convert("RGBA")
    out.alpha_composite(mark, (chosen["x"], chosen["y"]))
    if variant == "avatar":
        vfile = AVATAR_DARK_BG.name if chosen["kind"] == "tmavy_podklad" else AVATAR_LIGHT_BG.name
    else:
        vfile = LOGO_DARK_BG.name if chosen["kind"] == "tmavy_podklad" else LOGO_LIGHT_BG.name
    info = {
        **chosen,
        "variant": variant,
        "frac": frac,
        "width_arg": width,
        "short": short,
        "moved": chosen["corner"] != prefer,
        "under_min_120": variant == "logo" and lw < 120,
        "variant_file": vfile,
        "all_trials": [{k: t[k] for k in ("corner", "luma", "kind", "hits", "area")} for t in trials],
    }
    return out.convert("RGB"), info


def boxes_from_meta(m: dict) -> list:
    acc = []
    for key in ("persons", "faces", "bibs"):
        for b in m.get(key) or []:
            if b and len(b) >= 4 and b[2] > 0 and b[3] > 0:
                acc.append(tuple(map(float, b[:4])))
    return acc


def main(argv=None):
    p = argparse.ArgumentParser(description="Přidá logo nebo avatar MCVV do rohu fotky (importní balíček).")
    p.add_argument("images", nargs="+", help="vstupní JPEG")
    p.add_argument("-o", "--outdir", required=True)
    p.add_argument("--variant", choices=("logo", "avatar"), default="logo",
                   help="logo = znak MCVV, avatar = kruhové V")
    p.add_argument("--width", type=int, default=None,
                   help="šířka znaku / průměr avataru v px (přednost před --frac)")
    p.add_argument("--frac", type=float, default=0.16, help="šířka znaku / kratší strana (jen logo, pokud není --width)")
    p.add_argument("--meta", help="JSON s bbox osob (soubor, persons, faces, bibs)")
    p.add_argument("--quality", type=int, default=90)
    args = p.parse_args(argv)
    outdir = Path(args.outdir)
    outdir.mkdir(parents=True, exist_ok=True)
    meta = {}
    if args.meta:
        raw = json.loads(Path(args.meta).read_text())
        meta = {x["soubor"]: x for x in raw} if isinstance(raw, list) else raw
    report = []
    for src in args.images:
        path = Path(src)
        im = Image.open(path)
        m = meta.get(path.name, {})
        composed, info = place_logo(
            im, boxes_from_meta(m), frac=args.frac, width=args.width, variant=args.variant
        )
        dest = outdir / path.name
        composed.save(dest, "JPEG", quality=args.quality, subsampling=0, optimize=True)
        info["soubor"] = path.name
        info["out"] = str(dest)
        report.append(info)
        print(path.name, info["variant"], info["kind"], info["corner"], "w="+str(info["lw"]),
              "hits="+str(info["hits"]), "moved="+str(info["moved"]), file=sys.stderr)
    json.dump(report, sys.stdout, ensure_ascii=False, indent=1)
    print()


if __name__ == "__main__":
    main()
