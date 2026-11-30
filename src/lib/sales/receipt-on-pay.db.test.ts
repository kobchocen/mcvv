/**
 * A17: po zaplacení prodejky se uloží e-mail dopsaný na detailu a odešle se účtenka
 * (`markSalePaidCash` / `markSalePaidBank` / `confirmSaleQrPaidAction` používají stejné
 * pořadí jako `applySalePaymentAndReceipt`). Přeskočeno, pokud CLUB_MERGE_DB_URL nemíří
 * na zahazovací databázi (mcvv_tmp_* / *_test) se všemi migracemi. Řádky: ostrý ročník
 * 2093 a stínový 9026 s VS …998217+; e-maily a17-uctenka-*@example.test; po testu smazáno.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@prisma/client";

import type { SessionUser } from "@/lib/auth/session";
import { databaseOptions } from "@/lib/db/options";

const url = process.env.CLUB_MERGE_DB_URL;
const throwaway = url ? /\/(mcvv_tmp_\w+|\w+_test)$/.test(new URL(url).pathname) : false;
const skip = !url ? "CLUB_MERGE_DB_URL not set" : !throwaway ? "not a throwaway database" : false;

const LIVE_YEAR = 2093;
const TEST_YEAR = 9026;
const NUMBER = 98217;
const USER_EMAIL = "a17-uctenka-user@example.test";
const MAIL_NEW = "a17-uctenka-new@example.test";
const MAIL_OLD = "a17-uctenka-old@example.test";
const MAIL_BANK = "a17-uctenka-bank@example.test";
const MAIL_QR = "a17-uctenka-qr@example.test";
const MAIL_STORED = "a17-uctenka-stored@example.test";
const MAIL_TEST = "a17-uctenka-testmode@example.test";
const MAIL_ALL = [MAIL_NEW, MAIL_OLD, MAIL_BANK, MAIL_QR, MAIL_STORED, MAIL_TEST];

describe("A17: účtenka z dopsaného e-mailu při zaplacení (database)", { skip }, () => {
  let db: PrismaClient;
  let session: SessionUser;
  let sales: typeof import("./sales");
  let offset = 0;

  const vsFor = (year: number, number: number) => `${year}9${number}`;

  const cleanup = async () => {
    const rows = await db.sale.findMany({
      where: {
        OR: [
          { year: LIVE_YEAR, number: { gte: NUMBER, lt: NUMBER + 20 } },
          { year: TEST_YEAR, number: { gte: NUMBER, lt: NUMBER + 20 } },
        ],
      },
      select: { id: true },
    });
    await db.auditLog.deleteMany({
      where: { target: { in: rows.map((row) => `sale:${row.id}`) } },
    });
    await db.sale.deleteMany({
      where: { id: { in: rows.map((row) => row.id) } },
    });
    await db.mailQueue.deleteMany({ where: { toEmail: { in: MAIL_ALL } } });
    await db.auditLog.deleteMany({ where: { actorEmail: USER_EMAIL } });
    await db.user.deleteMany({ where: { email: USER_EMAIL } });
  };

  const createSale = async (
    year: number,
    email: string | null = null,
    locale: string | null = null,
  ) => {
    const number = NUMBER + offset;
    offset += 1;
    return db.sale.create({
      data: {
        year,
        number,
        vs: vsFor(year, number),
        total: 350,
        createdByName: "Kancelář Test",
        checkoutAt: new Date(),
        email,
        locale,
        lines: { create: { name: "Startovné", unitPrice: 350, quantity: 1, lineTotal: 350 } },
      },
    });
  };

  before(async () => {
    db = new PrismaClient({
      adapter: new PrismaMariaDb(databaseOptions({ DATABASE_URL: url, NODE_ENV: "test" })),
    });
    globalThis.prisma = db;
    sales = await import("./sales");
    await cleanup();
    const user = await db.user.create({
      data: { email: USER_EMAIL, name: "Kancelář A17", role: "race_office", passwordHash: "x" },
    });
    session = { id: user.id, email: user.email, name: user.name, role: user.role };
  });

  after(async () => {
    if (!db) return;
    await cleanup();
    await db.$disconnect();
  });

  it("markSalePaidCash: uloží nově dopsaný e-mail a zařadí účtenku do fronty", async () => {
    const sale = await createSale(LIVE_YEAR);
    const outcome = await sales.applySalePaymentAndReceipt(session, sale.id, "paid_cash", {
      email: MAIL_NEW,
      locale: "en",
    });
    assert.deepEqual(outcome, { result: "ok", receipt: "ok" });
    const paid = await db.sale.findUniqueOrThrow({
      where: { id: sale.id },
      select: { status: true, email: true, locale: true, receiptSentAt: true },
    });
    assert.equal(paid.status, "paid_cash");
    assert.equal(paid.email, MAIL_NEW);
    assert.equal(paid.locale, "en");
    assert.ok(paid.receiptSentAt);
    const mails = await db.mailQueue.findMany({ where: { toEmail: MAIL_NEW } });
    assert.equal(mails.length, 1);
    assert.match(mails[0].subject, /MCVV/);
    const audit = await db.auditLog.findFirst({
      where: { action: "sale.receipt_sent", target: `sale:${sale.id}` },
    });
    assert.ok(audit);
  });

  it("markSalePaidBank: přepíše dříve uložený e-mail a pošle účtenku na nový", async () => {
    const sale = await createSale(LIVE_YEAR, MAIL_OLD, "cs");
    const outcome = await sales.applySalePaymentAndReceipt(session, sale.id, "paid_bank", {
      email: MAIL_BANK,
      locale: "de",
    });
    assert.deepEqual(outcome, { result: "ok", receipt: "ok" });
    const paid = await db.sale.findUniqueOrThrow({
      where: { id: sale.id },
      select: { status: true, email: true, locale: true },
    });
    assert.equal(paid.status, "paid_bank");
    assert.equal(paid.email, MAIL_BANK);
    assert.equal(paid.locale, "de");
    assert.equal((await db.mailQueue.findMany({ where: { toEmail: MAIL_BANK } })).length, 1);
    assert.equal((await db.mailQueue.findMany({ where: { toEmail: MAIL_OLD } })).length, 0);
  });

  it("confirmSaleQrPaidAction: uloží e-mail a odešle účtenku při ručním QR", async () => {
    const sale = await createSale(LIVE_YEAR);
    const outcome = await sales.applySalePaymentAndReceipt(session, sale.id, "paid_bank", {
      email: MAIL_QR,
      locale: "pl",
      source: "qr_manual",
    });
    assert.deepEqual(outcome, { result: "ok", receipt: "ok" });
    const paid = await db.sale.findUniqueOrThrow({
      where: { id: sale.id },
      select: { status: true, email: true, locale: true, paidByName: true },
    });
    assert.equal(paid.status, "paid_bank");
    assert.equal(paid.email, MAIL_QR);
    assert.equal(paid.locale, "pl");
    assert.equal((await db.mailQueue.findMany({ where: { toEmail: MAIL_QR } })).length, 1);
  });

  it("neplatný e-mail platbu neshodí a účtenku neodešle", async () => {
    const sale = await createSale(LIVE_YEAR, MAIL_STORED, "cs");
    const outcome = await sales.applySalePaymentAndReceipt(session, sale.id, "paid_cash", {
      email: "neni-platny-email",
      locale: "en",
    });
    assert.deepEqual(outcome, { result: "ok", receipt: "invalid_email" });
    const paid = await db.sale.findUniqueOrThrow({
      where: { id: sale.id },
      select: { status: true, email: true, locale: true, receiptSentAt: true },
    });
    assert.equal(paid.status, "paid_cash");
    assert.equal(paid.email, MAIL_STORED);
    assert.equal(paid.locale, "cs");
    assert.equal(paid.receiptSentAt, null);
    assert.equal((await db.mailQueue.findMany({ where: { toEmail: MAIL_STORED } })).length, 0);
  });

  it("prázdné pole použije už uložený e-mail a účtenku odešle", async () => {
    const sale = await createSale(LIVE_YEAR, MAIL_STORED, "uk");
    const outcome = await sales.applySalePaymentAndReceipt(session, sale.id, "paid_cash", {
      email: "",
      locale: "",
    });
    assert.deepEqual(outcome, { result: "ok", receipt: "ok" });
    const paid = await db.sale.findUniqueOrThrow({
      where: { id: sale.id },
      select: { email: true, locale: true },
    });
    assert.equal(paid.email, MAIL_STORED);
    assert.equal(paid.locale, "uk");
    assert.equal((await db.mailQueue.findMany({ where: { toEmail: MAIL_STORED } })).length, 1);
  });

  it("testovací režim 9026 e-mail uloží, ale do fronty ho nezařadí", async () => {
    const sale = await createSale(TEST_YEAR);
    const outcome = await sales.applySalePaymentAndReceipt(session, sale.id, "paid_cash", {
      email: MAIL_TEST,
      locale: "cs",
    });
    assert.deepEqual(outcome, { result: "ok", receipt: "ok" });
    const paid = await db.sale.findUniqueOrThrow({
      where: { id: sale.id },
      select: { status: true, email: true, receiptSentAt: true },
    });
    assert.equal(paid.status, "paid_cash");
    assert.equal(paid.email, MAIL_TEST);
    assert.ok(paid.receiptSentAt);
    assert.equal((await db.mailQueue.findMany({ where: { toEmail: MAIL_TEST } })).length, 0);
  });
});
