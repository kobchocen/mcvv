import { randomUUID } from "node:crypto";

import { prisma } from "@/lib/db/client";
import { enqueueMail, sendMail } from "@/lib/mail/queue";
import { mailBlockedInTest } from "@/lib/mail/test-block";
import { promotionOptOuts, unsubscribeUrl } from "@/lib/newsletter/core";
import { newsletterOrigin } from "@/lib/newsletter/origin";
import { ensureOptOutTokens, tokenFor } from "@/lib/newsletter/store";
import { currentTestContext } from "@/lib/testmode/context";

import {
  pickPhotosPreviewDraft,
  planPhotosMails,
  photosDedupeKey,
  photosMailBlockReason,
  photosPreviewDedupeKey,
  renderPhotosMail,
  PHOTOS_MAIL_KIND,
  type PhotosMailAccount,
  type PhotosMailPlan,
  type PhotosMailRunner,
} from "./photos-core";

export type PhotosMailPreview = PhotosMailPlan & {
  mailBlockedInTest: boolean;
  hasGallery: boolean;
};

export async function previewPhotosMails(year: number): Promise<PhotosMailPreview> {
  const mailBlocked = currentTestContext() != null;
  if (photosMailBlockReason(year)) {
    const plan = planPhotosMails({
      year,
      runners: [],
      accounts: [],
      optOutEmails: [],
      alreadyQueuedRunnerIds: [],
    });
    return { ...plan, mailBlockedInTest: mailBlocked, hasGallery: false };
  }
  const loaded = await loadPhotosMailInput(year);
  const plan = planPhotosMails(loaded);
  return { ...plan, mailBlockedInTest: mailBlocked, hasGallery: loaded.hasGallery };
}

export type EnqueuePhotosResult =
  | { ok: true; created: number; skipped: number }
  | { ok: false; reason: "test_year" | "test_mode" | "no_gallery" };

export async function enqueuePhotosMails(year: number): Promise<EnqueuePhotosResult> {
  if (photosMailBlockReason(year)) return { ok: false, reason: "test_year" };
  if (mailBlockedInTest(PHOTOS_MAIL_KIND) || currentTestContext() != null) {
    return { ok: false, reason: "test_mode" };
  }
  const loaded = await loadPhotosMailInput(year);
  if (!loaded.hasGallery) return { ok: false, reason: "no_gallery" };
  const plan = planPhotosMails(loaded);
  if (plan.blocked) return { ok: false, reason: "test_year" };
  const site = await newsletterOrigin();
  await ensureOptOutTokens(plan.toSend.map((draft) => draft.email));
  let created = 0;
  let skipped = 0;
  for (const draft of plan.toSend) {
    const dedupeKey = photosDedupeKey(year, draft.runner.runnerId);
    const token = await tokenFor(draft.email);
    const mail = renderPhotosMail({
      year,
      draft,
      site,
      unsubscribeUrl: unsubscribeUrl(site, token),
    });
    const result = await enqueueMail({
      ...mail,
      to: draft.email,
      kind: PHOTOS_MAIL_KIND,
      dedupeKey,
    });
    if (result.created) created += 1;
    else skipped += 1;
  }
  return { ok: true, created, skipped };
}

export type PhotosPreviewSendResult =
  | { ok: true; status: "sent" | "queued" | "failed"; to: string; scenarioEmail: string }
  | {
      ok: false;
      reason: "test_year" | "test_mode" | "no_gallery" | "no_sample" | "invalid_admin_email";
    };

export async function enqueuePhotosPreview(input: {
  year: number;
  adminEmail: string;
  runnerId?: string;
}): Promise<PhotosPreviewSendResult> {
  if (photosMailBlockReason(input.year)) return { ok: false, reason: "test_year" };
  if (mailBlockedInTest(PHOTOS_MAIL_KIND) || currentTestContext() != null) {
    return { ok: false, reason: "test_mode" };
  }
  const adminEmail = input.adminEmail.trim();
  if (!photosPreviewDedupeKey(input.year, adminEmail, "x")) {
    return { ok: false, reason: "invalid_admin_email" };
  }
  const loaded = await loadPhotosMailInput(input.year);
  if (!loaded.hasGallery) return { ok: false, reason: "no_gallery" };
  const plan = planPhotosMails(loaded);
  const draft = pickPhotosPreviewDraft(plan.eligible, input.runnerId);
  if (!draft) return { ok: false, reason: "no_sample" };
  const site = await newsletterOrigin();
  await ensureOptOutTokens([adminEmail]);
  const token = await tokenFor(adminEmail);
  const mail = renderPhotosMail({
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
    kind: PHOTOS_MAIL_KIND,
    dedupeKey: photosPreviewDedupeKey(input.year, adminEmail, randomUUID()) ?? undefined,
  });
  return { ok: true, status, to: adminEmail, scenarioEmail: draft.email };
}

async function loadPhotosMailInput(year: number) {
  const [official, tags, photoCount, accounts, unsubscribed] = await Promise.all([
    prisma.result.findMany({
      where: { year },
      select: { runnerId: true, runnerName: true },
    }),
    prisma.runnerPhoto.findMany({
      where: { photo: { year, hasImage: true } },
      select: { runnerId: true, photoId: true },
    }),
    prisma.photo.count({ where: { year, hasImage: true } }),
    prisma.user.findMany({
      select: { email: true, emailVerified: true, runnerId: true, promotionOptOut: true },
    }),
    prisma.newsletterOptOut.findMany({
      where: { unsubscribedAt: { not: null } },
      select: { email: true },
    }),
  ]);

  const photoCounts = new Map<string, number>();
  for (const tag of tags) {
    photoCounts.set(tag.runnerId, (photoCounts.get(tag.runnerId) ?? 0) + 1);
  }

  const names = new Map<string, string>();
  for (const row of official) {
    if (row.runnerName?.trim()) names.set(row.runnerId, row.runnerName.trim());
  }
  const runnerIds = new Set<string>([
    ...official.map((row) => row.runnerId),
    ...photoCounts.keys(),
  ]);
  const missing = [...runnerIds].filter((id) => !names.has(id));
  if (missing.length > 0) {
    const extras = await prisma.runner.findMany({
      where: { id: { in: missing } },
      select: { id: true, name: true },
    });
    for (const row of extras) names.set(row.id, row.name);
  }

  const runners: PhotosMailRunner[] = [...runnerIds].map((runnerId) => ({
    runnerId,
    name: names.get(runnerId) ?? runnerId,
    photoCount: photoCounts.get(runnerId) ?? 0,
  }));

  const linkedAccounts: PhotosMailAccount[] = accounts.map((row) => ({
    email: row.email,
    emailVerified: row.emailVerified,
    runnerId: row.runnerId,
  }));

  const candidateEmails = new Set<string>();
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
    loadAlreadyQueuedRunnerIds(
      year,
      runners.map((row) => row.runnerId),
    ),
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
    hasGallery: photoCount > 0,
    runners,
    accounts: linkedAccounts,
    optOutEmails: optOut,
    alreadyQueuedRunnerIds: queued,
  };
}

async function loadAlreadyQueuedRunnerIds(year: number, runnerIds: string[]): Promise<string[]> {
  if (runnerIds.length === 0) return [];
  const keyToId = new Map(runnerIds.map((id) => [photosDedupeKey(year, id), id]));
  const rows = await prisma.mailQueue.findMany({
    where: { dedupeKey: { in: [...keyToId.keys()] } },
    select: { dedupeKey: true },
  });
  const queued: string[] = [];
  for (const row of rows) {
    if (!row.dedupeKey) continue;
    const id = keyToId.get(row.dedupeKey);
    if (id) queued.push(id);
  }
  return queued;
}
