import assert from "node:assert/strict";
import { test } from "node:test";

import {
  computeWrappedCard,
  formatDiff,
  formatTime,
  parseVariant,
  runnerForToken,
  wrappedTexts,
  cardName,
  wrappedToken,
  WRAPPED_TOKEN_RE,
} from "./core";

// Smyšlená data (žádní reální běžci).
const results = [
  { runnerId: "19900001", year: 2026, time: 1122, categoryId: "A" },
  { runnerId: "19900001", year: 2024, time: 1136, categoryId: "A" },
  { runnerId: "19900002", year: 2026, time: 1100, categoryId: "B" },
  { runnerId: "19905003", year: 2026, time: 1000, categoryId: "C" },
  { runnerId: "19900004", year: 2026, time: 1200, categoryId: "A" },
];
const cats = new Map([
  ["A", "Muži A"],
  ["B", "Muži B"],
]);

test("token: deterministický, nehádatelný formát, bez ID běžce, závislý na tajemství", () => {
  const t = wrappedToken("s1", 2026, "19900001");
  assert.match(t, WRAPPED_TOKEN_RE);
  assert.equal(t, wrappedToken("s1", 2026, "19900001"));
  assert.notEqual(t, wrappedToken("s2", 2026, "19900001"));
  assert.notEqual(t, wrappedToken("s1", 2027, "19900001"));
  assert.ok(!t.includes("19900001"));
  assert.equal(runnerForToken("s1", 2026, ["19900002", "19900001"], t), "19900001");
  assert.equal(runnerForToken("s2", 2026, ["19900001"], t), null);
  assert.equal(runnerForToken("s1", 2026, ["19900001"], "../etc"), null);
});

test("karta: pořadí zvlášť mezi muži, v kategorii, osobák, starty a km", () => {
  const card = computeWrappedCard({
    year: 2026,
    runnerId: "19900001",
    name: "Testovací Běžec",
    categoryNames: cats,
    results,
  })!;
  assert.equal(card.sexPlace, 2); // žena s 1000 s se nepočítá
  assert.equal(card.categoryPlace, 1);
  assert.equal(card.starts, 2);
  assert.equal(card.km, 8.6);
  assert.equal(card.pbKind, "new");
  assert.equal(card.pbDiff, -14);
  assert.equal(card.categoryName, "Muži A");
  assert.equal(card.nextEdition.date, "5. 12. 2027");
  assert.equal(wrappedTexts(card).prBig, "−0:14");
  assert.equal(wrappedTexts(card).prSub, "o 0:14 rychleji než 2024 (18:56)");
  assert.equal(wrappedTexts(card).sexLabel, "mezi muži");
});

test("karta: první start, bez výsledku v ročníku", () => {
  const card = computeWrappedCard({
    year: 2026,
    runnerId: "19905003",
    name: "X",
    categoryNames: cats,
    results,
  })!;
  assert.equal(card.pbKind, "first");
  assert.equal(card.sexPlace, 1);
  assert.equal(wrappedTexts(card).sexLabel, "mezi ženami");
  assert.equal(
    computeWrappedCard({
      year: 2025,
      runnerId: "19905003",
      name: "X",
      categoryNames: cats,
      results,
    }),
    null,
  );
});

test("formáty a styl", () => {
  assert.equal(formatTime(1122), "18:42");
  assert.equal(formatTime(3725), "62:05");
  assert.equal(cardName("Nováková Jana Marie"), "Jana Marie Nováková");
  assert.equal(formatDiff(31), "+0:31");
  assert.equal(parseVariant("c"), "C");
  assert.equal(parseVariant("Z"), "A");
});
