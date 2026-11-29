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
const OLD_YEAR = 2096;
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
    for (const y of [YEAR, OLD_YEAR]) {
      await db.auditLog.deleteMany({ where: { target: { startsWith: `registration:${y}/` } } });
      await db.payment.deleteMany({ where: { year: y } });
      await db.registrationLine.deleteMany({ where: { year: y } });
      await db.registrationMeta.deleteMany({ where: { year: y } });
      await db.registration.deleteMany({ where: { year: y } });
      await db.runner.deleteMany({ where: { id: { startsWith: String(y) } } });
      await db.club.deleteMany({ where: { id: CLUB, year: y } });
    }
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
        { id: runnerId(6), name: "Potvrzený A" },
        { id: runnerId(7), name: "Potvrzený B" },
        { id: runnerId(8), name: "Pozvaný" },
        { id: runnerId(9), name: "Dohlášený po potvrzení" },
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
    const refunds = await loadEntryRefunds(YEAR);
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

  it("keeps all runners of a confirmed entry without potvrzeno_at even with no payment", async () => {
    await db.registration.create({
      data: {
        year: YEAR,
        id: 10,
        name: "Hotovost",
        email: "hotovost@example.test",
        status: ENTRY_STATUS.confirmed,
        lines: {
          create: [
            {
              runnerId: runnerId(6),
              clubId: CLUB,
              categoryId: CAT,
              entryFee: 250,
              created: new Date("2026-11-01T10:00:00.000Z"),
            },
            {
              runnerId: runnerId(7),
              clubId: CLUB,
              categoryId: CAT,
              entryFee: 250,
              created: new Date("2026-11-02T10:00:00.000Z"),
            },
          ],
        },
      },
    });
    const paid = await paidRunnerIds(YEAR, db, [10]);
    assert.equal(paid.has(runnerId(6)), true);
    assert.equal(paid.has(runnerId(7)), true);
    await recalculateRegistrationStatus(YEAR, 10);
    const reg = await db.registration.findUnique({
      where: { year_id: { year: YEAR, id: 10 } },
    });
    assert.equal(reg?.status, ENTRY_STATUS.confirmed);
  });

  it("FIFO applies only after potvrzeno_at; auto-cancel never drops pre-confirmation runners", async () => {
    const confirmedAt = new Date("2026-11-10T12:00:00.000Z");
    const before = new Date("2026-11-01T10:00:00.000Z");
    const after = new Date("2026-11-20T10:00:00.000Z");
    await db.registration.create({
      data: {
        year: YEAR,
        id: 11,
        name: "Pozvaní",
        email: "pozvani@example.test",
        status: ENTRY_STATUS.partial,
        lines: {
          create: [
            {
              runnerId: runnerId(8),
              clubId: CLUB,
              categoryId: CAT,
              entryFee: 250,
              created: before,
            },
            {
              runnerId: runnerId(9),
              clubId: CLUB,
              categoryId: CAT,
              entryFee: 250,
              created: after,
            },
          ],
        },
      },
    });
    await db.registrationMeta.create({
      data: { year: YEAR, id: 11, confirmedAt },
    });
    const paid = await paidRunnerIds(YEAR, db, [11]);
    assert.equal(paid.has(runnerId(8)), true, "runner present at confirmation stays paid");
    assert.equal(paid.has(runnerId(9)), false, "runner added after confirmation stays unpaid");
    await recalculateRegistrationStatus(YEAR, 11);
    const beforeCancel = await db.registration.findUnique({
      where: { year_id: { year: YEAR, id: 11 } },
    });
    assert.equal(beforeCancel?.status, ENTRY_STATUS.partial);

    const lines = await db.registrationLine.findMany({
      where: { year: YEAR, registrationId: 11 },
      include: { runner: { select: { name: true } }, category: { select: { name: true } } },
    });
    const outcome = await db.$transaction((tx) =>
      applyAutoCancel(tx, {
        year: YEAR,
        id: 11,
        name: "Pozvaní",
        lines,
        paid: 0,
        now: new Date(),
        actor: ACTOR,
        meta: systemAuditMeta("test", "entry.unpaid_dropped", `registration:${YEAR}/11`),
        auto: "unpaid_standard",
        wasConfirmed: true,
        confirmedAt,
        setAutoCancelledAt: true,
      }),
    );
    assert.ok(outcome);
    assert.equal(outcome.plan, "drop_unpaid");
    assert.deepEqual(
      outcome.kept.map((line) => line.runnerId),
      [runnerId(8)],
    );
    assert.deepEqual(
      outcome.dropped.map((line) => line.runnerId),
      [runnerId(9)],
    );
    const left = await db.registrationLine.findMany({
      where: { year: YEAR, registrationId: 11 },
    });
    assert.deepEqual(
      left.map((line) => line.runnerId),
      [runnerId(8)],
    );
    const afterCancel = await db.registration.findUnique({
      where: { year_id: { year: YEAR, id: 11 } },
    });
    assert.equal(afterCancel?.status, ENTRY_STATUS.confirmed);
    const stillPaid = await paidRunnerIds(YEAR, db, [11]);
    assert.equal(stillPaid.has(runnerId(8)), true);
    assert.equal(stillPaid.has(runnerId(9)), false);
  });

  it("refunds, FIFO and auto-cancel stay on the requested year and ignore older editions", async () => {
    const oldRunner = (n: number) => `${OLD_YEAR}${String(n).padStart(4, "0")}`;
    await db.club.create({ data: { id: CLUB, year: OLD_YEAR, name: "FIFO old" } });
    await db.runner.createMany({
      data: [
        { id: oldRunner(1), name: "Starý zaplacený" },
        { id: oldRunner(2), name: "Starý nezaplacený" },
        { id: runnerId(10), name: "Nový zaplacený" },
        { id: runnerId(11), name: "Nový nezaplacený" },
      ],
    });
    await db.registration.create({
      data: {
        year: OLD_YEAR,
        id: 1,
        name: "Legacy odhláška",
        email: "legacy@example.test",
        status: ENTRY_STATUS.empty,
      },
    });
    await db.payment.create({
      data: {
        year: OLD_YEAR,
        registrationId: toPaymentRegistrationId(1),
        amount: 300,
        date: new Date("2018-11-02"),
        author: "test",
      },
    });
    await db.registration.create({
      data: {
        year: OLD_YEAR,
        id: 2,
        name: "Legacy nezaplacená",
        email: "legacy-unpaid@example.test",
        status: ENTRY_STATUS.unpaid,
        lines: {
          create: {
            runnerId: oldRunner(2),
            clubId: CLUB,
            categoryId: CAT,
            entryFee: 250,
            created: new Date("2018-11-01"),
          },
        },
      },
    });
    await db.registration.create({
      data: {
        year: OLD_YEAR,
        id: 3,
        name: "Legacy zaplacená",
        email: "legacy-paid@example.test",
        status: ENTRY_STATUS.paid,
        lines: {
          create: {
            runnerId: oldRunner(1),
            clubId: CLUB,
            categoryId: CAT,
            entryFee: 250,
            created: new Date("2018-11-01"),
          },
        },
      },
    });
    await db.payment.create({
      data: {
        year: OLD_YEAR,
        registrationId: toPaymentRegistrationId(3),
        amount: 250,
        date: new Date("2018-11-02"),
        author: "test",
      },
    });

    const currentRefunds = await loadEntryRefunds(YEAR);
    assert.ok(currentRefunds.every((row) => row.year === YEAR));
    assert.equal(
      currentRefunds.some((row) => row.year === OLD_YEAR),
      false,
      "K vrácení must not list legacy years",
    );
    const oldRefunds = await loadEntryRefunds(OLD_YEAR);
    const legacy = oldRefunds.find((row) => row.registrationId === 1);
    assert.ok(legacy, "legacy year still has its own refunds when requested explicitly");
    assert.equal(legacy.refund, 300);
    assert.ok(oldRefunds.every((row) => row.year === OLD_YEAR));

    const paidCurrent = await paidRunnerIds(YEAR, db);
    assert.equal(paidCurrent.has(oldRunner(1)), false, "FIFO must not include older-year runners");
    const paidOld = await paidRunnerIds(OLD_YEAR, db);
    assert.equal(paidOld.has(oldRunner(1)), true);
    assert.equal(paidOld.has(oldRunner(2)), false);

    const t0 = new Date("2026-11-01T10:00:00.000Z");
    const t1 = new Date("2026-11-20T10:00:00.000Z");
    await db.registration.create({
      data: {
        year: YEAR,
        id: 20,
        name: "Nová částečná",
        email: "new-partial@example.test",
        status: ENTRY_STATUS.partial,
        lines: {
          create: [
            {
              runnerId: runnerId(10),
              clubId: CLUB,
              categoryId: CAT,
              entryFee: 250,
              created: t0,
            },
            {
              runnerId: runnerId(11),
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
        registrationId: toPaymentRegistrationId(20),
        amount: 250,
        date: t0,
        author: "test",
      },
    });
    const lines = await db.registrationLine.findMany({
      where: { year: YEAR, registrationId: 20 },
      include: { runner: { select: { name: true } }, category: { select: { name: true } } },
    });
    const outcome = await db.$transaction((tx) =>
      applyAutoCancel(tx, {
        year: YEAR,
        id: 20,
        name: "Nová částečná",
        lines,
        paid: 250,
        now: new Date(),
        actor: ACTOR,
        meta: systemAuditMeta("test", "entry.unpaid_dropped", `registration:${YEAR}/20`),
        auto: "unpaid_standard",
        wasConfirmed: false,
        setAutoCancelledAt: true,
      }),
    );
    assert.ok(outcome);
    assert.equal(outcome.plan, "drop_unpaid");

    const oldUnpaid = await db.registration.findUnique({
      where: { year_id: { year: OLD_YEAR, id: 2 } },
    });
    assert.equal(oldUnpaid?.status, ENTRY_STATUS.unpaid);
    const oldLines = await db.registrationLine.findMany({
      where: { year: OLD_YEAR, registrationId: 2 },
    });
    assert.equal(oldLines.length, 1);
    assert.equal(oldLines[0]?.runnerId, oldRunner(2));
    const oldPaidReg = await db.registration.findUnique({
      where: { year_id: { year: OLD_YEAR, id: 3 } },
    });
    assert.equal(oldPaidReg?.status, ENTRY_STATUS.paid);
    const oldPaidLines = await db.registrationLine.findMany({
      where: { year: OLD_YEAR, registrationId: 3 },
    });
    assert.equal(oldPaidLines.length, 1);
  });

  it("nextStatus without lines stays aggregate-only; allocation keeps confirmed runners", () => {
    assert.equal(nextStatus(ENTRY_STATUS.confirmed, 2, 500, 250, true), ENTRY_STATUS.partial);
    assert.equal(nextStatus(ENTRY_STATUS.confirmed, 2, 500, 0, true), ENTRY_STATUS.unpaid);
  });
});
