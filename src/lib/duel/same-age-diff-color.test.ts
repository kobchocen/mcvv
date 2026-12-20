import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { computeDuel, computeDuelRankIndex, winnerOf, type DuelRankRow } from "./core";

const read = (file: string) => readFileSync(file, "utf8").replace(/\s+/g, " ");

// A (*1970) a B (*1950): stejný věk 30, 31 a 32 let.
const A = "19700001";
const B = "19500001";
const results: Record<string, [number, number][]> = {
  [A]: [
    [2000, 1100], // věk 30: rychlejší A
    [2001, 1200], // věk 31: rychlejší B
    [2002, 1150], // věk 32: shoda
  ],
  [B]: [
    [1980, 1200],
    [1981, 1100],
    [1982, 1150],
  ],
};

const rows: DuelRankRow[] = Object.entries(results).flatMap(([runnerId, list]) =>
  list.map(([year, time]) => ({ runnerId, year, categoryId: "M", time })),
);

function side(id: string) {
  return {
    id,
    name: id,
    dnf: [],
    results: results[id].map(([year, time]) => ({
      year,
      time,
      categoryId: "M",
      categoryName: "M",
      clubKey: "CHC",
      clubName: "K.O.B. Choceň",
      clubSlug: "chc",
    })),
  };
}

test("same-age diff sign: negative = faster A, positive = faster B, zero = tie", () => {
  const duel = computeDuel(side(A), side(B), computeDuelRankIndex(rows));
  assert.deepEqual(
    duel.sameAge.map((row) => [row.age, row.diff, winnerOf(row.diff)]),
    [
      [30, -100, "a"],
      [31, 100, "b"],
      [32, 0, "tie"],
    ],
  );
  assert.equal(winnerOf(-1), "a");
  assert.equal(winnerOf(1), "b");
  assert.equal(winnerOf(0), "tie");
});

test("duel same-age table colors the diff by the faster runner like year-by-year", () => {
  const page = read("src/components/templates/mcvv-duel-page.tsx");
  const start = page.indexOf('data-testid="duel-same-age"');
  assert.ok(start > 0);
  const table = page.slice(start, page.indexOf("</table>", start));
  assert.match(
    table,
    /const winner: DuelWinner = row\.diff < 0 \? "a" : row\.diff > 0 \? "b" : "tie";/,
  );
  assert.match(
    table,
    /<td className="px-2 py-1\.5 text-right whitespace-nowrap"> <span className=\{winner !== "tie" \? DUEL_COLOR\[winner\] : "text-race-muted"\}\s*> \{formatRaceTime\(Math\.abs\(row\.diff\)\)\} <\/span> <\/td>/,
  );
});

test("year-by-year diff uses the same colors", () => {
  const page = read("src/components/templates/mcvv-duel-page.tsx");
  assert.match(page, /winner && winner !== "tie" \? DUEL_COLOR\[winner\] : ""/);
  const colors = read("src/components/templates/mcvv-duel-page.tsx");
  assert.match(colors, /a: "text-race-accent", b: "text-blue-600 dark:text-blue-400",/);
});
