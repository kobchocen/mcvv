import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseCzechAccount, refundsAbo, refundsCsv, type RefundExportRow } from "./refund-export";

const row = (over: Partial<RefundExportRow> = {}): RefundExportRow => ({
  year: 2026,
  registrationId: 12,
  name: "Novák",
  email: "a@b.cz",
  paid: 200,
  fee: 0,
  refund: 200,
  counterAccount: "19-2000145399/0800",
  counterName: "Novák",
  withdrawnAt: new Date("2026-11-20T00:00:00Z"),
  statusLabel: "Zrušená",
  vs: "202612",
  ...over,
});

describe("refundsCsv", () => {
  it("má BOM, hlavičku a escapuje středník", () => {
    const csv = refundsCsv([row({ name: "Novák; ml." })]);
    assert.ok(csv.startsWith("\uFEFF"));
    assert.match(csv, /rok;prihlaska;nazev/);
    assert.match(csv, /"Novák; ml."/);
    assert.match(csv, /2026-11-20/);
  });
});

describe("parseCzechAccount / refundsAbo", () => {
  it("rozpozná účet s předčíslím i účet závodu", () => {
    assert.deepEqual(parseCzechAccount("19-2000145399/0800"), {
      prefix: "19",
      number: "2000145399",
      bank: "0800",
    });
    assert.deepEqual(parseCzechAccount("2700938285/2010"), {
      prefix: "0",
      number: "2700938285",
      bank: "2010",
    });
  });
  it("sestaví ABO 1501 a vynechá řádky bez protiúčtu", () => {
    const { abo, skipped } = refundsAbo(
      [row(), row({ counterAccount: null, registrationId: 13 })],
      {
        due: new Date("2026-12-03T00:00:00Z"),
      },
    );
    assert.equal(skipped, 1);
    assert.match(abo, /^UHL1031226/);
    assert.match(abo, /1501 000000-2700938285 000019-2000145399 0000020000 031226 0000202612/);
  });
});
