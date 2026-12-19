import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  computeDuel,
  computeDuelRankIndex,
  isDuelRunnerId,
  rankKey,
  yearSpan,
  type DuelRankRow,
  type DuelResult,
  type DuelSideInput,
} from "./core";

// Muži: 1970x / 1950x (5. znak < 5), žena: 19755001 (5. znak 5).
const A = "19700001";
const B = "19500001";
const W = "19755001";
const X = "19800002";

const rows: DuelRankRow[] = [
  { runnerId: A, year: 2000, categoryId: "A", time: 1200 },
  { runnerId: B, year: 2000, categoryId: "C", time: 1150 },
  { runnerId: X, year: 2000, categoryId: "A", time: 1100 },
  { runnerId: W, year: 2000, categoryId: "F", time: 1000 },
  { runnerId: A, year: 2001, categoryId: "A", time: 1100 },
  { runnerId: B, year: 2001, categoryId: "C", time: 1100 },
  { runnerId: W, year: 2001, categoryId: "F", time: 1300 },
  { runnerId: A, year: 2002, categoryId: "B", time: 1050 },
  { runnerId: B, year: 2002, categoryId: "C", time: 1250 },
  { runnerId: B, year: 2003, categoryId: "D", time: 1400 },
  { runnerId: A, year: 2020, categoryId: "C", time: 1300 },
];

function side(id: string, name: string, dnf: DuelSideInput["dnf"] = []): DuelSideInput {
  return {
    id,
    name,
    dnf,
    results: rows
      .filter((row) => row.runnerId === id)
      .map((row): DuelResult => ({
        year: row.year,
        time: row.time,
        categoryId: row.categoryId,
        categoryName: row.categoryId,
        clubKey: "CHC",
        clubName: "K.O.B. Choceň",
        clubSlug: "chc",
      })),
  };
}

describe("duel rank index", () => {
  const index = computeDuelRankIndex(rows);

  it("ranks men and women separately, never together", () => {
    // Žena W je v roce 2000 nejrychlejší ze všech, ale mezi muži se nepočítá.
    assert.deepEqual(index[rankKey(2000, W)], [1, 1, 1, 1]);
    assert.deepEqual(index[rankKey(2000, X)].slice(0, 2), [1, 3]);
    assert.deepEqual(index[rankKey(2000, B)].slice(0, 2), [2, 3]);
    assert.deepEqual(index[rankKey(2000, A)].slice(0, 2), [3, 3]);
  });

  it("ranks inside the category and shares places on equal times", () => {
    assert.deepEqual(index[rankKey(2000, A)].slice(2), [2, 2]);
    assert.deepEqual(index[rankKey(2001, A)], [1, 2, 1, 1]);
    assert.deepEqual(index[rankKey(2001, B)], [1, 2, 1, 1]);
  });
});

describe("computeDuel", () => {
  const index = computeDuelRankIndex(rows);
  const duel = computeDuel(side(A, "Alfa"), side(B, "Beta"), index);

  it("counts common editions and the score (ties separately)", () => {
    assert.deepEqual(duel.common, [2000, 2001, 2002]);
    assert.deepEqual(duel.score, { a: 1, b: 1, ties: 1 });
    assert.deepEqual(duel.lastCommon, { year: 2002, diff: -200, winner: "a" });
  });

  it("finds the closest and the biggest gap", () => {
    assert.deepEqual(duel.closest, { year: 2001, diff: 0, winner: "tie" });
    assert.deepEqual(duel.biggest, { year: 2002, diff: -200, winner: "a" });
  });

  it("summarizes each runner over all editions (PB over all years)", () => {
    assert.equal(duel.a.starts, 4);
    assert.equal(duel.a.pb, 1050);
    assert.equal(duel.a.pbYear, 2002);
    assert.equal(duel.a.first, 2000);
    assert.equal(duel.a.last, 2020);
    assert.equal(duel.a.average, Math.round((1200 + 1100 + 1050 + 1300) / 4));
    assert.equal(duel.b.categoryWins, 4);
    assert.equal(duel.b.categoryPodiums, 4);
    assert.equal(duel.a.sex, "M");
  });

  it("lists every edition of either runner with the gap only in common ones", () => {
    assert.deepEqual(
      duel.rows.map((row) => [row.year, row.diff]),
      [
        [2000, 50],
        [2001, 0],
        [2002, -200],
        [2003, null],
        [2020, null],
      ],
    );
    const r2000 = duel.rows[0];
    assert.equal(r2000.a?.age, 30);
    assert.equal(r2000.a?.categoryPlace, 2);
    assert.equal(r2000.a?.sexPlace, 3);
  });

  it("compares the runners at the same age", () => {
    // A (*1970) v 50 letech = 2020, B (*1950) v 50 letech = 2000.
    assert.deepEqual(duel.sameAge, [
      { age: 50, aYear: 2020, aTime: 1300, bYear: 2000, bTime: 1150, diff: 150 },
    ]);
    assert.deepEqual(duel.sameAgeScore, { a: 0, b: 1, ties: 0 });
  });

  it("allows a woman against a man and keeps each place within the own sex", () => {
    const mixed = computeDuel(side(W, "Žena"), side(A, "Muž"), index);
    assert.deepEqual(mixed.score, { a: 1, b: 1, ties: 0 });
    assert.equal(mixed.rows[0].a?.sexPlace, 1);
    assert.equal(mixed.rows[0].b?.sexPlace, 3);
    assert.equal(mixed.a.sex, "F");
  });

  it("handles runners who never met", () => {
    const never = computeDuel(side(X, "Ix"), side(B, "Beta"), {
      ...index,
    });
    assert.deepEqual(computeDuel(side(A, "A"), side(B, "B"), index).common.length, 3);
    const apart = computeDuel(
      { ...side(B, "Beta"), results: side(B, "Beta").results.filter((r) => r.year === 2003) },
      side(A, "Alfa"),
      index,
    );
    assert.deepEqual(apart.common, []);
    assert.deepEqual(apart.score, { a: 0, b: 0, ties: 0 });
    assert.equal(apart.lastCommon, null);
    assert.equal(apart.closest, null);
    assert.equal(apart.biggest, null);
    assert.equal(never.common.length, 1);
  });

  it("does not count a DNF as a common edition", () => {
    const withDnf = computeDuel(
      side(A, "Alfa"),
      side(B, "Beta", [{ year: 2020, categoryName: "C" }]),
      index,
    );
    assert.deepEqual(withDnf.common, [2000, 2001, 2002]);
    const r2020 = withDnf.rows.find((row) => row.year === 2020)!;
    assert.equal(r2020.diff, null);
    assert.deepEqual(r2020.bDnf, { year: 2020, categoryName: "C" });
  });
});

describe("helpers", () => {
  it("formats a span of editions", () => {
    assert.equal(yearSpan(1998, 2013), "1998–2013");
    assert.equal(yearSpan(2005, 2005), "2005");
  });

  it("accepts only 8-digit runner ids", () => {
    assert.equal(isDuelRunnerId("19460001"), true);
    assert.equal(isDuelRunnerId("1946001"), false);
    assert.equal(isDuelRunnerId("19460001x"), false);
    assert.equal(isDuelRunnerId("../admin"), false);
  });
});
