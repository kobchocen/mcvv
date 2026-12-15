import assert from "node:assert/strict";
import { test } from "node:test";

import { decodeOnline, encodeOnline, type OnlineSnapshot } from "./online-results-core";
import { combinedOrder, rankAt, type SpeakerRunner } from "./speaker-core";
import { attachVirtualSplits, pointRatios, type SplitRow } from "./virtual-splits-core";

const STATIONS = [
  { code: "1", position: 5 },
  { code: "2", position: 13 },
  { code: "3", position: 16 },
  { code: "4", position: 27 },
  { code: "5", position: 33 },
  { code: "6", position: 37 },
  { code: "7", position: 42 },
];
const PUBLIC_2026 = [STATIONS[1], STATIONS[3], STATIONS[5]];

/** Legacy ročník: kód 1 = 1,3 km, kód 3 = 2,7 km. */
function legacyYear(year: number, n: number, r1: number, r3: number): SplitRow[] {
  const rows: SplitRow[] = [];
  for (let i = 0; i < n; i++) {
    const fin = 1000 + i * 10;
    rows.push({ year, bib: 100 + i, split: "1", time: Math.round(fin * r1) });
    rows.push({ year, bib: 100 + i, split: "3", time: Math.round(fin * r3) });
    rows.push({ year, bib: 100 + i, split: "9", time: fin });
  }
  return rows;
}

const R = (
  bib: number,
  start: number,
  m1: number | null,
  m2: number | null,
  fin: number | null,
  cat = "A",
): SpeakerRunner => ({
  bib,
  name: "x",
  cat,
  start,
  m1,
  m2,
  m3: null,
  fin,
});

test("ročník bez jediného mezičasu + historie: pořadatel s cílem dostane virtuální mezičas z historie", () => {
  const history = [...legacyYear(2024, 20, 0.32, 0.66), ...legacyYear(2025, 20, 0.32, 0.66)];
  // aktuální ročník: jen cíle pořadatelů, žádný mezičas
  const current: SplitRow[] = [{ year: 2026, bib: 3, split: "9", time: 1200 }];
  const ratios = pointRatios([...history, ...current], PUBLIC_2026, STATIONS, 2026);
  assert.equal(ratios[0].source, "history");
  assert.equal(ratios[1].source, "history");
  assert.ok(Math.abs(ratios[0].ratio - 0.32) < 0.005);
  assert.ok(Math.abs(ratios[1].ratio - 0.66) < 0.005);
  const [org] = attachVirtualSplits(
    [R(3, 0, null, null, 1200)],
    ratios.map((r) => r.ratio),
  );
  assert.equal(org.m1, null);
  assert.equal(org.m2, null);
  assert.ok(Math.abs((org.vm1 as number) - 384) <= 2);
  assert.ok(Math.abs((org.vm2 as number) - 792) <= 2);
});

test("bod bez historie (M3 2026): bez dat aktuálního ročníku interpolace podle polohy", () => {
  const history = legacyYear(2025, 20, 0.32, 0.66);
  const ratios = pointRatios(history, PUBLIC_2026, STATIONS, 2026);
  assert.equal(ratios[2].source, "interpolated");
  // mezi M2 (27 → 0,66) a cílem (43 → 1) na poloze 37
  const expected = 0.66 + ((1 - 0.66) * (37 - 27)) / (43 - 27);
  assert.ok(Math.abs(ratios[2].ratio - expected) < 0.01, String(ratios[2].ratio));
});

test("bod bez historie: dost dat v aktuálním ročníku → medián z aktuálního ročníku", () => {
  const history = legacyYear(2025, 20, 0.32, 0.66);
  const current: SplitRow[] = [];
  for (let i = 0; i < 12; i++) {
    const fin = 1000 + i;
    current.push({ year: 2026, bib: 200 + i, split: "6", time: Math.round(fin * 0.9) });
    current.push({ year: 2026, bib: 200 + i, split: "9", time: fin });
  }
  const ratios = pointRatios([...history, ...current], PUBLIC_2026, STATIONS, 2026);
  assert.equal(ratios[2].source, "current");
  assert.ok(Math.abs(ratios[2].ratio - 0.9) < 0.005);
});

test("bez historie vůbec: podíl podle polohy na trati", () => {
  const ratios = pointRatios([], PUBLIC_2026.slice(0, 2), STATIONS, 2026);
  assert.ok(Math.abs(ratios[0].ratio - 13 / 43) < 1e-9);
  assert.ok(Math.abs(ratios[1].ratio - 27 / 43) < 1e-9);
});

test("ročník bez daného bodu se do jeho mediánu nepočítá; legacy kódy se mapují podle polohy", () => {
  // 2020 jen cíle – nesmí nic ovlivnit
  const onlyFin: SplitRow[] = [{ year: 2020, bib: 1, split: "9", time: 1000 }];
  const ratios = pointRatios(
    [...onlyFin, ...legacyYear(2025, 10, 0.3, 0.6)],
    PUBLIC_2026,
    STATIONS,
    2026,
  );
  assert.ok(Math.abs(ratios[0].ratio - 0.3) < 0.005);
  assert.ok(Math.abs(ratios[1].ratio - 0.6) < 0.005);
});

test("běžec jen s cílem se na mezičase neřadí jako první; zobrazené mezičasy zůstávají prázdné", () => {
  const org = attachVirtualSplits([R(3, -8000, null, null, 1300)], [0.32, 0.66, 0.9])[0];
  const fast = R(101, 0, 300, null, null);
  const slow = R(102, 10, 500, null, null);
  const order = combinedOrder([org, fast, slow], 700).map((r) => r.bib);
  assert.deepEqual(order, [101, 3, 102]);
  assert.equal(org.m1, null);
});

test("pořadatel jen s cílem a pomalým cílem je až za rychlými běžci na M1", () => {
  const org = attachVirtualSplits([R(3, -8000, null, null, 1800)], [0.32, 0.66, 0.9])[0];
  const a = R(101, 0, 300, null, null);
  const b = R(102, 10, 420, null, null);
  assert.deepEqual(
    combinedOrder([org, a, b], 700).map((r) => r.bib),
    [101, 102, 3],
  );
});

test("běžec bez cíle i mezičasu není v pořadí mezičasu", () => {
  const none = R(50, 0, null, null, null);
  const [out] = attachVirtualSplits([none], [0.32, 0.66, 0.9]);
  assert.equal(out.vm1, undefined);
  assert.deepEqual(
    combinedOrder([none, R(101, 0, 300, null, null)], 700).map((r) => r.bib),
    [101],
  );
});

test("pořadí na bodu započítá doběhlé bez mezičasu podle virtuálního času", () => {
  const org = attachVirtualSplits([R(3, 0, null, null, 1000)], [0.32, 0.66, 0.9])[0]; // vm1 320
  const list = [org, R(101, 0, 300, null, null), R(102, 0, 400, null, null)];
  assert.equal(rankAt(list, "m1", 400), 3);
  assert.equal(rankAt(list, "m1", 300), 1);
});

test("běžné případy beze změny: doběhlí podle cíle", () => {
  const list = [R(1, 0, 300, 620, 1000), R(2, 10, 310, 640, 1050), R(3, 20, 290, 600, 990)];
  const withV = attachVirtualSplits(list, [0.32, 0.66, null]);
  assert.deepEqual(withV, list);
  assert.deepEqual(
    combinedOrder(withV, 100000).map((r) => r.bib),
    [3, 1, 2],
  );
});

test("drát: virtuální mezičasy přežijí kódování, bez nich je formát stejný", () => {
  const base = {
    year: 2026,
    dnsGraceS: 300,
    categories: [],
    tr: [],
    clubs: [],
    runners: [
      {
        bib: 1,
        name: "a",
        cat: "A",
        start: 0,
        m1: 300,
        m2: 600,
        m3: null,
        fin: 1000,
        started: true,
        late: null,
        club: null,
      },
      {
        bib: 3,
        name: "b",
        cat: "A",
        start: 0,
        m1: null,
        m2: null,
        m3: null,
        fin: 1300,
        started: false,
        late: null,
        club: null,
        vm1: 416,
        vm2: 858,
        vm3: 1170,
      },
    ],
  } as unknown as OnlineSnapshot;
  const wire = encodeOnline(base);
  assert.equal(wire.r[0].length, 11);
  const back = decodeOnline(JSON.parse(JSON.stringify(wire)));
  assert.equal(back.runners[0].vm1, undefined);
  assert.equal(back.runners[1].vm1, 416);
  assert.equal(back.runners[1].vm3, 1170);
  assert.equal(back.runners[1].m1, null);
  assert.equal(back.runners[1].m3, null);
});
