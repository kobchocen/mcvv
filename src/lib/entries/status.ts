import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/client";
import { paymentRegistrationId } from "@/lib/admin/parse";
import { paidAmount } from "@/lib/entries/fee";
import { registrationFee } from "@/lib/entries/fee-total";
import { isEntryValid } from "@/lib/entries/valid";

import { ENTRY_STATUS } from "@/lib/entries/status-codes";

export { ENTRY_STATUS, type EntryStatus } from "@/lib/entries/status-codes";

/**
 * Stav přihlášky z počtu běžců, startovného a plateb. `wasConfirmed` = přihláška už dřív byla
 * potvrzená (`mcvv_prihlaska_meta.potvrzeno_at`): po úpravě (přidání běžce → nedoplaceno) a
 * opětovném plném zaplacení se vrací rovnou na Potvrzenou, ne na Zaplacenou (A4). Tím ji
 * potvrzení (stav 3/4 → 5) už nevezme a druhý potvrzovací e-mail neodejde.
 */
export function nextStatus(
  current: number | null | undefined,
  lineCount: number,
  fee: number,
  paid: number,
  wasConfirmed = false,
): number {
  const computed = baseNextStatus(current, lineCount, fee, paid);
  if (
    wasConfirmed &&
    (computed === ENTRY_STATUS.paid || computed === ENTRY_STATUS.overpaid) &&
    lineCount > 0
  ) {
    return ENTRY_STATUS.confirmed;
  }
  return computed;
}

function baseNextStatus(
  current: number | null | undefined,
  lineCount: number,
  fee: number,
  paid: number,
): number {
  const status = current ?? ENTRY_STATUS.empty;
  if (status === ENTRY_STATUS.cancelled) {
    return ENTRY_STATUS.cancelled;
  }
  if (status === ENTRY_STATUS.confirmed) {
    if (lineCount > 0 && paid < fee) {
      return ENTRY_STATUS.unpaid;
    }
    return ENTRY_STATUS.confirmed;
  }
  if (lineCount === 0) {
    return ENTRY_STATUS.empty;
  }
  if (fee === 0) {
    return ENTRY_STATUS.paid;
  }
  if (paid < fee) {
    return ENTRY_STATUS.unpaid;
  }
  if (paid > fee) {
    return ENTRY_STATUS.overpaid;
  }
  return ENTRY_STATUS.paid;
}

/** Zaznamená, že přihláška byla potvrzena (A4) – jen poprvé, další potvrzení čas nemění. */
export async function markRegistrationConfirmed(
  year: number,
  id: number,
  at = new Date(),
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<void> {
  await db.registrationMeta.upsert({
    where: { year_id: { year, id } },
    create: { year, id, confirmedAt: at },
    update: {},
  });
  await db.registrationMeta.updateMany({
    where: { year, id, confirmedAt: null },
    data: { confirmedAt: at },
  });
}

export async function recalculateRegistrationStatus(year: number, id: number): Promise<void> {
  const [registration, meta] = await Promise.all([
    prisma.registration.findUnique({
      where: { year_id: { year, id } },
      include: { lines: { select: { entryFee: true } } },
    }),
    prisma.registrationMeta.findUnique({
      where: { year_id: { year, id } },
      select: { confirmedAt: true },
    }),
  ]);
  if (!registration) {
    return;
  }
  // Uložený stav záměrně počítá jen s uloženým `entryFee` (null = 0 Kč), aby se stav
  // existujících přihlášek nezměnil. Zobrazení a doklad používají `registrationFee`
  // (fallback na startovné kategorie); řádky bez `entryFee` v praxi nevznikají.
  const fee = registration.lines.reduce((sum, line) => sum + (line.entryFee ?? 0), 0);
  const paid = await paidAmount(year, id);
  const status = nextStatus(
    registration.status,
    registration.lines.length,
    fee,
    paid,
    meta?.confirmedAt != null,
  );
  if (status !== registration.status) {
    await prisma.registration.update({
      where: { year_id: { year, id } },
      data: { status },
    });
  }
}

/**
 * Registration ids of the given race year that count as registered (see isEntryValid).
 * `ids` limits the check to the given applications (one bib on race day); `db` allows
 * running inside a transaction.
 * Payment coverage is evaluated per application from the payments table, so a stale
 * stored status does not hide fully paid or 0 Kč applications.
 */
export async function validRegistrationIds(
  year: number,
  db: Prisma.TransactionClient | typeof prisma = prisma,
  ids?: readonly number[],
): Promise<Set<number>> {
  const [registrations, payments] = await Promise.all([
    db.registration.findMany({
      where: { year, ...(ids ? { id: { in: [...ids] } } : {}) },
      select: {
        id: true,
        status: true,
        lines: { select: { entryFee: true, category: { select: { entryFee: true } } } },
      },
    }),
    db.payment.findMany({ where: { year }, select: { registrationId: true, amount: true } }),
  ]);
  const paidById = new Map<number, number>();
  for (const payment of payments) {
    const id = paymentRegistrationId(payment.registrationId);
    paidById.set(id, (paidById.get(id) ?? 0) + (payment.amount ?? 0));
  }
  const valid = new Set<number>();
  for (const registration of registrations) {
    const fee = registrationFee(registration.lines);
    if (
      isEntryValid({
        status: registration.status,
        lineCount: registration.lines.length,
        fee,
        paid: paidById.get(registration.id) ?? 0,
      })
    ) {
      valid.add(registration.id);
    }
  }
  return valid;
}

/** Number of runners on valid applications of the given race year. */
export async function countValidRunners(year: number): Promise<number> {
  const ids = await validRegistrationIds(year);
  if (ids.size === 0) {
    return 0;
  }
  return prisma.registrationLine.count({ where: { year, registrationId: { in: [...ids] } } });
}
