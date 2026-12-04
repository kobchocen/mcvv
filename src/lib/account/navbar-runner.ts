/**
 * Mini-souhrn běžce pro uživatelské menu v hlavičce.
 * PB se počítá přes všechny ročníky (trať je stejná).
 */

import { officialStartsCount } from "@/lib/runner/profile";

export type NavbarRunnerResult = Readonly<{ year: number; time: number }>;

export type NavbarRunnerSummary = Readonly<{
  runnerId: string;
  pb: number | null;
  startsCount: number;
  lastStart: { year: number; time: number } | null;
  currentYearStart: { year: number; bib: number; startTime: string } | null;
}>;

/**
 * Sestaví mini-souhrn z už načtených výsledků (`mcvv_time`) a startu v aktuálním roce.
 * PB je nejlepší kladný čas; čas 0 se do počtu účastí počítá, ale jako rekord ne.
 */
export function summarizeNavbarRunner(
  runnerId: string,
  results: readonly NavbarRunnerResult[],
  currentYearStart: { year: number; bib: number; startTime: string } | null,
): NavbarRunnerSummary {
  const finite = results.filter((row) => Number.isFinite(row.time));
  const positive = finite.filter((row) => row.time > 0).map((row) => row.time);
  const last = finite.reduce<NavbarRunnerResult | null>((best, row) => {
    if (!best || row.year > best.year) {
      return row;
    }
    return best;
  }, null);

  return {
    runnerId,
    pb: positive.length > 0 ? Math.min(...positive) : null,
    startsCount: officialStartsCount(results),
    lastStart: last ? { year: last.year, time: last.time } : null,
    currentYearStart,
  };
}
