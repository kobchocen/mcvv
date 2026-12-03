import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/client";
import { paymentRegistrationId } from "@/lib/admin/parse";
import { paidAmount } from "@/lib/entries/fee";
import {
  allocatePayments,
  paidRunnerIdSet,
  type ConfirmCoverage,
  type PaymentAllocation,
  type PaymentLineInput,
} from "@/lib/entries/line-payment";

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
      // Někteří běžci zůstávají zaplacení (FIFO); přihláška je jen částečně uhrazená.
      return paid > 0 ? ENTRY_STATUS.partial : ENTRY_STATUS.unpaid;
    }
    return ENTRY_STATUS.confirmed;
  }
  if (lineCount === 0) {
    return ENTRY_STATUS.empty;
  }
  if (fee === 0) {
    return ENTRY_STATUS.paid;
  }
  if (paid <= 0) {
    return ENTRY_STATUS.unpaid;
  }
  if (paid < fee) {
    return ENTRY_STATUS.partial;
  }
  if (paid > fee) {
    return ENTRY_STATUS.overpaid;
  }
  return ENTRY_STATUS.paid;
}

/** Pokrytí potvrzením pro alokaci: stav 5, nebo známé `potvrzeno_at`. */
export function confirmCoverage(
  status: number | null | undefined,
  confirmedAt: Date | null | undefined,
): ConfirmCoverage {
  return {
    confirmed: status === ENTRY_STATUS.confirmed || confirmedAt != null,
    confirmedAt: confirmedAt ?? null,
  };
}

/**
 * Stav z alokace po běžcích (FIFO + potvrzení). Když jsou všichni běžci pokrytí potvrzením
 * i bez dostatku peněz, potvrzená přihláška zůstává potvrzená.
 */
export function nextStatusFromAllocation(
  current: number | null | undefined,
  fee: number,
  paid: number,
  allocation: PaymentAllocation,
  wasConfirmed = false,
): number {
  const status = current ?? ENTRY_STATUS.empty;
  if (status === ENTRY_STATUS.cancelled) return ENTRY_STATUS.cancelled;
  if (allocation.lines.length === 0) return ENTRY_STATUS.empty;
  if (allocation.unpaidCount > 0) {
    return allocation.paidCount > 0 ? ENTRY_STATUS.partial : ENTRY_STATUS.unpaid;
  }
  if (wasConfirmed || status === ENTRY_STATUS.confirmed) return ENTRY_STATUS.confirmed;
  if (fee === 0) return ENTRY_STATUS.paid;
  if (paid > fee) return ENTRY_STATUS.overpaid;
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
      include: { lines: { select: { runnerId: true, entryFee: true, created: true } } },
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
  const confirm = confirmCoverage(registration.status, meta?.confirmedAt);
  const allocation = allocatePayments(
    registration.lines.map((line) => ({
      runnerId: line.runnerId,
      fee: line.entryFee ?? 0,
      created: line.created,
    })),
    paid,
    confirm,
  );
  const status = nextStatusFromAllocation(
    registration.status,
    fee,
    paid,
    allocation,
    confirm.confirmed === true,
  );
  if (status !== registration.status) {
    await prisma.registration.update({
      where: { year_id: { year, id } },
      data: { status },
    });
  }
}

async function loadYearPayments(
  year: number,
  db: Prisma.TransactionClient | typeof prisma,
): Promise<Map<number, number>> {
  const payments = await db.payment.findMany({
    where: { year },
    select: { registrationId: true, amount: true },
  });
  const paidById = new Map<number, number>();
  for (const payment of payments) {
    const id = paymentRegistrationId(payment.registrationId);
    paidById.set(id, (paidById.get(id) ?? 0) + (payment.amount ?? 0));
  }
  return paidById;
}

type AllocationRow = {
  id: number;
  status: number | null;
  lines: Array<{ runnerId: string; entryFee: number | null; created: Date | null }>;
};

function allocationOf(row: AllocationRow, paid: number, confirm?: ConfirmCoverage) {
  const lines: PaymentLineInput[] = row.lines.map((line) => ({
    runnerId: line.runnerId,
    fee: line.entryFee ?? 0,
    created: line.created,
  }));
  return allocatePayments(lines, paid, confirm);
}

async function loadYearConfirmAt(
  year: number,
  db: Prisma.TransactionClient | typeof prisma,
  ids?: readonly number[],
): Promise<Map<number, Date | null>> {
  const metas = await db.registrationMeta.findMany({
    where: { year, ...(ids ? { id: { in: [...ids] } } : {}) },
    select: { id: true, confirmedAt: true },
  });
  return new Map(metas.map((meta) => [meta.id, meta.confirmedAt]));
}

/**
 * Zaplacení běžci ročníku (FIFO podle data přihlášení; potvrzení pokrývá běžce do potvrzeno_at).
 * Zrušená přihláška se nepočítá. `ids` omezí kontrolu na zadané přihlášky; `db` dovolí běh v transakci.
 */
export async function paidRunnerIds(
  year: number,
  db: Prisma.TransactionClient | typeof prisma = prisma,
  ids?: readonly number[],
): Promise<Set<string>> {
  const [registrations, paidById, confirmedAt] = await Promise.all([
    db.registration.findMany({
      where: { year, ...(ids ? { id: { in: [...ids] } } : {}) },
      select: {
        id: true,
        status: true,
        lines: { select: { runnerId: true, entryFee: true, created: true } },
      },
    }),
    loadYearPayments(year, db),
    loadYearConfirmAt(year, db, ids),
  ]);
  const paid = new Set<string>();
  for (const registration of registrations) {
    if (registration.status === ENTRY_STATUS.cancelled) continue;
    const allocation = allocationOf(
      registration,
      paidById.get(registration.id) ?? 0,
      confirmCoverage(registration.status, confirmedAt.get(registration.id)),
    );
    for (const runnerId of paidRunnerIdSet(allocation)) paid.add(runnerId);
  }
  return paid;
}

/**
 * Přihlášky, na kterých je aspoň jeden zaplacený běžec (nebo startovné 0 Kč).
 * Pro startovku a veřejný seznam berte spíš `paidRunnerIds` — nezaplacený dohlášený
 * běžec na částečně zaplacené přihlášce sem přihlášku nechá patřit, ale sám zaplacený není.
 */
export async function validRegistrationIds(
  year: number,
  db: Prisma.TransactionClient | typeof prisma = prisma,
  ids?: readonly number[],
): Promise<Set<number>> {
  const [registrations, paidById, confirmedAt] = await Promise.all([
    db.registration.findMany({
      where: { year, ...(ids ? { id: { in: [...ids] } } : {}) },
      select: {
        id: true,
        status: true,
        lines: { select: { runnerId: true, entryFee: true, created: true } },
      },
    }),
    loadYearPayments(year, db),
    loadYearConfirmAt(year, db, ids),
  ]);
  const valid = new Set<number>();
  for (const registration of registrations) {
    if (registration.status === ENTRY_STATUS.cancelled) continue;
    const allocation = allocationOf(
      registration,
      paidById.get(registration.id) ?? 0,
      confirmCoverage(registration.status, confirmedAt.get(registration.id)),
    );
    if (allocation.paidCount > 0) valid.add(registration.id);
  }
  return valid;
}

/** Počet zaplacených běžců ročníku (FIFO). */
export async function countValidRunners(year: number): Promise<number> {
  return (await paidRunnerIds(year)).size;
}

/**
 * Oprava uloženého stavu: přihláška ve stavu Zaplacená / Přeplacená / Potvrzená, které chybí
 * peníze (startovné > platby), se přepočítá z alokace po běžcích. Dohlášený nezaplacený běžec
 * u dřív potvrzené přihlášky ji tak přepne na Částečně zaplacenou / Nezaplacenou, aby ji
 * viděl doplatek standardu (e-mail a auto-storno jen nezaplacených). Přihláška, jejíž běžci
 * jsou všichni pokrytí potvrzením (ručně potvrzená bez platby), zůstává Potvrzená.
 * Vrací počet přihlášek, kterým se stav změnil. Idempotentní.
 */
export async function healUnderpaidStatuses(year: number): Promise<number> {
  const [registrations, paidById] = await Promise.all([
    prisma.registration.findMany({
      where: {
        year,
        status: { in: [ENTRY_STATUS.paid, ENTRY_STATUS.overpaid, ENTRY_STATUS.confirmed] },
      },
      select: { id: true, status: true, lines: { select: { entryFee: true } } },
    }),
    loadYearPayments(year, prisma),
  ]);
  let changed = 0;
  for (const registration of registrations) {
    const fee = registration.lines.reduce((sum, line) => sum + (line.entryFee ?? 0), 0);
    if (fee <= (paidById.get(registration.id) ?? 0)) continue;
    await recalculateRegistrationStatus(year, registration.id);
    const after = await prisma.registration.findUnique({
      where: { year_id: { year, id: registration.id } },
      select: { status: true },
    });
    if (after && after.status !== registration.status) changed += 1;
  }
  return changed;
}
