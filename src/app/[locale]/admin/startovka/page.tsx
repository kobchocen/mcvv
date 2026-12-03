import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Flag, Lock, LockOpen, StickyNote } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AutoSubmitSelect } from "@/components/molecules/auto-submit-select";
import { ClubLink, SortableColumnHeader } from "@/components/molecules";
import { Button } from "@/components/ui/button";
import {
  applyStartListProposal,
  setStartBib,
  swapStartBibs,
  toggleStartLock,
} from "@/lib/admin/startlist";
import {
  START_LIST_NO_CLUB,
  applyStartListTableView,
  nextStartListTableDirection,
  parseStartListCategoryFilter,
  parseStartListClubFilter,
  parseStartListTableDirection,
  parseStartListTableSort,
  startListCategoryOptions,
  startListClubOptions,
  startListNoteText,
  startListTableDirectionQuery,
  type StartListTableDirection,
  type StartListTableItem,
  type StartListTableSort,
} from "@/lib/admin/startlist-table-core";
import { getAccess, requireSection } from "@/lib/admin/access";
import { McvvAdminSectionFrame } from "@/components/organisms/mcvv-admin-section-frame";
import {
  specialCheckState,
  specialCheckText,
  specialStartChecks,
  specialStartPartnerText,
} from "@/lib/admin/special-start-view";
import { specialRangeText } from "@/lib/race/special-start";
import { getSiteSettings, startlistDrawConfirmed } from "@/lib/settings/site";
import { formatInterval } from "@/lib/race/start-settings";
import {
  checkStartList,
  outsideCategory,
  reserveSummary,
  type StartListIssue,
} from "@/lib/race/startlist-check";
import { generateStartList, type GeneratorWarning } from "@/lib/race/startlist-generator";
import { startListProposalLock } from "@/lib/race/startlist-proposal-lock";
import {
  buildGeneratorInput,
  inputFingerprint,
  latestEditionYear,
  loadAdminStartRows,
  loadStartSettings,
  type AdminStartRow,
} from "@/lib/race/startlist-load";
import {
  formatClock,
  showsOrganizerZeroInHeader,
  startSecondsForBib,
  startTimeForBib,
  withOrganizerZeroLine,
} from "@/lib/race/start-time";
import { cn, formatRaceTime } from "@/lib/utils";
import { Link, type Locale } from "@/i18n/routing";

type SearchParams = {
  rok?: string;
  navrh?: string;
  kat?: string;
  q?: string;
  klub?: string;
  razeni?: string;
  smer?: string;
  ok?: string;
  n?: string;
  chyba?: string;
  mimo?: string;
  bezec?: string;
  cislo?: string;
  drzi?: string;
  spec?: string;
  duvod?: string;
};

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "Admin" });
  return { title: t("navStartList") };
}

const card = "border border-race-line/55 bg-race-surface p-4 sm:p-5";
const cardTitle = "font-display text-lg font-semibold text-foreground dark:text-white";
const smallInput = "h-9 border border-race-line bg-race-surface px-2 text-sm";
const linkButton = "font-semibold text-race-accent hover:underline";
const outsideBadge =
  "ml-2 rounded-full border border-race-line px-1.5 text-[0.6875rem] font-normal text-race-muted";

export default async function AdminStartListPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  await requireSection("startlist.list", "read");
  const t = await getTranslations({ locale, namespace: "StartAdmin" });
  const specialT = await getTranslations({ locale, namespace: "SpecialStart" });
  const navCopy = await getTranslations({ locale, namespace: "AdminSectionNav" });
  const access = await getAccess();
  const query = await searchParams;
  const parsedYear = Number.parseInt(query.rok ?? "", 10);
  const year =
    Number.isInteger(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100
      ? parsedYear
      : await latestEditionYear();

  const [settings, allRows, site] = await Promise.all([
    loadStartSettings(year),
    loadAdminStartRows(year),
    getSiteSettings(),
  ]);
  const { model, champions, ranges } = settings;
  const rows = allRows.filter((row) => !row.cancelled || row.bib != null);
  const byId = new Map(allRows.map((row) => [row.runnerId, row]));
  const nameOf = (id: string | undefined) => (id ? (byId.get(id)?.name ?? id) : "");
  const categoryName = new Map(settings.categories.map((c) => [c.id, c.name]));
  const rangeOf = new Map(ranges.map((r) => [r.categoryId, r]));
  const championBibs = new Set([champions.men, champions.women].filter((b) => b != null));

  const issues = checkStartList(
    model,
    allRows.map((row) => ({ ...row, specialKind: row.special?.kind ?? null })),
  );
  const specialChecks = specialStartChecks(model, allRows);
  const specialCount = allRows.filter((row) => row.special).length;
  const reserve = reserveSummary(
    model,
    ranges,
    champions,
    allRows.filter((row) => !row.cancelled && row.bib != null).map((row) => row.bib!),
  );
  const valid = allRows.filter((row) => row.valid);
  const withBib = valid.filter((row) => row.bib != null).length;

  // Po potvrzení losování je návrh zakázaný (UI i server action); náhled se ani nepočítá.
  const proposalLock = startListProposalLock(site, year);
  const proposalLocked = proposalLock.locked;
  const drawHidden = !site.startlistPublished && startlistDrawConfirmed(site, year);
  const showProposal = query.navrh === "1" && !proposalLocked;
  const input = showProposal ? await buildGeneratorInput(year, settings, allRows) : null;
  const proposal = input ? generateStartList(input) : null;
  const fingerprint = input ? inputFingerprint(input) : "";

  // Filtr a řazení tabulky.
  const tableRows: StartListTableItem[] = rows.map((row) => ({
    runnerId: row.runnerId,
    name: row.name,
    birthYear: row.birthYear,
    clubId: row.clubId,
    clubName: row.clubName,
    categoryId: row.categoryId,
    categoryName: row.categoryName,
    registrationId: row.registrationId,
    bib: row.bib,
    startSeconds: startSecondsForBib(model, row.bib),
    lastYearTime: row.lastYearTime,
    personalBest: row.personalBest,
    locked: row.locked,
    note: row.note,
    registrationNote: row.registrationNote,
    specialKind: row.special?.kind ?? null,
  }));
  const category = parseStartListCategoryFilter(query.kat, tableRows);
  const club = parseStartListClubFilter(query.klub, tableRows);
  const search = (query.q ?? "").trim();
  const sort = parseStartListTableSort(query.razeni);
  const direction = parseStartListTableDirection(query.smer, sort);
  const smerQuery = startListTableDirectionQuery(sort, direction);
  const visibleItems = applyStartListTableView(tableRows, {
    categoryId: category,
    club,
    q: search,
    sort,
    direction: query.smer,
  });
  const rowById = new Map(rows.map((row) => [row.runnerId, row]));
  const visible = visibleItems.map((item) => rowById.get(item.runnerId)!);
  const categoryOptions = startListCategoryOptions(tableRows, settings.categories);
  const clubOptions = startListClubOptions(tableRows);
  const listHref = (
    next: {
      sort?: StartListTableSort;
      direction?: StartListTableDirection;
    } = {},
  ) => {
    const nextSort = next.sort ?? sort;
    const nextDir = next.direction ?? direction;
    const params: Record<string, string> = { rok: String(year) };
    if (category) params.kat = category;
    if (club) params.klub = club;
    if (search) params.q = search;
    if (nextSort !== "cislo") params.razeni = nextSort;
    const smer = startListTableDirectionQuery(nextSort, nextDir);
    if (smer) params.smer = smer;
    return { pathname: "/admin/startovka" as const, query: params };
  };
  const columnLabel: Record<StartListTableSort, string> = {
    cislo: t("colBib"),
    cas: t("colTime"),
    jmeno: t("colName"),
    rocnik: t("colBirth"),
    klub: t("colClub"),
    prihlaska: t("colRegistration"),
    kategorie: t("colCategory"),
    spec: t("colSpecial"),
    nasazeni: t("colLastYear"),
    or: t("colBest"),
    zamek: t("colLock"),
    poznamka: t("colNote"),
  };
  const sortHeader = (column: StartListTableSort, className?: string) => {
    const label = columnLabel[column];
    const active = sort === column;
    return (
      <SortableColumnHeader
        label={label}
        href={listHref({
          sort: column,
          direction: nextStartListTableDirection(column, sort, direction),
        })}
        active={active}
        direction={active ? direction : undefined}
        className={cn("[&_a]:py-1.5 [&_a]:pr-2", className)}
        ariaLabel={
          active
            ? t("sortedByColumn", {
                column: label,
                direction: direction === "asc" ? t("sortAscending") : t("sortDescending"),
              })
            : t("sortByColumn", { column: label })
        }
      />
    );
  };

  const issueText = (issue: StartListIssue): string => {
    switch (issue.code) {
      case "duplicate":
        return t("issueDuplicate", {
          bib: issue.bib,
          names: issue.runnerIds.map(nameOf).join(", "),
        });
      case "invalidWithBib":
        return t("issueInvalidWithBib", { bib: issue.bib, name: nameOf(issue.runnerId) });
      case "missingBib":
        return t("issueMissingBib", { name: nameOf(issue.runnerId) });
      case "specOutsideRange":
        return t("issueSpecOutsideRange", {
          kind: specialT(`kind_${issue.kind}`),
          range: specialRangeText(model, issue.kind),
          names: issue.runnerIds
            .map((id) => `${nameOf(id)} (${byId.get(id)?.bib ?? "—"})`)
            .join(", "),
        });
    }
  };
  const warningText = (warning: GeneratorWarning): string => {
    switch (warning.code) {
      case "shortage":
        return t("warnShortage", warning);
      case "noRange":
        return t("warnNoRange", warning);
      case "lockedDuplicate":
        return t("warnLockedDuplicate", { bib: warning.bib });
      case "championTaken":
        return t("warnChampionTaken", { bib: warning.bib });
      case "specOverflow":
        return t("warnSpecOverflow", {
          kind: specialT(`kind_${warning.kind}`),
          range: specialRangeText(model, warning.kind),
          series: warning.series,
          names: warning.runnerIds.map(nameOf).join(", "),
        });
      case "specPartnerMissing":
        return t("warnSpecPartnerMissing", { name: nameOf(warning.runnerId) });
      case "specApprox":
        return warning.deviation < 0
          ? t("warnSpecNotPlaced", { name: nameOf(warning.runnerId) })
          : t("warnSpecApprox", {
              name: nameOf(warning.runnerId),
              deviation: warning.deviation,
              cause: warning.cause,
            });
      case "specCycle":
        return t("warnSpecCycle", { names: warning.runnerIds.map(nameOf).join(", ") });
    }
  };

  const flash = (() => {
    switch (query.ok) {
      case "bib":
        return query.mimo === "1" ? t("okBibOutside") : t("okBib");
      case "swap":
        return t("okSwap");
      case "lock":
        return t("okLock");
      case "applied":
        return t("okApplied", { n: Number.parseInt(query.n ?? "0", 10) || 0 });
      default:
        return null;
    }
  })();
  const error = (() => {
    switch (query.chyba) {
      case "bib":
        return t("errBib");
      case "duplicate":
        return t("errDuplicate", { bib: query.cislo ?? "", name: nameOf(query.drzi) });
      case "swap":
        return t("errSwap");
      case "swapEmpty":
        return t("errSwapEmpty");
      case "swapDuplicate":
        return t("errSwapDuplicate");
      case "stale":
        return t("errStale");
      case "blocking":
        return t("errBlocking");
      case "published":
        return t("proposeLockedPublished");
      case "drawn":
        return t("proposeLockedDrawn");
      default:
        return null;
    }
  })();
  const duplicateRow = query.chyba === "duplicate" && query.bezec ? byId.get(query.bezec) : null;

  const yearLinks = [year - 1, year, year + 1];
  const editionLink = settings.editionId
    ? ({ pathname: "/admin/rocniky/[id]", params: { id: String(settings.editionId) } } as const)
    : ("/admin/rocniky" as const);

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <McvvAdminSectionFrame
        title={navCopy("title")}
        items={
          access.v2
            ? [
                { id: "rezerva", label: t("reserveHeading") },
                { id: "kontrola", label: t("issuesHeading") },
                { id: "navrh", label: t("proposalHeading") },
                { id: "prohozeni", label: t("swapHeading") },
                { id: "seznam", label: navCopy("startlist") },
              ]
            : null
        }
      >
        <div className="mx-auto max-w-7xl">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h1 className="font-display text-3xl font-bold text-foreground dark:text-white">
              {t("title", { year })}
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={{ pathname: "/admin/startovka/emaily", query: { rok: String(year) } }}
                className="inline-flex h-10 items-center border border-race-line px-4 font-display text-sm font-semibold text-foreground hover:border-race-accent hover:text-race-accent"
                data-testid="startlist-emails"
              >
                {t("emailsLink")}
              </Link>
              <a
                href={`/api/admin/startovka/pdf?rok=${year}&lang=${locale}`}
                className="inline-flex h-10 items-center bg-race-accent-solid px-4 font-display text-sm font-semibold text-white hover:bg-race-accent-solid-hover"
                data-testid="startlist-pdf"
              >
                {t("pdf")}
              </a>
            </div>
          </div>
          <p className="mt-3 flex flex-wrap gap-3 text-sm">
            {yearLinks.map((value) => (
              <Link
                key={value}
                href={{ pathname: "/admin/startovka", query: { rok: String(value) } }}
                className={
                  value === year
                    ? "font-semibold text-race-accent"
                    : "text-race-muted hover:text-foreground"
                }
              >
                {value}
              </Link>
            ))}
          </p>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-race-muted">{t("intro")}</p>
          <p
            className="mt-3 text-sm text-foreground dark:text-white"
            data-testid="startlist-model-line"
          >
            {withOrganizerZeroLine(
              t("modelLine", {
                zero: formatClock(model.zeroSeconds),
                interval: model.intervalSeconds,
                second: model.secondStartFrom,
                men: champions.men ?? "—",
                women: champions.women ?? "—",
              }),
              showsOrganizerZeroInHeader(model, year)
                ? t("organizerZero", {
                    organizerZero: formatClock(model.organizerZeroSeconds),
                  })
                : null,
            )}{" "}
            ·{" "}
            <Link href={editionLink} className={linkButton}>
              {t("editModel")}
            </Link>
          </p>
          {!settings.editionId ? (
            <p className="mt-1 text-sm text-amber-700 dark:text-amber-400">
              {t("noEdition", { year })}
            </p>
          ) : null}
          <p className="mt-1 text-sm">
            <span
              className={
                site.startlistPublished
                  ? "font-semibold text-emerald-700 dark:text-emerald-400"
                  : "text-race-muted"
              }
            >
              {site.startlistPublished
                ? t("published")
                : drawHidden
                  ? t("drawnHidden")
                  : t("unpublished")}
            </span>{" "}
            <Link href="/admin/nastaveni" className={linkButton}>
              {t("publishLink")}
            </Link>
          </p>
          <p className="mt-1 text-sm text-race-muted">
            {t("stats", { valid: valid.length, withBib, withoutBib: valid.length - withBib })} ·{" "}
            <Link
              href={{ pathname: "/admin/prihlasky/spec-starty", query: { rok: String(year) } }}
              className="font-medium text-race-accent hover:underline"
            >
              {specialT("overviewLink", { count: specialCount })}
            </Link>
          </p>

          {flash ? (
            <p
              role="status"
              className="mt-6 border-l-4 border-emerald-600 bg-emerald-600/10 px-3 py-2 text-sm"
            >
              {flash}
            </p>
          ) : null}
          {error ? (
            <div
              role="alert"
              className="mt-6 flex flex-wrap items-center gap-3 border-l-4 border-red-600 bg-red-600/10 px-3 py-2 text-sm"
            >
              <span>{error}</span>
              {duplicateRow?.bib != null && query.cislo ? (
                <form action={swapStartBibs}>
                  <input type="hidden" name="year" value={year} />
                  <input type="hidden" name="bibA" value={duplicateRow.bib} />
                  <input type="hidden" name="bibB" value={query.cislo} />
                  <button type="submit" className={linkButton}>
                    {t("errDuplicateSwap")} ({duplicateRow.bib} ↔ {query.cislo})
                  </button>
                </form>
              ) : null}
            </div>
          ) : null}
          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            <section
              id="rezerva"
              className={cn(card, "scroll-mt-16")}
              data-testid="startlist-reserve"
            >
              <h2 className={cardTitle}>{t("reserveHeading")}</h2>
              <p className="mt-1 text-sm text-race-muted">{t("reserveHint")}</p>
              <ul className="mt-3 grid gap-1 text-sm">
                {reserve.map((item) => (
                  <li key={item.series}>
                    <span className="font-semibold tabular-nums">
                      {t("reserveSeries", {
                        n: item.series,
                        ranges: item.intervals.map(formatInterval).join(", ") || "—",
                      })}
                    </span>
                    {item.used > 0 ? (
                      <span className="text-race-muted">
                        {" "}
                        · {t("reserveUsed", { count: item.used })}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
            <section
              id="kontrola"
              className={cn(card, "scroll-mt-16")}
              data-testid="startlist-issues"
            >
              <h2 className={cardTitle}>{t("issuesHeading")}</h2>
              {issues.length === 0 ? (
                <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-400">
                  {t("issuesNone")}
                </p>
              ) : (
                <ul className="mt-2 grid max-h-48 gap-1 overflow-y-auto text-sm">
                  {issues.map((issue, index) => (
                    <li
                      key={index}
                      className={
                        issue.code === "duplicate"
                          ? "font-semibold text-red-700 dark:text-red-400"
                          : "text-amber-800 dark:text-amber-300"
                      }
                    >
                      {issueText(issue)}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section
            id="navrh"
            className={cn(card, "mt-4 scroll-mt-16")}
            data-testid="startlist-proposal"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className={cardTitle}>{t("proposalHeading")}</h2>
              {showProposal ? (
                <Link
                  href={{ pathname: "/admin/startovka", query: { rok: String(year) } }}
                  className="text-sm text-race-muted hover:underline"
                >
                  {t("proposalCancel")}
                </Link>
              ) : (
                <form method="get">
                  <input type="hidden" name="rok" value={year} />
                  <input type="hidden" name="navrh" value="1" />
                  <Button
                    type="submit"
                    disabled={proposalLocked}
                    aria-describedby={proposalLocked ? "startlist-propose-locked" : undefined}
                    data-testid="startlist-propose"
                    className="h-10 bg-race-accent-solid font-display font-semibold text-white hover:bg-race-accent-solid-hover"
                  >
                    {t("proposeButton")}
                  </Button>
                </form>
              )}
            </div>
            {proposalLocked ? (
              <p
                id="startlist-propose-locked"
                data-testid="startlist-propose-locked"
                className="mt-2 max-w-4xl border-l-4 border-amber-500 bg-amber-500/10 px-3 py-2 text-sm"
              >
                {proposalLock.locked && proposalLock.reason === "drawn"
                  ? t("proposeLockedDrawn")
                  : t("proposeLockedPublished")}{" "}
                <Link href="/admin/nastaveni" className={linkButton}>
                  {t("publishLink")}
                </Link>
              </p>
            ) : null}
            <p className="mt-1 max-w-4xl text-sm leading-6 text-race-muted">
              {t("proposeHint", {
                organizer: specialRangeText(model, "organizer"),
                early: specialRangeText(model, "early"),
                late: specialRangeText(model, "late"),
              })}
            </p>
            {proposal ? (
              <div className="mt-4 grid gap-4">
                {proposal.warnings.length > 0 ? (
                  <ul className="grid gap-1 border-l-4 border-amber-500 bg-amber-500/10 px-3 py-2 text-sm">
                    {proposal.warnings.map((warning, index) => (
                      <li key={index}>{warningText(warning)}</li>
                    ))}
                  </ul>
                ) : null}
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[34rem] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-race-line text-xs font-semibold uppercase tracking-wide text-race-dim">
                        <th className="py-2 pr-3">{t("colCategory")}</th>
                        <th className="py-2 pr-3">{t("colRange")}</th>
                        <th className="py-2 pr-3">{t("colTimes")}</th>
                        <th className="py-2 pr-3">{t("colRunners")}</th>
                        <th className="py-2 pr-3">{t("colSlots")}</th>
                        <th className="py-2">{t("colAssigned")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {proposal.categories.map((row) => (
                        <tr
                          key={row.categoryId}
                          className={cn(
                            "border-b border-race-line/40",
                            row.runners > row.slots && "text-red-700 dark:text-red-400",
                          )}
                        >
                          <td className="py-1.5 pr-3">
                            <span className="font-semibold">{row.categoryId}</span>{" "}
                            {categoryName.get(row.categoryId)}
                          </td>
                          <td className="py-1.5 pr-3 tabular-nums">
                            {row.bibFrom}–{row.bibTo}
                          </td>
                          <td className="py-1.5 pr-3 tabular-nums text-race-muted">
                            {startTimeForBib(model, row.bibFrom)} –{" "}
                            {startTimeForBib(model, row.bibTo)}
                          </td>
                          <td className="py-1.5 pr-3 tabular-nums">{row.runners}</td>
                          <td className="py-1.5 pr-3 tabular-nums">{row.slots}</td>
                          <td className="py-1.5 tabular-nums">{row.assigned}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {proposal.changed === 0 ? (
                  <p className="text-sm text-race-muted">{t("proposalNoChange")}</p>
                ) : null}
                {proposal.changed > 0 ? (
                  <>
                    <p className="text-sm font-semibold">
                      {t("proposalSummary", { changed: proposal.changed })}
                    </p>
                    <div className="max-h-96 overflow-auto border border-race-line/40">
                      <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
                        <thead className="sticky top-0 bg-race-surface">
                          <tr className="border-b border-race-line text-xs font-semibold uppercase tracking-wide text-race-dim">
                            <th className="px-2 py-2">{t("colName")}</th>
                            <th className="px-2 py-2">{t("colCategory")}</th>
                            <th className="px-2 py-2">{t("colChange")}</th>
                            <th className="px-2 py-2">{t("colTime")}</th>
                            <th className="px-2 py-2">{t("colReason")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {proposal.lines
                            .filter((line) => line.bib !== line.previousBib)
                            .sort(
                              (a, b) =>
                                (a.bib ?? 99999) - (b.bib ?? 99999) ||
                                nameOf(a.runnerId).localeCompare(nameOf(b.runnerId)),
                            )
                            .map((line) => (
                              <tr key={line.runnerId} className="border-b border-race-line/30">
                                <td className="px-2 py-1">{nameOf(line.runnerId)}</td>
                                <td className="px-2 py-1">{byId.get(line.runnerId)?.categoryId}</td>
                                <td className="px-2 py-1 tabular-nums">
                                  {line.previousBib ?? "—"} → <strong>{line.bib ?? "—"}</strong>
                                </td>
                                <td className="px-2 py-1 tabular-nums">
                                  {startTimeForBib(model, line.bib)}
                                </td>
                                <td className="px-2 py-1 text-race-muted">
                                  {t(`reason_${line.reason}`)}
                                  {line.outsideCategory ? (
                                    <span className={outsideBadge}>{t("outsideBadge")}</span>
                                  ) : null}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : null}
                {proposal.blocking ? (
                  <p className="text-sm font-semibold text-red-700 dark:text-red-400">
                    {t("proposalBlocked")}
                  </p>
                ) : (
                  <form action={applyStartListProposal} className="grid gap-2">
                    <p className="max-w-4xl border-l-4 border-amber-500 bg-amber-500/10 px-3 py-2 text-sm">
                      {t("proposalApplyHint")}
                    </p>
                    <div>
                      <input type="hidden" name="year" value={year} />
                      <input type="hidden" name="fingerprint" value={fingerprint} />
                      <Button
                        type="submit"
                        data-testid="startlist-confirm-draw"
                        className="h-10 bg-race-accent-solid font-display font-semibold text-white hover:bg-race-accent-solid-hover"
                      >
                        {t("proposalApply")}
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            ) : null}
          </section>

          <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <section id="prohozeni" className={cn(card, "scroll-mt-16")}>
              <h2 className={cardTitle}>{t("swapHeading")}</h2>
              <form action={swapStartBibs} className="mt-3 flex flex-wrap items-end gap-2">
                <input type="hidden" name="year" value={year} />
                <label className="grid gap-1 text-sm">
                  <span className="text-race-muted">{t("swapA")}</span>
                  <input
                    name="bibA"
                    type="number"
                    min={1}
                    required
                    className={cn(smallInput, "w-24")}
                  />
                </label>
                <label className="grid gap-1 text-sm">
                  <span className="text-race-muted">{t("swapB")}</span>
                  <input
                    name="bibB"
                    type="number"
                    min={1}
                    required
                    className={cn(smallInput, "w-24")}
                  />
                </label>
                <Button type="submit" variant="outline" className="h-9 border-race-line">
                  {t("swapButton")}
                </Button>
              </form>
              <p className="mt-2 text-xs text-race-muted">{t("swapHint")}</p>
            </section>
          </div>

          <form
            id="seznam"
            method="get"
            className="mt-8 flex scroll-mt-16 flex-wrap items-end gap-3"
          >
            <input type="hidden" name="rok" value={year} />
            {sort !== "cislo" ? <input type="hidden" name="razeni" value={sort} /> : null}
            {smerQuery ? <input type="hidden" name="smer" value={smerQuery} /> : null}
            <label className="grid gap-1 text-sm">
              <span className="text-race-muted">{t("filterCategory")}</span>
              <AutoSubmitSelect
                name="kat"
                defaultValue={category}
                className="h-10 border border-race-line bg-race-surface px-2"
                data-testid="startlist-filter-category"
              >
                <option value="">{t("filterAll")}</option>
                {categoryOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.id} – {c.name}
                  </option>
                ))}
              </AutoSubmitSelect>
            </label>
            <label className="grid gap-1 text-sm">
              <span className="text-race-muted">{t("filterClub")}</span>
              <AutoSubmitSelect
                name="klub"
                defaultValue={club}
                className="h-10 max-w-[16rem] border border-race-line bg-race-surface px-2"
                data-testid="startlist-filter-club"
              >
                <option value="">{t("filterAll")}</option>
                {clubOptions.hasNoClub ? (
                  <option value={START_LIST_NO_CLUB}>{t("filterNoClub")}</option>
                ) : null}
                {clubOptions.clubs.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </AutoSubmitSelect>
            </label>
            <label className="grid gap-1 text-sm">
              <span className="text-race-muted">{t("filterSearch")}</span>
              <input
                name="q"
                defaultValue={search}
                className="h-10 w-48 border border-race-line bg-race-surface px-2"
              />
            </label>
            <Button
              type="submit"
              variant="outline"
              className="h-10 border-race-line bg-race-surface"
            >
              {t("filter")}
            </Button>
            <span className="text-sm text-race-muted">
              {t("shown", { count: visible.length, total: rows.length })}
            </span>
          </form>

          {rows.length === 0 ? (
            <p className="mt-6 text-sm text-race-muted">{t("empty")}</p>
          ) : (
            <div className="mt-4 overflow-x-auto xl:overflow-x-visible">
              <table
                className="w-full border-collapse text-left text-[13px] leading-tight"
                data-testid="startlist-admin-table"
              >
                <thead>
                  <tr className="border-b border-race-line text-[0.6875rem] font-semibold uppercase tracking-wide text-race-dim">
                    {sortHeader("cislo")}
                    {sortHeader("cas")}
                    {sortHeader("jmeno")}
                    {sortHeader("rocnik")}
                    {sortHeader("klub")}
                    {sortHeader("prihlaska")}
                    {sortHeader("kategorie")}
                    {sortHeader("spec")}
                    {sortHeader("nasazeni")}
                    {sortHeader("or")}
                    {sortHeader("zamek")}
                    {sortHeader("poznamka")}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => (
                    <StartRow
                      key={row.runnerId}
                      row={row}
                      year={year}
                      time={startTimeForBib(model, row.bib)}
                      highlighted={query.bezec === row.runnerId}
                      champion={row.bib != null && championBibs.has(row.bib)}
                      outside={
                        !row.cancelled &&
                        outsideCategory(model, ranges, champions, {
                          ...row,
                          specialKind: row.special?.kind ?? null,
                        })
                      }
                      special={(() => {
                        const check = row.special ? specialChecks.get(row.runnerId) : undefined;
                        const partnerText = row.special
                          ? specialStartPartnerText(specialT, row.special, (id) =>
                              byId.has(id) ? nameOf(id) : null,
                            )
                          : null;
                        const specialTitle = row.special
                          ? [
                              specialT(`kind_${row.special.kind}`),
                              check ? specialCheckText(specialT, model, check, row.special) : null,
                              partnerText,
                              row.special.note,
                            ]
                              .filter(Boolean)
                              .join(" · ")
                          : "";
                        const state = check ? specialCheckState(check) : undefined;
                        return (
                          <div className="flex items-center gap-1">
                            {row.special ? (
                              // Nastavuje se jen v administraci přihlášek (Q229) – odkaz na detail.
                              <Link
                                href={{
                                  pathname: "/admin/prihlasky/[rok]/[id]",
                                  params: { rok: String(year), id: String(row.registrationId) },
                                  query: { bezec: row.runnerId },
                                }}
                                title={specialTitle}
                                aria-label={specialTitle}
                                className="hover:opacity-80"
                              >
                                <span
                                  data-state={state}
                                  className={cn(
                                    "inline-flex size-6 items-center justify-center rounded-full border",
                                    state === "ok" &&
                                      "border-emerald-600/40 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300",
                                    state === "violated" &&
                                      "border-red-600/40 bg-red-600/10 text-red-700 dark:text-red-300",
                                    state === "pending" && "border-race-line text-race-muted",
                                    !state &&
                                      "border-race-accent/40 bg-race-accent/10 text-race-accent",
                                  )}
                                >
                                  <Flag className="size-3.5" aria-hidden="true" />
                                </span>
                              </Link>
                            ) : null}
                            {row.messageThreadId != null ? (
                              <Link
                                href={{
                                  pathname: "/admin/zpravy/[id]",
                                  params: { id: String(row.messageThreadId) },
                                }}
                                title={specialT("hasMessageTitle")}
                                aria-label={specialT("hasMessage")}
                                className="text-xs text-race-accent hover:opacity-80"
                                data-testid={`has-message-${row.runnerId}`}
                              >
                                ✉
                              </Link>
                            ) : null}
                          </div>
                        );
                      })()}
                      labels={{
                        save: t("save"),
                        lock: t("lock"),
                        unlock: t("unlock"),
                        lockedTitle: t("lockedTitle"),
                        invalidTitle: t("invalidTitle"),
                        champion: t("championBadge"),
                        outside: t("outsideBadge"),
                        outsideTitle: t("outsideTitle", {
                          range: rangeOf.get(row.categoryId)
                            ? `${rangeOf.get(row.categoryId)!.bibFrom}–${rangeOf.get(row.categoryId)!.bibTo}`
                            : "—",
                        }),
                        noteAria: (note: string) => t("noteAria", { note }),
                      }}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </McvvAdminSectionFrame>
    </main>
  );
}

function StartRow({
  row,
  year,
  time,
  highlighted,
  champion,
  outside,
  special,
  labels,
}: {
  row: AdminStartRow;
  year: number;
  time: string;
  highlighted: boolean;
  champion: boolean;
  outside: boolean;
  special: ReactNode;
  labels: {
    save: string;
    lock: string;
    unlock: string;
    lockedTitle: string;
    invalidTitle: string;
    champion: string;
    outside: string;
    outsideTitle: string;
    noteAria: (note: string) => string;
  };
}) {
  const note = startListNoteText(row);
  const cell = "py-1 pr-2";
  return (
    <tr
      id={row.runnerId}
      className={cn(
        "border-b border-race-line/40 align-middle",
        highlighted && "bg-race-accent/10",
        row.cancelled && "opacity-60",
      )}
    >
      <td className={cell}>
        <form action={setStartBib} className="flex items-center gap-0.5">
          <input type="hidden" name="year" value={year} />
          <input type="hidden" name="runnerId" value={row.runnerId} />
          <input
            name="bib"
            type="number"
            min={0}
            max={9999}
            defaultValue={row.bib ?? ""}
            aria-label={`${row.name}`}
            className={cn(
              "h-7 w-14 border bg-race-surface px-1 text-right font-semibold tabular-nums",
              row.locked ? "border-race-accent" : "border-race-line",
            )}
          />
          <button
            type="submit"
            className="px-0.5 text-[11px] font-semibold text-race-accent hover:underline"
          >
            {labels.save}
          </button>
        </form>
      </td>
      <td className={cn(cell, "whitespace-nowrap tabular-nums text-race-muted")}>{time}</td>
      <td
        className={cn(
          cell,
          "max-w-[11rem] truncate font-medium",
          !row.valid && "text-red-600 dark:text-red-400",
        )}
        title={[!row.valid ? labels.invalidTitle : null, row.name].filter(Boolean).join(" · ")}
      >
        {row.name}
        {champion ? (
          <span className="ml-1 rounded-full bg-red-600/15 px-1 text-[0.625rem] font-semibold text-red-700 dark:text-red-300">
            {labels.champion}
          </span>
        ) : null}
        {outside ? (
          <span className={outsideBadge} title={labels.outsideTitle}>
            {labels.outside}
          </span>
        ) : null}
      </td>
      <td className={cn(cell, "whitespace-nowrap text-race-muted")}>{row.birthYear}</td>
      <td className={cn(cell, "max-w-[7.5rem] truncate text-race-muted")} title={row.clubName}>
        <ClubLink id={row.clubId} name={row.clubName} />
      </td>
      <td className={cell}>
        <Link
          href={{
            pathname: "/admin/prihlasky/[rok]/[id]",
            params: { rok: String(year), id: String(row.registrationId) },
          }}
          className="text-race-accent hover:underline"
        >
          {row.registrationId}
        </Link>
      </td>
      <td className={cn(cell, "whitespace-nowrap")}>{row.categoryId}</td>
      <td className={cell} data-testid={`spec-start-${row.runnerId}`}>
        {special}
      </td>
      <td className={cn(cell, "whitespace-nowrap tabular-nums text-race-muted")}>
        {row.lastYearTime != null ? formatRaceTime(row.lastYearTime) : ""}
      </td>
      <td className={cn(cell, "whitespace-nowrap tabular-nums text-race-muted")}>
        {row.personalBest != null ? formatRaceTime(row.personalBest) : ""}
      </td>
      <td className={cell}>
        <form action={toggleStartLock}>
          <input type="hidden" name="year" value={year} />
          <input type="hidden" name="runnerId" value={row.runnerId} />
          <input type="hidden" name="locked" value={row.locked ? "0" : "1"} />
          <button
            type="submit"
            title={row.locked ? labels.lockedTitle : labels.lock}
            aria-label={row.locked ? labels.unlock : labels.lock}
            className={cn(
              "inline-flex size-6 items-center justify-center hover:opacity-80",
              row.locked ? "text-race-accent" : "text-race-muted",
            )}
          >
            {row.locked ? (
              <Lock className="size-3.5" aria-hidden="true" />
            ) : (
              <LockOpen className="size-3.5" aria-hidden="true" />
            )}
          </button>
        </form>
      </td>
      <td className="py-1 pr-1 text-center">
        {note ? (
          <span
            title={note}
            aria-label={labels.noteAria(note)}
            className="inline-flex size-6 items-center justify-center text-race-muted"
          >
            <StickyNote className="size-3.5" aria-hidden="true" />
          </span>
        ) : null}
      </td>
    </tr>
  );
}

export const dynamic = "force-dynamic";
