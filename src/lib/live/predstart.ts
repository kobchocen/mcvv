import { enterLiveTestContext, getLiveRaceContext } from "@/lib/testmode/run";

import type { PredstartSnapshot } from "./predstart-core";
import { loadStarterSnapshot } from "./starter";
import { CORRIDORS } from "./starter-core";

/**
 * Snímek obrazovky Předstart (#376): startovka a záznamy startu obou koridorů. Jen čtení
 * (stejný snímek jako startér). Za běžícího testu stínový ročník 9026 přes
 * `getLiveRaceContext()`; čtení záznamů startu jde v kontextu testu (`enterLiveTestContext`).
 */
export async function loadPredstartSnapshot(): Promise<PredstartSnapshot> {
  const ctx = await getLiveRaceContext();
  enterLiveTestContext(ctx);
  const snapshots = await Promise.all(CORRIDORS.map((c) => loadStarterSnapshot(ctx, c)));
  const first = snapshots[0];
  return {
    year: ctx.year,
    test: ctx.testRunId != null,
    zero: first.zero,
    intervalS: first.intervalS,
    secondStartFrom: first.secondStartFrom,
    organizerShiftSeconds: first.organizerShiftSeconds,
    redPhaseS: first.settings.redPhaseS,
    corridors: snapshots.map((s) => ({
      corridor: s.corridor,
      runners: s.runners.map((r) => ({ bib: r.bib, name: r.name })),
      marked: s.marks.map((m) => m.bib).sort((a, b) => a - b),
    })),
  };
}
