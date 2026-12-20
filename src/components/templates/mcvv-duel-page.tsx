import type { ReactNode } from "react";

import type { Duel, DuelSide, DuelTotal, DuelWinner } from "@/lib/duel/core";
import { formatDuelTotalTime, yearSpan } from "@/lib/duel/core";
import { formatRaceTime } from "@/lib/utils";

/** Barvy běžců: A = akcent webu, B = modrá jako modrá část grafu výkonnosti na profilu. */
export const DUEL_COLOR: Record<DuelSide, string> = {
  a: "text-race-accent",
  b: "text-blue-600 dark:text-blue-400",
};
export const DUEL_BG: Record<DuelSide, string> = {
  a: "bg-race-accent",
  b: "bg-blue-600 dark:bg-blue-500",
};

/** Texty stránky souboje (Runner.duel.*), už přeložené. */
export type DuelCopy = {
  scoreTitle: string;
  neverTitle: string;
  neverHeading: string;
  neverText: string;
  commonYears: string;
  scoreSummary: string;
  lastCommon: string | null;
  ties: string | null;
  compareTitle: string;
  pb: string;
  pbNote: string;
  starts: string;
  average: string;
  podiums: string;
  podiumsNote: string;
  closest: string | null;
  closestNote: string | null;
  biggest: string | null;
  biggestNote: string | null;
  /** Popisek řádku „Celkový čas (společné)“ ve Srovnání. */
  commonTotal: string;
  /** Poznámka pod ním ve stylu diffFaster / diffTie. */
  commonTotalNote: string | null;
  /** Popisek součtového řádku tabulek, „Celkem (5)“; null = řádek se nezobrazí. */
  yearsTotal: string | null;
  sameAgeTotal: string | null;
  tableTitle: string;
  colYear: string;
  colDiff: string;
  colFaster: string;
  placeNote: string;
  tie: string;
  dnf: string;
  sameAgeTitle: string;
  sameAgeSummary: string | null;
  sameAgeNone: string;
  colAge: string;
};

export type DuelExtra = {
  /** S1 (hlavička) a další bloky z navazujících PR; bez nich se ukáže jen nadpis. */
  header?: ReactNode;
  afterScore?: ReactNode;
  compareRows?: ReactNode;
  afterCompare?: ReactNode;
  sameAgeBadge?: ReactNode;
  sameAgeHighlight?: boolean;
  afterSameAge?: ReactNode;
  footer?: ReactNode;
};

const CARD = "border border-race-line/55 bg-race-surface";
const LABEL = "text-xs font-semibold uppercase tracking-wide text-race-dim";

export function DuelSection({
  id,
  title,
  children,
}: Readonly<{ id: string; title: ReactNode; children: ReactNode }>) {
  return (
    <section id={id} className="mt-12" data-testid={`duel-${id}`}>
      <h2 className="font-display text-2xl font-semibold text-foreground dark:text-white">
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function DuelSwatch({ side }: Readonly<{ side: DuelSide }>) {
  return <span aria-hidden="true" className={`inline-block size-3 shrink-0 ${DUEL_BG[side]}`} />;
}

/** Řádek srovnávací tabulky: hodnota A | ukazatel (a poznámka) | hodnota B. */
export function DuelCompareRow({
  label,
  note,
  a,
  b,
}: Readonly<{ label: ReactNode; note?: ReactNode; a: ReactNode; b: ReactNode }>) {
  return (
    <tr className="border-b border-race-line/40 last:border-b-0">
      <td
        className={`w-[32%] px-2 py-2.5 text-right font-display text-base font-semibold sm:text-lg ${DUEL_COLOR.a}`}
      >
        {a}
      </td>
      <td className="w-[36%] px-2 py-2.5 text-center">
        <div className={LABEL}>{label}</div>
        {note ? <div className="mt-0.5 text-xs text-race-muted">{note}</div> : null}
      </td>
      <td
        className={`w-[32%] px-2 py-2.5 text-left font-display text-base font-semibold sm:text-lg ${DUEL_COLOR.b}`}
      >
        {b}
      </td>
    </tr>
  );
}

/** Barva rozdílu podle rychlejšího běžce, při shodě tlumená. */
function diffColor(winner: DuelWinner): string {
  return winner === "tie" ? "text-race-muted" : DUEL_COLOR[winner];
}

/**
 * Součtový řádek pod tabulkou „Ročník po ročníku“ nebo „Souboj ve stejném věku“:
 * Celkem (n) | celkový čas A | celkový čas B | celkový rozdíl v barvě rychlejšího.
 * `fasterColumn` přidá 5. buňku pro sloupec „Rychlejší“ (jen na desktopu).
 */
export function DuelTotalRow({
  label,
  total,
  fasterColumn = false,
}: Readonly<{ label: string; total: DuelTotal; fasterColumn?: boolean }>) {
  return (
    <tr className="border-t-2 border-race-line font-semibold" data-testid="duel-total-row">
      <td className="px-2 py-2 whitespace-nowrap sm:px-3">{label}</td>
      <td className={`px-2 py-2 font-display sm:px-3 ${DUEL_COLOR.a}`}>
        {formatDuelTotalTime(total.aTime)}
      </td>
      <td className={`px-2 py-2 font-display sm:px-3 ${DUEL_COLOR.b}`}>
        {formatDuelTotalTime(total.bTime)}
      </td>
      <td
        className={`px-2 py-2 text-right whitespace-nowrap sm:px-3 ${diffColor(total.winner)}`}
        data-testid="duel-total-diff"
      >
        {formatDuelTotalTime(Math.abs(total.diff))}
      </td>
      {fasterColumn ? <td className="hidden px-3 py-2 sm:table-cell" /> : null}
    </tr>
  );
}

function winnerName(duel: Duel, winner: DuelWinner, tie: string): string {
  return winner === "a" ? duel.a.name : winner === "b" ? duel.b.name : tie;
}

export function McvvDuelPage({
  duel,
  copy,
  extra = {},
}: Readonly<{ duel: Duel; copy: DuelCopy; extra?: DuelExtra }>) {
  const { a, b } = duel;
  const never = duel.common.length === 0;
  const scoreTotal = duel.score.a + duel.score.b + duel.score.ties;
  const rowsDesc = [...duel.rows].reverse();

  return (
    <div className="mx-auto max-w-4xl" data-testid="duel-page">
      {extra.header}

      {never ? (
        <DuelSection id="s2" title={copy.neverTitle}>
          <div className={`${CARD} border-l-4 border-l-race-accent p-5`} data-testid="duel-never">
            <p className="font-display text-xl font-semibold text-foreground dark:text-white">
              {copy.neverHeading}
            </p>
            <p className="mt-2 text-sm text-race-muted">{copy.neverText}</p>
          </div>
        </DuelSection>
      ) : (
        <DuelSection id="s2" title={copy.scoreTitle}>
          <div className={`${CARD} p-4 sm:p-6`}>
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className={`flex items-center gap-1.5 ${LABEL}`}>
                  <DuelSwatch side="a" />
                  {a.name}
                </div>
                <div
                  className={`mt-1 font-display text-5xl font-bold ${DUEL_COLOR.a}`}
                  data-testid="duel-score-a"
                >
                  {duel.score.a}
                </div>
              </div>
              <div className="pb-2 text-center">
                <div className={LABEL}>{copy.commonYears}</div>
                <div className="mt-1 font-display text-3xl font-bold text-foreground dark:text-white">
                  {duel.common.length}
                </div>
                <div className="text-xs text-race-muted">
                  {yearSpan(duel.common[0], duel.common[duel.common.length - 1])}
                </div>
              </div>
              <div className="text-right">
                <div className={`flex items-center justify-end gap-1.5 ${LABEL}`}>
                  {b.name}
                  <DuelSwatch side="b" />
                </div>
                <div
                  className={`mt-1 font-display text-5xl font-bold ${DUEL_COLOR.b}`}
                  data-testid="duel-score-b"
                >
                  {duel.score.b}
                </div>
              </div>
            </div>
            <div className="mt-4 flex h-3.5 bg-race-line/40" aria-hidden="true">
              <span
                className={DUEL_BG.a}
                style={{ width: `${(duel.score.a / scoreTotal) * 100}%` }}
              />
              <span
                className="bg-race-line"
                style={{ width: `${(duel.score.ties / scoreTotal) * 100}%` }}
              />
              <span
                className={DUEL_BG.b}
                style={{ width: `${(duel.score.b / scoreTotal) * 100}%` }}
              />
            </div>
            <p className="mt-3 text-sm text-race-muted">
              {copy.scoreSummary}
              {copy.ties ? ` ${copy.ties}` : ""}
              {copy.lastCommon ? ` ${copy.lastCommon}` : ""}
            </p>
          </div>
        </DuelSection>
      )}

      {extra.afterScore}

      <DuelSection id="s3" title={copy.compareTitle}>
        <div className={`${CARD} overflow-x-auto px-2 py-1 sm:px-4`}>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-race-line">
                <th className={`px-2 py-2.5 text-right text-sm font-semibold ${DUEL_COLOR.a}`}>
                  <span className="inline-flex items-center gap-1.5">
                    <DuelSwatch side="a" />
                    {a.name}
                  </span>
                </th>
                <th />
                <th className={`px-2 py-2.5 text-left text-sm font-semibold ${DUEL_COLOR.b}`}>
                  <span className="inline-flex items-center gap-1.5">
                    <DuelSwatch side="b" />
                    {b.name}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              <DuelCompareRow
                label={copy.pb}
                note={copy.pbNote}
                a={
                  <>
                    {formatRaceTime(a.pb)}{" "}
                    <span className="text-xs font-normal text-race-dim">({a.pbYear})</span>
                  </>
                }
                b={
                  <>
                    {formatRaceTime(b.pb)}{" "}
                    <span className="text-xs font-normal text-race-dim">({b.pbYear})</span>
                  </>
                }
              />
              <DuelCompareRow label={copy.starts} a={a.starts} b={b.starts} />
              <DuelCompareRow
                label={copy.average}
                a={formatRaceTime(a.average)}
                b={formatRaceTime(b.average)}
              />
              <DuelCompareRow
                label={copy.podiums}
                note={copy.podiumsNote}
                a={a.categoryPodiums}
                b={b.categoryPodiums}
              />
              {duel.closest && copy.closest ? (
                <DuelCompareRow
                  label={copy.closest}
                  note={copy.closestNote}
                  a={formatRaceTime(duel.rows.find((r) => r.year === duel.closest!.year)!.a!.time)}
                  b={formatRaceTime(duel.rows.find((r) => r.year === duel.closest!.year)!.b!.time)}
                />
              ) : null}
              {duel.biggest && copy.biggest ? (
                <DuelCompareRow
                  label={copy.biggest}
                  note={copy.biggestNote}
                  a={formatRaceTime(duel.rows.find((r) => r.year === duel.biggest!.year)!.a!.time)}
                  b={formatRaceTime(duel.rows.find((r) => r.year === duel.biggest!.year)!.b!.time)}
                />
              ) : null}
              {duel.commonTotal ? (
                <DuelCompareRow
                  label={copy.commonTotal}
                  note={
                    copy.commonTotalNote ? (
                      <span
                        className={diffColor(duel.commonTotal.winner)}
                        data-testid="duel-common-total-note"
                      >
                        {copy.commonTotalNote}
                      </span>
                    ) : null
                  }
                  a={formatDuelTotalTime(duel.commonTotal.aTime)}
                  b={formatDuelTotalTime(duel.commonTotal.bTime)}
                />
              ) : null}
              {extra.compareRows}
            </tbody>
          </table>
        </div>
      </DuelSection>

      {extra.afterCompare}

      <DuelSection id="s5" title={copy.tableTitle}>
        <div className={`${CARD} overflow-x-auto`}>
          <table className="w-full border-collapse text-left text-sm" data-testid="duel-years">
            <thead>
              <tr className={`border-b border-race-line ${LABEL}`}>
                <th className="px-2 py-2 sm:px-3">{copy.colYear}</th>
                <th className={`px-2 py-2 sm:px-3 ${DUEL_COLOR.a}`}>{a.name}</th>
                <th className={`px-2 py-2 sm:px-3 ${DUEL_COLOR.b}`}>{b.name}</th>
                <th className="px-2 py-2 text-right sm:px-3">{copy.colDiff}</th>
                <th className="hidden px-3 py-2 sm:table-cell">{copy.colFaster}</th>
              </tr>
            </thead>
            <tbody>
              {rowsDesc.map((row) => {
                const winner: DuelWinner | null =
                  row.diff === null ? null : row.diff < 0 ? "a" : row.diff > 0 ? "b" : "tie";
                const cell = (side: DuelSide) => {
                  const entry = row[side];
                  const dnf = side === "a" ? row.aDnf : row.bDnf;
                  if (entry) {
                    return (
                      <>
                        <span className={`font-display font-semibold ${DUEL_COLOR[side]}`}>
                          {formatRaceTime(entry.time)}
                        </span>
                        <div className="text-xs text-race-muted">
                          {entry.categoryName} · {entry.categoryPlace}.
                        </div>
                      </>
                    );
                  }
                  if (dnf) {
                    return (
                      <>
                        <span className="font-display font-semibold text-race-muted">
                          {copy.dnf}
                        </span>
                        <div className="text-xs text-race-muted">{dnf.categoryName}</div>
                      </>
                    );
                  }
                  return <span className="text-race-dim">–</span>;
                };
                return (
                  <tr key={row.year} className="border-b border-race-line/40 last:border-b-0">
                    <td className="px-2 py-2 align-top font-medium text-race-accent sm:px-3">
                      {row.year}
                    </td>
                    <td className="px-2 py-2 align-top sm:px-3">{cell("a")}</td>
                    <td className="px-2 py-2 align-top sm:px-3">{cell("b")}</td>
                    <td className="px-2 py-2 text-right align-top whitespace-nowrap sm:px-3">
                      {row.diff === null ? (
                        <span className="text-race-dim">–</span>
                      ) : (
                        <span className={winner && winner !== "tie" ? DUEL_COLOR[winner] : ""}>
                          {formatRaceTime(Math.abs(row.diff))}
                        </span>
                      )}
                    </td>
                    <td className="hidden px-3 py-2 align-top sm:table-cell">
                      {winner === null ? (
                        <span className="text-race-dim">–</span>
                      ) : (
                        <span
                          className={`font-semibold ${winner === "tie" ? "text-race-muted" : DUEL_COLOR[winner]}`}
                        >
                          {winnerName(duel, winner, copy.tie)}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {duel.commonTotal && copy.yearsTotal ? (
              <tfoot>
                <DuelTotalRow label={copy.yearsTotal} total={duel.commonTotal} fasterColumn />
              </tfoot>
            ) : null}
          </table>
        </div>
        <p className="mt-2 text-xs text-race-dim">{copy.placeNote}</p>
      </DuelSection>

      <DuelSection
        id="s6"
        title={
          <span className="flex flex-wrap items-center gap-3">
            {copy.sameAgeTitle}
            {extra.sameAgeBadge}
          </span>
        }
      >
        <div
          className={`${CARD} p-3 sm:p-4 ${extra.sameAgeHighlight ? "border-2 border-race-accent" : ""}`}
        >
          {duel.sameAge.length > 0 ? (
            <>
              <p className="mb-3 text-sm text-race-muted">{copy.sameAgeSummary}</p>
              <table
                className="w-full border-collapse text-left text-sm"
                data-testid="duel-same-age"
              >
                <thead>
                  <tr className={`border-b border-race-line ${LABEL}`}>
                    <th className="px-2 py-1.5">{copy.colAge}</th>
                    <th className={`px-2 py-1.5 ${DUEL_COLOR.a}`}>{a.name}</th>
                    <th className={`px-2 py-1.5 ${DUEL_COLOR.b}`}>{b.name}</th>
                    <th className="px-2 py-1.5 text-right">{copy.colDiff}</th>
                  </tr>
                </thead>
                <tbody>
                  {duel.sameAge.map((row) => {
                    // Stejné znaménko jako v „Ročník po ročníku“: záporný rozdíl = rychlejší A.
                    const winner: DuelWinner = row.diff < 0 ? "a" : row.diff > 0 ? "b" : "tie";
                    return (
                      <tr key={row.age} className="border-b border-race-line/40 last:border-b-0">
                        <td className="px-2 py-1.5 font-semibold">{row.age}</td>
                        <td className="px-2 py-1.5">
                          <span className={`font-display font-semibold ${DUEL_COLOR.a}`}>
                            {formatRaceTime(row.aTime)}
                          </span>{" "}
                          <span className="text-xs text-race-muted">({row.aYear})</span>
                        </td>
                        <td className="px-2 py-1.5">
                          <span className={`font-display font-semibold ${DUEL_COLOR.b}`}>
                            {formatRaceTime(row.bTime)}
                          </span>{" "}
                          <span className="text-xs text-race-muted">({row.bYear})</span>
                        </td>
                        <td className="px-2 py-1.5 text-right whitespace-nowrap">
                          <span
                            className={winner !== "tie" ? DUEL_COLOR[winner] : "text-race-muted"}
                          >
                            {formatRaceTime(Math.abs(row.diff))}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {duel.sameAgeTotal && copy.sameAgeTotal ? (
                  <tfoot>
                    <DuelTotalRow label={copy.sameAgeTotal} total={duel.sameAgeTotal} />
                  </tfoot>
                ) : null}
              </table>
            </>
          ) : (
            <p className="text-sm text-race-muted">{copy.sameAgeNone}</p>
          )}
        </div>
      </DuelSection>

      {extra.afterSameAge}
      {extra.footer}
    </div>
  );
}
