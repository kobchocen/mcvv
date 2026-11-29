import type { Metadata } from "next";
import { Roboto_Condensed } from "next/font/google";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import QRCode from "qrcode";

import { McvvResultboard } from "@/components/organisms/mcvv-resultboard";
import { McvvResultboardForbidden } from "@/components/organisms/mcvv-resultboard-forbidden";
import type { Locale } from "@/i18n/routing";
import { onlineResultsCache } from "@/lib/live/online-results";
import { testPreviewOnlineCache } from "@/lib/live/test-preview-caches";
import type { OnlineWire } from "@/lib/live/online-results-core";
import { resultboardInfoCache, type ResultboardInfo } from "@/lib/live/resultboard";
import { requireResultboardAccess } from "@/lib/live/resultboard-access";
import { parseMonitorParam } from "@/lib/live/resultboard-core";
import { siteUrl } from "@/lib/site/url";
import { getTestPreviewContext } from "@/lib/testmode/preview";
import { testPreviewTitle, wantsTestPreview } from "@/lib/testmode/preview-core";

// Písmo tabulek (úzké, jako speaker #188); jen pro tuto stránku.
const robotoCondensed = Roboto_Condensed({
  variable: "--font-roboto-condensed",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

type PageProps = Readonly<{
  params: Promise<{ locale: string; tv: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const [{ locale, tv }, query] = await Promise.all([params, searchParams]);
  const t = await getTranslations({ locale: locale as Locale, namespace: "Resultboard" });
  const title = t("metaTitle", { n: tv });
  const preview =
    (await getTestPreviewContext(query.test, undefined, "screens.resultboard")) !== null;
  return {
    title: preview ? testPreviewTitle(title) : title,
    robots: { index: false, follow: false },
  };
}

/** QR kód na veřejné online výsledky (Q142) – SVG z naší vlastní URL, jednou za render. */
async function qrFor(url: string): Promise<string> {
  try {
    return await QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
  } catch {
    return "";
  }
}

/**
 * Resultboard `/resultboard/<n>` – TV v cíli (náhrada OFB, #188). Jen přihlášení
 * s `screens.resultboard` (jako speaker); noindex. První vykreslení ze sdílených cache
 * (stejný snímek jako `/vysledky/online`), dál klient polluje. `?test=1` = testovací náhled
 * (data testu B+) jen pro přihlášeného s přístupem k Den závodu během běžícího testu; jinak
 * ostrá data. Veřejnost má živé výsledky na `/vysledky/online`.
 */
export default async function ResultboardPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale, tv: tvParam } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  const tv = parseMonitorParam(tvParam);
  if (tv === null) notFound();
  const query = await searchParams;
  const wantsTest = wantsTestPreview(query.test);
  const next = wantsTest ? `/resultboard/${tv}?test=1` : `/resultboard/${tv}`;
  if (!(await requireResultboardAccess(locale, next))) {
    return <McvvResultboardForbidden locale={locale} />;
  }
  const testCached =
    wantsTest && (await getTestPreviewContext(true, undefined, "screens.resultboard")) !== null
      ? await testPreviewOnlineCache.get()
      : null;
  // test mezitím skončil (snímek `null`) → ostrá data
  const test = testCached !== null && testCached.body !== "null";
  const online = `${siteUrl()}/vysledky/online`;
  const [cached, info, qrSvg] = await Promise.all([
    test && testCached ? testCached : onlineResultsCache.get(),
    resultboardInfoCache.get(),
    qrFor(online),
  ]);
  return (
    <div className={robotoCondensed.variable}>
      <McvvResultboard
        tv={tv}
        initial={JSON.parse(cached.body) as OnlineWire}
        initialEtag={cached.etag}
        serverNowMs={new Date().getTime()}
        initialInfo={JSON.parse(info.body) as ResultboardInfo}
        initialInfoEtag={info.etag}
        test={test}
        qrSvg={qrSvg}
        qrLabel={online.replace(/^https?:\/\//, "")}
      />
    </div>
  );
}

export const dynamic = "force-dynamic";
