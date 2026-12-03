import { randomUUID } from "node:crypto";

import { prisma } from "@/lib/db/client";
import { ENTRY_STATUS } from "@/lib/entries/status-codes";
import { enqueueMail, sendMail } from "@/lib/mail/queue";
import { mailBlockedInTest } from "@/lib/mail/test-block";
import { promotionOptOuts, unsubscribeUrl } from "@/lib/newsletter/core";
import { newsletterOrigin } from "@/lib/newsletter/origin";
import { ensureOptOutTokens, tokenFor } from "@/lib/newsletter/store";
import { loadRoster } from "@/lib/race/roster";
import { loadStartSettings } from "@/lib/race/startlist-load";
import { startSeriesForBib, startTimeForBib } from "@/lib/race/start-time";
import { getSiteSettings } from "@/lib/settings/site";
import { currentTestContext } from "@/lib/testmode/context";

import {
  pickStartlistPreviewDraft,
  planStartlistMails,
  renderStartlistMail,
  startlistDedupeKey,
  startlistMailBlockReason,
  startlistPreviewDedupeKey,
  STARTLIST_MAIL_KIND,
  type StartlistMailAccount,
  type StartlistMailPlan,
  type StartlistPreviewScenario,
  type StartlistRosterRunner,
} from "./startlist-core";

export type StartlistMailPreview = StartlistMailPlan & {
  mailBlockedInTest: boolean;
};

export async function previewStartlistMails(year: number): Promise<StartlistMailPreview> {
  const mailBlocked = currentTestContext() != null;
  const startlistPublished = (await getSiteSettings()).startlistPublished;
  if (startlistMailBlockReason(year, startlistPublished)) {
    const plan = planStartlistMails({
      year,
      startlistPublished,
      roster: [],
      registrations: [],
      accounts: [],
      optOutEmails: [],
      alreadyQueuedEmails: [],
    });
    return { ...plan, mailBlockedInTest: mailBlocked };
  }
  const plan = planStartlistMails(await loadStartlistMailInput(year, startlistPublished));
  return { ...plan, mailBlockedInTest: mailBlocked };
}

export type EnqueueStartlistResult =
  | { ok: true; created: number; skipped: number }
  | { ok: false; reason: "test_year" | "test_mode" | "unpublished" };

export async function enqueueStartlistMails(year: number): Promise<EnqueueStartlistResult> {
  const startlistPublished = (await getSiteSettings()).startlistPublished;
  const blocked = startlistMailBlockReason(year, startlistPublished);
  if (blocked) return { ok: false, reason: blocked };
  if (mailBlockedInTest(STARTLIST_MAIL_KIND) || currentTestContext() != null) {
    return { ok: false, reason: "test_mode" };
  }
  const plan = planStartlistMails(await loadStartlistMailInput(year, startlistPublished));
  if (plan.blocked) return { ok: false, reason: plan.reason ?? "unpublished" };
  const site = await newsletterOrigin();
  await ensureOptOutTokens(plan.toSend.map((draft) => draft.email));
  let created = 0;
  let skipped = 0;
  for (const draft of plan.toSend) {
    const dedupeKey = startlistDedupeKey(year, draft.email);
    if (!dedupeKey) {
      skipped += 1;
      continue;
    }
    const token = await tokenFor(draft.email);
    const mail = renderStartlistMail({
      year,
      draft,
      site,
      unsubscribeUrl: unsubscribeUrl(site, token),
    });
    const result = await enqueueMail({
      ...mail,
      to: draft.email,
      kind: STARTLIST_MAIL_KIND,
      dedupeKey,
    });
    if (result.created) created += 1;
    else skipped += 1;
  }
  return { ok: true, created, skipped };
}

export type StartlistPreviewSendResult =
  | { ok: true; status: "sent" | "queued" | "failed"; to: string; scenarioEmail: string }
  | {
      ok: false;
      reason: "test_year" | "test_mode" | "unpublished" | "no_sample" | "invalid_admin_email";
    };

export async function enqueueStartlistPreview(input: {
  year: number;
  adminEmail: string;
  scenario: StartlistPreviewScenario | string;
}): Promise<StartlistPreviewSendResult> {
  const startlistPublished = (await getSiteSettings()).startlistPublished;
  const blocked = startlistMailBlockReason(input.year, startlistPublished);
  if (blocked) return { ok: false, reason: blocked };
  if (mailBlockedInTest(STARTLIST_MAIL_KIND) || currentTestContext() != null) {
    return { ok: false, reason: "test_mode" };
  }
  const adminEmail = input.adminEmail.trim();
  if (!startlistDedupeKey(input.year, adminEmail)) {
    return { ok: false, reason: "invalid_admin_email" };
  }
  const plan = planStartlistMails(await loadStartlistMailInput(input.year, startlistPublished));
  const draft = pickStartlistPreviewDraft(plan.eligible, input.scenario);
  if (!draft) return { ok: false, reason: "no_sample" };
  const site = await newsletterOrigin();
  await ensureOptOutTokens([adminEmail]);
  const token = await tokenFor(adminEmail);
  const mail = renderStartlistMail({
    year: input.year,
    draft,
    site,
    unsubscribeUrl: unsubscribeUrl(site, token),
    preview: true,
    previewFor: draft.email,
  });
  const status = await sendMail({
    ...mail,
    to: adminEmail,
    kind: STARTLIST_MAIL_KIND,
    dedupeKey: startlistPreviewDedupeKey(input.year, adminEmail, randomUUID()) ?? undefined,
  });
  return { ok: true, status, to: adminEmail, scenarioEmail: draft.email };
}

async function loadStartlistMailInput(year: number, startlistPublished: boolean) {
  const settings = await loadStartSettings(year);
  const rosterRows = await loadRoster(year);
  const runnerIds = [...new Set(rosterRows.map((row) => row.runnerId))];
  const registrationIds = [...new Set(rosterRows.map((row) => row.registrationId))];

  const [categories, best, registrations, accounts, unsubscribed] = await Promise.all([
    prisma.category.findMany({ select: { id: true, name: true } }),
    runnerIds.length === 0
      ? Promise.resolve([])
      : prisma.result.groupBy({
          by: ["runnerId"],
          where: { runnerId: { in: runnerIds } },
          _min: { time: true },
        }),
    registrationIds.length === 0
      ? Promise.resolve([])
      : prisma.registration.findMany({
          where: { year, id: { in: registrationIds } },
          select: {
            email: true,
            name: true,
            status: true,
            lines: { select: { runnerId: true } },
          },
        }),
    prisma.user.findMany({
      select: { email: true, emailVerified: true, runnerId: true, promotionOptOut: true },
    }),
    prisma.newsletterOptOut.findMany({
      where: { unsubscribedAt: { not: null } },
      select: { email: true },
    }),
  ]);

  const categoryName = new Map(categories.map((row) => [row.id, row.name]));
  const bestById = new Map(best.map((row) => [row.runnerId, row._min.time ?? null]));
  const roster: StartlistRosterRunner[] = rosterRows.map((row) => ({
    runnerId: row.runnerId,
    name: row.runnerName,
    bib: row.bib,
    startTime: startTimeForBib(settings.model, row.bib),
    corridor: startSeriesForBib(settings.model, row.bib),
    categoryName: categoryName.get(row.categoryId) ?? row.categoryId,
    personalBest: bestById.get(row.runnerId) ?? null,
  }));

  const activeRegs = registrations.filter((row) => row.status !== ENTRY_STATUS.cancelled);

  const candidateEmails = new Set<string>();
  for (const row of activeRegs) {
    const email = row.email?.trim().toLowerCase();
    if (email) candidateEmails.add(email);
  }
  const linkedAccounts: StartlistMailAccount[] = accounts.map((row) => ({
    email: row.email,
    emailVerified: row.emailVerified,
    runnerId: row.runnerId,
  }));
  for (const account of linkedAccounts) {
    const email = account.email?.trim().toLowerCase();
    if (email) candidateEmails.add(email);
  }

  const emailList = [...candidateEmails];
  const [promotions, queued] = await Promise.all([
    emailList.length === 0
      ? Promise.resolve([])
      : prisma.registration.findMany({
          where: { email: { in: emailList } },
          select: {
            email: true,
            promotion: true,
            year: true,
            created: true,
            id: true,
            _count: { select: { lines: true } },
          },
        }),
    loadAlreadyQueuedEmails(year, emailList),
  ]);

  const optOut = promotionOptOuts(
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
    const email = row.email.trim().toLowerCase();
    if (email) optOut.add(email);
  }

  return {
    year,
    startlistPublished,
    roster,
    registrations: activeRegs.map((row) => ({
      email: row.email,
      name: row.name,
      runnerIds: row.lines.map((line) => line.runnerId),
    })),
    accounts: linkedAccounts,
    optOutEmails: optOut,
    alreadyQueuedEmails: queued,
  };
}

async function loadAlreadyQueuedEmails(year: number, emails: string[]): Promise<string[]> {
  const keyToEmail = new Map<string, string>();
  for (const email of emails) {
    const key = startlistDedupeKey(year, email);
    if (key) keyToEmail.set(key, email);
  }
  const keys = [...keyToEmail.keys()];
  if (keys.length === 0) return [];
  const rows = await prisma.mailQueue.findMany({
    where: { dedupeKey: { in: keys } },
    select: { dedupeKey: true },
  });
  const queued: string[] = [];
  for (const row of rows) {
    if (!row.dedupeKey) continue;
    const email = keyToEmail.get(row.dedupeKey);
    if (email) queued.push(email);
  }
  return queued;
}
