import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { McvvPollRefresh } from "@/components/organisms/mcvv-poll-refresh";
import { McvvLiveVersionWatcher } from "@/components/molecules/mcvv-live-version-watcher";
import { McvvTestRunBanner } from "@/components/organisms/mcvv-test-run-banner";
import { Link, type Locale } from "@/i18n/routing";
import { can, getAccess, requireSection } from "@/lib/admin/access";
import { prisma } from "@/lib/db/client";
import { courseOverview, coursePointPassages, parseCoursePoint } from "@/lib/live/course-core";
import {
  analyzeHole,
  auditRows,
  filterAuditRows,
  holeRoute,
  neighborBibs,
  parseAuditSort,
  unambiguousSuggestion,
} from "@/lib/live/hole-core";
import { loadDuplicates } from "@/lib/live/duplicates";
import { loadHoles } from "@/lib/live/holes";
import { openableSplitStations } from "@/lib/live/station-links";
import { getStations } from "@/lib/live/race-context";
import { FINISH_SPLIT } from "@/lib/live/stations";
import { formatRaceTime, startInstant } from "@/lib/live/start-time";
import { loadRoster } from "@/lib/race/roster";
import { testPreviewTitle } from "@/lib/testmode/preview-core";
import { getLiveRaceContext } from "@/lib/testmode/run";

import { CourseAuditTable, CourseDuplicates, CourseHoles, type OpenHole } from "./course-holes";

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "CourseAdmin" });
  const preview = (await getLiveRaceContext()).testRunId != null;
  return { title: preview ? testPreviewTitle(t("title")) : t("title") };
}

const box = "grid gap-4 border border-race-line/60 bg-race-surface/40 p-5";

/** Přehled pro šéfa trati (#316): průchody kontrolami a vynechané kontroly. */
export default async function CourseOverviewPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  await requireSection("raceControl.course", "read");
  const t = await getTranslations({ locale, namespace: "CourseAdmin" });
  // Interní obrazovka dne závodu: za běžícího testu vždy průchody testu (ročník 9026), stejně
  // jako stanice, Start a cíl – bez `?test=1` (ten dál funguje, jen nic nemění).
  const ctx = await getLiveRaceContext();
  const preview = ctx.testRunId != null;
  const sp = await searchParams;
  const [stations, roster, splits, starts, splitLinks, holes, duplicates, access] =
    await Promise.all([
      getStations(),
      loadRoster(ctx.year),
      prisma.split.findMany({
        where: { year: ctx.year },
        select: { bib: true, split: true, time: true, created: true },
      }),
      prisma.startCheck.findMany({ where: { year: ctx.year }, select: { bib: true } }),
      openableSplitStations(),
      loadHoles(ctx.year),
      loadDuplicates(ctx.year),
      getAccess(),
    ]);
  const runners = roster.map((r) => ({ bib: r.bib, name: r.runnerName, categoryId: r.categoryId }));
  const overview = courseOverview(stations, runners, splits, new Set(starts.map((s) => s.bib)));
  const allowed = new Set([...overview.points.map((point) => point.code), FINISH_SPLIT]);
  const selected = parseCoursePoint(sp.split, allowed);
  const passages = selected ? coursePointPassages(runners, splits, selected) : [];
  const label = (code: string) =>
    code === FINISH_SPLIT ? t("finish") : (stations.find((s) => s.code === code)?.label ?? code);
  const km = (position: number | null) =>
    position === null
      ? "–"
      : `${(position / 10).toLocaleString(locale === "en" ? "en-GB" : "cs-CZ")} km`;
  const stats = [
    [t("roster"), overview.roster],
    [t("started"), overview.started],
    [t("anyCheckpoint"), overview.anyCheckpoint],
    [t("finished"), overview.finished],
  ] as const;
  // Díry (MD-62 / MD-61) a auditní tabulka závodníků.
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  const startedBibs = new Set(starts.map((s) => s.bib));
  const startMs = new Map(
    roster.map((r) => [
      r.bib,
      startInstant(
        ctx.zero,
        r.bib,
        ctx.intervalS,
        ctx.secondStartFrom,
        ctx.organizerShiftSeconds,
      ).getTime(),
    ]),
  );
  const holeRunners = roster.map((r) => ({
    bib: r.bib,
    name: r.runnerName,
    categoryId: r.categoryId,
    startMs: startMs.get(r.bib)!,
    started: startedBibs.has(r.bib),
  }));
  const route = holeRoute(stations);
  const openHoles = holes.filter((hole) => hole.outcome === "hole");
  const openList: OpenHole[] = openHoles.map((hole) => {
    const punchedAt = hole.punchedAt.getTime();
    const analysis = analyzeHole({
      route,
      point: hole.split,
      punchedAt,
      runners: holeRunners,
      splits,
      neighbors: neighborBibs(splits, hole.split, punchedAt, startMs),
    });
    const atPoint = openHoles.filter((other) => other.split === hole.split).length;
    return {
      ...hole,
      candidates: analysis.candidates,
      suggestion: unambiguousSuggestion(atPoint, analysis),
    };
  });
  const names = new Map(roster.map((r) => [r.bib, r.runnerName]));
  const activeHole = /^\d{1,9}$/.test(one(sp.hole) ?? "") ? Number(one(sp.hole)) : null;
  const auditQuery = (one(sp.q) ?? "").slice(0, 40);
  const auditSort = parseAuditSort(sp.sort);
  const auditAll = one(sp.all) === "1";
  const allAudit = auditRows(route, holeRunners, splits);
  const audit = filterAuditRows(
    auditAll || auditQuery ? allAudit : allAudit.filter((row) => row.status !== "notStarted"),
    auditQuery,
    auditSort,
  );
  const pointHref = (code: string) =>
    selected === code
      ? { pathname: "/admin/den-zavodu/trat" as const }
      : { pathname: "/admin/den-zavodu/trat" as const, query: { split: code }, hash: "pruchody" };

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <McvvLiveVersionWatcher />
      <McvvPollRefresh intervalMs={15_000} />
      <div className="mx-auto grid max-w-5xl gap-8">
        <div>
          <McvvTestRunBanner locale={locale} leftovers className="mb-4" />
          <p className="mt-2 text-sm">
            <Link href="/admin/den-zavodu" className="text-race-accent hover:underline">
              ← {t("back")}
            </Link>
          </p>
          <h1
            className={`font-display text-3xl font-bold text-foreground dark:text-white${preview ? " rounded bg-amber-400/40 shadow-[0_0_0_0.15em_rgb(251_191_36_/_0.4)]" : ""}`}
            data-preview={preview || undefined}
          >
            {t("heading", { year: ctx.year })}
          </h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-race-muted">{t("intro")}</p>
          {splitLinks.length > 0 ? (
            <p
              className="mt-3 flex flex-wrap items-center gap-3 text-sm"
              data-testid="course-splits"
            >
              <span className="text-race-muted">{t("splitsOpen")}</span>
              {splitLinks.map((station) => (
                <Link
                  key={station.code}
                  href={{ pathname: "/mezicasy", query: { split: station.code } }}
                  className="font-medium text-race-accent hover:underline"
                >
                  {station.label}
                </Link>
              ))}
            </p>
          ) : null}
        </div>

        <section className={box} data-testid="course-stats">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {stats.map(([name, value]) => (
              <div key={name}>
                <dt className="text-sm text-race-muted">{name}</dt>
                <dd className="font-display text-3xl font-bold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={box} data-testid="course-points">
          <h2 className="font-display text-xl font-semibold">{t("pointsTitle")}</h2>
          <table className="w-full text-sm tabular-nums">
            <thead>
              <tr className="text-left text-race-muted">
                <th className="py-1 pr-3">{t("colPoint")}</th>
                <th className="py-1 pr-3">{t("colPosition")}</th>
                <th className="py-1 pr-3">{t("colPassed")}</th>
                <th className="py-1">{t("colPublic")}</th>
              </tr>
            </thead>
            <tbody>
              {overview.points.map((point) => (
                <tr
                  key={point.code}
                  className={`border-t border-race-line/40${selected === point.code ? " bg-race-accent/10" : ""}`}
                >
                  <td className="py-1 pr-3">
                    <Link
                      href={pointHref(point.code)}
                      className="font-medium text-race-accent hover:underline"
                      data-testid={`course-point-${point.code}`}
                      aria-current={selected === point.code ? "page" : undefined}
                    >
                      {point.label} <span className="text-race-muted">({point.code})</span>
                    </Link>
                  </td>
                  <td className="py-1 pr-3">{km(point.position)}</td>
                  <td className="py-1 pr-3 font-semibold">{point.passed}</td>
                  <td className="py-1">
                    {stations.find((s) => s.code === point.code)?.public === false
                      ? t("internal")
                      : t("public")}
                  </td>
                </tr>
              ))}
              <tr
                className={`border-t border-race-line/40${selected === FINISH_SPLIT ? " bg-race-accent/10" : ""}`}
              >
                <td className="py-1 pr-3">
                  <Link
                    href={pointHref(FINISH_SPLIT)}
                    className="font-medium text-race-accent hover:underline"
                    data-testid={`course-point-${FINISH_SPLIT}`}
                    aria-current={selected === FINISH_SPLIT ? "page" : undefined}
                  >
                    {t("finish")}
                  </Link>
                </td>
                <td className="py-1 pr-3">–</td>
                <td className="py-1 pr-3 font-semibold">{overview.finished}</td>
                <td className="py-1">{t("public")}</td>
              </tr>
            </tbody>
          </table>
        </section>

        {selected ? (
          <section className={box} id="pruchody" data-testid="course-point-passages">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-display text-xl font-semibold">
                {t("passagesTitle", { label: label(selected), count: passages.length })}
              </h2>
              <Link
                href="/admin/den-zavodu/trat"
                className="text-sm text-race-accent hover:underline"
              >
                {t("passagesClose")}
              </Link>
            </div>
            {passages.length === 0 ? (
              <p className="text-sm text-race-muted">{t("passagesEmpty")}</p>
            ) : (
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="text-left text-race-muted">
                    <th className="py-1 pr-3">{t("colBib")}</th>
                    <th className="py-1 pr-3">{t("colName")}</th>
                    <th className="py-1">{t("colTime")}</th>
                  </tr>
                </thead>
                <tbody>
                  {passages.map((row) => (
                    <tr key={row.bib} className="border-t border-race-line/40">
                      <td className="py-1 pr-3 font-semibold">{row.bib}</td>
                      <td className="py-1 pr-3">{row.name || t("unknownName")}</td>
                      <td className="py-1">{formatRaceTime(row.time)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        ) : null}

        <CourseDuplicates
          locale={locale}
          rows={duplicates}
          names={names}
          label={label}
          status={{
            dup: one(sp.dup),
            bib: one(sp.bib),
            dupError: one(sp.dupError),
          }}
          canWrite={can(access, "raceControl.course", "write")}
        />

        <CourseHoles
          locale={locale}
          open={openList}
          assigned={holes.filter((hole) => hole.outcome === "assigned").reverse()}
          names={names}
          label={label}
          activeHole={activeHole}
          status={{
            assigned: one(sp.assigned),
            bib: one(sp.bib),
            undone: one(sp.undone),
            holeError: one(sp.holeError),
          }}
          canWrite={can(access, "raceControl.course", "write")}
        />

        <section
          className={
            overview.skips.length > 0 ? "grid gap-3 border-2 border-red-500 bg-red-500/10 p-5" : box
          }
          data-testid="course-skips"
        >
          <h2 className="font-display text-xl font-semibold">
            {t("skipsTitle", { count: overview.skips.length })}
          </h2>
          {overview.skips.length === 0 ? (
            <p className="text-sm text-race-muted">{t("skipsNone")}</p>
          ) : (
            <ul className="grid gap-2 text-sm">
              {overview.skips.map((skip) => (
                <li key={skip.bib} className="font-semibold text-red-700 dark:text-red-300">
                  {t("skipRow", {
                    bib: skip.bib,
                    name: skip.name,
                    category: skip.categoryId,
                    at: label(skip.at),
                    missing: skip.missing.map(label).join(", "),
                  })}
                </li>
              ))}
            </ul>
          )}
        </section>

        <CourseAuditTable
          locale={locale}
          rows={audit}
          route={route}
          label={label}
          query={auditQuery}
          sort={auditSort}
          all={auditAll}
          total={allAudit.length}
        />
      </div>
    </main>
  );
}

export const dynamic = "force-dynamic";
