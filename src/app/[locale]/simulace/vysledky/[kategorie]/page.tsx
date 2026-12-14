import type { Metadata } from "next";

import {
  McvvSimOnlineResultsPage,
  simOnlineMetadata,
} from "@/components/templates/mcvv-sim-online-results-page";

type PageProps = Readonly<{
  params: Promise<{ locale: string; kategorie: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const [{ locale }, { sim }] = await Promise.all([params, searchParams]);
  return simOnlineMetadata(locale, sim);
}

/** Online výsledky jedné kategorie v zpětné simulaci (`?sim=`, jen admin). */
export default async function SimOnlineResultsCategoryPage({ params, searchParams }: PageProps) {
  const [{ locale, kategorie }, { sim }] = await Promise.all([params, searchParams]);
  return <McvvSimOnlineResultsPage locale={locale} slug={kategorie} sim={sim} />;
}

export const dynamic = "force-dynamic";
