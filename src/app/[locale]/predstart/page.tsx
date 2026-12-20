import type { Metadata, Viewport } from "next";
import { Roboto_Condensed } from "next/font/google";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { McvvPredstartBoard } from "@/components/organisms/mcvv-predstart-board";
import { McvvLiveVersionWatcher } from "@/components/molecules/mcvv-live-version-watcher";
import { Link, redirect, type Locale } from "@/i18n/routing";
import { canAccess } from "@/lib/admin/access";
import { getSession } from "@/lib/auth/session";
import { loadPredstartSnapshot } from "@/lib/live/predstart";
import { etagFor } from "@/lib/live/speaker-cache";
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
  const t = await getTranslations({ locale: locale as Locale, namespace: "Predstart" });
  const ctx = await getLiveRaceContext();
  const title = t("metaTitle");
  return {
    title: ctx.testRunId != null ? testPreviewTitle(title) : title,
    robots: { index: false, follow: false },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#07210E",
};

/**
 * Předstart (#376): tablet v prostoru před startem – obří hodiny a fronty obou koridorů
 * (4 nejbližší ještě nestartující). Jen displej, bez zápisů. Jen přihlášení se
 * `screens.predstart` (admin a pořadatel); za testu automaticky ročník 9026.
 */
export default async function PredstartPage({ params }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  const session = await getSession();
  if (!session) {
    redirect({ href: { pathname: "/prihlaseni", query: { next: "/predstart" } }, locale });
    return null;
  }
  const t = await getTranslations({ locale, namespace: "Predstart" });
  if (!(await canAccess("screens.predstart", "read"))) {
    return (
      <main className="min-h-screen bg-race-deep px-4 py-16 text-foreground">
        <div className="mx-auto max-w-md" data-testid="predstart-forbidden">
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
  // Za běžícího testu stínový ročník 9026 (getLiveRaceContext v loaderu), bez ?test=1.
  const snapshot = await loadPredstartSnapshot();
  const body = JSON.stringify(snapshot);
  return (
    <ScopedClientMessages locale={locale} namespaces={["Predstart"]}>
      <div className={robotoCondensed.variable}>
        <McvvLiveVersionWatcher />
        <McvvPredstartBoard
          initial={snapshot}
          initialEtag={etagFor(body)}
          serverNowMs={new Date().getTime()}
          locale={locale}
        />
      </div>
    </ScopedClientMessages>
  );
}

export const dynamic = "force-dynamic";
