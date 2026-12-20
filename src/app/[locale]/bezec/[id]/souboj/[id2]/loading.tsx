import { getTranslations } from "next-intl/server";

import { McvvPublicNavbar } from "@/components/organisms";
import type { McvvHomepageContent } from "@/components/templates";
import { Spinner } from "@/components/ui/spinner";

/**
 * Načítání Souboje při prvním otevření (z profilu běžce): hned je vidět, že se něco děje.
 * Při změně soupeře nebo prohození stran na téže routě se stará klientský překryv
 * (DuelLoadingProvider).
 */
export default async function DuelLoading() {
  const home = await getTranslations("Home");
  const t = await getTranslations("Runner.duel");

  return (
    <main className="min-h-screen bg-race-deep text-foreground" aria-busy="true">
      <McvvPublicNavbar
        content={{
          brand: home.raw("brand") as McvvHomepageContent["brand"],
          nav: home.raw("nav") as McvvHomepageContent["nav"],
        }}
        variant="solid"
      />
      <section className="px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-4xl">
          <header>
            <div className="flex items-center gap-3">
              <span className="h-0.5 w-7 bg-race-accent" />
              <p className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-race-accent">
                {t("eyebrow")}
              </p>
            </div>
            <div
              className="mt-5 h-9 w-4/5 max-w-xl animate-pulse rounded-lg bg-race-line/80 sm:h-12"
              aria-hidden
            />
            <p
              role="status"
              aria-live="polite"
              className="mt-5 flex items-center gap-2 text-sm font-semibold text-race-muted"
              data-testid="duel-loading"
            >
              <Spinner className="size-5 text-race-accent" aria-hidden />
              {t("loading")}
            </p>
          </header>

          <div className="mt-6 flex flex-col items-stretch gap-3 sm:flex-row" aria-hidden>
            <div className="h-28 flex-1 animate-pulse border border-race-line/55 border-t-4 border-t-race-accent bg-race-surface" />
            <div className="flex items-center justify-center sm:w-16">
              <span className="font-display text-2xl font-bold text-race-muted">VS</span>
            </div>
            <div className="h-28 flex-1 animate-pulse border border-race-line/55 border-t-4 border-t-blue-600 bg-race-surface dark:border-t-blue-400" />
          </div>

          <div className="mt-8 grid grid-cols-1 gap-3 md:grid-cols-2" aria-hidden>
            <div className="h-48 animate-pulse border border-race-line/55 bg-race-surface" />
            <div className="h-48 animate-pulse border border-race-line/55 bg-race-surface" />
          </div>
        </div>
      </section>
    </main>
  );
}
