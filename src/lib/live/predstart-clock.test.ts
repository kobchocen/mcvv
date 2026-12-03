import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatPredstartClock,
  isPredstartClockCountdown,
  predstartGlyphs,
} from "./predstart-clock";

test("formatPredstartClock is always padded HH:MM:SS in Europe/Prague", () => {
  // 9:15 UTC v prosinci = 10:15 Praha
  assert.equal(formatPredstartClock(Date.UTC(2026, 11, 6, 9, 15, 0)), "10:15:00");
  // 8:00 UTC v prosinci = 9:00 Praha
  assert.equal(formatPredstartClock(Date.UTC(2026, 11, 6, 8, 0, 0)), "09:00:00");
  assert.equal(formatPredstartClock(Date.UTC(2026, 11, 6, 22, 59, 59)), "23:59:59");
  // půlnoc
  assert.equal(formatPredstartClock(Date.UTC(2026, 11, 5, 23, 0, 0)), "00:00:00");
  // letní čas (CEST, UTC+2): 8:00 UTC = 10:00 Praha
  assert.equal(formatPredstartClock(Date.UTC(2026, 6, 6, 8, 0, 0)), "10:00:00");
});

test("formatPredstartClock never changes length or charset across all digits 0-9", () => {
  const seen = new Set<string>();
  const base = Date.UTC(2026, 11, 6, 8, 0, 0); // 09:00:00 Praha
  for (let s = 0; s < 10; s++) {
    for (let t = 0; t < 10; t++) {
      // vteřiny 00-09 a 10, 20, … 50 a minuty 00-09, 10, 20, … plus hodiny 09–19
      const samples = [
        base + s * 1000 + t * 10_000,
        base + s * 1000 + t * 60_000,
        base + s * 3_600_000 + t * 1000,
      ];
      for (const ms of samples) {
        const text = formatPredstartClock(ms);
        assert.equal(text.length, 8);
        assert.match(text, /^\d{2}:\d{2}:\d{2}$/);
        assert.deepEqual(predstartGlyphs(text).length, 8);
        seen.add(text.replaceAll(":", ""));
      }
    }
  }
  const digits = new Set([...seen].join(""));
  assert.deepEqual([...digits].sort(), [..."0123456789"]);
});

test("isPredstartClockCountdown covers short start countdowns only", () => {
  assert.equal(isPredstartClockCountdown("−59:59"), true);
  assert.equal(isPredstartClockCountdown("−4:59"), true);
  assert.equal(isPredstartClockCountdown("+0:03"), true);
  assert.equal(isPredstartClockCountdown("0:00"), true);
  assert.equal(isPredstartClockCountdown("-9:59"), true);
  assert.equal(isPredstartClockCountdown("za 3 h 22 min"), false);
  assert.equal(isPredstartClockCountdown("6. 12."), false);
  assert.equal(isPredstartClockCountdown(""), false);
});
