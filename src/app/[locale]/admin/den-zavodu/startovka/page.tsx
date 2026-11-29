import type { Metadata } from "next";
import { forbidden } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { McvvPollRefresh } from "@/components/organisms/mcvv-poll-refresh";
import { Link, type Locale } from "@/i18n/routing";
import { getAccess, requireSection, screenAllows } from "@/lib/admin/access";
import { raceDayStartListAllowed } from "@/lib/admin/raceday-home";
import { startSeriesForBib } from "@/lib/race/start-time";
import { loadRaceDayStartList } from "@/lib/testmode/race-day-startlist";

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ kat?: string; q?: string }>;
}>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "Admin" });
  return { title: t("navStartListRead"), robots: { index: false, follow: false } };
}

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/**
 * Startovka jen pro čtení pro role dne závodu (Mezičasy, Cíl – čísla, šéf trati …), aby
 * obsluha věděla, koho zapisovat. Za běžícího testu startovka testu 9026, jinak ostrá.
 * Žádné formuláře se zápisem – jen filtr přes GET.
 */
export default async function RaceDayStartListPage({ params, searchParams }: PageProps) {
  const [{ locale: requestedLocale }, query] = await Promise.all([params, searchParams]);
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  // Kdokoli s rozcestníkem administrace; startovku pak jen role dne závodu se čtením.
  await requireSection("overview", "read");
  const access = await getAccess();
  if (!raceDayStartListAllowed(await screenAllows(access))) forbidden();

  const [copy, admin, list] = await Promise.all([
    getTranslations({ locale, namespace: "StartList" }),
    getTranslations({ locale, namespace: "Admin" }),
    loadRaceDayStartList(),
  ]);
  const { rows, model, test, year } = list;
  const categories = list.categories.filter((c) => rows.some((r) => r.categoryId === c.id));
  const category = categories.some((c) => c.id === query.kat) ? query.kat! : "";
  const search = normalize((query.q ?? "").trim()).slice(0, 80);
  const visible = rows.filter(
    (row) =>
      (!category || row.categoryId === category) &&
      (!search ||
        String(row.bib) === search ||
        normalize(row.name).includes(search) ||
        normalize(row.club).includes(search)),
  );

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <McvvPollRefresh intervalMs={60_000} />
      <div className="mx-auto grid max-w-4xl gap-6">
        <div>
          <h1
            className={`font-display text-3xl font-bold text-foreground dark:text-white${test ? " rounded bg-amber-400/40" : ""}`}
            data-testid="raceday-startlist-title"
            data-test-run={test || undefined}
          >
            {copy("pdfTitle", { year })}
          </h1>
          {test ? (
            <p className="mt-2 text-sm font-semibold" data-testid="raceday-startlist-test">
              {admin("startListReadTest", { year })}
            </p>
          ) : null}
          <p className="mt-2 text-sm text-race-muted">{copy("count", { count: rows.length })}</p>
        </div>

        <form method="get" className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm">
            <span className="text-race-muted">{copy("filterCategory")}</span>
            <select
              name="kat"
              defaultValue={category}
              className="h-10 border border-race-line bg-race-surface px-2"
            >
              <option value="">{copy("filterAll")}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="text-race-muted">
              {copy("colBib")} / {copy("filterSearch")}
            </span>
            <input
              name="q"
              type="search"
              inputMode="search"
              defaultValue={query.q ?? ""}
              maxLength={80}
              className="h-10 w-56 border border-race-line bg-race-surface px-2"
            />
          </label>
          <button
            type="submit"
            className="h-10 border border-race-line bg-race-surface px-4 text-sm font-semibold"
          >
            {copy("filter")}
          </button>
          {category || search ? (
            <Link
              href="/admin/den-zavodu/startovka"
              className="h-10 content-center text-sm text-race-accent"
            >
              {copy("reset")}
            </Link>
          ) : null}
        </form>

        {visible.length === 0 ? (
          <p className="text-sm text-race-muted">
            {rows.length === 0 ? copy("pdfEmpty") : copy("none")}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table
              className="w-full text-left text-sm tabular-nums"
              data-testid="raceday-startlist"
            >
              <thead className="text-xs uppercase text-race-muted">
                <tr>
                  <th className="py-1 pr-3">{copy("colTime")}</th>
                  <th className="py-1 pr-3 text-right">{copy("colBib")}</th>
                  <th className="py-1 pr-3">{copy("colName")}</th>
                  <th className="py-1 pr-3">{copy("colCategory")}</th>
                  <th className="py-1">{copy("colClub")}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={`${row.bib}-${row.runnerId}`} className="border-t border-race-line/40">
                    <td className="py-1 pr-3 font-semibold">{row.time}</td>
                    <td
                      className={`py-1 pr-3 text-right font-mono font-semibold ${startSeriesForBib(model, row.bib) === 2 ? "text-race-accent" : ""}`}
                    >
                      {row.bib}
                    </td>
                    <td className="py-1 pr-3">{row.name}</td>
                    <td className="py-1 pr-3 text-race-muted">{row.categoryName}</td>
                    <td className="py-1 text-race-muted">{row.club}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </main>
  );
}

export const dynamic = "force-dynamic";
