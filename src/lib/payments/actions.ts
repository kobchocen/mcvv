"use server";

import { revalidatePath, revalidateTag } from "next/cache";

import { requireSection } from "@/lib/admin/access";
import {
  formInt,
  formString,
  paymentRegistrationId,
  toPaymentRegistrationId,
} from "@/lib/admin/parse";
import { HOME_COUNTS_TAG } from "@/lib/home/summary-core";
import { writeAudit } from "@/lib/audit/log";
import { prisma } from "@/lib/db/client";
import { entryTarget } from "@/lib/entries/changes-core";
import { refundableAmount } from "@/lib/entries/line-payment";
import { recalculateRegistrationStatus } from "@/lib/entries/status";
import { ENTRY_STATUS } from "@/lib/entries/status-codes";

function revalidate() {
  revalidatePath("/[locale]/admin/platby", "page");
  revalidatePath("/[locale]/admin/prihlasky", "layout");
  // valid (paid) registrations drive the homepage runner count
  revalidateTag(HOME_COUNTS_TAG, "max");
}

/** Označit nespárovaný pohyb jako vyřízený bez platby (např. jiný příjem klubu, vráceno). */
export async function ignoreBankTx(formData: FormData): Promise<void> {
  const session = await requireSection("entries.payments", "write");
  const id = formInt(formData, "id");
  if (!id) return;
  const note = formString(formData, "note")?.slice(0, 500) ?? null;
  const ignored = await prisma.bankTx.updateMany({
    where: { id, status: "unmatched" },
    data: { status: "ignored", note, resolvedBy: session.email.slice(0, 64) },
  });
  if (ignored.count === 1) {
    await writeAudit({
      actor: session,
      action: "bank_tx.ignored",
      target: `bank_tx:${id}`,
      detail: { note },
    });
  }
  revalidate();
}

/**
 * Ručně přiřadit nespárovaný pohyb k přihlášce (vytvoří platbu, bez auto-potvrzení).
 * Zrušenou přihlášku nelze obnovit platbou – takový pohyb jde k vrácení.
 */
export async function assignBankTx(formData: FormData): Promise<void> {
  const session = await requireSection("entries.payments", "write");
  const id = formInt(formData, "id");
  const registrationId = formInt(formData, "registrationId");
  if (!id || !registrationId) return;
  const tx = await prisma.bankTx.findUnique({ where: { id } });
  if (!tx || tx.status !== "unmatched" || !tx.year) return;
  const year = formInt(formData, "year") ?? tx.year;
  const reg = await prisma.registration.findUnique({
    where: { year_id: { year, id: registrationId } },
    select: { id: true, status: true },
  });
  if (!reg || reg.status === ENTRY_STATUS.cancelled) return;
  const claimed = await prisma.bankTx.updateMany({
    where: { id, status: "unmatched" },
    data: { status: "processing" },
  });
  if (claimed.count !== 1) return;
  const payment = await prisma.payment.create({
    data: {
      year,
      registrationId: toPaymentRegistrationId(registrationId),
      date: tx.date,
      amount: Math.round(Number(tx.amount)),
      author: "fio",
    },
    select: { id: true },
  });
  await prisma.bankTx.update({
    where: { id },
    data: {
      status: "matched",
      year,
      registrationId,
      paymentId: payment.id,
      resolvedBy: session.email.slice(0, 64),
    },
  });
  await writeAudit({
    actor: session,
    action: "payment.created",
    target: entryTarget(year, registrationId),
    detail: {
      paymentId: payment.id,
      bankTxId: id,
      amount: Math.round(Number(tx.amount)),
      date: tx.date.toISOString(),
    },
  });
  await recalculateRegistrationStatus(year, registrationId);
  revalidate();
}

/** Přeplatek vrácen. */
export async function markRefunded(formData: FormData): Promise<void> {
  const session = await requireSection("entries.payments", "write");
  const id = formInt(formData, "id");
  if (!id) return;
  const refunded = await prisma.bankTx.updateMany({
    where: { id, overpaid: { gt: 0 }, refundedAt: null },
    data: { refundedAt: new Date(), resolvedBy: session.email.slice(0, 64) },
  });
  if (refunded.count === 1) {
    const row = await prisma.bankTx.findUnique({
      where: { id },
      select: { overpaid: true, year: true, registrationId: true },
    });
    await writeAudit({
      actor: session,
      action: "bank_tx.refunded",
      target: `bank_tx:${id}`,
      detail: {
        overpaid: row?.overpaid ?? null,
        registration:
          row?.year && row.registrationId !== null
            ? entryTarget(row.year, row.registrationId)
            : null,
      },
    });
  }
  revalidate();
}

/** Platba na zrušenou přihlášku (nespárovaný pohyb) vrácena plátci. */
export async function refundCancelledBankTx(formData: FormData): Promise<void> {
  const session = await requireSection("entries.payments", "write");
  const id = formInt(formData, "id");
  if (!id) return;
  const refunded = await prisma.bankTx.updateMany({
    where: { id, status: "unmatched", reason: "cancelled" },
    data: {
      status: "ignored",
      refundedAt: new Date(),
      note: "vráceno – přihláška zrušena",
      resolvedBy: session.email.slice(0, 64),
    },
  });
  if (refunded.count === 1) {
    const row = await prisma.bankTx.findUnique({
      where: { id },
      select: { amount: true, year: true, registrationId: true },
    });
    await writeAudit({
      actor: session,
      action: "bank_tx.refunded",
      target: `bank_tx:${id}`,
      detail: {
        amount: row ? Math.round(Number(row.amount)) : null,
        reason: "cancelled",
        registration:
          row?.year && row.registrationId !== null
            ? entryTarget(row.year, row.registrationId)
            : null,
      },
    });
  }
  revalidate();
}

/** Označit částku k vrácení u přihlášky jako vrácenou (odhláška, storno, přeplatek). */
export async function markEntryRefunded(formData: FormData): Promise<void> {
  const session = await requireSection("entries.payments", "write");
  const year = formInt(formData, "year");
  const id = formInt(formData, "registrationId");
  if (!year || !id) return;
  const amount = formInt(formData, "amount");
  const now = new Date();
  const marked = await prisma.$transaction(async (tx) => {
    const [reg, payments, meta] = await Promise.all([
      tx.registration.findUnique({
        where: { year_id: { year, id } },
        select: { status: true, lines: { select: { entryFee: true } } },
      }),
      tx.payment.findMany({
        where: { year },
        select: { registrationId: true, amount: true },
      }),
      tx.registrationMeta.findUnique({
        where: { year_id: { year, id } },
        select: { refundedAt: true },
      }),
    ]);
    if (!reg || meta?.refundedAt) return false;
    const paid = payments
      .filter((payment) => paymentRegistrationId(payment.registrationId) === id)
      .reduce((sum, payment) => sum + (payment.amount ?? 0), 0);
    const fee = reg.lines.reduce((sum, line) => sum + (line.entryFee ?? 0), 0);
    const refund = refundableAmount({
      status: reg.status,
      lineCount: reg.lines.length,
      fee,
      paid,
      refundedAt: null,
    });
    if (refund <= 0) return false;
    await tx.registrationMeta.upsert({
      where: { year_id: { year, id } },
      create: { year, id, refundedAt: now },
      update: { refundedAt: now },
    });
    await tx.bankTx.updateMany({
      where: {
        year,
        registrationId: id,
        status: "matched",
        overpaid: { gt: 0 },
        refundedAt: null,
      },
      data: { refundedAt: now },
    });
    return true;
  });
  if (marked) {
    await writeAudit({
      actor: session,
      action: "entry.refunded",
      target: entryTarget(year, id),
      detail: { amount },
    });
  }
  revalidate();
}
