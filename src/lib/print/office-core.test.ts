import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildSignaturePages,
  categoryBirthYears,
  categoryYearsRows,
  formatKc,
  formatRaceDate,
  isOfficePrint,
  noteTotals,
  notesText,
  paymentState,
  competitionPlaces,
  prizeCategories,
  prizeList,
  prizeTotal,
  registrationKind,
  signatureBanner,
  splitNotes,
} from "./office-core";

const CATEGORIES = [
  { id: "A", name: "muži", age: 0, sex: "M", sort: 1 },
  { id: "B", name: "muži nad 40 let", age: 40, sex: "M", sort: 2 },
  { id: "C", name: "muži nad 50 let", age: 50, sex: "M", sort: 3 },
  { id: "E", name: "muži nad 70 let", age: 70, sex: "M", sort: 5 },
  { id: "F", name: "ženy", age: 0, sex: "F", sort: 6 },
  { id: "G", name: "ženy nad 40 let", age: 40, sex: "F", sort: 7 },
  { id: "J", name: "žáci", age: 14, sex: "M", sort: 10 },
  { id: "M", name: "dorostenky", age: 18, sex: "F", sort: 13 },
];

const SETTINGS_2026 = {
  finAdult1: 3000,
  finAdult2: 2000,
  finAdult3: 1000,
  finAdult4: 500,
  finAdult5: 200,
  finVet1: 500,
  finVet2: 300,
  finVet3: 200,
};

describe("prizeCategories", () => {
  it("gives adult prizes to open categories and veteran prizes to veterans, youth none", () => {
    const prizes = prizeCategories(CATEGORIES, SETTINGS_2026);
    assert.deepEqual(
      prizes.map((prize) => [prize.categoryId, prize.name, prize.amounts.length]),
      [
        ["A", "Muži", 5],
        ["F", "Ženy", 5],
        ["B", "Muži nad 40 let", 3],
        ["G", "Ženy nad 40 let", 3],
        ["C", "Muži nad 50 let", 3],
        ["E", "Muži nad 70 let", 3],
      ],
    );
  });

  it("stops at the first missing amount and drops categories without prizes", () => {
    const prizes = prizeCategories(CATEGORIES, {
      ...SETTINGS_2026,
      finAdult4: null,
      finAdult5: 200,
      finVet1: 0,
    });
    assert.deepEqual(
      prizes.map((prize) => prize.amounts),
      [
        [3000, 2000, 1000],
        [3000, 2000, 1000],
      ],
    );
  });

  it("numbers the prizes and sums them (2026: 31 prizes, 20 400 Kč)", () => {
    const all = [
      ...CATEGORIES,
      { id: "D", name: "muži nad 60 let", age: 60, sex: "M", sort: 4 },
      { id: "H", name: "ženy nad 50 let", age: 50, sex: "F", sort: 8 },
      { id: "I", name: "ženy nad 60 let", age: 60, sex: "F", sort: 9 },
    ];
    const prizes = prizeList(prizeCategories(all, SETTINGS_2026));
    assert.equal(prizes.length, 31);
    assert.equal(prizeTotal(prizes), 20400);
    assert.deepEqual(prizes[0], {
      no: 1,
      categoryId: "A",
      category: "Muži",
      place: 1,
      amount: 3000,
    });
    assert.deepEqual(noteTotals(prizes), [
      [2000, 4],
      [1000, 4],
      [500, 9],
      [200, 16],
      [100, 7],
    ]);
  });
});

describe("notes", () => {
  it("splits amounts into banknotes greedily", () => {
    assert.deepEqual(splitNotes(3000), [
      [2000, 1],
      [1000, 1],
    ]);
    assert.deepEqual(splitNotes(300), [
      [200, 1],
      [100, 1],
    ]);
    assert.deepEqual(splitNotes(7000), [
      [5000, 1],
      [2000, 1],
    ]);
    assert.equal(notesText(400), "2×\u00A0200");
    assert.equal(notesText(3000), "2\u202F000 + 1\u202F000");
  });

  it("formats Kč with a narrow no-break space", () => {
    assert.equal(formatKc(20400), "20\u202F400\u00A0Kč");
    assert.equal(formatKc(200), "200\u00A0Kč");
  });
});

describe("categoryBirthYears", () => {
  it("returns the birth-year bound for the race year", () => {
    assert.equal(categoryBirthYears({ age: 0 }, 2026).text, "bez omezení");
    assert.deepEqual(categoryBirthYears({ age: 14 }, 2026), {
      bornFrom: 2012,
      bornTo: null,
      text: "2012 a mladší",
    });
    assert.deepEqual(categoryBirthYears({ age: 40 }, 2026), {
      bornFrom: null,
      bornTo: 1986,
      text: "1986 a starší",
    });
  });

  it("builds rows in category order with bibs, runner counts and prizes", () => {
    const rows = categoryYearsRows(
      CATEGORIES.map((category) => ({ ...category, bibFrom: 1, bibTo: 400 })),
      2026,
      new Map([["A", 120]]),
      prizeCategories(CATEGORIES, SETTINGS_2026),
    );
    assert.equal(rows[0].name, "Muži");
    assert.equal(rows[0].runners, 120);
    assert.equal(rows[0].bibs, "1–400");
    assert.deepEqual(rows[0].prizes, [3000, 2000, 1000, 500, 200]);
    assert.deepEqual(rows.find((row) => row.id === "J")?.prizes, []);
  });
});

describe("registrations", () => {
  it("derives the payment state", () => {
    assert.equal(paymentState(400, 400), "paid");
    assert.equal(paymentState(400, 200), "partial");
    assert.equal(paymentState(400, 0), "unpaid");
    assert.equal(paymentState(400, 600), "overpaid");
    assert.equal(paymentState(0, 0), "free");
  });

  it("labels the registration kind", () => {
    const base = { organizerId: 1, onsite: false, runners: 1 };
    assert.equal(registrationKind({ ...base, id: 1 }), "Pořadatelé");
    assert.equal(registrationKind({ ...base, id: 5, onsite: true }), "Na místě");
    assert.equal(registrationKind({ ...base, id: 5, runners: 3 }), "Hromadná");
    assert.equal(registrationKind({ ...base, id: 5 }), "Jednotlivec");
  });

  it("formats the race date and validates report ids", () => {
    assert.equal(formatRaceDate(new Date(Date.UTC(2026, 11, 6))), "neděle 6. 12. 2026");
    assert.equal(formatRaceDate(null), "");
    assert.equal(isOfficePrint("podpisy"), true);
    assert.equal(isOfficePrint("obalka"), true);
    assert.equal(isOfficePrint("poukazky"), false);
    assert.equal(isOfficePrint("cisla"), false);
    assert.equal(isOfficePrint(null), false);
  });
});

describe("signature sheet", () => {
  it("builds the banner like last year’s sample", () => {
    assert.equal(
      signatureBanner(2026, "neděle 6. 12. 2026"),
      "MCVV 2026 · neděle 6. 12. 2026 · Velká Veranda",
    );
  });

  it("uses competition places (1, 2, 2, 4) like official and live results", () => {
    assert.deepEqual(competitionPlaces([100, 200, 200, 300]), [1, 2, 2, 4]);
    assert.deepEqual(competitionPlaces([50, 50, 50]), [1, 1, 1]);
    assert.deepEqual(competitionPlaces([300, 100, 200]), [3, 1, 2]);
    assert.deepEqual(competitionPlaces([]), []);
  });

  it("shares a place and its prize on a tie, skips the next place, and ranks each category alone", () => {
    const all = [
      ...CATEGORIES,
      { id: "D", name: "muži nad 60 let", age: 60, sex: "M", sort: 4 },
      { id: "H", name: "ženy nad 50 let", age: 50, sex: "F", sort: 8 },
      { id: "I", name: "ženy nad 60 let", age: 60, sex: "F", sort: 9 },
    ];
    const groups = prizeCategories(all, SETTINGS_2026);
    const pages = buildSignaturePages(groups, [
      { categoryId: "A", time: 900, name: "Druhý Petr", club: "SK" },
      { categoryId: "A", time: 880, name: "První Jan", club: "SK" },
      { categoryId: "A", time: 900, name: "Třetí Tomáš", club: "SK" },
      { categoryId: "A", time: 950, name: "Čtvrtý Jan", club: "SK" },
      { categoryId: "B", time: 1000, name: "Veterán A", club: "" },
      { categoryId: "B", time: 1100, name: "Veterán B", club: "" },
      { categoryId: "B", time: 1200, name: "Veterán C", club: "" },
      { categoryId: "B", time: 1200, name: "Veterán D", club: "" },
      { categoryId: "F", time: 900, name: "První Lucie", club: "SK" },
      { categoryId: "J", time: 700, name: "Žák", club: "" },
    ]);
    assert.deepEqual(
      pages.map((page) => [page.sex, page.blocks.map((block) => block.categoryId).join("")]),
      [
        ["M", "AB"],
        ["F", "F"],
      ],
    );
    const men = pages[0].blocks;
    // Open men: 1., 2., 2., 4. — 3. místo (1000 Kč) se přeskočí.
    assert.deepEqual(
      men[0].rows.map((row) => [row.place, row.amount, row.name]),
      [
        [1, 3000, "První Jan"],
        [2, 2000, "Druhý Petr"],
        [2, 2000, "Třetí Tomáš"],
        [4, 500, "Čtvrtý Jan"],
      ],
    );
    // Muži nad 40 let: shoda na posledním odměněném místě přidá řádek, oba berou 3. odměnu.
    assert.equal(men[1].categoryId, "B");
    assert.deepEqual(
      men[1].rows.map((row) => [row.place, row.amount, row.name]),
      [
        [1, 500, "Veterán A"],
        [2, 300, "Veterán B"],
        [3, 200, "Veterán C"],
        [3, 200, "Veterán D"],
      ],
    );
    // Stejný čas jako muži, ale ženy mají vlastní pořadí i odměnu.
    assert.deepEqual(
      pages[1].blocks[0].rows.map((row) => [row.place, row.amount, row.name]),
      [[1, 3000, "První Lucie"]],
    );
    const blank = buildSignaturePages(groups, null);
    assert.deepEqual(
      blank.map((page) => page.blocks.map((block) => [block.categoryId, block.rows.length])),
      [
        [
          ["A", 5],
          ["B", 3],
          ["C", 3],
          ["D", 3],
          ["E", 3],
        ],
        [
          ["F", 5],
          ["G", 3],
          ["H", 3],
          ["I", 3],
        ],
      ],
    );
    assert.ok(
      blank.every((page) =>
        page.blocks.every((block) =>
          block.rows.every((row, index) => row.name === null && row.place === index + 1),
        ),
      ),
    );
  });
});
