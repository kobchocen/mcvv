/**
 * Chyba Doucha (2. 12. 2026): Jiří (veterán, 0 Kč) se přihlásil, přihláška se automaticky
 * potvrdila (potvrzeno_at); o dny později byl do téže přihlášky dohlášen Martin (100 Kč).
 * Řádek se ukládal bez `created` a isGuaranteedPaid ho bral jako „byl tam při potvrzení“ →
 * Martin „Zaplacen“, přihláška dál Potvrzená, bez e-mailu o doplatku a bez auto-storna.
 * S časem přidání řádku (nově se zapisuje, staré řádky doplní migrace z auditu) musí platit:
 * přihláška Částečně zaplacená, Jiří zaplacený, Martin nezaplacený, k úhradě 100 Kč, e-mail
 * „zaplaťte dnes“ a po lhůtě se odhlásí jen Martin; Jiří zůstane na Potvrzené přihlášce.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { needsStandardPayment } from "@/lib/slots/standard-pay-core";
import { planAutoCancel } from "@/lib/slots/auto-cancel-apply";

import { allocatePayments, paidRunnerIdSet } from "./line-payment";
import { confirmCoverage, nextStatusFromAllocation } from "./status";
import { ENTRY_STATUS } from "./status-codes";

const JIRI = "19490001";
const MARTIN = "19800002";
const jiriAdded = new Date("2026-11-20T09:00:00.000Z");
const confirmedAt = new Date("2026-11-20T10:00:00.000Z"); // auto-confirm 0 Kč po 45 min
const martinAdded = new Date("2026-11-27T18:00:00.000Z");

const lines = [
  { runnerId: JIRI, fee: 0, created: jiriAdded },
  { runnerId: MARTIN, fee: 100, created: martinAdded },
];
const fee = lines.reduce((sum, line) => sum + line.fee, 0);
const paid = 0;

test("dohlášený běžec po potvrzení: přihláška částečně zaplacená, Martin nezaplacený", () => {
  const confirm = confirmCoverage(ENTRY_STATUS.confirmed, confirmedAt);
  const allocation = allocatePayments(lines, paid, confirm);
  const paidIds = paidRunnerIdSet(allocation);
  assert.equal(paidIds.has(JIRI), true, "Jiří (0 Kč, potvrzený) zůstává zaplacený");
  assert.equal(paidIds.has(MARTIN), false, "Martin (100 Kč, dohlášený) není zaplacený");
  assert.equal(allocation.partial, true);
  assert.equal(allocation.unpaidFee, 100);
  assert.equal(fee - paid, 100, "k úhradě (web i e-mail) 100 Kč");
  const status = nextStatusFromAllocation(ENTRY_STATUS.confirmed, fee, paid, allocation, true);
  assert.equal(status, ENTRY_STATUS.partial);
  // Doplatek standardu vezme částečně zaplacenou přihlášku (e-mail „zaplaťte dnes do 12:00“).
  assert.equal(
    needsStandardPayment({ status, email: "doucha@example.test", fee, paid, slot: "standard" }),
    true,
  );
});

test("auto-storno po lhůtě odhlásí jen Martina, Jiří zůstane na Potvrzené přihlášce", () => {
  const confirm = confirmCoverage(ENTRY_STATUS.partial, confirmedAt);
  const cancelLines = lines.map((line) => ({
    runnerId: line.runnerId,
    entryFee: line.fee,
    created: line.created,
    runner: { name: line.runnerId === JIRI ? "Doucha Jiří" : "Doucha Martin" },
    category: { name: "T" },
  }));
  const outcome = planAutoCancel(cancelLines, paid, confirm);
  assert.equal(outcome.plan, "drop_unpaid");
  assert.deepEqual(
    outcome.dropped.map((line) => line.runnerId),
    [MARTIN],
  );
  assert.deepEqual(
    outcome.kept.map((line) => line.runnerId),
    [JIRI],
  );
  const kept = allocatePayments(
    outcome.kept.map((line) => ({
      runnerId: line.runnerId,
      fee: line.entryFee ?? 0,
      created: line.created,
    })),
    paid,
    confirm,
  );
  assert.equal(
    nextStatusFromAllocation(ENTRY_STATUS.partial, 0, paid, kept, true),
    ENTRY_STATUS.confirmed,
  );
});

test("řádek bez času (legacy) u potvrzené přihlášky zůstává pokrytý potvrzením", () => {
  // Pojistka: řádky bez auditního záznamu (legacy) se dál berou jako zaplacené, aby
  // auto-storno nikdy neodhlásilo běžce ručně potvrzené přihlášky.
  const allocation = allocatePayments(
    [{ runnerId: JIRI, fee: 100, created: null }],
    0,
    confirmCoverage(ENTRY_STATUS.confirmed, confirmedAt),
  );
  assert.equal(allocation.fullyPaid, true);
});
