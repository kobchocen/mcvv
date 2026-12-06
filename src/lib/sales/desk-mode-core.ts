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
import { isRaceDay, pragueDateKey, raceDateKey } from "@/lib/race/race-day-core";

/** Dohláška po dni závodu (MD-153, případ 2): jen admin, nejvýš tolik dní po závodě. */
export const ADMIN_AFTER_RACE_DAYS = 14;

/** Počet kalendářních dní (Praha) od dne závodu do `now`; null bez data závodu. */
export function daysAfterRace(raceDate: Date | null, now: Date): number | null {
  if (!raceDate || Number.isNaN(raceDate.getTime())) return null;
  const today = Date.parse(`${pragueDateKey(now)}T00:00:00Z`);
  const race = Date.parse(`${raceDateKey(raceDate)}T00:00:00Z`);
  return Math.round((today - race) / 86_400_000);
}
import { testPhase, TEST_SHADOW_YEAR } from "@/lib/testmode/config-core";

export type DeskTestRun = {
  id: number;
  status: string;
  zeroAt: Date;
  endAt: Date;
  cleanupAt: Date;
};

export type DeskMode =
  | {
      kind: "live";
      year: number;
      configYear: number;
      writable: true;
      /** Admin po dni závodu (MD-153): oprava ostrého ročníku, každá dohláška do auditu. */
      afterRace?: true;
    }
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
  /** Přihlášený je admin: po dni závodu smí ostrou Pokladnu ještě `ADMIN_AFTER_RACE_DAYS`. */
  admin?: boolean;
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
  if (input.admin) {
    const days = daysAfterRace(raceDate, now);
    if (days !== null && days >= 1 && days <= ADMIN_AFTER_RACE_DAYS) {
      return { kind: "live", year, configYear: year, writable: true, afterRace: true };
    }
  }
  return { kind: "closed", year, configYear: year, writable: false, raceDate };
}

/** Patří prodejka ročníku `saleYear` do aktuálního režimu Pokladny (úpravy košíku)? */
export function deskOwnsSale(mode: DeskMode, saleYear: number): boolean {
  return mode.writable && saleYear === mode.year;
}
