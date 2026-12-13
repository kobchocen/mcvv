/**
 * Silvestrovský e-mail s osobní kartou MCVV Wrapped (čistá logika bez DB a sítě).
 *
 * Příjemci podle sdíleného pravidla (finisher-recipients-core). Text z návrhu MCVV media
 * (/workspace/socmed/2026-12-31-silvestr-wrapped/email/), patička s odhlášením jako u e-mailu
 * o fotkách. Karta je v těle (inline) i v příloze, odkaz vede na tajnou stránku /karta/<token>.
 */
import { escapeHtml } from "@/lib/mail/layout";
import type { MailAttachmentRef } from "@/lib/mail/attachments-core";
import type { MailKind } from "@/lib/mail/queue-core";
import { WRAPPED_VARIANTS, type WrappedVariant } from "@/lib/wrapped/core";

export const SILVESTR_MAIL_KIND: MailKind = "other";
export const SILVESTR_DEDUPE_PREFIX = "wrapped";
export const SILVESTR_LOGO_ASSET = "images/mail/logo-bile.png";
/**
 * Styl karty v e-mailu se losuje pro každého příjemce mezi A–D (Pavel 13. 12. 2026),
 * deterministicky z ID běžce a roku: test i ostrý e-mail mají stejný styl. Ostatní styly
 * si běžec vybere na svém odkazu.
 */
export function silvestrVariantFor(runnerId: string, year: number): WrappedVariant {
  // FNV-1a 32 bit nad "mcvv-wrapped:<rok>:<id>"
  let hash = 0x811c9dc5;
  const input = "mcvv-wrapped:" + year + ":" + runnerId;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return WRAPPED_VARIANTS[(hash >>> 0) % WRAPPED_VARIANTS.length]!;
}

export const SILVESTR_COPY = {
  subject: "Šťastný nový rok 2027 a tvoje MCVV Wrapped 🎆",
  preheader: "Tvoje osobní karta z 34. ročníku je tady.",
  kicker: "Silvestr 2026 · MCVV Wrapped",
  title: "Šťastný nový rok 2027!",
  intro:
    "přejeme ti šťastný nový rok 2027! Díky za tvůj letošní start na 34. ročníku Malé ceny Velké Verandy. Ať ti nový rok přinese zdraví, radost z běhu a chuť znovu zdolat čtyři kopce.",
  cardIntro:
    "Posíláme ti osobní kartu z letošního závodu: tvůj čas, pořadí, osobák a počet startů na Verandě. Jednu variantu karty najdeš níže a v příloze.",
  otherStyles:
    "Další varianty karty, výběr stylu a tlačítko Sdílet najdeš na svém osobním odkazu. Odkaz je jen tvůj, nikde ho nezveřejňujeme.",
  nextEdition: { edition: 35, date: "5. 12. 2027", place: "Velká Veranda, Choceň" },
} as const;

export type SilvestrMailData = { runnerId: string; cardUrl: string };

export function silvestrCardFilename(year: number, variant: WrappedVariant) {
  return `MCVV-Wrapped-${year}-${variant}.png`;
}

export function silvestrAttachmentRefs(runnerId: string, year: number): MailAttachmentRef[] {
  const variant = silvestrVariantFor(runnerId, year);
  const filename = silvestrCardFilename(year, variant);
  return [
    {
      type: "asset",
      path: SILVESTR_LOGO_ASSET,
      filename: "mcvv-logo.png",
      cid: "mcvv-logo",
      inline: true,
    },
    {
      type: "wrapped",
      runnerId,
      year,
      variant,
      filename,
      cid: "karta",
      inline: true,
    },
    { type: "wrapped", runnerId, year, variant, filename },
  ];
}

const FONT = "font-family:Arial,Helvetica,sans-serif;";
const P = "margin:0 0 16px;font-size:17px;line-height:1.55;";

export function renderSilvestrMail(input: {
  year: number;
  data: SilvestrMailData;
  site: string;
  unsubscribeUrl: string;
  locale?: string;
  preview?: boolean;
  previewFor?: string;
}) {
  const locale = input.locale ?? "cs";
  const site = input.site.replace(/\/$/, "");
  const { year, data } = input;
  const c = SILVESTR_COPY;
  const edition = year - 1992;
  const cardUrl = data.cardUrl;
  const filename = silvestrCardFilename(year, silvestrVariantFor(data.runnerId, year));
  const subject = input.preview ? `[TEST] ${c.subject}` : c.subject;
  const text: string[] = [];
  let previewRow = "";
  if (input.preview) {
    const note = `Toto je testovací e-mail${input.previewFor ? ` pro ${input.previewFor}` : ""}, styl karty ${silvestrVariantFor(data.runnerId, year)}. Ostrá rozesílka vypadá stejně.`;
    previewRow = `<tr><td style="background:#fff4c2;padding:10px 36px;${FONT}font-size:13px;color:#5b4a00;">${escapeHtml(note)}</td></tr>`;
    text.push(note, "");
  }
  const next = c.nextEdition;
  const rows = [
    `<tr><td style="padding:36px 36px 8px;"><p style="margin:0 0 10px;font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#fb5d1e;font-weight:bold;">${escapeHtml(c.kicker)}</p><h1 style="margin:0 0 20px;font-size:34px;line-height:1.15;color:#07210e;">${escapeHtml(c.title)}</h1><p style="${P}">Ahoj,</p><p style="${P}">${escapeHtml(c.intro)}</p></td></tr>`,
    `<tr><td style="padding:16px 36px 8px;"><h2 style="margin:0 0 10px;font-size:24px;line-height:1.2;color:#07210e;">Tvoje MCVV Wrapped</h2><p style="margin:0 0 18px;font-size:17px;line-height:1.55;">${escapeHtml(c.cardIntro)}</p></td></tr>`,
    `<tr><td align="center" style="padding:0 36px 8px;"><a href="${escapeHtml(cardUrl)}" style="text-decoration:none;"><img src="cid:karta" alt="Tvoje karta MCVV Wrapped ${year}" width="300" style="display:block;width:300px;max-width:100%;height:auto;border:0;border-radius:14px;"></a><p style="margin:10px 0 0;font-size:13px;color:#5d6f60;">Karta je také v příloze: ${escapeHtml(filename)}</p></td></tr>`,
    `<tr><td style="padding:24px 36px 8px;"><p style="margin:0 0 18px;font-size:17px;line-height:1.55;"><b>Chceš jiný styl?</b> ${escapeHtml(c.otherStyles)}</p><table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td align="center" style="background:#fb5d1e;border-radius:30px;"><a href="${escapeHtml(cardUrl)}" style="display:inline-block;padding:15px 32px;font-size:17px;font-weight:bold;color:#ffffff;text-decoration:none;">Vybrat styl a sdílet kartu</a></td></tr></table><p style="margin:14px 0 0;font-size:13px;line-height:1.5;color:#5d6f60;text-align:center;">Pokud tlačítko nefunguje, <a href="${escapeHtml(cardUrl)}" style="color:#07210e;">otevři svou kartu na webu</a></p></td></tr>`,
    `<tr><td style="padding:28px 36px 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#07210e;border-radius:14px;"><tr><td align="center" style="padding:26px 20px;${FONT}"><p style="margin:0 0 6px;font-size:26px;font-weight:bold;color:#ffffff;">Vidíme se za rok!</p><p style="margin:0 0 16px;font-size:17px;line-height:1.5;color:#eef4ee;">${next.edition}. ročník · neděle ${escapeHtml(next.date)}<br>${escapeHtml(next.place)}</p><a href="${escapeHtml(site)}/" style="display:inline-block;padding:12px 28px;border-radius:28px;background:#fb5d1e;color:#ffffff;font-size:16px;font-weight:bold;text-decoration:none;">Přejít na web závodu</a></td></tr></table></td></tr>`,
    `<tr><td align="center" style="padding:0 36px 30px;"><p style="margin:0 0 12px;font-size:15px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#07210e;">Čtyři kopce. Čtyři seběhy. Žádné výmluvy.</p><p style="margin:0;font-size:14px;line-height:1.5;color:#5d6f60;">Tým pořadatelů z K.O.B. Choceň<br><a href="${escapeHtml(site)}/" style="color:#07210e;">Web Malé ceny Velké Verandy</a></p></td></tr>`,
    // Patička jako u e-mailu o fotkách (odhlášení jedním kliknutím).
    `<tr><td style="background:#f0ece4;padding:16px 36px;${FONT}font-size:12px;line-height:1.5;color:#6b7569;">Tento e-mail ti přišel, protože ses zúčastnil/a ${edition}. ročníku Malé ceny Velké Verandy. Pokud už od nás nechceš dostávat e-maily, <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#6b7569;">odhlas se jedním kliknutím</a>.</td></tr>`,
  ];
  text.push(
    "Ahoj,",
    "",
    c.intro,
    "",
    "Tvoje MCVV Wrapped",
    c.cardIntro,
    `(příloha: ${filename})`,
    "",
    `Chceš jiný styl? ${c.otherStyles}`,
    cardUrl,
    "",
    "Vidíme se za rok!",
    `${next.edition}. ročník · neděle ${next.date}`,
    next.place,
    `${site}/`,
    "",
    "Čtyři kopce. Čtyři seběhy. Žádné výmluvy.",
    "",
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
  return {
    subject,
    html,
    text: text.join("\n") + "\n",
    attachments: silvestrAttachmentRefs(data.runnerId, year),
  };
}
