import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { pairFinish, type FinishBibRow, type FinishPunchRow } from "./finish-core";
import {
  bibMoves,
  compactPairing,
  newestFirst,
  overlayBibEdits,
  pairingAlert,
  PAIRING_ALERT_CLASSES,
  pairingRows,
  pairingSlotFilled,
  pendingBibsOf,
  projectPairing,
  rowDeleteAction,
  type PairingRow,
  type PendingBibEntry,
} from "./finish-pairing-view";

const T0 = Date.UTC(2026, 11, 6, 9, 0, 0);
const punch = (id: number, s: number, deleted = false): FinishPunchRow => ({
  id,
  entryKey: `p${id}`,
  punchedAt: T0 + s * 1000,
  deleted,
  source: "cil",
});
const bib = (id: number, n: number | null, sortKey: number, deleted = false): FinishBibRow => ({
  id,
  entryKey: `b${id}`,
  bib: n,
  readAt: T0 + sortKey * 1000,
  sortKey,
  deleted,
  source: "cil",
});
const startOf = () => T0 - 30 * 60_000;

describe("finish pairing queue on the Čísla station", () => {
  it("uses the existing order pairing: next bib goes to the first punch without a bib", () => {
    const pairs = pairFinish(
      [punch(1, 10), punch(2, 20), punch(3, 30), punch(4, 5, true)],
      [bib(1, 101, 1), bib(2, 102, 2)],
      startOf,
    );
    const view = projectPairing(pairingRows(pairs), []);
    assert.deepEqual(
      view.rows.map((r) => [r.position, r.bib, r.next]),
      [
        [1, 101, false],
        [2, 102, false],
        [3, null, true],
      ],
    );
    assert.equal(view.nextPosition, 3);
    assert.equal(view.waitingForPunch, false);
    assert.equal(view.unpairedPunches, 1);
    // smazaný klik se nepočítá (stejně jako v párování)
    assert.equal(view.rows[2]!.punchedAt, T0 + 30_000);
  });

  it("projects bibs not yet sent from this device onto the following punches", () => {
    const rows: PairingRow[] = [
      { position: 1, punchedAt: T0, bib: 7, issues: [] },
      { position: 2, punchedAt: T0 + 1000, bib: null, issues: [] },
      { position: 3, punchedAt: T0 + 2000, bib: null, issues: [] },
      { position: 4, punchedAt: T0 + 3000, bib: null, issues: [] },
    ];
    const view = projectPairing(rows, [
      { id: "p8", bib: 8 },
      { id: "p9", bib: 9 },
    ]);
    assert.deepEqual(
      view.rows.map((r) => [r.position, r.bib, r.pendingBib, r.next]),
      [
        [1, 7, null, false],
        [2, null, 8, false],
        [3, null, 9, false],
        [4, null, null, true],
      ],
    );
    assert.equal(view.unpairedPunches, 1);
  });

  it("waits for the watch station when there are more bibs than punches", () => {
    const pairs = pairFinish([punch(1, 10)], [bib(1, 5, 1), bib(2, 6, 2)], startOf);
    const view = projectPairing(pairingRows(pairs), [{ id: "p7", bib: 7 }]);
    assert.equal(view.nextPosition, 4);
    assert.equal(view.waitingForPunch, true);
    assert.deepEqual(
      view.rows.map((r) => [r.position, r.punchedAt === null, r.bib, r.pendingBib]),
      [
        [1, false, 5, null],
        [2, true, 6, null],
        [3, true, null, 7],
      ],
    );
    assert.ok(!view.rows.some((r) => r.next));
  });

  it("an empty queue waits for the first punch", () => {
    const view = projectPairing([], []);
    assert.equal(view.nextPosition, 1);
    assert.equal(view.waitingForPunch, true);
    assert.deepEqual(view.rows, []);
  });

  it("keeps only real problems as issues (missing bib/punch is shown by the layout)", () => {
    const pairs = pairFinish([punch(1, 10), punch(2, 20)], [bib(1, 5, 1), bib(2, 5, 2)], startOf);
    const rows = pairingRows(pairs);
    assert.deepEqual(rows[1]!.issues.includes("duplicate-bib"), true);
    assert.ok(rows.every((r) => !r.issues.includes("missing-bib")));
  });

  it("pending bibs come from this device's queue in reading order", () => {
    assert.deepEqual(
      pendingBibsOf([
        { id: "c", kind: "bib", at: 3, bib: 3, state: "pending" },
        { id: "a", kind: "bib", at: 1, bib: 1, state: "pending" },
        { id: "b", kind: "bib", at: 2, bib: 2, state: "applied" },
        { id: "d", kind: "punch", at: 0, state: "pending" },
        { id: "e", kind: "bib", at: 4, bib: 4, state: "deleted" },
        { id: "f", kind: "bib", at: 2.5, bib: null, state: "pending" },
      ]),
      [
        { id: "a", bib: 1 },
        { id: "f", bib: null },
        { id: "c", bib: 3 },
      ],
    );
  });

  it("compact phone view shows the row before, the next one and two after", () => {
    const rows: PairingRow[] = Array.from({ length: 8 }, (_, i) => ({
      position: i + 1,
      punchedAt: T0 + i * 1000,
      bib: i < 4 ? 100 + i : null,
      issues: [],
    }));
    const view = projectPairing(rows, []);
    assert.deepEqual(
      compactPairing(view).map((r) => r.position),
      [4, 5, 6, 7],
    );
    assert.equal(compactPairing(view).find((r) => r.next)?.position, 5);
  });

  it("a blank bib occupies a slot so the next number keeps its time", () => {
    const pairs = pairFinish(
      [punch(1, 10), punch(2, 20), punch(3, 30)],
      [bib(1, 101, 1), bib(2, null, 2), bib(3, 103, 3)],
      startOf,
    );
    const rows = pairingRows(pairs);
    assert.equal(pairingSlotFilled(rows[1]!), true);
    assert.equal(rows[1]!.bib, null);
    assert.ok(rows[1]!.bibKey);
    const view = projectPairing(rows, []);
    assert.deepEqual(
      view.rows.map((r) => [r.position, r.bib, r.bibKey ? true : false, r.next]),
      [
        [1, 101, true, false],
        [2, null, true, false],
        [3, 103, true, false],
      ],
    );
    assert.equal(view.nextPosition, 4);
    assert.equal(view.waitingForPunch, true);
  });

  it("overlayBibEdits changes only the edited bib and leaves order intact", () => {
    const rows: PairingRow[] = [
      { position: 1, punchedAt: T0, bib: 101, bibKey: "b1", issues: [] },
      { position: 2, punchedAt: T0 + 1000, bib: 102, bibKey: "b2", issues: [] },
      { position: 3, punchedAt: T0 + 2000, bib: 103, bibKey: "b3", issues: [] },
    ];
    const updated = overlayBibEdits(rows, new Map([["b2", 199]]));
    assert.deepEqual(
      updated.map((r) => [r.position, r.punchedAt, r.bib, r.bibKey]),
      [
        [1, T0, 101, "b1"],
        [2, T0 + 1000, 199, "b2"],
        [3, T0 + 2000, 103, "b3"],
      ],
    );
    const cleared = overlayBibEdits(rows, new Map([["b2", null]]));
    assert.equal(cleared[1]!.bib, null);
    assert.equal(cleared[1]!.bibKey, "b2");
    assert.equal(cleared[0]!.bib, 101);
    assert.equal(cleared[2]!.bib, 103);
  });
});

describe("single reversed queue on the Čísla station (MD-100)", () => {
  const view = (punches: FinishPunchRow[], bibs: FinishBibRow[], pending: PendingBibEntry[] = []) =>
    projectPairing(pairingRows(pairFinish(punches, bibs, startOf)), pending);

  it("lists the newest row first and keeps a bib without a punch on top", () => {
    const v = view([punch(1, 10), punch(2, 20)], [bib(1, 101, 1), bib(2, 102, 2), bib(3, 103, 3)]);
    assert.deepEqual(
      newestFirst(v.rows).map((r) => [
        r.position,
        r.punchedAt === null ? "no punch" : "punch",
        r.bib,
      ]),
      [
        [3, "no punch", 103],
        [2, "punch", 102],
        [1, "punch", 101],
      ],
    );
    // původní pořadí se nemění (jen pohled)
    assert.deepEqual(
      v.rows.map((r) => r.position),
      [1, 2, 3],
    );
  });

  it("puts the unpaired punches above the paired ones, next is the lowest of them", () => {
    const v = view([punch(1, 10), punch(2, 20), punch(3, 30)], [bib(1, 101, 1)]);
    const rows = newestFirst(v.rows);
    assert.deepEqual(
      rows.map((r) => [r.position, r.next]),
      [
        [3, false],
        [2, true],
        [1, false],
      ],
    );
  });

  it("carries the runner name and the result time of every paired row", () => {
    const pairs = pairFinish([punch(1, 1200)], [bib(1, 7, 1)], () => T0);
    const rows = pairingRows(pairs, new Map(), new Map([[7, "Jana Nováková"]]));
    assert.equal(rows[0].runnerName, "Jana Nováková");
    assert.equal(rows[0].time, 1200);
  });

  it("before-start shows as an issue and drops the result time", () => {
    const rows = pairingRows(
      pairFinish([punch(1, -5)], [bib(1, 7, 1)], () => T0),
      new Map(),
    );
    assert.deepEqual(rows[0].issues, ["before-start"]);
    assert.equal(rows[0].time, null);
  });

  it("arrows: later swaps with the newer row, earlier with the older one, disabled on the edges", () => {
    const v = view(
      [punch(1, 10), punch(2, 20), punch(3, 30)],
      [bib(1, 101, 1), bib(2, 102, 2), bib(3, 103, 3)],
    );
    assert.deepEqual(bibMoves(v.rows, 1), { later: true, earlier: false });
    assert.deepEqual(bibMoves(v.rows, 2), { later: true, earlier: true });
    assert.deepEqual(bibMoves(v.rows, 3), { later: false, earlier: true });
    assert.deepEqual(bibMoves(v.rows, 99), { later: false, earlier: false });
  });

  it("arrows: the last bib can move up onto a time without a bib, a blank bib can move too", () => {
    const v = view([punch(1, 10), punch(2, 20)], [bib(1, 101, 1)]);
    assert.deepEqual(bibMoves(v.rows, 1), { later: true, earlier: false });
    const blank = view([punch(1, 10), punch(2, 20)], [bib(1, null, 1), bib(2, 102, 2)]);
    assert.deepEqual(bibMoves(blank.rows, 1), { later: true, earlier: false });
    assert.deepEqual(bibMoves(blank.rows, 2), { later: false, earlier: true });
  });

  it("arrows are off for rows whose bib is still unsent on this device", () => {
    const v = view(
      [punch(1, 10), punch(2, 20), punch(3, 30)],
      [bib(1, 101, 1)],
      [{ id: "local-1", bib: 102 }],
    );
    // řádek 2 vyplňuje neodeslané číslo: nemá šipky a řádek 1 s ním neprohazuje
    assert.deepEqual(bibMoves(v.rows, 2), { later: false, earlier: false });
    assert.deepEqual(bibMoves(v.rows, 1), { later: false, earlier: false });
  });

  it("arrows ignore rows without a punch and without a bib slot", () => {
    const v = view([punch(1, 10)], [bib(1, 101, 1), bib(2, 102, 2)]);
    // řádek 2 je číslo bez kliku: smí se posunout dolů a řádek 1 nahoru
    assert.deepEqual(bibMoves(v.rows, 1), { later: true, earlier: false });
    assert.deepEqual(bibMoves(v.rows, 2), { later: false, earlier: true });
  });

  it("delete: a row with a punch deletes the time, a row without punch deletes the bib", () => {
    const v = view([punch(1, 10)], [bib(1, 101, 1), bib(2, 102, 2)]);
    assert.deepEqual(rowDeleteAction(v.rows[0]), { kind: "punch", key: "p1" });
    assert.deepEqual(rowDeleteAction(v.rows[1]), { kind: "bib", key: "b2" });
    // neodeslané číslo bez kliku se maže jen v místní frontě
    const pending = view([punch(1, 10)], [bib(1, 101, 1)], [{ id: "local-9", bib: 55 }]);
    assert.deepEqual(rowDeleteAction(pending.rows[1]), { kind: "pending-bib", id: "local-9" });
    // klik bez čísla se maže jako čas
    const unpaired = view([punch(1, 10), punch(2, 20)], [bib(1, 101, 1)]);
    assert.deepEqual(rowDeleteAction(unpaired.rows[1]), { kind: "punch", key: "p2" });
  });

  it("deleting a time re-pairs the bibs; deleting a bib without a punch leaves times alone", () => {
    const punches = [punch(1, 10), punch(2, 20), punch(3, 30)];
    const bibs = [bib(1, 101, 1), bib(2, 102, 2), bib(3, 103, 3)];
    const deletedTime = view(
      punches.map((row) => (row.id === 2 ? { ...row, deleted: true } : row)),
      bibs,
    );
    assert.deepEqual(
      deletedTime.rows.map((r) => [r.bib, r.punchedAt === null ? null : (r.punchedAt - T0) / 1000]),
      [
        [101, 10],
        [102, 30],
        [103, null],
      ],
    );
    // třetí číslo ztratilo klik: řádek „bez kliku“ nahoře, jde smazat jako číslo
    assert.equal(rowDeleteAction(deletedTime.rows[2])?.kind, "bib");
    const deletedExtra = view(
      [punch(1, 10)],
      [bib(1, 101, 1), bib(2, 102, 2, true), bib(3, 103, 3)],
    );
    assert.deepEqual(
      deletedExtra.rows.map((r) => [r.position, r.bib]),
      [
        [1, 101],
        [2, 103],
      ],
    );
  });
});

describe("highlight of non-standard rows on the Čísla station", () => {
  const base = {
    issues: [] as PairingRow["issues"],
    maybeDouble: false,
    punchedAt: T0,
    bib: 12 as number | null,
    bibKey: "b1" as string | null,
    pendingBib: null as number | null,
    pendingRecordId: null as string | null,
  };

  it("a normal row, the next time without a bib and an unsent bib are not highlighted", () => {
    assert.equal(pairingAlert(base), null);
    assert.equal(pairingAlert({ ...base, bib: null, bibKey: null }), null);
    assert.equal(
      pairingAlert({ ...base, bib: null, bibKey: null, pendingBib: 14, pendingRecordId: "p1" }),
      null,
    );
  });

  it("errors are red: unknown bib, duplicate, before start, over 4 h", () => {
    for (const issue of ["unknown-bib", "duplicate-bib", "before-start", "too-long"] as const) {
      assert.equal(pairingAlert({ ...base, issues: [issue] })?.level, "error", issue);
    }
  });

  it("warnings are amber: too fast, possible double click, bib without a time, blank bib", () => {
    assert.equal(pairingAlert({ ...base, issues: ["too-fast"] })?.level, "warning");
    assert.deepEqual(pairingAlert({ ...base, maybeDouble: true }), {
      level: "warning",
      reasons: ["maybe-double"],
    });
    assert.deepEqual(pairingAlert({ ...base, punchedAt: null }), {
      level: "warning",
      reasons: ["no-punch"],
    });
    assert.deepEqual(pairingAlert({ ...base, bib: null }), {
      level: "warning",
      reasons: ["blank-bib"],
    });
  });

  it("a manual admin time is informational, the worst reason decides the level", () => {
    assert.equal(pairingAlert({ ...base, issues: ["manual-kept"] })?.level, "info");
    assert.equal(
      pairingAlert({ ...base, issues: ["manual-kept", "unknown-bib"], maybeDouble: true })?.level,
      "error",
    );
  });

  it("every level has a full-row background, a thick left bar and a dark-mode variant", () => {
    for (const level of ["error", "warning", "info"] as const) {
      const classes = PAIRING_ALERT_CLASSES[level];
      assert.match(classes, /border-l-8/);
      assert.match(classes, /\bbg-/);
      assert.match(classes, /dark:bg-/);
    }
  });
});
