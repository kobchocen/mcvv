import type { Metadata } from "next";
import { Roboto_Condensed } from "next/font/google";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { McvvDobehBoard } from "@/components/organisms/mcvv-dobeh-board";
import { McvvLiveVersionWatcher } from "@/components/molecules/mcvv-live-version-watcher";
import { Link, redirect, type Locale } from "@/i18n/routing";
import { canAccess } from "@/lib/admin/access";
import { getSession } from "@/lib/auth/session";
import type { DobehWire } from "@/lib/live/dobeh-core";
import { loadDobehBody } from "@/lib/live/dobeh";
import { testPreviewTitle } from "@/lib/testmode/preview-core";
import { getLiveRaceContext } from "@/lib/testmode/run";
import { ScopedClientMessages } from "@/components/atoms/scoped-client-messages";

// Úzké písmo čitelné z dálky (jako speaker a resultboard); jen pro tuto stránku.
const robotoCondensed = Roboto_Condensed({
  variable: "--font-roboto-condensed",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

type PageProps = Readonly<{ params: Promise<{ locale: string }> }>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "Dobeh" });
  const ctx = await getLiveRaceContext();
  const title = t("metaTitle");
  return {
    title: ctx.testRunId != null ? testPreviewTitle(title) : title,
    robots: { index: false, follow: false },
  };
}

/**
 * Doběh (#377): monitor 27" za cílem – posledních 12 doběhlých s cílovým časem, pořadím
 * v kategorii (muži a ženy zvlášť) a srovnáním s osobním rekordem. Jen přihlášení se
 * `screens.dobeh`; za testu automaticky ročník 9026 přes `getLiveRaceContext()`.
 */
export default async function DobehPage({ params }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  const session = await getSession();
  if (!session) {
    redirect({ href: { pathname: "/prihlaseni", query: { next: "/dobeh" } }, locale });
    return null;
  }
  const t = await getTranslations({ locale, namespace: "Dobeh" });
  if (!(await canAccess("screens.dobeh", "read"))) {
    return (
      <main className="min-h-screen bg-race-deep px-4 py-16 text-foreground">
        <div className="mx-auto max-w-md" data-testid="dobeh-forbidden">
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
  const { body, etag } = await loadDobehBody();
  return (
    <ScopedClientMessages locale={locale} namespaces={["Dobeh"]}>
      <div className={robotoCondensed.variable}>
        <McvvLiveVersionWatcher />
        <McvvDobehBoard
          initial={JSON.parse(body) as DobehWire}
          initialEtag={etag}
          serverNowMs={new Date().getTime()}
        />
      </div>
    </ScopedClientMessages>
  );
}

export const dynamic = "force-dynamic";
