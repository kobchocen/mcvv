import { randomUUID } from "node:crypto";

import { prisma } from "@/lib/db/client";
import type { FinishSyncPlan } from "@/lib/live/finish-core";
import { byPosition, FINISH_SPLIT, LIVE_STATIONS_KEY, parseStations } from "@/lib/live/stations";
import { enqueueMail, sendMail } from "@/lib/mail/queue";
import { mailBlockedInTest } from "@/lib/mail/test-block";
import { normalizeEmail, promotionOptOuts, unsubscribeUrl } from "@/lib/newsletter/core";
import { newsletterOrigin } from "@/lib/newsletter/origin";
import { ensureOptOutTokens, tokenFor } from "@/lib/newsletter/store";
import { loadRoster } from "@/lib/race/roster";
import { currentTestContext } from "@/lib/testmode/context";

import {
  comparePersonalBest,
  decideFinishMail,
  FINISH_MAIL_KIND,
  finishDedupeKey,
  finishMailDispatchBlocked,
  finishPreviewBlockReason,
  finishPreviewDedupeKey,
  isFinishPreviewScenario,
  isValidFinishTime,
  renderFinishMail,
  sampleFinishMailInput,
  type FinishPreviewScenario,
  type FinishMailQueueStatus,
  type FinishSplit,
} from "./finish-core";

/**
 * Po úspěšném zápisu cílových časů: zařadí / aktualizuje / zruší doběhový e-mail.
 * Chyba se jen zaloguje – nesmí shodit uložení času v cíli.
 */
export async function scheduleFinishMailsAfterSync(
  year: number,
  sync: Pick<FinishSyncPlan, "insert" | "update" | "remove">,
  now = new Date(),
): Promise<void> {
  try {
    await applyFinishMailSync(year, sync, now);
  } catch (error) {
    console.error("[finish-mail] enqueue failed", error);
  }
}

async function applyFinishMailSync(
  year: number,
  sync: Pick<FinishSyncPlan, "insert" | "update" | "remove">,
  now: Date,
): Promise<void> {
  if (
    finishMailDispatchBlocked(year, currentTestContext() != null) ||
    mailBlockedInTest(FINISH_MAIL_KIND)
  ) {
    return;
  }
  const upserts = [...sync.insert, ...sync.update].filter((row) => isValidFinishTime(row.time));
  const removed = sync.remove.map((row) => row.bib);
  const bibs = [...new Set([...upserts.map((row) => row.bib), ...removed])];
  if (bibs.length === 0) return;

  const roster = await loadRoster(year, { bib: { in: bibs } });
  const byBib = new Map(roster.map((row) => [row.bib, row]));
  const runnerIds = [...new Set(roster.map((row) => row.runnerId))];
  if (runnerIds.length === 0) return;

  const timeByRunner = new Map<string, { change: "upsert" | "remove"; time: number | null }>();
  for (const bib of removed) {
    const runner = byBib.get(bib);
    if (runner) timeByRunner.set(runner.runnerId, { change: "remove", time: null });
  }
  for (const row of upserts) {
    const runner = byBib.get(row.bib);
    if (runner) timeByRunner.set(runner.runnerId, { change: "upsert", time: row.time });
  }
  if (timeByRunner.size === 0) return;

  const accounts = await prisma.user.findMany({
    where: { runnerId: { in: [...timeByRunner.keys()] } },
    select: { email: true, emailVerified: true, runnerId: true, promotionOptOut: true },
  });
  const emails = [
    ...new Set(
      accounts.map((row) => normalizeEmail(row.email)).filter((value): value is string => !!value),
    ),
  ];
  const [unsubscribed, promotions, queued, stationsRow, best, splitRows] = await Promise.all([
    emails.length === 0
      ? Promise.resolve([])
      : prisma.newsletterOptOut.findMany({
          where: { email: { in: emails }, unsubscribedAt: { not: null } },
          select: { email: true },
        }),
    emails.length === 0
      ? Promise.resolve([])
      : prisma.registration.findMany({
          where: { email: { in: emails } },
          select: {
            email: true,
            promotion: true,
            year: true,
            created: true,
            id: true,
            _count: { select: { lines: true } },
          },
        }),
    prisma.mailQueue.findMany({
      where: { dedupeKey: { in: [...timeByRunner.keys()].map((id) => finishDedupeKey(year, id)) } },
      select: { id: true, dedupeKey: true, status: true },
    }),
    prisma.setting.findUnique({ where: { key: LIVE_STATIONS_KEY }, select: { text: true } }),
    prisma.result.groupBy({
      by: ["runnerId"],
      where: { runnerId: { in: [...timeByRunner.keys()] }, year: { not: year }, time: { gt: 0 } },
      _min: { time: true },
    }),
    prisma.split.findMany({
      where: { year, bib: { in: bibs }, split: { not: FINISH_SPLIT } },
      select: { bib: true, split: true, time: true },
    }),
  ]);

  const optedOut = promotionOptOuts(
    accounts.map((row) => ({ email: row.email, promotionOptOut: row.promotionOptOut })),
    promotions.map((row) => ({
      email: row.email,
      promotion: row.promotion,
      year: row.year,
      created: row.created,
      id: row.id,
      lineCount: row._count.lines,
    })),
  );
  for (const row of unsubscribed) {
    const email = normalizeEmail(row.email);
    if (email) optedOut.add(email);
  }

  const queuedByKey = new Map(queued.map((row) => [row.dedupeKey, row]));
  const accountByRunner = new Map(accounts.map((row) => [row.runnerId!, row]));
  const bestByRunner = new Map(best.map((row) => [row.runnerId, row._min.time ?? null]));
  const stations = byPosition(parseStations(stationsRow?.text));
  const labelByCode = new Map(stations.map((station) => [station.code, station.label]));
  const splitsByBib = new Map<number, FinishSplit[]>();
  for (const row of splitRows) {
    const list = splitsByBib.get(row.bib) ?? [];
    list.push({
      code: row.split,
      label: labelByCode.get(row.split) ?? `Mezičas ${row.split}`,
      time: row.time,
    });
    splitsByBib.set(row.bib, list);
  }
  for (const list of splitsByBib.values()) {
    list.sort((a, b) => {
      const ia = stations.findIndex((station) => station.code === a.code);
      const ib = stations.findIndex((station) => station.code === b.code);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.code.localeCompare(b.code);
    });
  }

  const site = await newsletterOrigin();
  for (const [runnerId, change] of timeByRunner) {
    const account = accountByRunner.get(runnerId) ?? null;
    const email = normalizeEmail(account?.email);
    const dedupeKey = finishDedupeKey(year, runnerId);
    const existing = queuedByKey.get(dedupeKey) ?? null;
    const decision = decideFinishMail({
      year,
      change: change.change,
      time: change.time,
      account,
      optedOut: email ? optedOut.has(email) : false,
      existing: existing ? { status: existing.status as FinishMailQueueStatus } : null,
    });
    if (decision.action === "cancel_pending" && existing) {
      await prisma.mailQueue.deleteMany({ where: { id: existing.id, status: "pending" } });
      continue;
    }
    if (decision.action !== "enqueue" && decision.action !== "update_pending") continue;
    if (!account || !email || !isValidFinishTime(change.time)) continue;
    const runner = roster.find((row) => row.runnerId === runnerId);
    if (!runner) continue;
    await ensureOptOutTokens([email]);
    const token = await tokenFor(email);
    const mail = renderFinishMail({
      year,
      runnerName: runner.runnerName,
      runnerId,
      time: change.time,
      splits: splitsByBib.get(runner.bib) ?? [],
      comparison: comparePersonalBest(change.time, bestByRunner.get(runnerId) ?? null),
      site,
      unsubscribeUrl: unsubscribeUrl(site, token),
    });
    const notBefore = new Date(now.getTime() + decision.delayMs);
    if (decision.action === "update_pending" && existing) {
      await prisma.mailQueue.updateMany({
        where: { id: existing.id, status: "pending" },
        data: {
          toEmail: email,
          subject: mail.subject.slice(0, 300),
          html: mail.html,
          text: mail.text,
          notBefore,
        },
      });
      continue;
    }
    await enqueueMail({
      ...mail,
      to: email,
      kind: FINISH_MAIL_KIND,
      dedupeKey,
      notBefore,
    });
  }
}

export type FinishPreviewSendResult =
  | { ok: true; status: "sent" | "queued" | "failed"; to: string; scenario: FinishPreviewScenario }
  | { ok: false; reason: "test_mode" | "invalid_admin_email" | "invalid_scenario" };

/**
 * Zkušební e-mail po doběhu s ukázkovými daty, jen na adresu přihlášeného admina.
 * Nečte cílové časy ani skutečné běžce, nezařazuje nic do ostré rozesílky a funguje
 * i bez zveřejněných výsledků a za běžícího testovacího režimu (admin akce neběží v testovacím
 * kontextu; kdyby ano, pošta se blokuje jako všude jinde).
 */
export async function sendFinishPreview(input: {
  year: number;
  adminEmail: string;
  scenario: FinishPreviewScenario | string;
}): Promise<FinishPreviewSendResult> {
  if (
    finishPreviewBlockReason(currentTestContext() != null) ||
    mailBlockedInTest(FINISH_MAIL_KIND)
  ) {
    return { ok: false, reason: "test_mode" };
  }
  const adminEmail = normalizeEmail(input.adminEmail);
  const nonce = randomUUID();
  const dedupeKey = adminEmail ? finishPreviewDedupeKey(input.year, adminEmail, nonce) : null;
  if (!adminEmail || !dedupeKey) return { ok: false, reason: "invalid_admin_email" };
  if (!isFinishPreviewScenario(input.scenario)) return { ok: false, reason: "invalid_scenario" };
  const site = await newsletterOrigin();
  await ensureOptOutTokens([adminEmail]);
  const token = await tokenFor(adminEmail);
  const mail = renderFinishMail({
    year: input.year,
    ...sampleFinishMailInput(input.scenario),
    site,
    unsubscribeUrl: unsubscribeUrl(site, token),
    preview: true,
  });
  const status = await sendMail({ ...mail, to: adminEmail, kind: FINISH_MAIL_KIND, dedupeKey });
  return { ok: true, status, to: adminEmail, scenario: input.scenario };
}
