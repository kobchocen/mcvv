import { randomUUID } from "node:crypto";

import { prisma } from "@/lib/db/client";
import { topRivals, type RivalRow } from "@/lib/duel/extras";
import { enqueueMail, sendMail } from "@/lib/mail/queue";
import { mailBlockedInTest } from "@/lib/mail/test-block";
import { normalizeEmail, unsubscribeUrl } from "@/lib/newsletter/core";
import { newsletterOrigin } from "@/lib/newsletter/origin";
import { ensureOptOutTokens, tokenFor } from "@/lib/newsletter/store";
import { getHistoryDataset } from "@/lib/stats/history-query";
import { yearNumbersOf } from "@/lib/stats/year-in-numbers";
import { getYearInNumbers } from "@/lib/stats/year-in-numbers-query";
import { isShadowYear } from "@/lib/testmode/config-core";
import { currentTestContext } from "@/lib/testmode/context";

import {
  CHRISTMAS_DEDUPE_PREFIX,
  computeChristmasNumbers,
  type ChristmasNumbers,
  CHRISTMAS_MAIL_KIND,
  renderChristmasMail,
  type ChristmasMailData,
} from "./christmas-core";
import {
  campaignDedupeKey,
  campaignPreviewDedupeKey,
  pickPreviewRecipient,
  type FinisherRecipient,
  type FinisherRecipientPlan,
} from "./finisher-recipients-core";
import { loadFinisherRecipients } from "./finisher-recipients";

export type CampaignMailPreview = FinisherRecipientPlan & {
  blocked: boolean;
  mailBlockedInTest: boolean;
};

export type CampaignEnqueueResult =
  | { ok: true; created: number; skipped: number }
  | { ok: false; reason: "test_year" | "test_mode" | "no_numbers" };

export type CampaignPreviewResult =
  | { ok: true; status: "sent" | "queued" | "failed"; to: string; runnerId: string }
  | {
      ok: false;
      reason: "test_year" | "test_mode" | "no_sample" | "invalid_admin_email" | "no_numbers";
    };

/**
 * Čísla ročníku a historie z DB: stejné zdroje jako stránky Ročník v číslech (getYearInNumbers,
 * yearNumbersOf) a Historické výsledky (getHistoryDataset). Nic se nedrží natvrdo.
 */
export async function loadChristmasNumbers(year: number): Promise<ChristmasNumbers | null> {
  const [all, history] = await Promise.all([getYearInNumbers(), getHistoryDataset()]);
  const yearNumbers = yearNumbersOf(all, year);
  return yearNumbers ? computeChristmasNumbers(yearNumbers, history.rows) : null;
}

export type ChristmasMailPreview = CampaignMailPreview & {
  /** Čísla ročníku a historie spočítaná z DB (null = ročník nemá výsledky). */
  numbers: ChristmasNumbers | null;
};

export async function previewChristmasMails(year: number): Promise<ChristmasMailPreview> {
  const [plan, numbers] = await Promise.all([
    loadFinisherRecipients(year, CHRISTMAS_DEDUPE_PREFIX),
    loadChristmasNumbers(year),
  ]);
  return {
    ...plan,
    numbers,
    blocked: isShadowYear(year),
    mailBlockedInTest: currentTestContext() != null,
  };
}

/** Data pro šablonu: nejčastější soupeř (logika Souboje) a počet fotek ze všech ročníků. */
async function loadChristmasData(
  recipients: readonly FinisherRecipient[],
): Promise<Map<string, ChristmasMailData>> {
  const ids = recipients.map((r) => r.runnerId);
  if (ids.length === 0) return new Map();
  const [rows, photoRows] = await Promise.all([
    prisma.result.findMany({ select: { runnerId: true, year: true, time: true } }),
    prisma.runnerPhoto.findMany({
      where: { runnerId: { in: ids }, photo: { hasImage: true } },
      select: { runnerId: true, photoId: true },
    }),
  ]);
  const resultRows: RivalRow[] = rows.map((row) => [row.runnerId, row.year, row.time] as const);
  const photos = new Map<string, Set<number>>();
  for (const row of photoRows) {
    const set = photos.get(row.runnerId) ?? new Set<number>();
    set.add(row.photoId);
    photos.set(row.runnerId, set);
  }
  const rivals = new Map(ids.map((id) => [id, topRivals(resultRows, id, 1)[0] ?? null]));
  const rivalIds = [...new Set([...rivals.values()].flatMap((r) => (r ? [r.id] : [])))];
  const names = new Map(
    (
      await prisma.runner.findMany({
        where: { id: { in: rivalIds } },
        select: { id: true, name: true },
      })
    ).map((row) => [row.id, row.name]),
  );
  const out = new Map<string, ChristmasMailData>();
  for (const id of ids) {
    const rival = rivals.get(id);
    out.set(id, {
      runnerId: id,
      rival: rival
        ? {
            id: rival.id,
            name: names.get(rival.id) ?? rival.id,
            common: rival.common,
            wins: rival.wins,
            losses: rival.losses,
          }
        : null,
      photoCount: photos.get(id)?.size ?? 0,
    });
  }
  return out;
}

export async function enqueueChristmasMails(year: number): Promise<CampaignEnqueueResult> {
  if (isShadowYear(year)) return { ok: false, reason: "test_year" };
  if (mailBlockedInTest(CHRISTMAS_MAIL_KIND) || currentTestContext() != null) {
    return { ok: false, reason: "test_mode" };
  }
  const numbers = await loadChristmasNumbers(year);
  if (!numbers) return { ok: false, reason: "no_numbers" };
  const plan = await loadFinisherRecipients(year, CHRISTMAS_DEDUPE_PREFIX);
  const data = await loadChristmasData(plan.toSend);
  const site = await newsletterOrigin();
  await ensureOptOutTokens(plan.toSend.map((r) => r.email));
  let created = 0;
  let skipped = 0;
  for (const recipient of plan.toSend) {
    const dedupeKey = campaignDedupeKey(CHRISTMAS_DEDUPE_PREFIX, year, recipient.email);
    const runnerData = data.get(recipient.runnerId);
    if (!dedupeKey || !runnerData) {
      skipped += 1;
      continue;
    }
    const mail = renderChristmasMail({
      year,
      data: runnerData,
      numbers,
      site,
      unsubscribeUrl: unsubscribeUrl(site, await tokenFor(recipient.email)),
    });
    const result = await enqueueMail({
      to: recipient.email,
      ...mail,
      kind: CHRISTMAS_MAIL_KIND,
      dedupeKey,
    });
    if (result.created) created += 1;
    else skipped += 1;
  }
  return { ok: true, created, skipped };
}

/** Test jen na adresu přihlášeného admina; obsah jako pro zadaného (nebo prvního) příjemce. */
export async function enqueueChristmasPreview(input: {
  year: number;
  adminEmail: string;
  runnerId?: string;
}): Promise<CampaignPreviewResult> {
  if (isShadowYear(input.year)) return { ok: false, reason: "test_year" };
  if (mailBlockedInTest(CHRISTMAS_MAIL_KIND) || currentTestContext() != null) {
    return { ok: false, reason: "test_mode" };
  }
  const adminEmail = normalizeEmail(input.adminEmail);
  if (!adminEmail) return { ok: false, reason: "invalid_admin_email" };
  const numbers = await loadChristmasNumbers(input.year);
  if (!numbers) return { ok: false, reason: "no_numbers" };
  const plan = await loadFinisherRecipients(input.year, CHRISTMAS_DEDUPE_PREFIX);
  const recipient = pickPreviewRecipient(plan.eligible, input.runnerId);
  if (!recipient) return { ok: false, reason: "no_sample" };
  const data = (await loadChristmasData([recipient])).get(recipient.runnerId)!;
  const site = await newsletterOrigin();
  await ensureOptOutTokens([adminEmail]);
  const mail = renderChristmasMail({
    year: input.year,
    data,
    numbers,
    site,
    unsubscribeUrl: unsubscribeUrl(site, await tokenFor(adminEmail)),
    preview: true,
    previewFor: recipient.email,
  });
  const status = await sendMail({
    to: adminEmail,
    ...mail,
    kind: CHRISTMAS_MAIL_KIND,
    dedupeKey:
      campaignPreviewDedupeKey(CHRISTMAS_DEDUPE_PREFIX, input.year, adminEmail, randomUUID()) ??
      undefined,
  });
  return { ok: true, status, to: adminEmail, runnerId: recipient.runnerId };
}
