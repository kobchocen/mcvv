import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { heroButtons, raceStartFor, resolveHeroPhase, resolveHeroSeason } from "./phase";

const race2026 = raceStartFor(new Date(Date.UTC(2026, 11, 6)), 2026);

describe("raceStartFor", () => {
  it("is 10:15 Europe/Prague on the edition date (CET = UTC+1 in December)", () => {
    assert.equal(race2026.toISOString(), "2026-12-06T09:15:00.000Z");
  });

  it("falls back to the first Sunday of December without an edition date", () => {
    assert.equal(raceStartFor(null, 2026).toISOString(), "2026-12-06T09:15:00.000Z");
    assert.equal(raceStartFor(undefined, 2027).toISOString(), "2027-12-05T09:15:00.000Z");
  });

  it("uses the edition zero (st_nula_s) instead of a fixed 10:15", () => {
    const zero930 = 9 * 3600 + 30 * 60;
    assert.equal(
      raceStartFor(new Date(Date.UTC(2026, 11, 6)), 2026, zero930).toISOString(),
      "2026-12-06T08:30:00.000Z",
    );
    assert.equal(raceStartFor(null, 2026, zero930 + 15).toISOString(), "2026-12-06T08:30:15.000Z");
  });

  it("respects daylight saving time (CEST = UTC+2) and the DST switch days", () => {
    assert.equal(
      raceStartFor(new Date(Date.UTC(2026, 5, 7)), 2026).toISOString(),
      "2026-06-07T08:15:00.000Z",
    );
    // 29 Mar 2026: clocks jump 02:00 -> 03:00, 10:15 is already CEST.
    assert.equal(
      raceStartFor(new Date(Date.UTC(2026, 2, 29)), 2026).toISOString(),
      "2026-03-29T08:15:00.000Z",
    );
    // 25 Oct 2026: clocks go back 03:00 -> 02:00, 10:15 is already CET.
    assert.equal(
      raceStartFor(new Date(Date.UTC(2026, 9, 25)), 2026).toISOString(),
      "2026-10-25T09:15:00.000Z",
    );
  });
});

describe("resolveHeroPhase", () => {
  const base = { raceStart: race2026, startlistPublished: false, resultsCount: 0 };

  it("A before the start list is published", () => {
    assert.equal(resolveHeroPhase({ ...base, now: new Date("2026-10-20T12:00:00Z") }), "A");
  });

  it("B once the start list is published and the race has not started", () => {
    assert.equal(
      resolveHeroPhase({
        ...base,
        startlistPublished: true,
        now: new Date("2026-12-05T20:00:00Z"),
      }),
      "B",
    );
  });

  it("switches to C exactly at 10:15:00 Prague time (10:14:59 is still before)", () => {
    const at = (iso: string, startlistPublished: boolean) =>
      resolveHeroPhase({ ...base, startlistPublished, now: new Date(iso) });
    // 10:14:59 Prague = 09:14:59Z
    assert.equal(at("2026-12-06T09:14:59.000Z", true), "B");
    assert.equal(at("2026-12-06T09:14:59.999Z", false), "A");
    // 10:15:00 Prague = 09:15:00Z
    assert.equal(at("2026-12-06T09:15:00.000Z", true), "C");
    assert.equal(at("2026-12-06T09:15:00.000Z", false), "C");
  });

  it("C lasts until results exist (days after the race too)", () => {
    assert.equal(resolveHeroPhase({ ...base, now: new Date("2026-12-20T12:00:00Z") }), "C");
  });

  it("D as soon as results exist, regardless of time or start list", () => {
    for (const now of ["2026-10-01T00:00:00Z", "2026-12-06T09:20:00Z"]) {
      assert.equal(
        resolveHeroPhase({
          ...base,
          startlistPublished: true,
          resultsCount: 1,
          now: new Date(now),
        }),
        "D",
      );
    }
  });

  it("DST boundary: summer edition switches at 08:15Z", () => {
    const raceStart = raceStartFor(new Date(Date.UTC(2026, 5, 7)), 2026);
    const at = (iso: string) => resolveHeroPhase({ ...base, raceStart, now: new Date(iso) });
    assert.equal(at("2026-06-07T08:14:59Z"), "A");
    assert.equal(at("2026-06-07T08:15:00Z"), "C");
  });
});

describe("heroButtons", () => {
  const counts = { entriesCount: 120, startlistCount: 250, resultsCount: 266 };

  it("A: Přihlášky (count) + Rozpis with countdown", () => {
    const b = heroButtons({ phase: "A", onlineResultsUrl: null, ...counts });
    assert.deepEqual(b.primary, { kind: "entries", href: "/prihlaseni-zavodnici", count: 120 });
    assert.deepEqual(b.secondary, { kind: "program", href: "/program" });
    assert.equal(b.showCountdown, true);
  });

  it("B: Startovka (count) + Pokyny, no countdown", () => {
    const b = heroButtons({ phase: "B", onlineResultsUrl: "https://x.cz", ...counts });
    assert.deepEqual(b.primary, { kind: "startlist", href: "/startovka", count: 250 });
    assert.deepEqual(b.secondary, { kind: "instructions", href: "/pokyny" });
    assert.equal(b.showCountdown, false);
  });

  it("C: emergency external online results URL when set, else own /vysledky/online", () => {
    const withUrl = heroButtons({
      phase: "C",
      onlineResultsUrl: "https://live.example/mcvv",
      ...counts,
    });
    assert.deepEqual(withUrl.primary, {
      kind: "onlineResults",
      href: "https://live.example/mcvv",
      external: true,
    });
    assert.deepEqual(withUrl.secondary, { kind: "instructions", href: "/pokyny" });
    const without = heroButtons({ phase: "C", onlineResultsUrl: null, ...counts });
    assert.deepEqual(without.primary, { kind: "onlineResults", href: "/vysledky/online" });
    assert.equal(without.showCountdown, false);
  });

  it("D: Výsledky (count) + Fotky when the year has public photos", () => {
    const b = heroButtons({
      phase: "D",
      onlineResultsUrl: "https://x.cz",
      hasYearPhotos: true,
      raceYear: 2026,
      ...counts,
    });
    assert.deepEqual(b.primary, { kind: "results", href: "/vysledky", count: 266 });
    assert.deepEqual(b.secondary, { kind: "gallery", href: "/fotogalerie", year: 2026 });
    assert.equal(b.showCountdown, false);
  });

  it("D: Výsledky (count) + Statistiky to section 04 when the year has no photos", () => {
    const b = heroButtons({
      phase: "D",
      onlineResultsUrl: null,
      hasYearPhotos: false,
      raceYear: 2026,
      ...counts,
    });
    assert.deepEqual(b.primary, { kind: "results", href: "/vysledky", count: 266 });
    assert.deepEqual(b.secondary, { kind: "stats", href: "#results" });
    assert.equal(b.showCountdown, false);
  });
});

describe("resolveHeroPhase – live window (#337)", () => {
  const raceStart = new Date("2026-12-06T09:15:00Z");
  const before = new Date("2026-12-06T08:00:00Z");
  const during = new Date("2026-12-06T10:00:00Z");
  const base = { raceStart, startlistPublished: true, resultsCount: 0 };
  it("manual open shows the online results before zero", () => {
    assert.equal(resolveHeroPhase({ ...base, now: before, liveWindow: "open" }), "C");
  });
  it("emergency close hides them during the race", () => {
    assert.equal(resolveHeroPhase({ ...base, now: during, liveWindow: "closed" }), "B");
    assert.equal(
      resolveHeroPhase({ ...base, now: during, liveWindow: "closed", startlistPublished: false }),
      "A",
    );
  });
  it("publication switches to results immediately", () => {
    assert.equal(resolveHeroPhase({ ...base, now: during, published: true }), "D");
  });
});

describe("resolveHeroSeason", () => {
  const jan = new Date("2026-12-31T23:00:00Z"); // 1. 1. 2027 00:00 Prague
  const dec = new Date("2026-12-31T22:59:59Z"); // 31. 12. 2026 23:59:59 Prague
  const sep = new Date("2027-08-31T22:00:00Z"); // 1. 9. 2027 00:00 Prague (CEST)

  it("without a next edition stays on the last year even if an older edition exists", () => {
    const s = resolveHeroSeason({
      now: jan,
      latestYear: 2026,
      latestEntriesStart: new Date("2026-08-31T22:00:00Z"),
      previousYear: 2025,
    });
    assert.equal(s.lastEditionYear, 2026);
    assert.equal(s.newEditionExists, false);
    assert.equal(s.nextEntriesStart, null);
    assert.equal(s.seasonYear, 2026);
  });

  it("during the season uses the current year once its entries have started", () => {
    const s = resolveHeroSeason({
      now: new Date("2026-10-20T12:00:00Z"),
      latestYear: 2026,
      latestEntriesStart: new Date("2026-08-31T22:00:00Z"),
      previousYear: 2025,
    });
    assert.equal(s.lastEditionYear, 2025);
    assert.equal(s.newEditionExists, true);
    assert.equal(s.seasonYear, 2026);
  });

  it("keeps A–D on the last held year until the new entries start", () => {
    const start = sep;
    const before = resolveHeroSeason({
      now: jan,
      latestYear: 2027,
      latestEntriesStart: start,
      previousYear: 2026,
    });
    assert.equal(before.lastEditionYear, 2026);
    assert.equal(before.newEditionExists, true);
    assert.equal(before.seasonYear, 2026);
    assert.equal(before.nextEntriesStart, start);
    const after = resolveHeroSeason({
      now: start,
      latestYear: 2027,
      latestEntriesStart: start,
      previousYear: 2026,
    });
    assert.equal(after.seasonYear, 2027);
    assert.equal(after.newEditionExists, true);
  });

  it("is still the 2026 season on 31 Dec even if 2027 already exists", () => {
    const s = resolveHeroSeason({
      now: dec,
      latestYear: 2027,
      latestEntriesStart: sep,
      previousYear: 2026,
    });
    assert.equal(s.seasonYear, 2026);
    assert.equal(s.lastEditionYear, 2026);
  });
});

describe("resolveHeroPhase – E", () => {
  const base = {
    raceStart: race2026,
    startlistPublished: true,
    resultsCount: 266,
    published: true,
    lastEditionYear: 2026,
  };
  // 31. 12. 2026 23:59:59 Prague = 22:59:59Z; 1. 1. 2027 00:00 Prague = 23:00:00Z
  const stillD = new Date("2026-12-31T22:59:59.000Z");
  const alreadyE = new Date("2026-12-31T23:00:00.000Z");
  const entriesStart = new Date("2027-08-31T22:00:00.000Z"); // 1. 9. 2027 00:00 Prague

  it("stays D through 31 Dec of the last edition year", () => {
    assert.equal(resolveHeroPhase({ ...base, now: stillD }), "D");
    assert.equal(resolveHeroPhase({ ...base, now: stillD, nextEntriesStart: entriesStart }), "D");
  });

  it("switches to E at 1 Jan when the next edition does not exist", () => {
    assert.equal(resolveHeroPhase({ ...base, now: alreadyE }), "E");
    assert.equal(resolveHeroPhase({ ...base, now: alreadyE, nextEntriesStart: null }), "E");
  });

  it("stays E until early/standard entries of the next edition start, then A follows", () => {
    assert.equal(resolveHeroPhase({ ...base, now: alreadyE, nextEntriesStart: entriesStart }), "E");
    assert.equal(
      resolveHeroPhase({
        ...base,
        now: new Date(entriesStart.getTime() - 1),
        nextEntriesStart: entriesStart,
      }),
      "E",
    );
    // From the start of entries the new edition is in A–D (here no results yet).
    assert.equal(
      resolveHeroPhase({
        raceStart: raceStartFor(new Date(Date.UTC(2027, 11, 5)), 2027),
        startlistPublished: false,
        resultsCount: 0,
        published: false,
        lastEditionYear: 2026,
        nextEntriesStart: entriesStart,
        now: entriesStart,
      }),
      "A",
    );
  });

  it("does not return E when lastEditionYear is omitted (legacy callers)", () => {
    assert.equal(
      resolveHeroPhase({
        raceStart: race2026,
        startlistPublished: true,
        resultsCount: 266,
        now: alreadyE,
      }),
      "D",
    );
  });
});

describe("heroButtons – E", () => {
  const counts = { entriesCount: 0, startlistCount: 0, resultsCount: 266 };

  it("E: Archiv výsledků + Rozpis nového ročníku when the next edition exists", () => {
    const b = heroButtons({
      phase: "E",
      onlineResultsUrl: null,
      newEditionExists: true,
      hasYearPhotos: true,
      raceYear: 2026,
      ...counts,
    });
    assert.deepEqual(b.primary, { kind: "resultsArchive", href: "/results" });
    assert.deepEqual(b.secondary, { kind: "programNew", href: "/program" });
    assert.equal(b.showCountdown, false);
  });

  it("E: Archiv výsledků + Fotky of the last year when no next edition and photos exist", () => {
    const b = heroButtons({
      phase: "E",
      onlineResultsUrl: null,
      newEditionExists: false,
      hasYearPhotos: true,
      raceYear: 2026,
      ...counts,
    });
    assert.deepEqual(b.primary, { kind: "resultsArchive", href: "/results" });
    assert.deepEqual(b.secondary, { kind: "gallery", href: "/fotogalerie", year: 2026 });
  });

  it("D/E: Fotky carries the photo count for the badge", () => {
    for (const phase of ["D", "E"] as const) {
      const b = heroButtons({
        phase,
        onlineResultsUrl: null,
        newEditionExists: false,
        hasYearPhotos: true,
        photosCount: 87,
        raceYear: 2026,
        ...counts,
      });
      assert.deepEqual(b.secondary, {
        kind: "gallery",
        href: "/fotogalerie",
        year: 2026,
        count: 87,
      });
    }
  });

  it("E: Archiv výsledků + Statistiky when no next edition and no photos", () => {
    const b = heroButtons({
      phase: "E",
      onlineResultsUrl: null,
      newEditionExists: false,
      hasYearPhotos: false,
      raceYear: 2026,
      ...counts,
    });
    assert.deepEqual(b.secondary, { kind: "stats", href: "#results" });
  });
});
