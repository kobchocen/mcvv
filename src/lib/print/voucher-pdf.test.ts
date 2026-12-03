import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadReceiptFonts } from "@/lib/receipts/fonts";

import { loadBibFonts } from "./bib-fonts";
import { loadOfficialLogoPng } from "./official-logo";
import { renderRefreshmentVouchersPdf } from "./voucher-pdf";
import { voucherRaceLine } from "./voucher-core";

function pages(pdf: Uint8Array): number {
  return (
    Buffer.from(pdf)
      .toString("latin1")
      .match(/\/Type \/Page\b/g) ?? []
  ).length;
}

function mediaBox(pdf: Uint8Array): { width: number; height: number } {
  const box = /\/MediaBox\s*\[\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s*\]/.exec(
    Buffer.from(pdf).toString("latin1"),
  );
  assert.ok(box, "PDF is missing MediaBox");
  return {
    width: Number(box[3]) - Number(box[1]),
    height: Number(box[4]) - Number(box[2]),
  };
}

const META_2026 = { year: 2026, edition: 34, raceDate: "neděle 6. 12. 2026" };
const META_2027 = { year: 2027, edition: 35, raceDate: "neděle 5. 12. 2027" };

async function assets() {
  return {
    fonts: { text: await loadReceiptFonts(), display: await loadBibFonts() },
    logo: loadOfficialLogoPng("dark"),
  };
}

describe("refreshment voucher PDF", () => {
  it("returns one landscape A4 page", async () => {
    const { fonts, logo } = await assets();
    const pdf = renderRefreshmentVouchersPdf(META_2026, fonts, logo);
    assert.equal(Buffer.from(pdf.subarray(0, 5)).toString("latin1"), "%PDF-");
    assert.equal(pages(pdf), 1);
    const { width, height } = mediaBox(pdf);
    assert.ok(width > height, `expected landscape, got ${width} × ${height} pt`);
    // A4 landscape ≈ 842 × 595 pt
    assert.ok(Math.abs(width - 841.89) < 2);
    assert.ok(Math.abs(height - 595.28) < 2);
  });

  it("keeps 2026 and 2027 edition lines in the approved format", async () => {
    assert.equal(
      voucherRaceLine(META_2026.edition, META_2026.raceDate),
      "34. ročník · Neděle 6. 12. 2026 · Velká Veranda, Choceň",
    );
    assert.equal(
      voucherRaceLine(META_2027.edition, META_2027.raceDate),
      "35. ročník · Neděle 5. 12. 2027 · Velká Veranda, Choceň",
    );
    const { fonts, logo } = await assets();
    const first = renderRefreshmentVouchersPdf(META_2026, fonts, logo);
    const second = renderRefreshmentVouchersPdf(META_2027, fonts, logo);
    assert.equal(Buffer.from(first.subarray(0, 5)).toString("latin1"), "%PDF-");
    assert.equal(Buffer.from(second.subarray(0, 5)).toString("latin1"), "%PDF-");
    assert.equal(pages(first), 1);
    assert.equal(pages(second), 1);
    assert.notEqual(Buffer.compare(Buffer.from(first), Buffer.from(second)), 0);
  });
});
