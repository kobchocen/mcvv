import type { Metadata } from "next";

import {
  McvvSimOnlineResultsPage,
  simOnlineMetadata,
} from "@/components/templates/mcvv-sim-online-results-page";

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const [{ locale }, { sim }] = await Promise.all([params, searchParams]);
  return simOnlineMetadata(locale, sim);
}

/** Online výsledky v zpětné simulaci (`?sim=`, jen admin). */
export default async function SimOnlineResultsPage({ params, searchParams }: PageProps) {
  const [{ locale }, { sim }] = await Promise.all([params, searchParams]);
  return <McvvSimOnlineResultsPage locale={locale} slug={null} sim={sim} />;
}

export const dynamic = "force-dynamic";
