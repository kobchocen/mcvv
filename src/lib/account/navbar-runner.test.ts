import assert from "node:assert/strict";
import { test } from "node:test";

import { summarizeNavbarRunner } from "./navbar-runner";

test("empty results yield no PB or last start, but keep a current-year bib", () => {
  const summary = summarizeNavbarRunner("19830001", [], {
    year: 2026,
    bib: 42,
    startTime: "10:15:00",
  });
  assert.deepEqual(summary, {
    runnerId: "19830001",
    pb: null,
    startsCount: 0,
    lastStart: null,
    currentYearStart: { year: 2026, bib: 42, startTime: "10:15:00" },
  });
});

test("PB is the best positive time across all years and last start is the newest year", () => {
  const summary = summarizeNavbarRunner(
    "19830001",
    [
      { year: 2024, time: 1300 },
      { year: 2025, time: 1210 },
      { year: 2023, time: 1180 },
    ],
    null,
  );
  assert.equal(summary.pb, 1180);
  assert.equal(summary.startsCount, 3);
  assert.deepEqual(summary.lastStart, { year: 2025, time: 1210 });
  assert.equal(summary.currentYearStart, null);
});

test("a time of 0 counts as a start but is not used as a personal best", () => {
  const summary = summarizeNavbarRunner(
    "19830001",
    [
      { year: 2024, time: 0 },
      { year: 2025, time: 1250 },
    ],
    { year: 2026, bib: 7, startTime: "10:16:30" },
  );
  assert.equal(summary.pb, 1250);
  assert.equal(summary.startsCount, 2);
  assert.deepEqual(summary.lastStart, { year: 2025, time: 1250 });
});
