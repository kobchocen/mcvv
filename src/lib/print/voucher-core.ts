import { capitalize, formatRaceDate } from "./office-core";

/** Místo na poukázce (řádek ročníku). */
export const VOUCHER_VENUE = "Velká Veranda, Choceň";

/**
 * Řádek ročníku na poukázce na občerstvení.
 * `raceDate` je výstup `formatRaceDate` („neděle 6. 12. 2026“) — den v týdnu se zde
 * uvádí s velkým písmenem: „34. ročník · Neděle 6. 12. 2026 · Velká Veranda, Choceň“.
 */
export function voucherRaceLine(edition: number, raceDate: string): string {
  return [`${edition}. ročník`, capitalize(raceDate), VOUCHER_VENUE].filter(Boolean).join(" · ");
}

/** Stejný řádek z čísla ročníku a data závodu (UTC kalendářní den). */
export function voucherRaceLineFromDate(edition: number, date: Date | null): string {
  return voucherRaceLine(edition, formatRaceDate(date));
}
