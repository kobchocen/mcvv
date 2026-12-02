/**
 * Čistá logika karty spárovaného běžce na stránce Můj účet (/ucet).
 */

export type RunnerCardClubRow = Readonly<{ year: number; name: string | null | undefined }>;

/** Poslední známý klub běžce: nejnovější ročník s neprázdným názvem. */
export function pickLastClub(rows: readonly RunnerCardClubRow[]): string | null {
  const named = rows
    .map((row) => ({ year: row.year, name: (row.name ?? "").trim() }))
    .filter((row) => row.name.length > 0)
    .sort((a, b) => b.year - a.year);
  return named[0]?.name ?? null;
}
