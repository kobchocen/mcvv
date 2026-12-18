import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { CountryFlag } from "@/components/atoms";
import { McvvAdminDictsSubnav, runnersSubnav } from "@/components/organisms";
import { McvvAdminRunnerSearch } from "@/components/organisms/mcvv-admin-runner-search";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Link, type Locale } from "@/i18n/routing";
import { RUNNER_SEARCH_LIMIT, RUNNER_SEARCH_MIN } from "@/lib/admin/runner-directory-core";
import { searchRunners } from "@/lib/admin/runner-directory";
import { isRunnerId } from "@/lib/admin/runner-orphans-core";
import { birthYearOf, runnerSexOf } from "@/lib/admin/runner-sex-core";
import { requireSection } from "@/lib/admin/access";
import { countryName } from "@/lib/runner/nationality";

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string; smazan?: string }>;
}>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "AdminRunners" });
  return { title: t("title") };
}

/**
 * Číselník běžců (#198): hledání podle jména, id, dřívějšího jména nebo ročníku narození,
 * s našeptávačem. Záložka Slučování běžců je pod ním. Jen admin.
 */
export default async function AdminRunnersPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  await requireSection("dictionaries.runners", "read");
  const [admin, copy] = await Promise.all([
    getTranslations({ locale, namespace: "Admin" }),
    getTranslations({ locale, namespace: "AdminRunners" }),
  ]);
  const search = await searchParams;
  const query = (search.q ?? "").trim();
  const deletedId = isRunnerId(search.smazan) ? search.smazan : null;
  const found = query ? await searchRunners(query) : null;

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <McvvAdminDictsSubnav
          backLabel={admin("dictsTitle")}
          label={copy("title")}
          items={runnersSubnav(
            {
              search: copy("subnavSearch"),
              merge: copy("subnavMerge"),
              orphans: copy("subnavOrphans"),
              portraits: copy("subnavPortraits"),
            },
            "search",
          )}
        />
        <h1 className="font-display text-3xl font-bold text-foreground dark:text-white">
          {copy("title")}
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-race-muted">{copy("intro")}</p>
        {deletedId ? (
          <p
            role="status"
            className="mt-4 border border-race-accent/40 bg-race-accent/10 px-3 py-2 text-sm"
            data-testid="runner-deleted"
          >
            {copy("deleteDone", { id: deletedId })}
          </p>
        ) : null}

        <form
          method="get"
          className="mt-6 flex flex-wrap items-end gap-3"
          data-testid="runner-search"
        >
          <div className="grid gap-1.5">
            <Label htmlFor="runner-q">{copy("searchLabel")}</Label>
            <McvvAdminRunnerSearch
              id="runner-q"
              defaultValue={query}
              copy={{
                placeholder: copy("searchPlaceholder"),
                noResults: copy("suggestEmpty"),
                lastYear: copy("suggestLast"),
                hint: copy("suggestHint"),
              }}
            />
          </div>
          <Button type="submit" className="mb-5 h-10">
            {copy("search")}
          </Button>
        </form>

        {query && !found ? (
          <p className="mt-4 text-sm text-race-muted">
            {copy("searchTooShort", { min: RUNNER_SEARCH_MIN })}
          </p>
        ) : null}
        {found && found.hits.length === 0 ? (
          <p className="mt-4 text-sm text-race-muted" data-testid="runner-search-empty">
            {copy("searchEmpty")}
          </p>
        ) : null}
        {found && found.hits.length > 0 ? (
          <div className="mt-6 overflow-x-auto">
            <table
              className="w-full min-w-[40rem] border-collapse text-left text-sm"
              data-testid="runner-search-results"
            >
              <thead>
                <tr className="border-b border-race-line text-xs uppercase tracking-wide text-race-muted">
                  <th className="py-2 pr-3">{copy("colName")}</th>
                  <th className="py-2 pr-3">{copy("colId")}</th>
                  <th className="py-2 pr-3">{copy("colBirthYear")}</th>
                  <th className="py-2 pr-3">{copy("colSex")}</th>
                  <th className="py-2 pr-3">{copy("colNationality")}</th>
                  <th className="py-2 pr-3">{copy("colYears")}</th>
                  <th className="py-2 pr-3">{copy("colPrevious")}</th>
                </tr>
              </thead>
              <tbody>
                {found.hits.map((hit) => (
                  <tr key={hit.id} className="border-b border-race-line/40">
                    <td className="py-2.5 pr-3">
                      <Link
                        href={{ pathname: "/admin/ciselniky/bezci/[id]", params: { id: hit.id } }}
                        className="font-semibold text-race-accent hover:underline"
                      >
                        {hit.name}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs">{hit.id}</td>
                    <td className="py-2.5 pr-3">{birthYearOf(hit.id)}</td>
                    <td className="py-2.5 pr-3">
                      {runnerSexOf(hit.id) === "F" ? copy("sexF") : copy("sexM")}
                    </td>
                    <td className="py-2.5 pr-3">
                      {hit.nationality ? (
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <CountryFlag code={hit.nationality} />
                          {countryName(hit.nationality, locale)}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-race-muted">
                      {hit.years.length
                        ? copy("yearsSummary", {
                            count: hit.years.length,
                            last: hit.years[0],
                          })
                        : copy("yearsNone")}
                    </td>
                    <td className="py-2.5 pr-3 text-race-muted">{hit.previousNames.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {found.more ? (
              <p className="mt-3 text-sm text-race-muted">
                {copy("searchMore", { limit: RUNNER_SEARCH_LIMIT })}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </main>
  );
}
