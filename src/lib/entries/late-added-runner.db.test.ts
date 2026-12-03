/**
 * Chyba Doucha (DB): potvrzená přihláška (0 Kč) + o dny později dohlášený běžec za 100 Kč.
 * Oprava stavu (healUnderpaidStatuses) → Částečně zaplacená, auto-storno odhlásí jen
 * nezaplaceného a přihláška zůstane Potvrzená. Ručně potvrzená bez platby zůstává Potvrzená.
 * Běží jen s CLUB_MERGE_DB_URL na zahoditelné DB (mcvv_tmp_* / *_test).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@prisma/client";

import { systemAuditMeta } from "@/lib/audit/log";
import { databaseOptions } from "@/lib/db/options";
import { ENTRY_STATUS } from "@/lib/entries/status-codes";

const url = process.env.CLUB_MERGE_DB_URL;
const throwaway = url ? /\/(mcvv_tmp_\w+|\w+_test)$/.test(new URL(url).pathname) : false;
const skip = !url ? "CLUB_MERGE_DB_URL not set" : !throwaway ? "not a throwaway database" : false;

const YEAR = 2095;
const CAT = "^";
const CLUB = "ZLD";
const ACTOR = { actorUserId: null, actorEmail: "system@mcvv", actorRole: "system" } as const;
const JIRI = `${YEAR}0001`;
const MARTIN = `${YEAR}0002`;
const MANUAL = `${YEAR}0003`;

describe("late-added runner after confirmation (database)", { skip }, () => {
  let db: PrismaClient;
  let healUnderpaidStatuses: typeof import("./status").healUnderpaidStatuses;
  let paidRunnerIds: typeof import("./status").paidRunnerIds;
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
  }

  before(async () => {
    db = new PrismaClient({
      adapter: new PrismaMariaDb(databaseOptions({ DATABASE_URL: url, NODE_ENV: "test" })),
    });
    globalThis.prisma = db;
    ({ healUnderpaidStatuses, paidRunnerIds } = await import("./status"));
    ({ applyAutoCancel } = await import("@/lib/slots/auto-cancel-apply"));
    await cleanup();
    await db.category.create({
      data: {
        id: CAT,
        name: "T Doucha",
        age: 0,
        sort: 96,
        sex: "M",
        record: 0,
        entryFee: 100,
        bibFrom: 1,
        bibTo: 10,
      },
    });
    await db.club.create({ data: { id: CLUB, year: YEAR, name: "Doucha test" } });
    await db.runner.createMany({
      data: [
        { id: JIRI, name: "Doucha Jiří" },
        { id: MARTIN, name: "Doucha Martin" },
        { id: MANUAL, name: "Ručně Potvrzený" },
      ],
    });
  });

  after(async () => {
    await cleanup();
    await db.$disconnect();
  });

  it("heals the stored status, then auto-cancel drops only the unpaid runner", async () => {
    const jiriAdded = new Date("2026-11-20T09:00:00.000Z");
    const confirmedAt = new Date("2026-11-20T10:00:00.000Z");
    const martinAdded = new Date("2026-11-27T18:00:00.000Z");
    await db.registration.create({
      data: {
        year: YEAR,
        id: 1,
        name: "Doucha",
        email: "doucha@example.test",
        status: ENTRY_STATUS.confirmed,
        lines: {
          create: [
            { runnerId: JIRI, clubId: CLUB, categoryId: CAT, entryFee: 0, created: jiriAdded },
            {
              runnerId: MARTIN,
              clubId: CLUB,
              categoryId: CAT,
              entryFee: 100,
              created: martinAdded,
            },
          ],
        },
      },
    });
    await db.registrationMeta.create({ data: { year: YEAR, id: 1, confirmedAt } });
    // Ručně potvrzená přihláška bez platby: běžec přihlášený před potvrzením zůstává.
    await db.registration.create({
      data: {
        year: YEAR,
        id: 2,
        name: "Ručně",
        email: "rucne@example.test",
        status: ENTRY_STATUS.confirmed,
        lines: {
          create: {
            runnerId: MANUAL,
            clubId: CLUB,
            categoryId: CAT,
            entryFee: 100,
            created: jiriAdded,
          },
        },
      },
    });
    await db.registrationMeta.create({ data: { year: YEAR, id: 2, confirmedAt } });

    assert.equal(await healUnderpaidStatuses(YEAR), 1);
    assert.equal(await healUnderpaidStatuses(YEAR), 0, "idempotent");
    const healed = await db.registration.findUnique({ where: { year_id: { year: YEAR, id: 1 } } });
    assert.equal(healed?.status, ENTRY_STATUS.partial);
    const manual = await db.registration.findUnique({ where: { year_id: { year: YEAR, id: 2 } } });
    assert.equal(manual?.status, ENTRY_STATUS.confirmed);

    const paid = await paidRunnerIds(YEAR, db, [1, 2]);
    assert.deepEqual([...paid].sort(), [JIRI, MANUAL]);

    const lines = await db.registrationLine.findMany({
      where: { year: YEAR, registrationId: 1 },
      select: {
        runnerId: true,
        entryFee: true,
        created: true,
        runner: { select: { name: true } },
        category: { select: { name: true } },
      },
    });
    const outcome = await db.$transaction((tx) =>
      applyAutoCancel(tx, {
        year: YEAR,
        id: 1,
        name: "Doucha",
        lines,
        paid: 0,
        now: new Date("2026-12-03T11:30:00.000Z"),
        actor: ACTOR,
        meta: systemAuditMeta("standard-pay-job", "entry.cancelled", `registration:${YEAR}/1`),
        auto: "unpaid_standard",
        wasConfirmed: true,
        confirmedAt,
        setAutoCancelledAt: true,
      }),
    );
    assert.equal(outcome?.plan, "drop_unpaid");
    const left = await db.registrationLine.findMany({ where: { year: YEAR, registrationId: 1 } });
    assert.deepEqual(
      left.map((line) => line.runnerId),
      [JIRI],
    );
    const reg = await db.registration.findUnique({ where: { year_id: { year: YEAR, id: 1 } } });
    assert.equal(reg?.status, ENTRY_STATUS.confirmed);
  });
});
