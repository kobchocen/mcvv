/**
 * Společná část auto-storna: zaplacené běžce nenechá zrušit.
 * Buď zruší celou přihlášku (nikdo není zaplacený), nebo jen smaže nezaplacené řádky.
 */
import type { Prisma } from "@prisma/client";

import { cancellationDetail, type CancelLine } from "@/lib/entries/cancel-core";
import { entryTarget } from "@/lib/entries/changes-core";
import {
  allocatePayments,
  autoCancelPlan,
  unpaidRunnerIdSet,
  type AutoCancelPlan,
  type ConfirmCoverage,
} from "@/lib/entries/line-payment";
import { confirmCoverage, nextStatusFromAllocation } from "@/lib/entries/status";
import { ENTRY_STATUS } from "@/lib/entries/status-codes";

export type AutoCancelLine = CancelLine & { created: Date | null };

export type AutoCancelOutcome = {
  plan: AutoCancelPlan;
  dropped: AutoCancelLine[];
  kept: AutoCancelLine[];
  paid: number;
};

export function planAutoCancel(
  lines: AutoCancelLine[],
  paid: number,
  confirm?: ConfirmCoverage,
): AutoCancelOutcome & { plan: AutoCancelPlan } {
  const allocation = allocatePayments(
    lines.map((line) => ({
      runnerId: line.runnerId,
      fee: line.entryFee ?? 0,
      created: line.created,
    })),
    paid,
    confirm,
  );
  const unpaid = unpaidRunnerIdSet(allocation);
  const dropped = lines.filter((line) => unpaid.has(line.runnerId));
  const kept = lines.filter((line) => !unpaid.has(line.runnerId));
  return { plan: autoCancelPlan(allocation), dropped, kept, paid };
}

export async function applyAutoCancel(
  tx: Prisma.TransactionClient,
  input: {
    year: number;
    id: number;
    name: string | null;
    lines: AutoCancelLine[];
    paid: number;
    now: Date;
    actor: { actorUserId: null; actorEmail: string; actorRole: string };
    meta: Record<string, unknown>;
    auto: string;
    wasConfirmed: boolean;
    /** Čas potvrzení; bez něj se u potvrzené přihlášky berou jako zaplacení všichni běžci. */
    confirmedAt?: Date | null;
    /** U úplného storna nastaví auto_zruseno_at (volitelné). */
    setAutoCancelledAt: boolean;
  },
): Promise<AutoCancelOutcome | null> {
  const confirm = confirmCoverage(
    input.wasConfirmed ? ENTRY_STATUS.confirmed : null,
    input.confirmedAt,
  );
  const outcome = planAutoCancel(input.lines, input.paid, confirm);
  if (outcome.plan === "none") return null;
  if (outcome.plan === "cancel_all") {
    const claimed = await tx.registration.updateMany({
      where: {
        year: input.year,
        id: input.id,
        status: { not: ENTRY_STATUS.cancelled },
      },
      data: { status: ENTRY_STATUS.cancelled },
    });
    if (claimed.count !== 1) return null;
    await tx.registrationLine.deleteMany({ where: { year: input.year, registrationId: input.id } });
    if (input.setAutoCancelledAt) {
      await tx.registrationMeta.upsert({
        where: { year_id: { year: input.year, id: input.id } },
        create: { year: input.year, id: input.id, autoCancelledAt: input.now },
        update: { autoCancelledAt: input.now },
      });
    }
    await tx.auditLog.create({
      data: {
        ...input.actor,
        action: "entry.cancelled",
        target: entryTarget(input.year, input.id),
        meta: input.meta,
        detail: {
          ...cancellationDetail({
            year: input.year,
            registrationId: input.id,
            registrationName: input.name,
            lines: input.lines,
            paid: input.paid,
          }),
          auto: input.auto,
        },
      },
    });
    return outcome;
  }

  const claimed = await tx.registration.findFirst({
    where: { year: input.year, id: input.id, status: { not: ENTRY_STATUS.cancelled } },
    select: { id: true, status: true },
  });
  if (!claimed) return null;
  const unpaidIds = outcome.dropped.map((line) => line.runnerId);
  await tx.registrationLine.deleteMany({
    where: { year: input.year, registrationId: input.id, runnerId: { in: unpaidIds } },
  });
  const keptFee = outcome.kept.reduce((sum, line) => sum + (line.entryFee ?? 0), 0);
  const keptAllocation = allocatePayments(
    outcome.kept.map((line) => ({
      runnerId: line.runnerId,
      fee: line.entryFee ?? 0,
      created: line.created,
    })),
    input.paid,
    confirm,
  );
  const status = nextStatusFromAllocation(
    claimed.status,
    keptFee,
    input.paid,
    keptAllocation,
    input.wasConfirmed,
  );
  await tx.registration.update({
    where: { year_id: { year: input.year, id: input.id } },
    data: { status },
  });
  await tx.auditLog.create({
    data: {
      ...input.actor,
      action: "entry.unpaid_dropped",
      target: entryTarget(input.year, input.id),
      meta: input.meta,
      detail: {
        ...cancellationDetail({
          year: input.year,
          registrationId: input.id,
          registrationName: input.name,
          lines: outcome.dropped,
          paid: input.paid,
        }),
        auto: input.auto,
        kept: outcome.kept.map((line) => line.runnerId),
      },
    },
  });
  return outcome;
}
