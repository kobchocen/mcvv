/**
 * Sestavení příjemců a obsahu e-mailu „Startovní listina“ (čistá logika bez DB).
 *
 * Výraz „startovní listina“ je povinný; „startovní lístek“ se nesmí objevit.
 * Testovací ročník (rok ≥ 9000, typicky 9026) je natvrdo zablokovaný.
 */
import { createHash } from "node:crypto";

import { SIGNATURE } from "@/lib/entries/confirm-mail-render";
import { escapeHtml, renderBrandedEmail } from "@/lib/mail/layout";
import type { MailKind } from "@/lib/mail/queue-core";
import { normalizeEmail } from "@/lib/newsletter/core";
import { isShadowYear } from "@/lib/testmode/config-core";
import { formatRaceTime } from "@/lib/utils";

export const STARTLIST_MAIL_KIND: MailKind = "other";
export const STRAVA_CLUB_URL = "https://www.strava.com/clubs/mcvv";
export const STRAVA_CLUB_NAME = "Malá cena Velké Verandy (MCVV)";
export const STARTLIST_MAIL_BLOCKED = "test_year" as const;
export const STARTLIST_MAIL_UNPUBLISHED = "unpublished" as const;

export type StartlistMailBlockReason =
  typeof STARTLIST_MAIL_BLOCKED | typeof STARTLIST_MAIL_UNPUBLISHED;

export type StartlistRosterRunner = {
  runnerId: string;
  name: string;
  bib: number;
  startTime: string;
  categoryName: string;
  personalBest: number | null;
  /** Číslo přihlášky z /prihlasky („Přihláška č. {id}“). */
  registrationId: number;
};

export type StartlistMailRegistration = {
  email: string | null;
  name: string | null;
  runnerIds: readonly string[];
};

export type StartlistMailAccount = {
  email: string | null;
  emailVerified: Date | string | boolean | null;
  runnerId: string | null;
};

export type StartlistMailPlanInput = {
  year: number;
  /** Veřejně zveřejněná startovka; bez toho je rozesílka zablokovaná. */
  startlistPublished?: boolean;
  roster: readonly StartlistRosterRunner[];
  registrations: readonly StartlistMailRegistration[];
  accounts: readonly StartlistMailAccount[];
  optOutEmails: Iterable<string>;
  alreadyQueuedEmails: Iterable<string>;
};

export type StartlistMailDraft = {
  email: string;
  source: "entrant" | "linked";
  yourStart: StartlistRosterRunner | null;
  others: StartlistRosterRunner[];
  showPairingCta: boolean;
};

export type StartlistMailTotals = {
  toSend: number;
  entrants: number;
  linked: number;
  skippedOptOut: number;
  skippedAlreadyQueued: number;
  skippedInvalidEmail: number;
};

export type StartlistMailPlan = {
  year: number;
  blocked: boolean;
  reason: StartlistMailBlockReason | null;
  /** Příjemci k ostré rozesílce (po opt-out i deduplikaci fronty). */
  toSend: StartlistMailDraft[];
  /** Stejní příjemci před deduplikací fronty – vhodné pro testovací náhled. */
  eligible: StartlistMailDraft[];
  totals: StartlistMailTotals;
};

export function startlistMailBlockReason(
  year: number,
  startlistPublished: boolean = true,
): StartlistMailBlockReason | null {
  if (isShadowYear(year)) return STARTLIST_MAIL_BLOCKED;
  if (!startlistPublished) return STARTLIST_MAIL_UNPUBLISHED;
  return null;
}

export function startlistDedupeKey(year: number, email: string): string | null {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const digest = createHash("sha256").update(normalized).digest("hex").slice(0, 40);
  return `startlist:${year}:${digest}`;
}

export function startlistPreviewDedupeKey(
  year: number,
  adminEmail: string,
  nonce: string,
): string | null {
  const normalized = normalizeEmail(adminEmail);
  if (!normalized) return null;
  const digest = createHash("sha256").update(`${normalized}:${nonce}`).digest("hex").slice(0, 40);
  return `startlist-preview:${year}:${digest}`;
}

function asEmailSet(values: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const value of values) {
    const email = normalizeEmail(value);
    if (email) out.add(email);
  }
  return out;
}

function isVerified(value: StartlistMailAccount["emailVerified"]): boolean {
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  if (typeof value === "string") return value.trim().length > 0;
  return value === true;
}

function compareRunners(a: StartlistRosterRunner, b: StartlistRosterRunner): number {
  const byTime = a.startTime.localeCompare(b.startTime);
  if (byTime !== 0) return byTime;
  return a.bib - b.bib || a.runnerId.localeCompare(b.runnerId);
}

function uniqueRunners(
  ids: Iterable<string>,
  rosterById: Map<string, StartlistRosterRunner>,
): StartlistRosterRunner[] {
  const seen = new Set<string>();
  const out: StartlistRosterRunner[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const runner = rosterById.get(id);
    if (!runner) continue;
    seen.add(id);
    out.push(runner);
  }
  out.sort(compareRunners);
  return out;
}

export function planStartlistMails(input: StartlistMailPlanInput): StartlistMailPlan {
  const emptyTotals: StartlistMailTotals = {
    toSend: 0,
    entrants: 0,
    linked: 0,
    skippedOptOut: 0,
    skippedAlreadyQueued: 0,
    skippedInvalidEmail: 0,
  };
  const blocked = startlistMailBlockReason(input.year, input.startlistPublished ?? true);
  if (blocked) {
    return {
      year: input.year,
      blocked: true,
      reason: blocked,
      toSend: [],
      eligible: [],
      totals: emptyTotals,
    };
  }

  const rosterById = new Map<string, StartlistRosterRunner>();
  for (const runner of input.roster) rosterById.set(runner.runnerId, runner);

  const optOut = asEmailSet(input.optOutEmails);
  const alreadyQueued = asEmailSet(input.alreadyQueuedEmails);

  type EntrantGroup = { email: string; name: string | null; runnerIds: string[] };
  const groups = new Map<string, EntrantGroup>();
  let skippedInvalidEmail = 0;
  for (const registration of input.registrations) {
    const email = normalizeEmail(registration.email);
    if (!email) {
      if (registration.email?.trim()) skippedInvalidEmail += 1;
      continue;
    }
    const group = groups.get(email) ?? { email, name: registration.name ?? null, runnerIds: [] };
    if (!group.name && registration.name) group.name = registration.name;
    for (const runnerId of registration.runnerIds) group.runnerIds.push(runnerId);
    groups.set(email, group);
  }

  const accountsByEmail = new Map<string, StartlistMailAccount>();
  for (const account of input.accounts) {
    const email = normalizeEmail(account.email);
    if (email) accountsByEmail.set(email, account);
  }

  const eligible: StartlistMailDraft[] = [];
  const covered = new Set<string>();
  let skippedOptOut = 0;

  const entrantEmails = [...groups.keys()].sort();
  for (const email of entrantEmails) {
    const group = groups.get(email)!;
    const runners = uniqueRunners(group.runnerIds, rosterById);
    if (runners.length === 0) continue;
    if (optOut.has(email)) {
      skippedOptOut += 1;
      continue;
    }
    const account = accountsByEmail.get(email);
    const linkedId = account?.runnerId ?? null;
    const yourStart = linkedId ? (runners.find((row) => row.runnerId === linkedId) ?? null) : null;
    const others = yourStart
      ? runners.filter((row) => row.runnerId !== yourStart.runnerId)
      : runners;
    eligible.push({
      email,
      source: "entrant",
      yourStart,
      others,
      showPairingCta: !linkedId,
    });
    covered.add(email);
  }

  const linkedAccounts = [...accountsByEmail.values()].sort((a, b) =>
    (normalizeEmail(a.email) ?? "").localeCompare(normalizeEmail(b.email) ?? ""),
  );
  for (const account of linkedAccounts) {
    const email = normalizeEmail(account.email);
    const runnerId = account.runnerId;
    if (!email || !runnerId || !isVerified(account.emailVerified)) continue;
    const yourStart = rosterById.get(runnerId);
    if (!yourStart) continue;
    if (optOut.has(email)) {
      if (!covered.has(email)) skippedOptOut += 1;
      continue;
    }
    const existing = eligible.find((draft) => draft.email === email);
    if (existing) {
      if (!existing.yourStart) {
        existing.yourStart = yourStart;
        existing.others = existing.others.filter((row) => row.runnerId !== yourStart.runnerId);
      }
      existing.showPairingCta = false;
      continue;
    }
    eligible.push({
      email,
      source: "linked",
      yourStart,
      others: [],
      showPairingCta: false,
    });
    covered.add(email);
  }

  const toSend: StartlistMailDraft[] = [];
  let skippedAlreadyQueued = 0;
  for (const draft of eligible) {
    if (alreadyQueued.has(draft.email)) {
      skippedAlreadyQueued += 1;
      continue;
    }
    toSend.push(draft);
  }

  const entrants = toSend.filter((draft) => draft.source === "entrant").length;
  const linked = toSend.filter((draft) => draft.source === "linked").length;
  return {
    year: input.year,
    blocked: false,
    reason: null,
    toSend,
    eligible,
    totals: {
      toSend: toSend.length,
      entrants,
      linked,
      skippedOptOut,
      skippedAlreadyQueued,
      skippedInvalidEmail,
    },
  };
}

export type StartlistPreviewScenario = "entrant_paired" | "entrant_unlinked" | "linked";

export function pickStartlistPreviewDraft(
  drafts: readonly StartlistMailDraft[],
  scenario: StartlistPreviewScenario | string,
): StartlistMailDraft | null {
  const wanted = (draft: StartlistMailDraft) => {
    if (scenario === "entrant_paired") return draft.source === "entrant" && draft.yourStart != null;
    if (scenario === "entrant_unlinked")
      return draft.source === "entrant" && draft.yourStart == null;
    if (scenario === "linked") return draft.source === "linked";
    return draft.email === normalizeEmail(scenario);
  };
  return drafts.find(wanted) ?? drafts[0] ?? null;
}

function profileUrl(site: string, locale: string, runnerId: string): string {
  return `${site.replace(/\/$/, "")}/${locale}/bezec/${encodeURIComponent(runnerId)}`;
}

export function accountSettingsUrl(site: string, locale = "cs"): string {
  return `${site.replace(/\/$/, "")}/${locale}/ucet`;
}

function runnerLines(runner: StartlistRosterRunner, site: string, locale: string): string[] {
  const profile = profileUrl(site, locale, runner.runnerId);
  const lines = [
    `${runner.name}`,
    `Startovní číslo: ${runner.bib}`,
    `Startovní čas: ${runner.startTime}`,
    `Kategorie: ${runner.categoryName}`,
  ];
  if (runner.personalBest != null) {
    lines.push(`Osobní rekord (PB): ${formatRaceTime(runner.personalBest)}`);
  }
  lines.push(`Profil běžce: ${profile}`);
  return lines;
}

function runnerHtml(runner: StartlistRosterRunner, site: string, locale: string): string {
  const profile = escapeHtml(profileUrl(site, locale, runner.runnerId));
  const rows: [string, string][] = [
    ["Startovní číslo", String(runner.bib)],
    ["Startovní čas", runner.startTime],
    ["Kategorie", runner.categoryName],
  ];
  if (runner.personalBest != null) {
    rows.push(["Osobní rekord (PB)", formatRaceTime(runner.personalBest)]);
  }
  const body = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:3px 12px 3px 0;color:#5d6d63;font-size:14px">${escapeHtml(label)}</td><td style="padding:3px 0;font-size:15px;font-weight:bold;color:#0f2a1c">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  return `${body}<tr><td colspan="2" style="padding:8px 0 0;font-size:14px"><a href="${profile}" style="color:#e2531c;font-weight:bold">Profil běžce</a></td></tr>`;
}

function othersTable(
  runners: readonly StartlistRosterRunner[],
  site: string,
  locale: string,
): string {
  const th =
    'style="text-align:left;padding:6px 8px;border-bottom:2px solid #e2531c;font-size:13px;color:#5d6d63"';
  const td = 'style="padding:6px 8px;border-bottom:1px solid #e3e9e2;font-size:14px"';
  const rows = runners
    .map((runner) => {
      const href = escapeHtml(profileUrl(site, locale, runner.runnerId));
      const pb = runner.personalBest != null ? formatRaceTime(runner.personalBest) : "—";
      return `<tr>
<td ${td}><a href="${href}" style="color:#0f2a1c;font-weight:bold;text-decoration:none">${escapeHtml(runner.name)}</a></td>
<td ${td}>${runner.bib}</td>
<td ${td}>${escapeHtml(runner.startTime)}</td>
<td ${td}>${escapeHtml(runner.categoryName)}</td>
<td ${td}>${escapeHtml(pb)}</td>
</tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 16px">
<tr><th ${th}>Jméno</th><th ${th}>Číslo</th><th ${th}>Start</th><th ${th}>Kategorie</th><th ${th}>PB</th></tr>
${rows}
</table>`;
}

function pickupRunners(draft: StartlistMailDraft): StartlistRosterRunner[] {
  return [...(draft.yourStart ? [draft.yourStart] : []), ...draft.others].filter(
    (runner) => runner.registrationId > 0,
  );
}

function pickupNotice(
  runners: readonly StartlistRosterRunner[],
): { html: string; text: string } | null {
  if (runners.length === 0) return null;
  const ids = new Set(runners.map((runner) => runner.registrationId));
  const accent = 'style="color:#e2531c;font-weight:bold;font-size:20px;line-height:1.2"';
  let bodyHtml: string;
  let bodyText: string;
  if (ids.size === 1) {
    const id = runners[0]!.registrationId;
    const noun = runners.length === 1 ? "Startovní číslo" : "Startovní čísla";
    bodyText = `${noun} si vyzvedni v závodní kanceláři pod číslem přihlášky ${id}.`;
    bodyHtml = `<p style="margin:0;font-size:16px;line-height:1.55;color:#0f2a1c;font-weight:bold">${escapeHtml(noun)} si vyzvedni v závodní kanceláři pod číslem přihlášky <span ${accent}>${id}</span>.</p>`;
  } else {
    const intro = "Startovní číslo si vyzvedni v závodní kanceláři pod číslem přihlášky:";
    const items = runners.map((runner) => `${runner.name} — přihláška č. ${runner.registrationId}`);
    bodyText = [intro, ...items].join("\n");
    const itemHtml = runners
      .map(
        (runner, index) =>
          `<p style="margin:${index === 0 ? "8px" : "4px"} 0 0;font-size:16px;line-height:1.55;color:#0f2a1c">${escapeHtml(runner.name)} — přihláška č. <span ${accent}>${runner.registrationId}</span></p>`,
      )
      .join("");
    bodyHtml = `<p style="margin:0;font-size:16px;line-height:1.55;color:#0f2a1c;font-weight:bold">${escapeHtml(intro)}</p>${itemHtml}`;
  }
  const html = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:#fff6f2;border-left:4px solid #e2531c"><tr><td style="padding:16px 18px">
${bodyHtml}
</td></tr></table>`;
  return { html, text: bodyText };
}

function pushPickupNotice(
  draft: StartlistMailDraft,
  htmlBlocks: string[],
  textLines: string[],
): void {
  const notice = pickupNotice(pickupRunners(draft));
  if (!notice) return;
  htmlBlocks.push(notice.html);
  textLines.push(notice.text, "");
}

export type StartlistMailRenderInput = {
  year: number;
  draft: StartlistMailDraft;
  site: string;
  unsubscribeUrl: string;
  locale?: string;
  preview?: boolean;
  previewFor?: string;
};

export function renderStartlistMail(input: StartlistMailRenderInput): {
  subject: string;
  html: string;
  text: string;
} {
  const locale = input.locale ?? "cs";
  const site = input.site.replace(/\/$/, "");
  const settingsUrl = accountSettingsUrl(site, locale);
  const { draft, year } = input;
  // E-mail tyká, proto jen „Ahoj,“: název přihlášky (nesklonný, např. jméno klubu) se nepoužívá.
  const greeting = "Ahoj,";
  const intro = draft.yourStart
    ? `posíláme ti informace ze startovní listiny MCVV ${year} – tvůj start a další podrobnosti k závodu.`
    : `posíláme ti startovní listinu běžců z tvé přihlášky na MCVV ${year}.`;
  const previewNote = input.preview
    ? `Toto je náhled e-mailu ze startovní listiny${input.previewFor ? ` pro ${input.previewFor}` : ""}.`
    : null;

  const p = (value: string) => `<p style="margin:0 0 16px">${value}</p>`;
  const htmlBlocks: string[] = [];
  const textLines: string[] = [];

  if (previewNote) {
    htmlBlocks.push(
      `<p style="margin:0 0 16px;padding:10px 12px;background:#f7f9f6;font-size:13px;color:#5d6d63">${escapeHtml(previewNote)}</p>`,
    );
    textLines.push(previewNote, "");
  }
  htmlBlocks.push(p(escapeHtml(greeting)), p(escapeHtml(intro)));
  textLines.push(greeting, "", intro, "");

  if (draft.yourStart) {
    const heading =
      draft.source === "linked" && draft.others.length === 0 ? "Tvůj start na MCVV" : "Tvůj start";
    htmlBlocks.push(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:#fff6f2;border-left:4px solid #e2531c"><tr><td style="padding:16px 18px">
<h2 style="margin:0 0 4px;font-size:18px;color:#0f2a1c">${escapeHtml(heading)}</h2>
<p style="margin:0 0 10px;font-size:16px;font-weight:bold;color:#0f2a1c">${escapeHtml(draft.yourStart.name)}</p>
<table role="presentation" cellpadding="0" cellspacing="0">${runnerHtml(draft.yourStart, site, locale)}</table>
</td></tr></table>`,
    );
    textLines.push(heading, ...runnerLines(draft.yourStart, site, locale), "");
    pushPickupNotice(draft, htmlBlocks, textLines);
  }

  if (draft.others.length > 0) {
    const heading = draft.yourStart ? "Ostatní z tvé přihlášky" : "Starty běžců z tvé přihlášky";
    htmlBlocks.push(
      `<h2 style="margin:8px 0 8px;font-size:17px;color:#0f2a1c">${escapeHtml(heading)}</h2>`,
    );
    htmlBlocks.push(othersTable(draft.others, site, locale));
    textLines.push(heading, "");
    for (const runner of draft.others) {
      textLines.push(...runnerLines(runner, site, locale), "");
    }
    if (!draft.yourStart) {
      pushPickupNotice(draft, htmlBlocks, textLines);
    }
  }

  if (draft.showPairingCta) {
    const title = "Propoj účet s kartou běžce";
    const body =
      "Pokud ještě nemáš účet propojený s kartou běžce, udělej to ve svém účtu na mcvv.org. Pak ti hned po doběhu přijde osobní čas a fotky ze závodu.";
    const label = "Propojit účet";
    htmlBlocks.push(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 20px;background:#f7f9f6"><tr><td style="padding:16px 18px">
<h2 style="margin:0 0 8px;font-size:17px;color:#0f2a1c">${escapeHtml(title)}</h2>
${p(escapeHtml(body))}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 8px"><tr><td style="background:#e2531c">
<a href="${escapeHtml(settingsUrl)}" style="display:inline-block;padding:12px 22px;color:#ffffff;text-decoration:none;font-weight:bold">${escapeHtml(label)}</a>
</td></tr></table>
<p style="margin:0;font-size:13px;color:#5d6d63">Pokud tlačítko nefunguje, otevři ${escapeHtml(settingsUrl)}</p>
</td></tr></table>`,
    );
    textLines.push(title, body, `${label}: ${settingsUrl}`, "");
  }

  const strava = `Přidej se do našeho klubu na Stravě: ${STRAVA_CLUB_NAME} (${STRAVA_CLUB_URL}).`;
  htmlBlocks.push(
    p(
      `Přidej se do našeho klubu na Stravě: <a href="${escapeHtml(STRAVA_CLUB_URL)}" style="color:#e2531c;font-weight:bold">${escapeHtml(STRAVA_CLUB_NAME)}</a>.`,
    ),
  );
  htmlBlocks.push(p(`Těšíme se na tebe!<br>${escapeHtml(SIGNATURE)}`));
  textLines.push(strava, "", "Těšíme se na tebe!", SIGNATURE, "");

  const unsub = input.unsubscribeUrl;
  const footerHtml = `<p style="margin:16px 0 0;padding-top:16px;border-top:1px solid #e3e9e2;font-size:13px;line-height:1.55;color:#5d6d63">
Tento e-mail ti posíláme, protože jsi na startovní listině MCVV nebo máš na <a href="${escapeHtml(site)}" style="color:#5d6d63">mcvv.org</a> přihlášeného běžce.<br>
Nechceš už e-maily z mcvv.org? <a href="${escapeHtml(unsub)}" style="color:#e2531c">Odhlásit e-maily jedním kliknutím</a>.<br>
Nastavení účtu a souhlas s e-maily spravuješ v sekci <a href="${escapeHtml(settingsUrl)}" style="color:#e2531c">Můj účet</a>.
</p>`;
  htmlBlocks.push(footerHtml);
  textLines.push(
    "--",
    "Tento e-mail ti posíláme, protože jsi na startovní listině MCVV nebo máš na mcvv.org přihlášeného běžce.",
    `Nechceš už e-maily z mcvv.org? Odhlásit e-maily jedním kliknutím: ${unsub}`,
    `Nastavení účtu a souhlas s e-maily: ${settingsUrl}`,
  );

  const subjectBase = draft.yourStart
    ? `Tvůj start na MCVV ${year}`
    : `Startovní listina MCVV ${year}`;
  const subject = input.preview ? `[náhled] ${subjectBase}` : subjectBase;
  const footer = "Tento e-mail ti posíláme, protože jsi na startovní listině MCVV nebo máš na";
  return {
    subject,
    ...renderBrandedEmail({
      subject,
      site,
      locale,
      htmlBlocks,
      text: textLines.join("\n"),
      footer,
      footerSuffix: "přihlášeného běžce.",
      informal: true,
    }),
  };
}

export const FORBIDDEN_STARTLIST_PHRASE = /startovn[íi] l[íi]stek/i;
