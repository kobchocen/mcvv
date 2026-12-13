import { randomUUID } from "node:crypto";

import { prisma } from "@/lib/db/client";
import { enqueueMail, sendMail } from "@/lib/mail/queue";
import { mailBlockedInTest } from "@/lib/mail/test-block";
import { normalizeEmail, promotionOptOuts, unsubscribeUrl } from "@/lib/newsletter/core";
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
  type PhotosMailPlan,
  type PhotosParticipant,
  type PhotosPreviewSample,
  type PhotoTag,
  authorRankMap,
} from "./photos-core";

export type PhotosMailPreview = PhotosMailPlan & {
  mailBlockedInTest: boolean;
  hasGallery: boolean;
  galleryPhotoCount: number;
};

export async function previewPhotosMails(year: number): Promise<PhotosMailPreview> {
  const mailBlocked = currentTestContext() != null;
  if (photosMailBlockReason(year)) {
    const plan = planPhotosMails({
      year,
      participants: [],
      registrations: new Map(),
      tags: [],
      optOutEmails: [],
      alreadyQueuedEmails: [],
    });
    return { ...plan, mailBlockedInTest: mailBlocked, hasGallery: false, galleryPhotoCount: 0 };
  }
  const loaded = await loadPhotosMailInput(year);
  const plan = planPhotosMails(loaded);
  return {
    ...plan,
    mailBlockedInTest: mailBlocked,
    hasGallery: loaded.galleryPhotoCount > 0,
    galleryPhotoCount: loaded.galleryPhotoCount,
  };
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
  if (loaded.galleryPhotoCount === 0) return { ok: false, reason: "no_gallery" };
  const plan = planPhotosMails(loaded);
  if (plan.blocked) return { ok: false, reason: "test_year" };
  const site = await newsletterOrigin();
  await ensureOptOutTokens(plan.toSend.map((draft) => draft.email));
  let created = 0;
  let skipped = 0;
  for (const draft of plan.toSend) {
    const dedupeKey = photosDedupeKey(year, draft.email);
    if (!dedupeKey) {
      skipped += 1;
      continue;
    }
    const token = await tokenFor(draft.email);
    const mail = renderPhotosMail({
      year,
      draft,
      site,
      galleryPhotoCount: loaded.galleryPhotoCount,
      unsubscribeUrl: unsubscribeUrl(site, token),
    });
    const result = await enqueueMail({
      to: draft.email,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      attachments: mail.attachments,
      kind: PHOTOS_MAIL_KIND,
      dedupeKey,
    });
    if (result.created) created += 1;
    else skipped += 1;
  }
  return { ok: true, created, skipped };
}

export type PhotosPreviewSendResult =
  | {
      ok: true;
      status: "sent" | "queued" | "failed";
      to: string;
      variant: "A" | "B";
      shared: boolean;
      runners: number;
    }
  | {
      ok: false;
      reason: "test_year" | "test_mode" | "no_gallery" | "no_sample" | "invalid_admin_email";
    };

/** Testovací e-mail na adresu přihlášeného admina (ne příjemci), předmět s prefixem [TEST]. */
export async function enqueuePhotosPreview(input: {
  year: number;
  adminEmail: string;
  sample: PhotosPreviewSample;
  runnerId?: string;
}): Promise<PhotosPreviewSendResult> {
  if (photosMailBlockReason(input.year)) return { ok: false, reason: "test_year" };
  if (mailBlockedInTest(PHOTOS_MAIL_KIND) || currentTestContext() != null) {
    return { ok: false, reason: "test_mode" };
  }
  const adminEmail = normalizeEmail(input.adminEmail);
  if (!adminEmail) return { ok: false, reason: "invalid_admin_email" };
  const loaded = await loadPhotosMailInput(input.year);
  if (loaded.galleryPhotoCount === 0) return { ok: false, reason: "no_gallery" };
  const plan = planPhotosMails(loaded);
  const draft = pickPhotosPreviewDraft(plan.eligible, input.sample, input.runnerId);
  if (!draft) return { ok: false, reason: "no_sample" };
  const site = await newsletterOrigin();
  await ensureOptOutTokens([adminEmail]);
  const token = await tokenFor(adminEmail);
  const mail = renderPhotosMail({
    year: input.year,
    draft,
    site,
    galleryPhotoCount: loaded.galleryPhotoCount,
    unsubscribeUrl: unsubscribeUrl(site, token),
    preview: true,
    previewFor: draft.email,
  });
  const status = await sendMail({
    to: adminEmail,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    attachments: mail.attachments,
    kind: PHOTOS_MAIL_KIND,
    dedupeKey: photosPreviewDedupeKey(input.year, adminEmail, randomUUID()) ?? undefined,
  });
  return {
    ok: true,
    status,
    to: adminEmail,
    variant: draft.variant,
    shared: draft.shared,
    runners: draft.runners.length,
  };
}

async function loadPhotosMailInput(year: number) {
  const [results, dnfs, tagRows, galleryPhotoCount, accounts, unsubscribed, authors] =
    await Promise.all([
      prisma.result.findMany({ where: { year }, select: { runnerId: true, runnerName: true } }),
      prisma.resultDnf.findMany({ where: { year }, select: { runnerId: true, runnerName: true } }),
      prisma.runnerPhoto.findMany({
        where: { photo: { year, hasImage: true } },
        select: {
          runnerId: true,
          photoId: true,
          photo: { select: { authorId: true, locationId: true } },
        },
      }),
      prisma.photo.count({ where: { year, hasImage: true } }),
      prisma.user.findMany({ select: { email: true, promotionOptOut: true } }),
      prisma.newsletterOptOut.findMany({
        where: { unsubscribedAt: { not: null } },
        select: { email: true },
      }),
      prisma.photoAuthor.findMany({ select: { id: true, desc: true } }),
    ]);

  const names = new Map<string, string>();
  for (const row of [...results, ...dnfs]) {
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
  const participants: PhotosParticipant[] = [...names].map(([runnerId, name]) => ({
    runnerId,
    name: name || runnerId,
  }));

  const lines = await prisma.registrationLine.findMany({
    where: { year, runnerId: { in: participants.map((row) => row.runnerId) } },
    select: { runnerId: true, registration: { select: { email: true } } },
  });
  const registrations = new Map<string, string | null>(
    lines.map((line) => [line.runnerId, line.registration.email]),
  );

  const tags: PhotoTag[] = tagRows.map((row) => ({
    runnerId: row.runnerId,
    photoId: row.photoId,
    authorId: row.photo.authorId,
    locationId: row.photo.locationId,
  }));

  const candidateEmails = new Set<string>();
  for (const email of registrations.values()) {
    const normalized = normalizeEmail(email);
    if (normalized) candidateEmails.add(normalized);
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

  // Stejné pravidlo „neposílat“ jako newsletter: souhlas na účtu, jinak poslední přihláška
  // (promotion = N), plus odhlášení z newsletteru jedním kliknutím.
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
    const email = normalizeEmail(row.email);
    if (email) optOut.add(email);
  }

  return {
    year,
    galleryPhotoCount,
    participants,
    registrations,
    tags,
    authorRank: authorRankMap(authors),
    optOutEmails: optOut,
    alreadyQueuedEmails: queued,
  };
}

async function loadAlreadyQueuedEmails(year: number, emails: string[]): Promise<string[]> {
  const keyToEmail = new Map<string, string>();
  for (const email of emails) {
    const key = photosDedupeKey(year, email);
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
