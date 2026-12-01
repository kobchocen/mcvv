import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ENTRY_STATUS } from "@/lib/entries/status-codes";

import {
  emptyLinesWhere,
  registrationListFlags,
  statusWhere,
  yearForRefundsFilter,
} from "./registration-filters";

describe("registrationListFlags", () => {
  it("ve výchozím stavu skrývá zrušené i prázdné", () => {
    const flags = registrationListFlags({});
    assert.equal(flags.includeCancelled, false);
    assert.equal(flags.includeEmpty, false);
    assert.equal(flags.refundsOnly, false);
    assert.equal(flags.unlinkedOnly, false);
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

describe("yearForRefundsFilter", () => {
  it("bez filtru k vrácení nechá vybraný ročník", () => {
    assert.equal(yearForRefundsFilter(2018, 2026, false), 2018);
  });
  it("kvraceni=1 vždy bere aktuální ročník, i když je v URL starší rok", () => {
    assert.equal(yearForRefundsFilter(2018, 2026, true), 2026);
    assert.equal(yearForRefundsFilter(2026, 2026, true), 2026);
  });
});

describe("unlinkedOnly", () => {
  it("nesparovano=1 zapne filtr nespárovaných účtů a nic jiného nemění", () => {
    const flags = registrationListFlags({ nesparovano: "1" });
    assert.equal(flags.unlinkedOnly, true);
    assert.equal(flags.includeCancelled, false);
    assert.equal(flags.includeEmpty, false);
    assert.equal(flags.refundsOnly, false);
  });
});
