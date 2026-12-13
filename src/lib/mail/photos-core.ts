/**
 * E-mail běžcům o fotogalerii ročníku (čistá logika bez DB a sítě).
 *
 * Příjemci jsou jen běžci s výsledkem v cíli ročníku (DNF ne), kteří mají spárovaný účet
 * s ověřeným e-mailem (User.runnerId + emailVerified) a aspoň jednu fotku v galerii. Každý dostane
 * e-mail na adresu svého účtu, jen o sobě, s jednou fotkou v příloze i v těle a odkazem na svůj
 * profil. Adresy z přihlášek, sdílené adresy, DNF a běžci bez fotky se z rozesílky vynechávají.
 * Šablona vychází z návrhu MCVV media (oslovení jen „Ahoj,“, bez jmen).
 */
import { createHash } from "node:crypto";

import { runnerSexOf } from "@/lib/admin/runner-sex-core";
import { escapeHtml } from "@/lib/mail/layout";
import type { MailAttachmentRef } from "@/lib/mail/attachments-core";
import type { MailKind } from "@/lib/mail/queue-core";
import { normalizeEmail } from "@/lib/newsletter/core";
import { isShadowYear } from "@/lib/testmode/config-core";

export const PHOTOS_MAIL_KIND: MailKind = "other";
export const PHOTOS_MAIL_BLOCKED = "test_year" as const;
export const PHOTOS_LOGO_ASSET = "images/mail/logo-bile.png";

export type PhotosMailBlockReason = typeof PHOTOS_MAIL_BLOCKED;

export type PhotosParticipant = { runnerId: string; name: string };
/** Účet spárovaný s běžcem (User.email, User.emailVerified, User.runnerId). */
export type PhotosAccount = {
  email: string;
  emailVerified: Date | string | boolean | null;
  runnerId: string | null;
};
export type PhotoTag = {
  runnerId: string;
  photoId: number;
  /** Fotograf (`mcvv_fotky.autor`, číselník `cis_fotka_autor`). */
  authorId: string | null;
  /** Místo focení (`mcvv_fotky.kde_id`, číselník `cis_fotka_kde`): C cíl, T trať, S start … */
  locationId: string | null;
};

/**
 * Přednost místa focení pro výběr fotky do e-mailu (první skupina = nejlepší): nejdřív cíl, pak
 * trať, pak start; ostatní místa (před startem, atmosféra, po závodě, stupně vítězů, nerozpoznáno)
 * jdou až za nimi. Kódy jsou ID z `cis_fotka_kde`. Pořadí od Pavla (13. 12. 2026), lze měnit.
 */
export const PHOTOS_LOCATION_PRIORITY: readonly (readonly string[])[] = [["C"], ["T"], ["S"]];

function priorityRank(id: string | null, priority: readonly (readonly string[])[]): number {
  if (!id) return Number.MAX_SAFE_INTEGER;
  const index = priority.findIndex((group) => group.includes(id));
  return index < 0 ? Number.MAX_SAFE_INTEGER : index;
}

/**
 * Pořadí fotografů podle kvality pro výběr fotky do e-mailu (první skupina = nejlepší).
 * Fotografové ve stejné skupině mají stejnou prioritu, neuvedení jdou až za nimi. Porovnává se
 * jméno z číselníku `cis_fotka_autor`. Dočasné pořadí od Pavla (13. 12. 2026), lze měnit.
 */
export const PHOTOS_AUTHOR_PRIORITY: readonly (readonly string[])[] = [
  ["Martin Křivda", "Tomáš Křivda"],
  ["Vojtěch Grundman"],
  ["Ondřej Pešek"],
  ["Vojtěch Šimek"],
];

/** Z číselníku fotografů sestaví pořadí: ID autora → pořadí skupiny (0 = nejlepší). */
export function authorRankMap(
  authors: readonly { id: string; desc: string }[],
  priority: readonly (readonly string[])[] = PHOTOS_AUTHOR_PRIORITY,
): Map<string, number> {
  const norm = (value: string) => value.trim().toLocaleLowerCase("cs");
  const rankByName = new Map<string, number>();
  priority.forEach((group, rank) => group.forEach((name) => rankByName.set(norm(name), rank)));
  const out = new Map<string, number>();
  for (const author of authors) {
    const rank = rankByName.get(norm(author.desc));
    if (rank !== undefined) out.set(author.id, rank);
  }
  return out;
}

export type PhotosMailRunner = {
  runnerId: string;
  name: string;
  sex: "M" | "F";
  photoCount: number;
  /** Jedna vybraná fotka (příloha i obrázek v těle); null = běžec fotku nemá. */
  photoId: number | null;
};

export type PhotosMailDraft = {
  /** Adresa účtu spárovaného běžce (normalizovaná). */
  email: string;
  runner: PhotosMailRunner;
};

export type PhotosMailTotals = {
  /** E-maily k odeslání (po vynechání opt-outu a již zařazených). */
  toSend: number;
  /** Spárovaní běžci v cíli s aspoň jednou fotkou (před vynecháním opt-outu a zařazených). */
  pairedWithPhoto: number;
  /** Spárovaní běžci v cíli bez fotky: e-mail nedostanou. */
  pairedWithoutPhoto: number;
  /** Běžci v cíli bez spárovaného ověřeného účtu: e-mail nedostanou. */
  unpaired: number;
  skippedOptOut: number;
  skippedAlreadyQueued: number;
  /** Všichni běžci s výsledkem v cíli ročníku. */
  participants: number;
};

export type PhotosMailPlan = {
  year: number;
  blocked: boolean;
  reason: PhotosMailBlockReason | null;
  toSend: PhotosMailDraft[];
  /** Všichni příjemci bez opt-outu (i už zařazení) – zdroj vzorků pro test. */
  eligible: PhotosMailDraft[];
  totals: PhotosMailTotals;
};

export function photosMailBlockReason(year: number): PhotosMailBlockReason | null {
  return isShadowYear(year) ? PHOTOS_MAIL_BLOCKED : null;
}

export function photosMailDispatchBlocked(year: number, testContextActive: boolean): boolean {
  return photosMailBlockReason(year) != null || testContextActive;
}

export function photosDedupeKey(year: number, email: string): string | null {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const digest = createHash("sha256").update(normalized).digest("hex").slice(0, 40);
  return `photos:${year}:${digest}`;
}

export function photosPreviewDedupeKey(
  year: number,
  adminEmail: string,
  nonce: string,
): string | null {
  const normalized = normalizeEmail(adminEmail);
  if (!normalized) return null;
  const digest = createHash("sha256").update(`${normalized}:${nonce}`).digest("hex").slice(0, 40);
  return `photos-preview:${year}:${digest}`;
}

function emptyTotals(participants = 0): PhotosMailTotals {
  return {
    toSend: 0,
    pairedWithPhoto: 0,
    pairedWithoutPhoto: 0,
    unpaired: 0,
    skippedOptOut: 0,
    skippedAlreadyQueued: 0,
    participants,
  };
}

function asEmailSet(values: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const value of values) {
    const email = normalizeEmail(value);
    if (email) out.add(email);
  }
  return out;
}

function isEmailVerified(value: PhotosAccount["emailVerified"]): boolean {
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  if (typeof value === "string") return value.trim().length > 0;
  return value === true;
}

/** Běžec → normalizovaná adresa jeho spárovaného účtu s ověřeným e-mailem. */
export function pairedAccountEmails(accounts: readonly PhotosAccount[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const account of accounts) {
    const email = normalizeEmail(account.email);
    if (!email || !account.runnerId || !isEmailVerified(account.emailVerified)) continue;
    out.set(account.runnerId, email);
  }
  return out;
}

/**
 * Z fotek běžce vybere jednu podle (první rozhoduje): 1) nejméně dalších označených běžců
 * (nejlépe sám), 2) fotografa (`PHOTOS_AUTHOR_PRIORITY`, neznámý je poslední), 3) místa focení
 * (`PHOTOS_LOCATION_PRIORITY`: cíl, trať, start, ostatní), 4) nejnižšího id fotky.
 */
function compareKeys(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return a[i]! < b[i]! ? -1 : 1;
  }
  return 0;
}

export function pickRunnerPhoto(
  tags: readonly PhotoTag[],
  taggedOnPhoto: ReadonlyMap<number, number>,
  authorRank: ReadonlyMap<string, number> = new Map(),
  locationPriority: readonly (readonly string[])[] = PHOTOS_LOCATION_PRIORITY,
): number | null {
  let best: { id: number; key: number[] } | null = null;
  for (const tag of tags) {
    const key = [
      Math.max((taggedOnPhoto.get(tag.photoId) ?? 1) - 1, 0),
      (tag.authorId ? authorRank.get(tag.authorId) : undefined) ?? Number.MAX_SAFE_INTEGER,
      priorityRank(tag.locationId, locationPriority),
      tag.photoId,
    ];
    if (!best || compareKeys(key, best.key) < 0) best = { id: tag.photoId, key };
  }
  return best?.id ?? null;
}

export function planPhotosMails(input: {
  year: number;
  /** Běžci s výsledkem v cíli ročníku (DNF se nepředává). */
  participants: readonly PhotosParticipant[];
  /** Účty spárované s běžci (User.runnerId); bere se jen ověřený e-mail. */
  accounts: readonly PhotosAccount[];
  tags: readonly PhotoTag[];
  /** Pořadí fotografů (viz authorRankMap); bez něj rozhoduje jen počet označených a id. */
  authorRank?: ReadonlyMap<string, number>;
  optOutEmails: Iterable<string>;
  alreadyQueuedEmails: Iterable<string>;
}): PhotosMailPlan {
  const base = emptyTotals(input.participants.length);
  if (photosMailBlockReason(input.year)) {
    return {
      year: input.year,
      blocked: true,
      reason: PHOTOS_MAIL_BLOCKED,
      toSend: [],
      eligible: [],
      totals: base,
    };
  }

  const taggedOnPhoto = new Map<number, number>();
  const tagsByRunner = new Map<string, PhotoTag[]>();
  for (const tag of input.tags) {
    taggedOnPhoto.set(tag.photoId, (taggedOnPhoto.get(tag.photoId) ?? 0) + 1);
    const list = tagsByRunner.get(tag.runnerId) ?? [];
    list.push(tag);
    tagsByRunner.set(tag.runnerId, list);
  }

  const optOut = asEmailSet(input.optOutEmails);
  const alreadyQueued = asEmailSet(input.alreadyQueuedEmails);
  const paired = pairedAccountEmails(input.accounts);
  const totals = base;
  const drafts = new Map<string, PhotosMailDraft>();
  const seenRunners = new Set<string>();
  for (const participant of input.participants) {
    if (seenRunners.has(participant.runnerId)) continue;
    seenRunners.add(participant.runnerId);
    const email = paired.get(participant.runnerId);
    if (!email) {
      totals.unpaired += 1;
      continue;
    }
    const tags = tagsByRunner.get(participant.runnerId) ?? [];
    const photoId = pickRunnerPhoto(tags, taggedOnPhoto, input.authorRank);
    if (photoId == null) {
      totals.pairedWithoutPhoto += 1;
      continue;
    }
    totals.pairedWithPhoto += 1;
    // User.email i User.runnerId jsou unikátní, jedna adresa = jeden běžec.
    drafts.set(email, {
      email,
      runner: {
        runnerId: participant.runnerId,
        name: participant.name,
        sex: runnerSexOf(participant.runnerId),
        photoCount: new Set(tags.map((tag) => tag.photoId)).size,
        photoId,
      },
    });
  }

  const eligible: PhotosMailDraft[] = [];
  const toSend: PhotosMailDraft[] = [];
  for (const email of [...drafts.keys()].sort()) {
    const draft = drafts.get(email)!;
    if (optOut.has(email)) {
      totals.skippedOptOut += 1;
      continue;
    }
    eligible.push(draft);
    if (alreadyQueued.has(email)) {
      totals.skippedAlreadyQueued += 1;
      continue;
    }
    toSend.push(draft);
    totals.toSend += 1;
  }

  return { year: input.year, blocked: false, reason: null, toSend, eligible, totals };
}

/** Vzorek pro testovací e-mail: konkrétní běžec, jinak první příjemce (vzorový spárovaný běžec). */
export function pickPhotosPreviewDraft(
  drafts: readonly PhotosMailDraft[],
  runnerId?: string,
): PhotosMailDraft | null {
  if (runnerId) return drafts.find((d) => d.runner.runnerId === runnerId) ?? null;
  return drafts[0] ?? null;
}

export function photoCountText(count: number): string {
  if (count === 1) return "1 fotka";
  if (count >= 2 && count <= 4) return `${count} fotky`;
  return `${count} fotek`;
}

function haveSentence(runner: PhotosMailRunner): string {
  const was = runner.sex === "F" ? "byla" : "byl";
  const n = runner.photoCount;
  if (n === 1) return "V galerii je 1 fotka, na které jsi.";
  if (n >= 2 && n <= 4) return `V galerii jsou ${n} fotky, na kterých jsi ${was}.`;
  return `V galerii je ${n} fotek, na kterých jsi ${was}.`;
}

export function editionNumber(year: number): number {
  return year - 1992;
}

/** První neděle v prosinci (den závodu MCVV). */
export function raceDay(year: number): Date {
  const dow = new Date(Date.UTC(year, 11, 1)).getUTCDay();
  return new Date(Date.UTC(year, 11, 1 + ((7 - dow) % 7)));
}

export function formatRaceDay(date: Date): string {
  return `${date.getUTCDate()}. ${date.getUTCMonth() + 1}. ${date.getUTCFullYear()}`;
}

export function photosSubject(draft: PhotosMailDraft, year: number): string {
  const edition = editionNumber(year);
  const n = draft.runner.photoCount;
  if (n === 1) return `Tvoje fotka z ${edition}. ročníku MCVV je v galerii`;
  if (n >= 2 && n <= 4) return `Tvoje ${n} fotky z ${edition}. ročníku MCVV jsou v galerii`;
  return `Tvých ${n} fotek z ${edition}. ročníku MCVV je v galerii`;
}

function photosPreheader(draft: PhotosMailDraft, year: number): string {
  const next = formatRaceDay(raceDay(year + 1));
  const them = draft.runner.photoCount === 1 ? "ji" : "je";
  return `Najdeš ${them} ve svém profilu běžce na mcvv.org. Uvidíme se ${next}!`;
}

export function photoFilename(year: number, photoId: number): string {
  return `MCVV-${year}-foto-${photoId}.jpg`;
}

export function photosAttachmentRefs(draft: PhotosMailDraft, year: number): MailAttachmentRef[] {
  const refs: MailAttachmentRef[] = [
    {
      type: "asset",
      path: PHOTOS_LOGO_ASSET,
      filename: "mcvv-logo.png",
      cid: "mcvv-logo",
      inline: true,
    },
  ];
  const { photoId } = draft.runner;
  if (photoId != null) {
    const filename = photoFilename(year, photoId);
    refs.push({
      type: "photo",
      photoId,
      filename,
      cid: `foto-${photoId}`,
      inline: true,
    });
    refs.push({ type: "photo", photoId, filename });
  }
  return refs;
}

export type PhotosMailRenderInput = {
  year: number;
  draft: PhotosMailDraft;
  site: string;
  /** Počet viditelných fotek v galerii ročníku (ověřuje se při odeslání). */
  galleryPhotoCount: number;
  unsubscribeUrl: string;
  locale?: string;
  preview?: boolean;
  previewFor?: string;
};

export type PhotosMailRendered = {
  subject: string;
  html: string;
  text: string;
  attachments: MailAttachmentRef[];
};

const FONT = "font-family:Arial,Helvetica,sans-serif;";
const BODY_TD = `padding:32px 36px 8px;${FONT}color:#1d2b20;font-size:17px;line-height:1.55;`;
const MID_TD = `padding:20px 36px 8px;${FONT}color:#1d2b20;font-size:17px;line-height:1.55;`;
const LINK = "color:#c64100;font-weight:bold;";

function p(value: string, bottom = 16): string {
  return `<p style="margin:0 0 ${bottom}px;">${value}</p>`;
}

export function renderPhotosMail(input: PhotosMailRenderInput): PhotosMailRendered {
  const locale = input.locale ?? "cs";
  const site = input.site.replace(/\/$/, "");
  const { year, draft } = input;
  const edition = editionNumber(year);
  const raceDate = formatRaceDay(raceDay(year));
  const nextDate = formatRaceDay(raceDay(year + 1));
  const galleryUrl = `${site}/${locale}/fotogalerie?year=${year}`;
  const profileUrl = (runnerId: string) =>
    `${site}/${locale}/bezec/${encodeURIComponent(runnerId)}`;
  const galleryText = `${site}/${locale}/fotogalerie`.replace(/^https?:\/\//, "");
  const gallery = escapeHtml(`${input.galleryPhotoCount}`);
  const subjectBase = photosSubject(draft, year);
  const subject = input.preview ? `[TEST] ${subjectBase}` : subjectBase;
  const preheader = photosPreheader(draft, year);
  const runner = draft.runner;

  const html: string[] = [];
  const text: string[] = [];
  let previewRow = "";

  if (input.preview) {
    const note = `Toto je testovací e-mail${input.previewFor ? ` pro ${input.previewFor}` : ""}. Ostrá rozesílka vypadá stejně.`;
    previewRow = `<tr><td style="background:#fff4c2;padding:10px 36px;${FONT}font-size:13px;color:#5b4a00;">${escapeHtml(note)}</td></tr>\n`;
    text.push(note, "");
  }

  // Úvod
  const intro = `díky za letošní účast! Fotky z ${edition}. ročníku Malé ceny Velké Verandy jsou v galerii – celkem <strong>${gallery}</strong> fotek.`;
  const introText = `díky za letošní účast! Fotky z ${edition}. ročníku Malé ceny Velké Verandy jsou v galerii – celkem ${input.galleryPhotoCount} fotek.`;
  const h1 = `Fotky z ${edition}. ročníku jsou venku`;
  html.push(
    `<tr><td style="${BODY_TD}"><h1 style="margin:0 0 20px;${FONT}font-size:28px;line-height:1.25;color:#07210e;">${h1}</h1>` +
      p("Ahoj,") +
      p(intro),
  );
  text.push("Ahoj,", "", introText, "");

  const url = profileUrl(runner.runnerId);
  const urlText = url.replace(/^https?:\/\//, "");
  html.push(
    p(`${escapeHtml(haveSentence(runner))} Najdeš je ve svém profilu běžce:`) +
      p(`<a href="${escapeHtml(url)}" style="${LINK}">${escapeHtml(urlText)}</a>`, 24) +
      "</td></tr>",
  );
  text.push(`${haveSentence(runner)} Najdeš je ve svém profilu běžce:`, url, "");
  html.push(
    photoRow(
      runner,
      url,
      runner.photoCount === 1
        ? "Tvoje fotka je i v příloze."
        : "Jednu z tvých fotek najdeš i v příloze.",
    ),
  );
  text.push(`Jednu z nich najdeš v příloze: ${photoFilename(year, runner.photoId!)}`, "");
  html.push(
    `<tr><td style="${MID_TD}">` +
      p(
        "Když se ti fotky líbí, sdílej je na Instagramu a označ <strong>@velkaveranda</strong> – rádi se podíváme.",
      ) +
      p(
        `Celou galerii ${edition}. ročníku najdeš tady: <a href="${escapeHtml(galleryUrl)}" style="${LINK}">${escapeHtml(galleryText)}</a>`,
        0,
      ) +
      "</td></tr>",
  );
  text.push(
    "Když se ti fotky líbí, sdílej je na Instagramu a označ @velkaveranda – rádi se podíváme.",
    "",
    `Celou galerii ${edition}. ročníku najdeš tady:`,
    galleryUrl,
    "",
  );

  // Pozvánka na další ročník
  html.push(
    `<tr><td style="padding:12px 36px 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#07210e;border-radius:14px;"><tr><td align="center" style="padding:24px 24px 26px;${FONT}"><div style="font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#fb5d1e;font-weight:bold;">${edition + 1}. ročník</div><div style="font-size:24px;line-height:1.3;color:#ffffff;font-weight:bold;padding-top:8px;">Uvidíme se za rok na Verandě!</div><div style="font-size:17px;line-height:1.5;color:#eef4ee;padding-top:8px;">První neděle v prosinci, ${nextDate}.</div><div style="padding-top:16px;"><a href="${escapeHtml(site)}/" style="display:inline-block;background:#c64100;color:#ffffff;text-decoration:none;font-weight:bold;font-size:16px;padding:12px 26px;border-radius:30px;">mcvv.org</a></div></td></tr></table></td></tr>`,
  );
  text.push(
    "UVIDÍME SE ZA ROK NA VERANDĚ!",
    `${edition + 1}. ročník – první neděle v prosinci, ${nextDate}.`,
    `${site}/`,
    "",
  );

  // Podpis
  html.push(
    `<tr><td style="padding:24px 36px 28px;${FONT}color:#1d2b20;font-size:17px;line-height:1.55;"><p style="margin:0;">Sportu zdar a lesu zvlášť!<br>Tým pořadatelů z K.O.B. Choceň</p></td></tr>`,
  );
  text.push("Sportu zdar a lesu zvlášť!", "Tým pořadatelů z K.O.B. Choceň");

  // Patička (návrh MCVV media + odhlášení jedním kliknutím)
  const contactUrl = `${site}/${locale}/kontakt`;
  html.push(
    `<tr><td style="background:#f0ece4;padding:16px 36px;${FONT}font-size:12px;line-height:1.5;color:#6b7569;">Tento e-mail ti přišel, protože ses zúčastnil/a ${edition}. ročníku Malé ceny Velké Verandy. Pokud už od nás nechceš dostávat e-maily, <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#6b7569;">odhlas se jedním kliknutím</a> nebo nám dej vědět přes <a href="${escapeHtml(contactUrl)}" style="color:#6b7569;">kontaktní formulář na mcvv.org</a>.</td></tr>`,
  );
  text.push(
    "",
    "--",
    `Tento e-mail ti přišel, protože ses zúčastnil/a ${edition}. ročníku Malé ceny Velké Verandy.`,
    `Odhlásit e-maily jedním kliknutím: ${input.unsubscribeUrl}`,
    `Nebo nám napiš přes kontaktní formulář: ${contactUrl}`,
    "",
  );

  const header = `<tr><td align="center" style="background:#07210e;padding:28px 32px 26px;"><img src="cid:mcvv-logo" width="150" alt="Malá cena Velké Verandy" style="display:block;width:150px;height:auto;border:0;"><div style="${FONT}font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#fb5d1e;padding-top:14px;font-weight:bold;">${edition}. ročník · neděle ${raceDate} · Choceň</div></td></tr>`;
  const document = `<!DOCTYPE html>
<html lang="${escapeHtml(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f6f3ee;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f6f3ee;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;">
${previewRow}${header}
${html.join("\n")}
</table></td></tr></table></body></html>`;

  return {
    subject,
    html: document,
    text: text.join("\n") + "\n",
    attachments: photosAttachmentRefs(draft, year),
  };

  function photoRow(runner: PhotosMailRunner, url: string, caption: string): string {
    return `<tr><td align="center" style="padding:0 36px 8px;"><a href="${escapeHtml(url)}" style="text-decoration:none;"><img src="cid:foto-${runner.photoId}" width="400" alt="${escapeHtml(`Tvoje fotka z ${edition}. ročníku MCVV`)}" style="display:block;width:400px;max-width:100%;height:auto;border:0;border-radius:12px;"></a><div style="${FONT}font-size:14px;line-height:1.4;color:#5d6b5f;padding-top:10px;">${escapeHtml(caption)}</div></td></tr>`;
  }
}
