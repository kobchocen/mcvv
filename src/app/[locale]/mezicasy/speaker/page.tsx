import type { Metadata } from "next";
import { Roboto_Condensed } from "next/font/google";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { McvvSpeakerScreen } from "@/components/organisms/mcvv-speaker-screen";
import { Link, redirect, type Locale } from "@/i18n/routing";
import { canAccess } from "@/lib/admin/access";
import { getSession } from "@/lib/auth/session";
import { resultboardInfoCache, type ResultboardInfo } from "@/lib/live/resultboard";
import { speakerCache } from "@/lib/live/speaker";
import { speakerTestCache } from "@/lib/live/test-preview-caches";
import type { SpeakerSnapshot } from "@/lib/live/speaker-core";
import { getTestPreviewContext } from "@/lib/testmode/preview";
import { testPreviewTitle, wantsTestPreview } from "@/lib/testmode/preview-core";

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
  const [{ locale }, query] = await Promise.all([params, searchParams]);
  const t = await getTranslations({ locale: locale as Locale, namespace: "Speaker" });
  const preview = (await getTestPreviewContext(query.test)) !== null;
  const title = t("metaTitle");
  return {
    title: preview ? testPreviewTitle(title) : title,
    robots: { index: false, follow: false },
  };
}

/** Celoobrazovkové průběžné výsledky pro speakera na TV (#188). Jen admin a pořadatel. */
export default async function SpeakerPage({ params, searchParams }: PageProps) {
  const [{ locale: requestedLocale }, query] = await Promise.all([params, searchParams]);
  const wantsPreview = wantsTestPreview(query.test);
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  const session = await getSession();
  if (!session) {
    const next = wantsPreview ? "/mezicasy/speaker?test=1" : "/mezicasy/speaker";
    redirect({ href: { pathname: "/prihlaseni", query: { next } }, locale });
    return null;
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
  // Testovací náhled jen pro přístup k Den závodu během běžícího testu, jinak ostrá data.
  const wantsTest = wantsPreview && (await getTestPreviewContext(true)) !== null;
  const [testCached, info] = await Promise.all([
    wantsTest ? speakerTestCache.get() : null,
    resultboardInfoCache.get(),
  ]);
  // test mezitím skončil (snímek `null`) → ostrá data
  const preview = testCached !== null && testCached.body !== "null";
  const cached = preview ? testCached : await speakerCache.get();
  return (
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
  );
}

export const dynamic = "force-dynamic";
