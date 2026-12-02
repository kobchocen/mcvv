import assert from "node:assert/strict";
import { test } from "node:test";

import { ENTRY_STATUS } from "@/lib/entries/status-codes";
import {
  buildLinkedRunnerEntry,
  linkedRegistrationIds,
  submittedByLabel,
  type LinkedEntrySource,
} from "./linked-entry-core";

test("linkedRegistrationIds keeps current-year line of the linked runner and skips owned entries", () => {
  const ids = linkedRegistrationIds({
    year: 2026,
    runnerId: "M1977P01",
    ownedRegistrationIds: new Set([10, 11]),
    lines: [
      { year: 2026, runnerId: "M1977P01", registrationId: 10 },
      { year: 2026, runnerId: "M1977P01", registrationId: 42 },
      { year: 2026, runnerId: "F1990A02", registrationId: 42 },
      { year: 2025, runnerId: "M1977P01", registrationId: 7 },
      { year: 2026, runnerId: "M1977P01", registrationId: 11 },
    ],
  });
  assert.deepEqual(ids, [42]);
});

test("linkedRegistrationIds is empty when the runner has no foreign entry this year", () => {
  assert.deepEqual(
    linkedRegistrationIds({
      year: 2026,
      runnerId: "M1977P01",
      ownedRegistrationIds: new Set([10]),
      lines: [{ year: 2026, runnerId: "M1977P01", registrationId: 10 }],
    }),
    [],
  );
});

test("submittedByLabel prefers the submitting account name and never uses e-mail", () => {
  assert.equal(submittedByLabel("  Jan Vedoucí  ", "K.O.B. Choceň"), "Jan Vedoucí");
  assert.equal(submittedByLabel("   ", "K.O.B. Choceň"), "K.O.B. Choceň");
  assert.equal(submittedByLabel(null, "  "), null);
  assert.equal(submittedByLabel(undefined, undefined), null);
});

function source(overrides: Partial<LinkedEntrySource> = {}): LinkedEntrySource {
  return {
    year: 2026,
    id: 42,
    status: ENTRY_STATUS.unpaid,
    slot: "standard",
    name: "K.O.B. Choceň",
    confirmedAt: null,
    paidTotal: 0,
    accountName: "Jan Vedoucí",
    lines: [
      {
        runnerId: "F1990A02",
        entryFee: 250,
        categoryFee: 250,
        created: new Date("2026-01-01T10:00:00Z"),
        bib: 8,
        runnerName: "Jana Cizí",
        clubName: "K.O.B. Choceň",
        categoryName: "D35",
      },
      {
        runnerId: "M1977P01",
        entryFee: 250,
        categoryFee: 250,
        created: new Date("2026-01-01T10:05:00Z"),
        bib: 15,
        runnerName: "Pavel Švadlena",
        clubName: "K.O.B. Choceň",
        categoryName: "M45",
      },
    ],
    ...overrides,
  };
}

test("buildLinkedRunnerEntry exposes only the linked runner and hides other entrants", () => {
  const entry = buildLinkedRunnerEntry(source({ paidTotal: 250 }), "M1977P01");
  assert.ok(entry);
  assert.equal(entry.id, 42);
  assert.equal(entry.submittedBy, "Jan Vedoucí");
  assert.equal(entry.cancelled, false);
  assert.deepEqual(entry.line, {
    runnerId: "M1977P01",
    runnerName: "Pavel Švadlena",
    clubName: "K.O.B. Choceň",
    categoryName: "M45",
    bib: 15,
    fee: 250,
    paid: false,
  });
  assert.equal(JSON.stringify(entry).includes("Jana Cizí"), false);
  assert.equal(JSON.stringify(entry).includes("F1990A02"), false);
});

test("buildLinkedRunnerEntry marks the linked runner paid only from allocation of their own fee", () => {
  const unpaid = buildLinkedRunnerEntry(source({ paidTotal: 250 }), "M1977P01");
  const paid = buildLinkedRunnerEntry(source({ paidTotal: 500 }), "M1977P01");
  assert.equal(unpaid?.line.paid, false);
  assert.equal(paid?.line.paid, true);
});

test("buildLinkedRunnerEntry treats a confirmed line as paid and a cancelled registration as cancelled", () => {
  const confirmed = buildLinkedRunnerEntry(
    source({
      status: ENTRY_STATUS.confirmed,
      confirmedAt: new Date("2026-02-01T00:00:00Z"),
      paidTotal: 0,
    }),
    "M1977P01",
  );
  const cancelled = buildLinkedRunnerEntry(
    source({ status: ENTRY_STATUS.cancelled, paidTotal: 0 }),
    "M1977P01",
  );
  assert.equal(confirmed?.line.paid, true);
  assert.equal(cancelled?.cancelled, true);
});

test("buildLinkedRunnerEntry omits missing bib and uses category fee when entry fee is empty", () => {
  const entry = buildLinkedRunnerEntry(
    source({
      accountName: "  ",
      lines: [
        {
          runnerId: "M1977P01",
          entryFee: null,
          categoryFee: 180,
          created: null,
          bib: 0,
          runnerName: "Pavel Švadlena",
          clubName: "K.O.B. Choceň",
          categoryName: "M45",
        },
      ],
    }),
    "M1977P01",
  );
  assert.equal(entry?.line.bib, null);
  assert.equal(entry?.line.fee, 180);
  assert.equal(entry?.submittedBy, "K.O.B. Choceň");
});

test("buildLinkedRunnerEntry returns null when the runner is not on the registration", () => {
  assert.equal(buildLinkedRunnerEntry(source(), "M0000XXX"), null);
});
