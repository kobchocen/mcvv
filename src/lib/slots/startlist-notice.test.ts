import assert from "node:assert/strict";
import test from "node:test";

import type { Slot } from "./core";
import { startListEntryNotice } from "./startlist-notice";

const iso = (s: string) => new Date(s);

const slot = (over: Partial<Slot> & Pick<Slot, "type">): Slot => ({
  from: iso("2026-09-01T00:00:00Z"),
  to: iso("2026-12-02T23:00:00Z"),
  active: true,
  feeAdult: 100,
  feeYouth: 50,
  payWithinMinutes: null,
  ...over,
});

const slots = (lateActive: boolean, onsiteTo = iso("2026-12-06T08:45:00Z")): Slot[] => [
  slot({ type: "early", to: iso("2026-09-01T00:00:00Z"), active: false }),
  slot({ type: "standard" }),
  slot({
    type: "late",
    from: iso("2026-12-02T23:00:00Z"),
    to: iso("2026-12-05T17:00:00Z"),
    active: lateActive,
    feeAdult: 200,
    feeYouth: 100,
    payWithinMinutes: 60,
  }),
  slot({
    type: "onsite",
    from: iso("2026-12-06T08:00:00Z"),
    to: onsiteTo,
    feeAdult: 200,
    feeYouth: 100,
  }),
];

test("1. zveřejněná startovka a běžící pozdní přihlášky → pruh o pozdních přihláškách", () => {
  const notice = startListEntryNotice(slots(true), iso("2026-12-03T10:00:00Z"), {
    published: true,
  });
  assert.deepEqual(notice, {
    kind: "late",
    end: iso("2026-12-05T17:00:00Z"),
    feeAdult: 200,
    feeYouth: 100,
    payWithinMinutes: 60,
  });
});

test("2. po konci online přihlášek do konce termínu na místě → text jako na seznamu přihlášených", () => {
  // late vypnutý, standard skončil (čt 3. 12.)
  const afterStandard = startListEntryNotice(slots(false), iso("2026-12-03T10:00:00Z"), {
    published: true,
  });
  // late doběhl (so večer), na místě ještě nezačaly
  const afterLate = startListEntryNotice(slots(true), iso("2026-12-05T18:00:00Z"), {
    published: true,
  });
  // v okně na místě (ne 9:00)
  const duringOnsite = startListEntryNotice(slots(true), iso("2026-12-06T08:00:00Z"), {
    published: true,
  });
  const expected = {
    kind: "onsite" as const,
    onsiteUntil: iso("2026-12-06T08:45:00Z"),
    feeAdult: 200,
    feeYouth: 100,
  };
  assert.deepEqual(afterStandard, expected);
  assert.deepEqual(afterLate, expected);
  assert.deepEqual(duringOnsite, expected);
});

test("3. po konci termínu na místě → skrýt (čas z termínu, ne natvrdo 9:45)", () => {
  assert.equal(
    startListEntryNotice(slots(true), iso("2026-12-06T08:45:00Z"), { published: true }),
    null,
  );
  const untilTen = slots(true, iso("2026-12-06T09:00:00Z"));
  assert.deepEqual(
    startListEntryNotice(untilTen, iso("2026-12-06T08:50:00Z"), { published: true }),
    {
      kind: "onsite",
      onsiteUntil: iso("2026-12-06T09:00:00Z"),
      feeAdult: 200,
      feeYouth: 100,
    },
  );
  assert.equal(
    startListEntryNotice(untilTen, iso("2026-12-06T09:00:00Z"), { published: true }),
    null,
  );
});

test("4. před zveřejněním nebo během standardních přihlášek → nic", () => {
  assert.equal(
    startListEntryNotice(slots(true), iso("2026-12-03T10:00:00Z"), { published: false }),
    null,
  );
  assert.equal(
    startListEntryNotice(slots(true), iso("2026-11-30T10:00:00Z"), { published: true }),
    null,
  );
});

test("2026 public startlist shows 9:45 even when the onsite slot runs to 11:00", () => {
  const extended = slots(false, iso("2026-12-06T10:00:00Z"));
  const duringOfficial = startListEntryNotice(extended, iso("2026-12-06T08:00:00Z"), {
    published: true,
    editionYear: 2026,
  });
  assert.deepEqual(duringOfficial, {
    kind: "onsite",
    onsiteUntil: iso("2026-12-06T08:45:00Z"),
    feeAdult: 200,
    feeYouth: 100,
  });
  assert.equal(
    startListEntryNotice(extended, iso("2026-12-06T08:45:00Z"), {
      published: true,
      editionYear: 2026,
    }),
    null,
  );
});

test("from 2027 the startlist follows the live onsite slot (11:00)", () => {
  const extended = slots(false, iso("2026-12-06T10:00:00Z"));
  const during = startListEntryNotice(extended, iso("2026-12-06T08:50:00Z"), {
    published: true,
    editionYear: 2027,
  });
  assert.deepEqual(during, {
    kind: "onsite",
    onsiteUntil: iso("2026-12-06T10:00:00Z"),
    feeAdult: 200,
    feeYouth: 100,
  });
});
