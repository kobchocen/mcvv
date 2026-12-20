import type { Metadata } from "next";

import {
  McvvOnlineResultsPage,
  onlineResultsMetadata,
  onlineResultsPreview,
} from "@/components/templates/mcvv-online-results-page";
import { ScopedClientMessages } from "@/components/atoms/scoped-client-messages";

type PageProps = Readonly<{
  params: Promise<{ locale: string; kategorie: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const [{ locale, kategorie }, { test }] = await Promise.all([params, searchParams]);
  return onlineResultsMetadata(locale, kategorie, await onlineResultsPreview(test));
}

/** Veřejné online výsledky jedné kategorie (`/vysledky/online/muzi-nad-40-let`). */
export default async function OnlineResultsCategoryPage({ params, searchParams }: PageProps) {
  const [{ locale, kategorie }, { test }] = await Promise.all([params, searchParams]);
  return (
    <ScopedClientMessages locale={locale} namespaces={["OnlineResults", "Teams", "Record"]}>
      <McvvOnlineResultsPage
        locale={locale}
        slug={kategorie}
        preview={await onlineResultsPreview(test)}
      />
    </ScopedClientMessages>
  );
}

export const dynamic = "force-dynamic";
