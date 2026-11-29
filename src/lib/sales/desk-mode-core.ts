/**
 * Režim Pokladny závodní kanceláře (A1, Pavel 27. 11.) – čistá logika:
 * - `live`: den závodu ročníku → ostrá Pokladna (dohláška na místě, prodejky, merch);
 * - `test`: běží testovací režim B+ → Pokladna vypadá a funguje stejně, ale prodejky jdou do
 *   stínového ročníku (9026) a dohlášky do `mcvv_test_onsite` / `mcvv_test_start`; po konci
 *   testu (T+3h) jen čtení, likvidace (T+5h) vše smaže;
 * - `closed`: jindy je ostrá Pokladna zamčená (UI i server).
 * Vyřízení existujících ostrých prodejek (zaplaceno, storno, účtenka) zůstává povolené vždy –
 * platby převodem a opravy chodí i po dni závodu.
 */
import { isRaceDay } from "@/lib/race/race-day-core";
import { testPhase, TEST_SHADOW_YEAR } from "@/lib/testmode/config-core";

export type DeskTestRun = {
  id: number;
  status: string;
  zeroAt: Date;
  endAt: Date;
  cleanupAt: Date;
};

export type DeskMode =
  | { kind: "live"; year: number; configYear: number; writable: true }
  | {
      kind: "test";
      year: number;
      configYear: number;
      runId: number;
      writable: boolean;
    }
  | { kind: "closed"; year: number; configYear: number; writable: false; raceDate: Date | null };

export function resolveDeskMode(input: {
  now: Date;
  year: number;
  raceDate: Date | null;
  run: DeskTestRun | null;
}): DeskMode {
  const { now, year, raceDate, run } = input;
  // Den závodu má přednost (test je od 4. 12. stejně blokovaný).
  if (isRaceDay(raceDate, now)) return { kind: "live", year, configYear: year, writable: true };
  if (run && (run.status === "running" || run.status === "ended")) {
    const phase = testPhase(run, now);
    if (phase !== "cleanup") {
      return {
        kind: "test",
        year: TEST_SHADOW_YEAR,
        configYear: year,
        runId: run.id,
        writable: run.status === "running" && (phase === "office" || phase === "race"),
      };
    }
  }
  return { kind: "closed", year, configYear: year, writable: false, raceDate };
}

/** Patří prodejka ročníku `saleYear` do aktuálního režimu Pokladny (úpravy košíku)? */
export function deskOwnsSale(mode: DeskMode, saleYear: number): boolean {
  return mode.writable && saleYear === mode.year;
}
