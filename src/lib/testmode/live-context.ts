import type { RaceContext } from "@/lib/live/race-context";
import type { StartModel } from "@/lib/race/start-time";

import { TEST_SHADOW_YEAR, type TestPhase } from "./config-core";

/**
 * Testovací nula je nula ročníku (10:15). Posun pořadatelů (−2,5 h k 7:45) se v testu
 * neuplatní (`organizerShiftSeconds = 0`): pořadatelé startují v testové nule, ostatní
 * za nimi po intervalu ročníku ve stejných slotech jako v ostrém závodě. Mezera
 * 7:45–10:15 se v testu nezachovává — fáze končí v T+3 h a likvidace v T+5 h, s
 * 2,5h mezerou by hlavní pole nestihlo startér, mezičasy ani cíl. Veřejné výstupy
 * (`getRaceContext`) si ostrý posun nechávají.
 */
export function applyTestRunToRaceContext(
  base: RaceContext,
  run: { id: number; zeroAt: Date; status: string },
  phase: TestPhase,
): RaceContext {
  if (phase === "cleanup") return base;
  return {
    ...base,
    year: TEST_SHADOW_YEAR,
    zero: run.zeroAt,
    officialZero: run.zeroAt,
    zeroOverridden: true,
    organizerShiftSeconds: 0,
    testRunId: run.id,
    testReadOnly: phase === "ended" || run.status !== "running",
  };
}

/** Sekundy od půlnoci v Praze (denní čas nuly testu). */
export function pragueSecondsOfDay(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Prague",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return part("hour") * 3600 + part("minute") * 60 + part("second");
}

/**
 * Model startu pro startovku testu (PDF, tisk): nula = nula testu a bez posunu pořadatelů,
 * stejně jako `applyTestRunToRaceContext`. Interval a hranice 2. startu zůstávají z ročníku.
 */
export function testStartModel(model: StartModel, zeroAt: Date): StartModel {
  const zeroSeconds = pragueSecondsOfDay(zeroAt);
  return { ...model, zeroSeconds, organizerZeroSeconds: zeroSeconds };
}
