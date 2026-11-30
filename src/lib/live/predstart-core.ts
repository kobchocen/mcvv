/**
 * Předstart (#376): pasivní displej na tablet před startem – obří hodiny a fronty obou
 * koridorů. Čisté funkce bez frameworku; fronta je stejné jádro jako startér
 * (`buildStarterView`, `QUEUE_SIZE`), jen bez zápisů a bez pruhu Nevyběhli.
 */
import {
  buildStarterView,
  corridorRange,
  plannedStartMs,
  QUEUE_SIZE,
  type Corridor,
  type QueueRow,
  type StarterMark,
  type StarterRunner,
} from "./starter-core";

/** Dlaždic v každé frontě (#376: stejně jako fronta startéra; na 3 stačí změnit konstantu). */
export const PREDSTART_QUEUE_SIZE = QUEUE_SIZE;

export type PredstartCorridor = {
  corridor: Corridor;
  runners: { bib: number; name: string }[];
  /** Čísla, která už mají záznam startu (startér, předstartér, admin, split). */
  marked: number[];
};

/** Odpověď `/api/live/predstart` – bez „teď“, ať se ETag nemění zbytečně. */
export type PredstartSnapshot = {
  year: number;
  /** Běží testovací režim (stínový ročník 9026). */
  test: boolean;
  zero: number;
  intervalS: number;
  secondStartFrom: number;
  organizerShiftSeconds: number;
  redPhaseS: number;
  corridors: PredstartCorridor[];
};

export type PredstartQueue = {
  corridor: Corridor;
  range: { first: number; last: number | null };
  queue: QueueRow[];
  /** Ještě neodstartovali (včetně červené fáze). */
  toStart: number;
};

/**
 * Fronty obou koridorů v čase `nowMs`. Označený před startem zůstává do okamžiku startu,
 * neoznačený po startu ještě `redPhaseS` s na nule a pak zmizí (jako u startéra).
 */
export function predstartQueues(
  snapshot: PredstartSnapshot,
  nowMs: number,
  queueSize = PREDSTART_QUEUE_SIZE,
): PredstartQueue[] {
  return snapshot.corridors.map((c) => {
    const runners: StarterRunner[] = c.runners.map((r) => ({
      bib: r.bib,
      name: r.name,
      club: null,
      plannedMs: plannedStartMs(
        snapshot.zero,
        r.bib,
        snapshot.intervalS,
        snapshot.secondStartFrom,
        snapshot.organizerShiftSeconds,
      ),
    }));
    const marks = new Map<number, StarterMark>(
      c.marked.map((bib) => [bib, { bib, source: "", markedAt: null, late: false }]),
    );
    const view = buildStarterView(runners, marks, nowMs, {
      redPhaseS: snapshot.redPhaseS,
      // pruh Nevyběhli tu není – okno jen kvůli signatuře
      dnsWindowS: 0,
      intervalS: snapshot.intervalS,
      queueSize,
    });
    return {
      corridor: c.corridor,
      range: corridorRange(c.corridor, snapshot.secondStartFrom),
      queue: view.queue,
      toStart: view.counts.toStart,
    };
  });
}

/** Odpočet na dlaždici: po startu (červená fáze) zůstává `0:00`. */
export function tileCountdownMs(plannedMs: number, nowMs: number): number {
  return Math.max(0, plannedMs - nowMs);
}
