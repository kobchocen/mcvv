/**
 * A7 (MD-49 bod 17) proti skutečné MariaDB: ruční potvrzení platby QR v pokladně a pozdější
 * dopárování platby z Fio. Přeskočeno, pokud CLUB_MERGE_DB_URL nemíří na zahazovací databázi
 * (mcvv_tmp_* / *_test) se všemi migracemi. Řádky: ostrý ročník 2093 a stínový 9026 s VS
 * …998001, pohyby s fio_id 9093998001+; vše se po testu smaže.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@prisma/client";

import type { SessionUser } from "@/lib/auth/session";
import { databaseOptions } from "@/lib/db/options";
import type { FioTransaction } from "@/lib/payments/fio";

const url = process.env.CLUB_MERGE_DB_URL;
const throwaway = url ? /\/(mcvv_tmp_\w+|\w+_test)$/.test(new URL(url).pathname) : false;
const skip = !url ? "CLUB_MERGE_DB_URL not set" : !throwaway ? "not a throwaway database" : false;

const LIVE_YEAR = 2093;
const TEST_YEAR = 9026;
const NUMBER = 98001;
const USER_EMAIL = "qr-manual-test@example.test";
const FIO_IDS = [BigInt("9093998001"), BigInt("9093998002")];

describe("A7: ruční potvrzení platby QR (database)", { skip }, () => {
  let db: PrismaClient;
  let session: SessionUser;
  let sales: typeof import("./sales");
  let job: typeof import("@/lib/payments/job");

  const vs = (year: number) => `${year}9${NUMBER}`;
  const createSale = (year: number) =>
    db.sale.create({
      data: {
        year,
        number: NUMBER,
        vs: vs(year),
        total: 350,
        createdByName: "Kancelář Test",
        checkoutAt: new Date(),
      },
    });
  const fioTx = (fioId: bigint, amount = 350): FioTransaction => ({
    fioId,
    date: "2093-12-06",
    amount,
    currency: "CZK",
    vs: vs(LIVE_YEAR),
    counterAccount: "123/0100",
    counterName: "Zákazník Test",
    message: null,
    raw: {},
  });

  const cleanup = async () => {
    const rows = await db.sale.findMany({
      where: { vs: { in: [vs(LIVE_YEAR), vs(TEST_YEAR)] } },
      select: { id: true },
    });
    await db.auditLog.deleteMany({
      where: { target: { in: rows.map((row) => `sale:${row.id}`) } },
    });
    await db.sale.deleteMany({ where: { vs: { in: [vs(LIVE_YEAR), vs(TEST_YEAR)] } } });
    await db.bankTx.deleteMany({ where: { fioId: { in: FIO_IDS } } });
    await db.auditLog.deleteMany({ where: { actorEmail: USER_EMAIL } });
    await db.user.deleteMany({ where: { email: USER_EMAIL } });
  };

  before(async () => {
    db = new PrismaClient({
      adapter: new PrismaMariaDb(databaseOptions({ DATABASE_URL: url, NODE_ENV: "test" })),
    });
    globalThis.prisma = db;
    sales = await import("./sales");
    job = await import("@/lib/payments/job");
    await cleanup();
    const user = await db.user.create({
      data: { email: USER_EMAIL, name: "Kancelář QR", role: "race_office", passwordHash: "x" },
    });
    session = { id: user.id, email: user.email, name: user.name, role: user.role };
  });

  after(async () => {
    await cleanup();
    await db.$disconnect();
  });

  it("potvrzení zapíše kdo a kdy, audit sale.paid_qr_manual; platba z Fio se jen dopáruje", async () => {
    const sale = await createSale(LIVE_YEAR);
    assert.equal(
      await sales.applySaleStatusChange(session, sale.id, "paid_bank", undefined, "qr_manual"),
      "ok",
    );
    const paid = await db.sale.findUniqueOrThrow({ where: { id: sale.id } });
    assert.equal(paid.status, "paid_bank");
    assert.equal(paid.paidByName, "Kancelář QR");
    assert.equal(paid.paidById, session.id);
    assert.ok(paid.paidAt);
    assert.equal(paid.bankTxId, null);
    const audit = await db.auditLog.findMany({ where: { target: `sale:${sale.id}` } });
    assert.deepEqual(
      audit.map((row) => row.action),
      ["sale.paid_qr_manual"],
    );
    assert.equal(audit[0].actorEmail, USER_EMAIL);

    // druhé potvrzení už neprojde
    assert.equal(
      await sales.applySaleStatusChange(session, sale.id, "paid_bank", undefined, "qr_manual"),
      "not_unpaid",
    );

    // platba dorazí z Fio: připojí se k prodejce, nespadne mezi „už zaplaceno“
    assert.equal(
      await job.processTransaction(fioTx(FIO_IDS[0]), LIVE_YEAR, { dryRun: false }),
      "matched",
    );
    const linked = await db.sale.findUniqueOrThrow({ where: { id: sale.id } });
    const tx = await db.bankTx.findUniqueOrThrow({ where: { fioId: FIO_IDS[0] } });
    assert.equal(linked.bankTxId, tx.id);
    assert.equal(linked.paidByName, "Kancelář QR");
    assert.equal(tx.status, "matched");
    assert.equal(tx.reason, "sale_manual");

    // další platba na tutéž prodejku = možný duplikát k ruční kontrole
    assert.equal(
      await job.processTransaction(fioTx(FIO_IDS[1]), LIVE_YEAR, { dryRun: false }),
      "unmatched",
    );
    const dup = await db.bankTx.findUniqueOrThrow({ where: { fioId: FIO_IDS[1] } });
    assert.equal(dup.reason, "sale_paid");
  });

  it("funguje i pro testovací prodejku stínového ročníku 9026", async () => {
    const sale = await createSale(TEST_YEAR);
    assert.equal(
      await sales.applySaleStatusChange(session, sale.id, "paid_bank", undefined, "qr_manual"),
      "ok",
    );
    const paid = await db.sale.findUniqueOrThrow({ where: { id: sale.id } });
    assert.equal(paid.status, "paid_bank");
    const audit = await db.auditLog.findFirstOrThrow({ where: { target: `sale:${sale.id}` } });
    assert.equal(audit.action, "sale.paid_qr_manual");
    assert.deepEqual((audit.detail as { onsite?: unknown }).onsite, { test: true, paid: 0 });
  });

  it("otevřený košík (bez K platbě) ručně potvrdit nejde", async () => {
    await db.sale.deleteMany({ where: { vs: vs(TEST_YEAR) } });
    const open = await db.sale.create({
      data: {
        year: TEST_YEAR,
        number: NUMBER,
        vs: vs(TEST_YEAR),
        total: 350,
        createdByName: "Kancelář Test",
      },
    });
    assert.equal(
      await sales.applySaleStatusChange(session, open.id, "paid_bank", undefined, "qr_manual"),
      "not_closed",
    );
  });
});
