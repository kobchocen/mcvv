/**
 * Novinka ročníku pod hero na úvodní stránce (klíč `home.news` v mcvv_setting, JSON).
 * Čisté typované helpery: parsování, validace, serializace a výběr obsahu pro jazyk. Bez DB.
 */
export const HOME_NEWS_KEY = "home.news";

export const HOME_NEWS_LOCALES = ["cs", "en", "de", "pl", "uk"] as const;
export type HomeNewsLocale = (typeof HOME_NEWS_LOCALES)[number];

export const HOME_NEWS_DEFAULT_HREF = "/souteze-tymu";

export const HOME_NEWS_LIMITS = {
  href: 500,
  eyebrow: 120,
  title: 200,
  body: 2000,
  cta: 120,
} as const;

export type HomeNewsText = {
  eyebrow: string;
  title: string;
  body: string;
  cta: string;
};

export type HomeNewsSettings = {
  enabled: boolean;
  /** Interní cesta začínající jedním lomítkem (ne dvěma) nebo absolutní https:// URL; prázdné = bez odkazu. */
  href: string;
  locales: Record<HomeNewsLocale, HomeNewsText>;
};

export type HomeNewsField = keyof HomeNewsText;
export const HOME_NEWS_FIELDS: readonly HomeNewsField[] = ["eyebrow", "title", "body", "cta"];

/** Výchozí texty z překladů Home.news; eyebrow je už lokalizovaný štítek s číslem ročníku. */
export type HomeNewsDefaults = Record<HomeNewsLocale, HomeNewsText>;

function emptyText(): HomeNewsText {
  return { eyebrow: "", title: "", body: "", cta: "" };
}

export function emptyHomeNewsLocales(): Record<HomeNewsLocale, HomeNewsText> {
  return { cs: emptyText(), en: emptyText(), de: emptyText(), pl: emptyText(), uk: emptyText() };
}

function cleanText(raw: unknown, max: number, multiline: boolean): string {
  if (typeof raw !== "string") {
    return "";
  }
  let value = raw.replace(/\r\n?/g, "\n");
  if (multiline) {
    value = value
      .split("\n")
      .map((line) => line.trimEnd())
      .join("\n")
      .trim();
  } else {
    value = value.replace(/\s*\n\s*/g, " ").trim();
  }
  return value.slice(0, max);
}

/**
 * Cíl odkazu: prázdný (bez odkazu), interní cesta začínající právě jedním "/" (ne "//")
 * nebo absolutní https:// URL s hostitelem a bez přihlašovacích údajů.
 */
export function parseHomeNewsHref(
  raw: string | null | undefined,
): { ok: true; value: string } | { ok: false } {
  const value = (raw ?? "").trim();
  if (!value) {
    return { ok: true, value: "" };
  }
  if (value.length > HOME_NEWS_LIMITS.href || /[\s\u0000-\u001f\u007f\\]/.test(value)) {
    return { ok: false };
  }
  if (value.startsWith("/")) {
    if (value.startsWith("//")) {
      return { ok: false };
    }
    return { ok: true, value };
  }
  if (!/^https:\/\//i.test(value)) {
    return { ok: false };
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) {
      return { ok: false };
    }
    return { ok: true, value };
  } catch {
    return { ok: false };
  }
}

export function isExternalHomeNewsHref(href: string): boolean {
  return /^https:\/\//i.test(href);
}

function normalizeLocales(raw: unknown): Record<HomeNewsLocale, HomeNewsText> {
  const out = emptyHomeNewsLocales();
  if (!raw || typeof raw !== "object") {
    return out;
  }
  const source = raw as Record<string, unknown>;
  for (const locale of HOME_NEWS_LOCALES) {
    const entry = source[locale];
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const fields = entry as Record<string, unknown>;
    out[locale] = {
      eyebrow: cleanText(fields.eyebrow, HOME_NEWS_LIMITS.eyebrow, false),
      title: cleanText(fields.title, HOME_NEWS_LIMITS.title, false),
      body: cleanText(fields.body, HOME_NEWS_LIMITS.body, true),
      cta: cleanText(fields.cta, HOME_NEWS_LIMITS.cta, false),
    };
  }
  return out;
}

/**
 * Uložená hodnota klíče home.news. null = klíč v DB není (nebo je nečitelný), pak platí výchozí
 * novinka z překladů.
 */
export function parseHomeNews(raw: string | null | undefined): HomeNewsSettings | null {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  const href = parseHomeNewsHref(typeof obj.href === "string" ? obj.href : "");
  return {
    enabled: obj.enabled !== false,
    href: href.ok ? href.value : "",
    locales: normalizeLocales(obj.locales),
  };
}

export function serializeHomeNews(settings: HomeNewsSettings): string {
  return JSON.stringify({
    enabled: settings.enabled,
    href: settings.href,
    locales: normalizeLocales(settings.locales),
  });
}

/** Výchozí nastavení, dokud home.news v DB není: dnešní novinka z překladů všech 5 jazyků. */
export function defaultHomeNews(defaults: HomeNewsDefaults): HomeNewsSettings {
  return {
    enabled: true,
    href: HOME_NEWS_DEFAULT_HREF,
    locales: normalizeLocales(defaults),
  };
}

export type HomeNewsInputResult =
  { ok: true; value: HomeNewsSettings } | { ok: false; error: "homeNewsTitle" | "homeNewsHref" };

/** Jména polí formuláře: homeNewsEnabled, homeNewsHref, homeNews.<lng>.<pole>. */
export function homeNewsFieldName(locale: HomeNewsLocale, field: HomeNewsField): string {
  return "homeNews." + locale + "." + field;
}

export function parseHomeNewsForm(get: (name: string) => string | null): HomeNewsInputResult {
  const enabled = get("homeNewsEnabled") === "on";
  const href = parseHomeNewsHref(get("homeNewsHref"));
  if (!href.ok) {
    return { ok: false, error: "homeNewsHref" };
  }
  const locales = emptyHomeNewsLocales();
  for (const locale of HOME_NEWS_LOCALES) {
    locales[locale] = {
      eyebrow: cleanText(
        get(homeNewsFieldName(locale, "eyebrow")),
        HOME_NEWS_LIMITS.eyebrow,
        false,
      ),
      title: cleanText(get(homeNewsFieldName(locale, "title")), HOME_NEWS_LIMITS.title, false),
      body: cleanText(get(homeNewsFieldName(locale, "body")), HOME_NEWS_LIMITS.body, true),
      cta: cleanText(get(homeNewsFieldName(locale, "cta")), HOME_NEWS_LIMITS.cta, false),
    };
  }
  if (enabled && !locales.cs.title) {
    return { ok: false, error: "homeNewsTitle" };
  }
  return { ok: true, value: { enabled, href: href.value, locales } };
}

export type ResolvedHomeNews = {
  eyebrow: string;
  title: string;
  body: string;
  linkLabel: string;
  href: string;
};

function pick(primary: string, fallback: string): string {
  return primary || fallback;
}

/**
 * Obsah novinky pro daný jazyk, nebo null, když se sekce nemá vykreslit.
 * stored: uložená hodnota (null = klíč v DB není, platí výchozí texty z překladů).
 * defaults: výchozí texty z překladů (eyebrow už s číslem ročníku).
 * autoEyebrow: automatický lokalizovaný štítek Home.news.eyebrow s číslem ročníku.
 */
export function resolveHomeNews(
  stored: HomeNewsSettings | null,
  locale: string,
  defaults: HomeNewsDefaults,
  autoEyebrow: string,
): ResolvedHomeNews | null {
  const lng: HomeNewsLocale = (HOME_NEWS_LOCALES as readonly string[]).includes(locale)
    ? (locale as HomeNewsLocale)
    : "cs";
  if (stored === null) {
    const base = defaults[lng] ?? defaults.cs;
    return {
      eyebrow: base.eyebrow || autoEyebrow,
      title: base.title,
      body: base.body,
      linkLabel: base.cta,
      href: HOME_NEWS_DEFAULT_HREF,
    };
  }
  if (!stored.enabled) {
    return null;
  }
  const own = stored.locales[lng];
  const cs = stored.locales.cs;
  const eyebrow = pick(own.eyebrow, cs.eyebrow) || autoEyebrow;
  const cta = pick(own.cta, cs.cta);
  return {
    eyebrow,
    title: pick(own.title, cs.title),
    body: pick(own.body, cs.body),
    linkLabel: stored.href ? cta : "",
    href: cta ? stored.href : "",
  };
}

/** Jazyk má vyplněný obsah (pro indikaci v záložkách administrace). */
export function homeNewsLocaleFilled(text: HomeNewsText): boolean {
  return Boolean(text.title || text.body || text.cta || text.eyebrow);
}
