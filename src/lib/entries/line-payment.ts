/**
 * Párování plateb po běžcích: FIFO podle data přihlášení řádku (pak runnerId).
 * Zaplacený běžec zůstává zaplacený i po dohlášení dalšího do stejné přihlášky.
 * Částka k vrácení = zaplaceno minus aktuální startovné (u zrušené / bez běžců celé zaplaceno).
 */
import { ENTRY_STATUS } from "@/lib/entries/status-codes";

export type PaymentLineInput = {
  runnerId: string;
  fee: number;
  created: Date | null | undefined;
};

export type AllocatedLine = {
  runnerId: string;
  fee: number;
  covered: number;
  paid: boolean;
};

export type PaymentAllocation = {
  lines: AllocatedLine[];
  paidCount: number;
  unpaidCount: number;
  paidFee: number;
  unpaidFee: number;
  overpay: number;
  /** Přihláška má zaplacené i nezaplacené běžce. */
  partial: boolean;
  /** Všichni běžci jsou pokrytí (nebo přihláška nemá řádky). */
  fullyPaid: boolean;
};

function lineTime(created: Date | null | undefined): number {
  return created?.getTime() ?? 0;
}

/** Stabilní pořadí: dřív přihlášený běžec dřív čerpá platbu. */
export function sortLinesForPayment<T extends PaymentLineInput>(lines: readonly T[]): T[] {
  return [...lines].sort((a, b) => {
    const dt = lineTime(a.created) - lineTime(b.created);
    if (dt !== 0) return dt;
    return (a.runnerId ?? "").localeCompare(b.runnerId ?? "");
  });
}

export function allocatePayments(
  lines: readonly PaymentLineInput[],
  paid: number,
): PaymentAllocation {
  const amount = Math.max(0, paid);
  let remaining = amount;
  const allocated: AllocatedLine[] = sortLinesForPayment(lines).map((line) => {
    const fee = Math.max(0, line.fee);
    const covered = Math.min(fee, remaining);
    remaining -= covered;
    return { runnerId: line.runnerId, fee, covered, paid: covered >= fee };
  });
  const paidCount = allocated.filter((line) => line.paid).length;
  const unpaidCount = allocated.length - paidCount;
  const paidFee = allocated.filter((line) => line.paid).reduce((sum, line) => sum + line.fee, 0);
  const unpaidFee = allocated.filter((line) => !line.paid).reduce((sum, line) => sum + line.fee, 0);
  return {
    lines: allocated,
    paidCount,
    unpaidCount,
    paidFee,
    unpaidFee,
    overpay: remaining,
    partial: paidCount > 0 && unpaidCount > 0,
    fullyPaid: unpaidCount === 0,
  };
}

export function paidRunnerIdSet(allocation: PaymentAllocation): Set<string> {
  return new Set(allocation.lines.filter((line) => line.paid).map((line) => line.runnerId));
}

export function unpaidRunnerIdSet(allocation: PaymentAllocation): Set<string> {
  return new Set(allocation.lines.filter((line) => !line.paid).map((line) => line.runnerId));
}

/**
 * Kolik vrátit plátci. `refundedAt` už označené vrácení vynuluje.
 * U zrušené přihlášky nebo bez běžců se vrací celá platba, jinak přeplatek (paid − fee).
 */
export function refundableAmount(input: {
  status: number | null | undefined;
  lineCount: number;
  fee: number;
  paid: number;
  refundedAt?: Date | null;
}): number {
  if (input.refundedAt) return 0;
  const paid = Math.max(0, input.paid);
  if (paid === 0) return 0;
  if (input.status === ENTRY_STATUS.cancelled || input.lineCount === 0) return paid;
  return Math.max(0, paid - Math.max(0, input.fee));
}

/** Plán auto-storna: zaplacené běžce nikdy nestorovat. */
export type AutoCancelPlan = "none" | "cancel_all" | "drop_unpaid";

export function autoCancelPlan(allocation: PaymentAllocation): AutoCancelPlan {
  if (allocation.unpaidCount === 0) return "none";
  if (allocation.paidCount === 0) return "cancel_all";
  return "drop_unpaid";
}
