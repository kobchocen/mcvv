import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { editionNumber } from "@/lib/entries/year";

import { formatRaceDate } from "./office-core";
import { voucherRaceLine, voucherRaceLineFromDate } from "./voucher-core";

describe("refreshment voucher line", () => {
  it("formats the 2026 edition with a capital weekday", () => {
    assert.equal(editionNumber({ year: 2026, editionId: null }), 34);
    assert.equal(formatRaceDate(new Date(Date.UTC(2026, 11, 6))), "neděle 6. 12. 2026");
    assert.equal(
      voucherRaceLine(34, "neděle 6. 12. 2026"),
      "34. ročník · Neděle 6. 12. 2026 · Velká Veranda, Choceň",
    );
    assert.equal(
      voucherRaceLineFromDate(34, new Date(Date.UTC(2026, 11, 6))),
      "34. ročník · Neděle 6. 12. 2026 · Velká Veranda, Choceň",
    );
  });

  it("formats the 2027 edition with a capital weekday", () => {
    assert.equal(editionNumber({ year: 2027, editionId: null }), 35);
    assert.equal(
      voucherRaceLineFromDate(35, new Date(Date.UTC(2027, 11, 5))),
      "35. ročník · Neděle 5. 12. 2027 · Velká Veranda, Choceň",
    );
  });
});
