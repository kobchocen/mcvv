import assert from "node:assert/strict";
import { test } from "node:test";

import {
  addFinishBib,
  addFinishPunch,
  applyFinishAck,
  countFinish,
  deleteFinishRecord,
  deleteRemoteFinish,
  duplicateFinishPunch,
  editFinishBib,
  dueFinishStations,
  EMPTY_FINISH_QUEUE,
  nextFinishBatch,
  otherStationPending,
  pauseFinishRetry,
  rejectFinishBatch,
  reviveFinishQueue,
  finishQueueKey,
  FINISH_RETRY_PAUSED_AT,
  scheduleFinishRetry,
  shiftFinishBib,
  toFinishOp,
} from "./finish-queue-core";

let n = 0;
const id = () => `id-${String(++n).padStart(4, "0")}`;
const T = Date.UTC(2026, 11, 6, 10, 0, 0);

test("punches and bibs queue up in order and survive a retry", () => {
  let q = addFinishPunch(EMPTY_FINISH_QUEUE, T, id);
  q = addFinishPunch(q, T + 400, id);
  q = addFinishBib(q, 12, T + 900, id);
  q = addFinishBib(q, 0, T + 950, id); // invalid → ignored
  assert.equal(q.outbox.length, 3);
  assert.deepEqual(
    nextFinishBatch(q).map((op) => op.kind),
    ["punch", "punch", "bib"],
  );
  const retry = scheduleFinishRetry(q, T);
  assert.equal(retry.outbox.length, 3);
  assert.equal(retry.nextAttemptAt, T + 1000);
  assert.equal(scheduleFinishRetry(retry, T).nextAttemptAt, T + 2000);
});

test("ack removes sent ops and marks records; rejected keeps the reason", () => {
  let q = addFinishPunch(EMPTY_FINISH_QUEUE, T, id);
  q = addFinishPunch(q, T + 1, id);
  const [a, b] = q.outbox;
  q = applyFinishAck(q, [
    { id: a.id, outcome: "applied" },
    { id: b.id, outcome: "rejected", note: "stale" },
  ]);
  assert.equal(q.outbox.length, 0);
  assert.equal(q.records.find((r) => r.id === a.id)!.state, "applied");
  assert.equal(q.records.find((r) => r.id === b.id)!.note, "stale");
  assert.deepEqual(countFinish(q, "punch"), { total: 1, pending: 0, rejected: 1 });
});

test("deleting an unsent record drops it locally, a sent one queues a delete op", () => {
  let q = addFinishPunch(EMPTY_FINISH_QUEUE, T, id);
  const first = q.records[0].id;
  q = deleteFinishRecord(q, first, id);
  assert.equal(q.outbox.length, 0);
  assert.equal(q.records[0].state, "deleted");

  q = addFinishBib(q, 5, T, id);
  const sent = q.records[0].id;
  q = applyFinishAck(q, [{ id: sent, outcome: "applied" }]);
  q = deleteFinishRecord(q, sent, id, new Set(), T);
  assert.equal(q.outbox[0]!.queuedAt, T);
  assert.deepEqual(toFinishOp(q.outbox[0]!), { kind: "delete", id: q.outbox[0].id, target: sent });
  // in-flight create: delete must go to the server as well
  let r = addFinishPunch(EMPTY_FINISH_QUEUE, T, id);
  const flying = r.records[0].id;
  r = deleteFinishRecord(r, flying, id, new Set([flying]));
  assert.equal(r.outbox.length, 2);
});

test("reviveFinishQueue tolerates garbage", () => {
  assert.deepEqual(reviveFinishQueue(null), EMPTY_FINISH_QUEUE);
  assert.deepEqual(reviveFinishQueue({ records: "x" }).records, []);
});

test("odesílají se fronty obou stanic, zvolená první (#366)", () => {
  const watch = addFinishPunch(EMPTY_FINISH_QUEUE, 1000, id);
  const bibs = addFinishBib(EMPTY_FINISH_QUEUE, 12, 1100, id);
  assert.deepEqual(dueFinishStations({ watch, bibs }, 5000, "bibs"), ["bibs", "watch"]);
  assert.deepEqual(dueFinishStations({ watch, bibs }, 5000, "watch"), ["watch", "bibs"]);
  // jen nezvolená stanice má co odeslat
  assert.deepEqual(dueFinishStations({ watch, bibs: EMPTY_FINISH_QUEUE }, 5000, "bibs"), ["watch"]);
  // po výpadku čeká každá fronta na svůj další pokus
  const waiting = scheduleFinishRetry(watch, 5000);
  assert.deepEqual(dueFinishStations({ watch: waiting, bibs }, 5500, "bibs"), ["bibs"]);
  assert.deepEqual(dueFinishStations({ watch: waiting, bibs }, 6000, "bibs"), ["bibs", "watch"]);
  assert.deepEqual(
    dueFinishStations({ watch: EMPTY_FINISH_QUEUE, bibs: EMPTY_FINISH_QUEUE }, 5000, "watch"),
    [],
  );
});

test("hlavička ukazuje čekající zápisy druhé stanice (#366)", () => {
  const watch = addFinishPunch(addFinishPunch(EMPTY_FINISH_QUEUE, 1000, id), 1200, id);
  assert.deepEqual(otherStationPending({ watch, bibs: EMPTY_FINISH_QUEUE }, "bibs"), {
    station: "watch",
    count: 2,
  });
  assert.equal(otherStationPending({ watch, bibs: EMPTY_FINISH_QUEUE }, "watch"), null);
  assert.equal(
    otherStationPending({ watch: EMPTY_FINISH_QUEUE, bibs: EMPTY_FINISH_QUEUE }, "bibs"),
    null,
  );
});

test("skončený test: fronta zůstane a automatický retry se zastaví", () => {
  let q = addFinishPunch(EMPTY_FINISH_QUEUE, T, id);
  q = addFinishBib(q, 7, T + 10, id);
  const paused = pauseFinishRetry(q);
  assert.equal(paused.outbox.length, 2);
  assert.equal(paused.nextAttemptAt, FINISH_RETRY_PAUSED_AT);
  assert.deepEqual(
    dueFinishStations({ watch: paused, bibs: EMPTY_FINISH_QUEUE }, T + 60_000, "watch"),
    [],
  );
  const resumed = { ...paused, nextAttemptAt: 0 };
  assert.deepEqual(
    dueFinishStations({ watch: resumed, bibs: EMPTY_FINISH_QUEUE }, T + 60_000, "watch"),
    ["watch"],
  );
});

test("zámek mimo den závodu (A2): odmítnutá dávka z fronty zmizí a neopakuje se", () => {
  let q = addFinishPunch(EMPTY_FINISH_QUEUE, T, id);
  q = addFinishBib(q, 7, T + 10, id);
  q = scheduleFinishRetry(q, T);
  const ids = nextFinishBatch(q).map((op) => op.id);
  const after = rejectFinishBatch(q, ids, "race_day_only");
  assert.equal(after.outbox.length, 0);
  assert.equal(after.failures, 0);
  assert.deepEqual(
    after.records.map((r) => [r.state, r.note]),
    [
      ["rejected", "race_day_only"],
      ["rejected", "race_day_only"],
    ],
  );
});

test("blank bib is queued; zero stays invalid", () => {
  const q = addFinishBib(EMPTY_FINISH_QUEUE, null, T, id, T + 50);
  assert.equal(q.records[0]!.bib, null);
  assert.equal(q.outbox[0]!.queuedAt, T + 50);
  assert.deepEqual(toFinishOp(q.outbox[0]!), {
    kind: "bib",
    id: q.records[0]!.id,
    at: T,
    bib: null,
  });
  const same = addFinishBib(q, 0, T + 1, id);
  assert.equal(same.outbox.length, 1);
});

test("editing a bib changes only that number and keeps order and times", () => {
  let q = addFinishBib(EMPTY_FINISH_QUEUE, 101, T, id);
  q = addFinishBib(q, 102, T + 10, id);
  q = addFinishBib(q, 103, T + 20, id);
  const ids = [...q.records].reverse().map((r) => r.id); // added to the front
  const mid = ids[1]!;
  const before = q.records.map((r) => ({ id: r.id, at: r.at, bib: r.bib }));
  q = editFinishBib(q, mid, 199, id);
  const after = q.records.map((r) => ({ id: r.id, at: r.at, bib: r.bib }));
  assert.deepEqual(
    after.map((r) => r.at),
    before.map((r) => r.at),
  );
  assert.deepEqual(
    after.map((r) => r.id),
    before.map((r) => r.id),
  );
  const byId = new Map(q.records.map((r) => [r.id, r]));
  assert.equal(byId.get(ids[0]!)!.bib, 101);
  assert.equal(byId.get(mid)!.bib, 199);
  assert.equal(byId.get(ids[2]!)!.bib, 103);
  // ještě neodeslaný zápis: žádná nová operace, jen přepsané číslo ve frontě
  assert.equal(q.outbox.length, 3);
  const queued = q.outbox.find((op) => op.kind === "bib" && op.id === mid);
  assert.equal(queued && queued.kind === "bib" ? queued.bib : undefined, 199);
});

test("editing an already sent bib queues edit-bib and does not move other rows", () => {
  let q = addFinishBib(EMPTY_FINISH_QUEUE, 10, T, id);
  q = addFinishBib(q, 11, T + 5, id);
  const first = q.records[1]!.id; // older record is second after unshift
  const second = q.records[0]!.id;
  q = applyFinishAck(q, [
    { id: first, outcome: "applied" },
    { id: second, outcome: "applied" },
  ]);
  const atFirst = q.records.find((r) => r.id === first)!.at;
  const atSecond = q.records.find((r) => r.id === second)!.at;
  q = editFinishBib(q, first, 22, id, new Set(), T + 40);
  assert.equal(q.records.find((r) => r.id === first)!.bib, 22);
  assert.equal(q.records.find((r) => r.id === first)!.at, atFirst);
  assert.equal(q.records.find((r) => r.id === second)!.bib, 11);
  assert.equal(q.records.find((r) => r.id === second)!.at, atSecond);
  assert.equal(q.outbox.length, 1);
  assert.equal(q.outbox[0]!.queuedAt, T + 40);
  assert.deepEqual(toFinishOp(q.outbox[0]!), {
    kind: "edit-bib",
    id: q.outbox[0]!.id,
    target: first,
    bib: 22,
  });
  // druhá oprava stejného zápisu jen přepíše čekající edit-bib
  q = editFinishBib(q, first, null, id);
  assert.equal(q.outbox.length, 1);
  assert.equal(q.outbox[0]!.kind, "edit-bib");
  assert.equal(q.outbox[0]!.kind === "edit-bib" ? q.outbox[0].bib : undefined, null);
  assert.equal(q.records.find((r) => r.id === first)!.bib, null);
});

test("in-flight create still gets a follow-up edit-bib", () => {
  let q = addFinishBib(EMPTY_FINISH_QUEUE, 5, T, id);
  const rec = q.records[0]!.id;
  q = editFinishBib(q, rec, 9, id, new Set([rec]));
  assert.equal(q.outbox.length, 2);
  assert.equal(q.outbox[0]!.kind, "bib");
  assert.equal(q.outbox[1]!.kind, "edit-bib");
  assert.equal(q.records[0]!.bib, 9);
  assert.equal(q.records[0]!.at, T);
});

test("queuedAt is stored locally and stripped from the batch sent to the server", () => {
  const q = addFinishBib(EMPTY_FINISH_QUEUE, 12, T, id, T + 7);
  assert.equal(q.outbox[0]!.queuedAt, T + 7);
  assert.deepEqual(nextFinishBatch(q), [{ kind: "bib", id: q.records[0]!.id, at: T, bib: 12 }]);
  assert.equal("queuedAt" in nextFinishBatch(q)[0]!, false);
  const revived = reviveFinishQueue(JSON.parse(JSON.stringify(q)));
  assert.equal(revived.outbox[0]!.queuedAt, T + 7);
  const legacy = reviveFinishQueue({
    records: q.records,
    outbox: [{ kind: "bib", id: q.records[0]!.id, at: T, bib: 12 }],
  });
  assert.equal(legacy.outbox[0]!.queuedAt, undefined);
});

test("finishQueueKey is backward compatible and appends a session tag in test mode", () => {
  assert.equal(finishQueueKey(2026, 7, "watch"), "finish:watch:2026:7");
  assert.equal(finishQueueKey(2026, 7, "bibs", null), "finish:bibs:2026:7");
  assert.equal(finishQueueKey(9026, 7, "watch", "42"), "finish:watch:9026:7:42");
  assert.equal(finishQueueKey(9026, 7, "bibs", "42"), "finish:bibs:9026:7:42");
});

test("queue operations on server records go straight to the outbox without a local record", () => {
  const target = "A7K2~22222222-2222-4222-8222-222222222222";
  let q = deleteRemoteFinish(EMPTY_FINISH_QUEUE, "delete-punch", target, id, T);
  q = deleteRemoteFinish(q, "delete", "B8K3~33333333-3333-4333-8333-333333333333", id, T + 1);
  q = duplicateFinishPunch(q, target, id, T + 2);
  q = shiftFinishBib(q, "B8K3~33333333-3333-4333-8333-333333333333", "later", id, T + 3);
  q = shiftFinishBib(q, "B8K3~33333333-3333-4333-8333-333333333333", "earlier", id, T + 4);
  assert.equal(q.records.length, 0);
  assert.deepEqual(
    nextFinishBatch(q).map((op) => op.kind),
    ["delete-punch", "delete", "duplicate-punch", "shift-bib", "shift-bib"],
  );
  assert.deepEqual(
    nextFinishBatch(q)
      .filter((op) => op.kind === "shift-bib")
      .map((op) => op.kind === "shift-bib" && op.direction),
    ["later", "earlier"],
  );
  // každá operace má vlastní id (idempotence na serveru) a razítko jen v zařízení
  assert.equal(new Set(q.outbox.map((op) => op.id)).size, 5);
  assert.equal(q.outbox[0].queuedAt, T);
  assert.equal("queuedAt" in toFinishOp(q.outbox[0]), false);
  // po potvrzení z fronty zmizí a stav záznamů se nemění
  const acked = applyFinishAck(
    q,
    q.outbox.map((op) => ({ id: op.id, outcome: "applied" as const })),
  );
  assert.equal(acked.outbox.length, 0);
  assert.equal(countFinish(acked, "bib").total, 0);
  // výpadek: operace zůstanou ve frontě a pošlou se znovu
  assert.equal(scheduleFinishRetry(q, T).outbox.length, 5);
});

test("deleting a local unsent bib drops it from the outbox, a sent one queues a delete", () => {
  let q = addFinishBib(EMPTY_FINISH_QUEUE, 12, T, id);
  const created = q.outbox[0].id;
  assert.equal(deleteFinishRecord(q, created, id).outbox.length, 0);
  q = applyFinishAck(q, [{ id: created, outcome: "applied" }]);
  const sent = deleteFinishRecord(q, created, id);
  assert.deepEqual(
    sent.outbox.map((op) => op.kind),
    ["delete"],
  );
  assert.equal(sent.records[0].state, "deleted");
});
