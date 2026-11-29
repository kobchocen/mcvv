import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ENTRY_STATUS } from "@/lib/entries/status-codes";

import { refundKind, refundStatusLabel } from "./refunds-core";

describe("refundKind / labels", () => {
  it("rozliší zrušenou, prázdnou a přeplatek", () => {
    assert.equal(refundKind({ status: ENTRY_STATUS.cancelled, lineCount: 0 }), "cancelled");
    assert.equal(refundKind({ status: ENTRY_STATUS.empty, lineCount: 0 }), "empty");
    assert.equal(refundKind({ status: ENTRY_STATUS.confirmed, lineCount: 1 }), "overpay");
  });
  it("pojmenuje stav 6", () => {
    assert.equal(refundStatusLabel(6, "cs"), "Částečně zaplacená");
    assert.equal(refundStatusLabel(6, "en"), "Partially paid");
  });
});
