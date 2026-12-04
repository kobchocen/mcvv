import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { McvvPublicNavbar, McvvStartListTable } from "@/components/organisms";
import { McvvPlaceholderPage, type McvvHomepageContent } from "@/components/templates";
import { currentRaceYear, editionNumber } from "@/lib/entries/year";
import { loadNationalityMap } from "@/lib/runner/nationality-query";
import { resolveStartListClub } from "@/lib/race/startlist-club-core";
import { loadPublicStartList, loadStartSettings } from "@/lib/race/startlist-load";
import { getSiteSettings } from "@/lib/settings/site";
import { Link, redirect, type Locale } from "@/i18n/routing";

type PageProps = Readonly<{
  params: Promise<{ locale: string; slug: string }>;
}>;

/**
 * Startovka jednoho klubu: klik na klub ve veřejné startovce (stejně jako u přihlášených
 * závodníků). Odkaz na profil klubu je až odsud. Bez zveřejněné startovky stránka nic
 * neukáže; neznámý klub nebo klub bez startujících je 404, starý slug se přesměruje.
 */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale: requestedLocale } = await params;
  const t = await getTranslations({ locale: requestedLocale as Locale, namespace: "StartList" });
  return { title: t("title") };
}

export default async function ClubStartListPage({ params }: PageProps) {
  const { locale: requestedLocale, slug: rawSlug } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);

  const [home, copy, raceYear, site] = await Promise.all([
    getTranslations({ locale, namespace: "Home" }),
    getTranslations({ locale, namespace: "StartList" }),
    currentRaceYear(),
    getSiteSettings(),
  ]);
  const brand = home.raw("brand") as McvvHomepageContent["brand"];
  const nav = home.raw("nav") as McvvHomepageContent["nav"];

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
  const { rows } = await loadPublicStartList(raceYear.year, settings.model);
  const result = resolveStartListClub(decodeURIComponent(rawSlug), rows);
  if (result.status === "redirect") {
    redirect({
      href: { pathname: "/startovka/klub/[slug]", params: { slug: result.canonical } },
      locale,
    });
  }
  if (result.status !== "ok") {
    notFound();
  }
  const nationalities = await loadNationalityMap(
    result.rows.map((row) => row.runnerId),
    { foreignOnly: true },
  );

  return (
    <main className="min-h-screen bg-race-deep text-foreground" data-testid="club-startlist-page">
      <McvvPublicNavbar content={{ brand, nav }} variant="solid" />
      <section className="px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-4xl">
          <Link
            href="/startovka"
            className="mb-6 inline-block text-sm font-semibold text-race-accent hover:underline"
          >
            ← {copy("backToList")}
          </Link>
          <div className="flex items-center gap-3">
            <span className="h-0.5 w-7 bg-race-accent" />
            <p className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-race-accent">
              {copy("eyebrow", { n: editionNumber(raceYear) })}
            </p>
          </div>
          <h1 className="mt-5 font-display text-4xl font-bold text-foreground dark:text-white sm:text-5xl">
            {result.clubName}
          </h1>
          <p className="mt-4 text-base text-foreground dark:text-white">
            {copy("count", { count: result.rows.length })}
          </p>
          <p className="mt-4">
            <Link
              href={{ pathname: "/kluby/[slug]", params: { slug: result.canonical } }}
              className="text-sm font-semibold text-race-accent hover:underline"
              data-testid="club-startlist-profile-link"
            >
              {copy("clubProfile")}
            </Link>
          </p>

          <div className="mt-10 -mx-4 sm:mx-0">
            <McvvStartListTable
              rows={result.rows}
              model={settings.model}
              nationalities={nationalities}
              showClub={false}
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
          </div>
        </div>
      </section>
    </main>
  );
}

export const dynamic = "force-dynamic";
