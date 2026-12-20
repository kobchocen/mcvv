import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { McvvFinishClient } from "@/components/organisms/mcvv-finish-client";
import { McvvTestRunBanner } from "@/components/organisms/mcvv-test-run-banner";
import { Link, redirect, type Locale } from "@/i18n/routing";
import { can, getAccess } from "@/lib/admin/access";
import { getSession } from "@/lib/auth/session";
import { finishStationAccess, resolveFinishKind } from "@/lib/live/finish-access";
import { getLiveRaceContext } from "@/lib/testmode/run";
import { McvvTestModeBanner } from "@/components/molecules/mcvv-test-mode-banner";
import { ScopedClientMessages } from "@/components/atoms/scoped-client-messages";

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ kind?: string }>;
}>;

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "Finish" });
  const { kind } = await searchParams;
  const title =
    kind === "watch" ? t("metaTitleWatch") : kind === "bibs" ? t("metaTitleBibs") : t("metaTitle");
  return { title, robots: { index: false, follow: false } };
}

/** Stanice v cíli (#252): Stopky a Čísla. */
export default async function FinishPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale } = await params;
  const { kind: requestedKind } = await searchParams;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  const session = await getSession();
  if (!session) {
    redirect({ href: { pathname: "/prihlaseni", query: { next: "/cil" } }, locale });
    return null;
  }
  const t = await getTranslations({ locale, namespace: "Finish" });
  const access = await getAccess();
  const station = finishStationAccess(access.grants, can(access, "screens.finish", "read"));
  if (station === "none") {
    return (
      <main className="min-h-screen bg-race-deep px-4 py-16 text-foreground">
        <div className="mx-auto max-w-md">
          <h1 className="font-display text-2xl font-bold">{t("forbiddenTitle")}</h1>
          <p className="mt-3 text-sm text-race-muted">{t("forbiddenText")}</p>
          <Link
            href="/"
            className="mt-6 inline-block text-sm font-medium text-race-accent hover:underline"
          >
            {t("home")}
          </Link>
        </div>
      </main>
    );
  }
  const ctx = await getLiveRaceContext();
  return (
    // Výška okna: bannery nahoře, klient vyplní zbytek a posuvník má jen fronta (MD-100).
    <ScopedClientMessages locale={locale} namespaces={["Finish"]}>
      <main className="flex h-[100dvh] flex-col overflow-hidden bg-race-deep text-foreground">
        <div className="shrink-0">
          <McvvTestModeBanner locale={locale as Locale} ctx={ctx} showLock />
          <McvvTestRunBanner locale={locale} />
        </div>
        <McvvFinishClient
          year={ctx.year}
          testRunId={ctx.testRunId}
          userId={session.id}
          userName={session.name}
          locale={locale}
          lockedKind={resolveFinishKind(station, requestedKind)}
          canSwitch={station === "both"}
        />
      </main>
    </ScopedClientMessages>
  );
}

export const dynamic = "force-dynamic";
