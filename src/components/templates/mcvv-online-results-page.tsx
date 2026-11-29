import type { Metadata } from "next";
import { Roboto_Condensed } from "next/font/google";
import { notFound, redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { McvvOnlineResults } from "@/components/organisms/mcvv-online-results";
import { McvvPlaceholderPage } from "@/components/templates/mcvv-placeholder-page";
import type { McvvHomepageContent } from "@/components/templates";
import type { Locale } from "@/i18n/routing";
import { onlineResultsCache } from "@/lib/live/online-results";
import { testPreviewOnlineCache } from "@/lib/live/test-preview-caches";
import { resultboardInfoCache, type ResultboardInfo } from "@/lib/live/resultboard";
import { decodeOnline, findCategoryBySlug, type OnlineWire } from "@/lib/live/online-results-core";
import { getTestPreviewContext } from "@/lib/testmode/preview";
import { testPreviewTitle } from "@/lib/testmode/preview-core";

// Písmo tabulek (úzké, jako speaker #188); jen pro tuto stránku.
const robotoCondensed = Roboto_Condensed({
  variable: "--font-roboto-condensed",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

/** Partneři pro pruh dole – ze sdílené 30s cache resultboardu (bez dotazu do DB na každý request). */
async function partners() {
  try {
    const cached = await resultboardInfoCache.get();
    return (JSON.parse(cached.body) as ResultboardInfo).partners;
  } catch (error) {
    console.error("[online-results] partners load failed", error);
    return [];
  }
}

/** Snímek: veřejný, nebo v testovacím náhledu (jen ověřený pořadatel během testu) testovací. */
async function snapshot(preview = false) {
  const cached = await (preview ? testPreviewOnlineCache : onlineResultsCache).get();
  const wire = JSON.parse(cached.body) as OnlineWire | null;
  if (wire === null) return null;
  return { wire, data: decodeOnline(wire), etag: cached.etag };
}

/** Náhled testu pro tento požadavek (`?test=1` + přihlášení + běžící test), jinak false. */
export async function onlineResultsPreview(test: string | string[] | undefined) {
  return (await getTestPreviewContext(test)) !== null;
}

export async function onlineResultsMetadata(
  locale: string,
  slug: string | null,
  preview = false,
): Promise<Metadata> {
  const t = await getTranslations({ locale: locale as Locale, namespace: "OnlineResults" });
  const snap = (await snapshot(preview)) ?? (await snapshot());
  if (!snap) return {};
  const { data } = snap;
  const cat = findCategoryBySlug(data.categories, slug);
  const base = t("metaTitle", { year: data.year });
  const title = cat ? `${cat.name.charAt(0).toUpperCase()}${cat.name.slice(1)} – ${base}` : base;
  return {
    title: preview ? testPreviewTitle(title) : title,
    description: t("metaDescription"),
    // průběžná data – do vyhledávačů patří oficiální výsledky; náhled testu vůbec ne
    robots: preview ? { index: false, follow: false } : { index: false, follow: true },
  };
}

/**
 * Veřejné online výsledky `/vysledky/online[/<kategorie>]` – bez přihlášení. První
 * vykreslení ze sdílené cache snímku (stejná jako `/api/live/results`), dál klient polluje.
 */
export async function McvvOnlineResultsPage({
  locale,
  slug,
  preview = false,
}: {
  locale: string;
  slug: string | null;
  /** Testovací náhled (ověřeno volajícím přes `onlineResultsPreview`). */
  preview?: boolean;
}) {
  setRequestLocale(locale as Locale);
  const [previewSnap, partnerList] = await Promise.all([
    preview ? snapshot(true) : null,
    partners(),
  ]);
  const testPreview = previewSnap !== null;
  const snap = previewSnap ?? (await snapshot());
  if (!snap) notFound();
  const { wire, data, etag } = snap;
  // Okno živých výsledků (#337): po zveřejnění oficiální výsledky, mimo okno jen hláška.
  if (data.window === "published" && data.officialUrl) redirect(`/${locale}${data.officialUrl}`);
  if (data.window === "before" || data.window === "closed") {
    return <OnlineResultsClosed locale={locale} state={data.window} />;
  }
  if (slug !== null && !findCategoryBySlug(data.categories, slug)) notFound();
  return (
    <div className={robotoCondensed.variable}>
      <McvvOnlineResults
        initial={wire}
        initialEtag={etag}
        serverNowMs={new Date().getTime()}
        initialSlug={slug}
        partners={partnerList}
        preview={testPreview}
      />
    </div>
  );
}

/** Živé výsledky mimo okno závodu: před nulou nebo po nouzovém zavření (#337). */
async function OnlineResultsClosed({
  locale,
  state,
}: {
  locale: string;
  state: "before" | "closed";
}) {
  const home = await getTranslations({ locale: locale as Locale, namespace: "Home" });
  const t = await getTranslations({ locale: locale as Locale, namespace: "OnlineResults" });
  return (
    <McvvPlaceholderPage
      brand={home.raw("brand") as McvvHomepageContent["brand"]}
      nav={home.raw("nav") as McvvHomepageContent["nav"]}
      eyebrow={t("closedEyebrow")}
      title={t(state === "before" ? "beforeTitle" : "closedTitle")}
      status={t(state === "before" ? "beforeText" : "closedText")}
      link={{ label: t("closedLink"), href: "/startovka" }}
    />
  );
}
