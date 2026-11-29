import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadReceiptFonts } from "@/lib/receipts/fonts";

import { loadBibFonts } from "./bib-fonts";
import { prizeCategories } from "./office-core";
import { loadOfficialLogoPng } from "./official-logo";
import {
  renderAlphabetListPdf,
  renderCashEnvelopePdf,
  renderCategoriesPdf,
  renderPrizeSignaturesPdf,
  renderRegistrationsListPdf,
  renderVouchersPdf,
  signatureRowHeights,
} from "./office-pdf";

function pages(pdf: Uint8Array): number {
  return (
    Buffer.from(pdf)
      .toString("latin1")
      .match(/\/Type \/Page\b/g) ?? []
  ).length;
}

function isA3Landscape(pdf: Uint8Array): boolean {
  return /\/MediaBox \[0 0 1190\.55\d* 841\.88\d*\]/.test(Buffer.from(pdf).toString("latin1"));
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
    const prizes = prizeCategories(CATEGORIES, SETTINGS);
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
    assert.equal(pages(renderPrizeSignaturesPdf(prizes, META, fonts, logos)), 1);
  });

  it("keeps signature rows writable even for many categories", () => {
    const { row, bar } = signatureRowHeights(31, 9, 240);
    assert.ok(row >= 5.5 && row <= 9, `row ${row}`);
    assert.ok(bar < row);
    assert.equal(signatureRowHeights(5, 1, 240).row, 9);
  });

  it("renders the envelope template plus the cash summary (2 pages A4)", async () => {
    const { fonts, logos } = await assets();
    const pdf = renderCashEnvelopePdf(prizeCategories(CATEGORIES, SETTINGS), META, fonts, logos);
    assert.equal(pages(pdf), 2);
    assert.match(Buffer.from(pdf).toString("latin1"), /Identity-H/);
  });

  it("renders one A3 landscape voucher per prize, each followed by its back", async () => {
    const { fonts, logos } = await assets();
    const prizes = prizeCategories(CATEGORIES, SETTINGS);
    const count = prizes.reduce((sum, prize) => sum + prize.amounts.length, 0);
    const duplex = renderVouchersPdf(prizes, META, fonts, logos);
    assert.equal(pages(duplex), 2 * count);
    assert.ok(isA3Landscape(duplex));
    assert.equal(pages(renderVouchersPdf(prizes, META, fonts, logos, { backs: false })), count);
    assert.equal(pages(renderVouchersPdf([], META, fonts, logos)), 1);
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
