import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { testRunCountView } from "./run-counts";

describe("testRunCountView", () => {
  it("prefers the saved report after cleanup zeroes the relations", () => {
    const report = JSON.stringify({
      roster: 40,
      started: 12,
      finished: 10,
      issues: [],
      ok: false,
      onsite: 3,
      splits: 20,
      punches: 10,
      finishBibs: 10,
      generatedAt: "2026-11-29T14:00:00.000Z",
    });
    const view = testRunCountView({ report, _count: { starts: 0, onsites: 0 } });
    assert.deepEqual(view, {
      starts: 40,
      onsites: 3,
      started: 12,
      finished: 10,
      fromReport: true,
    });
  });

  it("falls back to live relation counts when no report exists", () => {
    const view = testRunCountView({ report: null, _count: { starts: 40, onsites: 2 } });
    assert.equal(view.fromReport, false);
    assert.equal(view.starts, 40);
    assert.equal(view.onsites, 2);
  });
});
