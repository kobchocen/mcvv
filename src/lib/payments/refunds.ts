import { paymentRegistrationId, toPaymentRegistrationId } from "@/lib/admin/parse";
import { prisma } from "@/lib/db/client";
import { entryTarget } from "@/lib/entries/changes-core";
import { refundableAmount } from "@/lib/entries/line-payment";
import { variableSymbol } from "@/lib/entries/spd";
import { formatListAmount } from "@/lib/admin/registration-list";

import type { RefundExportRow } from "./refund-export";
import { refundKind, refundStatusLabel, type RefundKind } from "./refunds-core";

export { refundKind, refundStatusLabel } from "./refunds-core";

export type EntryRefund = {
  year: number;
  registrationId: number;
  name: string | null;
  email: string | null;
  paid: number;
  fee: number;
  refund: number;
  counterAccount: string | null;
  counterName: string | null;
  withdrawnAt: Date | null;
  status: number | null;
  kind: RefundKind;
  autoCancelled: boolean;
};

/** @deprecated použijte loadEntryRefunds – ponecháno pro starší volání. */
export type CancelledEntryRefund = {
  year: number;
  registrationId: number;
  email: string | null;
  autoCancelledAt: Date;
  paid: number;
};

/**
 * Přihlášky, kde je co vracet (odhláška bez běžců, zrušená s platbou, částečný přeplatek)
 * a ještě nejsou označené jako vrácené. Jen zadaný ročník (aktuální ročník závodu;
 * stínový 9026 sem nepatří — Platby / Fio se s ním nepárují).
 */
export async function loadEntryRefunds(year: number): Promise<EntryRefund[]> {
  const payments = await prisma.payment.findMany({
    where: { year },
    select: { year: true, registrationId: true, amount: true },
  });
  if (payments.length === 0) return [];
  const paidByKey = new Map<string, number>();
  const yearIds = new Map<number, Set<number>>();
  for (const payment of payments) {
    const id = paymentRegistrationId(payment.registrationId);
    if (!Number.isFinite(id)) continue;
    const key = `${payment.year}:${id}`;
    paidByKey.set(key, (paidByKey.get(key) ?? 0) + (payment.amount ?? 0));
    const set = yearIds.get(payment.year) ?? new Set();
    set.add(id);
    yearIds.set(payment.year, set);
  }
  const years = [...yearIds.keys()];
  const or = years.flatMap((year) => [...(yearIds.get(year) ?? [])].map((id) => ({ year, id })));
  const [regs, metas, bankTxs, audits] = await Promise.all([
    prisma.registration.findMany({
      where: { OR: or },
      select: {
        year: true,
        id: true,
        name: true,
        email: true,
        status: true,
        lines: { select: { entryFee: true } },
      },
    }),
    prisma.registrationMeta.findMany({
      where: { OR: or },
      select: { year: true, id: true, autoCancelledAt: true, refundedAt: true },
    }),
    prisma.bankTx.findMany({
      where: {
        year: { in: years },
        registrationId: { not: null },
        status: "matched",
      },
      select: {
        year: true,
        registrationId: true,
        date: true,
        counterAccount: true,
        counterName: true,
      },
      orderBy: { date: "desc" },
    }),
    prisma.auditLog.findMany({
      where: {
        action: { in: ["entry.cancelled", "entry.runner_removed", "entry.unpaid_dropped"] },
        target: { in: or.map((row) => entryTarget(row.year, row.id)) },
      },
      select: { target: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const metaByKey = new Map(metas.map((m) => [`${m.year}:${m.id}`, m]));
  const bankByKey = new Map<string, (typeof bankTxs)[number]>();
  for (const tx of bankTxs) {
    if (tx.registrationId == null || tx.year == null) continue;
    const key = `${tx.year}:${tx.registrationId}`;
    if (!bankByKey.has(key)) bankByKey.set(key, tx);
  }
  const auditByTarget = new Map<string, Date>();
  for (const row of audits) {
    if (row.target && !auditByTarget.has(row.target)) auditByTarget.set(row.target, row.createdAt);
  }

  const result: EntryRefund[] = [];
  for (const reg of regs) {
    const key = `${reg.year}:${reg.id}`;
    const meta = metaByKey.get(key);
    const paid = paidByKey.get(key) ?? 0;
    const fee = reg.lines.reduce((sum, line) => sum + (line.entryFee ?? 0), 0);
    const refund = refundableAmount({
      status: reg.status,
      lineCount: reg.lines.length,
      fee,
      paid,
      refundedAt: meta?.refundedAt ?? null,
    });
    if (refund <= 0) continue;
    const bank = bankByKey.get(key);
    const withdrawnAt =
      meta?.autoCancelledAt ?? auditByTarget.get(entryTarget(reg.year, reg.id)) ?? null;
    result.push({
      year: reg.year,
      registrationId: reg.id,
      name: reg.name,
      email: reg.email,
      paid,
      fee,
      refund,
      counterAccount: bank?.counterAccount ?? null,
      counterName: bank?.counterName ?? null,
      withdrawnAt,
      status: reg.status,
      kind: refundKind({ status: reg.status, lineCount: reg.lines.length }),
      autoCancelled: meta?.autoCancelledAt != null,
    });
  }
  return result.sort((a, b) => {
    const ta = a.withdrawnAt?.getTime() ?? 0;
    const tb = b.withdrawnAt?.getTime() ?? 0;
    if (tb !== ta) return tb - ta;
    if (a.year !== b.year) return b.year - a.year;
    return a.registrationId - b.registrationId;
  });
}

export function toRefundExportRows(
  rows: readonly EntryRefund[],
  locale: "cs" | "en" = "cs",
): RefundExportRow[] {
  return rows.map((row) => ({
    year: row.year,
    registrationId: row.registrationId,
    name: row.name,
    email: row.email,
    paid: row.paid,
    fee: row.fee,
    refund: row.refund,
    counterAccount: row.counterAccount,
    counterName: row.counterName,
    withdrawnAt: row.withdrawnAt,
    statusLabel: refundStatusLabel(row.status, locale),
    vs: variableSymbol(row.year, row.registrationId),
  }));
}

/** Zpětná kompatibilita: jen auto-storno s platbou, ještě nevrácené. */
export async function loadCancelledEntryRefunds(year: number): Promise<CancelledEntryRefund[]> {
  const all = await loadEntryRefunds(year);
  return all
    .filter((row) => row.autoCancelled)
    .map((row) => ({
      year: row.year,
      registrationId: row.registrationId,
      email: row.email,
      autoCancelledAt: row.withdrawnAt ?? new Date(0),
      paid: row.paid,
    }));
}

export function formatRefundKc(value: number): string {
  return formatListAmount(value, "cs");
}

export { toPaymentRegistrationId };
