import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildEscPos,
  EPSON_USB_VENDOR_ID,
  fitThermalLine,
  formatFinishPrintLines,
  THERMAL_COLS,
  type FinishPrintDocument,
} from "./escpos-core";

const doc: FinishPrintDocument = {
  title: "MCVV cíl",
  kindLabel: "Stopky",
  year: 2026,
  operator: "Jan Novák",
  printedAt: "29. 11. 2026 15:00",
  total: 2,
  pending: 1,
  rows: [
    { clock: "10:00:01.2", value: "číslo 12", pending: true },
    { clock: "10:00:15.0", value: "číslo 8" },
  ],
};

describe("formatFinishPrintLines", () => {
  it("fits 58 mm and lists rows with a pending mark", () => {
    const lines = formatFinishPrintLines(doc, 58);
    assert.ok(lines.every((line) => line.length <= THERMAL_COLS[58]));
    assert.ok(lines.some((line) => line.includes("Stopky")));
    assert.ok(lines.some((line) => line.includes("fronta 1")));
    assert.ok(lines.some((line) => line.includes("10:00:01.2") && line.includes("*")));
  });

  it("uses a wider line on 80 mm", () => {
    const narrow = formatFinishPrintLines(doc, 58);
    const wide = formatFinishPrintLines(doc, 80);
    assert.equal(wide[5]?.length ?? 0, THERMAL_COLS[80]);
    assert.ok((wide[5]?.length ?? 0) > (narrow[5]?.length ?? 0));
  });
});

describe("fitThermalLine", () => {
  it("truncates with an ellipsis", () => {
    assert.equal(fitThermalLine("abc", 5), "abc");
    assert.equal(fitThermalLine("abcdefghij", 5), "abcd.");
  });
});

describe("buildEscPos", () => {
  it("starts with ESC @ and ends with a partial cut", () => {
    const bytes = buildEscPos(["A"], true);
    assert.equal(bytes[0], 0x1b);
    assert.equal(bytes[1], 0x40);
    const tail = [...bytes.slice(-4)];
    assert.deepEqual(tail, [0x1d, 0x56, 0x41, 0x03]);
    assert.equal(EPSON_USB_VENDOR_ID, 0x04b8);
  });
});
