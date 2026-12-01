/**
 * Sestavení příjemců a obsahu e-mailu po dokončení fotogalerie (čistá logika bez DB).
 *
 * Fotogalerie v projektu už má vazbu fotek na běžce: tabulky `mcvv_fotky` (Photo)
 * a `mcvv_bezec_fotka` (RunnerPhoto). Pokud má spárovaný běžec v ročníku označené
 * fotky, e-mail uvede jejich počet a přímý odkaz (`/fotogalerie?year=&bezec=`).
 * Vždy přidá odkaz na galerii ročníku a na IG kartu s daty ze závodu.
 */
import { SIGNATURE } from "@/lib/entries/confirm-mail-render";
import {
  escapeHtml,
  ORGANIZER_STRAVA_CLUB_NAME,
  ORGANIZER_STRAVA_URL,
  renderBrandedEmail,
} from "@/lib/mail/layout";
import type { MailKind } from "@/lib/mail/queue-core";
import { normalizeEmail } from "@/lib/newsletter/core";
import { accountSettingsUrl, igCardUrl, officialResultsUrl } from "@/lib/mail/results-core";
import { isShadowYear } from "@/lib/testmode/config-core";

export const PHOTOS_MAIL_KIND: MailKind = "other";
export const PHOTOS_MAIL_BLOCKED = "test_year" as const;

export type PhotosMailBlockReason = typeof PHOTOS_MAIL_BLOCKED;

export type PhotosMailAccount = {
  email: string | null;
  emailVerified: Date | string | boolean | null;
  runnerId: string | null;
};

export type PhotosMailRunner = {
  runnerId: string;
  name: string;
  photoCount: number;
};

export type PhotosMailDraft = {
  email: string;
  runner: PhotosMailRunner;
};

export type PhotosMailTotals = {
  toSend: number;
  skippedOptOut: number;
  skippedAlreadyQueued: number;
  skippedInvalidEmail: number;
};

export type PhotosMailPlan = {
  year: number;
  blocked: boolean;
  reason: PhotosMailBlockReason | null;
  toSend: PhotosMailDraft[];
  eligible: PhotosMailDraft[];
  totals: PhotosMailTotals;
};

export function photosMailBlockReason(year: number): PhotosMailBlockReason | null {
  return isShadowYear(year) ? PHOTOS_MAIL_BLOCKED : null;
}

export function photosMailDispatchBlocked(year: number, testContextActive: boolean): boolean {
  return photosMailBlockReason(year) != null || testContextActive;
}

export function photosDedupeKey(year: number, runnerId: string): string {
  return `photos:${year}:${runnerId}`;
}

export function photosPreviewDedupeKey(
  year: number,
  adminEmail: string,
  nonce: string,
): string | null {
  const normalized = normalizeEmail(adminEmail);
  if (!normalized) return null;
  return `photos-preview:${year}:${nonce.slice(0, 40)}`;
}

function isVerified(value: PhotosMailAccount["emailVerified"]): boolean {
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  if (typeof value === "string") return value.trim().length > 0;
  return value === true;
}

function asEmailSet(values: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const value of values) {
    const email = normalizeEmail(value);
    if (email) out.add(email);
  }
  return out;
}

export function photoCountLabel(count: number): string {
  if (count === 1) return "1 fotku";
  if (count >= 2 && count <= 4) return `${count} fotky`;
  return `${count} fotek`;
}

export function galleryYearPath(year: number): string {
  return `/fotogalerie?year=${year}`;
}

export function galleryRunnerPath(year: number, runnerId: string): string {
  return `/fotogalerie?year=${year}&bezec=${encodeURIComponent(runnerId)}`;
}

export function galleryUrl(site: string, locale: string, path: string): string {
  const prefix = `${site.replace(/\/$/, "")}/${locale}`;
  return `${prefix}${path}`;
}

export function planPhotosMails(input: {
  year: number;
  runners: readonly PhotosMailRunner[];
  accounts: readonly PhotosMailAccount[];
  optOutEmails: Iterable<string>;
  alreadyQueuedRunnerIds: Iterable<string>;
}): PhotosMailPlan {
  const emptyTotals: PhotosMailTotals = {
    toSend: 0,
    skippedOptOut: 0,
    skippedAlreadyQueued: 0,
    skippedInvalidEmail: 0,
  };
  if (photosMailBlockReason(input.year)) {
    return {
      year: input.year,
      blocked: true,
      reason: PHOTOS_MAIL_BLOCKED,
      toSend: [],
      eligible: [],
      totals: emptyTotals,
    };
  }

  const byId = new Map(input.runners.map((row) => [row.runnerId, row]));
  const optOut = asEmailSet(input.optOutEmails);
  const alreadyQueued = new Set(input.alreadyQueuedRunnerIds);
  const eligible: PhotosMailDraft[] = [];
  const seenRunners = new Set<string>();
  let skippedOptOut = 0;
  let skippedInvalidEmail = 0;

  const accounts = [...input.accounts].sort((a, b) =>
    (normalizeEmail(a.email) ?? "").localeCompare(normalizeEmail(b.email) ?? ""),
  );
  for (const account of accounts) {
    const email = normalizeEmail(account.email);
    const runnerId = account.runnerId;
    if (!runnerId || !isVerified(account.emailVerified)) continue;
    const runner = byId.get(runnerId);
    if (!runner || seenRunners.has(runnerId)) continue;
    if (!email) {
      skippedInvalidEmail += 1;
      continue;
    }
    if (optOut.has(email)) {
      skippedOptOut += 1;
      continue;
    }
    seenRunners.add(runnerId);
    eligible.push({ email, runner });
  }

  const toSend: PhotosMailDraft[] = [];
  let skippedAlreadyQueued = 0;
  for (const draft of eligible) {
    if (alreadyQueued.has(draft.runner.runnerId)) {
      skippedAlreadyQueued += 1;
      continue;
    }
    toSend.push(draft);
  }

  return {
    year: input.year,
    blocked: false,
    reason: null,
    toSend,
    eligible,
    totals: {
      toSend: toSend.length,
      skippedOptOut,
      skippedAlreadyQueued,
      skippedInvalidEmail,
    },
  };
}

export function pickPhotosPreviewDraft(
  drafts: readonly PhotosMailDraft[],
  runnerId?: string,
): PhotosMailDraft | null {
  if (runnerId)
    return drafts.find((draft) => draft.runner.runnerId === runnerId) ?? drafts[0] ?? null;
  return drafts[0] ?? null;
}

export type PhotosMailRenderInput = {
  year: number;
  draft: PhotosMailDraft;
  site: string;
  unsubscribeUrl: string;
  locale?: string;
  preview?: boolean;
  previewFor?: string;
};

export function renderPhotosMail(input: PhotosMailRenderInput): {
  subject: string;
  html: string;
  text: string;
} {
  const locale = input.locale ?? "cs";
  const site = input.site.replace(/\/$/, "");
  const settingsUrl = accountSettingsUrl(site, locale);
  const { draft, year } = input;
  const yearUrl = galleryUrl(site, locale, galleryYearPath(year));
  const runnerUrl = galleryUrl(site, locale, galleryRunnerPath(year, draft.runner.runnerId));
  const cardUrl = igCardUrl(site, draft.runner.runnerId, year);
  const resultsUrl = officialResultsUrl(site, year, locale);
  const hasPhotos = draft.runner.photoCount > 0;
  const greeting = "Dobrý den,";
  const intro = hasPhotos
    ? `fotogalerie MCVV ${year} je hotová a máme v ní ${photoCountLabel(draft.runner.photoCount)} s tebou.`
    : `fotogalerie MCVV ${year} je hotová. Prohlédni si snímky ze závodu a stáhni si kartu s tvým výsledkem pro Instagram.`;
  const p = (value: string) => `<p style="margin:0 0 16px">${value}</p>`;
  const htmlBlocks: string[] = [];
  const textLines: string[] = [];

  if (input.preview) {
    const note = `Toto je náhled e-mailu o fotogalerii${input.previewFor ? ` pro ${input.previewFor}` : ""}.`;
    htmlBlocks.push(
      `<p style="margin:0 0 16px;padding:10px 12px;background:#f7f9f6;font-size:13px;color:#5d6d63">${escapeHtml(note)}</p>`,
    );
    textLines.push(note, "");
  }
  htmlBlocks.push(p(escapeHtml(greeting)), p(escapeHtml(intro)));
  textLines.push(greeting, "", intro, "");

  htmlBlocks.push(
    `<p style="margin:0 0 8px;font-size:16px;font-weight:bold;color:#0f2a1c">${escapeHtml(draft.runner.name)}</p>`,
  );
  textLines.push(draft.runner.name, "");

  const buttons: { label: string; url: string }[] = [];
  if (hasPhotos) {
    buttons.push({ label: "Otevřít moje fotky", url: runnerUrl });
    textLines.push(`Tvoje fotky: ${runnerUrl}`);
  }
  buttons.push({ label: "Fotogalerie ročníku", url: yearUrl });
  buttons.push({ label: "Stáhnout kartu pro Instagram", url: cardUrl });
  textLines.push(`Fotogalerie ročníku: ${yearUrl}`, `Karta pro Instagram: ${cardUrl}`, "");

  htmlBlocks.push(
    buttons
      .map(
        (button) =>
          `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 10px"><tr><td style="background:#e2531c">
<a href="${escapeHtml(button.url)}" style="display:inline-block;padding:12px 22px;color:#ffffff;text-decoration:none;font-weight:bold">${escapeHtml(button.label)}</a>
</td></tr></table>`,
      )
      .join("\n"),
  );

  htmlBlocks.push(
    p(
      `${link("Oficiální výsledky", resultsUrl)}. Přidej se do našeho klubu na Stravě: <a href="${escapeHtml(ORGANIZER_STRAVA_URL)}" style="color:#e2531c;font-weight:bold">${escapeHtml(ORGANIZER_STRAVA_CLUB_NAME)}</a>.`,
    ),
  );
  htmlBlocks.push(p(`Těšíme se u dalších fotek i na trati!<br>${escapeHtml(SIGNATURE)}`));
  textLines.push(
    `Oficiální výsledky: ${resultsUrl}`,
    `Přidej se do našeho klubu na Stravě: ${ORGANIZER_STRAVA_CLUB_NAME} (${ORGANIZER_STRAVA_URL}).`,
    "",
    "Těšíme se u dalších fotek i na trati!",
    SIGNATURE,
    "",
  );

  const unsub = input.unsubscribeUrl;
  htmlBlocks.push(`<p style="margin:16px 0 0;padding-top:16px;border-top:1px solid #e3e9e2;font-size:13px;line-height:1.55;color:#5d6d63">
Tento e-mail jste dostali, protože máte účet propojený s kartou běžce na závodě MCVV na <a href="${escapeHtml(site)}" style="color:#5d6d63">mcvv.org</a>.<br>
Nechcete už e-maily z mcvv.org? <a href="${escapeHtml(unsub)}" style="color:#e2531c">Odhlásit e-maily jedním kliknutím</a>.<br>
Nastavení účtu a souhlas s e-maily spravujete v sekci <a href="${escapeHtml(settingsUrl)}" style="color:#e2531c">Moje přihlášky</a>.
</p>`);
  textLines.push(
    "--",
    "Tento e-mail jste dostali, protože máte účet propojený s kartou běžce na závodě MCVV na mcvv.org.",
    `Nechcete už e-maily z mcvv.org? Odhlásit e-maily jedním kliknutím: ${unsub}`,
    `Nastavení účtu a souhlas s e-maily: ${settingsUrl}`,
  );

  const subjectBase = hasPhotos
    ? `Tvoje fotky z MCVV ${year}`
    : `Fotogalerie MCVV ${year} je hotová`;
  const subject = input.preview ? `[náhled] ${subjectBase}` : subjectBase;
  return {
    subject,
    ...renderBrandedEmail({
      subject,
      site,
      locale,
      htmlBlocks,
      text: textLines.join("\n"),
      footer:
        "Tento e-mail jste dostali, protože máte účet propojený s kartou běžce na závodě MCVV na",
    }),
  };
}

function link(label: string, url: string): string {
  return `<a href="${escapeHtml(url)}" style="color:#e2531c;font-weight:bold">${escapeHtml(label)}</a>`;
}
