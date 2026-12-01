import assert from "node:assert/strict";
import { test } from "node:test";

import {
  classifySplitWarning,
  isUnknownBib,
  primarySplitWarning,
  recordSplitWarning,
  splitWarningStateKey,
  webSplitNote,
  type SplitWarningField,
} from "./splits-warning-core";

const field: SplitWarningField = {
  roster: new Set([101, 102, 103, 104]),
  started: new Set([101, 102, 103]),
  finished: new Set([103, 104]),
};

test("classifySplitWarning flags unknown bibs first", () => {
  assert.equal(classifySplitWarning(999, "1", field), "unknown-bib");
  assert.equal(classifySplitWarning(999, "0", field), "unknown-bib");
  assert.equal(classifySplitWarning(999, "9", field), "unknown-bib");
});

test("classifySplitWarning flags a runner already in the finish at a mid-course split", () => {
  assert.equal(classifySplitWarning(103, "1", field), "already-finished");
  // 104 doběhl, ale startér ho neoznačil – v cíli má přednost před „neodstartoval“.
  assert.equal(classifySplitWarning(104, "3", field), "already-finished");
  // Na cíli je existující zápis duplicita, ne varování „už je v cíli“.
  assert.equal(classifySplitWarning(103, "9", field), null);
});

test("classifySplitWarning flags a roster bib without a start mark, including DNS", () => {
  assert.equal(classifySplitWarning(104, "1", { ...field, finished: new Set() }), "not-started");
  assert.equal(classifySplitWarning(104, "3", { ...field, finished: new Set() }), "not-started");
});

test("classifySplitWarning is silent for a normal punch", () => {
  assert.equal(classifySplitWarning(101, "1", field), null);
  assert.equal(classifySplitWarning(101, "0", field), null);
  assert.equal(classifySplitWarning(102, "9", field), null);
});

test("primarySplitWarning reads journal notes in priority order", () => {
  assert.equal(primarySplitWarning(null), null);
  assert.equal(primarySplitWarning("existing=12"), null);
  assert.equal(primarySplitWarning("unknown-bib;existing=12"), "unknown-bib");
  assert.equal(primarySplitWarning("not-started;existing=40"), "not-started");
  assert.equal(primarySplitWarning("already-finished"), "already-finished");
  assert.equal(primarySplitWarning("unknown-bib;already-finished;not-started"), "unknown-bib");
  assert.equal(primarySplitWarning("already-finished;not-started"), "already-finished");
});

test("webSplitNote composes the journal note after the planned start", () => {
  assert.equal(
    webSplitNote({
      knownBib: true,
      hadStart: true,
      alreadyFinished: false,
      station: "1",
    }),
    null,
  );
  assert.equal(
    webSplitNote({
      knownBib: false,
      hadStart: false,
      alreadyFinished: false,
      station: "1",
    }),
    "unknown-bib",
  );
  assert.equal(
    webSplitNote({
      knownBib: true,
      hadStart: false,
      alreadyFinished: false,
      station: "1",
    }),
    "not-started",
  );
  assert.equal(
    webSplitNote({
      knownBib: true,
      hadStart: true,
      alreadyFinished: true,
      station: "1",
    }),
    "already-finished",
  );
  assert.equal(
    webSplitNote({
      knownBib: true,
      hadStart: true,
      alreadyFinished: true,
      station: "9",
      existingTime: 1840,
    }),
    "existing=1840",
  );
  assert.equal(
    webSplitNote({
      knownBib: false,
      hadStart: false,
      alreadyFinished: false,
      station: "1",
      existingTime: 12,
    }),
    "unknown-bib;existing=12",
  );
});

test("splitWarningStateKey maps to i18n state keys", () => {
  assert.equal(splitWarningStateKey("unknown-bib"), "unknownBib");
  assert.equal(splitWarningStateKey("not-started"), "notStarted");
  assert.equal(splitWarningStateKey("already-finished"), "alreadyFinished");
});

test("recordSplitWarning: deleted record shows no warning even with a journal note", () => {
  const base = { bib: 312, split: "2", note: "not-started" };
  assert.equal(recordSplitWarning({ ...base, state: "applied" }, field), "not-started");
  assert.equal(recordSplitWarning({ ...base, state: "deleted" }, field), null);
  assert.equal(
    recordSplitWarning({ bib: 104, split: "2", state: "deleted" }, field),
    null,
    "smazaný zápis nemá ani odvozené varování",
  );
});

test("recordSplitWarning: pending uses the field, applied only the journal note", () => {
  assert.equal(
    recordSplitWarning({ bib: 104, split: "2", state: "pending" }, field),
    "already-finished",
  );
  assert.equal(recordSplitWarning({ bib: 104, split: "2", state: "applied" }, field), null);
  assert.equal(recordSplitWarning({ bib: null, split: "2", state: "draft" }, field), null);
});

test("recordSplitWarning: a duplicate keeps the 'duplicate' label even for an unknown bib", () => {
  for (const note of ["unknown-bib;existing=3267", "not-started;existing=40", "existing=7"]) {
    assert.equal(
      recordSplitWarning({ bib: 84, split: "preFin", state: "duplicate", note }, field),
      null,
      note,
    );
  }
  assert.equal(
    recordSplitWarning(
      { bib: 999, split: "preFin", state: "pending", note: undefined, dupHint: true },
      field,
    ),
    null,
    "čekající duplicita nemá být „neznámé číslo“",
  );
  assert.equal(
    recordSplitWarning({ bib: 999, split: "preFin", state: "pending" }, field),
    "unknown-bib",
  );
});

test("isUnknownBib needs a loaded start list", () => {
  assert.equal(isUnknownBib(999, field), true);
  assert.equal(isUnknownBib(101, field), false);
  assert.equal(
    isUnknownBib(101, { roster: new Set(), started: new Set(), finished: new Set() }),
    false,
    "prázdná (nenačtená) startovka nic „neznámým“ neoznačí",
  );
});
