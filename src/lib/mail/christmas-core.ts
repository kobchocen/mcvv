/**
 * Vánoční e-mail běžcům ročníku (čistá logika bez DB a sítě).
 *
 * Příjemci podle sdíleného pravidla (finisher-recipients-core): běžci v cíli se spárovaným
 * ověřeným účtem, na adresu účtu, jeden e-mail = jeden běžec. Text je z návrhu MCVV media
 * (/workspace/socmed/2026-12-24-vanoce-feature-drop/email/), drží se v CHRISTMAS_COPY. Čísla ročníku
 * a historie se počítají z DB stejnou logikou jako Ročník v číslech a Historické výsledky.
 */
import { escapeHtml } from "@/lib/mail/layout";
import type { MailAttachmentRef } from "@/lib/mail/attachments-core";
import type { MailKind } from "@/lib/mail/queue-core";
import type { YearNumbers } from "@/lib/stats/year-in-numbers";
import { formatRaceTime } from "@/lib/utils";

export const CHRISTMAS_MAIL_KIND: MailKind = "other";
export const CHRISTMAS_DEDUPE_PREFIX = "xmas";
export const CHRISTMAS_LOGO_ASSET = "images/mail/logo-bile.png";

/** Texty z podkladů MCVV media. Čísla ročníku se NEDRŽÍ tady, počítají se z DB (ChristmasNumbers). */
export const CHRISTMAS_COPY = {
  subject: "Veselé Vánoce a dárky z Velké Verandy 🎄",
  preheader:
    "Souboj dvou běžců, Ročník v číslech, Historické výsledky a fotky podle klubu a kategorie. Uvidíme se 5. 12. 2027!",
  kicker: "Vánoce 2026 · dárky z Velké Verandy",
  nextEdition: { edition: 35, date: "5. 12. 2027", place: "Velká Veranda, Choceň" },
} as const;

/** Čísla do e-mailu: výsledek logiky Ročníku v číslech a Historických výsledků (viz christmas.ts). */
export type ChristmasNumbers = {
  year: number;
  edition: number;
  /** Výsledky v cíli ročníku (Ročník v číslech, Účast). */
  results: number;
  newcomers: number;
  averageSeconds: number;
  previousYear: number | null;
  previousAverageSeconds: number | null;
  /** Historické výsledky: všechny výsledky, běžci a ročníky v datech. */
  historyResults: number;
  historyRunners: number;
  historyEditions: number;
  yearMin: number;
  yearMax: number;
};

const NBSP = "\u00a0";

export function formatCount(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

function plural(count: number, one: string, few: string, many: string): string {
  if (count === 1) return one;
  if (count >= 2 && count <= 4) return few;
  return many;
}

/** Spočítá čísla z hotových statistik (YearNumbers ročníku) a řádků Historických výsledků. */
export function computeChristmasNumbers(
  year: YearNumbers,
  history: readonly { runnerId: string; year: number }[],
): ChristmasNumbers {
  const runners = new Set<string>();
  const editions = new Set<number>();
  for (const row of history) {
    runners.add(row.runnerId);
    editions.add(row.year);
  }
  const years = [...editions];
  return {
    year: year.year,
    edition: year.edition,
    results: year.participants.total,
    newcomers: year.newcomers.total,
    averageSeconds: year.averageTime.all,
    previousYear: year.previousYear,
    previousAverageSeconds: year.averageTime.previous,
    historyResults: history.length,
    historyRunners: runners.size,
    historyEditions: editions.size,
    yearMin: years.length ? Math.min(...years) : year.year,
    yearMax: years.length ? Math.max(...years) : year.year,
  };
}

export function yearInNumbersText(n: ChristmasNumbers): string {
  const average = formatRaceTime(n.averageSeconds);
  let diff = "";
  if (n.previousAverageSeconds !== null && n.previousYear !== null) {
    const delta = n.averageSeconds - n.previousAverageSeconds;
    diff =
      delta === 0
        ? ", stejný jako v roce " + n.previousYear
        : ", o " +
          formatCount(Math.abs(delta)) +
          NBSP +
          "s " +
          (delta < 0 ? "rychleji" : "pomaleji") +
          " než v roce " +
          n.previousYear;
  }
  return (
    "U každého ročníku v archivu výsledků najdeš jeho shrnutí. " +
    n.edition +
    ". ročník měl " +
    formatCount(n.results) +
    NBSP +
    plural(n.results, "výsledek", "výsledky", "výsledků") +
    " a " +
    formatCount(n.newcomers) +
    NBSP +
    plural(n.newcomers, "nováčka", "nováčky", "nováčků") +
    ", průměrný čas byl " +
    average +
    diff +
    "."
  );
}

export function historyText(n: ChristmasNumbers): string {
  return (
    formatCount(n.historyResults) +
    NBSP +
    plural(n.historyResults, "výsledek", "výsledky", "výsledků") +
    " z " +
    n.historyEditions +
    NBSP +
    plural(n.historyEditions, "ročníku", "ročníků", "ročníků") +
    " (" +
    n.yearMin +
    "–" +
    n.yearMax +
    ") a " +
    formatCount(n.historyRunners) +
    NBSP +
    plural(n.historyRunners, "běžec", "běžci", "běžců") +
    " na jedné stránce. Filtruj podle ročníku a věku, hledej běžce nebo klub."
  );
}

export type ChristmasRival = {
  id: string;
  name: string;
  common: number;
  wins: number;
  losses: number;
};

export type ChristmasMailData = {
  runnerId: string;
  /** Nejčastější soupeř (1. položka „Nejčastější soupeři“); null = nováček bez soupeře. */
  rival: ChristmasRival | null;
  /** Počet fotek běžce v galerii ze všech ročníků (Pavel 13. 12. 2026). */
  photoCount: number;
};

export function photoWord(count: number): string {
  if (count === 1) return "fotka";
  if (count >= 2 && count <= 4) return "fotky";
  return "fotek";
}

function commonYearsText(count: number): string {
  if (count === 1) return "1 společný ročník";
  if (count >= 2 && count <= 4) return `${count} společné ročníky`;
  return `${count} společných ročníků`;
}

export function photoSentence(count: number): string | null {
  if (count <= 0) return null;
  if (count === 1) return "V galerii je 1 fotka, na které jsi.";
  if (count <= 4) return `V galerii jsou ${count} fotky, na kterých jsi.`;
  return `V galerii je ${count} fotek, na kterých jsi.`;
}

export function christmasAttachmentRefs(): MailAttachmentRef[] {
  return [
    {
      type: "asset",
      path: CHRISTMAS_LOGO_ASSET,
      filename: "mcvv-logo.png",
      cid: "mcvv-logo",
      inline: true,
    },
  ];
}

export type ChristmasRenderInput = {
  year: number;
  data: ChristmasMailData;
  numbers: ChristmasNumbers;
  site: string;
  unsubscribeUrl: string;
  locale?: string;
  preview?: boolean;
  previewFor?: string;
};

const FONT = "font-family:Arial,Helvetica,sans-serif;";
const P = "margin:0 0 16px;font-size:17px;line-height:1.55;";
const P16 = "margin:0 0 10px;font-size:16px;line-height:1.55;";
const LINK = "color:#c64100;font-weight:bold;";
const KICK =
  "margin:0 0 6px;font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#fb5d1e;font-weight:bold;";
const H2 = "margin:0 0 10px;font-size:24px;line-height:1.2;color:#07210e;";

function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="background:#fb5d1e;border-radius:30px;"><a href="${escapeHtml(href)}" style="display:inline-block;padding:13px 28px;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;">${escapeHtml(label)}</a></td></tr></table>`;
}

function gift(kicker: string, title: string, body: string): string {
  return `<tr><td style="padding:14px 36px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f6f3ee;border-radius:14px;"><tr><td style="padding:22px 24px;"><p style="${KICK}">${kicker}</p><h2 style="${H2}">${title}</h2>${body}</td></tr></table></td></tr>`;
}

export function renderChristmasMail(input: ChristmasRenderInput) {
  const locale = input.locale ?? "cs";
  const site = input.site.replace(/\/$/, "");
  const { data, year } = input;
  const edition = year - 1992;
  const c = CHRISTMAS_COPY;
  const yearText = yearInNumbersText(input.numbers);
  const historyBlock = historyText(input.numbers);
  const profileUrl = `${site}/${locale}/bezec/${encodeURIComponent(data.runnerId)}`;
  const resultsUrl = `${site}/${locale}/results?year=${year}`;
  const historyUrl = `${site}/${locale}/statistiky/historie`;
  const galleryUrl = `${site}/${locale}/fotogalerie?year=${year}`;
  const subject = input.preview ? `[TEST] ${c.subject}` : c.subject;
  const text: string[] = [];
  let previewRow = "";
  if (input.preview) {
    const note = `Toto je testovací e-mail${input.previewFor ? ` pro ${input.previewFor}` : ""}. Ostrá rozesílka vypadá stejně.`;
    previewRow = `<tr><td style="background:#fff4c2;padding:10px 36px;${FONT}font-size:13px;color:#5b4a00;">${escapeHtml(note)}</td></tr>`;
    text.push(note, "");
  }

  const intro = `přejeme ti klidné a veselé Vánoce! Díky za tvůj letošní start na ${edition}. ročníku Malé ceny Velké Verandy. Pod stromeček ti posíláme dárky: novinky na webu závodu, se kterými si můžeš projít svoje výsledky, soupeře i fotky.`;
  const rows: string[] = [];
  rows.push(
    `<tr><td style="padding:36px 36px 8px;"><p style="margin:0 0 10px;font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#fb5d1e;font-weight:bold;">${escapeHtml(c.kicker)}</p><h1 style="margin:0 0 20px;font-size:34px;line-height:1.15;color:#07210e;">Veselé Vánoce!</h1><p style="${P}">Ahoj,</p><p style="${P}">${escapeHtml(intro)}</p></td></tr>`,
  );
  text.push("Ahoj,", "", intro, "");

  // Dárek 1: Souboj
  const duelIntro =
    "Porovnej se s kýmkoli, kdo někdy běžel na Verandě. Uvidíš skóre ve společných ročnících, série výher, graf časů rok po roku a srovnání ve stejném věku. Na svém profilu najdeš tlačítko Souboj a seznam nejčastějších soupeřů.";
  let duelBody = `<p style="margin:0 0 12px;font-size:16px;line-height:1.55;">${escapeHtml(duelIntro)}</p>`;
  text.push("🎁 DÁREK 1 · SOUBOJ DVOU BĚŽCŮ", duelIntro, "");
  if (data.rival) {
    const r = data.rival;
    const duelUrl = `${profileUrl}/souboj/${encodeURIComponent(r.id)}`;
    const line = `(${commonYearsText(r.common)}, skóre ${r.wins} : ${r.losses}). Koukneme se na váš souboj?`;
    duelBody +=
      `<p style="margin:0 0 16px;font-size:16px;line-height:1.55;">Tvůj nejčastější soupeř: <b>${escapeHtml(r.name)}</b> ${escapeHtml(line)}</p>` +
      button(duelUrl, "Otevřít souboj");
    text.push(`Tvůj nejčastější soupeř: ${r.name} ${line}`, `Otevřít souboj: ${duelUrl}`, "");
  } else {
    duelBody += button(profileUrl, "Vybrat soupeře na mém profilu");
    text.push(`Vybrat soupeře na mém profilu: ${profileUrl}`, "");
  }
  rows.push(gift("🎁 Dárek 1 · hlavní novinka", "Souboj dvou běžců", duelBody));

  rows.push(
    gift(
      "🎁 Dárek 2",
      "Ročník v číslech",
      `<p style="${P16}">${escapeHtml(yearText)}</p><p style="margin:0;font-size:16px;"><a href="${escapeHtml(resultsUrl)}" style="${LINK}">Archiv výsledků ${year} →</a></p>`,
    ),
  );
  text.push("🎁 DÁREK 2 · ROČNÍK V ČÍSLECH", yearText, resultsUrl, "");

  rows.push(
    gift(
      "🎁 Dárek 3",
      "Historické výsledky",
      `<p style="${P16}">${escapeHtml(historyBlock)}</p><p style="margin:0;font-size:16px;"><a href="${escapeHtml(historyUrl)}" style="${LINK}">Historické výsledky →</a></p>`,
    ),
  );
  text.push("🎁 DÁREK 3 · HISTORICKÉ VÝSLEDKY", historyBlock, historyUrl, "");

  const photosIntro =
    "V galerii si teď vyfiltruješ fotky svého klubu nebo kategorie a fotky klubu najdeš i na jeho profilu. Svoje fotky máš jako dřív ve svém profilu běžce.";
  const sentence = photoSentence(data.photoCount);
  rows.push(
    gift(
      "🎁 Dárek 4",
      "Fotky podle klubu a kategorie",
      `<p style="${P16}">${escapeHtml(photosIntro)}</p>${sentence ? `<p style="${P16}">${escapeHtml(sentence)}</p>` : ""}<p style="margin:0;font-size:16px;"><a href="${escapeHtml(profileUrl)}" style="${LINK}">Můj profil běžce →</a> &nbsp;·&nbsp; <a href="${escapeHtml(galleryUrl)}" style="${LINK}">Fotogalerie ${year} →</a></p>`,
    ),
  );
  text.push("🎁 DÁREK 4 · FOTKY PODLE KLUBU A KATEGORIE", photosIntro);
  if (sentence) text.push(sentence);
  text.push(`Můj profil běžce: ${profileUrl}`, `Fotogalerie ${year}: ${galleryUrl}`, "");

  const next = c.nextEdition;
  rows.push(
    `<tr><td style="padding:28px 36px 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#07210e;border-radius:14px;"><tr><td align="center" style="padding:26px 20px;${FONT}"><p style="margin:0 0 6px;font-size:26px;font-weight:bold;color:#ffffff;">Uvidíme se na ${next.edition}. ročníku!</p><p style="margin:0 0 16px;font-size:17px;line-height:1.5;color:#eef4ee;">Neděle ${escapeHtml(next.date)}<br>${escapeHtml(next.place)}</p><a href="${escapeHtml(site)}/" style="display:inline-block;padding:12px 28px;border-radius:28px;background:#fb5d1e;color:#ffffff;font-size:16px;font-weight:bold;text-decoration:none;">Přejít na web závodu</a></td></tr></table></td></tr>`,
  );
  text.push(
    `UVIDÍME SE NA ${next.edition}. ROČNÍKU!`,
    `Neděle ${next.date}`,
    next.place,
    `${site}/`,
    "",
  );

  rows.push(
    `<tr><td align="center" style="padding:0 36px 26px;"><p style="margin:0 0 12px;font-size:15px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#07210e;">Čtyři kopce. Čtyři seběhy. Žádné výmluvy.</p><p style="margin:0 0 14px;font-size:15px;line-height:1.5;color:#07210e;">Sportu zdar a lesu zvlášť!<br>Tým pořadatelů z K.O.B. Choceň<br><a href="${escapeHtml(site)}/" style="color:#07210e;">Web Malé ceny Velké Verandy</a></p><p style="margin:0;font-size:12px;line-height:1.5;color:#5d6f60;">Tento e-mail ti přišel, protože ses zúčastnil/a ${edition}. ročníku Malé ceny Velké Verandy. Pokud už od nás nechceš dostávat e-maily, <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#5d6f60;">odhlas se jedním kliknutím</a>.</p></td></tr>`,
  );
  text.push(
    "Čtyři kopce. Čtyři seběhy. Žádné výmluvy.",
    "",
    "Sportu zdar a lesu zvlášť!",
    "Tým pořadatelů z K.O.B. Choceň",
    "",
    "--",
    `Tento e-mail ti přišel, protože ses zúčastnil/a ${edition}. ročníku Malé ceny Velké Verandy.`,
    `Odhlásit e-maily jedním kliknutím: ${input.unsubscribeUrl}`,
    "",
  );

  const header = `<tr><td align="center" style="background:#07210e;padding:28px 24px 24px;"><img src="cid:mcvv-logo" alt="MCVV – Malá cena Velké Verandy" width="180" style="display:block;width:180px;height:auto;border:0;"></td></tr>`;
  const html = `<!DOCTYPE html>
<html lang="${escapeHtml(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f6f3ee;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(c.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f6f3ee;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;${FONT}color:#07210e;">
${previewRow}${header}
${rows.join("\n")}
</table></td></tr></table></body></html>`;
  return { subject, html, text: text.join("\n") + "\n", attachments: christmasAttachmentRefs() };
}
