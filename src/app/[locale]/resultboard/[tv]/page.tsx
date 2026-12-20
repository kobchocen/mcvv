import type { Metadata } from "next";
import { Roboto_Condensed } from "next/font/google";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import QRCode from "qrcode";

import { McvvResultboard } from "@/components/organisms/mcvv-resultboard";
import { McvvResultboardForbidden } from "@/components/organisms/mcvv-resultboard-forbidden";
import { McvvSimEnded, McvvSimFrame } from "@/components/organisms/mcvv-sim-frame";
import type { Locale } from "@/i18n/routing";
import { onlineResultsCache } from "@/lib/live/online-results";
import { testPreviewOnlineCache } from "@/lib/live/test-preview-caches";
import type { OnlineWire } from "@/lib/live/online-results-core";
import { resultboardInfoCache, type ResultboardInfo } from "@/lib/live/resultboard";
import { requireResultboardAccess } from "@/lib/live/resultboard-access";
import { parseMonitorParam } from "@/lib/live/resultboard-core";
import { resolveSimPage, simParamValue, simTitle } from "@/lib/sim/page";
import { verifySimParam } from "@/lib/sim/start";
import { siteUrl } from "@/lib/site/url";
import { testPreviewTitle } from "@/lib/testmode/preview-core";
import { getLiveRaceContext } from "@/lib/testmode/run";
import { ScopedClientMessages } from "@/components/atoms/scoped-client-messages";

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
  const [{ locale, tv }, { sim }] = await Promise.all([params, searchParams]);
  const t = await getTranslations({ locale: locale as Locale, namespace: "Resultboard" });
  const title = t("metaTitle", { n: tv });
  const simVerdict = simParamValue(sim) ? verifySimParam(simParamValue(sim)) : null;
  if (simVerdict) {
    const year = simVerdict.ok || simVerdict.reason === "ended" ? simVerdict.token.y : 0;
    return { title: simTitle(title, year), robots: { index: false, follow: false } };
  }
  const preview = (await getLiveRaceContext()).testRunId != null;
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
 * (data testu B+) automaticky za běžícího testu přes `getLiveRaceContext()`; jinak
 * ostrá data. Veřejnost má živé výsledky na `/vysledky/online`. Anonym test neuvidí.
 */
export default async function ResultboardPage({ params, searchParams }: PageProps) {
  const [{ locale: requestedLocale, tv: tvParam }, { sim }] = await Promise.all([
    params,
    searchParams,
  ]);
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  const tv = parseMonitorParam(tvParam);
  if (tv === null) notFound();
  const next = `/resultboard/${tv}`;
  if (!(await requireResultboardAccess(locale, next))) {
    return <McvvResultboardForbidden locale={locale} />;
  }
  // Zpětná simulace (`?sim=`): jen admin, data simulovaného ročníku, nic veřejně.
  const simPage = await resolveSimPage(sim, "online");
  if (simPage.state !== "none") {
    if (simPage.state !== "running") {
      return (
        <McvvSimEnded
          state={simPage.state}
          year={simPage.state === "ended" ? simPage.year : undefined}
        />
      );
    }
    const simOnline = `${siteUrl()}/vysledky/online`;
    const [simInfo, simQr] = await Promise.all([resultboardInfoCache.get(), qrFor(simOnline)]);
    return (
      <div className={robotoCondensed.variable}>
        <McvvSimFrame sim={simPage.client}>
          <McvvResultboard
            tv={tv}
            initial={JSON.parse(simPage.body) as OnlineWire}
            initialEtag={simPage.etag}
            serverNowMs={new Date().getTime()}
            initialInfo={JSON.parse(simInfo.body) as ResultboardInfo}
            initialInfoEtag={simInfo.etag}
            test={false}
            sim={simPage.client}
            qrSvg={simQr}
            qrLabel={simOnline.replace(/^https?:\/\//, "")}
          />
        </McvvSimFrame>
      </div>
    );
  }
  // Za běžícího testu automaticky stínový ročník 9026, bez ?test=1.
  const ctx = await getLiveRaceContext();
  const testCached = ctx.testRunId != null ? await testPreviewOnlineCache.get() : null;
  // test mezitím skončil (snímek `null`) → ostrá data
  const test = testCached !== null && testCached.body !== "null";
  const online = `${siteUrl()}/vysledky/online`;
  const [cached, info, qrSvg] = await Promise.all([
    test && testCached ? testCached : onlineResultsCache.get(),
    resultboardInfoCache.get(),
    qrFor(online),
  ]);
  return (
    <ScopedClientMessages
      locale={locale}
      namespaces={["Resultboard", "Simulation", "Leader", "Record", "Teams"]}
    >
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
    </ScopedClientMessages>
  );
}

export const dynamic = "force-dynamic";
