import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { computeDuel, computeDuelRankIndex, type DuelResult } from "./core";
import {
  averageDiff,
  bestSexPlace,
  biggestImprovement,
  clubSpans,
  duelStreaks,
  generationGap,
  recordCounts,
  sameClubYears,
  scoreEvolution,
  timeStdDev,
  topRivals,
} from "./extras";

const A = "19500001";
const B = "19755001"; // žena
const club = (key: string): Pick<DuelResult, "clubKey" | "clubName" | "clubSlug"> => ({
  clubKey: key,
  clubName: key.toUpperCase(),
  clubSlug: key,
});
const res = (year: number, time: number, key = "kob"): DuelResult => ({
  year,
  time,
  categoryId: "X",
  categoryName: "X",
  ...club(key),
});

// A: 2001 1000, 2002 900, 2003 950, 2004 990, 2005 800 ; B: 2001 1100, 2002 850, 2003 900, 2004 990, 2005 850
const aResults = [
  res(2001, 1000),
  res(2002, 900),
  res(2003, 950, "abc"),
  res(2004, 990),
  res(2005, 800),
];
const bResults = [res(2001, 1100), res(2002, 850), res(2003, 900), res(2004, 990), res(2005, 850)];
const ranks = computeDuelRankIndex([
  ...aResults.map((r) => ({ ...r, runnerId: A })),
  ...bResults.map((r) => ({ ...r, runnerId: B })),
]);
const duel = computeDuel(
  { id: A, name: "A", results: aResults },
  { id: B, name: "B", results: bResults },
  ranks,
);

describe("doplňky souboje", () => {
  it("Z1 série: remíza sérii přeruší, aktuální série od konce", () => {
    const s = duelStreaks(duel);
    assert.deepEqual(s.longest, { a: 1, b: 2 });
    assert.deepEqual(s.current, { side: "a", length: 1 });
  });
  it("Z2 průměrný rozdíl A − B", () => {
    assert.equal(averageDiff(duel), Math.round((-100 + 50 + 50 + 0 - 50) / 5));
  });
  it("Z3 vývoj skóre a otočení vedení", () => {
    const e = scoreEvolution(duel);
    assert.deepEqual(e.points.at(-1), { year: 2005, a: 2, b: 2 });
    assert.deepEqual(e.leadChanges, [2003]);
  });
  it("Z4 nejlepší místo v rámci pohlaví (muž a žena se neřadí dohromady)", () => {
    assert.deepEqual(bestSexPlace(duel, "a"), { place: 1, count: 1, year: 2001 });
    assert.deepEqual(bestSexPlace(duel, "b"), { place: 1, count: 1, year: 2001 });
  });
  it("Z5 kluby a stejný klub", () => {
    assert.deepEqual(
      clubSpans(duel, "a").map((s) => [s.name, s.first, s.last]),
      [
        ["KOB", 2001, 2002],
        ["ABC", 2003, 2003],
        ["KOB", 2004, 2005],
      ],
    );
    assert.deepEqual(sameClubYears(duel), [2001, 2002, 2004, 2005]);
  });
  it("Z6 souboj generací od 20 let rozdílu", () => {
    assert.equal(generationGap(duel), 25);
  });
  it("Z7 traťové a věkové rekordy", () => {
    const setters = { 2001: { [A]: ["A", "C"] }, 2005: { [A]: ["A"], [B]: ["F"] } };
    const ages = new Map([
      ["A", 0],
      ["C", 50],
      ["F", 0],
    ]);
    assert.deepEqual(recordCounts(setters, ages, A), { course: 2, age: 1 });
    assert.deepEqual(recordCounts(setters, ages, B), { course: 1, age: 0 });
  });
  it("Z8 odchylka a Z9 největší zlepšení", () => {
    assert.equal(timeStdDev(duel, "b"), 96);
    assert.deepEqual(biggestImprovement(duel, "a"), { from: 2004, to: 2005, gain: 190 });
    assert.deepEqual(biggestImprovement(duel, "b"), { from: 2001, to: 2002, gain: 250 });
  });
  it("Z11 nejčastější soupeři", () => {
    const rows = [
      [A, 2001, 1000],
      [A, 2002, 900],
      ["X1", 2001, 990],
      ["X1", 2002, 950],
      ["X2", 2001, 1001],
      ["X2", 2002, 901],
      ["X3", 2002, 800],
    ] as const;
    const top = topRivals(rows, A, 2);
    assert.deepEqual(
      top.map((r) => [r.id, r.common, r.wins, r.losses]),
      [
        ["X2", 2, 2, 0],
        ["X1", 2, 1, 1],
      ],
    );
  });
});
