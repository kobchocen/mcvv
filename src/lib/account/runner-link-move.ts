import type { Prisma } from "@prisma/client";

import { planUserRunnerRelink, type UserRunnerLinkRow } from "@/lib/account/runner-link-core";

/** Jen tabulka účtů – v transakci sloučení / změny id běžce. */
type LinkDb = Pick<Prisma.TransactionClient, "user">;

/**
 * Id běžce se změnilo (sloučení #261, změna pohlaví #103): `runner_id` i žádosti
 * se přesunou na nové id. Když má cílový běžec už jiného vlastníka, zdrojovému
 * účtu se vazba uvolní, ať neselže unikátní index.
 */
export async function moveUserRunnerLinks(db: LinkDb, fromId: string, toId: string) {
  const batches = await Promise.all([
    db.user.findMany({
      where: { runnerId: fromId },
      select: { id: true, runnerId: true, requestedRunnerId: true },
    }),
    db.user.findMany({
      where: { requestedRunnerId: fromId },
      select: { id: true, runnerId: true, requestedRunnerId: true },
    }),
    db.user.findMany({
      where: { runnerId: toId },
      select: { id: true, runnerId: true, requestedRunnerId: true },
    }),
  ]);
  const byId = new Map<number, UserRunnerLinkRow>();
  for (const row of batches.flat()) {
    byId.set(row.id, row);
  }
  const updates = planUserRunnerRelink(fromId, toId, [...byId.values()]);
  for (const update of updates) {
    await db.user.update({
      where: { id: update.id },
      data: {
        runnerId: update.runnerId,
        requestedRunnerId: update.requestedRunnerId,
        ...(update.clearClaim ? { runnerClaimRequestedAt: null, runnerClaimNote: null } : {}),
      },
    });
  }
  return updates.length;
}
