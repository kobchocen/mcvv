import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  analyzeHole,
  auditRows,
  bibSimilarity,
  expectedTime,
  filterAuditRows,
  holeRoute,
  medianTimes,
  neighborBibs,
  parseAuditSort,
  parseHoleNote,
  START_POINT,
  unambiguousSuggestion,
  type HoleRunner,
  type HoleSplit,
} from "./hole-core";
import type { Station } from "./stations";

const stations: Station[] = [
  { code: "3", label: "2,7 km", position: 27 },
  { code: "1", label: "1,3 km", position: 13 },
];
const route = holeRoute(stations); // ["1", "3", "9"]
const ZERO = Date.UTC(2026, 11, 6, 9, 15, 0);
const runner = (bib: number, offsetS = bib * 15, started = true): HoleRunner => ({
  bib,
  name: `R${bib}`,
  startMs: ZERO + offsetS * 1000,
  started,
});

/** Typický závodník: 1,3 km za 300 s, 2,7 km za 660 s, cíl 900 s (× rychlost). */
function passages(bib: number, speed = 1, skip: string[] = []): HoleSplit[] {
  return [
    { bib, split: "1", time: Math.round(300 * speed) },
    { bib, split: "3", time: Math.round(660 * speed) },
    { bib, split: "9", time: Math.round(900 * speed) },
  ].filter((s) => !skip.includes(s.split));
}

describe("hole core (MD-62)", () => {
  it("route is ordered by position and ends in the finish", () => {
    assert.deepEqual(route, ["1", "3", "9"]);
  });

  it("medians are per point with start = 0", () => {
    const m = medianTimes(route, [...passages(1), ...passages(2, 1.2), ...passages(3, 0.8)]);
    assert.equal(m.get(START_POINT), 0);
    assert.equal(m.get("1"), 300);
    assert.equal(m.get("3"), 660);
  });

  it("expected time interpolates by median segment share and scales by runner speed", () => {
    const m = new Map([
      [START_POINT, 0],
      ["1", 300],
      ["3", 660],
      ["9", 900],
    ]);
    // 1,3 km za 360 s a cíl za 1080 s (o 20 % pomalejší) → 2,7 km kolem 792 s
    assert.equal(
      expectedTime("3", { point: "1", time: 360 }, { point: "9", time: 1080 }, m),
      360 + ((660 - 300) / (900 - 300)) * 720,
    );
    // jen předchozí bod: 360 + 360 × 1,2
    assert.equal(expectedTime("3", { point: "1", time: 360 }, null, m), 360 + 360 * 1.2);
    // jen cíl
    assert.equal(expectedTime("3", null, { point: "9", time: 1080 }, m), 1080 - 240 * 1.2);
    // bez mediánu na bodu a bez obou sousedů nejde odhadnout
    assert.equal(expectedTime("x", { point: "1", time: 1 }, null, m), null);
  });

  it("bib similarity: swapped adjacent digits beat one different digit", () => {
    assert.equal(bibSimilarity(123, 132), "swap");
    assert.equal(bibSimilarity(123, 128), "digit");
    assert.equal(bibSimilarity(123, 321), null);
    assert.equal(bibSimilarity(12, 123), null);
    assert.equal(bibSimilarity(5, 5), null);
  });

  it("ranks the runner whose split fits best, excludes impossible ones", () => {
    const runners = [1, 2, 3, 4, 5].map((b) => runner(b, 0));
    const splits = [
      ...passages(1),
      ...passages(2, 1.1),
      ...passages(3, 1, ["3"]), // díra na 2,7 km u 3 (sedí přesně 660 s)
      ...passages(4, 1.5, ["3"]), // pomalý, 2,7 km by měl kolem 990 s
      { bib: 5, split: "1", time: 200 }, // prošel 1,3 km, dál nic – vzadu, kandidát s nižší jistotou
    ];
    const hole = { point: "3", punchedAt: ZERO + 662_000 };
    const a = analyzeHole({ route, ...hole, runners, splits });
    assert.equal(a.candidates[0].bib, 3);
    assert.ok(a.candidates[0].percent >= 50, `percent ${a.candidates[0].percent}`);
    assert.equal(a.candidates[0].bracketed, true);
    // 4 má 1,3 km v 450 s a cíl v 1350 s → 662 je v intervalu, ale daleko od očekávání
    const four = a.candidates.find((c) => c.bib === 4)!;
    assert.ok(four.percent < a.candidates[0].percent);
    // 1 a 2 tento bod mají → nejsou kandidáti
    assert.ok(!a.candidates.some((c) => c.bib === 1 || c.bib === 2));
    assert.equal(a.bracketedCount, 2);
    const sum = a.candidates.reduce((s, c) => s + c.percent, 0);
    assert.ok(sum < 100);
  });

  it("drops candidates whose next passage is before the hole", () => {
    const runners = [runner(7, 0)];
    const splits = [
      { bib: 7, split: "1", time: 300 },
      { bib: 7, split: "9", time: 600 },
    ];
    const a = analyzeHole({ route, point: "3", punchedAt: ZERO + 700_000, runners, splits });
    assert.equal(a.candidates.length, 0);
    assert.equal(a.bracketedCount, 1);
  });

  it("first checkpoint uses the start record as the previous point", () => {
    const runners = [runner(1, 0), runner(2, 0, false)];
    const a = analyzeHole({ route, point: "1", punchedAt: ZERO + 300_000, runners, splits: [] });
    assert.deepEqual(
      a.candidates.map((c) => c.bib),
      [1],
    );
    assert.equal(a.candidates[0].before?.point, START_POINT);
  });

  it("similar bib written around the hole adds a bonus", () => {
    const runners = [runner(123, 0), runner(456, 0)];
    const splits = [
      ...passages(123, 1, ["3"]),
      ...passages(456, 1, ["3"]),
      { bib: 132, split: "3", time: 640 },
    ];
    const starts = new Map([[132, ZERO]]);
    const neighbors = neighborBibs(splits, "3", ZERO + 660_000, starts);
    assert.deepEqual(neighbors, [132]);
    const a = analyzeHole({
      route,
      point: "3",
      punchedAt: ZERO + 660_000,
      runners,
      splits,
      neighbors,
    });
    assert.equal(a.candidates[0].bib, 123);
    assert.deepEqual(a.candidates[0].similarTo, { bib: 132, kind: "swap" });
    assert.ok(a.candidates[0].percent > a.candidates[1].percent);
  });

  it("B9 suggestion only for one open hole and exactly one bracketed runner in the interval", () => {
    const runners = [1, 2, 3].map((b) => runner(b, 0));
    const splits = [...passages(1), ...passages(2), ...passages(3, 1, ["3"])];
    const a = analyzeHole({ route, point: "3", punchedAt: ZERO + 655_000, runners, splits });
    assert.equal(unambiguousSuggestion(1, a)?.bib, 3);
    assert.equal(unambiguousSuggestion(2, a), null);
    const two = analyzeHole({
      route,
      point: "3",
      punchedAt: ZERO + 655_000,
      runners: [...runners, runner(4, 0)],
      splits: [...splits, ...passages(4, 1, ["3"])],
    });
    assert.equal(two.bracketedCount, 2);
    assert.equal(unambiguousSuggestion(1, two), null);
    // jediný ohraničený, ale čas mimo interval → žádný návrh
    const out = analyzeHole({ route, point: "3", punchedAt: ZERO + 950_000, runners, splits });
    assert.equal(unambiguousSuggestion(1, out), null);
  });

  it("finish is never a hole point", () => {
    const a = analyzeHole({
      route,
      point: "9",
      punchedAt: ZERO,
      runners: [runner(1, 0)],
      splits: [],
    });
    assert.equal(a.candidates.length, 0);
  });
});

describe("audit table (MD-62)", () => {
  const runners = [1, 2, 3, 4].map((b) => ({ ...runner(b), categoryId: "A", started: b !== 4 }));
  const splits = [...passages(1), ...passages(2, 1, ["1"]), { bib: 3, split: "1", time: 280 }];

  it("marks holes red only before the furthest point and derives status", () => {
    const rows = auditRows(route, runners, splits);
    assert.equal(rows[0].status, "finished");
    assert.equal(rows[1].cells["1"], "hole");
    assert.equal(rows[1].status, "skip");
    assert.equal(rows[2].status, "running");
    assert.equal(rows[2].cells["3"], null);
    assert.equal(rows[3].status, "notStarted");
  });

  it("filters by bib prefix or name and sorts", () => {
    const rows = auditRows(route, runners, splits);
    assert.deepEqual(
      filterAuditRows(rows, "2", "bib").map((r) => r.bib),
      [2],
    );
    assert.deepEqual(
      filterAuditRows(rows, "r3", "bib").map((r) => r.bib),
      [3],
    );
    assert.deepEqual(
      filterAuditRows(rows, "", "status").map((r) => r.bib),
      [2, 3, 1, 4],
    );
    assert.deepEqual(
      filterAuditRows(rows, "", "progress").map((r) => r.bib),
      [1, 2, 3, 4],
    );
    assert.equal(parseAuditSort("finish"), "finish");
    assert.equal(parseAuditSort("nope"), "bib");
  });
});

describe("hole note", () => {
  it("parses bib and assignment entry key", () => {
    assert.deepEqual(parseHoleNote("bib=123;entry=adm:abc-1;by=7"), {
      bib: 123,
      entry: "adm:abc-1",
    });
    assert.deepEqual(parseHoleNote("undo;bib=5;by=7"), { bib: 5, entry: null });
    assert.deepEqual(parseHoleNote(null), { bib: null, entry: null });
  });
});
