import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { DEFAULT_START_MODEL } from "@/lib/race/start-time";

import { pragueSecondsOfDay, testStartModel } from "./live-context";

/**
 * Hlídač testovacího režimu pro den závodu: každá obrazovka, server akce a API dne závodu
 * musí za běžícího testu brát kontext testu (stínový ročník 9026, nula testu) jedním sdíleným
 * helperem `getLiveRaceContext()` (zápisy navíc `enterLiveTestContext` ve stejné funkci).
 * Veřejné výstupy (resultboard, speaker, živé výsledky) ukazují test jen v přihlášeném
 * náhledu `?test=1`, Pokladna má vlastní režim `getDeskMode`. Nová obrazovka dne závodu
 * patří sem – jinak za testu ukáže ostrá data (nuly), jako Den závodu – živě a Přehled trati
 * v 1.20.1.
 */

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

/** Interní obrazovky a API dne závodu: kontext testu přes `getLiveRaceContext()`. */
const LIVE_SCREENS: { path: string; name: string; writes?: boolean; allowRaceContext?: true }[] = [
  { path: "src/app/[locale]/admin/den-zavodu/page.tsx", name: "Den závodu – rozcestník" },
  {
    path: "src/app/[locale]/admin/den-zavodu/zive/page.tsx",
    name: "Den závodu – živě",
    // nastavení nuly a prahů je ostrého ročníku; počty a konflikty z kontextu testu
    allowRaceContext: true,
  },
  { path: "src/app/[locale]/admin/den-zavodu/zive/casy/page.tsx", name: "Mezičasy ročníku" },
  { path: "src/app/[locale]/admin/den-zavodu/zive/cil/page.tsx", name: "Cíl – správa" },
  { path: "src/app/[locale]/admin/den-zavodu/start/page.tsx", name: "Evidence startu" },
  { path: "src/app/[locale]/admin/den-zavodu/trat/page.tsx", name: "Přehled trati" },
  { path: "src/app/[locale]/start/page.tsx", name: "Start" },
  { path: "src/app/[locale]/predstarter/page.tsx", name: "Předstart" },
  { path: "src/app/[locale]/mezicasy/page.tsx", name: "Stanice mezičasů" },
  { path: "src/app/[locale]/cil/page.tsx", name: "Cíl (stopky a čísla)" },
  { path: "src/app/api/live/splits/route.ts", name: "API mezičasy", writes: true },
  { path: "src/app/api/live/splits/stats/route.ts", name: "API mezičasy – stav", writes: true },
  { path: "src/app/api/live/starter/route.ts", name: "API startér", writes: true },
  { path: "src/app/api/live/prestarter/route.ts", name: "API předstart", writes: true },
  { path: "src/app/api/live/finish/route.ts", name: "API cíl", writes: true },
  { path: "src/app/api/admin/startovka/pdf/route.ts", name: "Startovka PDF (rok=9026)" },
];

/** Server akce dne závodu, které zapisují: kontext testu i brána ve stejné funkci. */
const ACTIONS: { path: string; names: string[] }[] = [
  {
    path: "src/lib/live/admin-actions.ts",
    names: ["clearSplitsAction", "resolveConflictAction", "setSplitAction", "deleteSplitAction"],
  },
  {
    path: "src/lib/live/start-actions.ts",
    names: ["setStartAction", "deleteStartAction", "clearStartsAction"],
  },
  { path: "src/lib/live/finish-actions.ts", names: ["finishCorrectionAction"] },
];

/** Veřejné výstupy: test jen v náhledu pro přihlášené. */
const PREVIEW_OUTPUTS: { path: string; name: string }[] = [
  { path: "src/app/[locale]/resultboard/[tv]/page.tsx", name: "Resultboard 1–4" },
  { path: "src/app/[locale]/mezicasy/speaker/page.tsx", name: "Speaker" },
  { path: "src/app/[locale]/results/[year]/page.tsx", name: "Oficiální výsledky 9026" },
  { path: "src/components/templates/mcvv-online-results-page.tsx", name: "Živé výsledky" },
  { path: "src/app/api/live/results/test/route.ts", name: "API živé výsledky (test)" },
  { path: "src/app/api/live/resultboard/test/route.ts", name: "API resultboard (test)" },
  { path: "src/app/api/live/speaker/test/route.ts", name: "API speaker (test)" },
];

const LIVE_HELPER = /getLiveRaceContext\(/;
const PREVIEW_HELPER =
  /getTestPreviewContext\(|testPreviewApiContext\(|testPreviewResponse\(|speakerTestCache|testPreviewOnlineCache/;

/** Tělo exportované funkce (do další exportované deklarace). */
function functionBody(source: string, name: string): string {
  const start = source.indexOf(`export async function ${name}(`);
  assert.notEqual(start, -1, `${name} nenalezena`);
  const next = source.indexOf("\nexport ", start + 1);
  return source.slice(start, next === -1 ? undefined : next);
}

describe("den závodu v testovacím režimu – obrazovky", () => {
  for (const screen of LIVE_SCREENS) {
    it(`${screen.name} bere kontext testu (getLiveRaceContext)`, () => {
      const source = read(screen.path);
      assert.match(source, LIVE_HELPER, `${screen.path}: chybí getLiveRaceContext()`);
      if (!screen.allowRaceContext) {
        assert.doesNotMatch(
          source,
          /getRaceContext\(\)/,
          `${screen.path}: ostrý getRaceContext() by za testu ukázal ostrý ročník`,
        );
      }
      assert.doesNotMatch(
        source,
        /getTestPreviewContext\(/,
        `${screen.path}: interní obrazovka nesmí čekat na ?test=1`,
      );
      if (screen.writes) {
        assert.match(source, /enterLiveTestContext\(ctx\)/, `${screen.path}: chybí brána testu`);
      }
    });
  }

  it("Den závodu – živě počítá mezičasy a konflikty z kontextu testu", () => {
    const source = read("src/app/[locale]/admin/den-zavodu/zive/page.tsx");
    assert.match(source, /raceDayOverview\(live\.year\)/);
  });

  it("Přehled trati čte průchody ročníku z kontextu testu bez ?test=1", () => {
    const source = read("src/app/[locale]/admin/den-zavodu/trat/page.tsx");
    assert.match(source, /const ctx = await getLiveRaceContext\(\);/);
    assert.match(source, /prisma\.split\.findMany\(\{/);
    assert.match(source, /where: \{ year: ctx\.year \}/);
  });

  it("Přehled trati: klik na kontrolu ukáže průchody od nejnovějšího a živě je obnovuje", () => {
    const source = read("src/app/[locale]/admin/den-zavodu/trat/page.tsx");
    assert.match(source, /coursePointPassages\(/);
    assert.match(source, /parseCoursePoint\(sp\.split/);
    assert.match(source, /query: \{ split: code \}/);
    assert.match(source, /McvvPollRefresh intervalMs=\{15_000\}/);
    assert.match(source, /data-testid="course-point-passages"/);
  });
});

describe("den závodu v testovacím režimu – server akce", () => {
  for (const file of ACTIONS) {
    const source = read(file.path);
    for (const name of file.names) {
      it(`${name} zapisuje v kontextu testu`, () => {
        const body = functionBody(source, name);
        assert.match(body, /enterLiveTestContext\(/, `${name}: chybí enterLiveTestContext`);
        assert.doesNotMatch(body, /getRaceContext\(\)/, `${name}: ostrý ročník`);
      });
    }
  }

  it("vyčištění mezičasů v testu nemaže zkušební nulu ostrého ročníku", () => {
    const body = functionBody(read("src/lib/live/admin-actions.ts"), "clearSplitsAction");
    assert.match(body, /clearZeroOverride: ctx\.testRunId == null &&/);
  });
});

describe("den závodu v testovacím režimu – veřejné výstupy a Pokladna", () => {
  for (const output of PREVIEW_OUTPUTS) {
    it(`${output.name} ukazuje test jen v náhledu`, () => {
      assert.match(read(output.path), PREVIEW_HELPER);
    });
  }

  it("Pokladna má režim testu", () => {
    assert.match(read("src/app/[locale]/kancelar/page.tsx"), /getDeskMode\(/);
    assert.match(read("src/lib/sales/actions.ts"), /runInDesk\(/);
  });
});

describe("startovka jen pro čtení (Mezičasy, Cíl – čísla)", () => {
  it("bere startovku testu přes kontext testu", () => {
    const helper = read("src/lib/testmode/race-day-startlist.ts");
    assert.match(helper, LIVE_HELPER);
    assert.match(helper, /testStartModel\(/);
    assert.match(
      read("src/app/[locale]/admin/den-zavodu/startovka/page.tsx"),
      /loadRaceDayStartList\(\)/,
    );
  });

  it("nic nezapisuje: žádná server akce ani POST formulář", () => {
    const page = read("src/app/[locale]/admin/den-zavodu/startovka/page.tsx");
    assert.doesNotMatch(page, /action=\{|"use server"|method="post"|prisma\./);
    assert.match(page, /<form method="get"/);
    assert.doesNotMatch(
      read("src/lib/testmode/race-day-startlist.ts"),
      /prisma\.|enterLiveTestContext/,
    );
  });
});

describe("startovka testu", () => {
  it("pragueSecondsOfDay počítá pražský čas (zimní čas UTC+1)", () => {
    assert.equal(pragueSecondsOfDay(new Date("2026-11-29T18:00:00Z")), 19 * 3600);
    assert.equal(pragueSecondsOfDay(new Date("2026-07-01T08:15:30Z")), 10 * 3600 + 15 * 60 + 30);
  });

  it("testStartModel: nula testu a bez posunu pořadatelů, interval a hranice zůstávají", () => {
    const model = testStartModel(DEFAULT_START_MODEL, new Date("2026-11-29T18:00:00Z"));
    assert.equal(model.zeroSeconds, 19 * 3600);
    assert.equal(model.organizerZeroSeconds, 19 * 3600);
    assert.equal(model.intervalSeconds, DEFAULT_START_MODEL.intervalSeconds);
    assert.equal(model.secondStartFrom, DEFAULT_START_MODEL.secondStartFrom);
  });
});

describe("oficiální výsledky v testu – brána zveřejnění", () => {
  it("/results/9026?test=1 i PDF jen po zveřejnění v běhu testu", () => {
    for (const path of [
      "src/app/[locale]/results/[year]/page.tsx",
      "src/app/api/results/[year]/pdf/route.ts",
    ]) {
      assert.match(
        read(path),
        /testOfficialResultsVisible\(/,
        `${path}: chybí brána zveřejnění testu`,
      );
    }
  });

  it("ostrý ročník: archiv jen se zveřejněnými řádky (officialResultsVisible)", () => {
    assert.match(
      read("src/app/[locale]/results/[year]/page.tsx"),
      /officialResultsVisible\(\{\s*test: false/,
    );
  });

  it("rozcestník vede na živé výsledky (za testu ?test=1), ne na archivní /results", () => {
    const src = read("src/app/[locale]/admin/den-zavodu/page.tsx");
    assert.match(src, /testPreviewHref\("\/vysledky\/online"\)/);
    assert.doesNotMatch(src, /\/results\//);
  });

  it("Den závodu – živě za testu odkazuje na živé výsledky testu (?test=1)", () => {
    assert.match(
      read("src/app/[locale]/admin/den-zavodu/zive/page.tsx"),
      /testPreviewHref\("\/vysledky\/online"\)/,
    );
  });
});
