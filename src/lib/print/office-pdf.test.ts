import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadReceiptFonts } from "@/lib/receipts/fonts";

import { loadBibFonts } from "./bib-fonts";
import { buildSignaturePages, prizeCategories, signatureBanner } from "./office-core";
import { loadOfficialLogoPng } from "./official-logo";
import {
  renderAlphabetListPdf,
  renderCashEnvelopePdf,
  renderCategoriesPdf,
  renderPrizeSignaturesPdf,
  renderRegistrationsListPdf,
} from "./office-pdf";

function pages(pdf: Uint8Array): number {
  return (
    Buffer.from(pdf)
      .toString("latin1")
      .match(/\/Type \/Page\b/g) ?? []
  ).length;
}

const CATEGORIES = ["", " nad 40 let", " nad 50 let", " nad 60 let"].flatMap((suffix, index) => [
  {
    id: `M${index}`,
    name: `muži${suffix}`,
    age: index ? 30 + index * 10 : 0,
    sex: "M",
    sort: index,
  },
  {
    id: `F${index}`,
    name: `ženy${suffix}`,
    age: index ? 30 + index * 10 : 0,
    sex: "F",
    sort: 10 + index,
  },
]);
const SETTINGS = {
  finAdult1: 3000,
  finAdult2: 2000,
  finAdult3: 1000,
  finAdult4: 500,
  finAdult5: 200,
  finVet1: 500,
  finVet2: 300,
  finVet3: 200,
};
const META = {
  year: 2026,
  edition: 34,
  raceDate: "neděle 6. 12. 2026",
  place: "Choceň",
  generatedAt: new Date(Date.UTC(2026, 10, 29, 14)),
};

async function assets() {
  const fonts = { text: await loadReceiptFonts(), display: await loadBibFonts() };
  const logos = { dark: loadOfficialLogoPng("dark"), light: loadOfficialLogoPng("light") };
  return { fonts, logos };
}

const ROW = {
  bib: 12,
  time: "10:18:00",
  name: "Švadlena Pavel",
  birthYear: "1975",
  club: "K.O.B. Choceň",
  categoryName: "Muži nad 50 let",
  fee: 200,
};

describe("office prints", () => {
  it("fits the categories and the signature sheet on one A4 page each", async () => {
    const { fonts, logos } = await assets();
    const rows = CATEGORIES.map((category) => ({
      id: category.id,
      name: category.name,
      sex: category.sex,
      years: "bez omezení",
      bornFrom: null,
      bornTo: null,
      bibs: "1–400",
      runners: 3,
      prizes: [],
    }));
    assert.equal(pages(renderCategoriesPdf(rows, META, fonts, logos)), 1);
    const withSeventy = [
      ...CATEGORIES,
      { id: "M4", name: "muži nad 70 let", age: 70, sex: "M", sort: 4 },
      { id: "F4", name: "ženy nad 70 let", age: 70, sex: "F", sort: 14 },
    ];
    const sheetMeta = {
      ...META,
      banner: signatureBanner(META.year, META.raceDate),
      source: "Jména z oficiálních výsledků ročníku.",
    };
    const prizes = prizeCategories(withSeventy, SETTINGS);
    const filled = prizes.flatMap((category, categoryIndex) => {
      const base = 800 + categoryIndex * 80;
      const names =
        category.sex === "M"
          ? ["Kovář Jáchym", "Novák Petr", "Svoboda Tomáš", "Dvořák Jan", "Procházka Jiří"]
          : [
              "Nováková Lucie",
              "Svobodová Kateřina",
              "Dvořáková Šárka",
              "Černá Michaela",
              "Kučerová Žofie",
            ];
      // Open men: tie on 2nd (1., 2., 2., 4., 5.). Last veteran place adds a row.
      const times =
        category.categoryId === "M0"
          ? [base, base + 20, base + 20, base + 40, base + 60]
          : category.kind === "veteran"
            ? [base, base + 20, base + 40, base + 40]
            : [base, base + 20, base + 30, base + 40, base + 50];
      return times.map((time, index) => ({
        categoryId: category.categoryId,
        time,
        name: names[index]!,
        club: "K.O.B. Choceň",
      }));
    });
    const sheet = renderPrizeSignaturesPdf(
      buildSignaturePages(prizes, filled),
      sheetMeta,
      fonts,
      logos,
    );
    assert.equal(pages(sheet), 1);
    const openMen = buildSignaturePages(prizes, filled)[0]!.blocks[0]!.rows;
    assert.deepEqual(
      openMen.map((row) => [row.place, row.amount]),
      [
        [1, 3000],
        [2, 2000],
        [2, 2000],
        [4, 500],
        [5, 200],
      ],
    );
    assert.match(Buffer.from(sheet).toString("latin1"), /Identity-H/);
    assert.equal(
      pages(
        renderPrizeSignaturesPdf(
          buildSignaturePages(prizeCategories(withSeventy, SETTINGS), null),
          { ...sheetMeta, source: "Arch bez jmen, k ručnímu vyplnění." },
          fonts,
          logos,
        ),
      ),
      1,
    );
    assert.equal(
      pages(renderPrizeSignaturesPdf([], { ...META, banner: "", source: "" }, fonts, logos)),
      1,
    );
  });

  it("renders the envelope template plus the cash summary (2 pages A4)", async () => {
    const { fonts, logos } = await assets();
    const pdf = renderCashEnvelopePdf(prizeCategories(CATEGORIES, SETTINGS), META, fonts, logos);
    assert.equal(pages(pdf), 2);
    assert.match(Buffer.from(pdf).toString("latin1"), /Identity-H/);
  });

  it("renders the registration list and the alphabetical list", async () => {
    const { fonts, logos } = await assets();
    const blocks = Array.from({ length: 30 }, (_, index) => ({
      id: index + 1,
      name: `Přihláška ${index + 1}`,
      email: "zavodnik@example.cz",
      kind: "Hromadná",
      clubs: ["K.O.B. Choceň"],
      state: "partial" as const,
      fee: 600,
      paid: 200,
      due: 400,
      overpaid: 0,
      rows: [ROW, { ...ROW, bib: null }, ROW],
    }));
    const list = renderRegistrationsListPdf(blocks, META, fonts, logos);
    assert.ok(pages(list) >= 2);
    const alphabet = renderAlphabetListPdf(
      Array.from({ length: 120 }, (_, index) => ({ ...ROW, registrationId: index + 1 })),
      META,
      fonts,
      logos,
    );
    assert.ok(pages(alphabet) >= 3);
    assert.equal(pages(renderRegistrationsListPdf([], META, fonts, logos)), 1);
  });
});
