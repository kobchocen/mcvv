import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULT_START_MODEL } from "@/lib/race/start-time";

import { assessOnsiteBib, freeOnsiteBibs, suggestOnsiteBib } from "./onsite-bib-core";

const RANGES = [
  { categoryId: "A", bibFrom: 301, bibTo: 305 },
  { categoryId: "B", bibFrom: 306, bibTo: 320 },
  { categoryId: "K", bibFrom: 641, bibTo: 643 },
];
const base = {
  model: DEFAULT_START_MODEL,
  ranges: RANGES,
  champions: [400, 950],
};

describe("suggestOnsiteBib (#222)", () => {
  it("takes the lowest free bib in the category window", () => {
    const s = suggestOnsiteBib({ ...base, categoryId: "A", taken: new Set([301, 302, 304]) });
    assert.deepEqual(s, { bib: 303, series: 1, outsideCategory: false });
  });

  it("stays in the second start line for a 601+ category", () => {
    const s = suggestOnsiteBib({ ...base, categoryId: "K", taken: new Set([641]) });
    assert.deepEqual(s, { bib: 642, series: 2, outsideCategory: false });
  });

  it("full window: nearest free bib after it, same line, not in another window", () => {
    const s = suggestOnsiteBib({ ...base, categoryId: "K", taken: new Set([641, 642, 643]) });
    assert.deepEqual(s, { bib: 644, series: 2, outsideCategory: true });
    const a = suggestOnsiteBib({
      ...base,
      categoryId: "A",
      taken: new Set([301, 302, 303, 304, 305]),
    });
    // 306–320 je okno kategorie B → první volné před oknem A
    assert.deepEqual(a, { bib: 300, series: 1, outsideCategory: true });
  });

  it("never suggests a champion bib or a taken one", () => {
    const s = suggestOnsiteBib({
      model: DEFAULT_START_MODEL,
      ranges: [{ categoryId: "M", bibFrom: 399, bibTo: 401 }],
      champions: [400],
      categoryId: "M",
      taken: new Set([399]),
    });
    assert.equal(s?.bib, 401);
  });

  it("category without a range uses the first line", () => {
    const s = suggestOnsiteBib({ ...base, categoryId: "Z", taken: new Set([1, 2]) });
    assert.equal(s?.series, 1);
    assert.equal(s?.bib, 3);
  });

  it("on race day skips bibs starting too soon", () => {
    // 10:15 nula, interval 15 s → 301 startuje 11:30:00 SEČ = 10:30 UTC
    const raceDate = new Date(Date.UTC(2026, 11, 6));
    const s = suggestOnsiteBib({
      ...base,
      categoryId: "A",
      taken: new Set(),
      raceDate,
      now: new Date("2026-12-06T10:15:05Z"), // 11:15:05 → nejdřív 11:30:05
    });
    assert.equal(s?.bib, 302);
  });

  it("suggestion is consistent under a concurrent sale (re-pick sees the new taken bib)", () => {
    const taken = new Set([301]);
    const first = suggestOnsiteBib({ ...base, categoryId: "A", taken })!;
    taken.add(first.bib); // druhá pokladna mezitím uložila stejný návrh
    const second = suggestOnsiteBib({ ...base, categoryId: "A", taken })!;
    assert.notEqual(second.bib, first.bib);
  });
});

/** Okna kategorií ročníku 2026 (cis_mcvv_kateg / mcvv_kateg_rocnik). */
const RANGES_2026 = [
  { categoryId: "J", bibFrom: 41, bibTo: 90 },
  { categoryId: "E", bibFrom: 111, bibTo: 120 },
  { categoryId: "C", bibFrom: 131, bibTo: 190 },
  { categoryId: "B", bibFrom: 201, bibTo: 290 },
  { categoryId: "A", bibFrom: 301, bibTo: 380 },
  { categoryId: "K", bibFrom: 641, bibTo: 680 },
  { categoryId: "D", bibFrom: 691, bibTo: 710 },
  { categoryId: "F", bibFrom: 901, bibTo: 930 },
];

describe("A5: free bib list", () => {
  it("lists several free bibs in suggestion order, window first, then outside", () => {
    const list = freeOnsiteBibs(
      {
        model: DEFAULT_START_MODEL,
        ranges: RANGES_2026,
        champions: [400, 950],
        categoryId: "E",
        taken: new Set([111, 112, 113, 114, 115, 116, 117, 118, 119]),
      },
      4,
    );
    assert.deepEqual(
      list.map((row) => [row.bib, row.outsideCategory]),
      [
        [120, false],
        [121, true],
        [110, true],
        [122, true],
      ],
    );
  });
  it("first free bib equals suggestOnsiteBib", () => {
    const input = {
      model: DEFAULT_START_MODEL,
      ranges: RANGES_2026,
      champions: [400, 950],
      categoryId: "J",
      taken: new Set([41, 42]),
    };
    assert.equal(freeOnsiteBibs(input, 5)[0].bib, suggestOnsiteBib(input)?.bib);
    assert.equal(suggestOnsiteBib(input)?.bib, 43);
  });
});

describe("A5: assessOnsiteBib (UI and server)", () => {
  const ctx = {
    model: DEFAULT_START_MODEL,
    ranges: RANGES_2026,
    champions: [400, 950] as (number | null)[],
    taken: new Set([302]),
  };
  const ok = (bib: number, categoryId = "A", extra = {}) => {
    const result = assessOnsiteBib(bib, { ...ctx, categoryId, ...extra });
    assert.ok(result.ok, `${bib}: ${JSON.stringify(result)}`);
    return result;
  };
  it("free number in the own window: no warning, start time", () => {
    const result = ok(303);
    assert.deepEqual(result.warnings, []);
    assert.equal(result.outsideCategory, false);
    // 10:15:00 + 302 × 15 s = 11:30:30
    assert.equal(result.startSeconds, 10 * 3600 + 15 * 60 + 302 * 15);
  });
  it("hard errors: taken, champion, invalid", () => {
    assert.deepEqual(assessOnsiteBib(302, { ...ctx, categoryId: "A" }), {
      ok: false,
      error: "bib_taken",
    });
    assert.deepEqual(assessOnsiteBib(400, { ...ctx, categoryId: "A" }), {
      ok: false,
      error: "bib_champion",
    });
    for (const bib of [0, -1, 1.5, 10000, 1700]) {
      assert.deepEqual(assessOnsiteBib(bib, { ...ctx, categoryId: "A" }), {
        ok: false,
        error: "bib_invalid",
      });
    }
  });
  it("bib 41 for an adult man: it is the first bib of žáci (J) → warning", () => {
    const result = ok(41, "A");
    assert.deepEqual(result.warnings, ["other_category"]);
    assert.equal(result.otherCategoryId, "J");
    // pro žáka je 41 v pořádku
    assert.deepEqual(ok(41, "J").warnings, []);
    // obsazené 41 nejde uložit vůbec
    assert.deepEqual(assessOnsiteBib(41, { ...ctx, categoryId: "J", taken: new Set([41]) }), {
      ok: false,
      error: "bib_taken",
    });
  });
  it("warns: outside own window, other start line", () => {
    assert.deepEqual(ok(395).warnings, ["outside_category"]);
    assert.deepEqual(ok(645).warnings, ["other_series", "other_category"]);
    assert.deepEqual(ok(600).warnings, ["outside_category"]);
    assert.deepEqual(ok(645, "K").warnings, []);
  });
  it("category without a range: only other windows warn", () => {
    assert.deepEqual(ok(395, "Z").warnings, []);
    assert.deepEqual(ok(41, "Z").warnings, ["other_category"]);
  });
  it("race day: started / starting in less than 15 min", () => {
    const raceDate = new Date(Date.UTC(2026, 11, 6));
    // 303 startuje 11:30:30 SEČ = 10:30:30 UTC
    const at = (iso: string) => ({ raceDate, now: new Date(iso) });
    assert.deepEqual(ok(303, "A", at("2026-12-06T09:00:00Z")).warnings, []);
    assert.deepEqual(ok(303, "A", at("2026-12-06T10:20:00Z")).warnings, ["too_soon"]);
    assert.deepEqual(ok(303, "A", at("2026-12-06T10:31:00Z")).warnings, ["started"]);
  });
  it("every suggestion in the window passes without a confirmation", () => {
    for (const categoryId of ["J", "A", "K", "F"]) {
      const s = suggestOnsiteBib({ ...ctx, categoryId })!;
      assert.deepEqual(ok(s.bib, categoryId).warnings, [], categoryId);
    }
  });
});
