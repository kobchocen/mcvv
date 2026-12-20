import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { McvvDuelPage, type DuelCopy } from "@/components/templates/mcvv-duel-page";
import {
  computeDuel,
  computeDuelRankIndex,
  formatDuelTotalTime,
  type DuelDnf,
  type DuelRankRow,
  type DuelSideInput,
} from "./core";

// A (*1970) a B (*1950); stejný věk 30 a 31 let, společné ročníky podle zadaných výsledků.
const A = "19700001";
const B = "19500001";

function side(
  id: string,
  name: string,
  list: readonly [number, number][],
  dnf: readonly DuelDnf[] = [],
): DuelSideInput {
  return {
    id,
    name,
    dnf,
    results: list.map(([year, time]) => ({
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

function duelOf(a: DuelSideInput, b: DuelSideInput) {
  const rows: DuelRankRow[] = [a, b].flatMap((s) =>
    s.results.map((r) => ({
      runnerId: s.id,
      year: r.year,
      categoryId: r.categoryId,
      time: r.time,
    })),
  );
  return computeDuel(a, b, computeDuelRankIndex(rows));
}

const copy: DuelCopy = {
  scoreTitle: "Skóre",
  neverTitle: "Nikdy",
  neverHeading: "Nikdy",
  neverText: "Nikdy",
  commonYears: "Společné ročníky",
  scoreSummary: "Souhrn",
  lastCommon: null,
  ties: null,
  compareTitle: "Srovnání v číslech",
  pb: "Osobní rekord",
  pbNote: "",
  starts: "Starty",
  average: "Průměrný čas",
  podiums: "Bedna",
  podiumsNote: "",
  closest: null,
  closestNote: null,
  biggest: null,
  biggestNote: null,
  commonTotal: "Celkový čas (společné)",
  commonTotalNote: "rozdíl 4:18, rychlejší Alfa",
  yearsTotal: "Celkem (3)",
  sameAgeTotal: "Celkem (2)",
  tableTitle: "Ročník po ročníku",
  colYear: "Rok",
  colDiff: "Rozdíl",
  colFaster: "Rychlejší",
  placeNote: "",
  tie: "shodný čas",
  dnf: "DNF",
  sameAgeTitle: "Souboj ve stejném věku",
  sameAgeSummary: "",
  sameAgeNone: "Nic",
  colAge: "Věk",
};

function render(duel: ReturnType<typeof duelOf>, overrides: Partial<DuelCopy> = {}) {
  return renderToStaticMarkup(
    createElement(McvvDuelPage, { duel, copy: { ...copy, ...overrides } }),
  );
}

function tableOf(html: string, testId: string) {
  const start = html.indexOf(`data-testid="${testId}"`);
  assert.ok(start > 0, testId);
  return html.slice(start, html.indexOf("</table>", start));
}

describe("duel totals", () => {
  it("sums the common editions (3 common: A faster overall)", () => {
    const duel = duelOf(
      side(A, "Alfa", [
        [2000, 1200],
        [2001, 1100],
        [2002, 1050],
      ]),
      side(B, "Beta", [
        [2000, 1150],
        [2001, 1100],
        [2002, 1250],
      ]),
    );
    assert.deepEqual(duel.commonTotal, {
      aTime: 3350,
      bTime: 3500,
      diff: -150,
      winner: "a",
      count: 3,
    });
  });

  it("is null with 0 or 1 common edition", () => {
    const one = duelOf(side(A, "Alfa", [[2000, 1200]]), side(B, "Beta", [[2000, 1150]]));
    assert.deepEqual(one.common, [2000]);
    assert.equal(one.commonTotal, null);
    const none = duelOf(side(A, "Alfa", [[2020, 1200]]), side(B, "Beta", [[2003, 1150]]));
    assert.deepEqual(none.common, []);
    assert.equal(none.commonTotal, null);
  });

  it("shows the total from exactly 2 common editions", () => {
    const two = duelOf(
      side(A, "Alfa", [
        [2000, 1200],
        [2001, 1100],
      ]),
      side(B, "Beta", [
        [2000, 1150],
        [2001, 1000],
      ]),
    );
    assert.deepEqual(two.commonTotal, {
      aTime: 2300,
      bTime: 2150,
      diff: 150,
      winner: "b",
      count: 2,
    });
  });

  it("does not count a DNF or a missing start as a common edition", () => {
    const duel = duelOf(
      side(A, "Alfa", [
        [2000, 1200],
        [2001, 1100],
        [2002, 900],
      ]),
      side(
        B,
        "Beta",
        [
          [2000, 1150],
          [2001, 1100],
        ],
        [{ year: 2002, categoryName: "M" }],
      ),
    );
    assert.deepEqual(duel.commonTotal, {
      aTime: 2300,
      bTime: 2250,
      diff: 50,
      winner: "b",
      count: 2,
    });
    // Jediný společný ročník + DNF = stále jen 1 společný, součet se nezobrazí.
    const single = duelOf(
      side(A, "Alfa", [
        [2000, 1200],
        [2002, 900],
      ]),
      side(B, "Beta", [[2000, 1150]], [{ year: 2002, categoryName: "M" }]),
    );
    assert.equal(single.commonTotal, null);
  });

  it("marks an equal total as a tie", () => {
    const duel = duelOf(
      side(A, "Alfa", [
        [2000, 1200],
        [2001, 1100],
      ]),
      side(B, "Beta", [
        [2000, 1100],
        [2001, 1200],
      ]),
    );
    assert.equal(duel.commonTotal?.diff, 0);
    assert.equal(duel.commonTotal?.winner, "tie");
  });

  it("sums the same-age duels from 2 ages, otherwise null", () => {
    // A ve 30 a 31 letech (2000, 2001), B ve 30 a 31 letech (1980, 1981).
    const duel = duelOf(
      side(A, "Alfa", [
        [2000, 1100],
        [2001, 1200],
      ]),
      side(B, "Beta", [
        [1980, 1200],
        [1981, 1150],
      ]),
    );
    assert.deepEqual(
      duel.sameAge.map((row) => row.age),
      [30, 31],
    );
    assert.deepEqual(duel.sameAgeTotal, {
      aTime: 2300,
      bTime: 2350,
      diff: -50,
      winner: "a",
      count: 2,
    });
    const one = duelOf(side(A, "Alfa", [[2020, 1300]]), side(B, "Beta", [[2000, 1150]]));
    assert.equal(one.sameAge.length, 1);
    assert.equal(one.sameAgeTotal, null);
    const none = duelOf(side(A, "Alfa", [[2000, 1300]]), side(B, "Beta", [[2003, 1150]]));
    assert.equal(none.sameAge.length, 0);
    assert.equal(none.sameAgeTotal, null);
  });
});

describe("formatDuelTotalTime", () => {
  it("keeps M:SS under an hour like formatRaceTime", () => {
    assert.equal(formatDuelTotalTime(754), "12:34");
    assert.equal(formatDuelTotalTime(258), "4:18");
    assert.equal(formatDuelTotalTime(3599), "59:59");
    assert.equal(formatDuelTotalTime(0), "0:00");
  });

  it("switches to H:MM:SS from one hour", () => {
    assert.equal(formatDuelTotalTime(3600), "1:00:00");
    assert.equal(formatDuelTotalTime(10 * 35 * 60), "5:50:00");
    assert.equal(formatDuelTotalTime(3912), "1:05:12");
    assert.equal(formatDuelTotalTime(36000 + 65), "10:01:05");
  });
});

describe("duel totals UI", () => {
  const duel = duelOf(
    side(A, "Alfa", [
      [2000, 1100],
      [2001, 1200],
      [2002, 1250],
    ]),
    side(B, "Beta", [
      [1980, 1200],
      [1981, 1150],
      [2000, 1150],
      [2001, 1300],
      [2002, 1250],
    ]),
  );

  it("adds the total time row to the comparison with a colored note", () => {
    const html = render(duel);
    assert.ok(html.includes("Celkový čas (společné)"));
    assert.match(html, /data-testid="duel-common-total-note"[^>]*>rozdíl 4:18, rychlejší Alfa</);
    assert.ok(html.includes(formatDuelTotalTime(duel.commonTotal!.aTime)));
  });

  it("adds a totals footer to year-by-year with the 5th column kept", () => {
    const table = tableOf(render(duel), "duel-years");
    const foot = table.slice(table.indexOf("<tfoot"));
    assert.ok(foot.startsWith("<tfoot"));
    assert.ok(foot.includes("Celkem (3)"));
    assert.equal((foot.match(/<td/g) ?? []).length, 5);
    assert.ok(foot.includes("hidden px-3 py-2 sm:table-cell"));
    assert.ok(foot.includes("border-t-2 border-race-line"));
  });

  it("adds a totals footer to the same-age table (4 columns)", () => {
    const table = tableOf(render(duel), "duel-same-age");
    const foot = table.slice(table.indexOf("<tfoot"));
    assert.ok(foot.startsWith("<tfoot"));
    assert.ok(foot.includes("Celkem (2)"));
    assert.equal((foot.match(/<td/g) ?? []).length, 4);
  });

  it("colors the total difference by the faster runner, muted on a tie", () => {
    const fasterB = duelOf(
      side(A, "Alfa", [
        [2000, 1300],
        [2001, 1300],
      ]),
      side(B, "Beta", [
        [2000, 1200],
        [2001, 1200],
      ]),
    );
    assert.equal(fasterB.commonTotal?.winner, "b");
    assert.match(
      tableOf(render(fasterB), "duel-years"),
      /duel-total-diff" class="[^"]*text-blue-600 dark:text-blue-400|class="[^"]*text-blue-600 dark:text-blue-400[^"]*" data-testid="duel-total-diff"/,
    );
    const tie = duelOf(
      side(A, "Alfa", [
        [2000, 1200],
        [2001, 1100],
      ]),
      side(B, "Beta", [
        [2000, 1100],
        [2001, 1200],
      ]),
    );
    const foot = tableOf(render(tie), "duel-years");
    assert.match(foot, /text-race-muted[^"]*" data-testid="duel-total-diff"/);
  });

  it("hides totals when there is nothing to sum", () => {
    const one = duelOf(side(A, "Alfa", [[2000, 1200]]), side(B, "Beta", [[2000, 1150]]));
    const html = render(one, { yearsTotal: null, sameAgeTotal: null });
    assert.ok(!html.includes("Celkový čas (společné)"));
    assert.ok(!html.includes("<tfoot"));
  });

  it("has the new texts in all 5 languages", () => {
    for (const locale of ["cs", "en", "de", "pl", "uk"]) {
      const json = JSON.parse(readFileSync(`src/i18n/locales/${locale}/common.json`, "utf8"));
      assert.equal(typeof json.Runner.duel.commonTotal, "string", locale);
      assert.match(json.Runner.duel.totalRow, /\{count\}/, locale);
    }
  });
});
