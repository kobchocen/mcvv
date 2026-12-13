import assert from "node:assert/strict";
import { test } from "node:test";

import { navbarStartWindowOpen } from "./navbar-start-window";

// Ročník 2026: závod v neděli 6. 12. 2026 (mcvv_info.datum = UTC půlnoc).
const RACE = new Date("2026-12-06T00:00:00.000Z");

function open(nowIso: string, startlistPublished = true, raceDate: Date | null = RACE) {
  return navbarStartWindowOpen({ startlistPublished, raceDate, now: new Date(nowIso) });
}

test("před zveřejněním startovky se karta START nezobrazí", () => {
  assert.equal(open("2026-11-20T12:00:00+01:00", false), false);
  assert.equal(open("2026-12-06T09:00:00+01:00", false), false);
});

test("mezi zveřejněním startovky a závodem se karta START zobrazí", () => {
  assert.equal(open("2026-12-01T08:00:00+01:00"), true);
  assert.equal(open("2026-12-05T23:59:59+01:00"), true);
});

test("v den závodu se karta START zobrazí až do 23:59:59 Praha", () => {
  assert.equal(open("2026-12-06T00:00:00+01:00"), true);
  assert.equal(open("2026-12-06T10:15:00+01:00"), true);
  assert.equal(open("2026-12-06T23:59:59+01:00"), true);
  // 22:59:59 UTC = 23:59:59 Praha
  assert.equal(open("2026-12-06T22:59:59Z"), true);
});

test("den po závodu a později se karta START nezobrazí", () => {
  // 23:00:00 UTC 6. 12. = 00:00:00 Praha 7. 12.
  assert.equal(open("2026-12-06T23:00:00Z"), false);
  assert.equal(open("2026-12-07T00:00:00+01:00"), false);
  assert.equal(open("2026-12-13T08:12:00+01:00"), false);
});

test("bez data závodu se karta START nezobrazí", () => {
  assert.equal(open("2026-12-01T08:00:00+01:00", true, null), false);
});
