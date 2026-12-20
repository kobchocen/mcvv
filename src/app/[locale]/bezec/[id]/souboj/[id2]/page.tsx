import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { DuelLoadingProvider } from "@/components/molecules/duel-loading";
import { McvvPublicNavbar } from "@/components/organisms";
import type { McvvHomepageContent } from "@/components/templates";
import {
  DuelClubs,
  DuelPhotos,
  DuelTrend,
  GenerationBadge,
} from "@/components/templates/mcvv-duel-extras";
import { DuelCompareRow, McvvDuelPage, type DuelCopy } from "@/components/templates/mcvv-duel-page";
import {
  DuelChart,
  DuelHeader,
  DuelProfileLinks,
  type DuelHeaderCard,
} from "@/components/templates/mcvv-duel-sections";
import { type Locale } from "@/i18n/routing";
import {
  computeDuel,
  formatDuelTotalTime,
  isDuelRunnerId,
  yearSpan,
  type Duel,
} from "@/lib/duel/core";
import {
  averageDiff,
  bestSexPlace,
  biggestImprovement,
  clubSpans,
  duelStreaks,
  generationGap,
  recordCounts,
  sameClubYears,
  scoreEvolution,
  timeStdDev,
} from "@/lib/duel/extras";
import {
  getDuelCategoryAges,
  getDuelRankIndex,
  loadCommonPhotos,
  loadDuelPortraits,
  loadDuelSide,
} from "@/lib/duel/queries";
import { getRecordSettersByYear } from "@/lib/stats/record-setters";
import { duelOgImageUrl } from "@/lib/duel/og-url";
import { formatRaceTime } from "@/lib/utils";
import { Link } from "@/i18n/routing";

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
    // Karta souboje (Z10) absolutně podle veřejné adresy prostředí. Obrázek z
    // opengraph-image by Next složil s interní adresou kontejneru (http://localhost:3001);
    // twitter jinak dědí výchozí obrázek z layoutu.
    ...(pair
      ? {
          openGraph: {
            images: [
              {
                url: duelOgImageUrl(locale, id, id2),
                width: 1200,
                height: 630,
                alt: t("metaTitle", { a: pair.a.name, b: pair.b.name }),
              },
            ],
          },
          twitter: {
            card: "summary_large_image" as const,
            title: t("metaTitle", { a: pair.a.name, b: pair.b.name }),
            images: [duelOgImageUrl(locale, id, id2)],
          },
        }
      : {}),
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
    commonTotal: t("commonTotal"),
    commonTotalNote: duel.commonTotal
      ? duel.commonTotal.winner === "tie"
        ? t("diffTie")
        : t("diffFaster", {
            diff: formatDuelTotalTime(Math.abs(duel.commonTotal.diff)),
            name: nameOf(duel.commonTotal.winner),
          })
      : null,
    yearsTotal: duel.commonTotal ? t("totalRow", { count: duel.commonTotal.count }) : null,
    sameAgeTotal: duel.sameAgeTotal ? t("totalRow", { count: duel.sameAgeTotal.count }) : null,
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
  const [ranks, portraits, setters, categoryAges, photos] = await Promise.all([
    getDuelRankIndex(),
    loadDuelPortraits([pair.a.id, pair.b.id]),
    getRecordSettersByYear(),
    getDuelCategoryAges(),
    loadCommonPhotos(pair.a.id, pair.b.id),
  ]);
  const duel = computeDuel(pair.a, pair.b, ranks);

  const home = await getTranslations({ locale, namespace: "Home" });
  const t = await getTranslations({ locale, namespace: "Runner.duel" });

  const runnerT = await getTranslations({ locale, namespace: "Runner" });
  const never = duel.common.length === 0;
  const nameOf = (side: "a" | "b") => duel[side].name;
  const fmtYears = (years: number[]) => years.join(", ");

  // Z1–Z3
  const streaks = duelStreaks(duel);
  const avg = averageDiff(duel);
  const evolution = scoreEvolution(duel);
  const trend = never ? null : (
    <DuelTrend
      title={t("trendTitle")}
      streakLabel={t("longestStreak")}
      streakA={t("streakValue", { name: nameOf("a"), count: streaks.longest.a })}
      streakB={t("streakValue", { name: nameOf("b"), count: streaks.longest.b })}
      current={
        streaks.current
          ? t("currentStreak", {
              name: nameOf(streaks.current.side),
              count: streaks.current.length,
            })
          : null
      }
      average={
        avg === null
          ? null
          : avg === 0
            ? t("averageDiffTie")
            : t("averageDiff", {
                name: nameOf(avg < 0 ? "a" : "b"),
                diff: formatRaceTime(Math.abs(avg)),
              })
      }
      evolutionLabel={t("scoreEvolution")}
      points={evolution.points}
      leadChanges={
        evolution.leadChanges.length
          ? t("leadChanges", { years: fmtYears(evolution.leadChanges) })
          : t("noLeadChange")
      }
    />
  );

  // Z4, Z7, Z8, Z9 – řádky srovnání
  const ages = new Map(categoryAges);
  const records = {
    a: recordCounts(setters, ages, duel.a.id),
    b: recordCounts(setters, ages, duel.b.id),
  };
  const sexPlace = (side: "a" | "b") => {
    const best = bestSexPlace(duel, side);
    return best ? (
      <>
        {best.place}. <span className="text-xs text-race-dim">({best.year})</span>
      </>
    ) : (
      "–"
    );
  };
  const std = { a: timeStdDev(duel, "a"), b: timeStdDev(duel, "b") };
  const improvement = (side: "a" | "b") => {
    const best = biggestImprovement(duel, side);
    return best ? (
      <>
        −{formatRaceTime(best.gain)}{" "}
        <span className="text-xs text-race-dim">
          ({best.from}→{best.to})
        </span>
      </>
    ) : (
      "–"
    );
  };
  const compareRows = (
    <>
      <DuelCompareRow
        label={t("bestSexPlace")}
        note={t("bestSexPlaceNote", { aSex: duel.a.sex, bSex: duel.b.sex })}
        a={sexPlace("a")}
        b={sexPlace("b")}
      />
      <DuelCompareRow label={t("courseRecords")} a={records.a.course} b={records.b.course} />
      <DuelCompareRow label={t("ageRecords")} a={records.a.age} b={records.b.age} />
      <DuelCompareRow
        label={t("stability")}
        note={
          std.a !== null && std.b !== null
            ? std.a === std.b
              ? t("stabilitySame")
              : t("stabilityNote", { name: nameOf(std.a < std.b ? "a" : "b") })
            : null
        }
        a={std.a === null ? "–" : `±${formatRaceTime(std.a)}`}
        b={std.b === null ? "–" : `±${formatRaceTime(std.b)}`}
      />
      <DuelCompareRow label={t("improvement")} a={improvement("a")} b={improvement("b")} />
    </>
  );

  // Z5
  const clubItems = (side: "a" | "b") =>
    clubSpans(duel, side).map((span) => (
      <span key={`${span.name}-${span.first}`}>
        {span.slug ? (
          <Link
            href={{ pathname: "/kluby/[slug]", params: { slug: span.slug } }}
            className="font-semibold hover:underline"
          >
            {span.name}
          </Link>
        ) : (
          <span className="font-semibold">{span.name}</span>
        )}{" "}
        <span className="text-race-muted">{yearSpan(span.first, span.last)}</span>
      </span>
    ));
  const sameClub = sameClubYears(duel);
  const clubs = (
    <DuelClubs
      title={t("clubsTitle")}
      duel={duel}
      clubs={{ a: clubItems("a"), b: clubItems("b") }}
      sameClub={sameClub.length ? t("sameClub", { years: fmtYears(sameClub) }) : t("sameClubNone")}
    />
  );

  // Z6
  const gap = generationGap(duel);

  const headerCard = (side: "a" | "b"): DuelHeaderCard => {
    const summary = duel[side];
    const last = [...duel.rows].reverse().find((row) => row[side])?.[side];
    return {
      hasPhoto: portraits.has(summary.id),
      photoVersion: portraits.get(summary.id) ?? null,
      club: last?.clubName || null,
      startsSpan: t("startsSpan", {
        count: summary.starts,
        span: yearSpan(summary.first, summary.last),
      }),
    };
  };

  return (
    <DuelLoadingProvider>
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
                <DuelHeader
                  duel={duel}
                  cards={{ a: headerCard("a"), b: headerCard("b") }}
                  sharePath={`/${locale}/bezec/${duel.a.id}/souboj/${duel.b.id}`}
                  copy={{
                    eyebrow: t("eyebrow"),
                    vs: t("vs"),
                    sideA: t("sideA"),
                    sideB: t("sideB"),
                    swap: t("swap"),
                    changeOpponent: t("changeOpponent"),
                    pickerPlaceholder: t("pickerPlaceholder"),
                    pickerEmpty: t("pickerEmpty"),
                    pickerHint: t("pickerHint"),
                    share: t("share"),
                    linkCopied: t("linkCopied"),
                    copyFailed: t("copyFailed"),
                    shareTitle: t("metaTitle", { a: duel.a.name, b: duel.b.name }),
                  }}
                />
              ),
              afterScore: trend,
              compareRows,
              sameAgeBadge: gap ? <GenerationBadge label={t("generation", { gap })} /> : null,
              sameAgeHighlight: gap !== null,
              afterSameAge: (
                <DuelPhotos
                  title={t("photosTitle")}
                  photos={photos}
                  name={t("metaTitle", { a: duel.a.name, b: duel.b.name })}
                  labels={{
                    loadMore: runnerT("loadMore"),
                    close: runnerT("close"),
                    previous: runnerT("previousPhoto"),
                    next: runnerT("nextPhoto"),
                  }}
                />
              ),
              afterCompare: (
                <>
                  <DuelChart
                    duel={duel}
                    title={t("chartTitle")}
                    marks={t("chartMarks")}
                    note={t("chartNote")}
                  />
                  {clubs}
                </>
              ),
              footer: <DuelProfileLinks duel={duel} label={(name) => t("profileLink", { name })} />,
            }}
          />
        </section>
      </main>
    </DuelLoadingProvider>
  );
}

export const dynamic = "force-dynamic";
