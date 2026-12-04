/**
 * Okamžitý e-mail s předběžným cílovým časem pro spárovaného běžce (čistá logika).
 *
 * Fronta má sloupec `notBefore` (mcvv_mail_queue.not_before): drain vezme jen řádky
 * s `notBefore <= now`. Při zařazení se nastaví na teď + 2 minuty, aby měl rozhodčí
 * v cíli čas opravit překlep čísla, než e-mail odejde.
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
import { isShadowYear } from "@/lib/testmode/config-core";
import { formatRaceTime } from "@/lib/utils";

export const FINISH_MAIL_KIND: MailKind = "other";
export const FINISH_MAIL_DELAY_MS = 2 * 60 * 1000;
export const FINISH_MAIL_BLOCKED = "test_year" as const;

export type FinishMailBlockReason = typeof FINISH_MAIL_BLOCKED;

export type FinishMailAccount = {
  email: string | null;
  emailVerified: Date | string | boolean | null;
  runnerId: string | null;
};

export type FinishSplit = {
  code: string;
  label: string;
  time: number;
};

export type PersonalBestComparison =
  | { kind: "debut" }
  | { kind: "new_pb"; previous: number }
  | { kind: "tied"; previous: number }
  | { kind: "slower"; previous: number; delta: number };

export type FinishMailQueueStatus = "pending" | "sending" | "sent" | "failed";

export type FinishMailDecision =
  | { action: "skip"; reason: "test_year" | "unlinked" | "unverified" | "opt_out" | "invalid_time" }
  | { action: "enqueue"; delayMs: number }
  | { action: "update_pending"; delayMs: number }
  | { action: "cancel_pending" }
  | { action: "keep_sent" };

export function finishMailBlockReason(year: number): FinishMailBlockReason | null {
  return isShadowYear(year) ? FINISH_MAIL_BLOCKED : null;
}

/** Testovací ročník i aktivní testovací režim natvrdo blokují zařazení i odeslání. */
export function finishMailDispatchBlocked(year: number, testContextActive: boolean): boolean {
  return finishMailBlockReason(year) != null || testContextActive;
}

export function finishDedupeKey(year: number, runnerId: string): string {
  return `finish:${year}:${runnerId}`;
}

/** Klíč zkušebního e-mailu adminovi: vždy unikátní (nonce), nikdy se nekryje s ostrým `finish:`. */
export function finishPreviewDedupeKey(
  year: number,
  adminEmail: string,
  nonce: string,
): string | null {
  const normalized = normalizeEmail(adminEmail);
  if (!normalized) return null;
  const digest = createHash("sha256").update(`${normalized}:${nonce}`).digest("hex").slice(0, 40);
  return `finish-preview:${year}:${digest}`;
}

export type FinishPreviewScenario = "new_pb" | "debut" | "tied" | "slower";

export const FINISH_PREVIEW_SCENARIOS: readonly {
  value: FinishPreviewScenario;
  label: string;
}[] = [
  { value: "new_pb", label: "Nový osobní rekord (s mezičasy)" },
  { value: "debut", label: "Premiéra na MCVV (bez PB)" },
  { value: "slower", label: "Pomalejší než PB" },
  { value: "tied", label: "Vyrovnaný PB" },
];

export function isFinishPreviewScenario(value: string): value is FinishPreviewScenario {
  return FINISH_PREVIEW_SCENARIOS.some((row) => row.value === value);
}

/**
 * Zkušební e-mail po doběhu s ukázkovými (fiktivními) daty. Nečte žádná skutečná data
 * a jde jen adminovi, takže ho smí poslat i za běžícího testovacího režimu. Jediná pojistka
 * je aktivní testovací kontext (v něm se pošta nezařazuje, viz `mailBlockedInTest`).
 */
export function finishPreviewBlockReason(testContextActive: boolean): "test_mode" | null {
  return testContextActive ? "test_mode" : null;
}

const SAMPLE_FINISH_SPLITS: readonly FinishSplit[] = [
  { code: "1", label: "1,3 km", time: 312 },
  { code: "3", label: "2,7 km", time: 640 },
];

/** Ukázkový běžec pro zkušební e-mail; `runnerId` je záměrně neexistující. */
export function sampleFinishMailInput(
  scenario: FinishPreviewScenario,
): Pick<FinishMailRenderInput, "runnerName" | "runnerId" | "time" | "splits" | "comparison"> {
  const base = {
    runnerName: "Jana Ukázková",
    runnerId: "ukazka",
    time: 910,
  } as const;
  switch (scenario) {
    case "debut":
      return { ...base, splits: SAMPLE_FINISH_SPLITS, comparison: comparePersonalBest(910, null) };
    case "tied":
      return { ...base, splits: SAMPLE_FINISH_SPLITS, comparison: comparePersonalBest(910, 910) };
    case "slower":
      return { ...base, splits: SAMPLE_FINISH_SPLITS, comparison: comparePersonalBest(910, 880) };
    default:
      return { ...base, splits: SAMPLE_FINISH_SPLITS, comparison: comparePersonalBest(910, 935) };
  }
}

export function isVerifiedEmail(value: FinishMailAccount["emailVerified"]): boolean {
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  if (typeof value === "string") return value.trim().length > 0;
  return value === true;
}

export function isValidFinishTime(time: number | null | undefined): time is number {
  return time != null && Number.isInteger(time) && time > 0;
}

export function comparePersonalBest(
  currentTime: number,
  previousBest: number | null,
): PersonalBestComparison {
  if (previousBest == null) return { kind: "debut" };
  if (currentTime < previousBest) return { kind: "new_pb", previous: previousBest };
  if (currentTime === previousBest) return { kind: "tied", previous: previousBest };
  return { kind: "slower", previous: previousBest, delta: currentTime - previousBest };
}

export function decideFinishMail(input: {
  year: number;
  change: "upsert" | "remove";
  time: number | null;
  account: FinishMailAccount | null;
  optedOut: boolean;
  existing: { status: FinishMailQueueStatus } | null;
}): FinishMailDecision {
  if (finishMailBlockReason(input.year)) return { action: "skip", reason: "test_year" };
  if (input.change === "remove" || !isValidFinishTime(input.time)) {
    return input.existing?.status === "pending"
      ? { action: "cancel_pending" }
      : { action: "skip", reason: "invalid_time" };
  }
  const email = normalizeEmail(input.account?.email);
  if (!email || !input.account?.runnerId) return { action: "skip", reason: "unlinked" };
  if (!isVerifiedEmail(input.account.emailVerified))
    return { action: "skip", reason: "unverified" };
  if (input.optedOut) return { action: "skip", reason: "opt_out" };
  if (input.existing) {
    if (input.existing.status === "pending") {
      return { action: "update_pending", delayMs: FINISH_MAIL_DELAY_MS };
    }
    return { action: "keep_sent" };
  }
  return { action: "enqueue", delayMs: FINISH_MAIL_DELAY_MS };
}

export function accountSettingsUrl(site: string, locale = "cs"): string {
  return `${site.replace(/\/$/, "")}/${locale}/ucet`;
}

export function onlineResultsUrl(site: string, locale = "cs"): string {
  return `${site.replace(/\/$/, "")}/${locale}/vysledky/online`;
}

export function runnerProfileUrl(site: string, locale: string, runnerId: string): string {
  return `${site.replace(/\/$/, "")}/${locale}/bezec/${encodeURIComponent(runnerId)}`;
}

function pbCopy(comparison: PersonalBestComparison, currentTime: number): string {
  const current = formatRaceTime(currentTime);
  if (comparison.kind === "debut") {
    return `To byla tvoje premiéra na MCVV – gratulujeme k doběhu! Tvůj předběžný čas je ${current}.`;
  }
  if (comparison.kind === "new_pb") {
    return `Gratulujeme k novému osobnímu rekordu! Dosavadní PB byl ${formatRaceTime(comparison.previous)}, teď máš předběžně ${current}.`;
  }
  if (comparison.kind === "tied") {
    return `Vyrovnal jsi svůj osobní rekord ${formatRaceTime(comparison.previous)}. Skvělý doběh!`;
  }
  return `Tvůj dosavadní osobní rekord je ${formatRaceTime(comparison.previous)}. Dnešní předběžný čas je o ${formatRaceTime(comparison.delta)} pomalejší.`;
}

export type FinishMailRenderInput = {
  year: number;
  runnerName: string;
  runnerId: string;
  time: number;
  splits: readonly FinishSplit[];
  comparison: PersonalBestComparison;
  site: string;
  unsubscribeUrl: string;
  locale?: string;
  /** Zkušební e-mail adminovi: v předmětu „[náhled]“ a nahoře v těle upozornění. */
  preview?: boolean;
  /** Text upozornění nahoře (výchozí: náhled s ukázkovými daty). */
  previewNote?: string;
};

export const FINISH_PREVIEW_NOTE =
  "Toto je náhled e-mailu po doběhu s ukázkovými (fiktivními) daty. Ostrý e-mail dostane běžec hned po spárování v cíli.";

export function renderFinishMail(input: FinishMailRenderInput): {
  subject: string;
  html: string;
  text: string;
} {
  const locale = input.locale ?? "cs";
  const site = input.site.replace(/\/$/, "");
  const settingsUrl = accountSettingsUrl(site, locale);
  const resultsUrl = onlineResultsUrl(site, locale);
  const profileUrl = runnerProfileUrl(site, locale, input.runnerId);
  const clock = formatRaceTime(input.time);
  const subjectBase = `Tvůj předběžný čas na MCVV ${input.year}`;
  const subject = input.preview ? `[náhled] ${subjectBase}` : subjectBase;
  const greeting = `Dobrý den, ${input.runnerName},`;
  const intro = `v cíli MCVV ${input.year} máš předběžný (neoficiální) čas ${clock}. Oficiální výsledky se zveřejní později.`;
  const pb = pbCopy(input.comparison, input.time);
  const p = (value: string) => `<p style="margin:0 0 16px">${value}</p>`;

  const htmlBlocks: string[] = [];
  const textLines: string[] = [];
  if (input.preview) {
    const note = input.previewNote ?? FINISH_PREVIEW_NOTE;
    htmlBlocks.push(
      `<p style="margin:0 0 16px;padding:10px 12px;background:#f7f9f6;font-size:13px;color:#5d6d63">${escapeHtml(note)}</p>`,
    );
    textLines.push(note, "");
  }
  htmlBlocks.push(
    p(escapeHtml(greeting)),
    p(escapeHtml(intro)),
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:#fff6f2;border-left:4px solid #e2531c"><tr><td style="padding:16px 18px">
<h2 style="margin:0 0 4px;font-size:18px;color:#0f2a1c">Předběžný čas z cíle</h2>
<p style="margin:0;font-size:28px;line-height:1.2;font-weight:bold;color:#0f2a1c">${escapeHtml(clock)}</p>
<p style="margin:8px 0 0;font-size:13px;color:#5d6d63">Neoficiální čas z párování v cíli, ještě se může změnit.</p>
</td></tr></table>`,
  );
  textLines.push(greeting, "", intro, "", `Předběžný čas z cíle: ${clock}`, "");

  if (input.splits.length > 0) {
    const th =
      'style="text-align:left;padding:6px 8px;border-bottom:2px solid #e2531c;font-size:13px;color:#5d6d63"';
    const td = 'style="padding:6px 8px;border-bottom:1px solid #e3e9e2;font-size:14px"';
    const rows = input.splits
      .map(
        (split) =>
          `<tr><td ${td}>${escapeHtml(split.label)}</td><td ${td}>${escapeHtml(formatRaceTime(split.time))}</td></tr>`,
      )
      .join("");
    htmlBlocks.push(`<h2 style="margin:8px 0 8px;font-size:17px;color:#0f2a1c">Mezičasy</h2>`);
    htmlBlocks.push(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 16px"><tr><th ${th}>Stanoviště</th><th ${th}>Čas</th></tr>${rows}</table>`,
    );
    textLines.push("Mezičasy:");
    for (const split of input.splits) {
      textLines.push(`- ${split.label}: ${formatRaceTime(split.time)}`);
    }
    textLines.push("");
  }

  htmlBlocks.push(p(escapeHtml(pb)));
  textLines.push(pb, "");
  htmlBlocks.push(
    p(`${link("Online výsledky", resultsUrl)} · ${link("Tvůj profil běžce", profileUrl)}`),
  );
  textLines.push(`Online výsledky: ${resultsUrl}`, `Profil běžce: ${profileUrl}`, "");

  const strava = `Přidej se do našeho klubu na Stravě: ${ORGANIZER_STRAVA_CLUB_NAME} (${ORGANIZER_STRAVA_URL}).`;
  htmlBlocks.push(
    p(
      `Přidej se do našeho klubu na Stravě: <a href="${escapeHtml(ORGANIZER_STRAVA_URL)}" style="color:#e2531c;font-weight:bold">${escapeHtml(ORGANIZER_STRAVA_CLUB_NAME)}</a>.`,
    ),
  );
  htmlBlocks.push(p(`Těšíme se na další start!<br>${escapeHtml(SIGNATURE)}`));
  textLines.push(strava, "", "Těšíme se na další start!", SIGNATURE, "");

  const footerHtml = `Tento e-mail jste dostali, protože máte na mcvv.org účet propojený s kartou běžce a v cíli MCVV byl zapsán váš předběžný čas.<br>
Nechcete už e-maily z mcvv.org? <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#e2531c">Odhlásit e-maily jedním kliknutím</a>.<br>
Nastavení účtu a souhlas s e-maily spravujete v sekci <a href="${escapeHtml(settingsUrl)}" style="color:#e2531c">Můj účet</a>.`;
  const footerText = [
    "Tento e-mail jste dostali, protože máte na mcvv.org účet propojený s kartou běžce a v cíli MCVV byl zapsán váš předběžný čas.",
    `Nechcete už e-maily z mcvv.org? Odhlásit e-maily jedním kliknutím: ${input.unsubscribeUrl}`,
    `Nastavení účtu a souhlas s e-maily: ${settingsUrl}`,
  ].join("\n");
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
