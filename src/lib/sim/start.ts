import { usableSessionSecret } from "@/lib/auth/session-token";
import { currentRaceYear } from "@/lib/entries/year";
import { env } from "@/lib/env";
import { isRaceDay } from "@/lib/race/race-day-core";

import { simBlocked } from "./access-core";
import { simAvailableYears } from "./data";
import { simGate } from "./revoke";
import { simVirtualEndMs } from "./snapshot-core";
import { getSimPrepared } from "./snapshot";
import { signSimToken, verifySimToken, type SimVerdict } from "./token";
import { isSimYear, planSimToken, type SimSpeed, type SimToken } from "./token-core";

/**
 * Spuštění a ověření simulace. Spuštění nic nezapisuje (ani audit): jen spočítá konec z dat
 * ročníku a vrátí podepsaný token pro odkazy na obrazovky. V den ostrého závodu nejde.
 */
export type StartSimError = "race_day" | "no_data" | "no_secret" | "bad_year";

function simSecret(): string | undefined {
  return usableSessionSecret(env.SESSION_SECRET);
}

/** Výchozí ročník simulace: poslední s cílovými časy. */
export async function defaultSimYear(): Promise<number | null> {
  return (await simAvailableYears())[0] ?? null;
}

export async function startSimulation(input: {
  year: number;
  speed: SimSpeed;
  nowMs?: number;
}): Promise<{ ok: true; token: string; plan: SimToken } | { ok: false; error: StartSimError }> {
  const nowMs = input.nowMs ?? Date.now();
  if (!isSimYear(input.year)) return { ok: false, error: "bad_year" };
  const current = await currentRaceYear();
  if (isRaceDay(current.raceDate, new Date(nowMs))) return { ok: false, error: "race_day" };
  const secret = simSecret();
  if (!secret) return { ok: false, error: "no_secret" };
  const prep = await getSimPrepared(input.year, nowMs);
  const end = prep ? simVirtualEndMs(prep) : null;
  if (!prep || end === null) return { ok: false, error: "no_data" };
  const plan = planSimToken({
    year: input.year,
    zeroMs: prep.raw.zeroMs,
    virtualEndMs: end,
    speed: input.speed,
    nowMs,
  });
  return { ok: true, token: signSimToken(plan, secret), plan };
}

/** Ověří `?sim=` z požadavku (podpis, obsah, konec). */
export function verifySimParam(raw: string | null | undefined, nowMs = Date.now()): SimVerdict {
  return verifySimToken(raw, simSecret(), nowMs);
}

/**
 * Totéž co `verifySimParam` a navíc „Ukončit“ z administrace a den ostrého závodu
 * (obojí = skončená simulace). Pro API a stránky, které simulaci obsluhují.
 */
export async function verifySimParamLive(
  raw: string | null | undefined,
  nowMs = Date.now(),
): Promise<SimVerdict> {
  const verdict = verifySimParam(raw, nowMs);
  if (!verdict.ok) return verdict;
  if (simBlocked(verdict.token, await simGate(nowMs))) {
    return { ok: false, reason: "ended", token: verdict.token };
  }
  return verdict;
}
