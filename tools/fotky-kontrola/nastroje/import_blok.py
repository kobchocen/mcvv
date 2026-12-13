#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Blokový import fotek MCVV 2026 do DB (mcvv_fotky + mcvv_bezec_fotka).

Vlastnosti
- idempotentní: klíč je (rok, original_filename = název fotky v 2026-web/final); opakované spuštění
  bloku řádky neduplikuje, jen je srovná (UPDATE) a štítky běžců synchronizuje (přidá/odebere/přeřadí);
- nahrává jen vybraný blok (podium-N | kat:<kategorie> | vse | bez-stitku) a jen fotky ve stavu
  „připraveno k nahrání“ a zařazené (ne vyřazené);
- created = čas pořízení (opravený čas z přehledu) uložený jako UTC (jako Prisma), kde_id a autor z přehledu
  a oprav, mcvv_bezec_fotka.poradi_zleva podle štítků;
- při sestavení balíku se přidá logo MCVV 120 px (nastroje/logo/apply_logo.py);
- po zápisu ověří stav PŘÍMO V DB (řádek, kde_id, autor, created, has_image, sha256 obrázku, rozměry,
  sada štítků včetně pořadí) a teprve podle toho zapíše stav_nahrani.js (zdroj pravdy = DB, ne log);
- --sync-status: jen přečte DB a přepíše stav všech fotek pro dané prostředí (nahráno/čeká);
- bezpečnost: výchozí je --dry-run (nic nezapíše); skutečný zápis jen s --apply; DB jen přes 127.0.0.1
  (u STG přes tunel) a pro --env stg navíc --ano-stg; heslo se nikdy nevypisuje (URL z proměnné prostředí).

Připojení: proměnná MCVV_DB_URL_LOCAL (výchozí z ignorovaného souboru nastroje/db.local.env, viz README) nebo MCVV_DB_URL_STG
(mysql://uzivatel:heslo@127.0.0.1:<port-tunelu>/<db>), případně --db-url.
Závislosti: python3, pillow, cairosvg NEBO předrenderovaná loga (assets/*.png), pymysql.
"""
from __future__ import annotations
import argparse, datetime as dt, hashlib, io, json, os, re, shutil, sys
from pathlib import Path
from urllib.parse import urlparse, unquote
from zoneinfo import ZoneInfo

PRAGUE = ZoneInfo("Europe/Prague")
ROK = 2026
KAT_ORDER = ["žáci", "žákyně", "dorostenci", "dorostenky", "muži nad 70 let", "muži nad 60 let", "ženy nad 60 let",
             "muži nad 50 let", "ženy nad 50 let", "muži nad 40 let", "ženy nad 40 let", "ženy", "muži"]
HERE = Path(__file__).resolve().parent


def die(msg, code=2):
    print("CHYBA:", msg, file=sys.stderr)
    sys.exit(code)


# ------------------------------------------------------------------ vstupy
def load_js_obj(path: Path):
    t = path.read_text(encoding="utf-8")
    return json.loads(t[t.index("{"): t.rstrip().rstrip(";").rindex("}") + 1])


def load_data(web: Path):
    for cand in (web / "prehled-v2" / "data.js", web / "prehled" / "data.js"):
        if cand.exists():
            return load_js_obj(cand), cand
    die("nenalezen data.js (prehled-v2 ani prehled) v " + str(web))


# Lokální (negitovaná) konfigurace: nastroje/db.local.env (MCVV_DB_URL_LOCAL=mysql://…) a nastroje/config.local.json
# (klíč "novi_autori": {id: jméno} – noví fotografové doplňovaní do cis_fotka_autor). Vzory jsou v *.example.
def _local_env():
    out = {}
    p = HERE / "db.local.env"
    if p.exists():
        for line in p.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip().strip("'\"")
    return out


def _local_config():
    p = HERE / "config.local.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


# Výchozí fotograf podle složky:
#   složka VOJTA = autor S (nový v cis_fotka_autor)
#   složka PAVEL = autor T pro EXIF čas do 10:00, autor V od 10:00 (rozhoduje čas z EXIF, p["cas_exif"])
#   ostatní složky = p["autor"] z data.js
NOVY_AUTORI = _local_config().get("novi_autori", {})   # doplní se do cis_fotka_autor (lokál; stejně lze na STG/PROD)


def folder_of(p):
    f = p["soubor"]
    return f.split("__")[0] if "__" in f else f.split("_")[0]


def default_autor(p):
    f = folder_of(p)
    if f == "VOJTA":
        return "S"
    if f == "PAVEL":
        return "T" if (p.get("cas_exif") or "") < "10:00:00" else "V"
    return p["autor"]


def ensure_authors(cur, apply: bool):
    """Doplní nové fotografy do cis_fotka_autor (jen s --apply; jinak jen vypíše)."""
    cur.execute("SELECT id, popis FROM cis_fotka_autor")
    have = {r[0]: r[1] for r in cur.fetchall()}
    for aid, popis in NOVY_AUTORI.items():
        if aid in have:
            if have[aid] != popis:
                print(f"POZOR: cis_fotka_autor {aid} = {have[aid]!r}, očekávám {popis!r}")
            continue
        if apply:
            cur.execute("INSERT INTO cis_fotka_autor (id, popis) VALUES (%s, %s)", (aid, popis))
            print(f"cis_fotka_autor: přidán {aid} = {popis}")
        else:
            print(f"DRY-RUN cis_fotka_autor: chybí {aid} = {popis} (doplní se s --apply)")


def effective_records(data, opravy_path: Path | None):
    """Zrcadlí logiku přehledu v2 (kdeOf/autOf/pripOf/included/activeTags)."""
    zm = {}
    if opravy_path:
        j = json.loads(opravy_path.read_text(encoding="utf-8"))
        if j.get("format") != "mcvv-2026-review-v1":
            die("opravy: očekávám formát mcvv-2026-review-v1 (Stáhnout opravy), je " + str(j.get("format")))
        zm = j.get("zmeny", {})
    ros = {r["c"]: r for r in data["roster"]}
    out = {}
    for p in data["photos"]:
        z = zm.get(p["soubor"])
        podium = p.get("sekce") == "podium" or p.get("podium_blok") is not None
        included = (p["status"] == "vybráno") if not z else bool(z["zahrnout"])
        if z and "kde_id_v2" in z:
            kde = z["kde_id_v2"] or ""
        else:
            kde = "V" if podium else "T"   # výchozí mimo vyhlášení: T (na trati) – stejně jako přehled
        # fotograf: ruční volba z oprav má přednost; jinak výchozí podle složky (viz default_autor)
        autor = (z.get("autor") if z else None) or default_autor(p)
        if z and z.get("pripravenost"):
            prip = z["pripravenost"]
        else:
            prip = "kontrola"   # schválené = jen explicitně schválené v opravách
        if z:
            tags = [{"cislo": t["cislo"], "rid": t.get("id_bezce") or (ros.get(t["cislo"]) or {}).get("r"),
                     "poradi": t.get("poradi_zleva")} for t in z["stitky"]]
        else:
            tags = [{"cislo": t["cislo"], "rid": t.get("rid"), "poradi": t.get("poradi_zleva")}
                    for t in p["stitky"] if not t.get("smazano")]
        tags.sort(key=lambda t: (t["poradi"] is None, t["poradi"] or 0, t["cislo"]))
        out[p["soubor"]] = {"soubor": p["soubor"], "orig_nazev": p["orig_nazev"], "created": p["cas_opraveny"],
                            "kde": kde, "kde_navrh": "" if podium else (p.get("kde_id") or ""), "autor": autor,
                            "prip": prip, "included": included, "podium_blok": p.get("podium_blok") if podium else None,
                            "podium": podium, "tags": tags, "kategorie": sorted({(ros.get(t["cislo"]) or {}).get("k") for t in tags} - {None}),
                            "orez": norm_crop(z.get("orez") if z else None)}
    return out


def in_block(r, blok: str):
    if not r["included"]:
        return False
    if blok == "vse":
        return True
    m = re.fullmatch(r"podium-(\d+)", blok)
    if m:
        return r["podium"] and r["podium_blok"] == int(m.group(1))
    if blok.startswith("kat:"):
        return (not r["podium"]) and blok[4:] in r["kategorie"]
    if blok == "bez-stitku":
        return (not r["podium"]) and not r["tags"]
    die("neznámý blok: " + blok + " (podium-N | kat:<kategorie> | vse | bez-stitku)")


def records_from_block_json(path: Path):
    j = json.loads(path.read_text(encoding="utf-8"))
    if j.get("format") != "mcvv-2026-blok-v1":
        die("blok-json: očekávám formát mcvv-2026-blok-v1")
    recs = []
    for f in j["fotky"]:
        recs.append({"soubor": f["soubor"], "orig_nazev": f["orig_nazev"], "created": f["created"],
                     "kde": f.get("kde_id") or "", "kde_navrh": f.get("kde_navrh") or "", "autor": f["autor"],
                     "prip": f.get("pripravenost", "kontrola"), "included": True, "podium_blok": f.get("podium_blok"),
                     "podium": f.get("podium_blok") is not None,
                     "tags": [{"cislo": t["cislo"], "rid": t.get("id_bezce"), "poradi": t.get("poradi_zleva")} for t in f["stitky"]],
                     "kategorie": [], "orez": norm_crop(f.get("orez"))})
    return j["blok"]["id"], recs


# ------------------------------------------------------------------ ruční ořez
ORIG_DIR = Path(os.path.expanduser("~/Pictures/MCVV/2026"))   # originály – JEN ČTENÍ


def norm_crop(v):
    """None = automatický ořez (beze změny, soubor final/); 'full' = celá fotka; dict {x,y,w,h} relativně k orientovanému originálu."""
    if v in (None, "", "auto"):
        return None
    if v == "full":
        return "full"
    if isinstance(v, dict) and all(k in v for k in ("x", "y", "w", "h")):
        try:
            c = {k: float(v[k]) for k in ("x", "y", "w", "h")}
        except (TypeError, ValueError):
            return {"chyba": "neplatný ořez"}
        if c["w"] <= 0 or c["h"] <= 0 or c["x"] < -1e-6 or c["y"] < -1e-6 or c["x"] + c["w"] > 1 + 1e-3 or c["y"] + c["h"] > 1 + 1e-3:
            return {"chyba": f"ořez mimo originál {c}"}
        return c
    return {"chyba": f"neznámý ořez {v!r}"}


def load_orezy(web: Path):
    p = web / "prehled-v2" / "orezy.js"
    if not p.exists():
        die("chybí prehled-v2/orezy.js (automatické ořezy a cesty k originálům)")
    return load_js_obj(p)["orezy"]


def render_manual_crops(web: Path, recs, outdir: Path, orig_dir: Path = ORIG_DIR):
    """Pro fotky s ručním ořezem vyrenderuje 800 px (delší strana) z ORIGINÁLU stejným zpracováním jako pipeline
    (nastroje/render_crop = poc.swift „render“). Vrací {soubor: cesta}. Originály se jen čtou."""
    todo = [r for r in recs if r.get("orez") is not None]
    if not todo:
        return {}
    orezy = load_orezy(web)
    dec = []
    for r in todo:
        o = orezy.get(r["soubor"])
        if not o:
            die(f"{r['soubor']}: není v orezy.js")
        src = orig_dir / o["o"]
        if not src.exists():
            die(f"{r['soubor']}: originál nenalezen {src}")
        c = r["orez"]
        crop = None if c == "full" else [c["x"], c["y"], c["w"], c["h"]]
        dec.append({"author": o["o"].split("/")[0], "file": o["o"].split("/", 1)[1], "out": r["soubor"], "crop": crop, "ev": o.get("ev", 0)})
    outdir.mkdir(parents=True, exist_ok=True)
    dj = outdir / "_decisions.json"
    dj.write_text(json.dumps(dec, ensure_ascii=False), encoding="utf-8")
    import subprocess
    exe = HERE / "render_crop"
    pr = subprocess.run([str(exe), str(dj), str(orig_dir), str(outdir), "800"], capture_output=True, text=True)
    if pr.returncode != 0:
        die("render_crop selhal: " + (pr.stderr or "")[-500:])
    res = {}
    for r in todo:
        f = outdir / r["soubor"]
        if not f.exists():
            die(f"{r['soubor']}: ruční ořez se nepodařilo vyrenderovat z originálu")
        res[r["soubor"]] = f
    return res


# ------------------------------------------------------------------ DB
def db_connect(env, url):
    try:
        import pymysql
    except ImportError:
        die("chybí pymysql (pip install pymysql)")
    url = url or os.environ.get("MCVV_DB_URL_" + env.upper()) or (
        _local_env().get("MCVV_DB_URL_LOCAL") if env == "local" else None)
    if not url:
        die("nastav MCVV_DB_URL_" + env.upper() + " (STG přes tunel, host 127.0.0.1; lokál lze i v nastroje/db.local.env) nebo --db-url")
    u = urlparse(url)
    host = u.hostname or ""
    # TLS přes tunel (Azure MySQL): MCVV_DB_TLS_SERVERNAME = skutečný hostname serveru. Host v URL musí být přesně on;
    # překládá se výhradně na 127.0.0.1 (tunel) a certifikát se ověřuje proti tomuto jménu.
    sn = os.environ.get("MCVV_DB_TLS_SERVERNAME")
    if sn:
        if host != sn:
            die("MCVV_DB_TLS_SERVERNAME se musí shodovat s hostem v URL")
        import socket
        _orig_gai = socket.getaddrinfo
        def _gai(h, *a, **k):
            return _orig_gai("127.0.0.1" if h == sn else h, *a, **k)
        socket.getaddrinfo = _gai
    elif host not in ("127.0.0.1", "localhost"):
        die("DB host musí být 127.0.0.1/localhost (u STG tunel); zadáno: " + host)
    sock = os.environ.get("MCVV_DB_SOCKET")
    kw = dict(user=unquote(u.username or ""), password=unquote(u.password or ""), database=(u.path or "/").lstrip("/"),
              charset="utf8mb4", autocommit=False)
    if sock:
        kw["unix_socket"] = sock
    else:
        kw.update(host=host, port=u.port or 3306)
    if sn:
        kw.update(ssl_ca="/etc/ssl/cert.pem", ssl_verify_cert=True, ssl_verify_identity=True)
    conn = pymysql.connect(**kw)
    print(f"DB: env={env} host={host} port={u.port or 3306} db={kw['database']} user={kw['user']}", file=sys.stderr)
    return conn


def utc_naive(iso):
    d = dt.datetime.fromisoformat(iso)
    if d.tzinfo is None:
        d = d.replace(tzinfo=PRAGUE)
    return d.astimezone(dt.timezone.utc).replace(tzinfo=None)


# ------------------------------------------------------------------ logo / balík
def load_logo_module(logo_dir: Path):
    import importlib.util
    spec = importlib.util.spec_from_file_location("apply_logo", logo_dir / "apply_logo.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def build_package_file(logo_mod, src: Path, dest: Path, width: int, meta_boxes):
    from PIL import Image
    im = Image.open(src)
    if width > 0:
        im, _info = logo_mod.place_logo(im, meta_boxes or [], frac=None, width=width, variant="logo")
    else:
        im = im.convert("RGB")
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=90, subsampling=0, optimize=True)
    data = buf.getvalue()
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    return data, im.size


# ------------------------------------------------------------------ zápis a ověření
def fetch_row(cur, soubor):
    cur.execute("SELECT id, kde_id, autor, created, has_image, width, height, SHA2(image,256) "
                "FROM mcvv_fotky WHERE rok=%s AND original_filename=%s", (ROK, soubor))
    rows = cur.fetchall()
    if len(rows) > 1:
        raise RuntimeError(f"{soubor}: v DB je {len(rows)} řádků se stejným original_filename – nutno vyřešit ručně")
    return rows[0] if rows else None


def upsert_photo(conn, rec, data, size):
    cur = conn.cursor()
    row = fetch_row(cur, rec["soubor"])
    created = utc_naive(rec["created"])
    sha = hashlib.sha256(data).hexdigest()
    if row is None:
        cur.execute("INSERT INTO mcvv_fotky (rok, kde_id, debug_text, created, original_filename, autor, image, has_image, width, height) "
                    "VALUES (%s,%s,NULL,%s,%s,%s,%s,1,%s,%s)",
                    (ROK, rec["kde"], created, rec["soubor"], rec["autor"], data, size[0], size[1]))
        pid, action = cur.lastrowid, "vloženo"
    else:
        pid = row[0]
        same = (row[1] == rec["kde"] and row[2] == rec["autor"] and row[3] == created and row[4] == 1
                and row[5] == size[0] and row[6] == size[1] and row[7] == sha)
        if same:
            action = "beze změny"
        else:
            cur.execute("UPDATE mcvv_fotky SET kde_id=%s, autor=%s, created=%s, image=%s, has_image=1, width=%s, height=%s WHERE id=%s",
                        (rec["kde"], rec["autor"], created, data, size[0], size[1], pid))
            action = "aktualizováno"
    # štítky: sada = přesně ta z přehledu
    want = {t["rid"]: t["poradi"] for t in rec["tags"]}
    cur.execute("SELECT bezec_id, poradi_zleva FROM mcvv_bezec_fotka WHERE fotka_id=%s", (pid,))
    have = {a: b for a, b in cur.fetchall()}
    for rid in set(have) - set(want):
        cur.execute("DELETE FROM mcvv_bezec_fotka WHERE fotka_id=%s AND bezec_id=%s", (pid, rid))
    for rid, pos in want.items():
        if rid not in have:
            cur.execute("INSERT INTO mcvv_bezec_fotka (fotka_id, bezec_id, poradi_zleva) VALUES (%s,%s,%s)", (pid, rid, pos))
        elif have[rid] != pos:
            cur.execute("UPDATE mcvv_bezec_fotka SET poradi_zleva=%s WHERE fotka_id=%s AND bezec_id=%s", (pos, pid, rid))
    if action == "beze změny" and (set(have) != set(want) or any(have[r] != want[r] for r in want if r in have)):
        action = "štítky srovnány"
    conn.commit()
    return pid, action


def verify_photo(conn, rec, sha, size):
    """Nezávislé čtení z DB – vrací seznam problémů (prázdný = ověřeno)."""
    cur = conn.cursor()
    row = fetch_row(cur, rec["soubor"])
    if row is None:
        return None, ["řádek v DB chybí"]
    pid, kde, autor, created, has_img, w, h, dbsha = row
    pr = []
    if kde != rec["kde"]: pr.append(f"kde_id {kde}≠{rec['kde']}")
    if autor != rec["autor"]: pr.append(f"autor {autor}≠{rec['autor']}")
    if created != utc_naive(rec["created"]): pr.append("created nesedí")
    if has_img != 1: pr.append("has_image≠1")
    if (w, h) != tuple(size): pr.append(f"rozměry {w}x{h}≠{size[0]}x{size[1]}")
    if dbsha != sha: pr.append("sha256 obrázku nesedí")
    cur.execute("SELECT bezec_id, poradi_zleva FROM mcvv_bezec_fotka WHERE fotka_id=%s", (pid,))
    have = {a: b for a, b in cur.fetchall()}
    want = {t["rid"]: t["poradi"] for t in rec["tags"]}
    if have != want: pr.append(f"štítky {sorted(have.items())}≠{sorted(want.items())}")
    return pid, pr


# ------------------------------------------------------------------ stav_nahrani.js
def read_status(path: Path):
    if path.exists():
        try:
            return load_js_obj(path)
        except Exception:
            pass
    return {"format": "mcvv-2026-stav-nahrani-v1", "aktualizovano": None, "zdroj": "", "fotky": {}}


def write_status(path: Path, st):
    st["format"] = "mcvv-2026-stav-nahrani-v1"
    st["aktualizovano"] = dt.datetime.now(PRAGUE).isoformat(timespec="seconds")
    body = ("// Stav nahrání fotek do DB (lokál / PROD). Generuje import_blok.py po ověření přímo v DB.\n"
            "// Přehled ho načte při otevření; chybějící záznam = „čeká“. Neupravovat ručně.\n"
            "window.MCVV_STAV_NAHRANI=" + json.dumps(st, ensure_ascii=False, indent=0, sort_keys=True) + ";\n")
    tmp = path.with_suffix(".js.tmp")
    tmp.write_text(body, encoding="utf-8")
    os.replace(tmp, path)


def sync_status(conn, env, data, status_path, verified=None, blok=None):
    """Přečte z DB, které fotky z přehledu existují (rok 2026, has_image=1), a přepíše stav pro dané env."""
    cur = conn.cursor()
    cur.execute("SELECT original_filename, id FROM mcvv_fotky WHERE rok=%s AND has_image=1", (ROK,))
    db = {a: b for a, b in cur.fetchall()}
    key = "lokal" if env == "local" else "stg"      # klíče, které čte přehled
    st = read_status(status_path)
    now = dt.datetime.now(PRAGUE).isoformat(timespec="seconds")
    n_yes = 0
    for p in data["photos"]:
        f = p["soubor"]
        ent = st["fotky"].setdefault(f, {})
        if f in db:
            old = ent.get(key) or {}
            ent[key] = {"stav": "nahrano", "fotka_id": db[f], "overeno": now,
                        "blok": (blok if verified and f in verified else old.get("blok"))}
            n_yes += 1
        else:
            ent.pop(key, None)
        if not ent:
            del st["fotky"][f]
    st["zdroj"] = f"import_blok.py, ověřeno v DB ({env}), {now}"
    write_status(status_path, st)
    return n_yes


# ------------------------------------------------------------------ main
REPORT = {}


def _write_report():
    path = os.environ.get("MCVV_JSON_REPORT")
    if path:
        try:
            Path(path).write_text(json.dumps(REPORT, ensure_ascii=False, indent=1), encoding="utf-8")
        except Exception:
            pass


def main():
    ap = argparse.ArgumentParser(description="Blokový import fotek MCVV 2026 do DB (idempotentní).",
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--env", choices=("local", "stg"), required=True)
    ap.add_argument("--web", default=os.path.expanduser("~/Pictures/MCVV/2026-web"), help="složka 2026-web")
    ap.add_argument("--blok", help="podium-N | kat:<kategorie> | vse | bez-stitku")
    ap.add_argument("--opravy", help="JSON ze „Stáhnout opravy“ (mcvv-2026-review-v1)")
    ap.add_argument("--blok-json", help="JSON exportu bloku z přehledu (mcvv-2026-blok-v1); místo --blok/--opravy")
    ap.add_argument("--kde-z-navrhu", action="store_true", help="prázdné místo doplnit odhadem z přehledu (jinak se fotka přeskočí)")
    ap.add_argument("--logo-sirka", type=int, default=120, help="šířka loga v px (0 = bez loga); manuál min. 120")
    ap.add_argument("--meta", help="JSON s bbox osob pro umístění loga (volitelné)")
    ap.add_argument("--orig-dir", default=str(ORIG_DIR), help="složka originálů (jen čtení) pro ruční ořezy")
    ap.add_argument("--db-url", help="mysql://… (jinak MCVV_DB_URL_LOCAL / MCVV_DB_URL_STG)")
    ap.add_argument("--apply", action="store_true", help="skutečně zapsat do DB (bez toho jen dry-run)")
    ap.add_argument("--ano-stg", action="store_true", help="povolení zápisu do STG (jen po OK od Pavla)")
    ap.add_argument("--sync-status", action="store_true", help="jen přečíst DB a přepsat stav_nahrani.js pro --env")
    ap.add_argument("--status-file", help="výchozí <web>/prehled-v2/stav_nahrani.js")
    ap.add_argument("--json-report", help="zapsat strojový souhrn (JSON) do souboru")
    ap.add_argument("--kontrola-bezcu", action="store_true",
                    help="jen čtení: vypíše běžce ze štítků bloku, kteří chybí v cis_bezec, a skončí (nic nezapíše; exit 3 = chybí)")
    a = ap.parse_args()
    if a.json_report:
        os.environ["MCVV_JSON_REPORT"] = a.json_report

    web = Path(a.web).expanduser()
    status_path = Path(a.status_file) if a.status_file else web / "prehled-v2" / "stav_nahrani.js"
    if a.env == "stg" and a.apply and not a.ano_stg:
        die("zápis do STG vyžaduje --ano-stg (jen po výslovném OK od Pavla)")
    data, data_path = load_data(web)
    conn = db_connect(a.env, a.db_url)

    if a.sync_status:
        n = sync_status(conn, a.env, data, status_path)
        print(f"stav ({a.env}) přepsán z DB: nahráno {n} z {len(data['photos'])} fotek → {status_path}")
        return 0

    if a.blok_json:
        blok_id, recs = records_from_block_json(Path(a.blok_json))
    else:
        if not a.blok:
            die("zadej --blok nebo --blok-json")
        if a.blok == "kat:":  # název kategorie z MCVV_BLOK_KATEGORIE (nahrat_server.py ho nedává do argv)
            a.blok = "kat:" + os.environ.get("MCVV_BLOK_KATEGORIE", "")
        eff = effective_records(data, Path(a.opravy) if a.opravy else None)
        recs = [r for r in eff.values() if in_block(r, a.blok)]
        blok_id = a.blok
    recs.sort(key=lambda r: (r["created"], r["soubor"]))
    total = len(recs)
    # Kontrola totožnosti běžců ze štítků proti cílové DB (jen čtení):
    #   ID existuje v cis_bezec, jméno v cílové DB = jméno v rosteru 2026 (přehled), rok narození z ID = rok v rosteru.
    # Při jakékoli neshodě se import zastaví (exit 3), i bez --kontrola-bezcu, aby štítek neskončil u jiné osoby.
    def _norm_name(s):
        import unicodedata
        return " ".join(unicodedata.normalize("NFC", s or "").split()).lower()

    cur = conn.cursor()
    cur.execute("SELECT id, jmeno FROM cis_bezec"); bez_db = {x[0]: x[1] for x in cur.fetchall()}
    ros_by_rid = {}
    for x in data["roster"]:
        ros_by_rid.setdefault(x["r"], dict(x))
    # rok narození: data.js ho nemá, doplnit z roster2026.json (výsledky 2026), jinak z prefixu ID
    rok_src = {}
    for cand in (web.parent / "2026-poc" / "_pipeline" / "roster2026.json", web / "roster2026.json"):
        if cand.exists():
            for x in json.loads(cand.read_text(encoding="utf-8")):
                if x.get("rid") and x.get("year"):
                    rok_src[x["rid"]] = str(x["year"])
            break
    for rid, x in ros_by_rid.items():
        x["year"] = rok_src.get(rid) or rid[:4]
    problemy = {}
    bez_rid = set()
    for r in recs:
        if not r["included"]:
            continue
        for tg in r["tags"]:
            rid = tg.get("rid")
            if not rid:
                bez_rid.add(tg["cislo"]); continue
            duvody = []
            ros = ros_by_rid.get(rid)
            if rid not in bez_db:
                duvody.append("ID není v cis_bezec cílové DB")
            if ros is None:
                duvody.append("ID není v rosteru 2026 přehledu")
            else:
                if rid in bez_db and _norm_name(bez_db[rid]) != _norm_name(ros.get("n")):
                    duvody.append(f"jméno: cílová DB „{bez_db[rid]}“ ≠ přehled „{ros.get('n')}“")
                rok_id = rid[:4]
                rok_ros = str(ros.get("year") or "")
                if rok_ros and rok_id != rok_ros:
                    duvody.append(f"rok narození: ID {rok_id} ≠ roster {rok_ros}")
            if duvody:
                e = problemy.setdefault(rid, {"cislo": tg["cislo"], "fotky": set(), "duvody": duvody})
                e["fotky"].add(r["soubor"])
    bib = {x["r"]: x["c"] for x in data["roster"]}
    if problemy or bez_rid:
        print(f"KONTROLA BĚŽCŮ ({a.env}), blok {blok_id}: NESROVNALOSTI – import se zastavuje")
        for rid, e in sorted(problemy.items(), key=lambda kv: bib.get(kv[0], kv[1]["cislo"])):
            print(f"  č.{bib.get(rid, e['cislo'])}  id {rid}: " + "; ".join(e["duvody"])
                  + f"  (fotek se štítkem: {len(e['fotky'])}: {', '.join(sorted(e['fotky']))})")
        if bez_rid:
            print(f"  štítky bez id běžce (čísla): {sorted(bez_rid)}")
        print("jen čtení: nic nezapsáno")
        return 3
    if a.kontrola_bezcu:
        print(f"kontrola běžců ({a.env}), blok {blok_id}: OK – všichni běžci ze štítků jsou v cis_bezec a sedí jménem i rokem narození")
        print("jen čtení: nic nezapsáno")
        return 0

    skipped = []
    ready = []
    cur = conn.cursor()
    cur.execute("SELECT id FROM cis_fotka_kde"); kde_ok = {x[0] for x in cur.fetchall()}
    ensure_authors(cur, a.apply)   # noví fotografové (z config.local.json); zapíše jen s --apply
    if a.apply:
        conn.commit()
    cur.execute("SELECT id FROM cis_fotka_autor"); aut_ok = {x[0] for x in cur.fetchall()}
    if not a.apply:
        aut_ok |= set(NOVY_AUTORI)   # dry-run: počítat s tím, že se noví fotografové doplní při --apply
    cur.execute("SELECT id FROM cis_bezec"); bez_ok = {x[0] for x in cur.fetchall()}
    for r in recs:
        why = []
        if r["prip"] != "pripraveno": why.append("není ve stavu připraveno")
        if not r["kde"] and a.kde_z_navrhu and r["kde_navrh"]:
            r["kde"] = r["kde_navrh"]
        if not r["kde"]: why.append("chybí místo (kde_id)")
        elif r["kde"] not in kde_ok: why.append(f"kde_id {r['kde']} není v cis_fotka_kde")
        if r["autor"] not in aut_ok: why.append(f"autor {r['autor']} není v cis_fotka_autor")
        miss = [t["cislo"] for t in r["tags"] if not t["rid"] or t["rid"] not in bez_ok]
        if miss: why.append(f"běžec(i) č. {miss} nejsou v cis_bezec")
        if not (web / "final" / r["soubor"]).exists(): why.append("chybí final/" + r["soubor"])
        if isinstance(r.get("orez"), dict) and "chyba" in r["orez"]: why.append(r["orez"]["chyba"])
        (skipped if why else ready).append((r, why))
    print(f"blok {blok_id}: v bloku {total}, k importu {len(ready)}, přeskočeno {len(skipped)}")
    reasons = {}
    for r, why in skipped:
        for w in why: reasons[w] = reasons.get(w, 0) + 1
    for w, n in sorted(reasons.items(), key=lambda x: -x[1]): print(f"  přeskočeno: {n}× {w}")
    # rozklad přeskočených bez překryvu (jedna fotka = jeden hlavní důvod) + strojový report
    hlavni = {"není schváleno k nahrání": 0, "schváleno, ale chybí místo": 0, "jiný důvod": 0}
    for r, why in skipped:
        if r["prip"] != "pripraveno":
            hlavni["není schváleno k nahrání"] += 1
        elif not r["kde"]:
            hlavni["schváleno, ale chybí místo"] += 1
        else:
            hlavni["jiný důvod"] += 1
    REPORT["v_bloku"], REPORT["k_importu"], REPORT["preskoceno"] = total, len(ready), len(skipped)
    REPORT["duvody"] = [{"duvod": k, "pocet": v} for k, v in hlavni.items() if v]
    if skipped:
        print("  přeskočeno (bez překryvu): " + ", ".join(f"{v}× {k}" for k, v in hlavni.items() if v))
    if not a.apply:
        for r, _ in ready[:200]:
            cur = conn.cursor(); row = fetch_row(cur, r["soubor"])
            oz = r.get("orez")
            print(f"  DRY-RUN {r['soubor']}: {'UPDATE' if row else 'INSERT'} kde={r['kde']} autor={r['autor']} štítků={len(r['tags'])}"
                  + ("" if oz is None else (" ořez=celá fotka" if oz == "full" else f" ořez=ruční {oz}")))
        n_or = sum(1 for r, _ in ready if r.get("orez") is not None)
        if n_or: print(f"  z toho s ručním ořezem (vyrobí se z originálu): {n_or}")
        print("DRY-RUN: nic nezapsáno (přidej --apply)")
        return 0

    logo_mod = load_logo_module(HERE / "logo") if a.logo_sirka > 0 else None
    meta = {}
    if a.meta:
        raw = json.loads(Path(a.meta).read_text()); meta = {x["soubor"]: x for x in raw} if isinstance(raw, list) else raw
    pkg = web / "balicky" / a.env / re.sub(r"[^\w.-]", "_", blok_id)
    results, verified, bad = [], set(), []
    import tempfile
    crop_tmp = Path(tempfile.mkdtemp(prefix="mcvv-orez-"))
    manual = render_manual_crops(web, [r for r, _ in ready], crop_tmp, Path(a.orig_dir).expanduser())
    if manual:
        print(f"ruční ořez: {len(manual)} fotek vyrenderováno z originálu (800 px delší strana) → pak logo")
    REPORT["rucni_orez"] = len(manual)
    for r, _ in ready:
        boxes = logo_mod.boxes_from_meta(meta.get(r["soubor"], {})) if (logo_mod and meta) else []
        src = manual.get(r["soubor"]) or (web / "final" / r["soubor"])
        data_b, size = build_package_file(logo_mod, src, pkg / r["soubor"], a.logo_sirka, boxes)
        sha = hashlib.sha256(data_b).hexdigest()
        try:
            pid, action = upsert_photo(conn, r, data_b, size)
        except Exception as e:
            conn.rollback(); bad.append((r["soubor"], "zápis: " + str(e))); continue
        pid2, problems = verify_photo(conn, r, sha, size)
        if problems:
            bad.append((r["soubor"], "; ".join(problems)))
        else:
            verified.add(r["soubor"])
        results.append((r["soubor"], pid, action))
    acts = {}
    for _, _, ac in results: acts[ac] = acts.get(ac, 0) + 1
    REPORT["zapis"] = acts
    REPORT["overeno_v_db"] = len(verified)
    REPORT["chyby"] = len(bad)
    print("výsledek zápisu:", acts, "| ověřeno v DB:", len(verified), "| chyby:", len(bad))
    for f, why in bad: print("  PROBLÉM", f, why)
    # počet řádků bloku v DB
    cur = conn.cursor()
    if ready:
        fmt = ",".join(["%s"] * len(ready))
        cur.execute(f"SELECT COUNT(*), COUNT(DISTINCT original_filename) FROM mcvv_fotky WHERE rok=%s AND original_filename IN ({fmt})", [ROK] + [r['soubor'] for r, _ in ready])
        cnt, dist = cur.fetchone()
        print(f"v DB řádků bloku: {cnt} (unikátních souborů {dist}) z {len(ready)} očekávaných")
        if cnt != dist: print("  POZOR: duplicitní řádky!"); bad.append(("*", "duplicity v DB"))
    n = sync_status(conn, a.env, data, status_path, verified=verified, blok=blok_id)
    print(f"stav_nahrani.js ({a.env}) přepsán z DB: nahráno celkem {n} fotek → {status_path}")
    shutil.rmtree(crop_tmp, ignore_errors=True)
    return 1 if bad else 0


if __name__ == "__main__":
    rc = main()
    _write_report()
    sys.exit(rc)
