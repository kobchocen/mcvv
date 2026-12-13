import { prisma } from "@/lib/db/client";
import { normalizeEmail, promotionOptOuts } from "@/lib/newsletter/core";

import {
  campaignDedupeKey,
  pairedAccountEmails,
  planFinisherRecipients,
  type FinisherAccount,
  type FinisherParticipant,
  type FinisherRecipient,
  type FinisherRecipientPlan,
} from "./finisher-recipients-core";

export type FinisherRecipientInput = {
  participants: FinisherParticipant[];
  accounts: FinisherAccount[];
  optOutEmails: Set<string>;
  alreadyQueuedEmails: string[];
};

/**
 * Načte běžce v cíli ročníku, jejich spárované účty, příznak „neposílat“ a už zařazené e-maily
 * kampaně (podle dedupe prefixu). Sdílí vánoční a silvestrovský e-mail (a e-mail o fotkách).
 */
export async function loadFinisherRecipientInput(
  year: number,
  dedupePrefix: string,
): Promise<FinisherRecipientInput> {
  const [results, users, unsubscribed] = await Promise.all([
    // Jen běžci s výsledkem v cíli; DNF (ResultDnf) se nezařazuje.
    prisma.result.findMany({ where: { year }, select: { runnerId: true, runnerName: true } }),
    prisma.user.findMany({
      where: { runnerId: { not: null } },
      select: { email: true, promotionOptOut: true, emailVerified: true, runnerId: true },
    }),
    prisma.newsletterOptOut.findMany({
      where: { unsubscribedAt: { not: null } },
      select: { email: true },
    }),
  ]);

  const names = new Map<string, string>();
  for (const row of results) {
    if (!names.has(row.runnerId)) names.set(row.runnerId, row.runnerName?.trim() ?? "");
  }
  const missing = [...names].filter(([, name]) => !name).map(([id]) => id);
  if (missing.length > 0) {
    const extras = await prisma.runner.findMany({
      where: { id: { in: missing } },
      select: { id: true, name: true },
    });
    for (const row of extras) names.set(row.id, row.name);
  }
  const participants: FinisherParticipant[] = [...names].map(([runnerId, name]) => ({
    runnerId,
    name: name || runnerId,
  }));

  const accounts: FinisherAccount[] = users.map((row) => ({
    email: row.email,
    emailVerified: row.emailVerified,
    runnerId: row.runnerId,
  }));
  const accountEmails = pairedAccountEmails(accounts);
  const emailList = [
    ...new Set(
      participants
        .map((participant) => accountEmails.get(participant.runnerId))
        .filter((email): email is string => Boolean(email)),
    ),
  ];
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
    loadAlreadyQueuedEmails(year, dedupePrefix, emailList),
  ]);

  // Stejné pravidlo „neposílat“ jako newsletter: souhlas na účtu, jinak poslední přihláška
  // (promotion = N), plus odhlášení z newsletteru jedním kliknutím.
  const optOutEmails = promotionOptOuts(
    users.map((row) => ({ email: row.email, promotionOptOut: row.promotionOptOut })),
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
    if (email) optOutEmails.add(email);
  }

  return { participants, accounts, optOutEmails, alreadyQueuedEmails: queued };
}

export async function loadFinisherRecipients(
  year: number,
  dedupePrefix: string,
  include?: (recipient: FinisherRecipient) => boolean,
): Promise<FinisherRecipientPlan> {
  const input = await loadFinisherRecipientInput(year, dedupePrefix);
  return planFinisherRecipients({ ...input, include });
}

async function loadAlreadyQueuedEmails(
  year: number,
  prefix: string,
  emails: string[],
): Promise<string[]> {
  const keyToEmail = new Map<string, string>();
  for (const email of emails) {
    const key = campaignDedupeKey(prefix, year, email);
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
    const email = row.dedupeKey ? keyToEmail.get(row.dedupeKey) : undefined;
    if (email) queued.push(email);
  }
  return queued;
}
