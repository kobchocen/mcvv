import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { WrappedShareButtons } from "@/components/wrapped/wrapped-share-buttons";
import { WRAPPED_VARIANTS, parseVariant } from "@/lib/wrapped/core";
import { loadWrappedCardByToken } from "@/lib/wrapped/load";
import { Link, type Locale } from "@/i18n/routing";

type PageProps = Readonly<{
  params: Promise<{ locale: string; token: string }>;
  searchParams: Promise<{ styl?: string }>;
}>;

/** Tajná osobní stránka: neindexovat, neposílat token v Refereru. */
export const metadata: Metadata = {
  title: "Tvoje MCVV Wrapped",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false },
  },
  referrer: "no-referrer",
};

export const dynamic = "force-dynamic";

const STYLE_NAMES: Record<string, string> = {
  A: "Tmavá",
  B: "Telemetrie",
  C: "Světlá",
  D: "Oranžová",
};

export default async function WrappedCardPage({ params, searchParams }: PageProps) {
  const { locale, token } = await params;
  setRequestLocale(locale as Locale);
  const card = await loadWrappedCardByToken(token);
  if (!card) notFound();
  const variant = parseVariant((await searchParams).styl);
  const imageUrl = (v: string) => `/${locale}/karta/${token}/obrazek?styl=${v}`;
  const filename = `MCVV-Wrapped-${card.year}-${variant}.png`;

  return (
    <main className="px-4 py-10 sm:px-6 lg:px-8" data-testid="wrapped-page">
      <div className="mx-auto max-w-5xl">
        <p className="font-display text-sm font-semibold uppercase tracking-[0.2em] text-race-accent">
          MCVV Wrapped · {card.edition}. ročník
        </p>
        <h1 className="mt-2 font-display text-4xl font-bold text-foreground dark:text-white">
          Tvoje osobní karta {card.year}
        </h1>
        <p className="mt-3 max-w-2xl text-race-muted">
          Tvůj čas, pořadí, osobák a počet startů na Verandě. Vyber si styl a kartu sdílej nebo
          stáhni. Odkaz je jen tvůj, nikde ho nezveřejňujeme.
        </p>

        <div className="mt-8 grid gap-8 md:grid-cols-[minmax(0,420px)_1fr] md:items-start">
          {/* eslint-disable-next-line @next/next/no-img-element -- dynamický PNG z next/og */}
          <img
            src={imageUrl(variant)}
            width={1080}
            height={1920}
            alt={`Karta MCVV Wrapped ${card.year}, styl ${STYLE_NAMES[variant]}`}
            className="h-auto w-full max-w-[420px] rounded-2xl shadow-lg"
            data-testid="wrapped-card"
          />
          <div className="space-y-8">
            <section>
              <h2 className="font-display text-xl font-semibold">Styl karty</h2>
              <ul className="mt-3 grid grid-cols-4 gap-3" data-testid="wrapped-styles">
                {WRAPPED_VARIANTS.map((v) => (
                  <li key={v}>
                    <Link
                      href={{ pathname: "/karta/[token]", params: { token }, query: { styl: v } }}
                      aria-current={v === variant ? "true" : undefined}
                      className={
                        v === variant
                          ? "block rounded-xl border-2 border-race-accent p-1"
                          : "block rounded-xl border-2 border-transparent p-1 hover:border-race-line"
                      }
                      replace
                      scroll={false}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- náhled stylu */}
                      <img
                        src={imageUrl(v)}
                        width={108}
                        height={192}
                        alt=""
                        loading="lazy"
                        className="h-auto w-full rounded-lg"
                      />
                      <span className="mt-1 block text-center text-xs font-semibold">
                        {STYLE_NAMES[v]}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
            <WrappedShareButtons imageUrl={imageUrl(variant)} filename={filename} />
            <section className="border border-race-line bg-race-surface p-5">
              <p className="font-display text-lg font-semibold">
                Vidíme se za rok! {card.nextEdition.edition}. ročník · neděle{" "}
                {card.nextEdition.date}
              </p>
              <p className="mt-1 text-sm text-race-muted">Velká Veranda, Choceň</p>
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}
