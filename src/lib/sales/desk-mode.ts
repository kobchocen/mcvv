import { getSession } from "@/lib/auth/session";
import { currentRaceYear } from "@/lib/entries/year";
import { runInTestContext } from "@/lib/testmode/context";
import { isShadowYear } from "@/lib/testmode/config-core";
import { getActiveTestModeRun } from "@/lib/testmode/run";

import { resolveDeskMode, type DeskMode } from "./desk-mode-core";

export * from "./desk-mode-core";

/** Aktuální režim Pokladny (den závodu / test / zamčeno) – viz `desk-mode-core`. */
export async function getDeskMode(now = new Date()): Promise<DeskMode> {
  const [current, run, session] = await Promise.all([
    currentRaceYear(),
    getActiveTestModeRun(),
    getSession(),
  ]);
  return resolveDeskMode({
    now,
    year: current.year,
    raceDate: current.raceDate,
    run,
    admin: session?.role === "admin",
  });
}

/**
 * Spustí zápis Pokladny v režimu `mode`: v testu v testovacím kontextu (brána pustí jen
 * stínový ročník a `mcvv_test_*`, pošta je zablokovaná), v den závodu normálně.
 */
export function runInDesk<T>(mode: DeskMode, fn: () => Promise<T>): Promise<T> {
  if (mode.kind === "test") {
    return runInTestContext({ runId: mode.runId, year: mode.year, readOnly: !mode.writable }, fn);
  }
  return fn();
}

/**
 * Vyřízení existující prodejky (zaplaceno, storno, účtenka) podle jejího ročníku: testovací
 * prodejka (9026) jen v testovacím kontextu běžícího testu, ostrá kdykoli (platby převodem
 * a opravy po dni závodu). Null = testovací prodejka mimo běžící test.
 */
export async function runForSaleYear<T>(
  saleYear: number,
  fn: () => Promise<T>,
  now = new Date(),
): Promise<T | null> {
  if (!isShadowYear(saleYear)) return fn();
  const mode = await getDeskMode(now);
  if (mode.kind !== "test" || !mode.writable || mode.year !== saleYear) return null;
  return runInDesk(mode, fn);
}
