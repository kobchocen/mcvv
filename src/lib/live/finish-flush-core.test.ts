import assert from "node:assert/strict";
import { test } from "node:test";

import { decideFinishFlushFailure } from "./finish-flush-core";

test("422 test_ended zastaví auto-retry a nenechá frontu jako offline", () => {
  assert.deepEqual(decideFinishFlushFailure(422, { error: "test_ended" }), {
    action: "pause",
    problem: "test_ended",
  });
});

test("ostatní 422 (race_day_only, invalid) dávku odmítnou", () => {
  assert.deepEqual(decideFinishFlushFailure(422, { error: "race_day_only" }), {
    action: "reject",
    note: "race_day_only",
  });
  assert.deepEqual(decideFinishFlushFailure(422, { error: "invalid", issues: 1 }), {
    action: "reject",
    note: "race_day_only",
  });
  assert.deepEqual(decideFinishFlushFailure(422, null), {
    action: "reject",
    note: "race_day_only",
  });
});

test("401/403 ukáže problém, 5xx a 429 nejsou online", () => {
  assert.deepEqual(decideFinishFlushFailure(401, { error: "unauthorized" }), {
    action: "retry",
    problem: "login",
    online: true,
  });
  assert.deepEqual(decideFinishFlushFailure(403, { error: "forbidden" }), {
    action: "retry",
    problem: "forbidden",
    online: true,
  });
  assert.deepEqual(decideFinishFlushFailure(429, { error: "rate-limited" }), {
    action: "retry",
    problem: null,
    online: false,
  });
  assert.deepEqual(decideFinishFlushFailure(500, { error: "server" }), {
    action: "retry",
    problem: null,
    online: false,
  });
});
