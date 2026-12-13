import { randomUUID } from "node:crypto";

import { enqueueMail, sendMail } from "@/lib/mail/queue";
import { mailBlockedInTest } from "@/lib/mail/test-block";
import { normalizeEmail, unsubscribeUrl } from "@/lib/newsletter/core";
import { newsletterOrigin } from "@/lib/newsletter/origin";
import { ensureOptOutTokens, tokenFor } from "@/lib/newsletter/store";
import { isShadowYear } from "@/lib/testmode/config-core";
import { currentTestContext } from "@/lib/testmode/context";

import { wrappedCardPath } from "@/lib/wrapped/load";

import {
  SILVESTR_DEDUPE_PREFIX,
  SILVESTR_MAIL_KIND,
  renderSilvestrMail,
  type SilvestrMailData,
} from "./silvestr-core";
import {
  campaignDedupeKey,
  campaignPreviewDedupeKey,
  pickPreviewRecipient,
  type FinisherRecipient,
} from "./finisher-recipients-core";
import { loadFinisherRecipients } from "./finisher-recipients";

import type {
  CampaignEnqueueResult,
  CampaignMailPreview,
  CampaignPreviewResult,
} from "./christmas";

export async function previewSilvestrMails(year: number): Promise<CampaignMailPreview> {
  const plan = await loadFinisherRecipients(year, SILVESTR_DEDUPE_PREFIX);
  return {
    ...plan,
    blocked: isShadowYear(year),
    mailBlockedInTest: currentTestContext() != null,
  };
}

/** Data pro šablonu: tajný odkaz na kartu (null = chybí tajemství, e-mail nejde poslat). */
function loadSilvestrData(
  site: string,
  year: number,
  recipients: readonly FinisherRecipient[],
): Map<string, SilvestrMailData> {
  const out = new Map<string, SilvestrMailData>();
  for (const r of recipients) {
    const path = wrappedCardPath(year, r.runnerId);
    if (path) out.set(r.runnerId, { runnerId: r.runnerId, cardUrl: site + path });
  }
  return out;
}

export async function enqueueSilvestrMails(year: number): Promise<CampaignEnqueueResult> {
  if (isShadowYear(year)) return { ok: false, reason: "test_year" };
  if (mailBlockedInTest(SILVESTR_MAIL_KIND) || currentTestContext() != null) {
    return { ok: false, reason: "test_mode" };
  }
  const plan = await loadFinisherRecipients(year, SILVESTR_DEDUPE_PREFIX);
  const site = await newsletterOrigin();
  const data = loadSilvestrData(site, year, plan.toSend);
  await ensureOptOutTokens(plan.toSend.map((r) => r.email));
  let created = 0;
  let skipped = 0;
  for (const recipient of plan.toSend) {
    const dedupeKey = campaignDedupeKey(SILVESTR_DEDUPE_PREFIX, year, recipient.email);
    const runnerData = data.get(recipient.runnerId);
    if (!dedupeKey || !runnerData) {
      skipped += 1;
      continue;
    }
    const mail = renderSilvestrMail({
      year,
      data: runnerData,
      site,
      unsubscribeUrl: unsubscribeUrl(site, await tokenFor(recipient.email)),
    });
    const result = await enqueueMail({
      to: recipient.email,
      ...mail,
      kind: SILVESTR_MAIL_KIND,
      dedupeKey,
    });
    if (result.created) created += 1;
    else skipped += 1;
  }
  return { ok: true, created, skipped };
}

/** Test jen na adresu přihlášeného admina; obsah jako pro zadaného (nebo prvního) příjemce. */
export async function enqueueSilvestrPreview(input: {
  year: number;
  adminEmail: string;
  runnerId?: string;
}): Promise<CampaignPreviewResult> {
  if (isShadowYear(input.year)) return { ok: false, reason: "test_year" };
  if (mailBlockedInTest(SILVESTR_MAIL_KIND) || currentTestContext() != null) {
    return { ok: false, reason: "test_mode" };
  }
  const adminEmail = normalizeEmail(input.adminEmail);
  if (!adminEmail) return { ok: false, reason: "invalid_admin_email" };
  const plan = await loadFinisherRecipients(input.year, SILVESTR_DEDUPE_PREFIX);
  const recipient = pickPreviewRecipient(plan.eligible, input.runnerId);
  if (!recipient) return { ok: false, reason: "no_sample" };
  const site = await newsletterOrigin();
  const data = loadSilvestrData(site, input.year, [recipient]).get(recipient.runnerId);
  if (!data) return { ok: false, reason: "no_sample" };
  await ensureOptOutTokens([adminEmail]);
  const mail = renderSilvestrMail({
    year: input.year,
    data,
    site,
    unsubscribeUrl: unsubscribeUrl(site, await tokenFor(adminEmail)),
    preview: true,
    previewFor: recipient.email,
  });
  const status = await sendMail({
    to: adminEmail,
    ...mail,
    kind: SILVESTR_MAIL_KIND,
    dedupeKey:
      campaignPreviewDedupeKey(SILVESTR_DEDUPE_PREFIX, input.year, adminEmail, randomUUID()) ??
      undefined,
  });
  return { ok: true, status, to: adminEmail, runnerId: recipient.runnerId };
}
