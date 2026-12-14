import { prisma } from "@/lib/db/client";
import { currentRaceYear } from "@/lib/entries/year";
import { isRaceDay } from "@/lib/race/race-day-core";

import { parseRevokedBefore, type SimGate } from "./access-core";

/**
 * Stav, který může běžící simulaci ukončit dřív než její token: „Ukončit“ v administraci
 * (čas v nastavení – tokeny spuštěné před ním přestanou platit) a den ostrého závodu.
 * Jen čtení; zápis času „Ukončit“ dělá server action administrace mimo simulaci.
 */
export const SIM_REVOKED_KEY = "sim.revoked_before";

/** Jak dlouho smí replika držet stav (obrazovky se ptají každých 5 s). */
const GATE_TTL_MS = 3000;

let cached: { at: number; gate: SimGate } | null = null;

export function resetSimGateCache(): void {
  cached = null;
}

export async function simGate(nowMs = Date.now()): Promise<SimGate> {
  if (cached && nowMs - cached.at >= 0 && nowMs - cached.at < GATE_TTL_MS) return cached.gate;
  const [row, current] = await Promise.all([
    prisma.setting.findUnique({ where: { key: SIM_REVOKED_KEY }, select: { text: true } }),
    currentRaceYear(),
  ]);
  const gate: SimGate = {
    revokedBeforeMs: parseRevokedBefore(row?.text),
    raceDay: isRaceDay(current.raceDate, new Date(nowMs)),
  };
  cached = { at: nowMs, gate };
  return gate;
}
