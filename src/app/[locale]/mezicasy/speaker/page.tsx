import type { Metadata } from "next";
import { Roboto_Condensed } from "next/font/google";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { McvvSimEnded, McvvSimFrame } from "@/components/organisms/mcvv-sim-frame";
import { McvvSpeakerScreen } from "@/components/organisms/mcvv-speaker-screen";
import { Link, redirect, type Locale } from "@/i18n/routing";
import { canAccess } from "@/lib/admin/access";
import { getSession } from "@/lib/auth/session";
import { resultboardInfoCache, type ResultboardInfo } from "@/lib/live/resultboard";
import { speakerCache } from "@/lib/live/speaker";
import type { SpeakerSnapshot } from "@/lib/live/speaker-core";
import { speakerTestCache } from "@/lib/live/test-preview-caches";
import { resolveSimPage, simParamValue, simTitle } from "@/lib/sim/page";
import { verifySimParam } from "@/lib/sim/start";
import { testPreviewTitle } from "@/lib/testmode/preview-core";
import { getLiveRaceContext } from "@/lib/testmode/run";
import { ScopedClientMessages } from "@/components/atoms/scoped-client-messages";

// Písmo tabulek obrazovky speakera (úzké, čitelné z dálky); jen pro tuto stránku.
const robotoCondensed = Roboto_Condensed({
  variable: "--font-roboto-condensed",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const [{ locale }, { sim }] = await Promise.all([params, searchParams]);
  const t = await getTranslations({ locale: locale as Locale, namespace: "Speaker" });
  const title = t("metaTitle");
  const simVerdict = simParamValue(sim) ? verifySimParam(simParamValue(sim)) : null;
  if (simVerdict) {
    const year = simVerdict.ok || simVerdict.reason === "ended" ? simVerdict.token.y : 0;
    return { title: simTitle(title, year), robots: { index: false, follow: false } };
  }
  const ctx = await getLiveRaceContext();
  return {
    title: ctx.testRunId != null ? testPreviewTitle(title) : title,
    robots: { index: false, follow: false },
  };
}

/** Celoobrazovkové průběžné výsledky pro speakera na TV (#188). Jen admin a pořadatel. */
export default async function SpeakerPage({ params, searchParams }: PageProps) {
  const [{ locale: requestedLocale }, { sim }] = await Promise.all([params, searchParams]);
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  const session = await getSession();
  if (!session) {
    redirect({ href: { pathname: "/prihlaseni", query: { next: "/mezicasy/speaker" } }, locale });
    return null;
  }
  // Zpětná simulace (`?sim=`): jen admin, data simulovaného ročníku, nic veřejně.
  const simPage = await resolveSimPage(sim, "speaker");
  if (simPage.state !== "none") {
    if (simPage.state !== "running") {
      return (
        <McvvSimEnded
          state={simPage.state}
          year={simPage.state === "ended" ? simPage.year : undefined}
        />
      );
    }
    const info = await resultboardInfoCache.get();
    return (
      <div className={robotoCondensed.variable}>
        <McvvSimFrame sim={simPage.client}>
          <McvvSpeakerScreen
            initial={JSON.parse(simPage.body) as SpeakerSnapshot}
            initialEtag={simPage.etag}
            serverNowMs={new Date().getTime()}
            initialInfo={JSON.parse(info.body) as ResultboardInfo}
            initialInfoEtag={info.etag}
            sim={simPage.client}
          />
        </McvvSimFrame>
      </div>
    );
  }
  const t = await getTranslations({ locale, namespace: "Speaker" });
  if (!(await canAccess("screens.speaker", "read"))) {
    return (
      <main className="min-h-screen bg-race-deep px-4 py-16 text-foreground">
        <div className="mx-auto max-w-md" data-testid="speaker-forbidden">
          <h1 className="font-display text-2xl font-bold">{t("forbiddenTitle")}</h1>
          <p className="mt-3 text-sm text-race-muted">{t("forbidden")}</p>
          <Link
            href="/"
            className="mt-6 inline-block text-sm font-medium text-race-accent hover:underline"
          >
            {t("home")}
          </Link>
        </div>
      </main>
    );
  }
  // Za běžícího testu automaticky stínový ročník 9026 (getLiveRaceContext), bez ?test=1.
  const ctx = await getLiveRaceContext();
  const [testCached, official, info] = await Promise.all([
    ctx.testRunId != null ? speakerTestCache.get() : null,
    ctx.testRunId == null ? speakerCache.get() : null,
    resultboardInfoCache.get(),
  ]);
  const preview = testCached != null && testCached.body !== "null";
  const cached = preview ? testCached : (official ?? (await speakerCache.get()));
  return (
    <ScopedClientMessages
      locale={locale}
      namespaces={["Speaker", "Simulation", "Leader", "Record"]}
    >
      <div className={robotoCondensed.variable}>
        <McvvSpeakerScreen
          initial={JSON.parse(cached.body) as SpeakerSnapshot}
          initialEtag={cached.etag}
          serverNowMs={new Date().getTime()}
          initialInfo={JSON.parse(info.body) as ResultboardInfo}
          initialInfoEtag={info.etag}
          preview={preview}
        />
      </div>
    </ScopedClientMessages>
  );
}

export const dynamic = "force-dynamic";
