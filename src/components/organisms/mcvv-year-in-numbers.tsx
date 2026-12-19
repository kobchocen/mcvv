import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { RunnerNameLink } from "@/components/molecules";
import {
  YEAR_IN_NUMBERS_CLOSE_ID,
  YEAR_IN_NUMBERS_ID,
} from "@/components/molecules/year-in-numbers-button";
import { firstSundayOfDecember, RACE_TIME_ZONE } from "@/lib/date/race-schedule";
import type { YearNumbers } from "@/lib/stats/year-in-numbers";
import { formatRaceTime } from "@/lib/utils";

/** Překlady namespace „YearInNumbers“ (getTranslations). */
type Translate = (key: string, values?: Record<string, string | number>) => string;

export type McvvYearInNumbersProps = {
  numbers: YearNumbers;
  t: Translate;
  /** BCP 47 tag pro čísla a datum. */
  intl: string;
  /** Poslední ročník v archivu → dlaždice s pozvánkou na další ročník (D12). */
  isLatest: boolean;
  /** Vítěz oficiální soutěže týmů (od 2026); jinak null. */
  teamWinner?: string | null;
  /** Grafy (G1–G9) pod dlaždicemi. */
  charts?: ReactNode;
};

type Tile = { key: string; label: string; value: ReactNode; note?: ReactNode };

function joinNames(names: ReactNode[], and: string): ReactNode {
  return names.map((name, index) => (
    <span key={index}>
      {index > 0 ? (index === names.length - 1 ? ` ${and} ` : ", ") : null}
      {name}
    </span>
  ));
}

function NoteParts({ parts }: { parts: ReactNode[] }) {
  const shown = parts.filter((part) => part !== null && part !== undefined && part !== "");
  return (
    <>
      {shown.map((part, index) => (
        <span key={index}>
          {index > 0 ? " · " : null}
          {part}
        </span>
      ))}
    </>
  );
}

/**
 * „N. ročník v číslech“ v archivu výsledků: sbalená sekce (details) s dlaždicemi D1–D12
 * podle návrhu (vzhled jako karty na /statistiky). Rozbaluje ji YearInNumbersButton v kartě
 * ročníku. Muži a ženy vždy zvlášť.
 */
export function McvvYearInNumbers({
  numbers: y,
  t,
  intl,
  isLatest,
  teamWinner,
  charts,
}: McvvYearInNumbersProps) {
  const number = (value: number) => new Intl.NumberFormat(intl).format(value);
  const percent = (value: number) =>
    new Intl.NumberFormat(intl, { style: "percent", maximumFractionDigits: 0 }).format(value / 100);
  const sexSplit = (bySex: { M: number; F: number }) =>
    t("sexSplit", { men: number(bySex.M), women: number(bySex.F) });
  const vsLast = (current: number, previous: number | null) => {
    if (previous === null) return null;
    const diff = current - previous;
    if (diff === 0) return t("sameAsLast");
    return t(diff > 0 ? "moreThanLast" : "lessThanLast", { diff: number(Math.abs(diff)) });
  };
  const person = (p: { runnerId: string; name: string; time: number }) => (
    <>
      <RunnerNameLink id={p.runnerId} name={p.name} /> · {formatRaceTime(p.time)}
    </>
  );

  const p = y.participants;
  const participantsDiff =
    p.previous === null || y.previousYear === null
      ? null
      : p.total === p.previous
        ? t("sameAsYear", { year: y.previousYear })
        : t(p.total > p.previous ? "moreThanYear" : "lessThanYear", {
            diff: number(Math.abs(p.total - p.previous)),
            year: y.previousYear,
            count: number(p.previous),
          });

  const avg = y.averageTime;
  const avgDiff =
    avg.previous === null
      ? null
      : avg.all === avg.previous
        ? t("sameAsLast")
        : t(avg.all < avg.previous ? "fasterThanLast" : "slowerThanLast", {
            seconds: number(Math.abs(avg.all - avg.previous)),
            time: formatRaceTime(avg.previous),
          });

  const cr = y.courseRecords;
  const crM = cr.bySex.M;
  const crF = cr.bySex.F;
  const years = (list: number[]) => list.join(", ");
  const recordLine =
    crM && crF
      ? years(crM.years) === years(crF.years)
        ? t("recordsSameYear", {
            men: formatRaceTime(crM.time),
            women: formatRaceTime(crF.time),
            years: years(crM.years),
          })
        : t("recordsDifferentYears", {
            men: formatRaceTime(crM.time),
            menYears: years(crM.years),
            women: formatRaceTime(crF.time),
            womenYears: years(crF.years),
          })
      : null;

  const all = y.allEditions;
  const allNote =
    y.edition === 1 ? (
      t("firstEdition")
    ) : (
      <NoteParts
        parts={[
          all.runners.length > 0 && all.runners.length <= 3
            ? joinNames(
                all.runners.map((r) => (
                  <RunnerNameLink key={r.runnerId} id={r.runnerId} name={r.name} />
                )),
                t("and"),
              )
            : null,
          t("allEditionsNote", { editions: y.edition }),
        ]}
      />
    );

  const tiles: Tile[] = [
    {
      key: "participants",
      label: t("participants"),
      value: number(p.total),
      note: <NoteParts parts={[participantsDiff, sexSplit(p.bySex)]} />,
    },
    {
      key: "newcomers",
      label: t("newcomers"),
      value: number(y.newcomers.total),
      note: (
        <NoteParts parts={[t("newcomersNote"), vsLast(y.newcomers.total, y.newcomers.previous)]} />
      ),
    },
    {
      key: "personalRecords",
      label: t("personalRecords"),
      value: number(y.personalRecords.total),
      note: (
        <NoteParts
          parts={[
            t("personalRecordsNote"),
            vsLast(y.personalRecords.total, y.personalRecords.previous),
          ]}
        />
      ),
    },
    {
      key: "averageTime",
      label: t("averageTime"),
      value: formatRaceTime(avg.all),
      note: (
        <NoteParts
          parts={[
            avgDiff,
            avg.bySex.M !== null && avg.bySex.F !== null
              ? t("sexSplit", {
                  men: formatRaceTime(avg.bySex.M),
                  women: formatRaceTime(avg.bySex.F),
                })
              : null,
          ]}
        />
      ),
    },
    {
      key: "courseRecords",
      label: t("courseRecords"),
      value: number(cr.broken),
      note: (
        <NoteParts
          parts={[
            cr.broken === 0 ? t("recordsNone") : t("recordsBroken", { count: cr.broken }),
            recordLine,
          ]}
        />
      ),
    },
    {
      key: "ageRecords",
      label: t("ageRecords"),
      value: number(y.ageRecords.total),
      note: sexSplit(y.ageRecords.bySex),
    },
    { key: "allEditions", label: t("allEditions"), value: number(all.count), note: allNote },
    {
      key: "veterans",
      label: t("veterans"),
      value: number(y.veterans.total),
      note: (
        <NoteParts
          parts={[
            t("veteransNote", { threshold: y.veterans.threshold }),
            sexSplit(y.veterans.bySex),
          ]}
        />
      ),
    },
    {
      key: "youngest",
      label: t("youngest"),
      value: y.youngest ? t("age", { age: y.youngest.age }) : "—",
      note: y.youngest ? person(y.youngest) : null,
    },
    {
      key: "oldest",
      label: t("oldest"),
      value: y.oldest ? t("age", { age: y.oldest.age }) : "—",
      note: y.oldest ? person(y.oldest) : null,
    },
    {
      key: "womenShare",
      label: t("womenShare"),
      value: percent(p.womenPercent),
      note: t("womenShareNote", { women: number(p.bySex.F), total: number(p.total) }),
    },
    {
      key: "clubs",
      label: t("clubs"),
      value: percent(y.clubs.percent),
      note: (
        <NoteParts
          parts={[
            t("clubsNote", {
              count: number(y.clubs.inLargeClubs),
              total: number(p.total),
              clubs: y.clubs.clubs,
            }),
            teamWinner ? t("teamWinner", { team: teamWinner }) : null,
          ]}
        />
      ),
    },
  ];

  let invitation: string | null = null;
  if (isLatest) {
    const next = y.year + 1;
    const date = new Date(Date.UTC(next, 11, firstSundayOfDecember(next), 12)).toLocaleDateString(
      intl,
      { day: "numeric", month: "long", year: "numeric", timeZone: RACE_TIME_ZONE },
    );
    invitation = t("invitationText", { edition: y.edition + 1, date });
  }

  return (
    <>
      <span id={YEAR_IN_NUMBERS_CLOSE_ID} className="block scroll-mt-20" />
      <section id={YEAR_IN_NUMBERS_ID} className="group mb-10 scroll-mt-20">
        <div className="flex items-center justify-between gap-3 rounded-lg border border-race-line/50 bg-race-surface px-4 py-3">
          <h3 className="font-display text-xl font-semibold sm:text-2xl">
            {t("title", { edition: y.edition })}
          </h3>
          <span className="shrink-0 text-sm font-semibold text-race-accent">
            <a
              href={`#${YEAR_IN_NUMBERS_ID}`}
              className="inline-flex items-center gap-1 group-target:hidden"
            >
              {t("expand")}
              <ChevronDown className="size-4" aria-hidden="true" />
            </a>
            <a
              href={`#${YEAR_IN_NUMBERS_CLOSE_ID}`}
              className="hidden items-center gap-1 group-target:inline-flex"
            >
              {t("collapse")}
              <ChevronDown className="size-4 rotate-180" aria-hidden="true" />
            </a>
          </span>
        </div>

        <div className="mt-3 hidden group-target:block">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {tiles.map((tile) => (
              <article
                key={tile.key}
                data-tile={tile.key}
                className="min-w-0 rounded-xl border border-race-line/50 bg-race-surface px-3 py-2.5 sm:px-4 sm:py-3.5"
              >
                <h4 className="text-[11px] font-bold uppercase tracking-[0.12em] text-race-accent">
                  {tile.label}
                </h4>
                <div className="mt-1 font-display text-3xl font-bold leading-tight text-foreground sm:text-4xl dark:text-white">
                  {tile.value}
                </div>
                {tile.note ? (
                  <p className="mt-1 text-[11px] leading-snug text-race-muted sm:text-xs">
                    {tile.note}
                  </p>
                ) : null}
              </article>
            ))}
            {invitation ? (
              <article
                data-tile="invitation"
                className="col-span-2 rounded-xl border border-race-accent/50 bg-race-accent/10 px-3 py-2.5 sm:col-span-3 sm:px-4 sm:py-3.5 lg:col-span-4"
              >
                <h4 className="text-[11px] font-bold uppercase tracking-[0.12em] text-race-accent">
                  {t("invitation")}
                </h4>
                <p className="mt-1 font-display text-lg font-semibold text-foreground sm:text-xl dark:text-white">
                  {invitation}
                </p>
              </article>
            ) : null}
          </div>
          {charts}
          <p className="mt-2 text-xs text-race-muted">{t("footnote", { year: y.year })}</p>
        </div>
      </section>
    </>
  );
}
