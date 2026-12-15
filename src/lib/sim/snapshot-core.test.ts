import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Station } from "@/lib/live/stations";

import {
  buildSimOnline,
  buildSimSpeaker,
  prepareSim,
  simVirtualEndMs,
  type SimRaw,
} from "./snapshot-core";
import { median, simStations } from "./stations-core";

// Fiktivní ročník: pořadatel č. 1 (nula pořadatelů 7:45), hlavní závod č. 41 a 641
// (start nula + 10 min), č. 601 je pořadatel 2. startu bez jediného času (DNS).
const ZERO = Date.UTC(2026, 11, 6, 9, 15); // 10:15 Praha
const Z = ZERO / 1000;
const CONFIGURED: Station[] = [
  { code: "1", label: "1,3 km", position: 13, public: true },
  { code: "3", label: "2,7 km", position: 27, public: true },
];
const SPLITS = [
  { bib: 1, split: "1", time: 300 },
  { bib: 1, split: "5", time: 450 },
  { bib: 1, split: "3", time: 600 },
  { bib: 1, split: "9", time: 1000 },
  { bib: 41, split: "1", time: 310 },
  { bib: 41, split: "5", time: 460 },
  { bib: 41, split: "9", time: 1100 },
  { bib: 641, split: "3", time: 640 },
  { bib: 641, split: "9", time: 1200 },
  { bib: 41, split: "3", time: -5 },
];

function raw(overrides: Partial<SimRaw> = {}, publicMax = 3): SimRaw {
  return {
    year: 2026,
    zeroMs: ZERO,
    intervalS: 15,
    secondStartFrom: 601,
    organizerShiftSeconds: -9000,
    categories: [
      { id: "A", name: "Muži", sex: "M", age: 0 },
      { id: "B", name: "Ženy", sex: "Z", age: 0 },
    ],
    entries: [
      { bib: 1, name: "Běžec A", cat: "A", runnerId: "r1", club: { id: "X1", name: "Klub X" } },
      { bib: 41, name: "Běžec B", cat: "A", runnerId: "r2", club: { id: "X1", name: "Klub X" } },
      { bib: 601, name: "Běžkyně C", cat: "B", runnerId: "r3", club: null },
      { bib: 641, name: "Běžkyně D", cat: "B", runnerId: "r4", club: { id: "Y2", name: "Klub Y" } },
    ],
    splits: SPLITS,
    startChecks: [],
    dnf: [],
    stations: simStations(CONFIGURED, SPLITS, publicMax),
    ratios: [],
    baselines: new Map(),
    dnsGraceS: 300,
    dnsGraceFallbackS: 1800,
    ...overrides,
  };
}

const runner = <T extends { bib: number }>(rows: T[], bib: number): T => {
  const row = rows.find((r) => r.bib === bib);
  assert.ok(row, "chybí číslo " + bib);
  return row;
};

describe("mezičasy simulace podle dat ročníku", () => {
  it("všechny kódy z dat v pořadí podle mediánu, popis z nastavení", () => {
    const st = simStations(CONFIGURED, SPLITS, 3);
    assert.deepEqual(
      st.public.map((s) => s.code),
      ["1", "5", "3"],
    );
    assert.equal(st.public[1].label, "Mezičas 5");
    assert.equal(st.public[0].label, "1,3 km");
    assert.deepEqual(st.internal, []);
  });

  it("přebývající a interní mezičasy jdou do interních (nic se neztratí)", () => {
    const st = simStations(CONFIGURED, SPLITS, 2);
    assert.deepEqual(
      st.public.map((s) => s.code),
      ["1", "5"],
    );
    assert.deepEqual(
      st.internal.map((s) => s.code),
      ["3"],
    );
    const hidden = simStations([{ ...CONFIGURED[0], public: false }], SPLITS, 3);
    assert.deepEqual(
      hidden.internal.map((s) => s.code),
      ["1"],
    );
  });

  it("ročník jen s cílem nemá mezičasy", () => {
    assert.deepEqual(simStations(CONFIGURED, [{ split: "9", time: 900 }], 3), {
      public: [],
      internal: [],
    });
    assert.equal(median([3, 1, 2]), 2);
    assert.equal(median([1, 2, 3, 4]), 2.5);
  });
});

describe("snímky simulace ve virtuálním čase", () => {
  const prep = prepareSim(raw());

  it("plánované starty podle modelu ročníku vč. nuly pořadatelů", () => {
    const starts = new Map(prep.runners.map((r) => [r.bib, r.start]));
    assert.equal(starts.get(1), Z - 9000);
    assert.equal(starts.get(601), Z - 9000);
    assert.equal(starts.get(41), Z + 600);
    assert.equal(starts.get(641), Z + 600);
  });

  it("v okamžiku spuštění (nula) jsou pořadatelé hotoví, hlavní závod ještě ne", () => {
    const s = buildSimSpeaker(prep, Z);
    assert.deepEqual(
      [runner(s.runners, 1).m1, runner(s.runners, 1).m2, runner(s.runners, 1).fin],
      [300, 450, 1000],
    );
    assert.equal(runner(s.runners, 1).m3, 600);
    assert.equal(runner(s.runners, 41).m1, null);
    assert.equal(runner(s.runners, 41).fin, null);
    assert.deepEqual(s.pts, ["1,3 km", "Mezičas 5", "2,7 km"]);
    assert.equal(s.test, false);
  });

  it("čas se objeví přesně ve chvíli průběhu (start + čas)", () => {
    assert.equal(runner(buildSimSpeaker(prep, Z + 600 + 309).runners, 41).m1, null);
    assert.equal(runner(buildSimSpeaker(prep, Z + 600 + 310).runners, 41).m1, 310);
    assert.equal(runner(buildSimSpeaker(prep, Z + 600 + 1099).runners, 41).fin, null);
    assert.equal(runner(buildSimSpeaker(prep, Z + 600 + 1100).runners, 41).fin, 1100);
    // záporný (neplatný) čas se nikdy neukáže
    assert.equal(runner(buildSimSpeaker(prep, Z + 9999).runners, 41).m3, null);
  });

  it("interní mezičasy speakera také podle času", () => {
    const p2 = prepareSim(raw({}, 2));
    const early = buildSimSpeaker(p2, Z + 600 + 639);
    assert.deepEqual(early.ixPts, [{ c: "3", l: "2,7 km", p: 27 }]);
    assert.equal(runner(early.runners, 641).ix, undefined);
    assert.deepEqual(runner(early.runners, 1).ix, [{ c: "3", t: 600 }]);
    assert.deepEqual(runner(buildSimSpeaker(p2, Z + 600 + 640).runners, 641).ix, [
      { c: "3", t: 640 },
    ]);
  });

  it("konec = doběh posledního + 5 min", () => {
    assert.equal(simVirtualEndMs(prep), (Z + 600 + 1200 + 300) * 1000);
    assert.equal(simVirtualEndMs(prepareSim(raw({ splits: [] }))), null);
  });

  it("online: bez evidence startu odstartoval, kdo má v datech čas; okno otevřené", () => {
    const o = buildSimOnline(prep, Z + 601);
    assert.equal(o.window, "open");
    assert.equal(runner(o.runners, 41).started, true);
    assert.equal(runner(o.runners, 601).started, false);
    assert.equal(runner(buildSimOnline(prep, Z + 599).runners, 41).started, false);
    assert.equal(o.dnsGraceS, 300);
    assert.equal(o.categories[1].slug.length > 0, true);
  });

  it("online: záznamy Startu a DNF podle okamžiku zápisu", () => {
    const p = prepareSim(
      raw({
        startChecks: [{ bib: 41, at: ZERO + 605_000 }],
        dnf: [{ bib: 641, at: ZERO + 1_500_000 }],
      }),
    );
    assert.equal(runner(buildSimOnline(p, Z + 604).runners, 41).started, false);
    assert.equal(runner(buildSimOnline(p, Z + 605).runners, 41).started, true);
    assert.equal(runner(buildSimOnline(p, Z + 605).runners, 641).started, false);
    assert.equal(buildSimOnline(p, Z + 1499).dnf, undefined);
    assert.deepEqual(buildSimOnline(p, Z + 1500).dnf, [641]);
  });

  it("virtuální mezičasy pro řazení (doběhlý bez mezičasu) až s cílem – jako živě", () => {
    const p = prepareSim(
      raw({
        splits: [...SPLITS, { bib: 601, split: "9", time: 1500 }],
        ratios: [0.3, 0.45, 0.6],
      }),
    );
    const before = runner(buildSimSpeaker(p, Z - 9000 + 1499).runners, 601);
    assert.equal(before.vm1, undefined);
    const after = runner(buildSimSpeaker(p, Z - 9000 + 1500).runners, 601);
    assert.deepEqual([after.m1, after.vm1, after.vm2, after.vm3], [null, 450, 675, 900]);
    // kdo mezičas má, virtuální nedostane
    assert.equal(runner(buildSimSpeaker(p, Z).runners, 1).vm1, undefined);
    const online = buildSimOnline(p, Z);
    assert.equal(runner(online.runners, 601).vm1, 450);
  });

  it("klientovi neodchází id běžce", () => {
    const body = JSON.stringify([buildSimSpeaker(prep, Z + 5000), buildSimOnline(prep, Z + 5000)]);
    assert.equal(body.includes("runnerId"), false);
    assert.equal(body.includes('"r1"'), false);
  });
});
