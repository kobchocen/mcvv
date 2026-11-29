import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { pairFinish, type FinishBibRow, type FinishPunchRow } from "./finish-core";
import {
  compactPairing,
  pairingRows,
  pendingBibsOf,
  projectPairing,
  type PairingRow,
} from "./finish-pairing-view";

const T0 = Date.UTC(2026, 11, 6, 9, 0, 0);
const punch = (id: number, s: number, deleted = false): FinishPunchRow => ({
  id,
  entryKey: `p${id}`,
  punchedAt: T0 + s * 1000,
  deleted,
  source: "cil",
});
const bib = (id: number, n: number, sortKey: number, deleted = false): FinishBibRow => ({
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
    const view = projectPairing(rows, [8, 9]);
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
    const view = projectPairing(pairingRows(pairs), [7]);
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
      ]),
      [1, 3],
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
});
