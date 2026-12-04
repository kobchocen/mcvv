/**
 * Shared HTML layout for transactional e-mails (verification, password reset).
 * Visually matches the newsletter template (feature/newsletter: renderNewsletter):
 * forest header with orange rule, white card, muted footer. Always paired with a text part.
 */
import { documentLocale } from "@/lib/i18n/locale";
import {
  OFFICIAL_LOGO_EMAIL_HEIGHT_PX,
  OFFICIAL_LOGO_EMAIL_WIDTH_PX,
  officialLogoEmailUrl,
} from "@/lib/print/official-logo-shared";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Tmavý pruh transakčních e-mailů a výchozí hlavičky newsletteru: oficiální logo
 * z HTTPS URL na webu (ne CID / data URI) a název závodu.
 */

export const ORGANIZER_INSTAGRAM_URL = "https://www.instagram.com/velkaveranda/";
export const ORGANIZER_X_URL = "https://x.com/velkaveranda";
export const ORGANIZER_FACEBOOK_URL = "https://www.facebook.com/MalaCenaVelkeVerandy/";
export const ORGANIZER_STRAVA_URL = "https://www.strava.com/clubs/mcvv";
export const ORGANIZER_STRAVA_CLUB_NAME = "Malá cena Velké Verandy (MCVV)";

/** Krátká zmínka o IG, X, Facebooku a Strava klubu v e-mailech pořadatele (MD-49 bod 28). */
export function organizerSocialCopy(
  locale?: string,
  informal = false,
): { html: string; text: string } {
  const lang = documentLocale(locale ?? "cs");
  const instagram = escapeHtml(ORGANIZER_INSTAGRAM_URL);
  const x = escapeHtml(ORGANIZER_X_URL);
  const facebook = escapeHtml(ORGANIZER_FACEBOOK_URL);
  const strava = escapeHtml(ORGANIZER_STRAVA_URL);
  const stravaClub = escapeHtml(ORGANIZER_STRAVA_CLUB_NAME);
  if (lang === "en") {
    return {
      html: `Follow Velká Veranda on <a href="${instagram}" style="color:#5d6d63">Instagram</a>, <a href="${x}" style="color:#5d6d63">X</a>, <a href="${facebook}" style="color:#5d6d63">Facebook</a> and the <a href="${strava}" style="color:#5d6d63">Strava</a> club ${stravaClub}.`,
      text: `Follow Velká Veranda on Instagram (${ORGANIZER_INSTAGRAM_URL}), X (${ORGANIZER_X_URL}), Facebook (${ORGANIZER_FACEBOOK_URL}) and the Strava club ${ORGANIZER_STRAVA_CLUB_NAME} (${ORGANIZER_STRAVA_URL}).`,
    };
  }
  if (informal) {
    return {
      html: `Sleduj Velkou Verandu na <a href="${instagram}" style="color:#5d6d63">Instagramu</a>, na síti <a href="${x}" style="color:#5d6d63">X</a>, na <a href="${facebook}" style="color:#5d6d63">Facebooku</a> a ve <a href="${strava}" style="color:#5d6d63">Strava</a> klubu ${stravaClub}.`,
      text: `Sleduj Velkou Verandu na Instagramu (${ORGANIZER_INSTAGRAM_URL}), na síti X (${ORGANIZER_X_URL}), na Facebooku (${ORGANIZER_FACEBOOK_URL}) a ve Strava klubu ${ORGANIZER_STRAVA_CLUB_NAME} (${ORGANIZER_STRAVA_URL}).`,
    };
  }
  return {
    html: `Sledujte Velkou Verandu na <a href="${instagram}" style="color:#5d6d63">Instagramu</a>, na síti <a href="${x}" style="color:#5d6d63">X</a>, na <a href="${facebook}" style="color:#5d6d63">Facebooku</a> a ve <a href="${strava}" style="color:#5d6d63">Strava</a> klubu ${stravaClub}.`,
    text: `Sledujte Velkou Verandu na Instagramu (${ORGANIZER_INSTAGRAM_URL}), na síti X (${ORGANIZER_X_URL}), na Facebooku (${ORGANIZER_FACEBOOK_URL}) a ve Strava klubu ${ORGANIZER_STRAVA_CLUB_NAME} (${ORGANIZER_STRAVA_URL}).`,
  };
}

export function renderBrandHeaderRow(site: string): string {
  const href = escapeHtml(site);
  const src = escapeHtml(officialLogoEmailUrl(site));
  const width = OFFICIAL_LOGO_EMAIL_WIDTH_PX;
  const height = OFFICIAL_LOGO_EMAIL_HEIGHT_PX;
  return `<tr><td style="background:#0f2a1c;padding:20px 28px;border-bottom:4px solid #e2531c">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding:0 16px 0 0;vertical-align:middle">
<a href="${href}" style="text-decoration:none"><img src="${src}" width="${width}" height="${height}" alt="MCVV" style="display:block;border:0;outline:none;text-decoration:none;height:auto;max-width:${width}px"></a>
</td>
<td style="vertical-align:middle;font-size:13px;line-height:1.3;color:#b9cbbf">
<a href="${href}" style="color:#b9cbbf;text-decoration:none">Malá cena Velké Verandy</a>
</td>
</tr></table>
</td></tr>`;
}

export type TransactionalEmailInput = {
  subject: string;
  locale: string;
  site: string;
  paragraphs: string[];
  action: { label: string; url: string };
  after?: string[];
};

export function renderTransactionalEmail(input: TransactionalEmailInput): {
  html: string;
  text: string;
} {
  const lang = documentLocale(input.locale);
  const site = escapeHtml(input.site);
  const url = escapeHtml(input.action.url);
  const paragraph = (value: string) => `<p style="margin:0 0 16px">${escapeHtml(value)}</p>`;
  const footer =
    lang === "en"
      ? "You received this e-mail because this address was used on"
      : "Tento e-mail jste dostali, protože tato adresa byla použita na";
  const ignore =
    lang === "en"
      ? "If it was not you, simply ignore this message."
      : "Pokud jste to nebyli vy, zprávu prosím ignorujte.";
  const fallback =
    lang === "en"
      ? "If the button does not work, copy this link into your browser:"
      : "Pokud tlačítko nefunguje, zkopírujte tento odkaz do prohlížeče:";
  const html = `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(input.subject)}</title></head>
<body style="margin:0;padding:0;background:#f2f6f1;font-family:Arial,Helvetica,sans-serif;color:#1d2a22">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f6f1"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff">
${renderBrandHeaderRow(input.site)}
<tr><td style="padding:28px;font-size:16px;line-height:1.55">
${input.paragraphs.map(paragraph).join("\n")}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="background:#e2531c">
<a href="${url}" style="display:inline-block;padding:12px 22px;color:#ffffff;text-decoration:none;font-weight:bold">${escapeHtml(input.action.label)}</a>
</td></tr></table>
${(input.after ?? []).map(paragraph).join("\n")}
<p style="margin:0;font-size:13px;color:#5d6d63">${fallback}<br><a href="${url}" style="color:#e2531c;word-break:break-all">${url}</a></p>
</td></tr>
<tr><td style="padding:18px 28px;background:#f7f9f6;color:#5d6d63;font-size:12px;line-height:1.5">
${footer} <a href="${site}" style="color:#5d6d63">mcvv.org</a>. ${ignore}
</td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    ...input.paragraphs,
    "",
    `${input.action.label}: ${input.action.url}`,
    ...(input.after && input.after.length > 0 ? ["", ...input.after] : []),
    "",
    "--",
    `MCVV · Malá cena Velké Verandy · ${input.site}`,
    "",
  ].join("\n");
  return { html, text };
}

export type BrandedEmailInput = {
  subject: string;
  site: string;
  /** Pre-rendered, already escaped HTML blocks placed inside the white card. */
  htmlBlocks: string[];
  text: string;
  footer?: string;
  /** Text za odkazem mcvv.org v patičce (výchozí „.“). */
  footerSuffix?: string;
  /**
   * Pokud je zadané, nahradí v šedé patičce výchozí větu s důvodem (už escapované HTML).
   * Sociální sítě se připojí za to.
   */
  footerHtml?: string;
  /** Text za „--“ a před značkou MCVV v textové patičce. */
  footerText?: string;
  /** Tykání v patičce (zmínka o sociálních sítích); výchozí vykání. */
  informal?: boolean;
  /** Jazyk dokumentu (atribut lang), výchozí cs. */
  locale?: string;
};

/** Same frame as renderTransactionalEmail, but with free-form content (entry confirmation etc.). */
export function renderBrandedEmail(input: BrandedEmailInput): { html: string; text: string } {
  const site = escapeHtml(input.site);
  const footer =
    input.footer ?? "Tento e-mail jste dostali, protože jste se přihlásili na závod MCVV na";
  const social = organizerSocialCopy(input.locale, input.informal);
  const footerInner = input.footerHtml
    ? `${input.footerHtml}<br>${social.html}`
    : `${escapeHtml(footer)} <a href="${site}" style="color:#5d6d63">mcvv.org</a>${input.footerSuffix ? ` ${escapeHtml(input.footerSuffix)}` : "."}<br>${social.html}`;
  const html = `<!doctype html>
<html lang="${escapeHtml(input.locale ?? "cs")}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(input.subject)}</title></head>
<body style="margin:0;padding:0;background:#f2f6f1;font-family:Arial,Helvetica,sans-serif;color:#1d2a22">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f6f1"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff">
${renderBrandHeaderRow(input.site)}
<tr><td style="padding:28px;font-size:16px;line-height:1.55">
${input.htmlBlocks.join("\n")}
</td></tr>
<tr><td style="padding:18px 28px;background:#f7f9f6;color:#5d6d63;font-size:12px;line-height:1.5">
${footerInner}
</td></tr>
</table></td></tr></table></body></html>`;
  const footerText = input.footerText ? `${input.footerText}\n` : "";
  const text = `${input.text.trimEnd()}\n\n--\n${footerText}MCVV · Malá cena Velké Verandy · ${input.site}\n${social.text}\n`;
  return { html, text };
}
