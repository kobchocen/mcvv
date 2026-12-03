"use server";

import { revalidatePath, revalidateTag } from "next/cache";

import { formInt } from "@/lib/admin/parse";
import { writeAudit } from "@/lib/audit/log";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { cancellationDetail } from "@/lib/entries/cancel-core";
import { entryTarget } from "@/lib/entries/changes-core";
import { paidAmount } from "@/lib/entries/fee";
import { ownLateCancelDenial } from "@/lib/entries/late-cancel-core";
import { ENTRY_STATUS } from "@/lib/entries/status-codes";
import { HOME_COUNTS_TAG } from "@/lib/home/summary-core";
import { isPaidStatus } from "@/lib/slots/late-core";

export type CancelOwnLateState = { ok?: true; error?: "invalid" | "paid" };

function revalidateMyEntry() {
  revalidatePath("/[locale]/prihlasky", "page");
  revalidatePath("/[locale]/prihlaseni-zavodnici", "page");
  revalidatePath("/[locale]", "page");
  revalidateTag(HOME_COUNTS_TAG, "max");
}

/**
 * Přihlašující zruší vlastní odeslanou nezaplacenou pozdní přihlášku (před platbou).
 * Stejný dopad jako admin `cancelLateNow` před lhůtou: stav 0, řádky pryč, platby
 * zůstávají → k vrácení v /admin/platby, bez `autoCancelledAt` a bez e-mailu.
 */
export async function cancelOwnLateRegistration(
  _prev: CancelOwnLateState,
  formData: FormData,
): Promise<CancelOwnLateState> {
  const session = await getSession();
  const year = formInt(formData, "year");
  const id = formInt(formData, "registrationId");
  if (!session || year === null || id === null) {
    return { error: "invalid" };
  }

  const [reg, meta] = await Promise.all([
    prisma.registration.findUnique({
      where: { year_id: { year, id } },
      select: {
        name: true,
        email: true,
        status: true,
        lines: {
          select: {
            runnerId: true,
            entryFee: true,
            runner: { select: { name: true } },
            category: { select: { name: true } },
          },
          orderBy: { runnerId: "asc" },
        },
      },
    }),
    prisma.registrationMeta.findUnique({
      where: { year_id: { year, id } },
      select: { slot: true, submittedAt: true, payUntil: true },
    }),
  ]);
  const denial = ownLateCancelDenial(
    session.email,
    reg && meta
      ? {
          email: reg.email,
          status: reg.status,
          slot: meta.slot,
          submittedAt: meta.submittedAt,
          payUntil: meta.payUntil,
        }
      : null,
  );
  if (denial === "already_paid") return { error: "paid" };
  if (denial) return { error: "invalid" };

  const paid = await paidAmount(year, id);
  const cancelled = await prisma.$transaction(async (tx) => {
    const claimed = await tx.registration.updateMany({
      where: { year, id, status: { in: [ENTRY_STATUS.empty, ENTRY_STATUS.unpaid] } },
      data: { status: ENTRY_STATUS.cancelled },
    });
    if (claimed.count !== 1) return false;
    await tx.registrationLine.deleteMany({ where: { year, registrationId: id } });
    await writeAudit(
      {
        actor: session,
        action: "entry.cancelled",
        target: entryTarget(year, id),
        detail: {
          ...cancellationDetail({
            year,
            registrationId: id,
            registrationName: reg!.name,
            lines: reg!.lines,
            paid,
          }),
          auto: "late_user",
        },
      },
      tx,
    );
    return true;
  });
  if (!cancelled) {
    // Souběh: mezitím došla platba, nebo přihlášku zrušil job / admin.
    const current = await prisma.registration.findUnique({
      where: { year_id: { year, id } },
      select: { status: true },
    });
    if (current && (isPaidStatus(current.status) || current.status === ENTRY_STATUS.partial)) {
      return { error: "paid" };
    }
    return { error: "invalid" };
  }
  revalidateMyEntry();
  return { ok: true };
}
