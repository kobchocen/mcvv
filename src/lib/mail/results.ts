import { randomUUID } from "node:crypto";

import { prisma } from "@/lib/db/client";
import { ENTRY_STATUS } from "@/lib/entries/status-codes";
import { enqueueMail, sendMail } from "@/lib/mail/queue";
import { mailBlockedInTest } from "@/lib/mail/test-block";
import { promotionOptOuts, unsubscribeUrl } from "@/lib/newsletter/core";
import { newsletterOrigin } from "@/lib/newsletter/origin";
import { ensureOptOutTokens, tokenFor } from "@/lib/newsletter/store";
import { SPLIT_IDS } from "@/lib/results/table";
import { rankOfficialResults } from "@/lib/runner/ranks";
import { currentTestContext } from "@/lib/testmode/context";

import {
  isResultsPreviewScenario,
  pickResultsPreviewDraft,
  planResultsMails,
  renderResultsMail,
  resultsSamplePreviewBlockReason,
  RESULTS_SAMPLE_PREVIEW_NOTE,
  sampleResultsDraft,
  resultsDedupeKey,
  resultsMailBlockReason,
  resultsPreviewDedupeKey,
  RESULTS_MAIL_KIND,
  type ResultsMailAccount,
  type ResultsMailPlan,
  type ResultsMailRunner,
  type ResultsPreviewScenario,
} from "./results-core";

export type ResultsMailPreview = ResultsMailPlan & {
  mailBlockedInTest: boolean;
  published: boolean;
};

const SPLIT_LABELS: Record<string, string> = { "1": "M1", "3": "M2" };

export async function previewResultsMails(year: number): Promise<ResultsMailPreview> {
  const mailBlocked = currentTestContext() != null;
  if (resultsMailBlockReason(year)) {
    const plan = planResultsMails({
      year,
      results: [],
      registrations: [],
      accounts: [],
      optOutEmails: [],
      alreadyQueuedEmails: [],
    });
    return { ...plan, mailBlockedInTest: mailBlocked, published: false };
  }
  const loaded = await loadResultsMailInput(year);
  const plan = planResultsMails(loaded);
  return { ...plan, mailBlockedInTest: mailBlocked, published: loaded.published };
}

export type EnqueueResultsResult =
  | { ok: true; created: number; skipped: number }
  | { ok: false; reason: "test_year" | "test_mode" | "unpublished" };

export async function enqueueResultsMails(year: number): Promise<EnqueueResultsResult> {
  if (resultsMailBlockReason(year)) return { ok: false, reason: "test_year" };
  if (mailBlockedInTest(RESULTS_MAIL_KIND) || currentTestContext() != null) {
    return { ok: false, reason: "test_mode" };
  }
  const loaded = await loadResultsMailInput(year);
  if (!loaded.published) return { ok: false, reason: "unpublished" };
  const plan = planResultsMails(loaded);
  if (plan.blocked) return { ok: false, reason: "test_year" };
  const site = await newsletterOrigin();
  await ensureOptOutTokens(plan.toSend.map((draft) => draft.email));
  let created = 0;
  let skipped = 0;
  for (const draft of plan.toSend) {
    const dedupeKey = resultsDedupeKey(year, draft.email);
    if (!dedupeKey) {
      skipped += 1;
      continue;
    }
    const token = await tokenFor(draft.email);
    const mail = renderResultsMail({
      year,
      draft,
      site,
      unsubscribeUrl: unsubscribeUrl(site, token),
    });
    const result = await enqueueMail({
      ...mail,
      to: draft.email,
      kind: RESULTS_MAIL_KIND,
      dedupeKey,
    });
    if (result.created) created += 1;
    else skipped += 1;
  }
  return { ok: true, created, skipped };
}

export type ResultsPreviewSendResult =
  | { ok: true; status: "sent" | "queued" | "failed"; to: string; scenarioEmail: string }
  | {
      ok: false;
      reason: "test_year" | "test_mode" | "unpublished" | "no_sample" | "invalid_admin_email";
    };

export async function enqueueResultsPreview(input: {
  year: number;
  adminEmail: string;
  scenario: ResultsPreviewScenario | string;
}): Promise<ResultsPreviewSendResult> {
  if (resultsMailBlockReason(input.year)) return { ok: false, reason: "test_year" };
  if (mailBlockedInTest(RESULTS_MAIL_KIND) || currentTestContext() != null) {
    return { ok: false, reason: "test_mode" };
  }
  const adminEmail = input.adminEmail.trim();
  if (!resultsDedupeKey(input.year, adminEmail)) {
    return { ok: false, reason: "invalid_admin_email" };
  }
  const loaded = await loadResultsMailInput(input.year);
  if (!loaded.published) return { ok: false, reason: "unpublished" };
  const plan = planResultsMails(loaded);
  const draft = pickResultsPreviewDraft(plan.eligible, input.scenario);
  if (!draft) return { ok: false, reason: "no_sample" };
  const site = await newsletterOrigin();
  await ensureOptOutTokens([adminEmail]);
  const token = await tokenFor(adminEmail);
  const mail = renderResultsMail({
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
    kind: RESULTS_MAIL_KIND,
    dedupeKey: resultsPreviewDedupeKey(input.year, adminEmail, randomUUID()) ?? undefined,
  });
  return { ok: true, status, to: adminEmail, scenarioEmail: draft.email };
}

export type ResultsSamplePreviewResult =
  | { ok: true; status: "sent" | "queued" | "failed"; to: string; scenario: ResultsPreviewScenario }
  | { ok: false; reason: "test_mode" | "invalid_admin_email" | "invalid_scenario" };

/**
 * Zkušební výsledkový e-mail s ukázkovými daty, jen na adresu přihlášeného admina. Nečte
 * výsledky ani příjemce, takže jde i bez zveřejněných oficiálních výsledků, a nic nezařazuje
 * do ostré rozesílky. Ostrá rozesílka (`enqueueResultsMails`) zůstává blokovaná jako dřív.
 */
export async function sendResultsSamplePreview(input: {
  year: number;
  adminEmail: string;
  scenario: string;
}): Promise<ResultsSamplePreviewResult> {
  if (
    resultsSamplePreviewBlockReason(currentTestContext() != null) ||
    mailBlockedInTest(RESULTS_MAIL_KIND)
  ) {
    return { ok: false, reason: "test_mode" };
  }
  const adminEmail = input.adminEmail.trim();
  const dedupeKey = resultsPreviewDedupeKey(input.year, adminEmail, randomUUID());
  if (!dedupeKey) return { ok: false, reason: "invalid_admin_email" };
  if (!isResultsPreviewScenario(input.scenario)) return { ok: false, reason: "invalid_scenario" };
  const site = await newsletterOrigin();
  await ensureOptOutTokens([adminEmail]);
  const token = await tokenFor(adminEmail);
  const mail = renderResultsMail({
    year: input.year,
    draft: sampleResultsDraft(input.scenario),
    site,
    unsubscribeUrl: unsubscribeUrl(site, token),
    preview: true,
    previewNote: RESULTS_SAMPLE_PREVIEW_NOTE,
  });
  const status = await sendMail({
    ...mail,
    to: adminEmail,
    kind: RESULTS_MAIL_KIND,
    dedupeKey,
  });
  return { ok: true, status, to: adminEmail, scenario: input.scenario };
}

async function loadResultsMailInput(year: number) {
  const official = await prisma.result.findMany({
    where: { year },
    select: {
      runnerId: true,
      runnerName: true,
      categoryId: true,
      time: true,
    },
  });
  const published = official.length > 0;
  const runnerIds = official.map((row) => row.runnerId);
  const ranks = rankOfficialResults(official);

  const [categories, best, lines, accounts, unsubscribed, missingNames] = await Promise.all([
    prisma.category.findMany({ select: { id: true, name: true } }),
    runnerIds.length === 0
      ? Promise.resolve([])
      : prisma.result.groupBy({
          by: ["runnerId"],
          where: { runnerId: { in: runnerIds }, year: { not: year } },
          _min: { time: true },
        }),
    runnerIds.length === 0
      ? Promise.resolve([])
      : prisma.registrationLine.findMany({
          where: { year, runnerId: { in: runnerIds } },
          select: { runnerId: true, bib: true, registrationId: true },
        }),
    prisma.user.findMany({
      select: { email: true, emailVerified: true, runnerId: true, promotionOptOut: true },
    }),
    prisma.newsletterOptOut.findMany({
      where: { unsubscribedAt: { not: null } },
      select: { email: true },
    }),
    official.some((row) => !row.runnerName)
      ? prisma.runner.findMany({
          where: { id: { in: runnerIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
  ]);

  const categoryName = new Map(categories.map((row) => [row.id, row.name]));
  const bestById = new Map(best.map((row) => [row.runnerId, row._min.time ?? null]));
  const names = new Map(missingNames.map((row) => [row.id, row.name]));
  const bibByRunner = new Map<string, number>();
  const registrationIds = new Set<number>();
  for (const line of lines) {
    registrationIds.add(line.registrationId);
    if (line.bib && line.bib > 0) bibByRunner.set(line.runnerId, line.bib);
  }

  const bibs = [...new Set(bibByRunner.values())];
  const [splits, registrations] = await Promise.all([
    bibs.length === 0
      ? Promise.resolve([])
      : prisma.split.findMany({
          where: { year, bib: { in: bibs }, split: { in: [...SPLIT_IDS] } },
          select: { bib: true, split: true, time: true },
        }),
    registrationIds.size === 0
      ? Promise.resolve([])
      : prisma.registration.findMany({
          where: { year, id: { in: [...registrationIds] } },
          select: {
            email: true,
            name: true,
            status: true,
            lines: { select: { runnerId: true } },
          },
        }),
  ]);

  const splitsByBib = new Map<number, { code: string; label: string; time: number }[]>();
  for (const row of splits) {
    const list = splitsByBib.get(row.bib) ?? [];
    list.push({
      code: row.split,
      label: SPLIT_LABELS[row.split] ?? `M${row.split}`,
      time: row.time,
    });
    splitsByBib.set(row.bib, list);
  }
  for (const list of splitsByBib.values()) {
    list.sort((a, b) => a.code.localeCompare(b.code));
  }

  const results: ResultsMailRunner[] = official.map((row) => {
    const bib = bibByRunner.get(row.runnerId);
    return {
      runnerId: row.runnerId,
      name: row.runnerName?.trim() || names.get(row.runnerId) || row.runnerId,
      categoryName: categoryName.get(row.categoryId) ?? row.categoryId,
      time: row.time,
      ranks: ranks.get(row.runnerId)!,
      splits: bib != null ? (splitsByBib.get(bib) ?? []) : [],
      previousBest: bestById.get(row.runnerId) ?? null,
    };
  });

  const activeRegs = registrations.filter((row) => row.status !== ENTRY_STATUS.cancelled);
  const linkedAccounts: ResultsMailAccount[] = accounts.map((row) => ({
    email: row.email,
    emailVerified: row.emailVerified,
    runnerId: row.runnerId,
  }));

  const candidateEmails = new Set<string>();
  for (const row of activeRegs) {
    const email = row.email?.trim().toLowerCase();
    if (email) candidateEmails.add(email);
  }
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
    published,
    results,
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
    const key = resultsDedupeKey(year, email);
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
