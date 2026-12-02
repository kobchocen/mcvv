import assert from "node:assert/strict";
import { test } from "node:test";

import { webEntrySchema, type WebEntry } from "./ingest-core";
import { recordSplitWarning, type SplitWarningField } from "./splits-warning-core";
import {
  addPunch,
  applyAck,
  backoffMs,
  clockSample,
  correctBib,
  deleteRecord,
  EMPTY_QUEUE,
  findActiveBib,
  markFailed,
  nextBatch,
  pauseRetry,
  pickOffset,
  QUEUE_RETRY_PAUSED_AT,
  resolveDuplicateRecord,
  restoreDeleted,
  reviveQueue,
  scheduleRetry,
  toStamp,
  type QueueState,
  type ServerResult,
} from "./queue-core";

function ids() {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
}

/** Zjednodušený idempotentní server: klíč (bib, split), první vyhrává, UUID se pamatuje. */
function fakeServer() {
  const seen = new Map<string, ServerResult>();
  const splits = new Map<string, { time: number; owner: string }>();
  const owners = new Map<string, string>(); // entry id → split key
  const handle = (entries: WebEntry[]): ServerResult[] =>
    entries.map((entry) => {
      const known = seen.get(entry.id);
      if (known) return known;
      let result: ServerResult;
      if (entry.action === "stamp") {
        result = { id: entry.id, outcome: "hole" };
        seen.set(entry.id, result);
        return result;
      }
      if (entry.action !== "create") {
        const key = owners.get(entry.replaces);
        if (key && splits.get(key)?.owner === entry.replaces) splits.delete(key);
      }
      if (entry.action === "delete") {
        result = { id: entry.id, outcome: "deleted" };
      } else if (entry.action === "dup-drop" || entry.action === "dup-take") {
        result = { id: entry.id, outcome: entry.action === "dup-drop" ? "hole" : "applied" };
      } else {
        const key = `${entry.bib}:${entry.split}`;
        const time = Math.floor(entry.punchedAt / 1000);
        if (splits.has(key)) {
          result = { id: entry.id, outcome: "duplicate", existingTime: splits.get(key)!.time };
        } else {
          splits.set(key, { time, owner: entry.id });
          owners.set(entry.id, key);
          result = { id: entry.id, outcome: "applied", time };
        }
      }
      seen.set(entry.id, result);
      return result;
    });
  return { handle, splits };
}

test("punch → batch → ack", () => {
  const newId = ids();
  let state = addPunch(EMPTY_QUEUE, { split: "1", bib: 41, punchedAt: 1000 }, newId);
  assert.equal(state.records[0].state, "pending");
  assert.equal(nextBatch(state).length, 1);
  assert.ok(!("attempts" in nextBatch(state)[0]));
  state = applyAck(state, [{ id: state.records[0].id, outcome: "applied", time: 61 }]);
  assert.equal(state.outbox.length, 0);
  assert.equal(state.records[0].state, "applied");
  assert.equal(state.records[0].time, 61);
  assert.ok(findActiveBib(state, "1", 41));
  assert.equal(findActiveBib(state, "3", 41), null);
});

test("correcting an unsent entry rewrites the outbox, a sent one adds a correct op", () => {
  const newId = ids();
  let state = addPunch(EMPTY_QUEUE, { split: "1", bib: 41, punchedAt: 1000 }, newId);
  const id = state.records[0].id;
  state = correctBib(state, id, 42, newId);
  assert.equal(state.outbox.length, 1);
  assert.equal((state.outbox[0] as { bib: number }).bib, 42);
  // v letu se upravovat nesmí → oprava jako nová operace
  state = correctBib(state, id, 43, newId, new Set([id]));
  assert.equal(state.outbox.length, 2);
  assert.equal(state.outbox[1].action, "correct");
  assert.equal((state.outbox[1] as { replaces: string }).replaces, id);
  assert.equal(state.records[0].currentKey, state.outbox[1].id);
});

test("delete: unsent create disappears, sent entry gets a delete op", () => {
  const newId = ids();
  let state = addPunch(EMPTY_QUEUE, { split: "1", bib: 41, punchedAt: 1000 }, newId);
  state = deleteRecord(state, state.records[0].id, newId);
  assert.equal(state.outbox.length, 0);
  assert.equal(state.records[0].state, "deleted");

  state = addPunch(EMPTY_QUEUE, { split: "1", bib: 50, punchedAt: 1000 }, newId);
  state = applyAck(state, [{ id: state.records[0].id, outcome: "applied" }]);
  state = deleteRecord(state, state.records[0].id, newId);
  assert.equal(state.outbox.length, 1);
  assert.equal(state.outbox[0].action, "delete");
});

test("delete: applied entry with a 'not-started' warning loses the warning note", () => {
  const newId = ids();
  let state = addPunch(EMPTY_QUEUE, { split: "2", bib: 312, punchedAt: 1000 }, newId);
  state = applyAck(state, [{ id: state.records[0].id, outcome: "applied", note: "not-started" }]);
  assert.equal(state.records[0].note, "not-started");
  state = deleteRecord(state, state.records[0].id, newId);
  assert.equal(state.records[0].state, "deleted");
  assert.equal(state.records[0].note, undefined);
  assert.equal(state.outbox.length, 1);
  assert.equal(state.outbox[0].action, "delete");
  // potvrzení smazání ze serveru stav ani poznámku nevrátí
  state = applyAck(state, [{ id: state.outbox[0].id, outcome: "deleted" }]);
  assert.equal(state.records[0].state, "deleted");
  assert.equal(state.records[0].note, undefined);
});

test("draft stamp is sent as a hole; filling the bib before sending drops the stamp", () => {
  const newId = ids();
  let state = addPunch(EMPTY_QUEUE, { split: "3", bib: null, punchedAt: 5000 }, newId);
  assert.equal(state.records[0].state, "draft");
  assert.equal(state.outbox.length, 1);
  assert.equal(state.outbox[0].action, "stamp");
  assert.equal(state.outbox[0].id, state.records[0].stampKey);
  state = correctBib(state, state.records[0].id, 77, newId);
  assert.equal(state.outbox.length, 1);
  assert.equal(state.outbox[0].action, "create");
  assert.equal((state.outbox[0] as { punchedAt: number }).punchedAt, 5000);
  assert.equal((state.outbox[0] as { stamp?: string }).stamp, undefined);
});

test("filling the bib after the stamp reached the server closes the hole (MD-62)", () => {
  const newId = ids();
  let state = addPunch(EMPTY_QUEUE, { split: "3", bib: null, punchedAt: 5000 }, newId);
  const stampKey = state.records[0].stampKey!;
  state = applyAck(state, [{ id: stampKey, outcome: "hole" }]);
  assert.equal(state.outbox.length, 0);
  assert.equal(state.records[0].state, "draft");
  state = correctBib(state, state.records[0].id, 77, newId);
  assert.equal(state.outbox[0].action, "create");
  assert.equal((state.outbox[0] as { stamp?: string }).stamp, stampKey);
});

test("stamp in flight is not dropped; create then carries the stamp key", () => {
  const newId = ids();
  let state = addPunch(EMPTY_QUEUE, { split: "3", bib: null, punchedAt: 5000 }, newId);
  const stampKey = state.records[0].stampKey!;
  state = correctBib(state, state.records[0].id, 12, newId, new Set([stampKey]));
  assert.deepEqual(
    state.outbox.map((op) => op.action),
    ["stamp", "create"],
  );
  assert.equal((state.outbox[1] as { stamp?: string }).stamp, stampKey);
});

test("deleting a draft deletes the hole on the server, or just drops an unsent stamp", () => {
  const newId = ids();
  let state = addPunch(EMPTY_QUEUE, { split: "3", bib: null, punchedAt: 5000 }, newId);
  let dropped = deleteRecord(state, state.records[0].id, newId);
  assert.equal(dropped.outbox.length, 0);
  assert.equal(dropped.records[0].state, "deleted");
  const stampKey = state.records[0].stampKey!;
  state = applyAck(state, [{ id: stampKey, outcome: "hole" }]);
  dropped = deleteRecord(state, state.records[0].id, newId);
  assert.equal(dropped.outbox.length, 1);
  assert.equal(dropped.outbox[0].action, "delete");
  assert.equal((dropped.outbox[0] as { replaces: string }).replaces, stampKey);
});

test("5 minute outage with lost acks: nothing lost, nothing duplicated", () => {
  const newId = ids();
  const server = fakeServer();
  let state: QueueState = EMPTY_QUEUE;
  let now = 0;
  const online = (t: number) => t < 60_000 || t >= 360_000; // výpadek 1.–6. minuta
  const tick = () => {
    if (state.outbox.length === 0 || now < state.nextAttemptAt) return;
    const batch = nextBatch(state);
    if (!online(now)) {
      state = scheduleRetry(state, now, 0.5);
      return;
    }
    const results = server.handle(batch);
    if (Math.floor(now / 1000) % 7 === 0) {
      // server zápis přijal, ale odpověď se ztratila → klient pošle znovu
      state = scheduleRetry(state, now, 0.5);
      return;
    }
    state = applyAck(state, results);
  };
  for (let bib = 1; bib <= 120; bib++) {
    // běžec každé 3 s, mezi tím tiky po 1 s
    state = addPunch(state, { split: "1", bib, punchedAt: now + 1_000_000 }, newId);
    if (bib === 30) state = correctBib(state, state.records[0].id, 130, newId);
    if (bib === 31)
      state = addPunch(state, { split: "1", bib: 31, punchedAt: now + 1_000_001 }, newId);
    for (let i = 0; i < 3; i++) {
      tick();
      now += 1000;
    }
  }
  for (let i = 0; i < 120 && state.outbox.length > 0; i++) {
    tick();
    now += 1000;
  }
  assert.equal(state.outbox.length, 0, "outbox drained");
  // 120 běžců, č. 30 opravené na 130, č. 31 zapsané dvakrát (druhé = duplicita)
  assert.equal(server.splits.size, 120);
  assert.ok(server.splits.has("130:1"));
  assert.ok(!server.splits.has("30:1"));
  const states = state.records.map((record) => record.state);
  assert.equal(states.filter((s) => s === "applied").length, 120);
  assert.equal(states.filter((s) => s === "duplicate").length, 1);
});

test("failed validation stops retrying, backoff is bounded", () => {
  const newId = ids();
  let state = addPunch(EMPTY_QUEUE, { split: "1", bib: 41, punchedAt: 1000 }, newId);
  state = markFailed(state, [state.records[0].id]);
  assert.equal(state.outbox.length, 0);
  assert.equal(state.records[0].state, "error");
  assert.equal(backoffMs(1, 0.5), 2000);
  assert.equal(backoffMs(20, 0.5), 30_000);
  assert.ok(backoffMs(20, 1) <= 37_500);
});

test("clock offset picks the fastest sample", () => {
  const a = clockSample(1000, 1400, 6200); // rtt 400 → offset 5000
  const b = clockSample(2000, 2100, 7060); // rtt 100 → offset 5010
  assert.equal(pickOffset([a, b]), 5010);
  assert.equal(pickOffset([]), null);
});

test("revive tolerates garbage", () => {
  assert.deepEqual(reviveQueue(null), EMPTY_QUEUE);
  assert.deepEqual(reviveQueue({ records: "x" }).records, []);
});

test("✗ queues dup-drop and the ack turns the row into a fillable hole", () => {
  const newId = ids();
  let first = addPunch(EMPTY_QUEUE, { split: "1", bib: 41, punchedAt: 1000 }, newId);
  first = applyAck(first, [{ id: first.records[0].id, outcome: "applied", time: 100 }]);
  let state = addPunch(first, { split: "1", bib: 41, punchedAt: 2000 }, newId);
  const dupId = state.records[0].id;
  const officialId = state.records[1].id;
  state = applyAck(state, [{ id: dupId, outcome: "duplicate", existingTime: 100, time: 130 }]);
  assert.equal(state.records[0].state, "duplicate");
  state = resolveDuplicateRecord(state, dupId, "drop", newId);
  assert.equal(state.records[0].state, "pending");
  assert.equal(state.outbox.length, 1);
  assert.equal(state.outbox[0].action, "dup-drop");
  assert.equal((state.outbox[0] as { replaces: string }).replaces, dupId);
  // druhý klik nic nepřidá
  const again = resolveDuplicateRecord(state, dupId, "drop", newId);
  assert.equal(again.outbox.length, 1);
  const opId = state.outbox[0].id;
  state = applyAck(state, [
    { id: opId, outcome: "hole", stampKey: "hole-from-dup", releasedKey: dupId, time: 100 },
  ]);
  assert.equal(state.outbox.length, 0);
  assert.equal(state.records[0].state, "draft");
  assert.equal(state.records[0].bib, null);
  assert.equal(state.records[0].stampKey, "hole-from-dup");
  assert.equal(state.records[1].id, officialId);
  assert.equal(state.records[1].state, "applied");
  assert.equal(state.records[1].time, 100);
});

test("✓ queues dup-take: new row becomes official, original row becomes a hole", () => {
  const newId = ids();
  let first = addPunch(EMPTY_QUEUE, { split: "1", bib: 10, punchedAt: 1000 }, newId);
  first = applyAck(first, [{ id: first.records[0].id, outcome: "applied", time: 100 }]);
  let eleven = addPunch(first, { split: "1", bib: 11, punchedAt: 1100 }, newId);
  eleven = applyAck(eleven, [{ id: eleven.records[0].id, outcome: "applied", time: 110 }]);
  let state = addPunch(eleven, { split: "1", bib: 10, punchedAt: 2000 }, newId);
  const dupId = state.records[0].id;
  const official10 = state.records.find((r) => r.bib === 10 && r.state === "applied")!.id;
  state = applyAck(state, [{ id: dupId, outcome: "duplicate", existingTime: 100, time: 130 }]);
  state = resolveDuplicateRecord(state, dupId, "take", newId);
  assert.equal(state.outbox[0].action, "dup-take");
  const opId = state.outbox[0].id;
  state = applyAck(state, [
    {
      id: opId,
      outcome: "applied",
      time: 130,
      stampKey: "hole-from-first",
      releasedKey: official10,
    },
  ]);
  const taken = state.records.find((r) => r.id === dupId)!;
  const released = state.records.find((r) => r.id === official10)!;
  const other = state.records.find((r) => r.bib === 11)!;
  assert.equal(taken.state, "applied");
  assert.equal(taken.bib, 10);
  assert.equal(taken.time, 130);
  assert.equal(released.state, "draft");
  assert.equal(released.bib, null);
  assert.equal(released.stampKey, "hole-from-first");
  assert.equal(other.state, "applied");
  assert.equal(other.time, 110);
});

test("resolveDuplicateRecord ignores non-duplicate rows", () => {
  const newId = ids();
  let state = addPunch(EMPTY_QUEUE, { split: "1", bib: 41, punchedAt: 1000 }, newId);
  state = applyAck(state, [{ id: state.records[0].id, outcome: "applied", time: 100 }]);
  const next = resolveDuplicateRecord(state, state.records[0].id, "drop", newId);
  assert.equal(next, state);
});

/** Pošle celý outbox na fake server a výsledek promítne do fronty (jedno kolo synchronizace). */
function sync(state: QueueState, server: ReturnType<typeof fakeServer>, newId: () => string) {
  const batch = nextBatch(state);
  for (const entry of batch) assert.equal(webEntrySchema.safeParse(entry).success, true);
  return applyAck(state, server.handle(batch), newId);
}

test("duplicate is queued straight away (no dialog) and stays a duplicate after the ack", () => {
  const newId = ids();
  const server = fakeServer();
  let state = addPunch(EMPTY_QUEUE, { split: "1", bib: 84, punchedAt: 1000 }, newId);
  state = sync(state, server, newId);
  assert.equal(state.records[0].state, "applied");
  // totéž číslo znovu: findActiveBib ví o duplicitě, ale zápis jde hned do fronty
  assert.ok(findActiveBib(state, "1", 84));
  state = addPunch(state, { split: "1", bib: 84, punchedAt: 2000, expectDuplicate: true }, newId);
  assert.equal(state.outbox.length, 1);
  assert.equal(state.outbox[0].action, "create");
  assert.equal(state.records[0].state, "pending");
  assert.equal(state.records[0].dupHint, true);
  state = sync(state, server, newId);
  assert.equal(state.records[0].state, "duplicate");
  assert.equal(state.records[0].dupHint, undefined);
  assert.equal(state.records[1].state, "applied");
});

test("regression: duplicate of a bib that is not on the start list stays 'duplicate', not 'unknown'", () => {
  const newId = ids();
  let state = addPunch(EMPTY_QUEUE, { split: "1", bib: 84, punchedAt: 2000 }, newId);
  const empty: SplitWarningField = {
    roster: new Set([83]),
    started: new Set(),
    finished: new Set(),
  };
  // čekající zápis: lokální startovka by řekla „neznámé číslo“, ale z fronty už víme, že je to duplicita
  const pendingDup = addPunch(
    EMPTY_QUEUE,
    { split: "1", bib: 84, punchedAt: 2000, expectDuplicate: true },
    newId,
  ).records[0];
  assert.equal(recordSplitWarning(pendingDup, empty), null);
  // server vrátil duplicitu s poznámkou deníku `unknown-bib;existing=…`
  state = applyAck(state, [
    {
      id: state.records[0].id,
      outcome: "duplicate",
      time: 4327,
      existingTime: 3267,
      note: "unknown-bib;existing=3267",
    },
  ]);
  const record = state.records[0];
  assert.equal(record.state, "duplicate");
  assert.equal(recordSplitWarning(record, empty), null, "štítek je „duplicita“");
});

test("unknown bib is queued as a stamp that remembers the entered number (survives reload)", () => {
  const newId = ids();
  const server = fakeServer();
  let state = addPunch(
    EMPTY_QUEUE,
    { split: "1", bib: null, punchedAt: 5000, enteredBib: 88, enteredUnknown: true },
    newId,
  );
  const stamp = state.outbox[0] as Extract<WebEntry, { action: "stamp" }>;
  assert.equal(stamp.action, "stamp");
  assert.equal(stamp.entered, 88);
  // IndexedDB: serializace a načtení zpět
  state = reviveQueue(JSON.parse(JSON.stringify(state)));
  assert.equal(state.records[0].state, "draft");
  assert.equal(state.records[0].bib, null);
  assert.equal(state.records[0].enteredBib, 88);
  assert.equal(state.records[0].enteredUnknown, true);
  state = sync(state, server, newId);
  assert.equal(state.records[0].state, "draft");
  assert.equal(state.records[0].enteredBib, 88);
  // doplnění správného čísla informaci o zadaném čísle zahodí
  state = correctBib(state, state.records[0].id, 38, newId);
  assert.equal(state.records[0].state, "pending");
  assert.equal(state.records[0].enteredBib, undefined);
  assert.equal(state.records[0].enteredUnknown, undefined);
  state = sync(state, server, newId);
  assert.equal(state.records[0].state, "applied");
  assert.equal(state.records[0].bib, 38);
});

test("toStamp: an applied entry becomes a stamp ? with the same time and can be filled again", () => {
  const newId = ids();
  const server = fakeServer();
  let state = addPunch(EMPTY_QUEUE, { split: "1", bib: 91, punchedAt: 7000 }, newId);
  state = sync(state, server, newId);
  const id = state.records[0].id;
  const before = state.records[0].currentKey;
  state = toStamp(state, id, newId);
  const record = state.records[0];
  assert.equal(record.state, "draft");
  assert.equal(record.bib, null);
  assert.equal(record.punchedAt, 7000);
  assert.equal(record.enteredBib, 91);
  assert.notEqual(record.currentKey, before);
  assert.deepEqual(
    state.outbox.map((op) => op.action),
    ["delete", "stamp"],
  );
  assert.equal((state.outbox[1] as { entered?: number }).entered, 91);
  assert.equal((state.outbox[1] as { punchedAt: number }).punchedAt, 7000);
  state = sync(state, server, newId);
  assert.equal(state.outbox.length, 0);
  assert.equal(state.records[0].state, "draft");
  assert.equal(server.splits.has("91:1"), false, "číslo i oficiální čas jsou uvolněné");
  // doplnění čísla znovu funguje (nový klíč, díra se uzavře)
  state = correctBib(state, id, 92, newId);
  const create = state.outbox[0] as Extract<WebEntry, { action: "create" }>;
  assert.equal(create.action, "create");
  assert.equal(create.stamp, record.stampKey);
  state = sync(state, server, newId);
  assert.equal(state.records[0].state, "applied");
  assert.equal(state.records[0].bib, 92);
});

test("toStamp: an unsent entry just turns into a stamp (create leaves the outbox)", () => {
  const newId = ids();
  let state = addPunch(EMPTY_QUEUE, { split: "1", bib: 91, punchedAt: 7000 }, newId);
  state = toStamp(state, state.records[0].id, newId);
  assert.deepEqual(
    state.outbox.map((op) => op.action),
    ["stamp"],
  );
  assert.equal(state.records[0].state, "draft");
  assert.equal(state.records[0].enteredBib, 91);
});

test("toStamp: a duplicate becomes a stamp, the original entry stays official", () => {
  const newId = ids();
  const server = fakeServer();
  let state = addPunch(EMPTY_QUEUE, { split: "1", bib: 84, punchedAt: 1000 }, newId);
  state = sync(state, server, newId);
  state = addPunch(state, { split: "1", bib: 84, punchedAt: 2000, expectDuplicate: true }, newId);
  state = sync(state, server, newId);
  assert.equal(state.records[0].state, "duplicate");
  const official = state.records[1].time;
  state = toStamp(state, state.records[0].id, newId);
  state = sync(state, server, newId);
  assert.equal(state.records[0].state, "draft");
  assert.equal(state.records[0].enteredBib, 84);
  assert.equal(state.records[0].punchedAt, 2000);
  assert.equal(state.records[1].state, "applied");
  assert.equal(state.records[1].time, official);
  assert.equal(server.splits.get("84:1")?.time, official);
});

test("toStamp ignores stamps, deleted rows and unknown ids", () => {
  const newId = ids();
  let state = addPunch(EMPTY_QUEUE, { split: "1", bib: null, punchedAt: 1 }, newId);
  assert.equal(toStamp(state, state.records[0].id, newId), state);
  assert.equal(toStamp(state, "nope", newId), state);
  state = addPunch(state, { split: "1", bib: 5, punchedAt: 2 }, newId);
  state = deleteRecord(state, state.records[0].id, newId);
  assert.equal(toStamp(state, state.records[0].id, newId), state);
});

test("restoreDeleted: a deleted entry comes back as a stamp ? with its original time", () => {
  const newId = ids();
  const server = fakeServer();
  let state = addPunch(EMPTY_QUEUE, { split: "1", bib: 91, punchedAt: 7000 }, newId);
  state = sync(state, server, newId);
  state = deleteRecord(state, state.records[0].id, newId);
  state = sync(state, server, newId);
  assert.equal(state.records[0].state, "deleted");
  state = restoreDeleted(state, state.records[0].id, newId);
  const record = state.records[0];
  assert.equal(record.state, "draft");
  assert.equal(record.bib, null);
  assert.equal(record.punchedAt, 7000);
  assert.equal(record.enteredBib, 91);
  assert.deepEqual(
    state.outbox.map((op) => op.action),
    ["stamp"],
  );
  state = sync(state, server, newId);
  assert.equal(state.records[0].state, "draft");
  // jen smazané řádky se dají vrátit
  assert.equal(restoreDeleted(state, state.records[0].id, newId), state);
});

test("restoreDeleted works for an entry deleted before it was ever sent", () => {
  const newId = ids();
  let state = addPunch(EMPTY_QUEUE, { split: "1", bib: 91, punchedAt: 7000 }, newId);
  state = deleteRecord(state, state.records[0].id, newId);
  assert.equal(state.outbox.length, 0);
  state = restoreDeleted(state, state.records[0].id, newId);
  assert.deepEqual(
    state.outbox.map((op) => op.action),
    ["stamp"],
  );
  assert.equal(state.records[0].enteredBib, 91);
});

test("a hole made by a duplicate decision can be filled with a fresh key (regression)", () => {
  const newId = ids();
  const server = fakeServer();
  let state = addPunch(EMPTY_QUEUE, { split: "1", bib: 41, punchedAt: 1000 }, newId);
  state = sync(state, server, newId);
  state = addPunch(state, { split: "1", bib: 41, punchedAt: 2000, expectDuplicate: true }, newId);
  state = sync(state, server, newId);
  const dupId = state.records[0].id;
  state = resolveDuplicateRecord(state, dupId, "drop", newId);
  const decisionKey = state.records[0].currentKey;
  state = applyAck(state, [
    { id: decisionKey, outcome: "hole", stampKey: "hole-from-dup", releasedKey: dupId },
  ]);
  assert.equal(state.records[0].state, "draft");
  assert.notEqual(state.records[0].currentKey, decisionKey);
  state = correctBib(state, dupId, 42, newId);
  const create = state.outbox[0] as Extract<WebEntry, { action: "create" }>;
  assert.notEqual(create.id, decisionKey, "server by pod starým klíčem vrátil jen uloženou díru");
  assert.equal(create.stamp, "hole-from-dup");
});

test("skončený test: fronta zůstane a automatický retry se zastaví", () => {
  const q = addPunch(EMPTY_QUEUE, { split: "1", bib: 41, punchedAt: 1000 }, () => "id-1");
  const paused = pauseRetry(q);
  assert.equal(paused.outbox.length, 1);
  assert.equal(paused.nextAttemptAt, QUEUE_RETRY_PAUSED_AT);
  assert.ok(Date.now() < paused.nextAttemptAt);
});
