import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  START_LIST_NO_CLUB,
  applyStartListTableView,
  filterStartListTable,
  isStartListTableSort,
  nextStartListTableDirection,
  parseStartListCategoryFilter,
  parseStartListClubFilter,
  parseStartListTableDirection,
  parseStartListTableSort,
  sortStartListTable,
  startListCategoryOptions,
  startListClubOptions,
  startListNoteText,
  startListTableDirectionQuery,
  type StartListTableItem,
} from "./startlist-table-core";

const row = (
  partial: Partial<StartListTableItem> & Pick<StartListTableItem, "runnerId" | "name">,
): StartListTableItem => ({
  birthYear: "1980",
  clubId: "CHC",
  clubName: "K.O.B. Choceň",
  categoryId: "A",
  categoryName: "A muži",
  registrationId: 1,
  bib: 1,
  startSeconds: 10 * 3600,
  lastYearTime: null,
  personalBest: null,
  locked: false,
  note: null,
  registrationNote: null,
  specialKind: null,
  ...partial,
});

const ROWS: StartListTableItem[] = [
  row({
    runnerId: "r1",
    name: "Černý Jan",
    bib: 21,
    startSeconds: 10 * 3600 + 21 * 15,
    clubId: "CHC",
    clubName: "K.O.B. Choceň",
    categoryId: "A",
    categoryName: "A muži",
    registrationId: 10,
    birthYear: "1975",
    lastYearTime: 2100,
    personalBest: 2000,
    locked: true,
    note: "alergie",
    specialKind: "early",
  }),
  row({
    runnerId: "r2",
    name: "Novák Adam",
    bib: 5,
    startSeconds: 10 * 3600 + 5 * 15,
    clubId: "ACH",
    clubName: "AC Choceň",
    categoryId: "B",
    categoryName: "B muži",
    registrationId: 3,
    birthYear: "1990",
    personalBest: 1800,
  }),
  row({
    runnerId: "r3",
    name: "Šimek Petr",
    bib: null,
    startSeconds: null,
    clubId: "000",
    clubName: "-",
    categoryId: "A",
    categoryName: "A muži",
    registrationId: 7,
    birthYear: "1960",
    lastYearTime: 2500,
    note: null,
    registrationNote: "doplatek",
    specialKind: "with",
  }),
  row({
    runnerId: "r4",
    name: "Dvořáková Eva",
    bib: 12,
    startSeconds: 10 * 3600 + 12 * 15,
    clubId: "ZLN",
    clubName: "Zlín",
    categoryId: "F",
    categoryName: "F ženy",
    registrationId: 2,
    birthYear: "1988",
  }),
];

describe("parseStartListTableSort / direction", () => {
  it("accepts known columns and falls back to bib ascending", () => {
    assert.equal(parseStartListTableSort("jmeno"), "jmeno");
    assert.equal(parseStartListTableSort("cas"), "cas");
    assert.equal(parseStartListTableSort("cislo"), "cislo");
    assert.equal(parseStartListTableSort("drop table"), "cislo");
    assert.equal(parseStartListTableSort(undefined), "cislo");
    assert.ok(isStartListTableSort("poznamka"));
    assert.ok(!isStartListTableSort("foo"));
  });

  it("parses smer and omits the default from the query", () => {
    assert.equal(parseStartListTableDirection(undefined, "cislo"), "asc");
    assert.equal(parseStartListTableDirection(undefined, "zamek"), "desc");
    assert.equal(parseStartListTableDirection("sestupne", "cislo"), "desc");
    assert.equal(parseStartListTableDirection("vzestupne", "zamek"), "asc");
    assert.equal(startListTableDirectionQuery("cislo", "asc"), undefined);
    assert.equal(startListTableDirectionQuery("cislo", "desc"), "sestupne");
    assert.equal(startListTableDirectionQuery("zamek", "desc"), undefined);
    assert.equal(startListTableDirectionQuery("zamek", "asc"), "vzestupne");
  });

  it("toggles the active column and uses the default on a new one", () => {
    assert.equal(nextStartListTableDirection("jmeno", "cislo", "asc"), "asc");
    assert.equal(nextStartListTableDirection("cislo", "cislo", "asc"), "desc");
    assert.equal(nextStartListTableDirection("cislo", "cislo", "desc"), "asc");
    assert.equal(nextStartListTableDirection("zamek", "cislo", "asc"), "desc");
  });
});

describe("startListNoteText / options / parse filters", () => {
  it("joins runner and registration notes", () => {
    assert.equal(startListNoteText({ note: "a", registrationNote: "b" }), "a · b");
    assert.equal(startListNoteText({ note: "a", registrationNote: null }), "a");
    assert.equal(startListNoteText({ note: null, registrationNote: null }), "");
  });

  it("lists present categories in catalog order and unique clubs in Czech", () => {
    assert.deepEqual(
      startListCategoryOptions(ROWS, [
        { id: "A", name: "A muži" },
        { id: "C", name: "C muži" },
        { id: "B", name: "B muži" },
        { id: "F", name: "F ženy" },
      ]).map((c) => c.id),
      ["A", "B", "F"],
    );
    const clubs = startListClubOptions(ROWS);
    assert.equal(clubs.hasNoClub, true);
    assert.deepEqual(
      clubs.clubs.map((c) => c.id),
      ["ACH", "CHC", "ZLN"],
    );
    assert.deepEqual(
      clubs.clubs.map((c) => c.name),
      ["AC Choceň", "K.O.B. Choceň", "Zlín"],
    );
  });

  it("ignores unknown category or club filters", () => {
    assert.equal(parseStartListCategoryFilter("A", ROWS), "A");
    assert.equal(parseStartListCategoryFilter("C", ROWS), "");
    assert.equal(parseStartListClubFilter("chc", ROWS), "CHC");
    assert.equal(parseStartListClubFilter(START_LIST_NO_CLUB, ROWS), START_LIST_NO_CLUB);
    assert.equal(parseStartListClubFilter("XXX", ROWS), "");
    assert.equal(
      parseStartListClubFilter(
        START_LIST_NO_CLUB,
        ROWS.filter((r) => r.runnerId !== "r3"),
      ),
      "",
    );
  });
});

describe("filterStartListTable", () => {
  it("filters by category, club, no-club and search (diacritics ignored)", () => {
    assert.deepEqual(
      filterStartListTable(ROWS, { categoryId: "A" }).map((r) => r.runnerId),
      ["r1", "r3"],
    );
    assert.deepEqual(
      filterStartListTable(ROWS, { club: "CHC" }).map((r) => r.runnerId),
      ["r1"],
    );
    assert.deepEqual(
      filterStartListTable(ROWS, { club: START_LIST_NO_CLUB }).map((r) => r.runnerId),
      ["r3"],
    );
    assert.deepEqual(
      filterStartListTable(ROWS, { q: "Cerny" }).map((r) => r.runnerId),
      ["r1"],
    );
    assert.deepEqual(
      filterStartListTable(ROWS, { q: "chocen" })
        .map((r) => r.runnerId)
        .sort(),
      ["r1", "r2"],
    );
    assert.deepEqual(
      filterStartListTable(ROWS, { q: "12" }).map((r) => r.runnerId),
      ["r4"],
    );
    assert.deepEqual(
      filterStartListTable(ROWS, { categoryId: "A", q: "simek" }).map((r) => r.runnerId),
      ["r3"],
    );
  });
});

describe("sortStartListTable", () => {
  it("sorts bibs numerically with empty values at the end in both directions", () => {
    assert.deepEqual(
      sortStartListTable(ROWS, "cislo", "asc").map((r) => r.runnerId),
      ["r2", "r4", "r1", "r3"],
    );
    assert.deepEqual(
      sortStartListTable(ROWS, "cislo", "desc").map((r) => r.runnerId),
      ["r1", "r4", "r2", "r3"],
    );
  });

  it("sorts start times by seconds and names/clubs/categories in Czech", () => {
    assert.deepEqual(
      sortStartListTable(ROWS, "cas", "asc").map((r) => r.runnerId),
      ["r2", "r4", "r1", "r3"],
    );
    assert.deepEqual(
      sortStartListTable(ROWS, "jmeno", "asc").map((r) => r.runnerId),
      ["r1", "r4", "r2", "r3"],
    );
    assert.deepEqual(
      sortStartListTable(ROWS, "klub", "asc").map((r) => r.runnerId),
      ["r2", "r1", "r4", "r3"],
    );
    assert.deepEqual(
      sortStartListTable(ROWS, "kategorie", "asc").map((r) => r.name),
      ["Černý Jan", "Šimek Petr", "Novák Adam", "Dvořáková Eva"],
    );
  });

  it("sorts times, lock and notes, keeping empty notes at the end", () => {
    assert.deepEqual(
      sortStartListTable(ROWS, "nasazeni", "asc").map((r) => r.runnerId),
      ["r1", "r3", "r4", "r2"],
    );
    assert.deepEqual(
      sortStartListTable(ROWS, "or", "asc").map((r) => r.runnerId),
      ["r2", "r1", "r4", "r3"],
    );
    assert.deepEqual(
      sortStartListTable(ROWS, "zamek", "desc").map((r) => r.runnerId),
      ["r1", "r4", "r2", "r3"],
    );
    assert.deepEqual(
      sortStartListTable(ROWS, "poznamka", "asc").map((r) => r.runnerId),
      ["r1", "r3", "r4", "r2"],
    );
  });

  it("composes filter and sort and does not mutate the input", () => {
    const original = ROWS.map((r) => r.runnerId);
    const visible = applyStartListTableView(ROWS, {
      categoryId: "A",
      sort: "jmeno",
      direction: "sestupne",
    });
    assert.deepEqual(
      visible.map((r) => r.runnerId),
      ["r3", "r1"],
    );
    assert.deepEqual(
      ROWS.map((r) => r.runnerId),
      original,
    );
  });
});
