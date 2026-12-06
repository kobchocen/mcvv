import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import NextLink from "next/link";

import { getClubIndex } from "@/lib/clubs/cached";
import { createClubResolver } from "@/lib/clubs/core";
import { getRecordSettersByYear } from "@/lib/stats/record-setters";
import { runnerNameFor } from "@/lib/format/runner-name";
import { prisma } from "@/lib/db/client";
import { loadNationalityMap } from "@/lib/runner/nationality-query";
import { HighlightHashedRow } from "@/components/molecules";
import { McvvFooter, McvvPublicNavbar } from "@/components/organisms";
import {
  McvvResultsGroup,
  type McvvResultsTableLabels,
  type McvvResultsTableRow,
} from "@/components/organisms/mcvv-results-table";
import { type McvvHomepageContent, withFooterYear } from "@/components/templates";
import { DownloadResultsButton } from "@/components/results/DownloadResultsButton";
import type { Locale } from "@/i18n/routing";
import type { Prisma } from "@prisma/client";
import { intlTag } from "@/lib/i18n/locale";
import { isPublicYear } from "@/lib/testmode/public-year";
import { TEST_SHADOW_YEAR } from "@/lib/testmode/config-core";
import { getTestPreviewContext } from "@/lib/testmode/preview";
import { testPreviewTitle } from "@/lib/testmode/preview-core";
import { loadOfficialPreview, testOfficialResultsVisible } from "@/lib/race/official";
import { loadDnfRows, type YearDnfRow } from "@/lib/results/dnf";
import { officialResultsVisible } from "@/lib/race/official-core";
import { formatWeatherLine, weatherView } from "@/lib/editions/weather";
import { getYearTeamCompetition, teamStandingsCopy } from "@/lib/teams";
import { announcementDiff } from "@/lib/teams/snapshot";
import { loadTeamAnnouncement } from "@/lib/teams/announcement";
import { McvvTeamStandings } from "@/components/organisms/mcvv-team-standings";

type PageProps = {
  params: Promise<{ locale: string; year: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * Testovací náhled oficiálních výsledků: jen `/results/9026?test=1` pro ověřeného během testu
 * a až po kontrole hlavním rozhodčím a zveřejnění v tomtéž běhu testu (stejná brána jako ostře).
 */
async function isTestPreview(year: number, test: string | string[] | undefined) {
  if (year !== TEST_SHADOW_YEAR) return false;
  const ctx = await getTestPreviewContext(test);
  return ctx !== null && (await testOfficialResultsVisible(ctx.testRunId ?? null));
}

/**
 * Výsledky testu B+ ve tvaru řádků `mcvv_time`: náhled oficiálních výsledků z časů testu
 * (stejný výpočet jako Oficiální výsledky). Do `mcvv_time` se v testu nikdy nezapisuje.
 */
async function testPreviewResults(year: number) {
  const [preview, categories] = await Promise.all([
    loadOfficialPreview(year),
    prisma.category.findMany({ select: { id: true, name: true, sex: true } }),
  ]);
  const categoryOf = new Map(categories.map((c) => [c.id, { name: c.name, sex: c.sex }]));
  const dnf: YearDnfRow[] = preview.dnf.map((row) => ({
    runnerId: row.runnerId,
    year,
    clubId: row.clubId,
    categoryId: row.categoryId,
    bib: row.bib,
    runnerName: row.runnerName,
    clubName: row.clubName,
    currentName: row.runnerName,
  }));
  const rows = preview.rows
    .filter((row) => categoryOf.has(row.categoryId))
    .map((row) => ({
      runnerId: row.runnerId,
      year,
      clubId: row.clubId,
      categoryId: row.categoryId,
      time: row.time,
      runnerName: row.runnerName,
      clubName: row.clubName,
      category: categoryOf.get(row.categoryId)!,
      club: { name: row.clubName },
      runner: { name: row.runnerName },
    }));
  return { rows, dnf };
}

export async function generateMetadata({ params, searchParams }: PageProps) {
  const [{ year: yearParam }, { test }] = await Promise.all([params, searchParams]);
  const year = parseInt(yearParam, 10);
  if (!(await isTestPreview(year, test))) return {};
  return {
    title: testPreviewTitle(`Výsledky ročníku ${year}`),
    robots: { index: false, follow: false },
  };
}

type ResultWithRels = Prisma.ResultGetPayload<{
  include: {
    category: { select: { name: true; sex: true } };
    club: { select: { name: true } };
  };
}>;

type ResultRow = ResultWithRels & {
  _clubName: string;
  _clubSlug: string | null;
  _birthYear: string;
  _catRank?: number;
};

export default async function ResultsYearPage({ params, searchParams }: PageProps) {
  const [{ locale: requestedLocale, year: yearParam }, { test }] = await Promise.all([
    params,
    searchParams,
  ]);
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);

  const year = parseInt(yearParam, 10);
  // Stínový ročník testovacího režimu (≥ 9000) nikdy veřejně – jen testovací náhled (?test=1)
  // pro přihlášeného s přístupem k Den závodu během běžícího testu.
  const preview = await isTestPreview(year, test);
  if (!isPublicYear(year) && !preview) notFound();

  // Brána zveřejnění: ostrý ročník jen s řádky `mcvv_time` (vzniknou až zveřejněním po kontrole
  // hlavním rozhodčím), test jen po zveřejnění v běhu testu (ověřeno v `isTestPreview`).
  if (
    !preview &&
    !officialResultsVisible({
      test: false,
      existingResults: await prisma.result.count({ where: { year } }),
    })
  ) {
    notFound();
  }

  // Full results for the year
  const testData = preview ? await testPreviewResults(year) : null;
  // DNF (#538): pod klasifikovanými, bez pořadí a času; do počtu účastníků se nepočítá.
  const dnfRows = testData ? testData.dnf : await loadDnfRows({ year });
  const rawResults = testData
    ? testData.rows
    : await prisma.result.findMany({
        where: { year },
        orderBy: { time: "asc" },
        include: {
          category: {
            select: { name: true, sex: true },
          },
          club: {
            select: { name: true },
          },
          runner: { select: { name: true } },
        },
      });

  // Club by id (#104): name of the edition; a merged id shows the main id's name.
  // cached club names ("stats" tag, the same index as /kluby), not all of cis_klub per view
  const clubs = createClubResolver(await getClubIndex());
  const results: ResultRow[] = rawResults.map(({ runner, ...r }) => ({
    ...r,
    runnerName: runnerNameFor("results", r.runnerName, runner?.name),
    _clubName: clubs.display(r.clubId, r.year, r.club?.name || r.clubName),
    _clubSlug: clubs.resolve(r.clubId, r.year, r.club?.name || r.clubName)?.slug ?? null,
    _birthYear: r.runnerId ? r.runnerId.substring(0, 4) : "—",
  })) as ResultRow[];

  const total = results.length;
  const dnfByCat = new Map<string, YearDnfRow[]>();
  for (const row of dnfRows) {
    dnfByCat.set(row.categoryId, [...(dnfByCat.get(row.categoryId) ?? []), row]);
  }
  // Státní příslušnost (#200): vlaječka u zahraničních běžců (stejně jako archiv výsledků).
  const nationalities = await loadNationalityMap(
    [...results.map((r) => r.runnerId), ...dnfRows.map((r) => r.runnerId)],
    { foreignOnly: true },
  );

  // Edition info (weather, temp)
  const editionInfo = await prisma.edition.findFirst({
    where: {
      date: {
        gte: new Date(year, 0, 1),
        lt: new Date(year + 1, 0, 1),
      },
    },
    select: {
      date: true,
      weather: true,
      temp: true,
      weatherKind: true,
      courseTags: true,
    },
  });

  // Compute category ranks (1-based within category, ties share rank)
  const catGroups: Record<string, ResultRow[]> = {};
  results.forEach((r) => {
    const key = r.categoryId;
    if (!catGroups[key]) catGroups[key] = [];
    catGroups[key].push(r);
  });
  Object.values(catGroups).forEach((group) => {
    group.sort((a, b) => a.time - b.time);
    let rank = 1;
    for (let i = 0; i < group.length; i++) {
      if (i > 0 && group[i].time !== group[i - 1].time) {
        rank = i + 1;
      }
      group[i]._catRank = rank;
    }
  });

  // Ordered categories
  const allCats = await prisma.category.findMany({ orderBy: { sort: "asc" } });
  const usedCatIds = new Set([
    ...results.map((r) => r.categoryId),
    ...dnfRows.map((r) => r.categoryId),
  ]);
  const orderedCats = allCats.filter((c) => usedCatIds.has(c.id));

  // odznak TR (Q165): kdo v ročníku překonal rekord své kategorie nebo absolutní
  const setters = (await getRecordSettersByYear())[year] ?? {};
  const catNames = new Map(allCats.map((c) => [c.id, c.name]));
  const recordT = await getTranslations({ locale, namespace: "Record" });
  const recordOf = (runnerId: string) => {
    const cats = setters[runnerId];
    if (!cats?.length) return null;
    return recordT("finalTitle", { cats: cats.map((id) => catNames.get(id) ?? id).join(", ") });
  };

  const teamYear = await getYearTeamCompetition(year);
  const announcement = await loadTeamAnnouncement(year);
  const announcementCompare =
    announcement && teamYear
      ? announcementDiff(announcement.official, teamYear.competition.official)
      : null;

  const isCs = locale === "cs";
  // de/pl/uk (#273) use the ResultsArchive messages; cs/en keep their original wording.
  const translated = locale !== "cs" && locale !== "en";

  const home = await getTranslations({ locale, namespace: "Home" });
  const t = await getTranslations({ locale, namespace: "ResultsArchive" });
  const weatherT = await getTranslations({ locale, namespace: "Weather" });
  const teamsT = await getTranslations({ locale, namespace: "Teams" });
  const title = translated
    ? t("fullResults", { year })
    : isCs
      ? `Výsledky ročníku ${year}`
      : `Results ${year}`;
  const subtitle = translated
    ? t("participants", { count: total })
    : isCs
      ? `${total} účastníků`
      : `${total} participants`;
  const labels: McvvResultsTableLabels = {
    name: t("colName"),
    birth: t("colBirth"),
    birthShort: t("colBirthShort"),
    club: t("colClub"),
    category: t("colCategory"),
    split1: t("colSplit1"),
    split2: t("colSplit2"),
    split1Short: t("split1Short"),
    split2Short: t("split2Short"),
    time: t("colTime"),
    empty: t("empty"),
  };
  const brand = home.raw("brand") as McvvHomepageContent["brand"];
  const nav = home.raw("nav") as McvvHomepageContent["nav"];
  const footer = withFooterYear(home.raw("footer") as McvvHomepageContent["footer"], year);

  return (
    <main className="min-h-screen bg-race-deep text-foreground">
      <McvvPublicNavbar content={{ brand, nav }} variant="solid" />
      <HighlightHashedRow />
      <div className="px-4 py-12 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-5xl">
          <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[2px] text-race-accent">
                {translated
                  ? t("eyebrow")
                  : isCs
                    ? "05 — Výsledky a historie"
                    : "05 — Results and history"}
              </p>
              <h1
                className={`mt-2 font-display text-5xl font-bold${preview ? " rounded bg-amber-400/40 shadow-[0_0_0_0.15em_rgb(251_191_36_/_0.4)]" : ""}`}
                data-preview={preview || undefined}
              >
                {title}
              </h1>
              <p className="mt-1 text-lg text-race-muted">{subtitle}</p>
              {editionInfo && (
                <>
                  {editionInfo.date && (
                    <p className="mt-1 text-sm text-race-muted">
                      {isCs ? "Datum: " : ""}
                      {new Date(editionInfo.date).toLocaleDateString(intlTag(locale), {
                        weekday: "long",
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                    </p>
                  )}
                  <p className="mt-1 text-sm text-race-muted">
                    {t("weatherLine", {
                      line:
                        formatWeatherLine(weatherView(editionInfo), (key) => weatherT(key)) || "—",
                    })}
                  </p>
                </>
              )}
            </div>

            <div className="flex gap-3">
              <DownloadResultsButton year={year} preview={preview} />
              <NextLink
                href={`/${locale}/results`}
                className="inline-flex items-center rounded-md border border-race-line/60 px-4 py-2 text-sm font-semibold hover:bg-race-forest"
              >
                {translated ? t("title") : isCs ? "Přehled ročníků" : "All years"}
              </NextLink>
              <NextLink
                href={`/${locale}/statistiky`}
                className="inline-flex items-center rounded-md border border-race-line/60 px-4 py-2 text-sm font-semibold hover:bg-race-forest"
              >
                {t("stats")}
              </NextLink>
              <NextLink
                href={`/${locale}/`}
                className="inline-flex items-center rounded-md border border-race-line/60 px-4 py-2 text-sm font-semibold hover:bg-race-forest"
              >
                ← {translated ? t("home") : isCs ? "Domů" : "Home"}
              </NextLink>
            </div>
          </div>

          {/* Category navigation buttons */}
          <div className="mb-3 flex flex-wrap gap-1">
            {teamYear ? (
              <a
                href="#soutez-tymu"
                className="rounded border border-race-accent/60 px-2 py-0.5 text-xs font-semibold text-race-accent transition hover:bg-race-forest"
              >
                {teamsT("title")}
              </a>
            ) : null}
            {orderedCats.map((cat) => (
              <a
                key={cat.id}
                href={`#cat-${cat.id}`}
                className="rounded border border-race-line/50 px-2 py-0.5 text-xs transition hover:bg-race-forest hover:border-race-accent"
              >
                {cat.name}
              </a>
            ))}
          </div>

          {/* Results display - always by categories */}
          <div className="overflow-hidden rounded-lg border border-race-line/50 bg-race-surface">
            {orderedCats.map((cat) => {
              const group = (catGroups[cat.id] || []).sort((a, b) => a.time - b.time);
              const dnfGroup = dnfByCat.get(cat.id) ?? [];
              if (group.length === 0 && dnfGroup.length === 0) return null;
              return (
                <McvvResultsGroup
                  id={`cat-${cat.id}`}
                  key={cat.id}
                  className="mb-6 last:mb-0"
                  title={`${cat.name} (${group.length})`}
                  anchorRows
                  desktopLeading="normal"
                  labels={labels}
                  rows={[
                    ...group.map((r): McvvResultsTableRow => ({
                      key: `${r.year}-${r.runnerId}`,
                      runnerId: r.runnerId,
                      runnerName: r.runnerName,
                      nationality: nationalities.get(r.runnerId) ?? null,
                      rank: r._catRank,
                      birthYear: r._birthYear,
                      club: r._clubName,
                      clubSlug: r._clubSlug,
                      split1: null,
                      split2: null,
                      time: r.time,
                      record: recordOf(r.runnerId),
                    })),
                    ...dnfGroup.map((r): McvvResultsTableRow => ({
                      key: `${r.year}-${r.runnerId}-dnf`,
                      runnerId: r.runnerId,
                      runnerName: runnerNameFor("results", r.runnerName, r.currentName),
                      nationality: nationalities.get(r.runnerId) ?? null,
                      rank: undefined,
                      birthYear: r.runnerId.substring(0, 4),
                      club: clubs.display(r.clubId, r.year, r.clubName ?? ""),
                      clubSlug: clubs.resolve(r.clubId, r.year, r.clubName ?? "")?.slug ?? null,
                      split1: null,
                      split2: null,
                      time: null,
                      dnf: true,
                      record: null,
                    })),
                  ]}
                />
              );
            })}
          </div>

          {announcement ? (
            <div
              className="mt-10 rounded-lg border border-race-line/55 bg-race-surface px-4 py-3 text-sm"
              data-testid="team-announcement"
            >
              <p className="font-display font-semibold text-foreground dark:text-white">
                {teamsT("announcedAt")}
              </p>
              <ol className="mt-2 space-y-1 text-race-muted">
                {announcement.official.map((row, index) => (
                  <li key={`${row.team}-${index}`}>
                    {row.rank}. {row.team} — {teamsT("pointsAbbr", { points: row.points })}
                  </li>
                ))}
              </ol>
              {announcementCompare?.changed ? (
                <p className="mt-2 font-medium text-race-accent">{teamsT("announcedVsOfficial")}</p>
              ) : null}
            </div>
          ) : null}

          {teamYear ? (
            <McvvTeamStandings
              year={year}
              competition={teamYear.competition}
              copy={teamStandingsCopy(teamsT)}
            />
          ) : null}

          {/* Floating back to top */}
          <a
            href="#"
            className="fixed bottom-4 right-4 z-50 flex h-10 w-10 items-center justify-center rounded-full bg-race-accent-solid text-white shadow-lg transition hover:bg-race-accent-solid-hover"
            aria-label="Nahoru"
          >
            ↑
          </a>
        </div>
      </div>
      <McvvFooter content={{ brand, footer }} />
    </main>
  );
}

export function generateStaticParams() {
  // Will be dynamic in practice, but can pre-render recent years if wanted.
  // For now dynamic.
  return [];
}

export const dynamic = "force-dynamic";
