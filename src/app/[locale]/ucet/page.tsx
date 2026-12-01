import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { McvvPublicNavbar } from "@/components/organisms";
import { McvvAccountPromotionForm } from "@/components/organisms/mcvv-account-promotion-form";
import { McvvAccountRunnerCard } from "@/components/organisms/mcvv-account-runner-card";
import { McvvAccountRunnerLink } from "@/components/organisms/mcvv-account-runner-link";
import type { McvvHomepageContent } from "@/components/templates";
import { Link, redirect, type Locale } from "@/i18n/routing";
import { loadAccountRunnerLink } from "@/lib/account/runner-link";
import { loadAccountRunnerCard } from "@/lib/account/runner-card";
import { getSession } from "@/lib/auth/session";
import { loadAccountPromotionOptOut } from "@/lib/entries/account-promotion";

type PageProps = Readonly<{ params: Promise<{ locale: string }> }>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "Account" });
  return { title: t("title"), robots: { index: false } };
}

export default async function AccountPage({ params }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  const session = await getSession();
  if (!session) {
    redirect({ href: { pathname: "/prihlaseni", query: { next: "/ucet" } }, locale });
    return null;
  }
  const [home, t, entries] = await Promise.all([
    getTranslations({ locale, namespace: "Home" }),
    getTranslations({ locale, namespace: "Account" }),
    getTranslations({ locale, namespace: "Entries" }),
  ]);
  const [runnerLink, noMail] = await Promise.all([
    loadAccountRunnerLink(session.id),
    loadAccountPromotionOptOut(session.email),
  ]);
  const card = runnerLink.runner ? await loadAccountRunnerCard(runnerLink.runner.id) : null;

  return (
    <main className="min-h-screen bg-race-deep text-foreground">
      <McvvPublicNavbar
        content={{
          brand: home.raw("brand") as McvvHomepageContent["brand"],
          nav: home.raw("nav") as McvvHomepageContent["nav"],
        }}
        variant="solid"
      />
      <section className="px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-3xl">
          <div className="flex items-center gap-3">
            <span className="h-0.5 w-7 bg-race-accent" />
            <p className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-race-accent">
              {t("eyebrow")}
            </p>
          </div>
          <h1 className="mt-5 font-display text-4xl font-bold text-foreground dark:text-white sm:text-5xl">
            {t("title")}
          </h1>

          <div className="mt-10 space-y-12">
            <section id="bezec" aria-labelledby="account-runner-title" className="scroll-mt-28">
              <h2
                id="account-runner-title"
                className="font-display text-2xl font-semibold text-foreground dark:text-white"
              >
                {t("runnerTitle")}
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-race-muted">
                {t(runnerLink.runner ? "runnerIntroLinked" : "runnerIntro")}
              </p>
              <div className="mt-5">
                <McvvAccountRunnerLink
                  runner={runnerLink.runner}
                  requested={runnerLink.requested}
                  copy={{
                    mailNote: entries("runnerLinkMailNote"),
                    unlink: entries("runnerLinkUnlink"),
                    unlinkConfirm: entries("runnerLinkUnlinkConfirm"),
                    pendingAs: runnerLink.requested
                      ? entries("runnerLinkPendingAs", {
                          name: runnerLink.requested.name,
                          born: runnerLink.requested.id.slice(0, 4),
                        })
                      : "",
                    pendingStatus: entries("runnerLinkPendingStatus"),
                    cancelRequest: entries("runnerLinkCancelRequest"),
                    searchPlaceholder: entries("runnerLinkSearchPlaceholder"),
                    searchEmpty: entries("runnerLinkSearchEmpty"),
                    request: entries("runnerLinkRequest"),
                    born: entries("runnerLinkBorn"),
                    club: entries("runnerLinkClub"),
                    requested: entries("runnerLinkRequested"),
                    unlinked: entries("runnerLinkUnlinked"),
                    cancelled: entries("runnerLinkCancelled"),
                    needQuery: entries("runnerLinkNeedQuery"),
                    errors: {
                      unauthenticated: entries("runnerLinkErrorGeneric"),
                      invalid_id: entries("runnerLinkErrorInvalid"),
                      already_linked: entries("runnerLinkErrorLinked"),
                      pending: entries("runnerLinkErrorPending"),
                      not_found: entries("runnerLinkErrorNotFound"),
                      taken: entries("runnerLinkErrorTaken"),
                      note_too_long: entries("runnerLinkErrorGeneric"),
                      failed: entries("runnerLinkErrorGeneric"),
                    },
                  }}
                >
                  {card ? (
                    <McvvAccountRunnerCard
                      runner={card}
                      copy={{
                        born: t("cardBorn", { born: card.born }),
                        club: t("cardClub"),
                        noClub: t("cardNoClub"),
                        pb: t("cardPb"),
                        starts: t("cardStarts"),
                        openProfile: entries("runnerLinkOpenProfile"),
                      }}
                    />
                  ) : null}
                </McvvAccountRunnerLink>
              </div>
            </section>

            <section aria-labelledby="account-mail-title" className="scroll-mt-28">
              <h2
                id="account-mail-title"
                className="font-display text-2xl font-semibold text-foreground dark:text-white"
              >
                {t("accountTitle")}
              </h2>
              <dl className="mt-4 grid gap-3 rounded-[12px] border border-race-line/60 bg-race-surface p-4 text-sm sm:grid-cols-2 sm:p-5">
                <div className="min-w-0">
                  <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-race-dim">
                    {t("accountName")}
                  </dt>
                  <dd className="mt-0.5 truncate text-base font-semibold text-foreground dark:text-white">
                    {session.name}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-race-dim">
                    {entries("email")}
                  </dt>
                  <dd className="mt-0.5 truncate text-base font-semibold text-foreground dark:text-white">
                    {session.email}
                  </dd>
                </div>
              </dl>
              <h3 className="mt-8 font-display text-lg font-semibold text-foreground dark:text-white">
                {t("mailTitle")}
              </h3>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-race-muted">{t("mailIntro")}</p>
              <div className="mt-3">
                <McvvAccountPromotionForm
                  noMail={noMail}
                  copy={{
                    noMail: entries("noMail"),
                    save: entries("save"),
                    saved: entries("saved"),
                  }}
                />
              </div>
            </section>

            <p className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
              <Link href="/prihlasky" className="font-medium text-race-accent hover:underline">
                {t("toEntries")}
              </Link>
              <Link href="/zpravy" className="font-medium text-race-accent hover:underline">
                {t("toMessages")}
              </Link>
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}

export const dynamic = "force-dynamic";
