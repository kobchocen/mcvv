/**
 * Offline fronta webového klienta mezičasů (#121) – čistá logika bez prohlížečových API.
 *
 * - `records`: co obsluha vidí (jeden řádek = jeden průběh běžce);
 * - `outbox`: operace k odeslání v pořadí (create / correct / delete), každá s UUID.
 * Server je idempotentní podle UUID, takže opakované odeslání po výpadku nic nezdvojí.
 * Oprava ještě neodeslaného zápisu se udělá přímo v outboxu (na server jde jen výsledek).
 */
import type { WebEntry } from "./ingest-core";

export type RecordState =
  | "draft" // razítko bez čísla, čeká na doplnění
  | "pending" // čeká na odeslání
  | "applied"
  | "duplicate"
  | "rejected"
  | "deleted"
  | "error";

export type SplitRecord = {
  /** UUID prvního zápisu (stabilní klíč řádku). */
  id: string;
  /** UUID poslední operace, kterou server zná / pozná (create nebo correct). */
  currentKey: string;
  split: string;
  bib: number | null;
  punchedAt: number;
  state: RecordState;
  time?: number | null;
  existingTime?: number;
  note?: string;
  /** Klíč razítka odeslaného jako díra (MD-62); doplnění čísla / smazání ho uzavře. */
  stampKey?: string;
  /**
   * Razítko `?` s kontextem: číslo, které obsluha zadala (neznámé číslo, přehozeno na razítko,
   * vrácené smazané). Drží se v IndexedDB i po reloadu a odchází na server s razítkem.
   */
  enteredBib?: number;
  /** Zadané číslo není ve startovce (vysvětlení u razítka `?`). */
  enteredUnknown?: boolean;
  /** Číslo už na stanovišti bylo, než se zápis odeslal → do potvrzení serveru štítek „duplicita“. */
  dupHint?: boolean;
};

export type OutboxOp = WebEntry & { attempts: number };

export type QueueState = {
  records: SplitRecord[];
  outbox: OutboxOp[];
  /** Kdy zkusit odeslat znovu (ms epoch). */
  nextAttemptAt: number;
  failures: number;
};

export const EMPTY_QUEUE: QueueState = { records: [], outbox: [], nextAttemptAt: 0, failures: 0 };
export const MAX_RECORDS = 500;

export type IdFactory = () => string;

function randomId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-4000-8000-${Math.random().toString(16).slice(2, 14)}`;
}

function trim(records: SplitRecord[]): SplitRecord[] {
  return records.length > MAX_RECORDS ? records.slice(0, MAX_RECORDS) : records;
}

/**
 * Nový průběh. `bib === null` = razítko bez čísla (draft): odejde jako `stamp` (díra pro šéfa
 * trati, MD-62) a po doplnění čísla jako `create` s odkazem na razítko. Razítko může nést
 * zadané číslo (`enteredBib`), např. neznámé číslo (`enteredUnknown`), aby obsluha věděla,
 * co zadala. `expectDuplicate` = číslo už na stanovišti je (zapíše se bez dotazu).
 */
export function addPunch(
  state: QueueState,
  input: {
    split: string;
    bib: number | null;
    punchedAt: number;
    enteredBib?: number;
    enteredUnknown?: boolean;
    expectDuplicate?: boolean;
  },
  newId: IdFactory,
): QueueState {
  const id = newId();
  const stampKey = input.bib === null ? newId() : undefined;
  const entered = input.bib === null ? input.enteredBib : undefined;
  const record: SplitRecord = {
    id,
    currentKey: id,
    split: input.split,
    bib: input.bib,
    punchedAt: input.punchedAt,
    state: input.bib === null ? "draft" : "pending",
    ...(stampKey ? { stampKey } : {}),
    ...(entered !== undefined ? { enteredBib: entered } : {}),
    ...(entered !== undefined && input.enteredUnknown ? { enteredUnknown: true } : {}),
    ...(input.bib !== null && input.expectDuplicate ? { dupHint: true } : {}),
  };
  const outbox =
    input.bib === null
      ? [...state.outbox, stampOp(stampKey!, input.split, input.punchedAt, entered)]
      : [
          ...state.outbox,
          {
            action: "create" as const,
            id,
            split: input.split,
            bib: input.bib,
            punchedAt: input.punchedAt,
            attempts: 0,
          },
        ];
  return { ...state, records: trim([record, ...state.records]), outbox, nextAttemptAt: 0 };
}

function stampOp(id: string, split: string, punchedAt: number, entered?: number): OutboxOp {
  return {
    action: "stamp",
    id,
    split,
    punchedAt,
    ...(entered !== undefined ? { entered } : {}),
    attempts: 0,
  };
}

/** Už zapsané (a nesmazané) číslo na stanovišti – pro varování před dvojím zápisem. */
export function findActiveBib(state: QueueState, split: string, bib: number): SplitRecord | null {
  return (
    state.records.find(
      (record) =>
        record.split === split &&
        record.bib === bib &&
        record.state !== "deleted" &&
        record.state !== "rejected" &&
        record.state !== "error",
    ) ?? null
  );
}

/**
 * Razítko k draftu: ještě neodeslané (a neodesílané) se z outboxu jen vyřadí → `null`;
 * jinak server díru zná a vrátí se její klíč.
 */
function settleStamp(
  outbox: OutboxOp[],
  record: SplitRecord,
  inFlight: ReadonlySet<string>,
): { outbox: OutboxOp[]; stamp: string | null } {
  if (!record.stampKey) return { outbox, stamp: null };
  const index = outbox.findIndex(
    (op) => op.action === "stamp" && op.id === record.stampKey && !inFlight.has(op.id),
  );
  if (index !== -1) return { outbox: outbox.filter((_, i) => i !== index), stamp: null };
  return { outbox, stamp: record.stampKey };
}

function updateRecord(
  state: QueueState,
  id: string,
  patch: (record: SplitRecord) => SplitRecord,
): SplitRecord[] {
  return state.records.map((record) => (record.id === id ? patch(record) : record));
}

/** Oprava čísla (i doplnění čísla k razítku). */
export function correctBib(
  state: QueueState,
  recordId: string,
  bib: number,
  newId: IdFactory,
  inFlight: ReadonlySet<string> = new Set(),
): QueueState {
  const record = state.records.find((r) => r.id === recordId);
  if (!record || record.state === "deleted" || record.bib === bib) return state;
  if (record.state === "draft") {
    const settled = settleStamp(state.outbox, record, inFlight);
    return {
      ...state,
      records: updateRecord(state, recordId, (r) => ({
        ...r,
        bib,
        state: "pending",
        stampKey: settled.stamp ?? undefined,
        enteredBib: undefined,
        enteredUnknown: undefined,
      })),
      outbox: [
        ...settled.outbox,
        {
          action: "create",
          id: record.currentKey,
          split: record.split,
          bib,
          punchedAt: record.punchedAt,
          attempts: 0,
          ...(settled.stamp ? { stamp: settled.stamp } : {}),
        },
      ],
      nextAttemptAt: 0,
    };
  }
  const unsent = state.outbox.findIndex(
    (op) =>
      op.id === record.currentKey &&
      !inFlight.has(op.id) &&
      op.action !== "delete" &&
      op.action !== "stamp",
  );
  if (unsent !== -1) {
    const outbox = state.outbox.map((op, index) =>
      index === unsent && (op.action === "create" || op.action === "correct") ? { ...op, bib } : op,
    );
    return {
      ...state,
      outbox,
      records: updateRecord(state, recordId, (r) => ({ ...r, bib, state: "pending" })),
      nextAttemptAt: 0,
    };
  }
  if (record.state === "rejected" || record.state === "error") {
    // server zápis nepřijal → pošle se jako nový zápis se stejným razítkem
    const id = newId();
    return {
      ...state,
      records: updateRecord(state, recordId, (r) => ({
        ...r,
        bib,
        currentKey: id,
        state: "pending",
        note: undefined,
      })),
      outbox: [
        ...state.outbox,
        {
          action: "create",
          id,
          split: record.split,
          bib,
          punchedAt: record.punchedAt,
          attempts: 0,
          // odmítnutý zápis z razítka: nový pokus díru uzavře, pokud ji server pořád drží
          ...(record.stampKey ? { stamp: record.stampKey } : {}),
        },
      ],
      nextAttemptAt: 0,
    };
  }
  const id = newId();
  return {
    ...state,
    records: updateRecord(state, recordId, (r) => ({
      ...r,
      bib,
      currentKey: id,
      state: "pending",
    })),
    outbox: [
      ...state.outbox,
      {
        action: "correct",
        id,
        replaces: record.currentKey,
        split: record.split,
        bib,
        punchedAt: record.punchedAt,
        attempts: 0,
      },
    ],
    nextAttemptAt: 0,
  };
}

export function deleteRecord(
  state: QueueState,
  recordId: string,
  newId: IdFactory,
  inFlight: ReadonlySet<string> = new Set(),
): QueueState {
  const record = state.records.find((r) => r.id === recordId);
  if (!record || record.state === "deleted") return state;
  // Smazaný zápis nenese varování z deníku („neodstartoval?“ …) – štítek je „smazáno“.
  const markDeleted = updateRecord(state, recordId, (r) => ({
    ...r,
    state: "deleted",
    note: undefined,
  }));
  if (record.state === "draft") {
    // díra už je na serveru → smazat i ji (jinak by ji šéf trati řešil zbytečně)
    const settled = settleStamp(state.outbox, record, inFlight);
    if (!settled.stamp) return { ...state, records: markDeleted, outbox: settled.outbox };
    return {
      ...state,
      records: markDeleted,
      outbox: [
        ...settled.outbox,
        {
          action: "delete",
          id: newId(),
          replaces: settled.stamp,
          split: record.split,
          attempts: 0,
        },
      ],
      nextAttemptAt: 0,
    };
  }
  if (record.state === "rejected" || record.state === "error") {
    return { ...state, records: markDeleted };
  }
  const unsent = state.outbox.findIndex(
    (op) => op.id === record.currentKey && !inFlight.has(op.id) && op.action === "create",
  );
  if (unsent !== -1) {
    return { ...state, records: markDeleted, outbox: state.outbox.filter((_, i) => i !== unsent) };
  }
  // pokud čeká neodeslaná oprava, nahradí ji smazání původního klíče
  const pendingCorrect = state.outbox.findIndex(
    (op) => op.id === record.currentKey && !inFlight.has(op.id) && op.action === "correct",
  );
  if (pendingCorrect !== -1) {
    const correction = state.outbox[pendingCorrect] as Extract<OutboxOp, { action: "correct" }>;
    const outbox = state.outbox.filter((_, i) => i !== pendingCorrect);
    return {
      ...state,
      records: markDeleted,
      outbox: [
        ...outbox,
        {
          action: "delete",
          id: newId(),
          replaces: correction.replaces,
          split: record.split,
          attempts: 0,
        },
      ],
      nextAttemptAt: 0,
    };
  }
  return {
    ...state,
    records: markDeleted,
    outbox: [
      ...state.outbox,
      {
        action: "delete",
        id: newId(),
        replaces: record.currentKey,
        split: record.split,
        attempts: 0,
      },
    ],
    nextAttemptAt: 0,
  };
}

/**
 * Duplicita (MD-70): ✗ (`drop`) uvolní nový zápis na díru, ✓ (`take`) ho potvrdí
 * a původní uvolní na díru. Obě akce jdou stejnou offline frontou jako zápis.
 */
export function resolveDuplicateRecord(
  state: QueueState,
  recordId: string,
  decision: "drop" | "take",
  newId: IdFactory,
): QueueState {
  const record = state.records.find((item) => item.id === recordId);
  if (!record || record.state !== "duplicate" || record.bib === null) return state;
  if (
    state.outbox.some(
      (op) =>
        (op.action === "dup-drop" || op.action === "dup-take") && op.replaces === record.currentKey,
    )
  ) {
    return state;
  }
  const id = newId();
  return {
    ...state,
    records: updateRecord(state, recordId, (item) => ({
      ...item,
      currentKey: id,
      state: "pending",
    })),
    outbox: [
      ...state.outbox,
      {
        action: decision === "drop" ? "dup-drop" : "dup-take",
        id,
        replaces: record.currentKey,
        split: record.split,
        attempts: 0,
      },
    ],
    nextAttemptAt: 0,
  };
}

/**
 * „Na razítko (?)“: průběh (čas) zůstane, číslo se uvolní. Funguje pro každý zápis s číslem
 * (uložený, čekající, duplicitu, odmítnutý, neznámé číslo): původní zápis se smaže (uvolní číslo
 * i oficiální čas v `mcvv_split`) a stejným okamžikem se otevře razítko bez čísla (díra), které
 * si pamatuje, jaké číslo to bylo. Obě operace jdou frontou za sebou, takže nic neztratí
 * ani výpadek signálu.
 */
export function toStamp(
  state: QueueState,
  recordId: string,
  newId: IdFactory,
  inFlight: ReadonlySet<string> = new Set(),
): QueueState {
  const record = state.records.find((r) => r.id === recordId);
  if (!record || record.bib === null || record.state === "draft" || record.state === "deleted") {
    return state;
  }
  const deleted = deleteRecord(state, recordId, newId, inFlight);
  return reopenAsStamp(deleted, record, record.bib, newId, record.enteredUnknown);
}

/**
 * „Vrátit“ smazaný zápis (pro případ omylu): vrací se jako razítko `?` se stejným časem
 * průběhu, ne jako číslo – obsluha ho doplní ve frontě.
 */
export function restoreDeleted(state: QueueState, recordId: string, newId: IdFactory): QueueState {
  const record = state.records.find((r) => r.id === recordId);
  if (!record || record.state !== "deleted") return state;
  return reopenAsStamp(state, record, record.bib ?? record.enteredBib ?? null, newId);
}

function reopenAsStamp(
  state: QueueState,
  record: SplitRecord,
  entered: number | null,
  newId: IdFactory,
  unknown?: boolean,
): QueueState {
  const stampKey = newId();
  return {
    ...state,
    records: updateRecord(state, record.id, (r) => ({
      ...r,
      bib: null,
      state: "draft",
      // nový klíč: původní už server zná (zápis, smazání), doplnění čísla musí být nový `create`
      currentKey: newId(),
      stampKey,
      time: undefined,
      existingTime: undefined,
      note: undefined,
      dupHint: undefined,
      enteredBib: entered ?? undefined,
      enteredUnknown: entered !== null && unknown ? true : undefined,
    })),
    outbox: [
      ...state.outbox,
      stampOp(stampKey, record.split, record.punchedAt, entered ?? undefined),
    ],
    nextAttemptAt: 0,
  };
}

export type ServerResult = {
  id: string;
  outcome: string;
  time?: number | null;
  existingTime?: number;
  note?: string;
  stampKey?: string;
  releasedKey?: string;
};

function stateFromOutcome(outcome: string): RecordState {
  switch (outcome) {
    case "applied":
    case "resolved":
    case "unchanged":
      return "applied";
    case "duplicate":
      return "duplicate";
    case "deleted":
      return "deleted";
    case "replaced":
      return "applied";
    default:
      return "rejected";
  }
}

/** Potvrzení ze serveru: odebere operace z outboxu a promítne výsledek do řádků. */
function asHole(record: SplitRecord, stampKey: string, newKey: string, note?: string): SplitRecord {
  return {
    ...record,
    bib: null,
    state: "draft",
    stampKey,
    // Klíč původní operace už server zná (zápis / rozhodnutí o duplicitě). Doplnění čísla
    // k díře musí jít pod novým klíčem, jinak by server vrátil jen uloženou odpověď „díra“.
    currentKey: newKey,
    time: undefined,
    existingTime: undefined,
    dupHint: undefined,
    enteredBib: record.bib ?? record.enteredBib,
    note,
  };
}

export function applyAck(
  state: QueueState,
  results: ServerResult[],
  newId: IdFactory = randomId,
): QueueState {
  const byId = new Map(results.map((result) => [result.id, result]));
  const released = new Map<string, ServerResult>();
  for (const result of results) {
    if (result.releasedKey) released.set(result.releasedKey, result);
  }
  const outbox = state.outbox.filter((op) => !byId.has(op.id));
  const records = state.records.map((record) => {
    const result = byId.get(record.currentKey);
    if (result && record.state !== "deleted") {
      if (result.outcome === "hole" && result.stampKey) {
        return asHole(record, result.stampKey, newId(), result.note);
      }
      return {
        ...record,
        state: stateFromOutcome(result.outcome),
        time: result.time ?? record.time,
        existingTime: result.existingTime,
        note: result.note,
        dupHint: undefined,
      };
    }
    const rel = released.get(record.id) ?? released.get(record.currentKey);
    if (rel?.stampKey && record.state !== "deleted" && rel.outcome === "applied") {
      // ✓: původní oficiální zápis na tomhle zařízení uvolníme na díru.
      return asHole(record, rel.stampKey, newId(), rel.note);
    }
    return record;
  });
  return { ...state, outbox, records, failures: 0, nextAttemptAt: 0 };
}

/** Server operace odmítl validací (4xx) – nezkoušet donekonečna, ukázat obsluze. */
export function markFailed(state: QueueState, ids: string[]): QueueState {
  const failed = new Set(ids);
  return {
    ...state,
    outbox: state.outbox.filter((op) => !failed.has(op.id)),
    records: state.records.map((record) =>
      failed.has(record.currentKey) && record.state !== "deleted"
        ? { ...record, state: "error" }
        : record,
    ),
  };
}

/** Exponenciální backoff 1 s → 30 s s náhodným rozptylem (síť v lese). */
export function backoffMs(failures: number, random = Math.random()): number {
  const base = Math.min(30_000, 1000 * 2 ** Math.min(failures, 5));
  return Math.round(base * (0.75 + random * 0.5));
}

export function scheduleRetry(state: QueueState, now: number, random?: number): QueueState {
  const failures = state.failures + 1;
  return {
    ...state,
    failures,
    nextAttemptAt: now + backoffMs(failures, random),
    outbox: state.outbox.map((op) => ({ ...op, attempts: op.attempts + 1 })),
  };
}

/** Další pokus až po ručním odeslání (test skončil – neopakovat automaticky). */
export const QUEUE_RETRY_PAUSED_AT = Number.MAX_SAFE_INTEGER;

export function pauseRetry(state: QueueState): QueueState {
  return { ...state, nextAttemptAt: QUEUE_RETRY_PAUSED_AT };
}

/** Dávka k odeslání (bez interního počítadla pokusů). */
export function nextBatch(state: QueueState, max = 50): WebEntry[] {
  return state.outbox.slice(0, max).map((op) => {
    const { attempts: _attempts, ...entry } = op;
    void _attempts;
    return entry as WebEntry;
  });
}

/** Korekce hodin: offset = server − střed požadavku; bere vzorek s nejkratším RTT. */
export function clockSample(sentAt: number, receivedAt: number, serverNow: number) {
  const rtt = receivedAt - sentAt;
  return { offset: serverNow - (sentAt + rtt / 2), rtt };
}

export function pickOffset(samples: { offset: number; rtt: number }[]): number | null {
  if (samples.length === 0) return null;
  return Math.round([...samples].sort((a, b) => a.rtt - b.rtt)[0].offset);
}

/** Načtení uloženého stavu (IndexedDB / localStorage) s ochranou proti poškozeným datům. */
export function reviveQueue(raw: unknown): QueueState {
  if (!raw || typeof raw !== "object") return EMPTY_QUEUE;
  const value = raw as Partial<QueueState>;
  return {
    records: Array.isArray(value.records) ? value.records : [],
    outbox: Array.isArray(value.outbox) ? value.outbox : [],
    nextAttemptAt: 0,
    failures: 0,
  };
}
