/**
 * Integrace Pokladny v testovacím režimu (A1) proti skutečné MariaDB: v testovacím kontextu
 * jde zapsat jen prodejka stínového ročníku (a její řádky), ostrá prodejka ani její řádky ne.
 * Přeskočeno, pokud CLUB_MERGE_DB_URL nemíří na zahazovací databázi (mcvv_tmp_* / *_test).
 * Řádky: ročník 2093 (ostrý) a 9026 (stínový) s VS 2093999xxx / 9026999xxx; po testu smazáno.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@prisma/client";

import { withTestWriteGate } from "@/lib/db/client";
import { databaseOptions } from "@/lib/db/options";
import { runInTestContext, TestWriteBlockedError } from "@/lib/testmode/context";

const url = process.env.CLUB_MERGE_DB_URL;
const throwaway = url ? /\/(mcvv_tmp_\w+|\w+_test)$/.test(new URL(url).pathname) : false;
const skip = !url ? "CLUB_MERGE_DB_URL not set" : !throwaway ? "not a throwaway database" : false;

const LIVE_YEAR = 2093;
const TEST_YEAR = 9026;
const ctx = { runId: 1, year: TEST_YEAR, readOnly: false };

describe("Pokladna v testovacím režimu – brána zápisů (database)", { skip }, () => {
  let raw: PrismaClient;
  let gated: PrismaClient;
  let liveSaleId: number;
  let liveLineId: number;

  const sale = (year: number, number: number) => ({
    year,
    number,
    vs: `${year}999${String(number).padStart(3, "0")}`,
    total: 100,
    createdByName: "Test",
  });

  const cleanup = () =>
    raw.sale
      .deleteMany({ where: { vs: { startsWith: "2093999" } } })
      .then(() => raw.sale.deleteMany({ where: { vs: { startsWith: "9026999" } } }));

  before(async () => {
    raw = new PrismaClient({
      adapter: new PrismaMariaDb(databaseOptions({ DATABASE_URL: url, NODE_ENV: "test" })),
    });
    gated = withTestWriteGate(raw);
    await cleanup();
    const live = await raw.sale.create({ data: sale(LIVE_YEAR, 1) });
    liveSaleId = live.id;
    const line = await raw.saleLine.create({
      data: { saleId: live.id, name: "Tričko", unitPrice: 100, quantity: 1, lineTotal: 100 },
    });
    liveLineId = line.id;
  });

  after(async () => {
    await cleanup();
    await raw.$disconnect();
  });

  it("testovací prodejka a její řádky projdou", async () => {
    await runInTestContext(ctx, async () => {
      const s = await gated.sale.create({ data: sale(TEST_YEAR, 1) });
      await gated.saleLine.create({
        data: { saleId: s.id, name: "Tričko", unitPrice: 100, quantity: 2, lineTotal: 200 },
      });
      const changed = await gated.sale.updateMany({
        where: { id: s.id, status: "unpaid" },
        data: { status: "paid_cash", total: 200 },
      });
      assert.equal(changed.count, 1);
      await gated.saleLine.deleteMany({ where: { saleId: s.id } });
    });
  });

  it("nová testovací prodejka a její řádky v jedné transakci (první položka košíku)", async () => {
    await runInTestContext(ctx, () =>
      gated.$transaction(async (tx) => {
        const s = await tx.sale.create({ data: sale(TEST_YEAR, 5), select: { id: true } });
        await tx.saleLine.create({
          data: { saleId: s.id, name: "Startovné", unitPrice: 250, quantity: 1, lineTotal: 250 },
        });
        await tx.saleLine.createMany({
          data: [{ saleId: s.id, name: "Tričko", unitPrice: 100, quantity: 1, lineTotal: 100 }],
        });
        await tx.sale.update({ where: { id: s.id }, data: { total: 350 } });
      }),
    );
    const created = await raw.sale.findFirstOrThrow({
      where: { vs: `${TEST_YEAR}999005` },
      include: { lines: true },
    });
    assert.equal(created.lines.length, 2);
    assert.equal(created.total, 350);
  });

  it("ostrá prodejka ani její řádky v testu nejdou změnit", async () => {
    await runInTestContext(ctx, async () => {
      await assert.rejects(gated.sale.create({ data: sale(LIVE_YEAR, 2) }), TestWriteBlockedError);
      await assert.rejects(
        gated.sale.update({ where: { id: liveSaleId }, data: { status: "cancelled" } }),
        TestWriteBlockedError,
      );
      await assert.rejects(
        gated.sale.updateMany({
          where: { id: liveSaleId, status: "unpaid" },
          data: { status: "paid_cash" },
        }),
        TestWriteBlockedError,
      );
      await assert.rejects(
        gated.saleLine.create({
          data: { saleId: liveSaleId, name: "X", unitPrice: 1, quantity: 1, lineTotal: 1 },
        }),
        TestWriteBlockedError,
      );
      await assert.rejects(
        gated.saleLine.update({ where: { id: liveLineId }, data: { quantity: 5 } }),
        TestWriteBlockedError,
      );
      await assert.rejects(
        gated.saleLine.deleteMany({ where: { saleId: liveSaleId } }),
        TestWriteBlockedError,
      );
    });
    const live = await raw.sale.findUniqueOrThrow({
      where: { id: liveSaleId },
      include: { lines: true },
    });
    assert.equal(live.status, "unpaid");
    assert.equal(live.lines.length, 1);
    assert.equal(live.lines[0].quantity, 1);
  });

  it("po konci testu ani testovací prodejka", async () => {
    await runInTestContext({ ...ctx, readOnly: true }, async () => {
      await assert.rejects(gated.sale.create({ data: sale(TEST_YEAR, 3) }), TestWriteBlockedError);
    });
  });

  it("likvidace (deleteMany podle roku jako v cleanupTestModeRun) smaže i řádky, ostré nechá", async () => {
    const s = await raw.sale.create({ data: sale(TEST_YEAR, 4) });
    await raw.saleLine.create({
      data: { saleId: s.id, name: "Tričko", unitPrice: 100, quantity: 1, lineTotal: 100 },
    });
    await raw.sale.deleteMany({ where: { year: TEST_YEAR, vs: { startsWith: "9026999" } } });
    assert.equal(await raw.saleLine.count({ where: { saleId: s.id } }), 0);
    assert.equal(await raw.saleLine.count({ where: { saleId: liveSaleId } }), 1);
  });
});
