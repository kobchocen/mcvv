import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { McvvSplitsClient } from "@/components/organisms/mcvv-splits-client";
import { McvvTestRunBanner } from "@/components/organisms/mcvv-test-run-banner";
import { Link, redirect, type Locale } from "@/i18n/routing";
import { getSession } from "@/lib/auth/session";
import { getAssignedStations } from "@/lib/live/assignment";
import { resolveSplitStation, stationsForScope } from "@/lib/live/assignment-core";
import { getStations } from "@/lib/live/race-context";
import { loadFieldSnapshot } from "@/lib/live/splits-field";
import { getLiveRaceContext } from "@/lib/testmode/run";
import { can, getAccess, splitAllows } from "@/lib/admin/access";
import { splitScope } from "@/lib/admin/permissions";
import { McvvTestModeBanner } from "@/components/molecules/mcvv-test-mode-banner";
import { ScopedClientMessages } from "@/components/atoms/scoped-client-messages";

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ split?: string | string[] }>;
}>;

function firstQuery(value?: string | string[]): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "Splits" });
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

/** Webový klient pro zadávání mezičasů na kontrolách trati (#121, #316). */
export default async function SplitsPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  const session = await getSession();
  const access = await getAccess();
  if (!session) {
    redirect({ href: { pathname: "/prihlaseni", query: { next: "/mezicasy" } }, locale });
    return null;
  }
  const t = await getTranslations({ locale, namespace: "Splits" });
  const allows = await splitAllows(access);
  if (!allows("screens.splits", "read")) {
    return (
      <main className="min-h-screen bg-race-deep px-4 py-16 text-foreground">
        <div className="mx-auto max-w-md">
          <h1 className="font-display text-2xl font-bold">{t("forbiddenTitle")}</h1>
          <p className="mt-3 text-sm text-race-muted">{t("forbiddenText")}</p>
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
  const [ctx, allStations, assigned] = await Promise.all([
    getLiveRaceContext(),
    getStations(),
    getAssignedStations(session.id),
  ]);
  // Splitmaker vidí jen přiřazená stanoviště (server zápis na jiné odmítne).
  // Start už tu není (MD-49 bod 26): evidenci startu zapisuje jen obrazovka Start.
  const scope = splitScope(allows);
  const preview = Boolean(access.preview);
  let stations = stationsForScope(scope, assigned, allStations);
  // Náhled role Mezičasy bez přiřazeného stanoviště: výchozí první mezičas a možnost výběru.
  if (stations.length === 0 && preview && allStations.length > 0) {
    stations = allStations;
  }
  if (stations.length === 0) {
    return (
      <main className="min-h-screen bg-race-deep px-4 py-16 text-foreground">
        <div className="mx-auto max-w-md" data-testid="no-station">
          <h1 className="font-display text-2xl font-bold">{t("noStationTitle")}</h1>
          <p className="mt-3 text-sm text-race-muted">{t("noStationText")}</p>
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
  const query = await searchParams;
  const urlCode = firstQuery(query.split);
  const initialStation =
    resolveSplitStation({
      allowed: stations,
      allStations: scope.all,
      urlCode,
    }) ?? stations[0].code;
  const urlStation =
    resolveSplitStation({
      allowed: stations,
      allStations: true,
      urlCode,
    }) === urlCode
      ? urlCode
      : null;

  const field = await loadFieldSnapshot(ctx.year, initialStation, allStations);

  return (
    <ScopedClientMessages locale={locale} namespaces={["Splits"]}>
      <main className="min-h-screen bg-race-deep text-foreground">
        <McvvTestModeBanner locale={locale as Locale} ctx={ctx} showLock />
        <McvvTestRunBanner locale={locale} />
        <McvvSplitsClient
          stations={stations}
          initialStation={initialStation}
          urlStation={urlStation}
          canChooseStation={scope.all || preview}
          courseHref={can(access, "raceControl.course", "read") ? "/admin/den-zavodu/trat" : null}
          initialField={field.counts}
          initialBibs={field.bibs}
          year={ctx.year}
          testRunId={ctx.testRunId}
          userId={session.id}
          zeroIso={ctx.zero.toISOString()}
          intervalS={ctx.intervalS}
          secondStartFrom={ctx.secondStartFrom}
          organizerShiftSeconds={ctx.organizerShiftSeconds}
          zeroOverridden={ctx.zeroOverridden}
          locale={locale}
        />
      </main>
    </ScopedClientMessages>
  );
}

export const dynamic = "force-dynamic";
