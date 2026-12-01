import assert from "node:assert/strict";
import { test } from "node:test";

import {
  planUserRunnerRelink,
  previewAutoPair,
  validateApproveClaim,
  validateClaimRequest,
  validateManualAssign,
  type AutoPairRegistration,
  type AutoPairUser,
} from "./runner-link-core";

const RUNNER_A = "19800001";
const RUNNER_B = "19800002";
const RUNNER_C = "19905001";

function user(id: number, email: string, opts: Partial<AutoPairUser> = {}): AutoPairUser {
  return {
    id,
    email,
    emailVerified: opts.emailVerified === undefined ? new Date("2026-01-01") : opts.emailVerified,
    runnerId: opts.runnerId ?? null,
  };
}

function reg(email: string, runnerIds: string[], status: number | null = 5): AutoPairRegistration {
  return { email, status, runnerIds };
}

const existing = new Set([RUNNER_A, RUNNER_B, RUNNER_C]);

test("auto-pairs an account that historically entered only one runner across years", () => {
  const preview = previewAutoPair({
    users: [user(1, "jana@example.com")],
    registrations: [
      reg("jana@example.com", [RUNNER_A], 5),
      reg("Jana@example.com", [RUNNER_A], 3),
      reg("jana@example.com", [RUNNER_A], 2),
    ],
    existingRunnerIds: existing,
    takenRunnerIds: new Set(),
  });
  assert.deepEqual(preview.matches, [{ userId: 1, email: "jana@example.com", runnerId: RUNNER_A }]);
});

test("ignores cancelled registrations when counting distinct runners", () => {
  const preview = previewAutoPair({
    users: [user(1, "jana@example.com")],
    registrations: [reg("jana@example.com", [RUNNER_A], 5), reg("jana@example.com", [RUNNER_B], 0)],
    existingRunnerIds: existing,
    takenRunnerIds: new Set(),
  });
  assert.deepEqual(preview.matches, [{ userId: 1, email: "jana@example.com", runnerId: RUNNER_A }]);
});

test("does not auto-pair an account that entered more than one runner", () => {
  const preview = previewAutoPair({
    users: [user(1, "klub@example.com")],
    registrations: [
      reg("klub@example.com", [RUNNER_A, RUNNER_B], 5),
      reg("klub@example.com", [RUNNER_A], 5),
    ],
    existingRunnerIds: existing,
    takenRunnerIds: new Set(),
  });
  assert.deepEqual(preview.matches, []);
});

test("does not auto-pair when two accounts aspire to the same runner", () => {
  const preview = previewAutoPair({
    users: [user(1, "a@example.com"), user(2, "b@example.com")],
    registrations: [reg("a@example.com", [RUNNER_A], 5), reg("b@example.com", [RUNNER_A], 5)],
    existingRunnerIds: existing,
    takenRunnerIds: new Set(),
  });
  assert.deepEqual(preview.matches, []);
});

test("skips unverified e-mails, already linked accounts, taken and missing runners", () => {
  const preview = previewAutoPair({
    users: [
      user(1, "unverified@example.com", { emailVerified: null }),
      user(2, "linked@example.com", { runnerId: RUNNER_B }),
      user(3, "taken@example.com"),
      user(4, "missing@example.com"),
      user(5, "ok@example.com"),
    ],
    registrations: [
      reg("unverified@example.com", [RUNNER_C], 5),
      reg("linked@example.com", [RUNNER_C], 5),
      reg("taken@example.com", [RUNNER_A], 5),
      reg("missing@example.com", ["19700001"], 5),
      reg("ok@example.com", [RUNNER_C], 5),
    ],
    existingRunnerIds: existing,
    takenRunnerIds: new Set([RUNNER_A]),
  });
  assert.deepEqual(preview.matches, [{ userId: 5, email: "ok@example.com", runnerId: RUNNER_C }]);
});

test("auto-pair is idempotent for already paired accounts", () => {
  const preview = previewAutoPair({
    users: [user(1, "jana@example.com", { runnerId: RUNNER_A })],
    registrations: [reg("jana@example.com", [RUNNER_A], 5)],
    existingRunnerIds: existing,
    takenRunnerIds: new Set([RUNNER_A]),
  });
  assert.deepEqual(preview.matches, []);
});

test("claim request is accepted only for a free existing runner", () => {
  const ok = validateClaimRequest({
    user: { runnerId: null, requestedRunnerId: null },
    runnerId: RUNNER_A,
    runnerExists: true,
    taken: false,
    note: "  to jsem já  ",
  });
  assert.deepEqual(ok, { ok: true, runnerId: RUNNER_A, note: "to jsem já" });
  assert.equal(
    validateClaimRequest({
      user: null,
      runnerId: RUNNER_A,
      runnerExists: true,
      taken: false,
    }).ok,
    false,
  );
  assert.equal(
    (
      validateClaimRequest({
        user: { runnerId: null, requestedRunnerId: null },
        runnerId: "abc",
        runnerExists: true,
        taken: false,
      }) as { error: string }
    ).error,
    "invalid_id",
  );
  assert.equal(
    (
      validateClaimRequest({
        user: { runnerId: RUNNER_B, requestedRunnerId: null },
        runnerId: RUNNER_A,
        runnerExists: true,
        taken: false,
      }) as { error: string }
    ).error,
    "already_linked",
  );
  assert.equal(
    (
      validateClaimRequest({
        user: { runnerId: null, requestedRunnerId: RUNNER_B },
        runnerId: RUNNER_A,
        runnerExists: true,
        taken: false,
      }) as { error: string }
    ).error,
    "pending",
  );
  assert.equal(
    (
      validateClaimRequest({
        user: { runnerId: null, requestedRunnerId: null },
        runnerId: RUNNER_A,
        runnerExists: false,
        taken: false,
      }) as { error: string }
    ).error,
    "not_found",
  );
  assert.equal(
    (
      validateClaimRequest({
        user: { runnerId: null, requestedRunnerId: null },
        runnerId: RUNNER_A,
        runnerExists: true,
        taken: true,
      }) as { error: string }
    ).error,
    "taken",
  );
});

test("approving a claim fails when the runner is already taken", () => {
  assert.deepEqual(
    validateApproveClaim({
      user: { runnerId: null, requestedRunnerId: RUNNER_A },
      runnerExists: true,
      takenByOther: false,
    }),
    { ok: true, runnerId: RUNNER_A },
  );
  assert.equal(
    (
      validateApproveClaim({
        user: { runnerId: null, requestedRunnerId: RUNNER_A },
        runnerExists: true,
        takenByOther: true,
      }) as { error: string }
    ).error,
    "taken",
  );
  assert.equal(
    (
      validateApproveClaim({
        user: { runnerId: null, requestedRunnerId: null },
        runnerExists: true,
        takenByOther: false,
      }) as { error: string }
    ).error,
    "no_request",
  );
});

test("manual assign refuses a runner owned by another account", () => {
  assert.deepEqual(
    validateManualAssign({
      user: { id: 1, runnerId: null },
      runnerId: RUNNER_A,
      runnerExists: true,
      takenByUserId: null,
    }),
    { ok: true, runnerId: RUNNER_A },
  );
  assert.deepEqual(
    validateManualAssign({
      user: { id: 1, runnerId: RUNNER_A },
      runnerId: RUNNER_A,
      runnerExists: true,
      takenByUserId: 1,
    }),
    { ok: true, runnerId: RUNNER_A },
  );
  assert.equal(
    (
      validateManualAssign({
        user: { id: 1, runnerId: null },
        runnerId: RUNNER_A,
        runnerExists: true,
        takenByUserId: 2,
      }) as { error: string }
    ).error,
    "taken",
  );
});

test("merge moves a unique link to the surviving runner id", () => {
  assert.deepEqual(
    planUserRunnerRelink(RUNNER_A, RUNNER_B, [
      { id: 1, runnerId: RUNNER_A, requestedRunnerId: null },
      { id: 2, runnerId: null, requestedRunnerId: RUNNER_A },
    ]),
    [
      { id: 1, runnerId: RUNNER_B, requestedRunnerId: null, clearClaim: false },
      { id: 2, runnerId: null, requestedRunnerId: RUNNER_B, clearClaim: false },
    ],
  );
});

test("merge unlinks the source owner when the target runner already has another owner", () => {
  assert.deepEqual(
    planUserRunnerRelink(RUNNER_A, RUNNER_B, [
      { id: 1, runnerId: RUNNER_A, requestedRunnerId: RUNNER_A },
      { id: 2, runnerId: RUNNER_B, requestedRunnerId: null },
    ]),
    [{ id: 1, runnerId: null, requestedRunnerId: RUNNER_B, clearClaim: false }],
  );
});

test("merge clears a request when the same account already owns the surviving runner", () => {
  assert.deepEqual(
    planUserRunnerRelink(RUNNER_A, RUNNER_B, [
      { id: 1, runnerId: RUNNER_B, requestedRunnerId: RUNNER_A },
    ]),
    [{ id: 1, runnerId: RUNNER_B, requestedRunnerId: null, clearClaim: true }],
  );
});
