import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULT_START_MODEL } from "@/lib/race/start-time";

import {
  ONSITE_MIN_LEAD_MINUTES,
  ONSITE_MIN_LEAD_SECONDS,
  assessOnsiteBib,
  freeOnsiteBibs,
  onsiteMinLeadMinutes,
  onsiteMinLeadSecondsFromMin,
  parseOnsiteMinLeadMin,
  suggestOnsiteBib,
} from "./onsite-bib-core";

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

  it("on race day skips bibs starting sooner than the 30 min lead", () => {
    // 10:15 nula, interval 15 s → 301 startuje 11:30:00 SEČ = 10:30 UTC
    const raceDate = new Date(Date.UTC(2026, 11, 6));
    const s = suggestOnsiteBib({
      ...base,
      categoryId: "A",
      taken: new Set(),
      raceDate,
      now: new Date("2026-12-06T10:00:05Z"), // 11:00:05 → nejdřív 11:30:05
    });
    assert.equal(s?.bib, 302);
  });

  it("the same 30 min rule applies before 9:45 for regular starters", () => {
    // Čísla 1–40 jsou pořadatelé (nula 7:45). První běžecký start je 41 v 10:25 SEČ.
    const raceDate = new Date(Date.UTC(2026, 11, 6));
    const input = {
      model: DEFAULT_START_MODEL,
      ranges: [{ categoryId: "J", bibFrom: 41, bibTo: 90 }],
      champions: [] as number[],
      categoryId: "J",
      taken: new Set<number>(),
      raceDate,
    };
    // 9:44 SEČ → odstup 41 min, 41 ještě vyhovuje
    assert.equal(suggestOnsiteBib({ ...input, now: new Date("2026-12-06T08:44:00Z") })?.bib, 41);
    // 9:56 SEČ → nejdřív 10:26:00; 41–44 jsou moc brzy, 45 startuje 10:26:00
    assert.equal(suggestOnsiteBib({ ...input, now: new Date("2026-12-06T08:56:00Z") })?.bib, 45);
  });

  it("outside race day (no raceDate) does not apply the lead filter", () => {
    const s = suggestOnsiteBib({
      ...base,
      categoryId: "A",
      taken: new Set(),
      now: new Date("2026-12-06T12:00:00Z"),
    });
    assert.equal(s?.bib, 301);
  });

  it("returns no suggestion when every remaining start is closer than the lead", () => {
    const raceDate = new Date(Date.UTC(2026, 11, 6));
    const s = suggestOnsiteBib({
      ...base,
      categoryId: "A",
      taken: new Set(),
      raceDate,
      now: new Date("2026-12-06T16:00:00Z"), // 17:00 SEČ, starty dávno skončily
    });
    assert.equal(s, null);
    assert.deepEqual(
      freeOnsiteBibs({
        ...base,
        categoryId: "A",
        taken: new Set(),
        raceDate,
        now: new Date("2026-12-06T16:00:00Z"),
      }),
      [],
    );
  });

  it("minLeadSeconds override can tighten or relax the default 30 min", () => {
    const raceDate = new Date(Date.UTC(2026, 11, 6));
    const input = {
      ...base,
      categoryId: "A",
      taken: new Set<number>(),
      raceDate,
      now: new Date("2026-12-06T10:00:05Z"), // 11:00:05; 301 startuje 11:30:00
    };
    assert.equal(suggestOnsiteBib({ ...input, minLeadSeconds: 30 * 60 })?.bib, 302);
    assert.equal(suggestOnsiteBib({ ...input, minLeadSeconds: 15 * 60 })?.bib, 301);
    assert.equal(ONSITE_MIN_LEAD_SECONDS, 30 * 60);
    assert.equal(ONSITE_MIN_LEAD_MINUTES, 30);
  });

  it("edition setting is passed through as minLeadSeconds (fallback 30)", () => {
    const raceDate = new Date(Date.UTC(2026, 11, 6));
    const input = {
      ...base,
      categoryId: "A",
      taken: new Set<number>(),
      raceDate,
      now: new Date("2026-12-06T10:00:05Z"), // 11:00:05; 301 startuje 11:30:00
    };
    assert.equal(
      suggestOnsiteBib({ ...input, minLeadSeconds: onsiteMinLeadSecondsFromMin(15) })?.bib,
      301,
    );
    assert.equal(
      suggestOnsiteBib({ ...input, minLeadSeconds: onsiteMinLeadSecondsFromMin(30) })?.bib,
      302,
    );
    assert.equal(
      suggestOnsiteBib({ ...input, minLeadSeconds: onsiteMinLeadSecondsFromMin(45) })?.bib,
      362,
    );
    assert.equal(
      suggestOnsiteBib({ ...input, minLeadSeconds: onsiteMinLeadSecondsFromMin(null) })?.bib,
      302,
    );
    const at = { raceDate, now: new Date("2026-12-06T10:05:00Z") }; // 25,5 min do startu 303
    const tooSoon = assessOnsiteBib(303, {
      ...base,
      categoryId: "A",
      taken: new Set(),
      ...at,
      minLeadSeconds: onsiteMinLeadSecondsFromMin(30),
    });
    const allowed = assessOnsiteBib(303, {
      ...base,
      categoryId: "A",
      taken: new Set(),
      ...at,
      minLeadSeconds: onsiteMinLeadSecondsFromMin(15),
    });
    assert.ok(tooSoon.ok);
    assert.deepEqual(tooSoon.ok ? tooSoon.warnings : [], ["too_soon"]);
    assert.ok(allowed.ok);
    assert.deepEqual(allowed.ok ? allowed.warnings : [], []);
  });

  it("parses and normalizes the edition lead field", () => {
    assert.equal(onsiteMinLeadMinutes(30), 30);
    assert.equal(onsiteMinLeadMinutes(0), 0);
    assert.equal(onsiteMinLeadMinutes(120), 120);
    assert.equal(onsiteMinLeadMinutes(121), 30);
    assert.equal(onsiteMinLeadMinutes(-1), 30);
    assert.equal(onsiteMinLeadMinutes(15.5), 30);
    assert.equal(onsiteMinLeadMinutes(null), 30);
    assert.equal(onsiteMinLeadMinutes(undefined), 30);
    assert.equal(onsiteMinLeadSecondsFromMin(15), 15 * 60);
    assert.equal(onsiteMinLeadSecondsFromMin(null), 30 * 60);
    assert.equal(parseOnsiteMinLeadMin(""), null);
    assert.equal(parseOnsiteMinLeadMin("  "), null);
    assert.equal(parseOnsiteMinLeadMin("0"), 0);
    assert.equal(parseOnsiteMinLeadMin("30"), 30);
    assert.equal(parseOnsiteMinLeadMin("120"), 120);
    assert.equal(parseOnsiteMinLeadMin("121"), undefined);
    assert.equal(parseOnsiteMinLeadMin("-1"), undefined);
    assert.equal(parseOnsiteMinLeadMin("abc"), undefined);
    assert.equal(parseOnsiteMinLeadMin("30.5"), undefined);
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
  it("race day: started / starting in less than 30 min (exact 30 min is allowed)", () => {
    const raceDate = new Date(Date.UTC(2026, 11, 6));
    // 303 startuje 11:30:30 SEČ = 10:30:30 UTC
    const at = (iso: string) => ({ raceDate, now: new Date(iso) });
    assert.deepEqual(ok(303, "A", at("2026-12-06T09:00:00Z")).warnings, []);
    // přesně 30 min do startu = ještě vyhovuje
    assert.deepEqual(ok(303, "A", at("2026-12-06T10:00:30Z")).warnings, []);
    // 25,5 min do startu (dřív prošlo při 15 min) → too_soon
    assert.deepEqual(ok(303, "A", at("2026-12-06T10:05:00Z")).warnings, ["too_soon"]);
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

describe("rezerva čísel v Pokladně", () => {
  const reserve = new Set([303, 305]);
  const ctx = { ...base, categoryId: "A", reserve };

  it("nabízí jen nepoužitá čísla rezervy své kategorie", () => {
    const free = freeOnsiteBibs({ ...ctx, taken: new Set([301, 303]) }, 8);
    assert.deepEqual(
      free.map((row) => row.bib),
      [305],
    );
    assert.deepEqual(suggestOnsiteBib({ ...ctx, taken: new Set() }), {
      bib: 303,
      series: 1,
      outsideCategory: false,
    });
  });

  it("vyčerpaná rezerva = žádný návrh (ne číslo mimo rezervu)", () => {
    assert.equal(suggestOnsiteBib({ ...ctx, taken: new Set([303, 305]) }), null);
    assert.equal(suggestOnsiteBib({ ...ctx, reserve: new Set(), taken: new Set() }), null);
  });

  it("číslo mimo rezervu má varování not_reserved, číslo z rezervy ne", () => {
    const outside = assessOnsiteBib(302, { ...ctx, taken: new Set() });
    assert.ok(outside.ok && outside.warnings.includes("not_reserved"));
    const inside = assessOnsiteBib(303, { ...ctx, taken: new Set() });
    assert.ok(inside.ok && !inside.warnings.includes("not_reserved"));
  });

  it("obsazené číslo z rezervy je pořád tvrdá chyba", () => {
    const taken = assessOnsiteBib(303, { ...ctx, taken: new Set([303]) });
    assert.deepEqual(taken, { ok: false, error: "bib_taken" });
  });

  it("bez rezervy (null / test) se chová jako dřív, bez not_reserved", () => {
    const none = assessOnsiteBib(302, { ...base, categoryId: "A", taken: new Set() });
    assert.ok(none.ok && !none.warnings.includes("not_reserved"));
    const s = suggestOnsiteBib({ ...base, categoryId: "A", taken: new Set([301]), reserve: null });
    assert.equal(s?.bib, 302);
  });
});
