import assert from "node:assert/strict";
import { test } from "node:test";

import {
  decisionFromAction,
  DUP_DROP,
  DUP_TAKE,
  duplicateResultNote,
  duplicateStillCurrent,
  isDuplicateAction,
  parseDuplicateResultNote,
  planDuplicateResolve,
  punchedAtOf,
  rankBySplitTime,
  type DuplicateJournal,
} from "./duplicate-core";

const startAt = new Date("2026-12-06T09:15:00.000Z");

function reasonOf(plan: ReturnType<typeof planDuplicateResolve>) {
  assert.equal(plan.ok, false);
  return plan.ok ? "" : plan.reason;
}

function entry(
  partial: Partial<DuplicateJournal> & Pick<DuplicateJournal, "entryKey" | "outcome">,
): DuplicateJournal {
  return {
    year: 2026,
    split: "1",
    bib: 41,
    time: 100,
    punchedAt: new Date(startAt.getTime() + 100_000),
    action: "create",
    note: "existing=100",
    ...partial,
  };
}

test("action helpers", () => {
  assert.equal(isDuplicateAction("dup-drop"), true);
  assert.equal(isDuplicateAction("dup-take"), true);
  assert.equal(isDuplicateAction("create"), false);
  assert.equal(decisionFromAction(DUP_DROP), "drop");
  assert.equal(decisionFromAction(DUP_TAKE), "take");
  assert.equal(DUP_DROP.length, 8);
  assert.equal(DUP_TAKE.length, 8);
});

test("punchedAtOf prefers the device instant and falls back to start + time", () => {
  const at = new Date("2026-12-06T09:20:00.000Z");
  assert.equal(punchedAtOf({ punchedAt: at, time: 99 }, startAt)?.getTime(), at.getTime());
  assert.equal(
    punchedAtOf({ punchedAt: null, time: 40 }, startAt)?.getTime(),
    startAt.getTime() + 40_000,
  );
  assert.equal(punchedAtOf({ punchedAt: null, time: null }, startAt), null);
});

test("duplicateStillCurrent compares the official time to the note snapshot", () => {
  assert.equal(duplicateStillCurrent("existing=100", { time: 100 }), true);
  assert.equal(duplicateStillCurrent("unknown-bib;existing=100", { time: 120 }), false);
  assert.equal(duplicateStillCurrent("existing=100", null), false);
  assert.equal(duplicateStillCurrent(null, { time: 100 }), true);
  assert.equal(duplicateStillCurrent(null, null), false);
});

test("parse / format decision notes", () => {
  const note = duplicateResultNote({
    stampKey: "stamp-key-01",
    releasedKey: "released-key-01",
    from: 100,
    to: 130,
    by: 7,
  });
  assert.equal(note, "stamp=stamp-key-01;released=released-key-01;from=100;to=130;by=7");
  assert.deepEqual(parseDuplicateResultNote(note), {
    stampKey: "stamp-key-01",
    releasedKey: "released-key-01",
  });
  assert.deepEqual(parseDuplicateResultNote("unrelated"), {});
});

test("plan ✗ (drop): official time stays, new punch becomes a hole", () => {
  const dup = entry({
    entryKey: "dup-1",
    outcome: "duplicate",
    time: 130,
    punchedAt: new Date(startAt.getTime() + 130_000),
    note: "existing=100",
  });
  const plan = planDuplicateResolve({
    decision: "drop",
    duplicate: dup,
    official: { time: 100 },
    officialEntry: entry({ entryKey: "first", outcome: "applied" }),
    startAt,
  });
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.officialTimeBefore, 100);
  assert.equal(plan.officialTimeAfter, 100);
  assert.equal(plan.holeFrom.key, "dup-1");
  assert.equal(plan.holeFrom.punchedAt.getTime(), startAt.getTime() + 130_000);
  assert.equal(plan.take, undefined);
});

test("plan ✓ (take): new punch becomes official, original punch becomes a hole", () => {
  const official = entry({ entryKey: "first", outcome: "applied", time: 100 });
  const dup = entry({
    entryKey: "dup-1",
    outcome: "duplicate",
    time: 130,
    punchedAt: new Date(startAt.getTime() + 130_000),
    note: "existing=100",
  });
  const plan = planDuplicateResolve({
    decision: "take",
    duplicate: dup,
    official: { time: 100 },
    officialEntry: official,
    startAt,
  });
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.officialTimeBefore, 100);
  assert.equal(plan.officialTimeAfter, 130);
  assert.equal(plan.holeFrom.key, "first");
  assert.equal(plan.holeFrom.punchedAt.getTime(), startAt.getTime() + 100_000);
  assert.equal(plan.take?.key, "dup-1");
  assert.equal(plan.take?.time, 130);
});

test("plan rejects missing, non-duplicate, stale and punch-less rows", () => {
  const official = { time: 100 };
  const first = entry({ entryKey: "first", outcome: "applied" });
  assert.equal(
    reasonOf(
      planDuplicateResolve({
        decision: "drop",
        duplicate: null,
        official,
        officialEntry: first,
        startAt,
      }),
    ),
    "missing",
  );
  assert.equal(
    reasonOf(
      planDuplicateResolve({
        decision: "drop",
        duplicate: entry({ entryKey: "x", outcome: "applied" }),
        official,
        officialEntry: first,
        startAt,
      }),
    ),
    "not-duplicate",
  );
  assert.equal(
    reasonOf(
      planDuplicateResolve({
        decision: "drop",
        duplicate: entry({ entryKey: "x", outcome: "duplicate", note: "existing=100" }),
        official: { time: 111 },
        officialEntry: first,
        startAt,
      }),
    ),
    "stale",
  );
  assert.equal(
    reasonOf(
      planDuplicateResolve({
        decision: "drop",
        duplicate: entry({ entryKey: "x", outcome: "duplicate", note: "existing=100" }),
        official: null,
        officialEntry: first,
        startAt,
      }),
    ),
    "stale",
  );
  assert.equal(
    reasonOf(
      planDuplicateResolve({
        decision: "take",
        duplicate: entry({ entryKey: "x", outcome: "duplicate", note: "existing=100" }),
        official,
        officialEntry: null,
        startAt,
      }),
    ),
    "stale",
  );
  assert.equal(
    reasonOf(
      planDuplicateResolve({
        decision: "drop",
        duplicate: entry({
          entryKey: "x",
          outcome: "duplicate",
          punchedAt: null,
          time: null,
          note: "existing=100",
        }),
        official,
        officialEntry: first,
        startAt,
      }),
    ),
    "stale",
  );
  assert.equal(
    planDuplicateResolve({
      decision: "take",
      duplicate: entry({
        entryKey: "x",
        outcome: "duplicate",
        time: 130,
        punchedAt: new Date(startAt.getTime() + 130_000),
        note: "existing=100",
      }),
      official,
      officialEntry: entry({
        entryKey: "first",
        outcome: "applied",
        time: 100,
        punchedAt: null,
      }),
      startAt,
    }).ok,
    true,
  );
  assert.equal(
    planDuplicateResolve({
      decision: "drop",
      duplicate: entry({
        entryKey: "x",
        outcome: "duplicate",
        time: 130,
        punchedAt: null,
        note: "existing=100",
      }),
      official,
      officialEntry: first,
      startAt,
    }).ok,
    true,
  );
});

test("✗ keeps ranking and times; ✓ moves the runner and opens a hole from the old punch", () => {
  const field = [
    { bib: 10, time: 100 },
    { bib: 11, time: 110 },
    { bib: 12, time: 120 },
  ];
  assert.deepEqual(rankBySplitTime(field), [10, 11, 12]);

  const official = entry({ entryKey: "first-10", outcome: "applied", bib: 10, time: 100 });
  const dup = entry({
    entryKey: "dup-10",
    outcome: "duplicate",
    bib: 10,
    time: 130,
    punchedAt: new Date(startAt.getTime() + 130_000),
    note: "existing=100",
  });

  const dropped = planDuplicateResolve({
    decision: "drop",
    duplicate: dup,
    official: { time: 100 },
    officialEntry: official,
    startAt,
  });
  assert.ok(dropped.ok);
  if (!dropped.ok) return;
  const afterDrop = field.map((row) =>
    row.bib === 10 ? { ...row, time: dropped.officialTimeAfter } : row,
  );
  assert.deepEqual(rankBySplitTime(afterDrop), [10, 11, 12]);
  assert.equal(dropped.holeFrom.key, "dup-10");
  assert.equal(dropped.officialTimeAfter, 100);

  const taken = planDuplicateResolve({
    decision: "take",
    duplicate: dup,
    official: { time: 100 },
    officialEntry: official,
    startAt,
  });
  assert.ok(taken.ok);
  if (!taken.ok) return;
  const afterTake = field.map((row) =>
    row.bib === 10 ? { ...row, time: taken.officialTimeAfter } : row,
  );
  assert.deepEqual(rankBySplitTime(afterTake), [11, 12, 10]);
  assert.equal(taken.holeFrom.key, "first-10");
  assert.equal(taken.officialTimeAfter, 130);
});
