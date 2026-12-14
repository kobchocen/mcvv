/**
 * Integration test of the quick finish entry (Ruční časy) against a real MariaDB: paper clock time
 * → race time (incl. organizers' own zero), overwrite without a reason (default reason "papír",
 * audit from/to), "Zpět" (restore the previous value / delete) and the `expected` guard.
 * Skipped unless CLUB_MERGE_DB_URL points to a throwaway database (name mcvv_tmp_* or *_test)
 * with all migrations applied. Rows use edition 2092, category '~' and runner ids 2092….
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@prisma/client";

import type { SessionUser } from "@/lib/auth/session";
import { databaseOptions } from "@/lib/db/options";

import type { RaceContext } from "./race-context";
import { FINISH_SPLIT } from "./stations";

const url = process.env.CLUB_MERGE_DB_URL;
const throwaway = url ? /\/(mcvv_tmp_\w+|\w+_test)$/.test(new URL(url).pathname) : false;
const skip = !url ? "CLUB_MERGE_DB_URL not set" : !throwaway ? "not a throwaway database" : false;

const YEAR = 2092;
const CAT = "~";
const CLUB = "QFN";
const MARK = "quickfinish-test@example.invalid";
const runnerId = (n: number) => `${YEAR}${String(n).padStart(4, "0")}`;

describe("quick finish entry (database)", { skip }, () => {
  let db: PrismaClient;
  let lib: typeof import("./quick-finish");
  let actor: SessionUser;
  const ctx = {
    year: YEAR,
    zero: new Date("2026-12-06T09:15:00.000Z"), // 10:15 SEČ
    intervalS: 15,
    secondStartFrom: 601,
    organizerShiftSeconds: -9000, // pořadatelé 7:45
  } as RaceContext;

  before(async () => {
    db = new PrismaClient({
      adapter: new PrismaMariaDb(databaseOptions({ DATABASE_URL: url, NODE_ENV: "test" })),
    });
    globalThis.prisma = db;
    lib = await import("./quick-finish");
    await cleanup();
    await db.category.create({
      data: {
        id: CAT,
        name: "T rychlý zápis",
        age: 0,
        sort: 96,
        sex: "M",
        record: 0,
        entryFee: 0,
        bibFrom: 1,
        bibTo: 999,
      },
    });
    await db.club.create({ data: { id: CLUB, year: YEAR, name: "Test" } });
    await db.registration.create({ data: { year: YEAR, id: 1 } });
    const bibs = [3, 50];
    await db.runner.createMany({
      data: bibs.map((bib) => ({ id: runnerId(bib), name: `Test ${bib}` })),
    });
    await db.registrationLine.createMany({
      data: bibs.map((bib) => ({
        year: YEAR,
        runnerId: runnerId(bib),
        registrationId: 1,
        categoryId: CAT,
        clubId: CLUB,
        bib,
        entryFee: 0,
      })),
    });
    const user = await db.user.create({
      data: {
        email: `admin+${MARK}`,
        passwordHash: "testhash-quickfinish".padEnd(60, "x"),
        name: "Test Admin",
        role: "admin",
        emailVerified: new Date(),
      },
    });
    actor = { id: user.id, email: user.email, name: user.name, role: "admin" };
  });

  after(async () => {
    if (!db) return;
    await cleanup();
    await db.$disconnect();
  });

  async function cleanup() {
    await db.auditLog.deleteMany({ where: { target: { startsWith: `split:${YEAR}:` } } });
    await db.splitEntry.deleteMany({ where: { year: YEAR } });
    await db.split.deleteMany({ where: { year: YEAR } });
    await db.startCheckEntry.deleteMany({ where: { year: YEAR } });
    await db.startCheck.deleteMany({ where: { year: YEAR } });
    await db.registrationLine.deleteMany({ where: { year: YEAR } });
    await db.registration.deleteMany({ where: { year: YEAR } });
    await db.runner.deleteMany({ where: { id: { startsWith: String(YEAR) } } });
    await db.club.deleteMany({ where: { year: YEAR } });
    await db.category.deleteMany({ where: { id: CAT } });
    await db.user.deleteMany({ where: { email: { contains: MARK } } });
  }

  const finish = (bib: number) =>
    db.split.findFirst({ where: { year: YEAR, bib, split: FINISH_SPLIT } });
  const audits = (bib: number) =>
    db.auditLog.findMany({
      where: { target: `split:${YEAR}:${FINISH_SPLIT}:${bib}` },
      orderBy: { id: "asc" },
    });

  it("writes a new finish time from the paper clock time, with the default reason", async () => {
    const result = await lib.quickFinishSave({ ctx, actor, bib: "50", clock: "10.53.06" });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.entry.time, 10 * 3600 + 53 * 60 + 6 - (10 * 3600 + 15 * 60 + 49 * 15));
    assert.equal(result.entry.previous, null);
    assert.equal(result.entry.name, "Test 50");
    assert.equal(result.entry.unknownBib, false);
    assert.equal((await finish(50))?.time, result.entry.time);
    const entry = await db.splitEntry.findFirst({
      where: { year: YEAR, bib: 50, split: FINISH_SPLIT, outcome: "applied" },
    });
    assert.equal(entry?.source, "admin");
    assert.equal(entry?.note, "papír");
    const [audit] = await audits(50);
    assert.equal(audit.action, "raceday.split_set");
  });

  it("uses the organizers' own zero for bibs 1–40", async () => {
    const result = await lib.quickFinishSave({ ctx, actor, bib: "3", clock: "8:12:06" });
    assert.equal(result.ok && result.entry.time, 1596);
  });

  it("overwrites an existing time without asking for a reason and keeps from/to in the audit", async () => {
    const before = (await finish(50))!.time;
    const result = await lib.quickFinishSave({ ctx, actor, bib: "50", clock: "10:54:00" });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.entry.previous, before);
    assert.ok(result.entry.time > before);
    const rows = await audits(50);
    const detail = rows.at(-1)!.detail as { from: number; to: number; reason: string };
    assert.deepEqual(
      { from: detail.from, to: detail.to, reason: detail.reason },
      { from: before, to: result.entry.time, reason: "papír" },
    );
    const same = await lib.quickFinishSave({ ctx, actor, bib: "50", clock: "10:54:00" });
    assert.equal(same.ok && same.entry.unchanged, true);
  });

  it("Zpět restores the previous value, deletes a first entry and respects the guard", async () => {
    const first = await lib.quickFinishSave({ ctx, actor, bib: "50", clock: "10:55:00" });
    assert.ok(first.ok);
    if (!first.ok) return;
    const guarded = await lib.quickFinishUndo({
      ctx,
      actor,
      bib: 50,
      current: first.entry.time + 1,
      previous: first.entry.previous,
    });
    assert.deepEqual(guarded, { ok: false, error: "changed" });
    const undone = await lib.quickFinishUndo({
      ctx,
      actor,
      bib: 50,
      current: first.entry.time,
      previous: first.entry.previous,
    });
    assert.deepEqual(undone, { ok: true });
    assert.equal((await finish(50))?.time, first.entry.previous);
    const last = (await audits(50)).at(-1)!.detail as { reason: string; to: number };
    assert.equal(last.reason, "zpět (rychlý zápis)");
    assert.equal(last.to, first.entry.previous);

    // Číslo 3 mělo první zápis (previous = null) → Zpět čas smaže.
    const t3 = (await finish(3))!.time;
    const del = await lib.quickFinishUndo({ ctx, actor, bib: 3, current: t3, previous: null });
    assert.deepEqual(del, { ok: true });
    assert.equal(await finish(3), null);
    const gone = await lib.quickFinishUndo({ ctx, actor, bib: 3, current: t3, previous: null });
    assert.deepEqual(gone, { ok: false, error: "missing" });
  });

  it("warns (without blocking) about a bib outside the start list and about wrong order", async () => {
    const unknown = await lib.quickFinishSave({ ctx, actor, bib: "77", clock: "10:59:00" });
    assert.ok(unknown.ok && unknown.entry.unknownBib && unknown.entry.name === null);
    assert.ok((await finish(77)) !== null);
    // Mezičas 1 pozdější než cíl → pořadí nesedí.
    await db.split.create({
      data: { year: YEAR, bib: 50, split: "1", time: 5000, created: new Date(), author: "web" },
    });
    const order = await lib.quickFinishSave({ ctx, actor, bib: "50", clock: "10:56:00" });
    assert.ok(order.ok && order.entry.orderProblem);
  });

  it("rejects a bad bib or time without writing", async () => {
    assert.deepEqual(await lib.quickFinishSave({ ctx, actor, bib: "x", clock: "10:55:00" }), {
      ok: false,
      error: "bib",
    });
    assert.deepEqual(await lib.quickFinishSave({ ctx, actor, bib: "50", clock: "9:00" }), {
      ok: false,
      error: "time",
    });
  });
});
