import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { loadNationalityMap } from "@/lib/runner/nationality-query";
import { McvvPublicNavbar, McvvStartListTable } from "@/components/organisms";
import { McvvPlaceholderPage, type McvvHomepageContent } from "@/components/templates";
import { Button } from "@/components/ui/button";
import { formatWeekdayDateTime } from "@/lib/format/date";
import { currentRaceYear, editionNumber } from "@/lib/entries/year";
import { formatClock } from "@/lib/race/start-time";
import { organizerStartNote } from "@/lib/race/startlist-club-core";
import { loadPublicStartList, loadStartSettings } from "@/lib/race/startlist-load";
import { getSiteSettings } from "@/lib/settings/site";
import { startListEntryNotice } from "@/lib/slots/startlist-notice";
import { pragueClock } from "@/lib/slots/standard-pay-core";
import { Link, type Locale } from "@/i18n/routing";

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ kat?: string; q?: string }>;
}>;

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  const t = await getTranslations({ locale, namespace: "StartList" });
  return { title: t("title") };
}

export default async function StartListPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);

  const home = await getTranslations({ locale, namespace: "Home" });
  const copy = await getTranslations({ locale, namespace: "StartList" });
  const brand = home.raw("brand") as McvvHomepageContent["brand"];
  const nav = home.raw("nav") as McvvHomepageContent["nav"];
  const [raceYear, site] = await Promise.all([currentRaceYear(), getSiteSettings()]);

  if (!site.startlistPublished) {
    return (
      <McvvPlaceholderPage
        brand={brand}
        nav={nav}
        eyebrow={copy("eyebrow", { n: editionNumber(raceYear) })}
        title={copy("title")}
        status={copy("status")}
      />
    );
  }

  const settings = await loadStartSettings(raceYear.year);
  const { model } = settings;
  const { rows } = await loadPublicStartList(raceYear.year, model);
  // Státní příslušnost (#200): vlaječka u zahraničních běžců.
  const nationalities = await loadNationalityMap(
    rows.map((row) => row.runnerId),
    { foreignOnly: true },
  );
  const { kat, q } = await searchParams;
  const categories = settings.categories.filter((c) => rows.some((r) => r.categoryId === c.id));
  const category = categories.some((c) => c.id === kat) ? kat! : "";
  const search = normalize((q ?? "").trim()).slice(0, 80);
  const visible = rows.filter(
    (row) =>
      (!category || row.categoryId === category) &&
      (!search ||
        normalize(row.name).includes(search) ||
        normalize(row.club).includes(search) ||
        String(row.bib) === search),
  );
  const filtered = Boolean(category || search);
  const organizerNote = organizerStartNote(model);
  const notice = startListEntryNotice(raceYear.slots, new Date(), {
    published: true,
    regDeadline: raceYear.deadline,
    editionYear: raceYear.year,
  });

  return (
    <main className="min-h-screen bg-race-deep text-foreground">
      <McvvPublicNavbar content={{ brand, nav }} variant="solid" />
      <section className="px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-4xl">
          <div className="flex items-center gap-3">
            <span className="h-0.5 w-7 bg-race-accent" />
            <p className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-race-accent">
              {copy("eyebrow", { n: editionNumber(raceYear) })}
            </p>
          </div>
          <h1 className="mt-5 font-display text-4xl font-bold text-foreground dark:text-white sm:text-5xl">
            {copy("title")}
          </h1>
          <p className="mt-4 text-base text-foreground dark:text-white">
            {copy("count", { count: rows.length })}
          </p>
          <p className="mt-2 text-sm text-race-muted" data-testid="startlist-intro">
            {copy("intro", {
              interval: model.intervalSeconds,
              zero: formatClock(model.zeroSeconds),
            })}
            {organizerNote ? ` ${copy("introOrganizers", { organizer: organizerNote })}` : ""}
          </p>

          {notice?.kind === "late" ? (
            <div
              className="mt-8 grid gap-3 rounded-lg border border-race-accent/60 bg-race-surface p-5"
              data-testid="startlist-late-notice"
            >
              <p className="text-base text-foreground dark:text-white">
                {copy("lateBanner", {
                  end: formatWeekdayDateTime(notice.end, locale),
                  adult: notice.feeAdult,
                  kids: notice.feeYouth,
                  minutes: notice.payWithinMinutes,
                })}
              </p>
              <Button
                asChild
                className="h-11 w-fit bg-race-accent-solid font-display font-semibold text-white hover:bg-race-accent-solid-hover"
              >
                <Link href="/prihlasky">{copy("register")}</Link>
              </Button>
            </div>
          ) : notice?.kind === "onsite" ? (
            <p
              className="mt-6 max-w-xl text-base leading-7 text-race-muted"
              data-testid="startlist-onsite-notice"
            >
              {copy("onsiteBanner", {
                onsiteUntil: pragueClock(notice.onsiteUntil),
                adult: notice.feeAdult,
                kids: notice.feeYouth,
              })}
            </p>
          ) : null}

          <form method="get" className="mt-8 flex flex-wrap items-end gap-3">
            <label className="grid w-full gap-1 text-sm sm:w-auto">
              <span className="text-race-muted">{copy("filterCategory")}</span>
              <select
                name="kat"
                defaultValue={category}
                className="h-10 w-full border border-race-line bg-race-surface px-2 sm:w-auto"
              >
                <option value="">{copy("filterAll")}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid min-w-0 flex-1 gap-1 text-sm sm:flex-none">
              <span className="text-race-muted">{copy("filterSearch")}</span>
              <input
                name="q"
                type="search"
                defaultValue={q ?? ""}
                maxLength={80}
                className="h-10 w-full border border-race-line bg-race-surface px-2 sm:w-64"
              />
            </label>
            <Button
              type="submit"
              variant="outline"
              className="h-10 border-race-line bg-race-surface"
            >
              {copy("filter")}
            </Button>
            {filtered ? (
              <Link href="/startovka" className="h-10 content-center text-sm text-race-accent">
                {copy("reset")}
              </Link>
            ) : null}
          </form>

          <div className="mt-6 -mx-4 sm:mx-0">
            {visible.length === 0 ? (
              <p className="px-4 text-sm text-race-muted sm:px-0">
                {rows.length === 0 ? copy("status") : copy("none")}
              </p>
            ) : (
              <McvvStartListTable
                rows={visible}
                model={model}
                nationalities={nationalities}
                copy={{
                  colTime: copy("colTime"),
                  colBib: copy("colBib"),
                  colName: copy("colName"),
                  colBirth: copy("colBirth"),
                  colBirthShort: copy("colBirthShort"),
                  colClub: copy("colClub"),
                  colCategory: copy("colCategory"),
                }}
              />
            )}
          </div>
          {notice?.kind === "late" ? (
            <p
              className="mt-6 px-4 text-sm text-race-muted sm:px-0"
              data-testid="startlist-late-footer"
            >
              {copy("lateFooter", { end: formatWeekdayDateTime(notice.end, locale) })}{" "}
              <Link
                href="/prihlasky"
                className="font-medium text-race-accent underline-offset-2 hover:underline"
              >
                {copy("register")}
              </Link>
            </p>
          ) : notice?.kind === "onsite" ? (
            <p
              className="mt-6 px-4 text-sm text-race-muted sm:px-0"
              data-testid="startlist-onsite-footer"
            >
              {copy("onsiteFooter", { onsiteUntil: pragueClock(notice.onsiteUntil) })}
            </p>
          ) : null}
        </div>
      </section>
    </main>
  );
}

export const dynamic = "force-dynamic";
