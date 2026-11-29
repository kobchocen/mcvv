/**
 * Souhrn nahoře na stanicích v cíli (Pavel 29. 11.): v cíli (spárovaní), časy bez čísla,
 * na trati a na startu. Čísla trati jsou z `courseOverview` (stejně jako Přehled trati),
 * časy bez čísla ze stávajícího párování pořadím. Čistá funkce.
 */
import type { CourseOverview } from "./course-core";
import type { PairingRow } from "./finish-pairing-view";

export type FinishSummary = {
  /** V cíli: běžci s cílovým časem (spárovaní). */
  finished: number;
  /** Stopnuté časy, ke kterým zatím není číslo. */
  unpairedPunches: number;
  /** Na trati: odstartovali a nejsou v cíli. */
  onCourse: number;
  /** Na startu: ve startovce a ještě neodstartovali. */
  atStart: number;
};

export function finishSummary(
  overview: Pick<CourseOverview, "roster" | "started" | "finished">,
  rows: readonly PairingRow[],
): FinishSummary {
  return {
    finished: overview.finished,
    unpairedPunches: rows.filter((row) => row.punchedAt !== null && row.bib === null).length,
    onCourse: Math.max(0, overview.started - overview.finished),
    atStart: Math.max(0, overview.roster - overview.started),
  };
}
