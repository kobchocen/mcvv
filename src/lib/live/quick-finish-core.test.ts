import assert from "node:assert/strict";
import { test } from "node:test";

import {
  normalizeClockInput,
  parseQuickBib,
  quickClockToRaceTime,
  type QuickClockPlan,
} from "./quick-finish-core";

// Nula ročníku 10:15 (SEČ), nula pořadatelů 7:45 (posun −9 000 s), interval 15 s, 2. start od 601.
const plan: QuickClockPlan = {
  zero: new Date("2026-12-06T09:15:00.000Z"),
  intervalS: 15,
  secondStartFrom: 601,
  organizerShiftSeconds: -9000,
};

test("normalizeClockInput accepts h:mm:ss, h:mm, dots and tenths", () => {
  assert.equal(normalizeClockInput("10:42:17"), "10:42:17");
  assert.equal(normalizeClockInput(" 8:05:09 "), "8:05:09");
  assert.equal(normalizeClockInput("08:05:09"), "8:05:09");
  assert.equal(normalizeClockInput("10:42"), "10:42:00");
  assert.equal(normalizeClockInput("10.42.17"), "10:42:17");
  assert.equal(normalizeClockInput("10.42"), "10:42:00");
  assert.equal(normalizeClockInput("10:42:17.3"), "10:42:17");
  assert.equal(normalizeClockInput("10:42:17,3"), "10:42:17");
  assert.equal(normalizeClockInput("10.42.17.3"), "10:42:17");
  assert.equal(normalizeClockInput("10:42.5"), null);
  assert.equal(normalizeClockInput("1042"), null);
  assert.equal(normalizeClockInput("10:4"), null);
  assert.equal(normalizeClockInput("abc"), null);
  assert.equal(normalizeClockInput(""), null);
  assert.equal(normalizeClockInput(null), null);
});

test("parseQuickBib accepts 1–999 digits only", () => {
  assert.equal(parseQuickBib("7"), 7);
  assert.equal(parseQuickBib(" 123 "), 123);
  assert.equal(parseQuickBib("0"), null);
  assert.equal(parseQuickBib("1000"), null);
  assert.equal(parseQuickBib("-3"), null);
  assert.equal(parseQuickBib("1a"), null);
  assert.equal(parseQuickBib(""), null);
});

test("quickClockToRaceTime converts the paper clock time using the bib's own start", () => {
  // Číslo 41 (není pořadatel) startuje v 10:15 + 40 · 15 s = 10:25:00.
  assert.equal(quickClockToRaceTime("10:53:06", 41, plan), 1686);
  assert.equal(quickClockToRaceTime("10.53.06", 41, plan), 1686);
  assert.equal(quickClockToRaceTime("10:53:06.9", 41, plan), 1686);
  // Číslo 100: 10:15 + 99 · 15 s = 10:39:45.
  assert.equal(quickClockToRaceTime("11:07:51", 100, plan), 1686);
});

test("quickClockToRaceTime respects the organizers' own zero (bibs 1–40)", () => {
  // Pořadatel číslo 1 startuje v 7:45:00, číslo 3 o 30 s později.
  assert.equal(quickClockToRaceTime("8:12:06", 1, plan), 1626);
  assert.equal(quickClockToRaceTime("8:12:06", 3, plan), 1596);
  assert.equal(quickClockToRaceTime("08:12:06", 1, plan), 1626);
  // Bez posunu pořadatelů by tentýž čas byl před startem (10:15) → neplatný.
  assert.equal(quickClockToRaceTime("8:12:06", 1, { ...plan, organizerShiftSeconds: 0 }), null);
});

test("quickClockToRaceTime rejects before start, over 6 h and nonsense", () => {
  assert.equal(quickClockToRaceTime("7:44:59", 1, plan), null);
  assert.equal(quickClockToRaceTime("23:59:59", 1, plan), null);
  assert.equal(quickClockToRaceTime("25:00:00", 41, plan), null);
  assert.equal(quickClockToRaceTime("10:61:00", 41, plan), null);
  assert.equal(quickClockToRaceTime("nope", 41, plan), null);
});
