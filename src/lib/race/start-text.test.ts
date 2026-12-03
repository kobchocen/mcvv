import assert from "node:assert/strict";
import test from "node:test";

import { formatStartClock } from "@/lib/date/race-schedule";
import { onsiteWindow } from "@/lib/slots/defaults";
import { pragueClock } from "@/lib/slots/standard-pay-core";

import {
  fillPlaceholders,
  publicOnsiteUntilDate,
  publicOnsiteUntilS,
  publicStartTextParams,
  ROZPIS_2026_SCHEDULE,
  rozpisStartTextParams,
  startTextParams,
} from "./start-text";

test("start text params follow the edition model", () => {
  assert.deepEqual(startTextParams({ zeroSeconds: 36_900, intervalSeconds: 15 }), {
    startTime: "10:15",
    interval: "15",
    officeOpens: "9:00",
    onsiteUntil: "9:45",
  });
  assert.deepEqual(
    startTextParams(
      { zeroSeconds: 9 * 3600 + 30 * 60, intervalSeconds: 20 },
      { officeOpensS: 8 * 3600 + 30 * 60, onsiteUntilS: 9 * 3600 + 15 * 60 },
    ),
    { startTime: "9:30", interval: "20", officeOpens: "8:30", onsiteUntil: "9:15" },
  );
  assert.equal(startTextParams({ zeroSeconds: 34_230, intervalSeconds: 20 }).startTime, "9:30:30");
});

test("placeholders are filled deeply, unknown keys stay", () => {
  const params = startTextParams({ zeroSeconds: 9 * 3600 + 30 * 60, intervalSeconds: 20 });
  const raw = {
    items: [{ icon: "clock", text: "Intervalový start od {startTime}" }],
    facts: [{ description: "po {interval} s od {startTime}", n: 2 }],
    other: "{year} {missing}",
    flag: true,
  };
  assert.deepEqual(fillPlaceholders(raw, params), {
    items: [{ icon: "clock", text: "Intervalový start od 9:30" }],
    facts: [{ description: "po 20 s od 9:30", n: 2 }],
    other: "{year} {missing}",
    flag: true,
  });
});

test("2026 Rozpis keeps the published timetable even when the onsite slot changes", () => {
  const extended = {
    officeOpensS: 9 * 3600,
    onsiteUntilS: 11 * 3600,
  };
  const shiftedStart = { zeroSeconds: 10 * 3600, intervalSeconds: 20 };
  assert.deepEqual(rozpisStartTextParams(2026, shiftedStart, extended), {
    startTime: "10:15",
    interval: "15",
    officeOpens: "9:00",
    onsiteUntil: "9:45",
  });
});

test("Rozpis from 2027 follows the edition settings", () => {
  assert.deepEqual(
    rozpisStartTextParams(
      2027,
      { zeroSeconds: 10 * 3600 + 15 * 60, intervalSeconds: 15 },
      { officeOpensS: 9 * 3600, onsiteUntilS: 11 * 3600 },
    ),
    { startTime: "10:15", interval: "15", officeOpens: "9:00", onsiteUntil: "11:00" },
  );
});

test("publicOnsiteUntilS locks 2026 at 9:45 and follows the slot from 2027", () => {
  const live = 11 * 3600;
  assert.equal(publicOnsiteUntilS(2026, live), ROZPIS_2026_SCHEDULE.onsiteUntilS);
  assert.equal(formatStartClock(publicOnsiteUntilS(2026, live)), "9:45");
  assert.equal(publicOnsiteUntilS(2027, live), live);
  assert.equal(formatStartClock(publicOnsiteUntilS(2027, live)), "11:00");
});

test("publicStartTextParams: 2026 homepage copy stays 9:45 when the desk slot is 11:00", () => {
  const model = { zeroSeconds: 36_900, intervalSeconds: 15 };
  const extended = { officeOpensS: 9 * 3600, onsiteUntilS: 11 * 3600 };
  const raw =
    "Přihlášky na místě do {onsiteUntil} u Velké Verandy. Vyzvednutí čísla pro online přihlášené.";
  assert.deepEqual(publicStartTextParams(2026, model, extended), {
    startTime: "10:15",
    interval: "15",
    officeOpens: "9:00",
    onsiteUntil: "9:45",
  });
  assert.equal(
    fillPlaceholders(raw, publicStartTextParams(2026, model, extended)),
    "Přihlášky na místě do 9:45 u Velké Verandy. Vyzvednutí čísla pro online přihlášené.",
  );
  assert.equal(publicStartTextParams(2027, model, extended).onsiteUntil, "11:00");
  assert.equal(
    fillPlaceholders(raw, publicStartTextParams(2027, model, extended)),
    "Přihlášky na místě do 11:00 u Velké Verandy. Vyzvednutí čísla pro online přihlášené.",
  );
});

test("ZK/pokladna keeps the live 11:00 onsite window in 2026", () => {
  const raceDate = new Date("2026-12-06T00:00:00.000Z");
  const live = onsiteWindow(raceDate, 9 * 3600, 11 * 3600);
  assert.equal(pragueClock(live.to), "11:00");
  assert.equal(pragueClock(publicOnsiteUntilDate(2026, live.to)), "9:45");
  assert.equal(pragueClock(publicOnsiteUntilDate(2027, live.to)), "11:00");
});
