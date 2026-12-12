# Kontrola fotek z ročníku (MCVV)

Lokální nástroj, kterým se po závodě zkontrolují fotky z ročníku, opraví štítky (kdo je na fotce), doplní místo a fotograf
a schválené fotky se nahrají do databáze webu (nejdřív lokální DEV, STG a PROD jen ručně). Nástroj **neběží na webu**: je to statická
stránka otevřená ze souboru (`file://`) + dva Python skripty. Poprvé použit pro ročník 2026.

> **Osobní data v gitu nejsou a nesmí být.** Jména běžců, výsledky, štítky, ID z DB, hesla a connection stringy jsou v `.gitignore`.
> V repu je jen kód, tento návod a ukázky s fiktivními daty (`*.example.*`).

## Co je v repu

~~~
tools/fotky-kontrola/
├── README.md
├── .gitignore                  # data, hesla, exporty, fotky
├── prehled-v2/                 # webová aplikace (vanilla JS, bez buildu)
│   ├── index.html, app.js, style.css
│   ├── NAVOD.md                # podrobný provozní návod (import bloku, STG, kontrola běžců, lokální server)
│   └── *.example.js            # ukázky formátu datových souborů s fiktivními daty
└── nastroje/
    ├── import_blok.py          # blokový import do DB (výchozí dry-run), ověření přímo v DB, zápis stav_nahrani.js
    ├── nahrat_server.py        # lokální server (127.0.0.1:8765) pro tlačítko „Nahrát schválené do DB (lokál)“
    ├── build_web.py            # referenční generátor data.js z výstupů analýzy fotek (viz níže)
    ├── render_crop.swift       # ruční/automatické ořezy z originálů (macOS, `swiftc -O render_crop.swift -o render_crop`)
    ├── logo/apply_logo.py      # vložení loga MCVV 120 px do balíčku
    ├── logo/assets/            # oficiální loga (SVG + předrenderovaná PNG)
    ├── db.local.env.example    # vzor lokální konfigurace DB (skutečný soubor je ignorovaný)
    └── config.local.json.example
~~~

## Co se do gitu nedává (a odkud se to bere)

| Soubor (v `prehled-v2/` nebo `nastroje/`) | Obsah | Jak vznikne |
|---|---|---|
| `data.js` | roster, fotky, návrhy štítků (jména běžců) | `nastroje/build_web.py` z výstupů analýzy + startovky |
| `vysledky-<rok>.js` / `.json` | startovní čísla běžců ve výsledcích | dotaz do DB webu (jen čtení), viz níže |
| `ciselniky.js` | místa, fotografové, bloky podia | kopie číselníků z `prisma/seed.ts` repa mcvv |
| `orezy.js` | automatické ořezy | výstup analýzy fotek |
| `prod_ids.js` | název fotky → ID v DB webu | dotaz do DB webu (jen čtení), viz níže |
| `stav_nahrani.js` | co je nahráno v lokálu/STG | generuje `import_blok.py` z DB, ručně neupravovat |
| `nastroje/db.local.env`, `config.local.json` | URL lokální DB, noví fotografové | ručně podle `*.example` |
| `img/`, `source/`, `final/`, `opravy/`, `balicky/` | fotky, zálohy oprav, balíčky | vznikají při práci |

Tvar všech datových souborů ukazují `prehled-v2/*.example.js` (fiktivní data). Po zkopírování a přejmenování (bez `.example`) se dá aplikace
vyzkoušet bez skutečných dat (fotky se nezobrazí, ale vše ostatní funguje).

## Postup pro další ročník

1. **Složka ročníku.** Zkopíruj tuto složku mimo repo, např. `~/Pictures/MCVV/2027-web/` (data se do repa nikdy nevrací). Fotky z ročníku jsou ve vlastní složce, každý fotograf ve své podsložce.
2. **Roky a cesty v kódu.** Projdi výskyty `2026` a `2026-web` / `2026-poc` (`grep -rn 2026 .`) a sjednoť je: `ROK` a `ORIG_DIR` v `import_blok.py`, `WEB` v `nahrat_server.py`,
   klíč localStorage `mcvv2026-review-v1` a řetězce formátů `mcvv-2026-*` (musí být stejné v `app.js`, `import_blok.py` i `nahrat_server.py`), titulek v `index.html`, název `vysledky-2026.js` (včetně `<script>` v `index.html`).
   Pozor: změna klíče localStorage znamená, že se rozdělaná práce z předchozího ročníku ve stejném prohlížeči nenačte.
3. **Analýza fotek** (mimo repo): detekce běžců/startovních čísel, návrhy re-id, zařazení fotek z vyhlášení do bloků podia, ořezy a 800px náhledy. Pro 2026 to byly jednorázové skripty
   v `2026-poc/_pipeline/`; do repa nepatří (modely, osobní data). Nástroj od analýzy potřebuje jen výstupy popsané níže (`manifest_full.json`, `roster<rok>.json`, `podium.json`, `reid_*.json`, `teams_*.json` jako vstupy `build_web.py`).
4. **`data.js`**: `build_web.py` (referenční, upravit cesty, rok a mapu složek fotografů `AL`) z výstupů analýzy vytvoří `data.js` a náhledy `img/crop`, `img/orig`. Tvar výstupu: `data.example.js`.
5. **`ciselniky.js`**: zkopíruj číselníky z `prisma/seed.ts` (tvar: `ciselniky.example.js`). Noví fotografové, kteří ještě nejsou v DB, patří do `nastroje/config.local.json` (klíč `novi_autori`); `import_blok.py --apply` je do `cis_fotka_autor` doplní.
6. **Výsledky** (`vysledky-<rok>.js`): startovní čísla běžců s cílovým časem nebo DNF. Jen čtení z DB webu (u PROD přes tunel, URL v proměnné prostředí, nikdy do gitu):
   `SELECT DISTINCT číslo FROM …` nad `mcvv_time` (cílový čas) a `mcvv_time_dnf`/`mcvv_dnf` (DNF), čísla z `mcvv_prihlaska_radek`; výsledek zapiš do `vysledky-<rok>.json` a `.js` (tvar: `vysledky-2026.example.js`).
   Podle toho se filtruje pohled „podle čísla“ a **našeptávač štítků** (viz níže). Bez souboru se nabízí celý roster.
7. **`orezy.js`**: automatické ořezy z analýzy (tvar: `orezy.example.js`).
8. **`prod_ids.js`**: po nahrání na web (jen čtení): `SELECT id, original_filename FROM mcvv_fotky WHERE rok = <rok>` → objekt název → id (tvar: `prod_ids.example.js`).
9. **Konfigurace DB**: `cp nastroje/db.local.env.example nastroje/db.local.env` a doplň URL lokální DEV databáze (`chmod 600`). STG přes tunel: `MCVV_DB_URL_STG` v terminálu (heslo z Key Vaultu, nikdy do chatu ani souboru v gitu).
10. **Závislosti**: `python3`, `pymysql` (import), `pillow` (loga), volitelně `cairosvg` (jinak se použijí předrenderovaná PNG v `logo/assets`); pro ořezy macOS `swiftc`.
11. **Spuštění**: otevři `prehled-v2/index.html` ze souboru. Pro tlačítko „Nahrát schválené do DB (lokál)“ spusť `python3 nastroje/nahrat_server.py --port 8765` (jen lokální DB). Import a STG postup: `prehled-v2/NAVOD.md`.

## Práce v přehledu

Pohledy: podle sekcí, podle času, podle čísla. U fotky se štítky potvrzují (✓), mění (✎), mažou (✕) nebo přidávají („+ štítek“); fotku lze vyřadit/vrátit,
nastavit místo a fotografa a schválit k nahrání. Stav se průběžně ukládá do localStorage prohlížeče; „Uložit zálohu (JSON)“ stáhne export (formát `mcvv-2026-review-v1`).

### Našeptávač v poli štítku

V poli štítku (✎ úprava i „přidat štítek“, ve všech třech pohledech) se po zadání textu nabídnou běžci **z výsledků ročníku** (stejná množina jako filtr podle čísla).
Hledá se podle příjmení nebo jména (bez diakritiky, na pořadí slov nezáleží) i podle startovního čísla. Řádek ukazuje „číslo Příjmení Jméno (klub, ročník narození)“.
Ovládání: šipky ↑↓ vyberou řádek, Enter nebo klik vyplní pole (stejným tvarem „číslo – Jméno (kategorie)“ jako dřív), Esc seznam zavře (druhé Esc zruší úpravu).
Výběr jen vyplní pole; štítek se přidá až Enterem/tlačítkem jako vždy. Ruční zadání čísla nebo jména funguje beze změny. Jména se načítají z ignorovaného `data.js`, uložený stav ani export se nemění.

## Bezpečnostní pravidla

- Import je výchozí dry-run; zápis jen s `--apply`, do STG navíc `--ano-stg` (a jen po schválení). Lokální server obsluhuje jen lokální DB.
- DB host musí být `127.0.0.1`/`localhost` (STG přes tunel). Hesla se nikdy nevypisují ani neukládají do repa.
- ID běžců jsou trvalá; rozpor jména pod stejným ID se řeší jako chyba, ne tichým přepsáním.
- Před commitem zkontroluj `git status`/`git diff --cached`: nesmí v něm být žádná jména ani údaje z DB (`git check-ignore -v <soubor>` ukáže, proč je soubor ignorovaný).
