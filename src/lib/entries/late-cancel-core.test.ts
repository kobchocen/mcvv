import assert from "node:assert/strict";
import test from "node:test";

import { ENTRY_STATUS } from "@/lib/entries/status-codes";

import {
  isLateDeadlineCancel,
  myEntryCancelledNoticeKind,
  ownLateCancelDenial,
  type OwnLateCancelRow,
} from "./late-cancel-core";

const SENT = new Date("2026-12-03T12:32:00Z");
const UNTIL = new Date("2026-12-03T13:32:00Z");

const awaiting = (over: Partial<OwnLateCancelRow> = {}): OwnLateCancelRow => ({
  email: "jana@example.cz",
  status: ENTRY_STATUS.unpaid,
  slot: "late",
  submittedAt: SENT,
  payUntil: UNTIL,
  ...over,
});

test("ownLateCancelDenial: happy path (case-insensitive e-mail)", () => {
  assert.equal(ownLateCancelDenial(" Jana@Example.cz ", awaiting()), null);
  assert.equal(
    ownLateCancelDenial("jana@example.cz", awaiting({ status: ENTRY_STATUS.empty })),
    null,
  );
});

test("ownLateCancelDenial: unauthenticated or missing registration", () => {
  assert.equal(ownLateCancelDenial(null, awaiting()), "unauthenticated");
  assert.equal(ownLateCancelDenial("  ", awaiting()), "unauthenticated");
  assert.equal(ownLateCancelDenial("jana@example.cz", null), "not_found");
});

test("ownLateCancelDenial: wrong user cannot cancel someone else's entry", () => {
  assert.equal(ownLateCancelDenial("petr@example.cz", awaiting()), "wrong_user");
});

test("ownLateCancelDenial: only a submitted late entry can be self-cancelled", () => {
  assert.equal(ownLateCancelDenial("jana@example.cz", awaiting({ slot: "standard" })), "not_late");
  assert.equal(ownLateCancelDenial("jana@example.cz", awaiting({ slot: null })), "not_late");
  assert.equal(
    ownLateCancelDenial("jana@example.cz", awaiting({ submittedAt: null })),
    "not_submitted",
  );
  assert.equal(
    ownLateCancelDenial("jana@example.cz", awaiting({ payUntil: null })),
    "not_submitted",
  );
});

test("ownLateCancelDenial: already cancelled", () => {
  assert.equal(
    ownLateCancelDenial("jana@example.cz", awaiting({ status: ENTRY_STATUS.cancelled })),
    "already_cancelled",
  );
});

test("ownLateCancelDenial: already paid (including overpaid, confirmed, partial)", () => {
  for (const status of [
    ENTRY_STATUS.paid,
    ENTRY_STATUS.overpaid,
    ENTRY_STATUS.confirmed,
    ENTRY_STATUS.partial,
  ]) {
    assert.equal(
      ownLateCancelDenial("jana@example.cz", awaiting({ status })),
      "already_paid",
      String(status),
    );
  }
});

test("isLateDeadlineCancel: only auto-cancelled submitted late entries", () => {
  const auto = new Date("2026-12-03T13:33:00Z");
  assert.equal(
    isLateDeadlineCancel({ slot: "late", autoCancelledAt: auto, payUntil: UNTIL }),
    true,
  );
  assert.equal(
    isLateDeadlineCancel({ slot: "late", autoCancelledAt: null, payUntil: UNTIL }),
    false,
  );
  assert.equal(
    isLateDeadlineCancel({ slot: "late", autoCancelledAt: auto, payUntil: null }),
    false,
  );
  assert.equal(
    isLateDeadlineCancel({ slot: "standard", autoCancelledAt: auto, payUntil: UNTIL }),
    false,
  );
});

test("myEntryCancelledNoticeKind: user self-cancel vs draft expiry vs default", () => {
  const auto = new Date("2026-12-03T13:33:00Z");
  assert.equal(
    myEntryCancelledNoticeKind({ slot: "late", autoCancelledAt: null, payUntil: UNTIL }),
    "late_user",
  );
  assert.equal(
    myEntryCancelledNoticeKind({ slot: "late", autoCancelledAt: auto, payUntil: null }),
    "late_draft",
  );
  assert.equal(
    myEntryCancelledNoticeKind({ slot: "late", autoCancelledAt: auto, payUntil: UNTIL }),
    "default",
  );
  assert.equal(
    myEntryCancelledNoticeKind({ slot: "standard", autoCancelledAt: null, payUntil: null }),
    "default",
  );
});
