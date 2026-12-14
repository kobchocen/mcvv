import { clockToRaceTime } from "./manual-core";

/**
 * Rychlý zápis cíle v adminu (Ruční časy) – čistá logika bez DB.
 *
 * Admin píše z papíru denní čas průchodem cílem (`h:mm:ss`); server z něj spočítá čas od startu
 * podle nuly daného čísla (pořadatelé mají vlastní nulu, `organizerShiftSeconds`).
 */

/** Výchozí důvod rychlého zápisu (poznámka v deníku a auditu). */
export const QUICK_REASON = "papír";
/** Důvod vrácení zápisu tlačítkem „Zpět“. */
export const QUICK_UNDO_REASON = "zpět (rychlý zápis)";
/** Kolik posledních zápisů panel ukazuje. */
export const QUICK_HISTORY_MAX = 10;

/**
 * Denní čas z papíru → `h:mm:ss` pro `clockToRaceTime`. Toleruje `h:mm`, `h:mm:ss`, tečky místo
 * dvojteček (`10.42.17`) a desetiny sekundy za sekundami (`10:42:17.3`, `10:42:17,3`); desetiny se
 * zahazují (čas se počítá na celé sekundy dolů). Cokoli jiného → null.
 */
export function normalizeClockInput(raw: string | null | undefined): string | null {
  const match = /^(\d{1,2})[:.](\d{2})(?:[:.](\d{2})(?:[.,]\d{1,3})?)?$/.exec((raw ?? "").trim());
  if (!match) return null;
  return `${Number(match[1])}:${match[2]}:${match[3] ?? "00"}`;
}

export type QuickClockPlan = {
  zero: Date;
  intervalS: number;
  secondStartFrom: number;
  organizerShiftSeconds: number;
};

/** Denní čas z papíru → sekundy od startu čísla (nula pořadatelů respektována); mimo 0–6 h → null. */
export function quickClockToRaceTime(
  raw: string | null | undefined,
  bib: number,
  plan: QuickClockPlan,
): number | null {
  const clock = normalizeClockInput(raw);
  if (!clock) return null;
  return clockToRaceTime(
    clock,
    plan.zero,
    bib,
    plan.intervalS,
    plan.secondStartFrom,
    plan.organizerShiftSeconds,
  );
}

/** Číslo z pole panelu: 1–3 číslice (bez mezer a znamének), jinak null. */
export function parseQuickBib(raw: string | null | undefined): number | null {
  const value = (raw ?? "").trim();
  if (!/^\d{1,3}$/.test(value)) return null;
  const bib = Number(value);
  return bib >= 1 ? bib : null;
}

export type QuickErrorCode = "bib" | "time" | "year" | "changed" | "missing";

/** Jeden zápis v seznamu panelu (už naformátovaný pro zobrazení). */
export type QuickEntry = {
  bib: number;
  name: string | null;
  /** Zapsaný denní čas `h:mm:ss`. */
  clock: string;
  /** Čas od startu v sekundách (hodnota uložená v cíli). */
  time: number;
  timeLabel: string;
  /** Předchozí hodnota cíle (null = čas nebyl). Pro „Zpět“. */
  previous: number | null;
  previousLabel: string | null;
  /** Čas byl stejný jako už uložený – nic se nezměnilo. */
  unchanged: boolean;
  unknownBib: boolean;
  orderProblem: boolean;
};

export type QuickSaveResult =
  { ok: true; entry: QuickEntry } | { ok: false; error: QuickErrorCode };

export type QuickUndoResult = { ok: true } | { ok: false; error: QuickErrorCode };
