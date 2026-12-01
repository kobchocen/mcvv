import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import type { PrismaClient } from "@prisma/client";

import { readGuardSource } from "@/lib/admin/guard-source";
import {
  cleanupExpiredUnverifiedUsers,
  deleteEmptyUnverifiedUser,
  emptyUnverifiedRelationCounts,
  emptyUnverifiedWhere,
  isDeletableUnverifiedUser,
  UNVERIFIED_ACCOUNT_TTL_HOURS,
  UNVERIFIED_CLEANUP_ACTION,
  UNVERIFIED_DELETED_ACTION,
  UNVERIFIED_SIDE_USER_COLUMNS,
  unverifiedAccountBlockers,
  unverifiedCutoff,
  type UnverifiedRelationCounts,
  type UnverifiedUserSnapshot,
} from "./unverified-cleanup";
import type { AuditActor } from "@/lib/audit/log";

const NOW = new Date("2026-12-01T22:00:00.000Z");
const OLD = new Date("2026-11-28T22:00:00.000Z"); // 72 h
const FRESH = new Date("2026-12-01T10:00:00.000Z"); // 12 h
const EXACT = unverifiedCutoff(NOW); // exactly 48 h

const SCHEMA = readFileSync(new URL("../../../prisma/schema.prisma", import.meta.url), "utf8");
const USERS_SOURCE = readGuardSource(new URL("./users.ts", import.meta.url));
const PAGE_SOURCE = readFileSync(
  new URL("../../app/[locale]/admin/uzivatele/page.tsx", import.meta.url),
  "utf8",
);
const CRON_SOURCE = readFileSync(
  new URL("../../app/api/cron/reminders/route.ts", import.meta.url),
  "utf8",
);

const ACTOR: AuditActor = {
  id: 1,
  email: "admin@example.test",
  role: "admin",
};

type SeedUser = UnverifiedUserSnapshot & {
  grants?: number;
  threads?: number;
  authoredMessages?: number;
  newsletters?: number;
  splitEntries?: number;
  startChecks?: number;
  startCheckEntries?: number;
  finishPunches?: number;
  finishBibs?: number;
  salesCreated?: number;
  salesPaid?: number;
  ingestTokens?: number;
  roleGrantsCreated?: number;
  roleSectionsUpdated?: number;
  tokens?: number;
};

function user(overrides: Partial<SeedUser> & { id: number; email: string }): SeedUser {
  return {
    name: "Test",
    role: "registrar",
    emailVerified: null,
    runnerId: null,
    requestedRunnerId: null,
    createdAt: OLD,
    ...overrides,
  };
}

function counts(overrides: Partial<UnverifiedRelationCounts> = {}): UnverifiedRelationCounts {
  return { ...emptyUnverifiedRelationCounts(), ...overrides };
}

describe("unverified account eligibility", () => {
  it("treats the TTL as 48 hours, inclusive of the cutoff", () => {
    assert.equal(UNVERIFIED_ACCOUNT_TTL_HOURS, 48);
    assert.equal(unverifiedCutoff(NOW).toISOString(), "2026-11-29T22:00:00.000Z");
    assert.equal(
      isDeletableUnverifiedUser(user({ id: 1, email: "a@x.test", createdAt: EXACT }), counts(), {
        now: NOW,
        requireTtl: true,
      }),
      true,
    );
    assert.equal(
      isDeletableUnverifiedUser(
        user({
          id: 1,
          email: "a@x.test",
          createdAt: new Date(EXACT.getTime() + 1),
        }),
        counts(),
        { now: NOW, requireTtl: true },
      ),
      false,
    );
  });

  it("blocks a verified account, a staff role, a linked runner and a pending claim", () => {
    const base = user({ id: 2, email: "a@x.test" });
    const auto = { now: NOW, requireTtl: true };
    assert.deepEqual(unverifiedAccountBlockers({ ...base, emailVerified: NOW }, counts(), auto), [
      "email_verified",
    ]);
    assert.deepEqual(unverifiedAccountBlockers({ ...base, role: "admin" }, counts(), auto), [
      "staff_role",
    ]);
    assert.deepEqual(unverifiedAccountBlockers({ ...base, role: "organizer" }, counts(), auto), [
      "staff_role",
    ]);
    assert.deepEqual(unverifiedAccountBlockers({ ...base, runnerId: "19800101" }, counts(), auto), [
      "runner_linked",
    ]);
    assert.deepEqual(
      unverifiedAccountBlockers({ ...base, requestedRunnerId: "19800101" }, counts(), auto),
      ["runner_requested"],
    );
  });

  it("blocks any leftover relation, including registrations and messages", () => {
    const base = user({ id: 3, email: "a@x.test" });
    const auto = { now: NOW, requireTtl: true };
    for (const key of Object.keys(
      emptyUnverifiedRelationCounts(),
    ) as (keyof UnverifiedRelationCounts)[]) {
      const reasons = unverifiedAccountBlockers(base, counts({ [key]: 1 }), auto);
      assert.deepEqual(reasons, [key], key);
    }
  });

  it("lets an admin delete a fresh typo account, but the cron must wait 48 hours", () => {
    const fresh = user({ id: 4, email: "typo@x.test", createdAt: FRESH });
    assert.equal(isDeletableUnverifiedUser(fresh, counts(), { now: NOW, requireTtl: true }), false);
    assert.equal(isDeletableUnverifiedUser(fresh, counts(), { now: NOW, requireTtl: false }), true);
    assert.deepEqual(unverifiedAccountBlockers(fresh, counts(), { now: NOW, requireTtl: true }), [
      "too_recent",
    ]);
  });

  it("builds a Prisma filter that never includes staff, verified or linked accounts", () => {
    const where = emptyUnverifiedWhere({ now: NOW, requireTtl: true });
    assert.equal(where.emailVerified, null);
    assert.equal(where.role, "registrar");
    assert.equal(where.runnerId, null);
    assert.equal(where.requestedRunnerId, null);
    assert.deepEqual(where.createdAt, { lte: unverifiedCutoff(NOW) });
    assert.deepEqual(where.roleGrants, { none: {} });
    assert.deepEqual(where.messageThreads, { none: {} });
    assert.deepEqual(where.messages, { none: {} });
    assert.deepEqual(where.newsletters, { none: {} });
    const manual = emptyUnverifiedWhere({ now: NOW, requireTtl: false });
    assert.equal(manual.createdAt, undefined);
  });
});

describe("schema coverage for leftover user id columns", () => {
  it("lists every non-cascading user-id column in the Prisma schema", () => {
    const listed = new Set(
      UNVERIFIED_SIDE_USER_COLUMNS.map((column) => `${column.table}.${column.column}`),
    );
    const fromSchema = new Set<string>();
    for (const [, body] of SCHEMA.matchAll(/^model \w+ \{([\s\S]*?)^\}/gm)) {
      const table = /@@map\("(\w+)"\)/.exec(body)?.[1];
      if (!table || table === "mcvv_user") continue;
      const hasUserRelation = /User\??\s+@relation\(/.test(body);
      const maps = [
        ...body.matchAll(
          /^\s*(\w+)\s+\w+\??\s+[^\n]*@map\("(user_id|actor_user_id|author_user_id|created_by_id|created_by|updated_by|vytvoril_id|zaplatil_zapsal_id)"\)/gm,
        ),
      ];
      for (const match of maps) {
        const column = match[2];
        // Formální relace s Cascade / SetNull řeší schéma; volné sloupce musíme hlídat sami.
        if (
          hasUserRelation &&
          (column === "user_id" ||
            column === "actor_user_id" ||
            column === "author_user_id" ||
            column === "created_by_id")
        ) {
          continue;
        }
        if (hasUserRelation && column === "created_by_id") continue;
        fromSchema.add(`${table}.${column}`);
      }
      // Ingest token a prodejky nemají relaci na User, ale id účtu v nich je.
      if (!hasUserRelation) {
        for (const match of maps) {
          fromSchema.add(`${table}.${match[2]}`);
        }
      }
    }
    assert.deepEqual([...listed].sort(), [...fromSchema].sort());
  });
});

type FakeState = {
  users: SeedUser[];
  registrations: { email: string }[];
  audit: Record<string, unknown>[];
  deletedIds: number[];
  deletedTokens: number[];
};

function matchesWhere(row: SeedUser, where: Record<string, unknown> | undefined): boolean {
  if (!where) return true;
  if ("id" in where && where.id !== row.id) return false;
  if ("emailVerified" in where && where.emailVerified !== row.emailVerified) return false;
  if ("role" in where && where.role !== row.role) return false;
  if ("runnerId" in where && where.runnerId !== row.runnerId) return false;
  if ("requestedRunnerId" in where && where.requestedRunnerId !== row.requestedRunnerId) {
    return false;
  }
  const createdAt = where.createdAt as { lte?: Date } | undefined;
  if (createdAt?.lte && row.createdAt > createdAt.lte) return false;
  if (where.roleGrants && (row.grants ?? 0) > 0) return false;
  if (where.messageThreads && (row.threads ?? 0) > 0) return false;
  if (where.messages && (row.authoredMessages ?? 0) > 0) return false;
  if (where.newsletters && (row.newsletters ?? 0) > 0) return false;
  return true;
}

type FakeDb = {
  $transaction: <T>(fn: (tx: FakeDb) => Promise<T>) => Promise<T>;
  $queryRaw: () => Promise<unknown[]>;
  user: {
    findMany: (args: { where?: Record<string, unknown> }) => Promise<SeedUser[]>;
    findUnique: (args: { where: { id: number } }) => Promise<SeedUser | null>;
    delete: (args: { where: { id: number } }) => Promise<SeedUser>;
  };
  userRoleGrant: {
    count: (args: { where: { userId?: number; createdBy?: number } }) => Promise<number>;
  };
  roleSection: { count: (args: { where: { updatedBy: number } }) => Promise<number> };
  messageThread: { count: (args: { where: { userId: number } }) => Promise<number> };
  message: { count: (args: { where: { authorUserId: number } }) => Promise<number> };
  newsletterCampaign: { count: (args: { where: { createdById: number } }) => Promise<number> };
  registration: { count: (args: { where: { email: { in: string[] } } }) => Promise<number> };
  splitEntry: { count: (args: { where: { userId: number } }) => Promise<number> };
  startCheck: { count: (args: { where: { userId: number } }) => Promise<number> };
  startCheckEntry: { count: (args: { where: { userId: number } }) => Promise<number> };
  finishPunch: { count: (args: { where: { userId: number } }) => Promise<number> };
  finishBib: { count: (args: { where: { userId: number } }) => Promise<number> };
  sale: {
    count: (args: { where: { createdById?: number; paidById?: number } }) => Promise<number>;
  };
  ingestToken: { count: (args: { where: { createdBy: number } }) => Promise<number> };
  emailVerificationToken: {
    deleteMany: (args: { where: { userId: number } }) => Promise<{ count: number }>;
  };
  auditLog: { create: (args: { data: Record<string, unknown> }) => Promise<{ id: number }> };
};

function createFakeDb(state: FakeState): PrismaClient {
  const countBy = (id: number, key: keyof SeedUser) =>
    state.users.find((row) => row.id === id)?.[key] ?? 0;

  const db: FakeDb = {
    async $transaction<T>(fn: (tx: FakeDb) => Promise<T>): Promise<T> {
      return fn(db);
    },
    async $queryRaw() {
      return [];
    },
    user: {
      async findMany({ where }: { where?: Record<string, unknown> }) {
        return state.users.filter((row) => matchesWhere(row, where)).map((row) => ({ ...row }));
      },
      async findUnique({ where }: { where: { id: number } }) {
        const row = state.users.find((user) => user.id === where.id);
        return row ? { ...row } : null;
      },
      async delete({ where }: { where: { id: number } }) {
        const index = state.users.findIndex((user) => user.id === where.id);
        if (index < 0) throw new Error("not found");
        const [removed] = state.users.splice(index, 1);
        state.deletedIds.push(removed.id);
        return removed;
      },
    },
    userRoleGrant: {
      count: async ({ where }: { where: { userId?: number; createdBy?: number } }) => {
        if (where.createdBy != null) return Number(countBy(where.createdBy, "roleGrantsCreated"));
        if (where.userId != null) return Number(countBy(where.userId, "grants"));
        return 0;
      },
    },
    roleSection: {
      count: async ({ where }: { where: { updatedBy: number } }) =>
        Number(countBy(where.updatedBy, "roleSectionsUpdated")),
    },
    messageThread: {
      count: async ({ where }: { where: { userId: number } }) =>
        Number(countBy(where.userId, "threads")),
    },
    message: {
      count: async ({ where }: { where: { authorUserId: number } }) =>
        Number(countBy(where.authorUserId, "authoredMessages")),
    },
    newsletterCampaign: {
      count: async ({ where }: { where: { createdById: number } }) =>
        Number(countBy(where.createdById, "newsletters")),
    },
    registration: {
      count: async ({ where }: { where: { email: { in: string[] } } }) => {
        const emails = new Set((where.email.in ?? []).map((email) => email.toLowerCase()));
        return state.registrations.filter((row) => emails.has(row.email.toLowerCase())).length;
      },
    },
    splitEntry: {
      count: async ({ where }: { where: { userId: number } }) =>
        Number(countBy(where.userId, "splitEntries")),
    },
    startCheck: {
      count: async ({ where }: { where: { userId: number } }) =>
        Number(countBy(where.userId, "startChecks")),
    },
    startCheckEntry: {
      count: async ({ where }: { where: { userId: number } }) =>
        Number(countBy(where.userId, "startCheckEntries")),
    },
    finishPunch: {
      count: async ({ where }: { where: { userId: number } }) =>
        Number(countBy(where.userId, "finishPunches")),
    },
    finishBib: {
      count: async ({ where }: { where: { userId: number } }) =>
        Number(countBy(where.userId, "finishBibs")),
    },
    sale: {
      count: async ({ where }: { where: { createdById?: number; paidById?: number } }) => {
        if (where.createdById != null) return Number(countBy(where.createdById, "salesCreated"));
        if (where.paidById != null) return Number(countBy(where.paidById, "salesPaid"));
        return 0;
      },
    },
    ingestToken: {
      count: async ({ where }: { where: { createdBy: number } }) =>
        Number(countBy(where.createdBy, "ingestTokens")),
    },
    emailVerificationToken: {
      async deleteMany({ where }: { where: { userId: number } }) {
        const row = state.users.find((user) => user.id === where.userId);
        const count = Number(row?.tokens ?? 0);
        if (row) row.tokens = 0;
        state.deletedTokens.push(where.userId);
        return { count };
      },
    },
    auditLog: {
      async create({ data }: { data: Record<string, unknown> }) {
        state.audit.push(data);
        return { id: state.audit.length };
      },
    },
  };
  return db as unknown as PrismaClient;
}

describe("cleanupExpiredUnverifiedUsers", () => {
  it("deletes only empty unverified registrar accounts older than 48 hours", async () => {
    const state: FakeState = {
      users: [
        user({ id: 10, email: "old@typo.test", createdAt: OLD, tokens: 1 }),
        user({ id: 11, email: "fresh@typo.test", createdAt: FRESH, tokens: 1 }),
        user({ id: 12, email: "verified@x.test", emailVerified: NOW, createdAt: OLD }),
        user({ id: 13, email: "staff@x.test", role: "admin", createdAt: OLD }),
        user({ id: 14, email: "linked@x.test", runnerId: "19800101", createdAt: OLD }),
        user({ id: 15, email: "claimed@x.test", requestedRunnerId: "19800101", createdAt: OLD }),
        user({ id: 16, email: "entries@x.test", createdAt: OLD }),
        user({ id: 17, email: "messages@x.test", createdAt: OLD, threads: 1 }),
        user({ id: 18, email: "grants@x.test", createdAt: OLD, grants: 1 }),
      ],
      registrations: [{ email: "entries@x.test" }],
      audit: [],
      deletedIds: [],
      deletedTokens: [],
    };
    const result = await cleanupExpiredUnverifiedUsers({ now: NOW, db: createFakeDb(state) });
    assert.deepEqual(result, { deleted: 1, emails: ["old@typo.test"] });
    assert.deepEqual(state.deletedIds, [10]);
    assert.deepEqual(state.deletedTokens, [10]);
    assert.equal(state.audit.length, 1);
    assert.equal(state.audit[0]?.action, UNVERIFIED_CLEANUP_ACTION);
    assert.equal(state.audit[0]?.actorEmail, "system@mcvv");
    assert.equal(state.audit[0]?.actorRole, "system");
    assert.deepEqual((state.audit[0]?.detail as { emails: string[] }).emails, ["old@typo.test"]);
  });

  it("does not write an audit log when nothing was deleted", async () => {
    const state: FakeState = {
      users: [user({ id: 20, email: "fresh@typo.test", createdAt: FRESH })],
      registrations: [],
      audit: [],
      deletedIds: [],
      deletedTokens: [],
    };
    const result = await cleanupExpiredUnverifiedUsers({ now: NOW, db: createFakeDb(state) });
    assert.deepEqual(result, { deleted: 0, emails: [] });
    assert.equal(state.audit.length, 0);
  });

  it("refuses an old account that still has a race-day or sale leftover", async () => {
    const state: FakeState = {
      users: [user({ id: 21, email: "punch@x.test", createdAt: OLD, finishPunches: 1 })],
      registrations: [],
      audit: [],
      deletedIds: [],
      deletedTokens: [],
    };
    const result = await cleanupExpiredUnverifiedUsers({ now: NOW, db: createFakeDb(state) });
    assert.deepEqual(result, { deleted: 0, emails: [] });
    assert.deepEqual(state.deletedIds, []);
  });
});

describe("deleteEmptyUnverifiedUser", () => {
  it("lets an admin delete a fresh typo account and writes who deleted which e-mail", async () => {
    const state: FakeState = {
      users: [user({ id: 30, email: "Fresh.Typo@setnam.cz", createdAt: FRESH, tokens: 2 })],
      registrations: [],
      audit: [],
      deletedIds: [],
      deletedTokens: [],
    };
    const result = await deleteEmptyUnverifiedUser({
      userId: 30,
      actor: ACTOR,
      now: NOW,
      db: createFakeDb(state),
    });
    assert.deepEqual(result, { ok: true, email: "Fresh.Typo@setnam.cz" });
    assert.deepEqual(state.deletedIds, [30]);
    assert.deepEqual(state.deletedTokens, [30]);
    assert.equal(state.audit[0]?.action, UNVERIFIED_DELETED_ACTION);
    assert.equal(state.audit[0]?.actorUserId, 1);
    assert.equal(state.audit[0]?.actorEmail, "admin@example.test");
    assert.equal((state.audit[0]?.detail as { email: string }).email, "Fresh.Typo@setnam.cz");
  });

  it("does not delete a verified account, a staff role, a linked runner or an account with an entry", async () => {
    const cases: { label: string; users: SeedUser[]; registrations?: { email: string }[] }[] = [
      {
        label: "verified",
        users: [user({ id: 40, email: "v@x.test", emailVerified: NOW, createdAt: FRESH })],
      },
      {
        label: "staff",
        users: [user({ id: 41, email: "s@x.test", role: "organizer", createdAt: FRESH })],
      },
      {
        label: "runner",
        users: [user({ id: 42, email: "r@x.test", runnerId: "19800101", createdAt: FRESH })],
      },
      {
        label: "entry",
        users: [user({ id: 43, email: "e@x.test", createdAt: FRESH })],
        registrations: [{ email: "e@x.test" }],
      },
    ];
    for (const item of cases) {
      const state: FakeState = {
        users: item.users,
        registrations: item.registrations ?? [],
        audit: [],
        deletedIds: [],
        deletedTokens: [],
      };
      const result = await deleteEmptyUnverifiedUser({
        userId: item.users[0]!.id,
        actor: ACTOR,
        now: NOW,
        db: createFakeDb(state),
      });
      assert.deepEqual(result, { ok: false, error: "not_deletable" }, item.label);
      assert.deepEqual(state.deletedIds, [], item.label);
      assert.equal(state.audit.length, 0, item.label);
    }
  });

  it("returns not_found for a missing id and refuses to delete the actor themselves", async () => {
    const state: FakeState = {
      users: [user({ id: 1, email: "admin-unverified@x.test", createdAt: FRESH })],
      registrations: [],
      audit: [],
      deletedIds: [],
      deletedTokens: [],
    };
    const db = createFakeDb(state);
    assert.deepEqual(await deleteEmptyUnverifiedUser({ userId: 99, actor: ACTOR, now: NOW, db }), {
      ok: false,
      error: "not_found",
    });
    assert.deepEqual(await deleteEmptyUnverifiedUser({ userId: 1, actor: ACTOR, now: NOW, db }), {
      ok: false,
      error: "not_deletable",
    });
    assert.deepEqual(state.deletedIds, []);
  });
});

describe("deleteUnverifiedUserAction and admin UI wiring", () => {
  it("guards the action as users write (admin) and requires confirmation", () => {
    const start = USERS_SOURCE.indexOf("export async function deleteUnverifiedUserAction(");
    assert.ok(start >= 0);
    const next = USERS_SOURCE.indexOf("\nexport async function ", start + 1);
    const body = USERS_SOURCE.slice(start, next < 0 ? undefined : next);
    assert.match(body, /await requireAdmin\(\)/);
    assert.match(body, /formString\(formData, "potvrzeno"\) === "ano"/);
    assert.match(body, /deleteEmptyUnverifiedUser\(/);
  });

  it("shows a confirmed delete button only for empty unverified accounts", () => {
    assert.match(PAGE_SOURCE, /deleteUnverifiedUserAction/);
    assert.match(PAGE_SOURCE, /ConfirmSubmitButton/);
    assert.match(PAGE_SOURCE, /isDeletableUnverifiedUser\(/);
    assert.match(PAGE_SOURCE, /requireTtl: false/);
  });

  it("runs the automatic cleanup from the slow path of /api/cron/reminders", () => {
    assert.match(CRON_SOURCE, /cleanupExpiredUnverifiedUsers/);
    assert.match(CRON_SOURCE, /cleanedUnverifiedUsers/);
    assert.match(CRON_SOURCE, /gate\.slow/);
  });
});
