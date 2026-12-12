# Balíček: přehled v2 + blokový import (MCVV 2026)

Obsah: `prehled-v2/` (nový přehled vedle starého `prehled/`), `nastroje/import_blok.py` (+ `nastroje/logo/` pro logo 120 px),
`testy/` (test přehledu v headless Chrome, ukázkové opravy podia 7). Původní `prehled/` se nemění.

## Nasazení na Mac (po reconnectu) – nic se nepřepisuje
```bash
W=~/Pictures/MCVV/2026-web
cp -R <balicek>/prehled-v2 $W/prehled-v2        # nová složka, prehled/ zůstává
cp -R <balicek>/nastroje  $W/nastroje
cp -c $W/prehled/data.js $W/prehled-v2/data.js   # POZOR: použij data.js z Macu (zdroj pravdy), ne ten z balíčku
ln -s ../prehled/img $W/prehled-v2/img           # sdílí miniatury crop/orig
~/Pictures/MCVV/2026-poc/venv/bin/pip install pymysql
```
Otevři `prehled-v2/index.html`. localStorage (`mcvv2026-review-v1`) je stejný jako ve starém přehledu – tvoje rozdělaná práce se načte
(file:// má ale jiný origin podle cesty; pokud se neobjeví, ve starém přehledu dej „Stáhnout opravy“ a v novém „Načíst opravy“ – formát v1 se čte).
Nová pole (místo, fotograf, připravenost) se ukládají do téhož klíče a do exportu přibývají pole `kde_id_v2`, `autor`, `pripravenost`.

## Import bloku (výchozí = dry-run, nic nezapíše)
```bash
PY=~/Pictures/MCVV/2026-poc/venv/bin/python3
export MCVV_DB_URL_LOCAL='mysql://<uživatel>:<heslo>@127.0.0.1:3306/<db>'      # DEV Docker (OrbStack); lze i v nastroje/db.local.env
$PY $W/nastroje/import_blok.py --env local --web $W --blok podium-7 --opravy ~/Downloads/mcvv2026-opravy-….json            # dry-run
$PY $W/nastroje/import_blok.py --env local --web $W --blok podium-7 --opravy ~/Downloads/mcvv2026-opravy-….json --apply    # zápis
$PY $W/nastroje/import_blok.py --env local --web $W --sync-status                                                          # jen přečíst DB → stav
```
Bloky: `podium-1..14`, `kat:<kategorie>`, `vse`, `bez-stitku`. Alternativně `--blok-json <export bloku z přehledu>`.
Naimportují se jen fotky „připraveno k nahrání“, zařazené, s vyplněným místem (`--kde-z-navrhu` doplní prázdné z odhadu), existujícím
autorem a běžci (cis_fotka_kde / cis_fotka_autor / cis_bezec). Po zápisu se každá fotka ověří v DB a přepíše se `prehled-v2/stav_nahrani.js`
(klíče `lokal`/`stg`); přehled ho načte při otevření (obnov stránku). Balík s logem 120 px je v `$W/balicky/<env>/<blok>/`.

## STG (NESPOUŠTĚT bez OK od Pavla)
1. Spustit cloudflared tunel na Azure MySQL STG (lokální port např. 3307) – běžným postupem.
2. `export MCVV_DB_URL_STG='mysql://<uživatel>:<heslo>@127.0.0.1:3307/<db>'` (z Key Vaultu, nikdy do chatu/logu)
3. Nejdřív dry-run: `… import_blok.py --env stg --web $W --blok podium-7 --opravy … ` a zkontrolovat výpis,
   pak teprve `--apply --ano-stg`. Skript odmítne jiný host než 127.0.0.1.
Pozn.: `created` se ukládá v UTC (jako Prisma). Idempotence je podle (rok, original_filename) – tabulka nemá unikátní klíč, proto skript při >1 řádku skončí chybou.

## Kontrola chybějících běžců před importem (jen čtení) – povinné pro STG
STG (i lokální DEV) může mít starší `cis_bezec` než startovka 2026. Import fotku se štítkem běžce, který v `cis_bezec` chybí,
přeskočí. Proto před každým importem (hlavně STG) spusť kontrolu – nic nezapisuje, jen čte:
```bash
PY=~/Pictures/MCVV/2026-poc/venv/bin/python3
$PY $W/nastroje/import_blok.py --env stg   --web $W --blok vse --kontrola-bezcu   # STG: přes tunel, MCVV_DB_URL_STG
$PY $W/nastroje/import_blok.py --env local --web $W --blok vse --kontrola-bezcu
```
Vypíše chybějící id, číslo, jméno a počet fotek; exit 0 = vše v pořádku, exit 3 = něco chybí. Pak teprve dry-run a `--apply`.
Chybějící běžce doplň jen s OK od Pavla (id + jméno z veřejné startovky 2026, `INSERT IGNORE`, existující se nepřepisují).
Lokálně 9. 12. 2026 doplněno 70 běžců (cis_bezec 2529 → 2599).

## Tlačítko „⬆ Nahrát schválené do DB (lokál)“ (lokální server)
Přehled zůstává otevřený přes **file://** (kvůli rozdělané práci v localStorage). Tlačítko pošle aktuální stav přehledu (úplný export oprav, formát `mcvv-2026-review-v1`)
lokálnímu serveru, který uloží zálohu do `2026-web/opravy/opravy-<čas>.json`, spustí `import_blok.py --env local --blok vse --opravy <záloha> --apply`
a vrátí souhrn. Odznaky „lokál: nahráno“ a počítadlo se aktualizují bez reloadu (stav se čte z DB přes `GET /stav`).
Server obsluhuje **jen lokální DB**. STG/PROD se přes něj nikdy nenahrává (jen ručně s Pavlovým OK).
Nahrají se jen fotky **explicitně schválené** („Schválit k nahrání“) a zařazené; schválená fotka bez místa se přeskočí s důvodem „schváleno, ale chybí místo“
(fotky z vyhlášení mají výchozí místo V).

Spuštění serveru (na pozadí, jen 127.0.0.1:8765):
```bash
cd ~/Pictures/MCVV/2026-web/nastroje
nohup ~/Pictures/MCVV/2026-poc/venv/bin/python3 nahrat_server.py --port 8765 > nahrat_server.log 2>&1 &
echo $! > nahrat_server.pid
curl -s http://127.0.0.1:8765/ping
```
Zastavení (jen vlastní PID):
```bash
kill $(cat ~/Pictures/MCVV/2026-web/nastroje/nahrat_server.pid)
```
Když server neběží, přehled po kliknutí ukáže hlášku s tímto příkazem. Souběžné nahrávání je zamčené (druhý požadavek dostane hlášku „Nahrávání už běží“).
„Uložit zálohu (JSON)“ = dřívější „Stáhnout opravy“ (jen uloží soubor, nic nenahrává).
