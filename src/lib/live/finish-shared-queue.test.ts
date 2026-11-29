import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { pairFinish, type FinishBibRow, type FinishPunchRow } from "./finish-core";
import { stationCode } from "./finish-layout";
import { pairingRows, stationOfKey, watchQueue } from "./finish-pairing-view";
import { finishSummary } from "./finish-summary";

const T0 = Date.UTC(2026, 11, 6, 9, 0, 0);
const punch = (key: string, ms: number, deleted = false): FinishPunchRow => ({
  id: ms,
  entryKey: key,
  punchedAt: T0 + ms,
  deleted,
  source: "watch",
});
const bib = (id: number, n: number): FinishBibRow => ({
  id,
  entryKey: `b${id}`,
  bib: n,
  readAt: T0 + id,
  sortKey: id,
  deleted: false,
  source: "bibs",
});
const startOf = () => T0 - 30 * 60_000;

describe("shared stopwatch queue across several Stopky screens", () => {
  it("a second screen sees all taps from the server, numbered globally by time", () => {
    // stanice AAAA klikla 4×, nová stanice BBBB zatím nic
    const pairs = pairFinish(
      [
        punch("AAAA~1", 10_000),
        punch("AAAA~2", 20_000),
        punch("AAAA~3", 30_000),
        punch("AAAA~4", 40_000),
      ],
      [bib(1, 101), bib(2, 102)],
      startOf,
    );
    const rows = pairingRows(pairs);
    const second = watchQueue(rows, [], "BBBB");
    assert.deepEqual(
      second.map((r) => [r.position, r.bib, r.own, r.station]),
      [
        [1, 101, false, "AAAA"],
        [2, 102, false, "AAAA"],
        [3, null, false, "AAAA"],
        [4, null, false, "AAAA"],
      ],
    );
    // první klik nové stanice je pátý, ne „první cíl“
    const after = watchQueue(
      rows,
      [{ id: "BBBB~x", kind: "punch", at: T0 + 50_000, state: "pending" }],
      "BBBB",
    );
    assert.deepEqual(after.at(-1), {
      position: 5,
      at: T0 + 50_000,
      bib: null,
      own: true,
      recordId: "BBBB~x",
      station: "BBBB",
      operator: null,
      pending: true,
      maybeDouble: false,
      runnerName: null,
      time: null,
    });
  });

  it("bibs paired by the Čísla station appear on the stopwatch rows", () => {
    const pairs = pairFinish(
      [punch("AAAA~1", 10_000), punch("BBBB~1", 15_000)],
      [bib(1, 7)],
      startOf,
    );
    let rows = watchQueue(pairingRows(pairs), [], "AAAA");
    assert.deepEqual(
      rows.map((r) => r.bib),
      [7, null],
    );
    const later = pairFinish(
      [punch("AAAA~1", 10_000), punch("BBBB~1", 15_000)],
      [bib(1, 7), bib(2, 8)],
      startOf,
    );
    const names = new Map([
      [7, "Jan Novák"],
      [8, "Eva Malá"],
    ]);
    rows = watchQueue(pairingRows(later, new Map(), names), [], "AAAA");
    assert.deepEqual(
      rows.map((r) => [r.bib, r.runnerName, r.time]),
      [
        [7, "Jan Novák", 30 * 60 + 10],
        [8, "Eva Malá", 30 * 60 + 15],
      ],
    );
  });

  it("own applied taps are matched to local records (deletable), deleted ones disappear", () => {
    const rows = pairingRows(
      pairFinish([punch("AAAA~1", 1000), punch("AAAA~2", 5000)], [], startOf),
    );
    const queue = watchQueue(
      rows,
      [
        { id: "AAAA~1", kind: "punch", at: T0 + 1000, state: "applied" },
        { id: "AAAA~2", kind: "punch", at: T0 + 5000, state: "deleted" },
      ],
      "AAAA",
    );
    assert.deepEqual(
      queue.map((r) => [r.position, r.recordId, r.own]),
      [[1, "AAAA~1", true]],
    );
  });

  it("flags a tap from another station within 1 s as a possible double, never the same station", () => {
    const pairs = pairFinish(
      [
        punch("AAAA~1", 10_000),
        punch("BBBB~1", 10_400), // záloha klikla taky
        punch("AAAA~2", 20_000),
        punch("AAAA~3", 20_300), // dva běžci těsně za sebou, stejná stanice
        punch("old-uuid", 30_000),
        punch("other-uuid", 30_200), // bez kódu stanice nelze poznat
      ],
      [],
      startOf,
    );
    assert.deepEqual(
      pairingRows(pairs).map((r) => r.maybeDouble),
      [false, true, false, false, false, false],
    );
    // stejné jméno obsluhy u starších zápisů bez kódu = stejná stanice
    const ops = new Map([
      ["old-uuid", "Eva"],
      ["other-uuid", "Petr"],
    ]);
    assert.equal(pairingRows(pairs, ops)[5]!.maybeDouble, true);
  });

  it("station codes: 4 readable characters inside the record id", () => {
    assert.match(
      stationCode(() => 0.5),
      /^[A-Z2-9]{4}$/,
    );
    assert.doesNotMatch(
      stationCode(() => 0.99),
      /[01OI]/,
    );
    assert.equal(stationOfKey("K7QZ~3f0c-uuid"), "K7QZ");
    assert.equal(stationOfKey("3f0c1d2e-uuid"), null);
    assert.equal(stationOfKey(null), null);
  });
});

describe("finish summary tiles", () => {
  it("uses the course overview numbers and the pairing queue", () => {
    const pairs = pairFinish(
      [punch("AAAA~1", 1000), punch("AAAA~2", 2000), punch("AAAA~3", 3000)],
      [bib(1, 5)],
      startOf,
    );
    assert.deepEqual(
      finishSummary({ roster: 100, started: 60, finished: 20 }, pairingRows(pairs)),
      {
        finished: 20,
        unpairedPunches: 2,
        onCourse: 40,
        atStart: 40,
      },
    );
    assert.deepEqual(finishSummary({ roster: 3, started: 1, finished: 2 }, []), {
      finished: 2,
      unpairedPunches: 0,
      onCourse: 0,
      atStart: 2,
    });
  });

  it("the queue API reads the race context (test 9026 during a test, live otherwise)", () => {
    const route = readFileSync(
      new URL("../../app/api/live/finish/route.ts", import.meta.url),
      "utf8",
    );
    const get = route.slice(route.indexOf("export async function GET"));
    assert.match(get, /getLiveRaceContext\(\)/);
    assert.match(get, /enterLiveTestContext\(ctx\)/);
    assert.match(get, /loadFinishState\(ctx\)/);
    assert.match(get, /loadRoster\(ctx\.year\)/);
    assert.match(get, /courseOverview\(/);
    assert.match(get, /finishStationAccess\(/);
    assert.match(get, /runnerName/);
    assert.match(get, /pairingRows\(state\.pairs, operators, names\)/);
  });

  it("both station screens show the summary and the stopwatch shows the shared queue", () => {
    const client = readFileSync(
      new URL("../../components/organisms/mcvv-finish-client.tsx", import.meta.url),
      "utf8",
    );
    assert.match(client, /\{summaryTiles\}/);
    assert.match(client, /data-testid="finish-summary"/);
    assert.match(client, /data-testid="finish-summary-clicks"/);
    assert.match(client, /data-testid="finish-summary-clock"/);
    assert.doesNotMatch(client, /McvvThermalPrintButton/);
    assert.doesNotMatch(client, /role="radiogroup"/);
    assert.match(client, /<WatchQueueList/);
    assert.match(client, /watchQueue\(pairing \?\? \[\], queues\.watch\.records, station\)/);
    assert.match(client, /row\.runnerName/);
    assert.match(client, /row\.time/);
  });
});
