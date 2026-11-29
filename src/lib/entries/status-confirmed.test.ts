/**
 * A4 (chyba Tomalík): po úpravě zaplacené potvrzené přihlášky a opětovném plném zaplacení se
 * stav vrací na Potvrzenou (5), pokud už byla dřív potvrzená – a potvrzení (3/4 → 5) s druhým
 * e-mailem se tak vůbec nespustí.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { ENTRY_STATUS } from "./status-codes";
import { nextStatus, nextStatusFromAllocation } from "./status";
import { allocatePayments } from "./line-payment";

test("potvrzená + přidaný běžec → částečně zaplacená (zaplacení běžci zůstávají)", () => {
  assert.equal(nextStatus(ENTRY_STATUS.confirmed, 2, 500, 250, true), ENTRY_STATUS.partial);
  assert.equal(nextStatus(ENTRY_STATUS.confirmed, 2, 500, 250, false), ENTRY_STATUS.partial);
  assert.equal(nextStatus(ENTRY_STATUS.confirmed, 2, 500, 0, true), ENTRY_STATUS.unpaid);
  assert.equal(nextStatus(ENTRY_STATUS.unpaid, 2, 500, 250), ENTRY_STATUS.partial);
});

test("dřív potvrzená po doplacení → zase Potvrzená (5), ne Zaplacená", () => {
  assert.equal(nextStatus(ENTRY_STATUS.unpaid, 2, 500, 500, true), ENTRY_STATUS.confirmed);
  // přeplatek po odebrání / doplacení navíc
  assert.equal(nextStatus(ENTRY_STATUS.unpaid, 2, 500, 600, true), ENTRY_STATUS.confirmed);
  assert.equal(nextStatus(ENTRY_STATUS.paid, 1, 250, 250, true), ENTRY_STATUS.confirmed);
});

test("nikdy nepotvrzená přihláška se chová jako dřív (3 / 4, potvrzení až potvrzením)", () => {
  assert.equal(nextStatus(ENTRY_STATUS.unpaid, 2, 500, 500), ENTRY_STATUS.paid);
  assert.equal(nextStatus(ENTRY_STATUS.unpaid, 2, 500, 600), ENTRY_STATUS.overpaid);
  assert.equal(nextStatus(ENTRY_STATUS.unpaid, 2, 500, 600, false), ENTRY_STATUS.overpaid);
});

test("potvrzená s odebraným běžcem (zaplaceno víc než startovné) zůstává Potvrzená", () => {
  assert.equal(nextStatus(ENTRY_STATUS.confirmed, 1, 250, 500, true), ENTRY_STATUS.confirmed);
});

test("zrušená a prázdná přihláška se příznakem potvrzení nemění", () => {
  assert.equal(nextStatus(ENTRY_STATUS.cancelled, 2, 500, 500, true), ENTRY_STATUS.cancelled);
  assert.equal(nextStatus(ENTRY_STATUS.unpaid, 0, 0, 500, true), ENTRY_STATUS.empty);
});

test("potvrzená bez platby zůstává potvrzená; dohlášený běžec ji nechá částečnou", () => {
  const before = new Date("2026-11-01T10:00:00Z");
  const confirmedAt = new Date("2026-11-10T12:00:00Z");
  const after = new Date("2026-11-20T10:00:00Z");
  const confirm = { confirmed: true, confirmedAt };
  const onlyConfirmed = allocatePayments(
    [
      { runnerId: "a", fee: 250, created: before },
      { runnerId: "b", fee: 250, created: before },
    ],
    0,
    confirm,
  );
  assert.equal(
    nextStatusFromAllocation(ENTRY_STATUS.confirmed, 500, 0, onlyConfirmed, true),
    ENTRY_STATUS.confirmed,
  );
  const withAdded = allocatePayments(
    [
      { runnerId: "a", fee: 250, created: before },
      { runnerId: "b", fee: 250, created: after },
    ],
    0,
    confirm,
  );
  assert.equal(
    nextStatusFromAllocation(ENTRY_STATUS.confirmed, 500, 0, withAdded, true),
    ENTRY_STATUS.partial,
  );
});
