import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ENTRY_STATUS } from "@/lib/entries/status-codes";

import { emptyLinesWhere, registrationListFlags, statusWhere } from "./registration-filters";

describe("registrationListFlags", () => {
  it("ve výchozím stavu skrývá zrušené i prázdné", () => {
    const flags = registrationListFlags({});
    assert.equal(flags.includeCancelled, false);
    assert.equal(flags.includeEmpty, false);
    assert.equal(flags.refundsOnly, false);
  });
  it("včetně zrušených nechce prázdné, ale emptyWhere zrušené pustí", () => {
    const flags = registrationListFlags({ zrusene: "1" });
    assert.equal(flags.includeCancelled, true);
    assert.equal(flags.includeEmpty, false);
    const where = emptyLinesWhere(flags);
    assert.ok("OR" in where);
    assert.deepEqual(where.OR, [
      { lines: { some: {} } },
      { id: 1 },
      { status: ENTRY_STATUS.cancelled },
    ]);
  });
  it("filtr Zrušená sám o sobě ukáže zrušené bez běžců", () => {
    const flags = registrationListFlags({ stav: "0" });
    assert.equal(flags.includeCancelled, true);
    assert.equal(flags.includeEmpty, false);
    const where = emptyLinesWhere(flags);
    assert.ok("OR" in where && where.OR.some((c) => "status" in c && c.status === 0));
  });
  it("k vrácení zapne zrušené i prázdné", () => {
    const flags = registrationListFlags({ kvraceni: "1" });
    assert.equal(flags.refundsOnly, true);
    assert.equal(flags.includeCancelled, true);
    assert.equal(flags.includeEmpty, true);
    assert.deepEqual(emptyLinesWhere(flags), {});
  });
});

describe("statusWhere", () => {
  it("bez zrušených vynechá stav 0", () => {
    assert.deepEqual(statusWhere(Number.NaN, false), {
      OR: [{ status: { not: 0 } }, { status: null }],
    });
  });
  it("konkrétní stav má přednost", () => {
    assert.deepEqual(statusWhere(6, false), { status: 6 });
  });
});
