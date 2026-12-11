import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { McvvPublicNavbar } from "@/components/organisms";
import type { McvvHomepageContent } from "@/components/templates";
import { McvvDuelPage, type DuelCopy } from "@/components/templates/mcvv-duel-page";
import { type Locale } from "@/i18n/routing";
import { computeDuel, isDuelRunnerId, yearSpan, type Duel } from "@/lib/duel/core";
import { getDuelRankIndex, loadDuelSide } from "@/lib/duel/queries";
import { formatRaceTime } from "@/lib/utils";

type PageProps = Readonly<{
  params: Promise<{ locale: string; id: string; id2: string }>;
}>;

/** Obě strany souboje; null = 404 (neplatné nebo stejné ID, běžec bez výsledku). */
async function loadPair(id: string, id2: string) {
  if (!isDuelRunnerId(id) || !isDuelRunnerId(id2) || id === id2) return null;
  const [a, b] = await Promise.all([loadDuelSide(id), loadDuelSide(id2)]);
  return a && b ? { a, b } : null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale, id, id2 } = await params;
  const pair = await loadPair(id, id2);
  const t = await getTranslations({ locale, namespace: "Runner.duel" });
  return {
    title: pair ? t("metaTitle", { a: pair.a.name, b: pair.b.name }) : t("eyebrow"),
    // Kombinací dvojic jsou miliony – stránky souboje se neindexují, odkazy se sledují.
    robots: { index: false, follow: true },
  };
}

type DuelT = Awaited<ReturnType<typeof getTranslations>>;

function duelCopy(t: DuelT, duel: Duel): DuelCopy {
  const { a, b } = duel;
  const nameOf = (winner: "a" | "b" | "tie") =>
    winner === "a" ? a.name : winner === "b" ? b.name : "";
  const gapNote = (gap: Duel["closest"]) =>
    gap
      ? gap.winner === "tie"
        ? t("diffTie")
        : t("diffFaster", { diff: formatRaceTime(Math.abs(gap.diff)), name: nameOf(gap.winner) })
      : null;
  const pbDiff = a.pb - b.pb;
  return {
    scoreTitle: t("scoreTitle"),
    neverTitle: t("neverTitle"),
    neverHeading: t("neverHeading"),
    neverText: t("neverText", {
      a: a.name,
      aYears: yearSpan(a.first, a.last),
      b: b.name,
      bYears: yearSpan(b.first, b.last),
    }),
    commonYears: t("commonYears"),
    scoreSummary: t("scoreSummary", {
      a: a.name,
      aCount: duel.score.a,
      b: b.name,
      bCount: duel.score.b,
    }),
    ties: duel.score.ties > 0 ? t("ties", { count: duel.score.ties }) : null,
    lastCommon: duel.lastCommon
      ? duel.lastCommon.winner === "tie"
        ? t("lastCommonTie", { year: duel.lastCommon.year })
        : t("lastCommon", { year: duel.lastCommon.year, name: nameOf(duel.lastCommon.winner) })
      : null,
    compareTitle: t("compareTitle"),
    pb: t("pb"),
    pbNote:
      pbDiff === 0
        ? t("pbSame")
        : t("pbDiff", {
            name: pbDiff < 0 ? a.name : b.name,
            diff: formatRaceTime(Math.abs(pbDiff)),
          }),
    starts: t("starts"),
    average: t("average"),
    podiums: t("podiums"),
    podiumsNote: t("podiumsNote", { a: a.categoryWins, b: b.categoryWins }),
    closest: duel.closest ? t("closest", { year: duel.closest.year }) : null,
    closestNote: gapNote(duel.closest),
    biggest: duel.biggest ? t("biggest", { year: duel.biggest.year }) : null,
    biggestNote: gapNote(duel.biggest),
    tableTitle: t("tableTitle"),
    colYear: t("colYear"),
    colDiff: t("colDiff"),
    colFaster: t("colFaster"),
    placeNote: t("placeNote"),
    tie: t("tie"),
    dnf: t("dnf"),
    sameAgeTitle: t("sameAgeTitle"),
    sameAgeSummary:
      duel.sameAge.length > 0
        ? t("sameAgeSummary", {
            a: a.name,
            aCount: duel.sameAgeScore.a,
            b: b.name,
            bCount: duel.sameAgeScore.b,
          })
        : null,
    sameAgeNone: t("sameAgeNone", {
      a: a.name,
      aAges: yearSpan(
        Math.min(...duel.rows.flatMap((r) => (r.a ? [r.a.age] : []))),
        Math.max(...duel.rows.flatMap((r) => (r.a ? [r.a.age] : []))),
      ),
      b: b.name,
      bAges: yearSpan(
        Math.min(...duel.rows.flatMap((r) => (r.b ? [r.b.age] : []))),
        Math.max(...duel.rows.flatMap((r) => (r.b ? [r.b.age] : []))),
      ),
    }),
    colAge: t("colAge"),
  };
}

export default async function RunnerDuelPage({ params }: PageProps) {
  const { locale: requestedLocale, id, id2 } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);

  const pair = await loadPair(id, id2);
  if (!pair) notFound();
  const ranks = await getDuelRankIndex();
  const duel = computeDuel(pair.a, pair.b, ranks);

  const home = await getTranslations({ locale, namespace: "Home" });
  const t = await getTranslations({ locale, namespace: "Runner.duel" });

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
        <McvvDuelPage
          duel={duel}
          copy={duelCopy(t, duel)}
          extra={{
            header: (
              <header>
                <div className="flex items-center gap-3">
                  <span className="h-0.5 w-7 bg-race-accent" />
                  <p className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-race-accent">
                    {t("eyebrow")}
                  </p>
                </div>
                <h1 className="mt-5 font-display text-3xl font-bold text-foreground dark:text-white sm:text-5xl">
                  {duel.a.name} <span className="text-race-muted">{t("vs")}</span> {duel.b.name}
                </h1>
              </header>
            ),
          }}
        />
      </section>
    </main>
  );
}

export const dynamic = "force-dynamic";
