import assert from "node:assert/strict";
import { test } from "node:test";

import {
  filterVisibleLockedEntries,
  isVisibleMyEntry,
  presentMyEntries,
} from "./visible-my-entries";

test("closed entry with 0 runners and 0 payments is hidden", () => {
  assert.equal(isVisibleMyEntry({ editable: false, lineCount: 0, paymentCount: 0 }), false);
});

test("closed entry with 0 runners and 1 payment stays visible", () => {
  assert.equal(isVisibleMyEntry({ editable: false, lineCount: 0, paymentCount: 1 }), true);
});

test("closed entry with 1 runner and 0 payments stays visible", () => {
  assert.equal(isVisibleMyEntry({ editable: false, lineCount: 1, paymentCount: 0 }), true);
});

test("editable empty entry stays available", () => {
  assert.equal(isVisibleMyEntry({ editable: true, lineCount: 0, paymentCount: 0 }), true);
});

const empty = { id: 214, lines: [], payments: [] };
const withRunner = { id: 10, lines: [{ runnerId: "a" }], payments: [] };
const withPayment = { id: 11, lines: [], payments: [{ id: 1 }] };

test("filterVisibleLockedEntries drops only empty closed entries", () => {
  assert.deepEqual(
    filterVisibleLockedEntries([empty, withRunner, withPayment]).map((row) => row.id),
    [10, 11],
  );
  assert.deepEqual(filterVisibleLockedEntries([empty]), []);
});

test("empty locked own entry plus one linked entry: own disappears, nav stays off", () => {
  const view = presentMyEntries({
    registration: null,
    registrationEditable: false,
    registrationPayments: [],
    locked: [empty],
    awaiting: null,
    linkedCount: 1,
  });
  assert.equal(view.registration, null);
  assert.deepEqual(view.locked, []);
  assert.equal(view.visibleOwnedCount, 0);
  assert.equal(view.multi, false);
});

test("sole empty closed entry is not shown as the primary registration", () => {
  const view = presentMyEntries({
    registration: empty,
    registrationEditable: false,
    registrationPayments: [],
    locked: [],
    awaiting: null,
    linkedCount: 0,
  });
  assert.equal(view.registration, null);
  assert.deepEqual(view.locked, []);
  assert.equal(view.visibleOwnedCount, 0);
  assert.equal(view.multi, false);
});

test("editable empty primary stays and does not open the nav alone", () => {
  const draft = { id: 20, lines: [] };
  const view = presentMyEntries({
    registration: draft,
    registrationEditable: true,
    registrationPayments: [],
    locked: [],
    awaiting: null,
    linkedCount: 0,
  });
  assert.equal(view.registration, draft);
  assert.equal(view.visibleOwnedCount, 1);
  assert.equal(view.multi, false);
});

test("one real locked entry while late is open still shows the nav", () => {
  const view = presentMyEntries({
    registration: null,
    registrationEditable: false,
    registrationPayments: [],
    locked: [empty, withRunner],
    awaiting: null,
    linkedCount: 0,
  });
  assert.deepEqual(
    view.locked.map((row) => row.id),
    [10],
  );
  assert.equal(view.visibleOwnedCount, 1);
  assert.equal(view.multi, true);
});
