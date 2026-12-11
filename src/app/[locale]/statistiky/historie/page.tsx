import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AutoSubmitSelect } from "@/components/molecules/auto-submit-select";
import {
  ClubLink,
  HistoryFilterForm,
  PaginationLinks,
  RunnerNameLink,
  SortableColumnHeader,
  STATS_OVERVIEW_SLUG,
  StatsNav,
  withClubsNavItem,
  withHistoryNavItem,
} from "@/components/molecules";
import { McvvPublicNavbar } from "@/components/organisms";
import type { McvvHomepageContent } from "@/components/templates";
import { Link, type Locale } from "@/i18n/routing";
import {
  computeHistory,
  formatGap,
  hasActiveFilters,
  HISTORY_DEFAULT_DIRECTION,
  HISTORY_PER_PAGE,
  HISTORY_QUERY_MAX_LENGTH,
  historyQueryParams,
  parseHistoryQuery,
  type HistoryGroup,
  type HistoryQuery,
  type HistorySex,
  type HistorySort,
  type RawSearchParams,
} from "@/lib/stats/history-core";
import { getHistoryDataset } from "@/lib/stats/history-query";
import { STAT_SLUGS } from "@/lib/stats/core";
import { paginate } from "@/lib/site/pagination";
import { formatRaceTime, cn } from "@/lib/utils";

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<RawSearchParams>;
}>;

/** Rychlé věkové skupiny odpovídají kategoriím závodu; chybějící mez = konec rozsahu dat. */
const AGE_GROUPS: readonly { from?: number; to?: number }[] = [
  { to: 14 },
  { from: 15, to: 18 },
  { from: 19, to: 39 },
  { from: 40, to: 49 },
  { from: 50, to: 59 },
  { from: 60, to: 69 },
  { from: 70 },
];

const PATHNAME = "/statistiky/historie" as const;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "Stats" });
  return {
    title: t("historie.title"),
    description: t("historie.intro", { editions: 34, from: 1993, to: 2026 }),
  };
}

const pill =
  "inline-flex items-center whitespace-nowrap rounded-full border font-display font-semibold transition";
const pillIdle =
  "border-race-line/70 bg-race-surface/60 text-race-muted hover:border-race-accent hover:text-race-accent";
const pillActive = "border-race-accent bg-race-accent-solid text-white";
const selectClass =
  "h-10 w-full rounded-md border border-race-line bg-race-surface px-3 text-sm font-normal text-foreground";

export default async function StatsHistoryPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  const raw = await searchParams;

  const [home, stats, dataset] = await Promise.all([
    getTranslations({ locale, namespace: "Home" }),
    getTranslations({ locale, namespace: "Stats" }),
    getHistoryDataset(),
  ]);
  const t = (key: string, values?: Record<string, string | number>) =>
    stats(`historie.${key}`, values);

  const query = parseHistoryQuery(raw, dataset);
  const result = computeHistory(dataset, query);
  const editions = new Set(dataset.rows.map((row) => row.year)).size;

  /** Odkaz na stránku se změněným stavem; změna filtrů, řazení nebo zobrazení vrací na 1. stranu. */
  const href = (next: Partial<HistoryQuery>, keepPages = false) => {
    const merged: HistoryQuery = {
      ...query,
      ...(keepPages ? {} : { pageMen: 1, pageWomen: 1 }),
      ...next,
    };
    return { pathname: PATHNAME, query: historyQueryParams(merged, dataset) };
  };

  const defaults = {
    od: dataset.yearMin,
    do: dataset.yearMax,
    vek_od: dataset.ageMin,
    vek_do: dataset.ageMax,
  };
  const filtersActive = hasActiveFilters(query, dataset);
  const years = Array.from(
    { length: dataset.yearMax - dataset.yearMin + 1 },
    (_, index) => dataset.yearMin + index,
  );
  const ages = Array.from(
    { length: dataset.ageMax - dataset.ageMin + 1 },
    (_, index) => dataset.ageMin + index,
  );

  const columnLabel: Record<HistorySort, string> = {
    cas: t("colTime"),
    bezec: t("colRunner"),
    klub: t("colClub"),
    rok: t("colYear"),
    vek: t("colAge"),
  };
  const directionLabel = (direction: "asc" | "desc") =>
    direction === "asc" ? t("ascending") : t("descending");
  const sortHeader = (sort: HistorySort, align: "left" | "right" = "left", className?: string) => {
    const active = query.sort === sort;
    const nextDirection = active
      ? query.direction === "asc"
        ? "desc"
        : "asc"
      : HISTORY_DEFAULT_DIRECTION[sort];
    return (
      <SortableColumnHeader
        label={columnLabel[sort]}
        href={href({ sort, direction: nextDirection })}
        active={active}
        direction={active ? query.direction : undefined}
        align={align}
        className={className}
        ariaLabel={
          active
            ? t("sortedBy", {
                column: columnLabel[sort],
                direction: directionLabel(query.direction),
              })
            : t("sortBy", { column: columnLabel[sort] })
        }
      />
    );
  };

  const groups: { sex: HistorySex; title: string; group: HistoryGroup; page: number }[] = [
    { sex: "M", title: stats("men"), group: result.men, page: query.pageMen },
    { sex: "F", title: stats("women"), group: result.women, page: query.pageWomen },
  ];
  const countLabel = (count: number) =>
    query.view === "nejlepsi" ? t("countRunners", { count }) : t("countResults", { count });
  const headerCell = "py-2 pr-4";
  const numeric = "py-2 pr-4 tabular-nums whitespace-nowrap";

  return (
    <main className="min-h-screen bg-race-deep text-foreground">
      <McvvPublicNavbar
        content={{
          brand: home.raw("brand") as McvvHomepageContent["brand"],
          nav: home.raw("nav") as McvvHomepageContent["nav"],
        }}
        variant="solid"
      />
      <section className="px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="flex items-center gap-3">
            <span className="h-0.5 w-7 bg-race-accent" />
            <p className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-race-accent">
              {stats("eyebrow")}
            </p>
          </div>
          <h1 className="mt-5 font-display text-4xl font-bold text-foreground dark:text-white sm:text-5xl">
            {t("title")}
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-race-muted">
            {t("intro", { editions, from: dataset.yearMin, to: dataset.yearMax })}
          </p>

          <StatsNav
            current="historie"
            ariaLabel={stats("navLabel")}
            items={withHistoryNavItem(
              withClubsNavItem(
                [
                  { slug: STATS_OVERVIEW_SLUG, label: stats("overview.nav") },
                  ...STAT_SLUGS.map((item) => ({ slug: item, label: stats(`${item}.nav`) })),
                ],
                stats("overview.clubsNav"),
              ),
              stats("historie.nav"),
            )}
          />

          <HistoryFilterForm
            method="get"
            role="search"
            aria-label={t("filtersLabel")}
            data-testid="history-filters"
            className="mt-8 rounded-lg border border-race-line/60 bg-race-surface/40 p-4 sm:p-5"
          >
            {query.view === "nejlepsi" ? (
              <input type="hidden" name="zobrazeni" value="nejlepsi" />
            ) : null}
            {query.sort !== "cas" ? <input type="hidden" name="razeni" value={query.sort} /> : null}
            {query.direction !== HISTORY_DEFAULT_DIRECTION[query.sort] ? (
              <input
                type="hidden"
                name="smer"
                value={query.direction === "asc" ? "vzestupne" : "sestupne"}
              />
            ) : null}
            {query.sex === "F" ? <input type="hidden" name="pohlavi" value="zeny" /> : null}

            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-1 font-display text-xs font-semibold uppercase tracking-wide text-race-dim">
                {t("viewLabel")}
              </span>
              {(["vsechny", "nejlepsi"] as const).map((view) => (
                <Link
                  key={view}
                  href={href({ view })}
                  aria-current={query.view === view ? "true" : undefined}
                  className={cn(
                    pill,
                    "h-9 px-4 text-sm",
                    query.view === view ? pillActive : pillIdle,
                  )}
                >
                  {view === "vsechny" ? t("viewAll") : t("viewBest")}
                </Link>
              ))}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
              {(
                [
                  ["od", t("yearFrom"), years, query.yearFrom],
                  ["do", t("yearTo"), years, query.yearTo],
                  ["vek_od", t("ageFrom"), ages, query.ageFrom],
                  ["vek_do", t("ageTo"), ages, query.ageTo],
                ] as const
              ).map(([name, label, options, value]) => (
                <label
                  key={name}
                  className="flex flex-col gap-1 font-display text-xs font-semibold uppercase tracking-wide text-race-dim"
                >
                  {label}
                  <AutoSubmitSelect
                    name={name}
                    defaultValue={String(value)}
                    data-default={String(defaults[name])}
                    className={selectClass}
                  >
                    {options.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </AutoSubmitSelect>
                </label>
              ))}
              <label className="col-span-2 flex flex-col gap-1 font-display text-xs font-semibold uppercase tracking-wide text-race-dim md:col-span-1">
                {t("search")}
                <span className="flex gap-2">
                  <input
                    type="search"
                    name="q"
                    data-default=""
                    defaultValue={query.q}
                    placeholder={t("searchPlaceholder")}
                    maxLength={HISTORY_QUERY_MAX_LENGTH}
                    autoComplete="off"
                    enterKeyHint="search"
                    className={cn(selectClass, "min-w-0 flex-1")}
                  />
                  <button
                    type="submit"
                    className="h-10 shrink-0 rounded-md bg-race-accent-solid px-3 font-display text-sm font-semibold normal-case tracking-normal text-white"
                  >
                    {t("searchButton")}
                  </button>
                </span>
              </label>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="mr-1 text-xs text-race-dim">{t("groupsLabel")}</span>
              {AGE_GROUPS.map((group) => {
                const from = group.from ?? dataset.ageMin;
                const to = group.to ?? dataset.ageMax;
                const active = query.ageFrom === from && query.ageTo === to;
                const label =
                  group.from === undefined
                    ? t("groupUnder", { to })
                    : group.to === undefined
                      ? t("groupOver", { from })
                      : t("groupRange", { from, to });
                return (
                  <Link
                    key={label}
                    href={href({ ageFrom: from, ageTo: to })}
                    aria-current={active ? "true" : undefined}
                    className={cn(pill, "h-7 px-3 text-xs", active ? pillActive : pillIdle)}
                  >
                    {label}
                  </Link>
                );
              })}
              {filtersActive ? (
                <Link
                  href={href({
                    yearFrom: dataset.yearMin,
                    yearTo: dataset.yearMax,
                    ageFrom: dataset.ageMin,
                    ageTo: dataset.ageMax,
                    q: "",
                  })}
                  className="ml-1 text-xs font-semibold text-race-accent hover:underline"
                >
                  {t("reset")}
                </Link>
              ) : null}
              <span className="ml-auto text-xs text-race-dim">{t("ageNote")}</span>
            </div>
          </HistoryFilterForm>

          <nav
            aria-label={t("sexSwitch")}
            className="mt-6 grid grid-cols-2 gap-2 md:hidden"
            data-testid="history-sex-switch"
          >
            {groups.map(({ sex, title, group }) => (
              <Link
                key={sex}
                href={href({ sex }, true)}
                aria-current={query.sex === sex ? "true" : undefined}
                className={cn(
                  pill,
                  "h-10 justify-center px-4 text-sm",
                  query.sex === sex ? pillActive : pillIdle,
                )}
              >
                {t("tabLabel", { label: title, count: group.total })}
              </Link>
            ))}
          </nav>

          {groups.map(({ sex, title, group, page }) => {
            const slice = paginate(group.rows, page, HISTORY_PER_PAGE);
            const pageKey = sex === "M" ? "pageMen" : "pageWomen";
            return (
              <section
                key={sex}
                data-testid={`history-${sex === "M" ? "men" : "women"}`}
                className={cn("mt-10", query.sex === sex ? "block" : "hidden md:block")}
              >
                <h2 className="font-display text-2xl font-semibold text-foreground dark:text-white">
                  {title}
                </h2>
                <p className="mt-1 text-sm text-race-muted" aria-live="polite">
                  {slice.total === 0
                    ? t("empty")
                    : `${countLabel(slice.total)} · ${t("shown", { from: slice.from, to: slice.to })}`}
                </p>

                {slice.total > 0 ? (
                  <>
                    {/* Tablet a desktop: všechny sloupce. */}
                    <div className="mt-4 hidden overflow-x-auto md:block">
                      <table className="w-full border-collapse text-left text-sm">
                        <thead>
                          <tr className="border-b border-race-line text-xs font-semibold uppercase tracking-wide text-race-dim">
                            <th className={cn(headerCell, "whitespace-nowrap")}>{t("colRank")}</th>
                            {sortHeader("bezec")}
                            {sortHeader("klub")}
                            {sortHeader("rok")}
                            {sortHeader("vek")}
                            <th className={headerCell}>{t("colCategory")}</th>
                            {sortHeader("cas")}
                            <th className={headerCell}>{t("colGap")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {slice.items.map((row) => (
                            <tr
                              key={`${row.year}-${row.runnerId}`}
                              className="border-b border-race-line/40"
                            >
                              <td className="py-2 pr-4 tabular-nums text-race-muted">{row.rank}</td>
                              <td className="py-2 pr-4">
                                <RunnerNameLink id={row.runnerId} name={row.name} />
                              </td>
                              <td className="py-2 pr-4">
                                <ClubLink slug={row.clubSlug ?? undefined} name={row.club} />
                              </td>
                              <td className={numeric}>{row.year}</td>
                              <td className={numeric}>{row.age ?? "—"}</td>
                              <td className="py-2 pr-4 text-race-muted">{row.category}</td>
                              <td
                                className={cn(numeric, "font-display font-bold text-race-accent")}
                              >
                                {formatRaceTime(row.time)}
                              </td>
                              <td className={cn(numeric, "text-race-muted")}>
                                {formatGap(row.gap)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobil: jméno + čas, pod tím klub · ročník · věk · kategorie. */}
                    <div className="mt-4 md:hidden">
                      <table className="w-full border-collapse text-left text-sm">
                        <thead>
                          <tr className="border-b border-race-line text-xs font-semibold uppercase tracking-wide text-race-dim">
                            <th className="py-2 pr-2">{t("colRankShort")}</th>
                            {sortHeader("bezec")}
                            {sortHeader("cas", "right")}
                            <th className="py-2 text-right">
                              <span className="sr-only">{t("colGap")}</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {slice.items.map((row) => (
                            <tr
                              key={`${row.year}-${row.runnerId}`}
                              className="border-b border-race-line/40 align-top"
                            >
                              <td className="py-2 pr-2 tabular-nums text-race-muted">
                                {row.rank}.
                              </td>
                              <td className="py-2 pr-2">
                                <RunnerNameLink id={row.runnerId} name={row.name} />
                                <span className="mt-0.5 block text-xs leading-5 text-race-muted">
                                  {[
                                    row.club,
                                    String(row.year),
                                    row.age === null ? null : t("ageYears", { age: row.age }),
                                    row.category,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </span>
                              </td>
                              <td className="py-2 pr-2 text-right font-display font-bold tabular-nums text-race-accent">
                                {formatRaceTime(row.time)}
                              </td>
                              <td className="py-2 text-right text-xs tabular-nums text-race-muted">
                                {formatGap(row.gap)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : null}

                <PaginationLinks
                  page={slice.page}
                  pageCount={slice.pageCount}
                  hrefFor={(next) => href({ [pageKey]: next }, true)}
                  labels={{
                    nav: `${t("pages")} – ${title}`,
                    previous: t("previous"),
                    next: t("next"),
                    page: (n) => t("page", { page: n }),
                  }}
                />
              </section>
            );
          })}

          <p className="mt-10">
            <Link
              href="/"
              className="font-medium text-race-accent underline-offset-2 hover:underline"
            >
              {stats("back")}
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}

export const dynamic = "force-dynamic";
