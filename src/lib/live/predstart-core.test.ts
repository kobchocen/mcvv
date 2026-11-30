import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  predstartQueues,
  PREDSTART_QUEUE_SIZE,
  tileCountdownMs,
  type PredstartSnapshot,
} from "./predstart-core";
import { QUEUE_SIZE } from "./starter-core";

const ZERO = Date.UTC(2026, 11, 6, 9, 15, 0); // 10:15 Praha
const snap = (over: Partial<PredstartSnapshot> = {}): PredstartSnapshot => ({
  year: 2026,
  test: false,
  zero: ZERO,
  intervalS: 15,
  secondStartFrom: 601,
  organizerShiftSeconds: 0,
  redPhaseS: 5,
  corridors: [
    {
      corridor: 1,
      runners: [1, 2, 3, 4, 5, 6].map((bib) => ({ bib, name: `Běžec ${bib}` })),
      marked: [],
    },
    {
      corridor: 2,
      runners: [601, 602, 604].map((bib) => ({ bib, name: `Běžkyně ${bib}` })),
      marked: [],
    },
  ],
  ...over,
});

describe("Předstart (#376) – fronty koridorů", () => {
  it("stejný počet dlaždic jako fronta startéra", () => {
    assert.equal(PREDSTART_QUEUE_SIZE, QUEUE_SIZE);
  });

  it("před nulou: 4 nejbližší v každém koridoru, druhý koridor od 601", () => {
    const [c1, c2] = predstartQueues(snap(), ZERO - 60_000);
    assert.deepEqual(
      c1.queue.map((r) => r.bib),
      [1, 2, 3, 4],
    );
    assert.equal(c1.toStart, 6);
    assert.deepEqual(c1.range, { first: 1, last: 600 });
    assert.deepEqual(
      c2.queue.map((r) => r.bib),
      [601, 602, 604],
    );
    assert.deepEqual(c2.range, { first: 601, last: null });
    // 1 i 601 startují v nule, 604 o 3 intervaly později (prázdné 603 se přeskočí)
    assert.equal(c2.queue[2].plannedMs - c2.queue[0].plannedMs, 45_000);
  });

  it("neoznačený po startu zůstane červený 5 s na nule, pak zmizí", () => {
    const red = predstartQueues(snap(), ZERO + 2000)[0];
    assert.equal(red.queue[0].bib, 1);
    assert.equal(red.queue[0].zone, "red");
    assert.equal(tileCountdownMs(red.queue[0].plannedMs, ZERO + 2000), 0);
    const gone = predstartQueues(snap(), ZERO + 6000)[0];
    assert.equal(gone.queue[0].bib, 2);
  });

  it("označený (odstartovaný) zmizí hned v okamžiku startu", () => {
    const s = snap();
    s.corridors[0].marked = [1];
    const before = predstartQueues(s, ZERO - 1000)[0];
    assert.equal(before.queue[0].bib, 1);
    const after = predstartQueues(s, ZERO + 100)[0];
    assert.deepEqual(
      after.queue.map((r) => r.bib),
      [2, 3, 4, 5],
    );
  });

  it("prázdný koridor = prázdná fronta", () => {
    const s = snap();
    s.corridors[1].runners = [];
    const c2 = predstartQueues(s, ZERO)[1];
    assert.equal(c2.queue.length, 0);
    assert.equal(c2.toStart, 0);
  });
});
