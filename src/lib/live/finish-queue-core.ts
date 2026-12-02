/**
 * Offline fronta stanic v cíli (#252) – čistá logika bez prohlížečových API.
 *
 * Stopky i Čísla zapisují do vlastní fronty v zařízení (IndexedDB). Každý zápis má UUID,
 * server je podle něj idempotentní, takže opakované odeslání po výpadku sítě nic nezdvojí.
 * Smazání ještě neodeslaného zápisu se vyřeší přímo ve frontě (na server nejde nic).
 * `queuedAt` je jen v zařízení (kdy položka do fronty přibyla); na server se neposílá.
 */
import { FINISH_BIB_MAX, type FinishOp, type FinishOpResult } from "./finish-core";
import { withSessionTag } from "./queue-store-core";

export type StationKind = "watch" | "bibs";

export type StationRecordState = "pending" | "applied" | "duplicate" | "rejected" | "deleted";

export type StationRecord = {
  id: string;
  kind: "punch" | "bib";
  at: number;
  /** Startovní číslo; null = prázdné / nečitelné. U kliku stopek chybí. */
  bib?: number | null;
  state: StationRecordState;
  note?: string;
};

/** Operace ve frontě zařízení; `queuedAt` se na server neposílá. */
export type QueuedFinishOp = FinishOp & { queuedAt?: number };

export type FinishQueue = {
  records: StationRecord[];
  outbox: QueuedFinishOp[];
  nextAttemptAt: number;
  failures: number;
};

export const EMPTY_FINISH_QUEUE: FinishQueue = {
  records: [],
  outbox: [],
  nextAttemptAt: 0,
  failures: 0,
};
export const FINISH_QUEUE_MAX = 2000;

export type IdFactory = () => string;

function trim(records: StationRecord[]): StationRecord[] {
  return records.length > FINISH_QUEUE_MAX ? records.slice(0, FINISH_QUEUE_MAX) : records;
}

function withQueuedAt<T extends FinishOp>(op: T, now: number): T & { queuedAt: number } {
  return { ...op, queuedAt: now };
}

/** Klik stopek (okamžik po korekci hodin). */
export function addFinishPunch(
  state: FinishQueue,
  at: number,
  newId: IdFactory,
  now = Date.now(),
): FinishQueue {
  const id = newId();
  return {
    ...state,
    records: trim([{ id, kind: "punch", at, state: "pending" }, ...state.records]),
    outbox: [...state.outbox, withQueuedAt({ kind: "punch", id, at }, now)],
    nextAttemptAt: 0,
  };
}

function isFinishBibValue(bib: number | null): boolean {
  return bib === null || (Number.isInteger(bib) && bib >= 1 && bib <= FINISH_BIB_MAX);
}

/** Opsané číslo (pořadí = okamžik opsání). `null` = prázdné / nečitelné. Neplatné číslo frontu nemění. */
export function addFinishBib(
  state: FinishQueue,
  bib: number | null,
  at: number,
  newId: IdFactory,
  now = Date.now(),
): FinishQueue {
  if (!isFinishBibValue(bib)) return state;
  const id = newId();
  return {
    ...state,
    records: trim([{ id, kind: "bib", at, bib, state: "pending" }, ...state.records]),
    outbox: [...state.outbox, withQueuedAt({ kind: "bib", id, at, bib }, now)],
    nextAttemptAt: 0,
  };
}

/**
 * Oprava čísla na konkrétním zápisu. Nemění `at` (pořadí) ani ostatní řádky.
 * Ještě neodeslaný zápis se jen přepíše ve frontě; už odeslaný (nebo cizí) dostane `edit-bib`.
 */
export function editFinishBib(
  state: FinishQueue,
  recordId: string,
  bib: number | null,
  newId: IdFactory,
  inFlight: ReadonlySet<string> = new Set(),
  now = Date.now(),
): FinishQueue {
  if (!isFinishBibValue(bib)) return state;
  const record = state.records.find((r) => r.id === recordId);
  if (record) {
    if (record.kind !== "bib" || record.state === "deleted" || record.state === "rejected") {
      return state;
    }
    if (record.bib === bib) return state;
  }
  const records = record
    ? state.records.map((r) => (r.id === recordId ? { ...r, bib } : r))
    : state.records;
  const unsentCreate =
    state.outbox.some((op) => op.kind === "bib" && op.id === recordId) && !inFlight.has(recordId);
  if (unsentCreate) {
    return {
      ...state,
      records,
      outbox: state.outbox.map((op) =>
        op.kind === "bib" && op.id === recordId ? { ...op, bib } : op,
      ),
    };
  }
  const unsentEdit = state.outbox.find(
    (op) => op.kind === "edit-bib" && op.target === recordId && !inFlight.has(op.id),
  );
  if (unsentEdit) {
    return {
      ...state,
      records,
      outbox: state.outbox.map((op) =>
        op.kind === "edit-bib" && op.id === unsentEdit.id ? { ...op, bib } : op,
      ),
      nextAttemptAt: 0,
    };
  }
  return {
    ...state,
    records,
    outbox: [
      ...state.outbox,
      withQueuedAt({ kind: "edit-bib", id: newId(), target: recordId, bib }, now),
    ],
    nextAttemptAt: 0,
  };
}

/** Smazání zápisu (přebytečný klik, omylem opsané číslo). */
export function deleteFinishRecord(
  state: FinishQueue,
  recordId: string,
  newId: IdFactory,
  inFlight: ReadonlySet<string> = new Set(),
  now = Date.now(),
): FinishQueue {
  const record = state.records.find((r) => r.id === recordId);
  if (!record || record.state === "deleted" || record.state === "rejected") return state;
  const records = state.records.map((r) =>
    r.id === recordId ? { ...r, state: "deleted" as const } : r,
  );
  const unsent = state.outbox.some((op) => op.id === recordId) && !inFlight.has(recordId);
  if (unsent) {
    return { ...state, records, outbox: state.outbox.filter((op) => op.id !== recordId) };
  }
  return {
    ...state,
    records,
    outbox: [...state.outbox, withQueuedAt({ kind: "delete", id: newId(), target: recordId }, now)],
    nextAttemptAt: 0,
  };
}

/** Operace nad serverovým zápisem bez místního záznamu (fronta Čísel, MD-100). */
function queueRemoteOp(state: FinishQueue, op: FinishOp, now: number): FinishQueue {
  return { ...state, outbox: [...state.outbox, withQueuedAt(op, now)], nextAttemptAt: 0 };
}

/**
 * Smazání serverového zápisu, který není v místní frontě: `delete` = číslo (bez kliku),
 * `delete-punch` = čas z fronty (čísla od něj dál se posunou na pozdější časy).
 */
export function deleteRemoteFinish(
  state: FinishQueue,
  kind: "delete" | "delete-punch",
  target: string,
  newId: IdFactory,
  now = Date.now(),
): FinishQueue {
  return queueRemoteOp(state, { kind, id: newId(), target }, now);
}

/** Duplikace existujícího času (nový klik se stejným okamžikem hned za původním). */
export function duplicateFinishPunch(
  state: FinishQueue,
  target: string,
  newId: IdFactory,
  now = Date.now(),
): FinishQueue {
  return queueRemoteOp(state, { kind: "duplicate-punch", id: newId(), target }, now);
}

/** Posun čísla v pořadí o jedno místo (`later` = na pozdější čas), časy zůstávají. */
export function shiftFinishBib(
  state: FinishQueue,
  target: string,
  direction: "later" | "earlier",
  newId: IdFactory,
  now = Date.now(),
): FinishQueue {
  return queueRemoteOp(state, { kind: "shift-bib", id: newId(), target, direction }, now);
}

/** Odpověď serveru: odeslané operace z fronty ven, stav záznamů podle výsledku. */
export function applyFinishAck(
  state: FinishQueue,
  results: readonly FinishOpResult[],
): FinishQueue {
  const byId = new Map(results.map((r) => [r.id, r]));
  const records = state.records.map((record) => {
    const result = byId.get(record.id);
    if (!result || record.state === "deleted") return record;
    if (result.outcome === "applied") return { ...record, state: "applied" as const };
    if (result.outcome === "duplicate") return { ...record, state: "duplicate" as const };
    return { ...record, state: "rejected" as const, note: result.note ?? result.outcome };
  });
  return {
    ...state,
    records,
    outbox: state.outbox.filter((op) => !byId.has(op.id)),
    failures: 0,
    nextAttemptAt: 0,
  };
}

/**
 * Server zápisy dávky odmítl celé (A2: mimo den závodu a mimo testovací režim) – záznamy se
 * označí jako odmítnuté a z fronty zmizí, aby se v den závodu neodeslaly do ostrých dat.
 */
export function rejectFinishBatch(
  state: FinishQueue,
  ids: readonly string[],
  note: string,
): FinishQueue {
  return applyFinishAck(
    state,
    ids.map((id) => ({ id, outcome: "rejected" as const, note })),
  );
}

/** Výpadek: zkusit znovu s rostoucím odstupem (1 s … 30 s). */
export function scheduleFinishRetry(state: FinishQueue, now: number): FinishQueue {
  const failures = state.failures + 1;
  return { ...state, failures, nextAttemptAt: now + Math.min(30_000, 1000 * 2 ** (failures - 1)) };
}

/** Další pokus až po ručním odeslání (test skončil – neopakovat automaticky). */
export const FINISH_RETRY_PAUSED_AT = Number.MAX_SAFE_INTEGER;

export function pauseFinishRetry(state: FinishQueue): FinishQueue {
  return { ...state, nextAttemptAt: FINISH_RETRY_PAUSED_AT };
}

/** Odřízne místní `queuedAt` – na API jde jen `FinishOp`. */
export function toFinishOp(op: QueuedFinishOp): FinishOp {
  const rest = { ...op };
  delete rest.queuedAt;
  return rest;
}

export function nextFinishBatch(state: FinishQueue, max = 50): FinishOp[] {
  return state.outbox.slice(0, max).map(toFinishOp);
}

/** Počty pro hlavičku stanice (smazané se nepočítají). */
export function countFinish(state: FinishQueue, kind: "punch" | "bib") {
  const rows = state.records.filter((r) => r.kind === kind && r.state !== "deleted");
  return {
    total: rows.filter((r) => r.state !== "rejected").length,
    pending: rows.filter((r) => r.state === "pending").length,
    rejected: rows.filter((r) => r.state === "rejected").length,
  };
}

export function reviveFinishQueue(raw: unknown): FinishQueue {
  if (!raw || typeof raw !== "object") return EMPTY_FINISH_QUEUE;
  const value = raw as Partial<FinishQueue>;
  return {
    records: Array.isArray(value.records) ? value.records : [],
    outbox: Array.isArray(value.outbox) ? value.outbox : [],
    nextAttemptAt: 0,
    failures: 0,
  };
}

export const FINISH_STATIONS: readonly StationKind[] = ["watch", "bibs"];

/**
 * Které fronty stanic se mají teď odeslat (#366): obě stanice, ne jen zvolená – zvolená první.
 * Fronta je na řadě, když má co odeslat a nečeká na další pokus po výpadku.
 */
export function dueFinishStations(
  queues: Readonly<Record<StationKind, FinishQueue>>,
  now: number,
  active: StationKind,
): StationKind[] {
  return [active, ...FINISH_STATIONS.filter((station) => station !== active)].filter(
    (station) => queues[station].outbox.length > 0 && now >= queues[station].nextAttemptAt,
  );
}

/** Kolik čeká v druhé (nezvolené) stanici – ukazuje se v hlavičce, ať nezapadne. */
export function otherStationPending(
  queues: Readonly<Record<StationKind, FinishQueue>>,
  active: StationKind,
): { station: StationKind; count: number } | null {
  const station = active === "watch" ? "bibs" : "watch";
  const count = queues[station].outbox.length;
  return count > 0 ? { station, count } : null;
}

export function finishQueueKey(
  year: number,
  userId: number,
  kind: StationKind,
  sessionTag?: string | null,
): string {
  return withSessionTag(`finish:${kind}:${year}:${userId}`, sessionTag);
}
