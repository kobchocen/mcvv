/**
 * Sestavení příjemců a obsahu oficiálního výsledkového e-mailu (čistá logika bez DB).
 * Pořadí mužů a žen je vždy oddělené.
 */
import { createHash } from "node:crypto";

import { SIGNATURE } from "@/lib/entries/confirm-mail-render";
import {
  escapeHtml,
  ORGANIZER_STRAVA_CLUB_NAME,
  ORGANIZER_STRAVA_URL,
  renderBrandedEmail,
} from "@/lib/mail/layout";
import type { MailKind } from "@/lib/mail/queue-core";
import { normalizeEmail } from "@/lib/newsletter/core";
import {
  comparePersonalBest,
  sexRankLabel,
  type PersonalBestComparison,
  type ResultRanks,
} from "@/lib/runner/ranks";
import { isShadowYear } from "@/lib/testmode/config-core";
import { formatRaceTime } from "@/lib/utils";

export const RESULTS_MAIL_KIND: MailKind = "other";
export const RESULTS_MAIL_BLOCKED = "test_year" as const;

export type ResultsMailBlockReason = typeof RESULTS_MAIL_BLOCKED;

export type ResultsSplit = { code: string; label: string; time: number };

export type ResultsMailRunner = {
  runnerId: string;
  name: string;
  categoryName: string;
  time: number;
  ranks: ResultRanks;
  splits: readonly ResultsSplit[];
  previousBest: number | null;
};

export type ResultsMailRegistration = {
  email: string | null;
  name: string | null;
  runnerIds: readonly string[];
};

export type ResultsMailAccount = {
  email: string | null;
  emailVerified: Date | string | boolean | null;
  runnerId: string | null;
};

export type ResultsMailDraft = {
  email: string;
  source: "entrant" | "linked";
  yourResult: ResultsMailRunner | null;
  others: ResultsMailRunner[];
  showPairingCta: boolean;
  registrationName: string | null;
};

export type ResultsMailTotals = {
  toSend: number;
  entrants: number;
  linked: number;
  skippedOptOut: number;
  skippedAlreadyQueued: number;
  skippedInvalidEmail: number;
};

export type ResultsMailPlan = {
  year: number;
  blocked: boolean;
  reason: ResultsMailBlockReason | null;
  toSend: ResultsMailDraft[];
  eligible: ResultsMailDraft[];
  totals: ResultsMailTotals;
};

export function resultsMailBlockReason(year: number): ResultsMailBlockReason | null {
  return isShadowYear(year) ? RESULTS_MAIL_BLOCKED : null;
}

export function resultsMailDispatchBlocked(year: number, testContextActive: boolean): boolean {
  return resultsMailBlockReason(year) != null || testContextActive;
}

export function resultsDedupeKey(year: number, email: string): string | null {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const digest = createHash("sha256").update(normalized).digest("hex").slice(0, 40);
  return `results:${year}:${digest}`;
}

export function resultsPreviewDedupeKey(
  year: number,
  adminEmail: string,
  nonce: string,
): string | null {
  const normalized = normalizeEmail(adminEmail);
  if (!normalized) return null;
  const digest = createHash("sha256").update(`${normalized}:${nonce}`).digest("hex").slice(0, 40);
  return `results-preview:${year}:${digest}`;
}

function asEmailSet(values: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const value of values) {
    const email = normalizeEmail(value);
    if (email) out.add(email);
  }
  return out;
}

function isVerified(value: ResultsMailAccount["emailVerified"]): boolean {
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  if (typeof value === "string") return value.trim().length > 0;
  return value === true;
}

function uniqueRunners(
  ids: Iterable<string>,
  byId: Map<string, ResultsMailRunner>,
): ResultsMailRunner[] {
  const seen = new Set<string>();
  const out: ResultsMailRunner[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const runner = byId.get(id);
    if (!runner) continue;
    seen.add(id);
    out.push(runner);
  }
  out.sort((a, b) => a.time - b.time || a.runnerId.localeCompare(b.runnerId));
  return out;
}

export function planResultsMails(input: {
  year: number;
  results: readonly ResultsMailRunner[];
  registrations: readonly ResultsMailRegistration[];
  accounts: readonly ResultsMailAccount[];
  optOutEmails: Iterable<string>;
  alreadyQueuedEmails: Iterable<string>;
}): ResultsMailPlan {
  const emptyTotals: ResultsMailTotals = {
    toSend: 0,
    entrants: 0,
    linked: 0,
    skippedOptOut: 0,
    skippedAlreadyQueued: 0,
    skippedInvalidEmail: 0,
  };
  if (resultsMailBlockReason(input.year)) {
    return {
      year: input.year,
      blocked: true,
      reason: RESULTS_MAIL_BLOCKED,
      toSend: [],
      eligible: [],
      totals: emptyTotals,
    };
  }

  const byId = new Map(input.results.map((row) => [row.runnerId, row]));
  const optOut = asEmailSet(input.optOutEmails);
  const alreadyQueued = asEmailSet(input.alreadyQueuedEmails);

  type Group = { email: string; name: string | null; runnerIds: string[] };
  const groups = new Map<string, Group>();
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

  const accountsByEmail = new Map<string, ResultsMailAccount>();
  for (const account of input.accounts) {
    const email = normalizeEmail(account.email);
    if (email) accountsByEmail.set(email, account);
  }

  const eligible: ResultsMailDraft[] = [];
  const covered = new Set<string>();
  let skippedOptOut = 0;

  for (const email of [...groups.keys()].sort()) {
    const group = groups.get(email)!;
    const runners = uniqueRunners(group.runnerIds, byId);
    if (runners.length === 0) continue;
    if (optOut.has(email)) {
      skippedOptOut += 1;
      continue;
    }
    const account = accountsByEmail.get(email);
    const linkedId = account?.runnerId ?? null;
    const yourResult = linkedId ? (runners.find((row) => row.runnerId === linkedId) ?? null) : null;
    const others = yourResult
      ? runners.filter((row) => row.runnerId !== yourResult.runnerId)
      : runners;
    eligible.push({
      email,
      source: "entrant",
      yourResult,
      others,
      showPairingCta: !linkedId,
      registrationName: group.name,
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
    const yourResult = byId.get(runnerId);
    if (!yourResult) continue;
    if (optOut.has(email)) {
      if (!covered.has(email)) skippedOptOut += 1;
      continue;
    }
    const existing = eligible.find((draft) => draft.email === email);
    if (existing) {
      if (!existing.yourResult) {
        existing.yourResult = yourResult;
        existing.others = existing.others.filter((row) => row.runnerId !== yourResult.runnerId);
      }
      existing.showPairingCta = false;
      continue;
    }
    eligible.push({
      email,
      source: "linked",
      yourResult,
      others: [],
      showPairingCta: false,
      registrationName: null,
    });
    covered.add(email);
  }

  const toSend: ResultsMailDraft[] = [];
  let skippedAlreadyQueued = 0;
  for (const draft of eligible) {
    if (alreadyQueued.has(draft.email)) {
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
      entrants: toSend.filter((draft) => draft.source === "entrant").length,
      linked: toSend.filter((draft) => draft.source === "linked").length,
      skippedOptOut,
      skippedAlreadyQueued,
      skippedInvalidEmail,
    },
  };
}

export type ResultsPreviewScenario = "entrant_paired" | "entrant_unlinked" | "linked";

export function pickResultsPreviewDraft(
  drafts: readonly ResultsMailDraft[],
  scenario: ResultsPreviewScenario | string,
): ResultsMailDraft | null {
  const wanted = (draft: ResultsMailDraft) => {
    if (scenario === "entrant_paired")
      return draft.source === "entrant" && draft.yourResult != null;
    if (scenario === "entrant_unlinked")
      return draft.source === "entrant" && draft.yourResult == null;
    if (scenario === "linked") return draft.source === "linked";
    return draft.email === normalizeEmail(scenario);
  };
  return drafts.find(wanted) ?? drafts[0] ?? null;
}

export const RESULTS_SAMPLE_EMAIL = "ukazka@example.invalid";

export const RESULTS_SAMPLE_PREVIEW_NOTE =
  "Toto je náhled výsledkového e-mailu s ukázkovými (fiktivními) daty, ne skutečné výsledky.";

export function isResultsPreviewScenario(value: string): value is ResultsPreviewScenario {
  return value === "entrant_paired" || value === "entrant_unlinked" || value === "linked";
}

/**
 * Zkušební výsledkový e-mail s ukázkovými daty smí odejít jen adminovi a jen mimo aktivní
 * testovací kontext. Zveřejnění výsledků ani testovací ročník se nekontrolují, protože se
 * nečtou žádná skutečná data (ostrá rozesílka zůstává blokovaná zvlášť).
 */
export function resultsSamplePreviewBlockReason(testContextActive: boolean): "test_mode" | null {
  return testContextActive ? "test_mode" : null;
}

const SAMPLE_JANA: ResultsMailRunner = {
  runnerId: "ukazka-jana",
  name: "Jana Ukázková",
  categoryName: "D35",
  time: 890,
  ranks: { sex: "F", sexRank: 2, sexCount: 8, categoryRank: 1, categoryCount: 3 },
  splits: [
    { code: "1", label: "M1", time: 312 },
    { code: "3", label: "M2", time: 640 },
  ],
  previousBest: 910,
};
const SAMPLE_PETR: ResultsMailRunner = {
  runnerId: "ukazka-petr",
  name: "Petr Ukázkový",
  categoryName: "H35",
  time: 900,
  ranks: { sex: "M", sexRank: 5, sexCount: 20, categoryRank: 2, categoryCount: 6 },
  splits: [],
  previousBest: 880,
};
const SAMPLE_EVA: ResultsMailRunner = {
  runnerId: "ukazka-eva",
  name: "Eva Ukázková",
  categoryName: "D21",
  time: 950,
  ranks: { sex: "F", sexRank: 3, sexCount: 8, categoryRank: 1, categoryCount: 2 },
  splits: [],
  previousBest: null,
};

/** Fiktivní příjemce pro zkušební e-mail; stejné tři varianty jako u skutečných dat. */
export function sampleResultsDraft(scenario: ResultsPreviewScenario): ResultsMailDraft {
  if (scenario === "linked") {
    return {
      email: RESULTS_SAMPLE_EMAIL,
      source: "linked",
      yourResult: SAMPLE_JANA,
      others: [],
      showPairingCta: false,
      registrationName: null,
    };
  }
  if (scenario === "entrant_unlinked") {
    return {
      email: RESULTS_SAMPLE_EMAIL,
      source: "entrant",
      yourResult: null,
      others: [SAMPLE_PETR, SAMPLE_EVA],
      showPairingCta: true,
      registrationName: "Jana Ukázková",
    };
  }
  return {
    email: RESULTS_SAMPLE_EMAIL,
    source: "entrant",
    yourResult: SAMPLE_JANA,
    others: [SAMPLE_PETR, SAMPLE_EVA],
    showPairingCta: false,
    registrationName: "Jana Ukázková",
  };
}

export function accountSettingsUrl(site: string, locale = "cs"): string {
  return `${site.replace(/\/$/, "")}/${locale}/ucet`;
}

export function officialResultsUrl(site: string, year: number, locale = "cs"): string {
  return `${site.replace(/\/$/, "")}/${locale}/results/${year}`;
}

export function runnerProfileUrl(site: string, locale: string, runnerId: string): string {
  return `${site.replace(/\/$/, "")}/${locale}/bezec/${encodeURIComponent(runnerId)}`;
}

function pbCopy(comparison: PersonalBestComparison, currentTime: number): string {
  const current = formatRaceTime(currentTime);
  if (comparison.kind === "debut") {
    return `To byla tvoje premiéra na MCVV – gratulujeme! Oficiální čas je ${current}.`;
  }
  if (comparison.kind === "new_pb") {
    return `Gratulujeme k novému osobnímu rekordu! Dosavadní PB byl ${formatRaceTime(comparison.previous)}, teď máš ${current}.`;
  }
  if (comparison.kind === "tied") {
    return `Vyrovnal jsi svůj osobní rekord ${formatRaceTime(comparison.previous)}.`;
  }
  return `Tvůj dosavadní osobní rekord je ${formatRaceTime(comparison.previous)}. Dnešní čas je o ${formatRaceTime(comparison.delta)} pomalejší.`;
}

function resultFacts(runner: ResultsMailRunner): string[] {
  const { ranks } = runner;
  return [
    `Oficiální čas: ${formatRaceTime(runner.time)}`,
    `Pořadí ${sexRankLabel(ranks.sex)}: ${ranks.sexRank}. z ${ranks.sexCount}`,
    `Pořadí v kategorii ${runner.categoryName}: ${ranks.categoryRank}. z ${ranks.categoryCount}`,
  ];
}

function resultHtml(runner: ResultsMailRunner, site: string, locale: string): string {
  const profile = escapeHtml(runnerProfileUrl(site, locale, runner.runnerId));
  const facts = resultFacts(runner)
    .map((line) => `<p style="margin:0 0 4px;font-size:15px;color:#0f2a1c">${escapeHtml(line)}</p>`)
    .join("");
  const splits =
    runner.splits.length > 0
      ? `<p style="margin:8px 0 0;font-size:14px;color:#5d6d63">${escapeHtml(
          runner.splits.map((split) => `${split.label}: ${formatRaceTime(split.time)}`).join(" · "),
        )}</p>`
      : "";
  const comparison = comparePersonalBest(runner.time, runner.previousBest);
  return `${facts}${splits}<p style="margin:10px 0 0;font-size:14px">${escapeHtml(pbCopy(comparison, runner.time))}</p>
<p style="margin:10px 0 0;font-size:14px"><a href="${profile}" style="color:#e2531c;font-weight:bold">Profil běžce</a></p>`;
}

function othersTable(runners: readonly ResultsMailRunner[], site: string, locale: string): string {
  const th =
    'style="text-align:left;padding:6px 8px;border-bottom:2px solid #e2531c;font-size:13px;color:#5d6d63"';
  const td = 'style="padding:6px 8px;border-bottom:1px solid #e3e9e2;font-size:14px"';
  const rows = runners
    .map((runner) => {
      const href = escapeHtml(runnerProfileUrl(site, locale, runner.runnerId));
      return `<tr>
<td ${td}><a href="${href}" style="color:#0f2a1c;font-weight:bold;text-decoration:none">${escapeHtml(runner.name)}</a></td>
<td ${td}>${escapeHtml(formatRaceTime(runner.time))}</td>
<td ${td}>${runner.ranks.sexRank}. ${escapeHtml(sexRankLabel(runner.ranks.sex))}</td>
<td ${td}>${runner.ranks.categoryRank}. ${escapeHtml(runner.categoryName)}</td>
</tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 16px">
<tr><th ${th}>Jméno</th><th ${th}>Čas</th><th ${th}>Pořadí</th><th ${th}>Kategorie</th></tr>
${rows}
</table>`;
}

export type ResultsMailRenderInput = {
  year: number;
  draft: ResultsMailDraft;
  site: string;
  unsubscribeUrl: string;
  locale?: string;
  preview?: boolean;
  previewFor?: string;
  /** Vlastní text upozornění nahoře v náhledu (např. ukázková data). */
  previewNote?: string;
};

export function renderResultsMail(input: ResultsMailRenderInput): {
  subject: string;
  html: string;
  text: string;
} {
  const locale = input.locale ?? "cs";
  const site = input.site.replace(/\/$/, "");
  const settingsUrl = accountSettingsUrl(site, locale);
  const resultsUrl = officialResultsUrl(site, input.year, locale);
  const { draft, year } = input;
  const greetingName = draft.registrationName?.trim() || null;
  const greeting = greetingName ? `Dobrý den, ${greetingName},` : "Dobrý den,";
  const intro = draft.yourResult
    ? `posíláme ti oficiální výsledky MCVV ${year} – tvůj výsledek a další podrobnosti.`
    : `posíláme ti oficiální výsledky běžců z tvé přihlášky na MCVV ${year}.`;
  const p = (value: string) => `<p style="margin:0 0 16px">${value}</p>`;
  const htmlBlocks: string[] = [];
  const textLines: string[] = [];

  if (input.preview) {
    const note =
      input.previewNote ??
      `Toto je náhled výsledkového e-mailu${input.previewFor ? ` pro ${input.previewFor}` : ""}.`;
    htmlBlocks.push(
      `<p style="margin:0 0 16px;padding:10px 12px;background:#f7f9f6;font-size:13px;color:#5d6d63">${escapeHtml(note)}</p>`,
    );
    textLines.push(note, "");
  }
  htmlBlocks.push(p(escapeHtml(greeting)), p(escapeHtml(intro)));
  textLines.push(greeting, "", intro, "");

  if (draft.yourResult) {
    const heading =
      draft.source === "linked" && draft.others.length === 0
        ? "Tvůj výsledek na MCVV"
        : "Tvůj výsledek";
    htmlBlocks.push(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:#fff6f2;border-left:4px solid #e2531c"><tr><td style="padding:16px 18px">
<h2 style="margin:0 0 4px;font-size:18px;color:#0f2a1c">${escapeHtml(heading)}</h2>
<p style="margin:0 0 10px;font-size:16px;font-weight:bold;color:#0f2a1c">${escapeHtml(draft.yourResult.name)}</p>
${resultHtml(draft.yourResult, site, locale)}
</td></tr></table>`,
    );
    textLines.push(
      heading,
      draft.yourResult.name,
      ...resultFacts(draft.yourResult),
      pbCopy(
        comparePersonalBest(draft.yourResult.time, draft.yourResult.previousBest),
        draft.yourResult.time,
      ),
      `Profil: ${runnerProfileUrl(site, locale, draft.yourResult.runnerId)}`,
      "",
    );
  }

  if (draft.others.length > 0) {
    const heading = draft.yourResult ? "Ostatní z tvé přihlášky" : "Výsledky běžců z tvé přihlášky";
    htmlBlocks.push(
      `<h2 style="margin:8px 0 8px;font-size:17px;color:#0f2a1c">${escapeHtml(heading)}</h2>`,
    );
    htmlBlocks.push(othersTable(draft.others, site, locale));
    textLines.push(heading, "");
    for (const runner of draft.others) {
      textLines.push(
        runner.name,
        ...resultFacts(runner),
        `Profil: ${runnerProfileUrl(site, locale, runner.runnerId)}`,
        "",
      );
    }
  }

  if (draft.showPairingCta) {
    const title = "Propoj účet s kartou běžce";
    const body =
      "Pokud ještě nemáš účet propojený s kartou běžce, udělej to ve svém účtu na mcvv.org. Pak ti budeme posílat osobní výsledek, čas po doběhu a odkaz na fotky.";
    htmlBlocks.push(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 20px;background:#f7f9f6"><tr><td style="padding:16px 18px">
<h2 style="margin:0 0 8px;font-size:17px;color:#0f2a1c">${escapeHtml(title)}</h2>
${p(escapeHtml(body))}
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#e2531c">
<a href="${escapeHtml(settingsUrl)}" style="display:inline-block;padding:12px 22px;color:#ffffff;text-decoration:none;font-weight:bold">Propojit účet</a>
</td></tr></table>
</td></tr></table>`,
    );
    textLines.push(title, body, `Propojit účet: ${settingsUrl}`, "");
  }

  htmlBlocks.push(
    p(
      `${link("Oficiální výsledky", resultsUrl)}. Přidej se do našeho klubu na Stravě: <a href="${escapeHtml(ORGANIZER_STRAVA_URL)}" style="color:#e2531c;font-weight:bold">${escapeHtml(ORGANIZER_STRAVA_CLUB_NAME)}</a>.`,
    ),
  );
  htmlBlocks.push(p(`Gratulujeme ke skvělému závodu!<br>${escapeHtml(SIGNATURE)}`));
  textLines.push(
    `Oficiální výsledky: ${resultsUrl}`,
    `Přidej se do našeho klubu na Stravě: ${ORGANIZER_STRAVA_CLUB_NAME} (${ORGANIZER_STRAVA_URL}).`,
    "",
    "Gratulujeme ke skvělému závodu!",
    SIGNATURE,
    "",
  );

  const footerHtml = `Tento e-mail jste dostali, protože jste na oficiálních výsledcích MCVV nebo jste přihlásili běžce na <a href="${escapeHtml(site)}" style="color:#5d6d63">mcvv.org</a>.<br>
Nechcete už e-maily z mcvv.org? <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#e2531c">Odhlásit e-maily jedním kliknutím</a>.<br>
Nastavení účtu a souhlas s e-maily spravujete v sekci <a href="${escapeHtml(settingsUrl)}" style="color:#e2531c">Můj účet</a>.`;
  const footerText = [
    "Tento e-mail jste dostali, protože jste na oficiálních výsledcích MCVV nebo jste přihlásili běžce na mcvv.org.",
    `Nechcete už e-maily z mcvv.org? Odhlásit e-maily jedním kliknutím: ${input.unsubscribeUrl}`,
    `Nastavení účtu a souhlas s e-maily: ${settingsUrl}`,
  ].join("\n");

  const subjectBase = draft.yourResult
    ? `Tvůj výsledek na MCVV ${year}`
    : `Oficiální výsledky MCVV ${year}`;
  const subject = input.preview ? `[náhled] ${subjectBase}` : subjectBase;
  return {
    subject,
    ...renderBrandedEmail({
      subject,
      site,
      locale,
      htmlBlocks,
      text: textLines.join("\n"),
      footerHtml,
      footerText,
    }),
  };
}

function link(label: string, url: string): string {
  return `<a href="${escapeHtml(url)}" style="color:#e2531c;font-weight:bold">${escapeHtml(label)}</a>`;
}
