import assert from "node:assert/strict";
import { test } from "node:test";

import {
  STALE_FINISH_OUTBOX_CRITICAL_MS,
  STALE_FINISH_OUTBOX_MS,
  evaluateStaleFinishOutbox,
  finishOpQueuedAt,
  finishQueueAgeParts,
  isPreviousPragueDay,
  pragueDateKey,
} from "./finish-stale-queue";

const NOW = Date.UTC(2026, 10, 30, 12, 0, 0); // 13:00 SEČ

test("finishOpQueuedAt accepts only a finite timestamp", () => {
  assert.equal(finishOpQueuedAt({}), null);
  assert.equal(finishOpQueuedAt({ queuedAt: Number.NaN }), null);
  assert.equal(finishOpQueuedAt({ queuedAt: Number.POSITIVE_INFINITY }), null);
  assert.equal(finishOpQueuedAt({ queuedAt: NOW - 1000 }), NOW - 1000);
});

test("evaluateStaleFinishOutbox is silent for an empty or fresh queue", () => {
  assert.equal(evaluateStaleFinishOutbox([], NOW), null);
  assert.equal(
    evaluateStaleFinishOutbox([{ queuedAt: NOW - STALE_FINISH_OUTBOX_MS + 1 }], NOW),
    null,
  );
  assert.equal(evaluateStaleFinishOutbox([{ queuedAt: NOW }], NOW), null);
});

test("evaluateStaleFinishOutbox warns when the oldest item is older than 2 minutes", () => {
  const newest = { queuedAt: NOW - 10_000 };
  const oldest = { queuedAt: NOW - STALE_FINISH_OUTBOX_MS };
  const stale = evaluateStaleFinishOutbox([newest, oldest], NOW);
  assert.ok(stale);
  assert.equal(stale.count, 2);
  assert.equal(stale.oldestQueuedAt, oldest.queuedAt);
  assert.equal(stale.ageMs, STALE_FINISH_OUTBOX_MS);
  assert.equal(stale.missingTimestamp, false);
  assert.equal(stale.previousDay, false);
  assert.equal(stale.severity, "warning");
});

test("evaluateStaleFinishOutbox treats a missing queuedAt as immediately stale", () => {
  const stale = evaluateStaleFinishOutbox([{}], NOW);
  assert.ok(stale);
  assert.equal(stale.count, 1);
  assert.equal(stale.oldestQueuedAt, null);
  assert.equal(stale.ageMs, null);
  assert.equal(stale.missingTimestamp, true);
  assert.equal(stale.severity, "critical");
});

test("evaluateStaleFinishOutbox uses the known oldest time when some items lack queuedAt", () => {
  const queuedAt = NOW - 90_000;
  const stale = evaluateStaleFinishOutbox([{ queuedAt }, {}], NOW);
  assert.ok(stale);
  assert.equal(stale.count, 2);
  assert.equal(stale.oldestQueuedAt, queuedAt);
  assert.equal(stale.ageMs, 90_000);
  assert.equal(stale.missingTimestamp, true);
  assert.equal(stale.severity, "critical");
});

test("evaluateStaleFinishOutbox is critical after 24 hours or on the previous Prague day", () => {
  const dayOld = evaluateStaleFinishOutbox(
    [{ queuedAt: NOW - STALE_FINISH_OUTBOX_CRITICAL_MS }],
    NOW,
  );
  assert.ok(dayOld);
  assert.equal(dayOld.severity, "critical");
  assert.equal(dayOld.previousDay, true);

  // 23:59:30 SEČ → 00:00:30 SEČ: pod dvouminutovým prahem, ale z včerejška.
  const lateEvening = Date.parse("2026-11-29T22:59:30Z"); // 23:59:30 SEČ
  const afterMidnight = Date.parse("2026-11-29T23:00:30Z"); // 00:00:30 SEČ
  const crossing = evaluateStaleFinishOutbox([{ queuedAt: lateEvening }], afterMidnight);
  assert.ok(crossing);
  assert.equal(crossing.previousDay, true);
  assert.equal(crossing.severity, "critical");
  assert.equal(crossing.ageMs, afterMidnight - lateEvening);
  assert.ok((crossing.ageMs ?? 0) < STALE_FINISH_OUTBOX_MS);
});

test("pragueDateKey and isPreviousPragueDay use Europe/Prague, including CET/CEST", () => {
  assert.equal(pragueDateKey(Date.parse("2026-11-30T22:30:00Z")), "2026-11-30"); // 23:30 SEČ
  assert.equal(pragueDateKey(Date.parse("2026-11-30T23:30:00Z")), "2026-12-01"); // 00:30 SEČ
  assert.equal(
    isPreviousPragueDay(Date.parse("2026-11-30T22:30:00Z"), Date.parse("2026-11-30T23:30:00Z")),
    true,
  );
  assert.equal(
    isPreviousPragueDay(Date.parse("2026-11-30T12:00:00Z"), Date.parse("2026-11-30T15:00:00Z")),
    false,
  );
  // letní čas: 22:30 UTC = 00:30 SELČ následujícího dne
  assert.equal(pragueDateKey(Date.parse("2026-07-01T22:30:00Z")), "2026-07-02");
});

test("finishQueueAgeParts floors to days, hours and minutes", () => {
  assert.deepEqual(finishQueueAgeParts(0), { days: 0, hours: 0, minutes: 0 });
  assert.deepEqual(finishQueueAgeParts(59_999), { days: 0, hours: 0, minutes: 0 });
  assert.deepEqual(finishQueueAgeParts(2 * 60_000), { days: 0, hours: 0, minutes: 2 });
  assert.deepEqual(finishQueueAgeParts(2 * 60 * 60_000 + 5 * 60_000), {
    days: 0,
    hours: 2,
    minutes: 5,
  });
  assert.deepEqual(finishQueueAgeParts(26 * 60 * 60_000 + 3 * 60_000), {
    days: 1,
    hours: 2,
    minutes: 3,
  });
  assert.deepEqual(finishQueueAgeParts(-5000), { days: 0, hours: 0, minutes: 0 });
});
