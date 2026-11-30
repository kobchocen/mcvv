import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { McvvTestRunBanner } from "@/components/organisms/mcvv-test-run-banner";
import { can, canAccess, getAccess, requireSection } from "@/lib/admin/access";
import { finishStationAccess } from "@/lib/live/finish-access";
import { finishStationHref, visibleFinishStations } from "@/lib/live/finish-links";
import { prisma } from "@/lib/db/client";
import { currentRaceYear } from "@/lib/entries/year";
import { openableSplitStations } from "@/lib/live/station-links";
import { TEST_PREVIEW_QUERY, testPreviewHref } from "@/lib/testmode/preview-core";
import { getLiveRaceContext } from "@/lib/testmode/run";
import { Link, type Locale } from "@/i18n/routing";

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
}>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "RaceDay" });
  return { title: t("title") };
}

const ACTION_KEYS: Record<
  string,
  | "action_obd_export"
  | "action_import_presentation"
  | "action_import_results"
  | "action_splits_cleared"
  | "action_split_set"
  | "action_split_deleted"
  | "action_split_conflict_resolved"
  | "action_split_conflict_dismissed"
  | "action_split_duplicate_dropped"
  | "action_split_duplicate_accepted"
  | "action_ofeed_profile"
  | "action_start_set"
  | "action_start_deleted"
  | "action_starts_cleared"
  | "action_finish_sync"
  | "action_finish_correction"
  | "action_live_window"
> = {
  "raceday.obd_export": "action_obd_export",
  "raceday.import_presentation": "action_import_presentation",
  "raceday.import_results": "action_import_results",
  "raceday.splits_cleared": "action_splits_cleared",
  "raceday.split_set": "action_split_set",
  "raceday.split_deleted": "action_split_deleted",
  "raceday.split_conflict_resolved": "action_split_conflict_resolved",
  "raceday.split_conflict_dismissed": "action_split_conflict_dismissed",
  "raceday.split_duplicate_dropped": "action_split_duplicate_dropped",
  "raceday.split_duplicate_accepted": "action_split_duplicate_accepted",
  "raceday.ofeed_profile": "action_ofeed_profile",
  "raceday.start_set": "action_start_set",
  "raceday.start_deleted": "action_start_deleted",
  "raceday.starts_cleared": "action_starts_cleared",
  "raceday.finish_sync": "action_finish_sync",
  "raceday.finish_correction": "action_finish_correction",
  "raceday.live_window": "action_live_window",
};

const buttonClass =
  "inline-flex h-10 items-center border border-race-line bg-race-surface px-4 text-sm font-semibold hover:border-race-accent/60";

export default async function RaceDayPage({ params }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  await requireSection("raceControl.overview", "read");
  const [
    showStart,
    showLive,
    showSpeaker,
    showResultboard,
    showFinish,
    showOfficial,
    showCourse,
    splitStations,
  ] = await Promise.all([
    canAccess("raceControl.start", "read"),
    canAccess("raceControl.live", "write"),
    canAccess("screens.speaker", "read"),
    canAccess("screens.resultboard", "read"),
    canAccess("raceControl.finish", "read"),
    canAccess("raceControl.official", "read"),
    canAccess("raceControl.course", "read"),
    openableSplitStations(),
  ]);
  const copy = await getTranslations({ locale, namespace: "RaceDay" });
  // Cíl – stopky / Cíl – čísla: každá stanice vlastní odkaz podle role (Měření a admin obě).
  const access = await getAccess();
  const finishStations = visibleFinishStations(
    finishStationAccess(access.grants, can(access, "screens.finish", "read")),
  );
  // Za běžícího testu vedou veřejné výstupy (speaker, resultboard) rovnou do náhledu testu.
  const testRunning = (await getLiveRaceContext()).testRunId != null;

  const [{ year }, history] = await Promise.all([
    currentRaceYear(),
    prisma.auditLog.findMany({
      where: { action: { startsWith: "raceday." } },
      orderBy: { createdAt: "desc" },
      take: 15,
    }),
  ]);
  const dateTime = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "cs-CZ", {
    dateStyle: "short",
    timeStyle: "medium",
    timeZone: "Europe/Prague",
  });

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl">
        <McvvTestRunBanner locale={locale} leftovers className="mb-4" />
        <h1 className="font-display text-3xl font-bold text-foreground dark:text-white">
          {copy("heading", { year })}
        </h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-race-muted">{copy("intro")}</p>

        {testRunning ? (
          <section
            className="mt-8 grid gap-4 border border-amber-500 bg-race-surface/40 p-5"
            data-testid="test-live-results"
          >
            <h2 className="font-display text-xl font-semibold">{copy("testResultsTitle")}</h2>
            <p className="text-sm leading-6 text-race-muted">{copy("testResultsIntro")}</p>
            <div className="flex flex-wrap gap-3">
              <Link
                className={buttonClass}
                href={{ pathname: "/vysledky/online", query: TEST_PREVIEW_QUERY }}
                target="_blank"
                rel="noopener"
                data-testid="test-live-results-link"
              >
                {copy("testResultsOpen")}
              </Link>
            </div>
          </section>
        ) : null}

        {showStart ? (
          <section
            className="mt-8 grid gap-4 border border-race-line/60 bg-race-surface/40 p-5"
            data-testid="start-check-link"
          >
            <h2 className="font-display text-xl font-semibold">{copy("startTitle")}</h2>
            <p className="text-sm leading-6 text-race-muted">{copy("startIntro")}</p>
            <div className="flex flex-wrap gap-3">
              <Link className={buttonClass} href="/admin/den-zavodu/start">
                {copy("startOpen")}
              </Link>
            </div>
          </section>
        ) : null}

        {showLive ? (
          <section
            className="mt-8 grid gap-4 border border-race-line/60 bg-race-surface/40 p-5"
            data-testid="live-results-link"
          >
            <h2 className="font-display text-xl font-semibold">{copy("liveTitle")}</h2>
            <p className="text-sm leading-6 text-race-muted">{copy("liveIntro")}</p>
            <div className="flex flex-wrap gap-3">
              <Link className={buttonClass} href="/admin/den-zavodu/zive">
                {copy("liveOpen")}
              </Link>
            </div>
          </section>
        ) : null}

        {showCourse || splitStations.length > 0 ? (
          <section
            className="mt-8 grid gap-4 border border-race-line/60 bg-race-surface/40 p-5"
            data-testid="course-link"
          >
            <h2 className="font-display text-xl font-semibold">{copy("courseTitle")}</h2>
            <p className="text-sm leading-6 text-race-muted">{copy("courseIntro")}</p>
            <div className="flex flex-wrap gap-3">
              {showCourse ? (
                <Link className={buttonClass} href="/admin/den-zavodu/trat">
                  {copy("courseOpen")}
                </Link>
              ) : null}
              {splitStations.map((station) => (
                <Link
                  key={station.code}
                  className={buttonClass}
                  href={{ pathname: "/mezicasy", query: { split: station.code } }}
                  data-testid={`splits-open-${station.code}`}
                >
                  {copy("splitsOpenAt", { station: station.label })}
                </Link>
              ))}
            </div>
          </section>
        ) : null}

        {showFinish || showOfficial || finishStations.length > 0 ? (
          <section
            className="mt-8 grid gap-4 border border-race-line/60 bg-race-surface/40 p-5"
            data-testid="finish-official-link"
          >
            <h2 className="font-display text-xl font-semibold">{copy("finishTitle")}</h2>
            <p className="text-sm leading-6 text-race-muted">{copy("finishIntro")}</p>
            <div className="flex flex-wrap gap-3">
              {finishStations.map((station) => (
                <Link
                  key={station}
                  className={buttonClass}
                  href={finishStationHref(station)}
                  data-testid={`finish-open-${station}`}
                >
                  {copy(station === "watch" ? "finishOpenWatch" : "finishOpenBibs")}
                </Link>
              ))}
              {showFinish ? (
                <Link className={buttonClass} href="/admin/den-zavodu/zive/cil">
                  {copy("finishPairing")}
                </Link>
              ) : null}
              {showOfficial ? (
                <Link className={buttonClass} href="/admin/den-zavodu/vysledky">
                  {copy("officialOpen")}
                </Link>
              ) : null}
            </div>
          </section>
        ) : null}

        {showSpeaker ? (
          <section
            className="mt-8 grid gap-4 border border-race-line/60 bg-race-surface/40 p-5"
            data-testid="speaker-link"
          >
            <h2 className="font-display text-xl font-semibold">{copy("speakerTitle")}</h2>
            <p className="text-sm leading-6 text-race-muted">{copy("speakerIntro")}</p>
            <div className="flex flex-wrap gap-3">
              <Link
                className={buttonClass}
                href={
                  testRunning
                    ? { pathname: "/mezicasy/speaker", query: { test: "1" } }
                    : "/mezicasy/speaker"
                }
              >
                {copy("speakerOpen")}
              </Link>
              {/* živé výsledky (ne archivní /results); za testu náhled testu */}
              <a
                className={buttonClass}
                href={`/${locale}${testRunning ? testPreviewHref("/vysledky/online") : "/vysledky/online"}`}
                target="_blank"
                rel="noopener"
                data-testid="live-results-link"
              >
                {copy(testRunning ? "liveResultsOpenTest" : "liveResultsOpen")}
              </a>
            </div>
          </section>
        ) : null}

        {showResultboard ? (
          <section
            className="mt-8 grid gap-4 border border-race-line/60 bg-race-surface/40 p-5"
            data-testid="resultboard-link"
          >
            <h2 className="font-display text-xl font-semibold">{copy("resultboardTitle")}</h2>
            <p className="text-sm leading-6 text-race-muted">{copy("resultboardIntro")}</p>
            <div className="flex flex-wrap gap-3">
              <Link className={buttonClass} href="/resultboard">
                {copy("resultboardOpen")}
              </Link>
              {testRunning ? (
                <Link
                  className={buttonClass}
                  href={{
                    pathname: "/resultboard/[tv]",
                    params: { tv: "1" },
                    query: { test: "1" },
                  }}
                  data-testid="resultboard-test-link"
                >
                  {copy("resultboardTest")}
                </Link>
              ) : null}
              <Link className={buttonClass} href="/admin/den-zavodu/zive">
                {copy("resultboardSettings")}
              </Link>
            </div>
          </section>
        ) : null}

        <section className="mt-10">
          <h2 className="font-display text-xl font-semibold">{copy("historyTitle")}</h2>
          {history.length === 0 ? (
            <p className="mt-2 text-sm text-race-muted">{copy("historyEmpty")}</p>
          ) : (
            <ul className="mt-3 grid gap-1 text-sm text-race-muted" data-testid="raceday-history">
              {history.map((entry) => (
                <li key={entry.id}>
                  {dateTime.format(entry.createdAt)} – {entry.actorEmail} –{" "}
                  {copy(ACTION_KEYS[entry.action] ?? "action_other")} {entry.target ?? ""}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}

export const dynamic = "force-dynamic";
