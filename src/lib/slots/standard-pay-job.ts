import { revalidateTag } from "next/cache";

import { paymentRegistrationId } from "@/lib/admin/parse";
import { systemAuditMeta } from "@/lib/audit/log";
import { prisma } from "@/lib/db/client";
import { freeConfirmRedirected } from "@/lib/entries/auto-confirm";
import { allocatePayments, unpaidRunnerIdSet } from "@/lib/entries/line-payment";
import { confirmCoverage } from "@/lib/entries/status";
import { applyAutoCancel } from "@/lib/slots/auto-cancel-apply";
import { ENTRY_STATUS } from "@/lib/entries/status-codes";
import { currentRaceYear } from "@/lib/entries/year";
import { publicOnsiteUntilDate } from "@/lib/race/start-text";
import { env } from "@/lib/env";
import { HOME_COUNTS_TAG } from "@/lib/home/summary-core";
import { enqueueMail } from "@/lib/mail/queue";
import { alertPayments } from "@/lib/payments/job";
import { getOrganizerEmail } from "@/lib/settings/messages";

import { slotOf, standardPayMailAt } from "./core";

import { onsiteWindow } from "./defaults";
import {
  autoCancelMailDedupeKey,
  cancelReadiness,
  hasMailAddress,
  needsStandardPayment,
  standardPayMailDedupeKey,
  standardPayPhase,
  type StandardPayPhase,
} from "./standard-pay-core";
import {
  renderAutoCancelMail,
  renderStandardPayMail,
  renderUnpaidDroppedMail,
  type StandardPayMailInput,
} from "./standard-pay-render";

/** Aktér auditu za plánovaný job (bez účtu). */
const SYSTEM_ACTOR = { actorUserId: null, actorEmail: "system@mcvv", actorRole: "system" } as const;

export type StandardPayResult = {
  dryRun: boolean;
  phase: StandardPayPhase | "off";
  mailed: number;
  cancelled: number;
  /** Lhůta uplynula, ale čeká se na stažení plateb zahájené po lhůtě. */
  waiting: boolean;
  forced: boolean;
};

/**
 * Doplatek standardních přihlášek – volá cron připomínek (každých 15 min), idempotentní.
 * 1. Od `doplatek_std_mail` v den lhůty do lhůty: jednou e-mail „zaplaťte dnes do …“
 *    nezaplaceným placeným standardním přihláškám (claim `doplatek_mail_at`).
 * 2. Po lhůtě (`doplatek_std_do`) a stažení plateb: automatické zrušení (stav 0, řádky
 *    smazané, platby zůstávají → k vrácení), audit `entry.cancelled` (system), e-mail.
 * Mimo produkci se e-maily posílají na pořadatelský e-mail; `dryRun` jen počítá.
 */
export async function runStandardPayment(options: {
  now?: Date;
  dryRun: boolean;
}): Promise<StandardPayResult> {
  const now = options.now ?? new Date();
  const { dryRun } = options;
  const result: StandardPayResult = {
    dryRun,
    phase: "off",
    mailed: 0,
    cancelled: 0,
    waiting: false,
    forced: false,
  };
  const race = await currentRaceYear();
  const { year, slots, standardEnd, standardPayUntil: payUntil, slotSettings } = race;
  const onsite = slotOf(slots, "onsite");
  // Jen ročníky s termíny; po dni závodu už nic (ochrana proti opožděnému nasazení).
  if (slots.length === 0 || !standardEnd || !payUntil || !race.raceDate) return result;
  if (now.getTime() < standardEnd.getTime()) return { ...result, phase: "before" };
  if (onsite && now.getTime() >= onsite.to.getTime()) return result;

  const mailAt = standardPayMailAt(payUntil, slotSettings.standardPayMailS);
  const phase = standardPayPhase(now, { mailAt, payUntil });
  result.phase = phase;
  if (phase === "before") return result;

  let forced = false;
  if (phase === "cancel") {
    const lastOk = await prisma.jobRun.findFirst({
      where: { job: "payments", ok: true, finishedAt: { not: null }, startedAt: { gte: payUntil } },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true },
    });
    const readiness = cancelReadiness(now, payUntil, lastOk?.startedAt ?? null);
    if (!readiness.ready) return { ...result, waiting: true };
    forced = readiness.forced;
    result.forced = forced;
  }

  const [regs, payments, metas] = await Promise.all([
    prisma.registration.findMany({
      where: { year, status: { in: [ENTRY_STATUS.unpaid, ENTRY_STATUS.partial] } },
      include: {
        lines: {
          select: {
            runnerId: true,
            entryFee: true,
            created: true,
            runner: { select: { name: true } },
            category: { select: { name: true } },
          },
          orderBy: { runnerId: "asc" },
        },
      },
    }),
    prisma.payment.findMany({ where: { year }, select: { registrationId: true, amount: true } }),
    prisma.registrationMeta.findMany({ where: { year } }),
  ]);
  const paidById = new Map<number, number>();
  for (const payment of payments) {
    const id = paymentRegistrationId(payment.registrationId);
    paidById.set(id, (paidById.get(id) ?? 0) + (payment.amount ?? 0));
  }
  const metaById = new Map(metas.map((meta) => [meta.id, meta]));
  const site = (env.AUTH_ORIGIN ?? "https://www.mcvv.org").replace(/\/$/, "");
  const redirected = freeConfirmRedirected();
  const organizerEmail = redirected ? await getOrganizerEmail() : null;
  const late = slotOf(slots, "late");
  // Okno pro e-mail: veřejný konec přihlášek na místě (2026 = 9:45). Job dál končí podle živého slotu.
  const onsiteHours =
    onsite ?? onsiteWindow(race.raceDate, slotSettings.officeOpensS, slotSettings.onsiteUntilS);
  const onsiteInfo = {
    raceDate: onsiteHours.from,
    from: onsiteHours.from,
    to: publicOnsiteUntilDate(year, onsiteHours.to),
    feeAdult: onsite?.feeAdult ?? 200,
    feeYouth: onsite?.feeYouth ?? 100,
  };
  const lateInfo =
    late?.active && late.to.getTime() > now.getTime()
      ? { to: late.to, feeAdult: late.feeAdult, feeYouth: late.feeYouth }
      : null;

  const recipient = (email: string) => organizerEmail ?? email.trim().toLowerCase();
  const subjectFor = (email: string, subject: string) =>
    redirected
      ? `[TEST – pro ${email.trim().toLowerCase().replace(/@.*/, "@…")}] ${subject}`
      : subject;

  for (const reg of regs) {
    const meta = metaById.get(reg.id);
    const fee = reg.lines.reduce((sum, line) => sum + (line.entryFee ?? 0), 0);
    const paid = paidById.get(reg.id) ?? 0;
    if (
      !needsStandardPayment({
        status: reg.status,
        email: reg.email,
        fee,
        paid,
        slot: meta?.slot ?? null,
      })
    )
      continue;
    // Částečně zaplacená (zaplacení / potvrzení běžci + dohlášení nezaplacení): e-mail
    // jmenuje jen nezaplacené a upozorní, že se odhlásí jen oni, ne celá přihláška.
    const allocation = allocatePayments(
      reg.lines.map((line) => ({
        runnerId: line.runnerId,
        fee: line.entryFee ?? 0,
        created: line.created,
      })),
      paid,
      confirmCoverage(reg.status, meta?.confirmedAt ?? null),
    );
    const unpaidIds = unpaidRunnerIdSet(allocation);
    const partial = allocation.partial
      ? {
          unpaid: reg.lines
            .filter((line) => unpaidIds.has(line.runnerId))
            .map((line) => ({ runner: line.runner?.name ?? "", fee: line.entryFee ?? 0 })),
          kept: reg.lines
            .filter((line) => !unpaidIds.has(line.runnerId))
            .map((line) => ({ runner: line.runner?.name ?? "" })),
        }
      : null;
    const mailInput: StandardPayMailInput = {
      year,
      id: reg.id,
      lines: reg.lines.map((line) => ({
        runner: line.runner?.name ?? "",
        fee: line.entryFee ?? 0,
      })),
      partial,
      fee,
      paid,
      site,
      standardEnd,
      payUntil,
      late: lateInfo,
      onsite: onsiteInfo,
    };

    if (phase === "mail") {
      if (meta?.standardPayMailAt || !hasMailAddress(reg.email)) continue;
      if (dryRun) {
        result.mailed += 1;
        continue;
      }
      await prisma.registrationMeta.createMany({
        data: [{ year, id: reg.id }],
        skipDuplicates: true,
      });
      const claimed = await prisma.registrationMeta.updateMany({
        where: { year, id: reg.id, standardPayMailAt: null },
        data: { standardPayMailAt: now },
      });
      if (claimed.count !== 1) continue;
      const mail = renderStandardPayMail(mailInput);
      await enqueueMail({
        ...mail,
        subject: subjectFor(reg.email, mail.subject),
        to: recipient(reg.email),
        kind: "confirmation",
        dedupeKey: standardPayMailDedupeKey(year, reg.id),
      });
      result.mailed += 1;
      continue;
    }

    // phase === "cancel"
    if (dryRun) {
      result.cancelled += 1;
      continue;
    }
    const outcome = await prisma.$transaction(async (tx) => {
      const paidNow = (
        await tx.payment.findMany({
          where: { year },
          select: { registrationId: true, amount: true },
        })
      )
        .filter((payment) => paymentRegistrationId(payment.registrationId) === reg.id)
        .reduce((sum, payment) => sum + (payment.amount ?? 0), 0);
      return applyAutoCancel(tx, {
        year,
        id: reg.id,
        name: reg.name,
        lines: reg.lines,
        paid: paidNow,
        now,
        actor: SYSTEM_ACTOR,
        meta: systemAuditMeta(
          "standard-pay-job",
          "entry.cancelled",
          `registration:${year}/${reg.id}`,
        ),
        auto: "unpaid_standard",
        wasConfirmed: meta?.confirmedAt != null || reg.status === ENTRY_STATUS.confirmed,
        confirmedAt: meta?.confirmedAt ?? null,
        setAutoCancelledAt: true,
      });
    });
    if (!outcome) continue;
    result.cancelled += 1;
    if (hasMailAddress(reg.email)) {
      const droppedInput = {
        ...mailInput,
        lines: outcome.dropped.map((line) => ({
          runner: line.runner?.name ?? "",
          fee: line.entryFee ?? 0,
        })),
      };
      const mail =
        outcome.plan === "drop_unpaid"
          ? renderUnpaidDroppedMail({
              ...droppedInput,
              kept: outcome.kept.map((line) => ({ runner: line.runner?.name ?? "" })),
            })
          : renderAutoCancelMail(droppedInput);
      await enqueueMail({
        ...mail,
        subject: subjectFor(reg.email, mail.subject),
        to: recipient(reg.email),
        kind: "confirmation",
        dedupeKey: autoCancelMailDedupeKey(year, reg.id),
      });
    }
  }
  if (result.cancelled > 0 && !dryRun) {
    revalidateTag(HOME_COUNTS_TAG, "max");
    if (forced) {
      await alertPayments(
        "autocancel-forced",
        `Nezaplacené standardní přihlášky (${result.cancelled}) byly zrušeny bez úspěšného stažení plateb po lhůtě. Zkontrolujte platby na zrušené přihlášky.`,
        now,
      );
    }
  }
  return result;
}
