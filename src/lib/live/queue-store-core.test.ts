import assert from "node:assert/strict";
import { test } from "node:test";

import { TEST_SHADOW_YEAR } from "@/lib/testmode/config-core";

import {
  finishTestStorageFamilies,
  livePendingKey,
  liveSnapKey,
  queueKey,
  splitsTestStorageFamilies,
  staleTestStorageKeys,
  startScreenTestStorageFamilies,
  testRunSessionTag,
  withSessionTag,
} from "./queue-store-core";

const USER = 7;
const TAG = "42";
const OFFICIAL = 2026;

test("testRunSessionTag is the test run id as a string, or null outside a test", () => {
  assert.equal(testRunSessionTag(42), "42");
  assert.equal(testRunSessionTag(0), "0");
  assert.equal(testRunSessionTag(undefined), null);
  assert.equal(testRunSessionTag(null), null);
});

test("queueKey stays backward compatible without a session tag", () => {
  assert.equal(queueKey(OFFICIAL, USER), "queue:2026:7");
  assert.equal(queueKey(TEST_SHADOW_YEAR, USER), "queue:9026:7");
  assert.equal(queueKey(TEST_SHADOW_YEAR, USER, null), "queue:9026:7");
});

test("queueKey appends the session tag only in test mode", () => {
  assert.equal(queueKey(TEST_SHADOW_YEAR, USER, TAG), "queue:9026:7:42");
  assert.equal(withSessionTag("queue:9026:7", TAG), "queue:9026:7:42");
  assert.equal(withSessionTag("queue:2026:7", null), "queue:2026:7");
});

test("prestarter and starter keys include the year and an optional session tag", () => {
  assert.equal(livePendingKey("prestarter", OFFICIAL, USER), "prestarter:pending:2026:7");
  assert.equal(livePendingKey("starter", TEST_SHADOW_YEAR, USER, TAG), "starter:pending:9026:7:42");
  assert.equal(liveSnapKey("prestarter", OFFICIAL, 1), "prestarter:snap:2026:1");
  assert.equal(liveSnapKey("starter", TEST_SHADOW_YEAR, 2, TAG), "starter:snap:9026:2:42");
});

const EXISTING = [
  // current test run
  "queue:9026:7:42",
  "finish:watch:9026:7:42",
  "finish:bibs:9026:7:42",
  "prestarter:pending:9026:7:42",
  "prestarter:snap:9026:1:42",
  "prestarter:snap:9026:2:42",
  "starter:pending:9026:7:42",
  "starter:snap:9026:1:42",
  // legacy 9026 keys without a session tag
  "queue:9026:7",
  "finish:watch:9026:7",
  "finish:bibs:9026:7",
  "prestarter:pending:9026:7",
  "prestarter:snap:9026:1",
  "starter:pending:9026:7",
  "starter:snap:9026:2",
  // older test run
  "queue:9026:7:17",
  "finish:watch:9026:7:17",
  "prestarter:pending:9026:7:17",
  "starter:snap:9026:1:17",
  // yearless legacy keys (before the year was part of the key)
  "prestarter:pending:7",
  "prestarter:snap:1",
  "prestarter:snap:2",
  "starter:pending:7",
  "starter:snap:1",
  "starter:snap:2",
  // other user / other screen — must stay
  "queue:9026:70",
  "queue:9026:70:17",
  "queue:9026:7extra",
  "finish:watch:9026:8",
  "prestarter:pending:9026:8",
  "prestarter:pending:8",
  // official year — must never be selected
  "queue:2026:7",
  "queue:2026:7:99",
  "finish:watch:2026:7",
  "finish:bibs:2026:7",
  "finish:watch:2026:7:99",
  "prestarter:pending:2026:7",
  "prestarter:pending:2026:7:99",
  "prestarter:snap:2026:1",
  "starter:pending:2026:7",
  "starter:snap:2026:1",
  // unrelated
  "clockOffset",
  "prestarter:clock",
  "starter:clock",
  "station",
];

test("staleTestStorageKeys selects legacy 9026 keys and older test runs, not the current tag", () => {
  const stale = staleTestStorageKeys({
    existingKeys: EXISTING,
    year: TEST_SHADOW_YEAR,
    sessionTag: TAG,
    families: splitsTestStorageFamilies(USER),
  });
  assert.deepEqual(stale.sort(), ["queue:9026:7", "queue:9026:7:17"].sort());
});

test("staleTestStorageKeys for finish covers both stations including legacy 9026 keys", () => {
  const stale = staleTestStorageKeys({
    existingKeys: EXISTING,
    year: TEST_SHADOW_YEAR,
    sessionTag: TAG,
    families: finishTestStorageFamilies(USER),
  });
  assert.deepEqual(
    stale.sort(),
    ["finish:bibs:9026:7", "finish:watch:9026:7", "finish:watch:9026:7:17"].sort(),
  );
});

test("staleTestStorageKeys for prestarter also drops yearless legacy keys", () => {
  const stale = staleTestStorageKeys({
    existingKeys: EXISTING,
    year: TEST_SHADOW_YEAR,
    sessionTag: TAG,
    families: startScreenTestStorageFamilies("prestarter", USER),
  });
  assert.deepEqual(
    stale.sort(),
    [
      "prestarter:pending:7",
      "prestarter:pending:9026:7",
      "prestarter:pending:9026:7:17",
      "prestarter:snap:1",
      "prestarter:snap:2",
      "prestarter:snap:9026:1",
    ].sort(),
  );
});

test("staleTestStorageKeys for starter also drops yearless legacy keys", () => {
  const stale = staleTestStorageKeys({
    existingKeys: EXISTING,
    year: TEST_SHADOW_YEAR,
    sessionTag: TAG,
    families: startScreenTestStorageFamilies("starter", USER),
  });
  assert.deepEqual(
    stale.sort(),
    [
      "starter:pending:7",
      "starter:pending:9026:7",
      "starter:snap:1",
      "starter:snap:2",
      "starter:snap:9026:1:17",
      "starter:snap:9026:2",
    ].sort(),
  );
});

test("staleTestStorageKeys never selects official year 2026 keys", () => {
  const families = [
    ...splitsTestStorageFamilies(USER),
    ...finishTestStorageFamilies(USER),
    ...startScreenTestStorageFamilies("prestarter", USER),
    ...startScreenTestStorageFamilies("starter", USER),
  ];
  const stale = staleTestStorageKeys({
    existingKeys: EXISTING,
    year: TEST_SHADOW_YEAR,
    sessionTag: TAG,
    families,
  });
  assert.equal(
    stale.some((key) => key.includes(":2026:")),
    false,
    "official 2026 keys must not be selected",
  );
  assert.equal(stale.includes("queue:2026:7"), false);
  assert.equal(stale.includes("queue:2026:7:99"), false);
  assert.equal(stale.includes("finish:watch:2026:7"), false);
  assert.equal(stale.includes("prestarter:pending:2026:7"), false);
  assert.equal(stale.includes("starter:pending:2026:7"), false);
  assert.equal(stale.includes("clockOffset"), false);
  assert.equal(stale.includes("queue:9026:70"), false);
  assert.equal(stale.includes("queue:9026:7extra"), false);
});

test("staleTestStorageKeys is a no-op for the official year, even with a session tag", () => {
  const stale = staleTestStorageKeys({
    existingKeys: EXISTING,
    year: OFFICIAL,
    sessionTag: TAG,
    families: [
      ...splitsTestStorageFamilies(USER),
      ...finishTestStorageFamilies(USER),
      ...startScreenTestStorageFamilies("prestarter", USER),
      ...startScreenTestStorageFamilies("starter", USER),
    ],
  });
  assert.deepEqual(stale, []);
});

test("staleTestStorageKeys is a no-op without a session tag", () => {
  const stale = staleTestStorageKeys({
    existingKeys: EXISTING,
    year: TEST_SHADOW_YEAR,
    sessionTag: null,
    families: splitsTestStorageFamilies(USER),
  });
  assert.deepEqual(stale, []);
});

test("staleTestStorageKeys does not treat a longer user id as the same key", () => {
  const stale = staleTestStorageKeys({
    existingKeys: ["queue:9026:7", "queue:9026:70", "queue:9026:7:17", "queue:9026:70:17"],
    year: TEST_SHADOW_YEAR,
    sessionTag: TAG,
    families: splitsTestStorageFamilies(USER),
  });
  assert.deepEqual(stale.sort(), ["queue:9026:7", "queue:9026:7:17"].sort());
});
