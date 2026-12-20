import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  canonicalDuelPair,
  computeDuel,
  computeDuelRankIndex,
  swapDuel,
  type DuelSideInput,
} from "./core";

const sideA: DuelSideInput = {
  id: "19750001",
  name: "Pavel Švadlena",
  results: [
    {
      year: 2026,
      time: 1200,
      categoryId: "M50",
      categoryName: "muži nad 50 let",
      clubKey: "chc",
      clubName: "K.O.B. Choceň",
      clubSlug: "kob-chocen",
    },
    {
      year: 2025,
      time: 1180,
      categoryId: "M50",
      categoryName: "muži nad 50 let",
      clubKey: "chc",
      clubName: "K.O.B. Choceň",
      clubSlug: "kob-chocen",
    },
    {
      year: 2024,
      time: 1150,
      categoryId: "M40",
      categoryName: "muži nad 40 let",
      clubKey: "chc",
      clubName: "K.O.B. Choceň",
      clubSlug: "kob-chocen",
    },
  ],
  dnf: [{ year: 2023, categoryName: "muži nad 40 let" }],
};

const sideB: DuelSideInput = {
  id: "19750002",
  name: "Lubomír Macháček",
  results: [
    {
      year: 2026,
      time: 1220,
      categoryId: "M50",
      categoryName: "muži nad 50 let",
      clubKey: "lpu",
      clubName: "OK Lokomotiva Pardubice",
      clubSlug: "lpu",
    },
    {
      year: 2025,
      time: 1180,
      categoryId: "M50",
      categoryName: "muži nad 50 let",
      clubKey: "lpu",
      clubName: "OK Lokomotiva Pardubice",
      clubSlug: "lpu",
    },
    {
      year: 2022,
      time: 1190,
      categoryId: "M40",
      categoryName: "muži nad 40 let",
      clubKey: "lpu",
      clubName: "OK Lokomotiva Pardubice",
      clubSlug: "lpu",
    },
  ],
  dnf: [],
};

const ranks = computeDuelRankIndex([
  { runnerId: "19750001", year: 2026, categoryId: "M50", time: 1200 },
  { runnerId: "19750002", year: 2026, categoryId: "M50", time: 1220 },
  { runnerId: "19750001", year: 2025, categoryId: "M50", time: 1180 },
  { runnerId: "19750002", year: 2025, categoryId: "M50", time: 1180 },
  { runnerId: "19750001", year: 2024, categoryId: "M40", time: 1150 },
  { runnerId: "19750002", year: 2022, categoryId: "M40", time: 1190 },
]);

test("canonicalDuelPair orders runner IDs symmetrically", () => {
  assert.deepEqual(canonicalDuelPair("19750001", "19750002"), {
    first: "19750001",
    second: "19750002",
    swapped: false,
  });
  assert.deepEqual(canonicalDuelPair("19750002", "19750001"), {
    first: "19750001",
    second: "19750002",
    swapped: true,
  });
});

test("swapDuel matches computeDuel(b, a, ranks) and survives JSON cache round trip", () => {
  const ab = computeDuel(sideA, sideB, ranks);
  const ba = computeDuel(sideB, sideA, ranks);
  const cachedAb = JSON.parse(JSON.stringify(ab));
  const swapped = swapDuel(cachedAb);

  assert.deepEqual(swapped, ba);
  // Žádná záporná nula (-0) u remízy v roce 2025.
  const tieRow = swapped.rows.find((row) => row.year === 2025);
  assert.ok(tieRow && Object.is(tieRow.diff, 0));
});

test("duel pair and sides use unstable_cache with STATS_CACHE_TAG", () => {
  const queries = readFileSync("src/lib/duel/queries.ts", "utf8");
  assert.match(queries, /\["duel-side-v1"\]/);
  assert.match(queries, /\["duel-pair-v1"\]/);
  assert.match(queries, /tags:\s*\[STATS_CACHE_TAG,\s*PHOTOS_CACHE_TAG\]/);
  const page = readFileSync("src/app/[locale]/bezec/[id]/souboj/[id2]/page.tsx", "utf8");
  assert.match(page, /loadDuelPageData\(id, id2\)/);
});
