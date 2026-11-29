/**
 * FIFO zaplacenosti, částka k vrácení a auto-storno jen nezaplacených běžců.
 * Běží jen s CLUB_MERGE_DB_URL na zahoditelné DB (mcvv_tmp_* / *_test).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@prisma/client";

import { toPaymentRegistrationId } from "@/lib/admin/parse";
import { systemAuditMeta } from "@/lib/audit/log";
import { databaseOptions } from "@/lib/db/options";
import { refundableAmount } from "@/lib/entries/line-payment";
import { ENTRY_STATUS } from "@/lib/entries/status-codes";

const url = process.env.CLUB_MERGE_DB_URL;
const throwaway = url ? /\/(mcvv_tmp_\w+|\w+_test)$/.test(new URL(url).pathname) : false;
const skip = !url ? "CLUB_MERGE_DB_URL not set" : !throwaway ? "not a throwaway database" : false;

const YEAR = 2097;
const CAT = "~";
const CLUB = "ZLP";
const ACTOR = { actorUserId: null, actorEmail: "system@mcvv", actorRole: "system" } as const;

const runnerId = (n: number) => `${YEAR}${String(n).padStart(4, "0")}`;

describe("FIFO payment and refunds (database)", { skip }, () => {
  let db: PrismaClient;
  let paidRunnerIds: typeof import("./status").paidRunnerIds;
  let recalculateRegistrationStatus: typeof import("./status").recalculateRegistrationStatus;
  let nextStatus: typeof import("./status").nextStatus;
  let loadEntryRefunds: typeof import("@/lib/payments/refunds").loadEntryRefunds;
  let applyAutoCancel: typeof import("@/lib/slots/auto-cancel-apply").applyAutoCancel;

  async function cleanup() {
    await db.auditLog.deleteMany({ where: { target: { startsWith: `registration:${YEAR}/` } } });
    await db.payment.deleteMany({ where: { year: YEAR } });
    await db.registrationLine.deleteMany({ where: { year: YEAR } });
    await db.registrationMeta.deleteMany({ where: { year: YEAR } });
    await db.registration.deleteMany({ where: { year: YEAR } });
    await db.runner.deleteMany({ where: { id: { startsWith: String(YEAR) } } });
    await db.club.deleteMany({ where: { id: CLUB, year: YEAR } });
    await db.category.deleteMany({ where: { id: CAT } });
    await db.edition.deleteMany({ where: { date: new Date(`${YEAR}-12-06`) } });
  }

  before(async () => {
    db = new PrismaClient({
      adapter: new PrismaMariaDb(databaseOptions({ DATABASE_URL: url, NODE_ENV: "test" })),
    });
    globalThis.prisma = db;
    ({ paidRunnerIds, recalculateRegistrationStatus, nextStatus } = await import("./status"));
    ({ loadEntryRefunds } = await import("@/lib/payments/refunds"));
    ({ applyAutoCancel } = await import("@/lib/slots/auto-cancel-apply"));
    await cleanup();
    await db.edition.create({ data: { date: new Date(`${YEAR}-12-06`) } });
    await db.category.create({
      data: {
        id: CAT,
        name: "T FIFO",
        age: 0,
        sort: 97,
        sex: "M",
        record: 0,
        entryFee: 250,
        bibFrom: 1,
        bibTo: 10,
      },
    });
    await db.club.create({ data: { id: CLUB, year: YEAR, name: "FIFO test" } });
    await db.runner.createMany({
      data: [
        { id: runnerId(1), name: "První Zaplacený" },
        { id: runnerId(2), name: "Druhý Dohlášený" },
        { id: runnerId(3), name: "Odhlášený" },
        { id: runnerId(4), name: "Částečný A" },
        { id: runnerId(5), name: "Částečný B" },
      ],
    });
  });

  after(async () => {
    await cleanup();
    await db.$disconnect();
  });

  it("keeps the first runner paid after another is added to the same entry", async () => {
    const t0 = new Date("2026-11-01T10:00:00.000Z");
    const t1 = new Date("2026-11-20T10:00:00.000Z");
    await db.registration.create({
      data: {
        year: YEAR,
        id: 1,
        name: "FIFO",
        email: "fifo@example.test",
        status: ENTRY_STATUS.paid,
        lines: {
          create: {
            runnerId: runnerId(1),
            clubId: CLUB,
            categoryId: CAT,
            entryFee: 250,
            created: t0,
          },
        },
      },
    });
    await db.payment.create({
      data: {
        year: YEAR,
        registrationId: toPaymentRegistrationId(1),
        amount: 250,
        date: t0,
        author: "test",
      },
    });
    let paid = await paidRunnerIds(YEAR, db, [1]);
    assert.equal(paid.has(runnerId(1)), true);
    assert.equal(paid.size, 1);

    await db.registrationLine.create({
      data: {
        year: YEAR,
        registrationId: 1,
        runnerId: runnerId(2),
        clubId: CLUB,
        categoryId: CAT,
        entryFee: 250,
        created: t1,
      },
    });
    await recalculateRegistrationStatus(YEAR, 1);
    const afterAdd = await db.registration.findUnique({
      where: { year_id: { year: YEAR, id: 1 } },
    });
    assert.equal(afterAdd?.status, ENTRY_STATUS.partial);
    paid = await paidRunnerIds(YEAR, db, [1]);
    assert.equal(paid.has(runnerId(1)), true, "first runner must stay paid");
    assert.equal(paid.has(runnerId(2)), false, "later runner is unpaid");
    assert.equal(paid.size, 1);
  });

  it("lists a paid withdrawal and a partial overpay as refundable", async () => {
    await db.registration.create({
      data: {
        year: YEAR,
        id: 2,
        name: "Odhláška",
        email: "odhlaska@example.test",
        status: ENTRY_STATUS.empty,
      },
    });
    await db.payment.create({
      data: {
        year: YEAR,
        registrationId: toPaymentRegistrationId(2),
        amount: 250,
        date: new Date("2026-11-02"),
        author: "test",
      },
    });
    const refunds = await loadEntryRefunds();
    const empty = refunds.find((row) => row.year === YEAR && row.registrationId === 2);
    assert.ok(empty, "paid empty entry must appear in K vrácení");
    assert.equal(empty.refund, 250);
    assert.equal(empty.fee, 0);

    const over = refundableAmount({
      status: ENTRY_STATUS.partial,
      lineCount: 1,
      fee: 250,
      paid: 500,
      refundedAt: null,
    });
    assert.equal(over, 250);
  });

  it("auto-cancel drops only unpaid runners and keeps the paid one", async () => {
    const t0 = new Date("2026-11-01T10:00:00.000Z");
    const t1 = new Date("2026-11-20T10:00:00.000Z");
    await db.registration.create({
      data: {
        year: YEAR,
        id: 3,
        name: "Částečná",
        email: "cast@example.test",
        status: ENTRY_STATUS.partial,
        lines: {
          create: [
            {
              runnerId: runnerId(4),
              clubId: CLUB,
              categoryId: CAT,
              entryFee: 250,
              created: t0,
            },
            {
              runnerId: runnerId(5),
              clubId: CLUB,
              categoryId: CAT,
              entryFee: 250,
              created: t1,
            },
          ],
        },
      },
    });
    await db.payment.create({
      data: {
        year: YEAR,
        registrationId: toPaymentRegistrationId(3),
        amount: 250,
        date: t0,
        author: "test",
      },
    });
    const lines = await db.registrationLine.findMany({
      where: { year: YEAR, registrationId: 3 },
      include: { runner: { select: { name: true } }, category: { select: { name: true } } },
    });
    const outcome = await db.$transaction((tx) =>
      applyAutoCancel(tx, {
        year: YEAR,
        id: 3,
        name: "Částečná",
        lines,
        paid: 250,
        now: new Date(),
        actor: ACTOR,
        meta: systemAuditMeta("test", "entry.unpaid_dropped", `registration:${YEAR}/3`),
        auto: "unpaid_standard",
        wasConfirmed: false,
        setAutoCancelledAt: true,
      }),
    );
    assert.ok(outcome);
    assert.equal(outcome.plan, "drop_unpaid");
    assert.deepEqual(
      outcome.kept.map((line) => line.runnerId),
      [runnerId(4)],
    );
    assert.deepEqual(
      outcome.dropped.map((line) => line.runnerId),
      [runnerId(5)],
    );
    const left = await db.registrationLine.findMany({ where: { year: YEAR, registrationId: 3 } });
    assert.deepEqual(
      left.map((line) => line.runnerId),
      [runnerId(4)],
    );
    const reg = await db.registration.findUnique({ where: { year_id: { year: YEAR, id: 3 } } });
    assert.equal(reg?.status, ENTRY_STATUS.paid);
    const meta = await db.registrationMeta.findUnique({
      where: { year_id: { year: YEAR, id: 3 } },
    });
    assert.equal(meta?.autoCancelledAt ?? null, null);
    const paid = await paidRunnerIds(YEAR, db, [3]);
    assert.equal(paid.has(runnerId(4)), true);
    assert.equal(paid.has(runnerId(5)), false);
  });

  it("nextStatus treats a confirmed underpay as partial when something is paid", () => {
    assert.equal(nextStatus(ENTRY_STATUS.confirmed, 2, 500, 250, true), ENTRY_STATUS.partial);
    assert.equal(nextStatus(ENTRY_STATUS.confirmed, 2, 500, 0, true), ENTRY_STATUS.unpaid);
  });
});
