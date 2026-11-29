import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ENTRY_STATUS } from "./status-codes";
import {
  allocatePayments,
  autoCancelPlan,
  paidRunnerIdSet,
  refundableAmount,
  sortLinesForPayment,
  unpaidRunnerIdSet,
  type ConfirmCoverage,
} from "./line-payment";

const t = (iso: string) => new Date(iso);

describe("allocatePayments FIFO", () => {
  it("pokrývá běžce v pořadí přihlášení, nový dohlášený zůstane nezaplacený", () => {
    const alloc = allocatePayments(
      [
        { runnerId: "b", fee: 100, created: t("2026-11-02T10:00:00Z") },
        { runnerId: "a", fee: 100, created: t("2026-11-01T10:00:00Z") },
        { runnerId: "c", fee: 100, created: t("2026-11-20T10:00:00Z") },
      ],
      200,
    );
    assert.deepEqual(
      alloc.lines.map((line) => [line.runnerId, line.paid]),
      [
        ["a", true],
        ["b", true],
        ["c", false],
      ],
    );
    assert.equal(alloc.partial, true);
    assert.equal(alloc.fullyPaid, false);
    assert.equal(alloc.paidFee, 200);
    assert.equal(alloc.unpaidFee, 100);
    assert.equal(alloc.overpay, 0);
    assert.deepEqual([...paidRunnerIdSet(alloc)], ["a", "b"]);
    assert.deepEqual([...unpaidRunnerIdSet(alloc)], ["c"]);
  });

  it("startovné 0 Kč je zaplacené i bez platby", () => {
    const alloc = allocatePayments(
      [
        { runnerId: "free", fee: 0, created: t("2026-11-01T10:00:00Z") },
        { runnerId: "paid", fee: 100, created: t("2026-11-02T10:00:00Z") },
      ],
      0,
    );
    assert.equal(alloc.lines[0]?.paid, true);
    assert.equal(alloc.lines[1]?.paid, false);
    assert.equal(alloc.partial, true);
  });

  it("přeplatek zůstane až po pokrytí všech běžců", () => {
    const alloc = allocatePayments(
      [
        { runnerId: "a", fee: 100, created: t("2026-11-01T10:00:00Z") },
        { runnerId: "b", fee: 50, created: t("2026-11-02T10:00:00Z") },
      ],
      200,
    );
    assert.equal(alloc.fullyPaid, true);
    assert.equal(alloc.overpay, 50);
    assert.equal(alloc.partial, false);
  });

  it("částečná platba na jednoho běžce ho neoznačí jako zaplaceného", () => {
    const alloc = allocatePayments(
      [{ runnerId: "a", fee: 200, created: t("2026-11-01T10:00:00Z") }],
      100,
    );
    assert.equal(alloc.lines[0]?.paid, false);
    assert.equal(alloc.lines[0]?.covered, 100);
    assert.equal(alloc.partial, false);
    assert.equal(alloc.unpaidCount, 1);
  });

  it("při stejném čase řadí podle runnerId", () => {
    const at = t("2026-11-01T10:00:00Z");
    assert.deepEqual(
      sortLinesForPayment([
        { runnerId: "m2", fee: 1, created: at },
        { runnerId: "m1", fee: 1, created: at },
      ]).map((line) => line.runnerId),
      ["m1", "m2"],
    );
  });
});

describe("refundableAmount", () => {
  it("u zrušené nebo prázdné vrací celé zaplaceno", () => {
    assert.equal(
      refundableAmount({ status: ENTRY_STATUS.cancelled, lineCount: 0, fee: 0, paid: 400 }),
      400,
    );
    assert.equal(
      refundableAmount({ status: ENTRY_STATUS.empty, lineCount: 0, fee: 0, paid: 200 }),
      200,
    );
  });
  it("u částečné odhlášky vrací paid − fee", () => {
    assert.equal(
      refundableAmount({ status: ENTRY_STATUS.confirmed, lineCount: 1, fee: 100, paid: 200 }),
      100,
    );
    assert.equal(
      refundableAmount({ status: ENTRY_STATUS.paid, lineCount: 2, fee: 200, paid: 200 }),
      0,
    );
  });
  it("po označení vráceno je nula", () => {
    assert.equal(
      refundableAmount({
        status: ENTRY_STATUS.cancelled,
        lineCount: 0,
        fee: 0,
        paid: 400,
        refundedAt: new Date(),
      }),
      0,
    );
  });
});

describe("allocatePayments s potvrzením", () => {
  const before = t("2026-11-01T10:00:00Z");
  const confirmedAt = t("2026-11-10T12:00:00Z");
  const after = t("2026-11-20T10:00:00Z");
  const confirm: ConfirmCoverage = { confirmed: true, confirmedAt };

  it("běžce do potvrzeno_at bere jako zaplacené i bez platby", () => {
    const alloc = allocatePayments(
      [
        { runnerId: "a", fee: 250, created: before },
        { runnerId: "b", fee: 250, created: before },
      ],
      0,
      confirm,
    );
    assert.equal(alloc.fullyPaid, true);
    assert.deepEqual(
      alloc.lines.map((line) => [line.runnerId, line.paid]),
      [
        ["a", true],
        ["b", true],
      ],
    );
    assert.equal(autoCancelPlan(alloc), "none");
  });

  it("bez potvrzeno_at u potvrzené přihlášky bere jako zaplacené všechny běžce", () => {
    const alloc = allocatePayments(
      [
        { runnerId: "a", fee: 250, created: before },
        { runnerId: "b", fee: 250, created: after },
      ],
      0,
      { confirmed: true, confirmedAt: null },
    );
    assert.equal(alloc.fullyPaid, true);
    assert.equal(autoCancelPlan(alloc), "none");
  });

  it("FIFO z platby platí jen pro běžce přidané po potvrzení", () => {
    const alloc = allocatePayments(
      [
        { runnerId: "a", fee: 250, created: before },
        { runnerId: "b", fee: 250, created: after },
      ],
      0,
      confirm,
    );
    assert.equal(alloc.lines.find((line) => line.runnerId === "a")?.paid, true);
    assert.equal(alloc.lines.find((line) => line.runnerId === "b")?.paid, false);
    assert.equal(alloc.partial, true);
    assert.equal(autoCancelPlan(alloc), "drop_unpaid");
    assert.deepEqual([...unpaidRunnerIdSet(alloc)], ["b"]);
  });

  it("řádek bez data vytvoření bere jako přítomný při potvrzení", () => {
    const alloc = allocatePayments(
      [
        { runnerId: "legacy", fee: 250, created: null },
        { runnerId: "new", fee: 250, created: after },
      ],
      0,
      confirm,
    );
    assert.equal(alloc.lines.find((line) => line.runnerId === "legacy")?.paid, true);
    assert.equal(alloc.lines.find((line) => line.runnerId === "new")?.paid, false);
  });
});

describe("autoCancelPlan", () => {
  it("bez nezaplacených neruší, bez zaplacených zruší celek, jinak jen nezaplacené", () => {
    assert.equal(
      autoCancelPlan(allocatePayments([{ runnerId: "a", fee: 100, created: null }], 100)),
      "none",
    );
    assert.equal(
      autoCancelPlan(allocatePayments([{ runnerId: "a", fee: 100, created: null }], 0)),
      "cancel_all",
    );
    assert.equal(
      autoCancelPlan(
        allocatePayments(
          [
            { runnerId: "a", fee: 100, created: t("2026-11-01T00:00:00Z") },
            { runnerId: "b", fee: 100, created: t("2026-11-02T00:00:00Z") },
          ],
          100,
        ),
      ),
      "drop_unpaid",
    );
  });
});
