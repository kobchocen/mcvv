import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isRaceDay, liveWritesLocked, pragueDateKey } from "./race-day-core";

// Datum závodu jako @db.Date (UTC půlnoc).
const RACE = new Date("2026-12-06T00:00:00.000Z");

describe("race-day-core (A1/A2)", () => {
  it("den závodu podle pražského kalendáře, i kolem půlnoci", () => {
    // 5. 12. 23:30 UTC = 6. 12. 0:30 Praha → už den závodu.
    assert.equal(isRaceDay(RACE, new Date("2026-12-05T23:30:00Z")), true);
    // 5. 12. 22:59 UTC = 5. 12. 23:59 Praha → ještě ne.
    assert.equal(isRaceDay(RACE, new Date("2026-12-05T22:59:00Z")), false);
    // 6. 12. 22:59 UTC = 6. 12. 23:59 Praha → pořád den závodu; o minutu později ne.
    assert.equal(isRaceDay(RACE, new Date("2026-12-06T22:59:00Z")), true);
    assert.equal(isRaceDay(RACE, new Date("2026-12-06T23:00:00Z")), false);
    assert.equal(pragueDateKey(new Date("2026-12-05T23:30:00Z")), "2026-12-06");
  });

  it("bez data závodu nikdy", () => {
    assert.equal(isRaceDay(null, new Date("2026-12-06T10:00:00Z")), false);
    assert.equal(isRaceDay(new Date("nesmysl"), new Date()), false);
  });

  it("zámek terénních zápisů: zamčeno mimo den závodu, ne v den závodu ani v testu", () => {
    const before = new Date("2026-11-29T10:00:00Z");
    assert.equal(liveWritesLocked({ raceDate: RACE, now: before }), true);
    assert.equal(liveWritesLocked({ testRunId: null, raceDate: RACE, now: before }), true);
    assert.equal(liveWritesLocked({ testRunId: 3, raceDate: RACE, now: before }), false);
    assert.equal(
      liveWritesLocked({ raceDate: RACE, now: new Date("2026-12-06T09:00:00Z") }),
      false,
    );
    assert.equal(liveWritesLocked({ raceDate: null, now: before }), true);
  });
});
