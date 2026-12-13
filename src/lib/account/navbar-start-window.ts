/**
 * Viditelnost karty START (letošní čas startu a číslo) v uživatelském menu v hlavičce.
 * Pavel 13. 12. 2026: karta se zobrazuje jen mezi zveřejněním startovky a závodem,
 * tj. nejpozději do konce dne závodu (23:59:59 Europe/Prague).
 */
import { pragueDateKey, raceDateKey } from "@/lib/race/race-day-core";

export function navbarStartWindowOpen(input: {
  /** Nastavení `startlist_published` (stejný příznak, jaký používá /startovka). */
  startlistPublished: boolean;
  /** Datum závodu ročníku (`mcvv_info.datum`, @db.Date = UTC půlnoc). */
  raceDate: Date | null | undefined;
  now: Date;
}): boolean {
  if (!input.startlistPublished) return false;
  const { raceDate } = input;
  if (!raceDate || Number.isNaN(raceDate.getTime())) return false;
  // Porovnání kalendářních dnů „YYYY-MM-DD“: celý den závodu v Praze je ještě v okně.
  return pragueDateKey(input.now) <= raceDateKey(raceDate);
}
