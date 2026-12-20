import type { Metadata } from "next";

import {
  McvvOnlineResultsPage,
  onlineResultsMetadata,
  onlineResultsPreview,
} from "@/components/templates/mcvv-online-results-page";
import { ScopedClientMessages } from "@/components/atoms/scoped-client-messages";

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const [{ locale }, { test }] = await Promise.all([params, searchParams]);
  return onlineResultsMetadata(locale, null, await onlineResultsPreview(test));
}

/** Veřejné online výsledky – naposledy zvolená (jinak první) kategorie. */
export default async function OnlineResultsPage({ params, searchParams }: PageProps) {
  const [{ locale }, { test }] = await Promise.all([params, searchParams]);
  return (
    <ScopedClientMessages locale={locale} namespaces={["OnlineResults", "Teams", "Record"]}>
      <McvvOnlineResultsPage
        locale={locale}
        slug={null}
        preview={await onlineResultsPreview(test)}
      />
    </ScopedClientMessages>
  );
}

export const dynamic = "force-dynamic";
