import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const action = read("./late-cancel-actions.ts");
const page = read("../../app/[locale]/prihlasky/page.tsx");
const payment = read("../../components/organisms/mcvv-late-entry.tsx");
const platby = read("../../app/[locale]/admin/platby/page.tsx");
const admin = read("../admin/late-actions.ts");

test("cancelOwnLateRegistration requires an authenticated session", () => {
  const start = action.indexOf("export async function cancelOwnLateRegistration(");
  assert.ok(start >= 0);
  const body = action.slice(start, start + 900);
  assert.match(body, /await getSession\(\)/);
  assert.match(body, /if \(!session \|\| year === null \|\| id === null\)/);
});

test("self-cancel uses the same unpaid status filter as admin cancelLateNow", () => {
  const claim = /status: \{ in: \[ENTRY_STATUS\.empty, ENTRY_STATUS\.unpaid\] \}/;
  assert.match(action, claim);
  assert.match(admin, claim);
  assert.match(action, /ownLateCancelDenial\(/);
});

test("self-cancel does not set autoCancelledAt and records audit auto: late_user", () => {
  assert.doesNotMatch(action, /autoCancelledAt\s*:/);
  assert.match(action, /auto: "late_user"/);
  assert.match(action, /action: "entry\.cancelled"/);
  assert.match(action, /registrationLine\.deleteMany/);
  assert.doesNotMatch(action, /sendLateCancelMail/);
});

test("self-cancel revalidates the public entry page", () => {
  assert.match(action, /revalidatePath\("\/\[locale\]\/prihlasky", "page"\)/);
  assert.match(action, /revalidateTag\(HOME_COUNTS_TAG, "max"\)/);
});

test("prihlasky shows McvvLateCancelled only for auto-cancel after the deadline", () => {
  assert.match(page, /isLateDeadlineCancel/);
  assert.match(page, /myEntryCancelledNoticeKind/);
  assert.match(page, /lateUserCancelledNotice/);
});

test("payment screen exposes the user cancel control", () => {
  assert.match(payment, /McvvLateCancel/);
  assert.match(payment, /latePayCancel/);
});

test("admin payments still isolate incoming payments on cancelled entries", () => {
  assert.match(platby, /tx\.reason === "cancelled"/);
});
