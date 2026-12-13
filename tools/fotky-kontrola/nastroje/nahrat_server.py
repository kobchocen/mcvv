#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Lokální server pro tlačítko „Nahrát schválené do DB (lokál)“ v přehledu prehled-v2 (file://).

- poslouchá jen na 127.0.0.1 (výchozí port 8765);
- CORS jen pro origin „null“ (stránka otevřená přes file://);
- POST /nahrat  tělo = export oprav (formát mcvv-2026-review-v1, stejný jako „Uložit zálohu (JSON)“),
  volitelně navíc klíč "blok" (podium-N | kat:<kategorie> | vse | bez-stitku; výchozí vse);
  uloží zálohu do <web>/opravy/opravy-<čas>.json, spustí
  import_blok.py --env local --blok <blok> --opravy <záloha> --apply
  a vrátí JSON souhrn (nahráno / přeskočeno a proč). stav_nahrani.js obnoví import_blok.py z DB.
- GET /stav     aktuální stav nahrání (obsah stav_nahrani.js) – přehled ho načte bez reloadu;
- GET /ping     kontrola, že server běží.
- POUZE env local. STG/PROD přes tento server NIKDY (jen ručně s Pavlovým OK).
- souběžné běhy: zámek (threading.Lock + souborový flock) → 409.
"""
from __future__ import annotations
import argparse, datetime as dt, fcntl, json, os, re, subprocess, sys, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

WEB = Path(os.path.expanduser("~/Pictures/MCVV/2026-web"))
HERE = Path(__file__).resolve().parent
MAX_BODY = 60 * 1024 * 1024
RUN_LOCK = threading.Lock()
BLOK_RE = re.compile(r"(vse|bez-stitku|podium-(\d{1,2})|kat:(.{1,200}))", re.S)
FIXNI_BLOKY = {"vse": "vse", "bez-stitku": "bez-stitku"}


def blok_pro_import(blok: str):
    """Z ověřeného bloku složí argument příkazové řádky a případně kategorii.

    Do argv nejde přímo text z požadavku: pevné bloky se berou z whitelistu, číslo podia
    se převede na int a název kategorie jde jen proměnnou prostředí MCVV_BLOK_KATEGORIE
    (import_blok.py ji čte při --blok kat:). Vrací (argument, kategorie | None) nebo None.
    """
    m = BLOK_RE.fullmatch(blok)
    if not m:
        return None
    if blok in FIXNI_BLOKY:
        return FIXNI_BLOKY[blok], None
    if m.group(2) is not None:
        return "podium-%d" % int(m.group(2)), None
    kategorie = m.group(3)
    if kategorie is None or not kategorie.strip() or "\x00" in kategorie or "\n" in kategorie:
        return None
    return "kat:", kategorie


def now_stamp():
    return dt.datetime.now().strftime("%Y%m%d-%H%M%S")


def read_status():
    p = WEB / "prehled-v2" / "stav_nahrani.js"
    if not p.exists():
        return {"format": "mcvv-2026-stav-nahrani-v1", "fotky": {}}
    t = p.read_text(encoding="utf-8")
    return json.loads(t[t.index("{"): t.rstrip().rstrip(";").rindex("}") + 1])


def parse_report(out: str):
    r = {"v_bloku": None, "k_importu": None, "preskoceno": None, "duvody": [], "zapis": {}, "overeno_v_db": None, "chyby": None}
    m = re.search(r"blok (\S+): v bloku (\d+), k importu (\d+), přeskočeno (\d+)", out)
    if m:
        r["blok"], r["v_bloku"], r["k_importu"], r["preskoceno"] = m.group(1), int(m.group(2)), int(m.group(3)), int(m.group(4))
    for n, why in re.findall(r"^\s*přeskočeno: (\d+)× (.+)$", out, re.M):
        why = why.replace(" (kde_id)", "").replace("není ve stavu připraveno", "není schváleno k nahrání")
        r["duvody"].append({"duvod": why, "pocet": int(n)})
    m = re.search(r"výsledek zápisu: (\{.*?\}) \| ověřeno v DB: (\d+) \| chyby: (\d+)", out)
    if m:
        try:
            r["zapis"] = json.loads(m.group(1).replace("'", '"'))
        except Exception:
            r["zapis"] = {"text": m.group(1)}
        r["overeno_v_db"], r["chyby"] = int(m.group(2)), int(m.group(3))
    r["problemy"] = re.findall(r"^\s*PROBLÉM (.+)$", out, re.M)
    return r


class H(BaseHTTPRequestHandler):
    server_version = "MCVVNahrat/1"

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (dt.datetime.now().strftime("%H:%M:%S"), fmt % args))

    def _cors(self):
        origin = self.headers.get("Origin")
        if origin == "null":
            self.send_header("Access-Control-Allow-Origin", "null")
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")

    def _json(self, code, obj):
        b = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/ping":
            return self._json(200, {"ok": True, "env": "local", "cas": dt.datetime.now().isoformat(timespec="seconds")})
        if path == "/stav":
            try:
                return self._json(200, read_status())
            except Exception as e:
                return self._json(500, {"ok": False, "chyba": "stav_nahrani.js nelze přečíst: %s" % e})
        return self._json(404, {"ok": False, "chyba": "neznámý endpoint"})

    def do_POST(self):
        path = self.path.split("?")[0]
        if path != "/nahrat":
            return self._json(404, {"ok": False, "chyba": "neznámý endpoint"})
        origin = self.headers.get("Origin")
        if origin not in (None, "null"):
            return self._json(403, {"ok": False, "chyba": "nepovolený origin"})
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            n = 0
        if n <= 0 or n > MAX_BODY:
            return self._json(400, {"ok": False, "chyba": "prázdné nebo příliš velké tělo"})
        try:
            body = json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return self._json(400, {"ok": False, "chyba": "tělo není platný JSON"})
        if not isinstance(body, dict) or body.get("format") != "mcvv-2026-review-v1" or not isinstance(body.get("zmeny"), dict):
            return self._json(400, {"ok": False, "chyba": "očekávám export oprav formátu mcvv-2026-review-v1"})
        if body.get("env") not in (None, "local"):
            return self._json(403, {"ok": False, "chyba": "server nahrává jen do lokální DB (env=local)"})
        blok = body.get("blok") or "vse"
        blok_arg = blok_pro_import(blok) if isinstance(blok, str) else None
        if blok_arg is None:
            return self._json(400, {"ok": False, "chyba": "neznámý blok"})
        blok_cli, blok_kategorie = blok_arg

        if not RUN_LOCK.acquire(blocking=False):
            return self._json(409, {"ok": False, "chyba": "Nahrávání už běží, počkej na dokončení."})
        lockf = None
        try:
            lockdir = WEB / "opravy"
            lockdir.mkdir(exist_ok=True)
            lockf = open(lockdir / ".nahrat.lock", "w")
            try:
                fcntl.flock(lockf, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError:
                return self._json(409, {"ok": False, "chyba": "Nahrávání už běží (jiný proces), počkej na dokončení."})
            backup = lockdir / f"opravy-{now_stamp()}.json"
            i = 1
            while backup.exists():
                backup = lockdir / f"opravy-{now_stamp()}-{i}.json"; i += 1
            backup.write_text(json.dumps(body, ensure_ascii=False, indent=1), encoding="utf-8")
            rep_path = lockdir / f".report-{now_stamp()}-{os.getpid()}.json"
            cmd = [sys.executable, str(HERE / "import_blok.py"), "--env", "local", "--web", str(WEB),
                   "--blok", blok_cli, "--opravy", str(backup), "--apply", "--json-report", str(rep_path)]
            env = dict(os.environ)
            env.pop("MCVV_BLOK_KATEGORIE", None)
            if blok_kategorie is not None:
                env["MCVV_BLOK_KATEGORIE"] = blok_kategorie
            try:
                p = subprocess.run(cmd, capture_output=True, text=True, timeout=1800, env=env)
            except subprocess.TimeoutExpired:
                return self._json(504, {"ok": False, "chyba": "import trval déle než 30 minut a byl ukončen", "zaloha": backup.name})
            out = (p.stdout or "") + "\n" + (p.stderr or "")
            rep = parse_report(out)
            if rep_path.exists():
                try:
                    jr = json.loads(rep_path.read_text(encoding="utf-8"))
                    for k in ("v_bloku", "k_importu", "preskoceno", "duvody", "zapis", "overeno_v_db", "chyby"):
                        if k in jr:
                            rep[k] = jr[k]
                except Exception:
                    pass
                try:
                    rep_path.unlink()
                except Exception:
                    pass
            rep.update({"ok": p.returncode == 0, "navratovy_kod": p.returncode, "zaloha": str(backup.relative_to(WEB)),
                        "blok": blok, "env": "local"})
            try:
                rep["stav"] = read_status()
            except Exception:
                rep["stav"] = None
            if p.returncode != 0:
                rep["vystup"] = out[-3000:]
            return self._json(200 if p.returncode == 0 else 500, rep)
        finally:
            if lockf:
                try:
                    fcntl.flock(lockf, fcntl.LOCK_UN); lockf.close()
                except Exception:
                    pass
            RUN_LOCK.release()


def main():
    ap = argparse.ArgumentParser(description="Lokální server pro nahrání schválených fotek do lokální DB.")
    ap.add_argument("--port", type=int, default=8765)
    a = ap.parse_args()
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), H)
    print(f"nahrat_server běží na http://127.0.0.1:{a.port} (jen local), pid {os.getpid()}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
