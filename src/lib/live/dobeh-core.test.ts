import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { comparePb, DOBEH_ROWS, latestFinishes, pbMap } from "./dobeh-core";
import type { OnlineRunner, OnlineSnapshot } from "./online-results-core";

const T0 = 1_796_548_500; // epoch s
const runner = (bib: number, cat: string, start: number, fin: number | null): OnlineRunner => ({
  bib,
  name: `Běžec ${bib}`,
  cat,
  start,
  m1: fin != null ? 300 : null,
  m2: null,
  fin,
  started: true,
  late: null,
  club: 0,
});
const snapshot = (runners: OnlineRunner[], window?: OnlineSnapshot["window"]): OnlineSnapshot => ({
  year: 2026,
  dnsGraceS: 300,
  categories: [
    { id: "A", name: "muži", sex: "M", slug: "muzi", short: "Muži" },
    { id: "B", name: "muži nad 40 let", sex: "M", slug: "muzi-nad-40-let", short: "M 40" },
    { id: "Z", name: "ženy", sex: "F", slug: "zeny", short: "Ženy" },
  ],
  runners,
  tr: [],
  clubs: [{ id: "CHC", name: "K.O.B. Choceň", slug: "chc" }],
  ...(window ? { window } : {}),
});

describe("Doběh (#377) – osobní rekord", () => {
  it("zlepšení, vyrovnání, ztráta a první start", () => {
    assert.deepEqual(comparePb(1000, { best: 1030, starts: 3 }), { kind: "pb", gain: 30 });
    assert.deepEqual(comparePb(1030, { best: 1030, starts: 3 }), { kind: "equal" });
    assert.deepEqual(comparePb(1050, { best: 1030, starts: 3 }), {
      kind: "loss",
      loss: 20,
      best: 1030,
    });
    assert.deepEqual(comparePb(1050, { best: null, starts: 0 }), { kind: "first", starts: 0 });
    assert.deepEqual(comparePb(1050, undefined), { kind: "first", starts: 0 });
  });
});

describe("Doběh (#377) – poslední doběhlí", () => {
  it("nejnovější doběh nahoře, nejvýš 12 řádků", () => {
    const runners = Array.from({ length: 15 }, (_, i) => runner(i + 1, "A", T0 + i * 15, 1000));
    const rows = latestFinishes(snapshot(runners), new Map(), T0 + 2000);
    assert.equal(rows.length, DOBEH_ROWS);
    assert.equal(rows[0].bib, 15);
    assert.equal(rows[0].at, T0 + 14 * 15 + 1000);
    assert.equal(rows[11].bib, 4);
  });

  it("pořadí v kategorii a absolutně jen mezi muži / ženami, nikdy společně", () => {
    const runners = [
      runner(1, "A", T0, 1100),
      runner(2, "B", T0 + 15, 1000),
      runner(3, "Z", T0 + 30, 900), // nejrychlejší, ale žena
      runner(4, "A", T0 + 45, 1050),
    ];
    const rows = latestFinishes(snapshot(runners), new Map(), T0 + 5000);
    const by = new Map(rows.map((r) => [r.bib, r]));
    assert.equal(by.get(4)!.rank, 1); // v kategorii muži 1050 < 1100
    assert.equal(by.get(1)!.rank, 2);
    assert.equal(by.get(2)!.rank, 1); // M 40 sám
    assert.equal(by.get(2)!.catShort, "M 40");
    assert.equal(by.get(2)!.sexRank, 1); // nejrychlejší muž
    assert.equal(by.get(4)!.sexRank, 2);
    assert.equal(by.get(1)!.sexRank, 3);
    assert.equal(by.get(3)!.sexRank, 1); // 1. žena, ženy se do mužů nepočítají
    assert.equal(by.get(3)!.sex, "F");
    assert.equal(by.get(1)!.club, "K.O.B. Choceň");
  });

  it("konečné pořadí ✓ až když ho nikdo nedoběhlý nemůže změnit", () => {
    const runners = [runner(1, "A", T0, 1000), runner(2, "A", T0 + 15, null)];
    const early = latestFinishes(snapshot(runners), new Map(), T0 + 1005);
    assert.equal(early[0].final, false); // 2 má živý čas 990 s < 1000
    const late = latestFinishes(snapshot(runners), new Map(), T0 + 1020);
    assert.equal(late[0].final, true);
  });

  it("PB podle čísla a čerstvý doběh", () => {
    const rows = latestFinishes(
      snapshot([runner(7, "A", T0, 1000)]),
      pbMap([[7, 1010, 2]]),
      T0 + 1010,
    );
    assert.deepEqual(rows[0].pb, { kind: "pb", gain: 10 });
    assert.equal(rows[0].fresh, true);
    const later = latestFinishes(snapshot([runner(7, "A", T0, 1000)]), new Map(), T0 + 1200);
    assert.equal(later[0].fresh, false);
  });

  it("mimo okno živých výsledků nejsou cílové časy → prázdný seznam", () => {
    const gated = snapshot([runner(1, "A", T0, null)], "published");
    assert.deepEqual(latestFinishes(gated, new Map(), T0 + 2000), []);
  });
});
