import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { deskOwnsSale, resolveDeskMode, type DeskTestRun } from "./desk-mode-core";

const RACE = new Date("2026-12-06T00:00:00.000Z");
const at = (iso: string) => new Date(iso);
const run = (status: string): DeskTestRun => ({
  id: 4,
  status,
  zeroAt: at("2026-11-29T09:00:00Z"),
  endAt: at("2026-11-29T12:00:00Z"),
  cleanupAt: at("2026-11-29T14:00:00Z"),
});

describe("resolveDeskMode (A1)", () => {
  it("den závodu = ostrá Pokladna, i když by běžel test", () => {
    const now = at("2026-12-06T08:00:00Z");
    for (const r of [null, run("running")]) {
      const mode = resolveDeskMode({ now, year: 2026, raceDate: RACE, run: r });
      assert.equal(mode.kind, "live");
      assert.equal(mode.year, 2026);
      assert.equal(mode.writable, true);
    }
  });

  it("mimo den závodu a bez testu zamčeno", () => {
    const mode = resolveDeskMode({
      now: at("2026-11-29T10:00:00Z"),
      year: 2026,
      raceDate: RACE,
      run: null,
    });
    assert.equal(mode.kind, "closed");
    assert.equal(mode.writable, false);
    assert.equal(mode.year, 2026);
  });

  it("běžící test = Pokladna nad stínovým rokem 9026, ceník z ostrého ročníku", () => {
    for (const now of [at("2026-11-29T08:00:00Z"), at("2026-11-29T10:00:00Z")]) {
      const mode = resolveDeskMode({ now, year: 2026, raceDate: RACE, run: run("running") });
      assert.equal(mode.kind, "test");
      assert.equal(mode.year, 9026);
      assert.equal(mode.configYear, 2026);
      assert.equal(mode.writable, true);
    }
  });

  it("po konci testu jen čtení, po likvidaci zase zamčeno", () => {
    const ended = resolveDeskMode({
      now: at("2026-11-29T13:00:00Z"),
      year: 2026,
      raceDate: RACE,
      run: run("running"),
    });
    assert.equal(ended.kind, "test");
    assert.equal(ended.writable, false);
    const endedStatus = resolveDeskMode({
      now: at("2026-11-29T10:00:00Z"),
      year: 2026,
      raceDate: RACE,
      run: run("ended"),
    });
    assert.equal(endedStatus.kind, "test");
    assert.equal(endedStatus.writable, false);
    const cleanup = resolveDeskMode({
      now: at("2026-11-29T14:30:00Z"),
      year: 2026,
      raceDate: RACE,
      run: run("running"),
    });
    assert.equal(cleanup.kind, "closed");
    const cancelled = resolveDeskMode({
      now: at("2026-11-29T10:00:00Z"),
      year: 2026,
      raceDate: RACE,
      run: run("cancelled"),
    });
    assert.equal(cancelled.kind, "closed");
  });

  it("deskOwnsSale: úpravy jen prodejek vlastního režimu", () => {
    const live = resolveDeskMode({
      now: at("2026-12-06T08:00:00Z"),
      year: 2026,
      raceDate: RACE,
      run: null,
    });
    const test = resolveDeskMode({
      now: at("2026-11-29T10:00:00Z"),
      year: 2026,
      raceDate: RACE,
      run: run("running"),
    });
    const closed = resolveDeskMode({
      now: at("2026-11-29T10:00:00Z"),
      year: 2026,
      raceDate: RACE,
      run: null,
    });
    assert.equal(deskOwnsSale(live, 2026), true);
    assert.equal(deskOwnsSale(live, 9026), false);
    assert.equal(deskOwnsSale(test, 9026), true);
    assert.equal(deskOwnsSale(test, 2026), false);
    assert.equal(deskOwnsSale(closed, 2026), false);
  });
});
