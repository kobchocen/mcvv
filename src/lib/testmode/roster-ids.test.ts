import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ClubNameRow } from "@/lib/clubs/core";
import { clubDictionary } from "@/lib/live/online-results-core";
import { liveTeamCompetition } from "@/lib/teams/live";

import { officialClubIdsByName, syntheticTestClubId, TEST_CLUB_ID, testClubId } from "./roster-ids";

const CATALOG: ClubNameRow[] = [
  { id: "CHC", year: 2026, name: "K.O.B. Choceň" },
  { id: "LPU", year: 2026, name: "Lokomotiva Pardubice" },
  { id: "216", year: 2018, name: "KOB Choceń" },
  { id: "ACH", year: 2025, name: "AC Choceň" },
  { id: "NM1", year: 2026, name: "TJ Nové Město na Moravě" },
  { id: "NM2", year: 2026, name: "TJ Nové Město na Moravě" },
];

describe("officialClubIdsByName", () => {
  it("prefers the unique official id in the race year, ignoring punctuation", () => {
    const ids = officialClubIdsByName(CATALOG, 2026);
    assert.equal(ids.get("kobchocen"), "CHC");
    assert.equal(ids.get("lokomotivapardubice"), "LPU");
  });

  it("falls back to a unique historical id when the name is absent from the race year", () => {
    const ids = officialClubIdsByName(CATALOG, 2026);
    assert.equal(ids.get("acchocen"), "ACH");
  });

  it("omits a name that maps to two ids in the preferred year", () => {
    const ids = officialClubIdsByName(CATALOG, 2026);
    assert.equal(ids.has("tjnovemestonamorave"), false);
  });
});

describe("testClubId", () => {
  const official = officialClubIdsByName(CATALOG, 2026);

  it("resolves a copied official club name to its cis_klub id", () => {
    assert.equal(testClubId("K.O.B. Choceň", official), "CHC");
    assert.equal(testClubId("kob chocen", official), "CHC");
    assert.equal(testClubId("Lokomotiva Pardubice", official), "LPU");
  });

  it("keeps the fictional TEST club and treats placeholders as no club", () => {
    assert.equal(testClubId("TEST", official), TEST_CLUB_ID);
    assert.equal(testClubId("Test", official), TEST_CLUB_ID);
    assert.equal(testClubId("-", official), "000");
    assert.equal(testClubId(null, official), "000");
    assert.equal(testClubId("neregistrovaný", official), "000");
  });

  it("uses a stable synthetic id when the name is unknown or ambiguous", () => {
    assert.equal(testClubId("AC Nová Ves", official), syntheticTestClubId("acnovaves"));
    assert.equal(
      testClubId("TJ Nové Město na Moravě", official),
      syntheticTestClubId("tjnovemestonamorave"),
    );
  });
});

describe("shadow-year team competition", () => {
  it("does not count every finisher as the first start-list club", () => {
    const official = officialClubIdsByName(CATALOG, 2026);
    // Names as stored on mcvv_test_start (the table has no club id column).
    const start = [
      { name: "Zábrš Michal", cat: "H", club: "K.O.B. Choceň", fin: 1500 },
      { name: "Švadlena Pavel", cat: "I", club: "K.O.B. Choceň", fin: 1510 },
      { name: "Doležal Tomáš", cat: "A", club: "K.O.B. Choceň", fin: 1515 },
      { name: "Novák Jan", cat: "A", club: "Lokomotiva Pardubice", fin: 1520 },
      { name: "Svoboda Petr", cat: "A", club: "Lokomotiva Pardubice", fin: 1530 },
      { name: "Dvořáková Eva", cat: "F", club: "Lokomotiva Pardubice", fin: 1540 },
      { name: "Testová Bára", cat: "F", club: "TEST", fin: 1550 },
      { name: "Testový Cyril", cat: "A", club: "TEST", fin: 1560 },
      { name: "Orphan", cat: "A", club: "-", fin: 1570 },
    ];
    const mapped = start.map((row) => ({
      id: testClubId(row.club, official),
      name: row.club,
    }));
    const { clubs, indexOf } = clubDictionary(mapped);
    const competition = liveTeamCompetition({
      categories: [
        { id: "A", name: "muži" },
        { id: "F", name: "ženy" },
        { id: "H", name: "muži nad 40 let" },
        { id: "I", name: "muži nad 50 let" },
      ],
      clubs,
      runners: start.map((row, i) => ({
        cat: row.cat,
        name: row.name,
        fin: row.fin,
        club: indexOf(mapped[i]),
      })),
    });

    const all = [...competition.official, ...competition.unclassified];
    const chc = all.find((row) => row.clubId === "CHC");
    const lpu = all.find((row) => row.clubId === "LPU");
    const testers = all.find((row) => row.clubId === TEST_CLUB_ID);

    assert.equal(chc?.team, "K.O.B. Choceň");
    assert.equal(chc?.finishers, 3);
    assert.equal(lpu?.team, "Lokomotiva Pardubice");
    assert.equal(lpu?.finishers, 3);
    assert.equal(testers?.team, "TEST");
    assert.equal(testers?.finishers, 2);
    assert.equal(
      competition.official.some((row) => row.finishers === start.length),
      false,
    );
  });
});
