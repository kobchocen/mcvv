/**
 * Integration test: operace nad frontou stanice Čísla (MD-100) – duplikace a smazání času,
 * posun čísla (prohození / prázdné číslo před poslední), idempotence a audit.
 * Skipped unless CLUB_MERGE_DB_URL points to a throwaway database (name mcvv_tmp_* or *_test)
 * with the finish tables available. Rows use edition 2093 and are removed after.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";

import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@prisma/client";

import { databaseOptions } from "@/lib/db/options";

const url = process.env.CLUB_MERGE_DB_URL;
const throwaway = url ? /\/(mcvv_tmp_\w+|\w+_test)$/.test(new URL(url).pathname) : false;
const skip = !url ? "CLUB_MERGE_DB_URL not set" : !throwaway ? "not a throwaway database" : false;

const YEAR = 2093;
const ZERO = new Date("2093-12-06T10:15:00+01:00");
const PLAN = {
  year: YEAR,
  zero: ZERO,
  intervalS: 15,
  secondStartFrom: 601,
  organizerShiftSeconds: 0,
};
const ACTOR = { id: null, email: "cil-test@example.invalid", role: "admin" } as const;
const NOW = new Date(ZERO.getTime() + 30 * 60_000);
const T = ZERO.getTime() + 20 * 60_000;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("finish Čísla queue operations (database)", { skip }, () => {
  let db: PrismaClient;
  let applyFinishOps: typeof import("./finish").applyFinishOps;
  let loadFinishState: typeof import("./finish").loadFinishState;

  before(async () => {
    db = new PrismaClient({
      adapter: new PrismaMariaDb(databaseOptions({ DATABASE_URL: url, NODE_ENV: "test" })),
    });
    globalThis.prisma = db;
    ({ applyFinishOps, loadFinishState } = await import("./finish"));
  });

  after(async () => {
    await cleanup();
    await db.$disconnect();
  });

  async function cleanup() {
    await db.finishPunch.deleteMany({ where: { year: YEAR } });
    await db.finishBib.deleteMany({ where: { year: YEAR } });
    const audits = await db.auditLog.findMany({
      where: { target: `year:${YEAR}` },
      select: { id: true },
    });
    await db.auditMeta.deleteMany({ where: { auditId: { in: audits.map((a) => a.id) } } });
    await db.auditLog.deleteMany({ where: { target: `year:${YEAR}` } });
  }

  /** 4 časy (p1…p4 po 10 s) a 3 čísla (b1…b3) v pořadí 101, 102, 103. */
  beforeEach(async () => {
    await cleanup();
    for (let i = 1; i <= 4; i += 1) {
      await db.finishPunch.create({
        data: {
          entryKey: `q-punch-${i}`,
          year: YEAR,
          punchedAt: new Date(T + i * 10_000),
          source: "watch",
        },
      });
    }
    for (let i = 1; i <= 3; i += 1) {
      await db.finishBib.create({
        data: {
          entryKey: `q-bib-${i}`,
          year: YEAR,
          bib: 100 + i,
          readAt: new Date(T + i * 10_000),
          sortKey: T + i * 10_000,
          source: "bibs",
        },
      });
    }
  });

  const run = (...ops: Parameters<typeof applyFinishOps>[0][number][]) =>
    applyFinishOps(ops, PLAN, ACTOR, NOW);
  const order = async () => {
    const state = await loadFinishState(PLAN);
    return state.pairs.map((pair) => [
      pair.bib?.bib ?? null,
      pair.punch ? (pair.punch.punchedAt - T) / 1000 : null,
    ]);
  };
  const audits = () =>
    db.auditLog.findMany({
      where: { target: `year:${YEAR}`, action: "raceday.finish_correction" },
      orderBy: { id: "asc" },
    });

  it("delete-punch soft-deletes the time, re-pairs the later bibs, is idempotent and audited", async () => {
    const op = { kind: "delete-punch", id: uuid(1), target: "q-punch-2" } as const;
    assert.deepEqual(await run(op), [{ id: uuid(1), outcome: "applied" }]);
    const row = await db.finishPunch.findUniqueOrThrow({ where: { entryKey: "q-punch-2" } });
    assert.equal(row.deleted, true);
    assert.deepEqual(await order(), [
      [101, 10],
      [102, 30],
      [103, 40],
    ]);
    assert.deepEqual(await run(op), [{ id: uuid(1), outcome: "duplicate" }]);
    // číslo (cizí typ zápisu) se tímto operátorem smazat nedá
    assert.deepEqual(await run({ kind: "delete-punch", id: uuid(2), target: "q-bib-1" }), [
      { id: uuid(2), outcome: "missing" },
    ]);
    assert.equal(
      (await db.finishBib.findUniqueOrThrow({ where: { entryKey: "q-bib-1" } })).deleted,
      false,
    );
    const logged = await audits();
    assert.equal(logged.length, 1);
    assert.equal((logged[0].detail as { kind: string; via: string }).kind, "delete-punch");
    assert.equal((logged[0].detail as { via: string }).via, "station");
  });

  it("duplicate-punch adds a time with the same instant right after the original", async () => {
    const op = { kind: "duplicate-punch", id: uuid(3), target: "q-punch-1" } as const;
    assert.deepEqual(await run(op), [{ id: uuid(3), outcome: "applied" }]);
    const copy = await db.finishPunch.findUniqueOrThrow({ where: { entryKey: uuid(3) } });
    const original = await db.finishPunch.findUniqueOrThrow({ where: { entryKey: "q-punch-1" } });
    assert.equal(copy.punchedAt.getTime(), original.punchedAt.getTime());
    assert.equal(copy.source, "dup");
    assert.equal(copy.deleted, false);
    // číslo 102 padne na kopii, 103 na původní druhý čas; poslední čas zůstane bez čísla
    assert.deepEqual(await order(), [
      [101, 10],
      [102, 10],
      [103, 20],
      [null, 30],
      [null, 40],
    ]);
    // opakované odeslání nic nezdvojí
    assert.deepEqual(await run(op), [{ id: uuid(3), outcome: "duplicate" }]);
    assert.equal(await db.finishPunch.count({ where: { year: YEAR } }), 5);
    // smazaný čas se duplikovat nedá, neexistující je „missing“
    await run({ kind: "delete-punch", id: uuid(4), target: "q-punch-4" });
    assert.deepEqual(await run({ kind: "duplicate-punch", id: uuid(5), target: "q-punch-4" }), [
      { id: uuid(5), outcome: "rejected", note: "deleted" },
    ]);
    assert.deepEqual(await run({ kind: "duplicate-punch", id: uuid(6), target: "nope" }), [
      { id: uuid(6), outcome: "missing" },
    ]);
    assert.equal((await audits()).length, 2);
  });

  it("shift-bib swaps two bibs, times stay, and a replay does not swap back", async () => {
    const up = { kind: "shift-bib", id: uuid(7), target: "q-bib-2", direction: "later" } as const;
    assert.deepEqual(await run(up), [{ id: uuid(7), outcome: "applied" }]);
    assert.deepEqual(await order(), [
      [101, 10],
      [103, 20],
      [102, 30],
      [null, 40],
    ]);
    assert.deepEqual(await run(up), [{ id: uuid(7), outcome: "duplicate" }]);
    assert.deepEqual(
      (await order()).map((row) => row[0]),
      [101, 103, 102, null],
    );
    const down = {
      kind: "shift-bib",
      id: uuid(8),
      target: "q-bib-2",
      direction: "earlier",
    } as const;
    assert.deepEqual(await run(down), [{ id: uuid(8), outcome: "applied" }]);
    assert.deepEqual(
      (await order()).map((row) => row[0]),
      [101, 102, 103, null],
    );
    assert.equal((await audits()).length, 2);
  });

  it("shift-bib refuses the edges, a deleted bib and a punch key", async () => {
    assert.deepEqual(
      await run({ kind: "shift-bib", id: uuid(9), target: "q-bib-1", direction: "earlier" }),
      [{ id: uuid(9), outcome: "rejected", note: "edge" }],
    );
    // poslední číslo, ale čas bez čísla existuje (4. čas): to je „insert-blank“, ne okraj
    assert.deepEqual(
      await run({ kind: "shift-bib", id: uuid(10), target: "q-punch-1", direction: "later" }),
      [{ id: uuid(10), outcome: "missing" }],
    );
    await db.finishBib.update({ where: { entryKey: "q-bib-3" }, data: { deleted: true } });
    assert.deepEqual(
      await run({ kind: "shift-bib", id: uuid(11), target: "q-bib-3", direction: "later" }),
      [{ id: uuid(11), outcome: "rejected", note: "deleted" }],
    );
    assert.equal((await audits()).length, 0);
  });

  it("shift-bib moves the last bib onto a time without a bib by inserting a blank before it", async () => {
    const op = { kind: "shift-bib", id: uuid(12), target: "q-bib-3", direction: "later" } as const;
    assert.deepEqual(await run(op), [{ id: uuid(12), outcome: "applied" }]);
    const blank = await db.finishBib.findUniqueOrThrow({ where: { entryKey: uuid(12) } });
    assert.equal(blank.bib, null);
    assert.equal(blank.source, "bibs");
    // 103 se posunulo na 4. čas, prázdné číslo drží jeho původní místo
    assert.deepEqual(await order(), [
      [101, 10],
      [102, 20],
      [null, 30],
      [103, 40],
    ]);
    assert.deepEqual(await run(op), [{ id: uuid(12), outcome: "duplicate" }]);
    assert.equal(await db.finishBib.count({ where: { year: YEAR } }), 4);
    // všechny časy mají číslo → další posun nahoru už není kam
    assert.deepEqual(
      await run({ kind: "shift-bib", id: uuid(13), target: "q-bib-3", direction: "later" }),
      [{ id: uuid(13), outcome: "rejected", note: "edge" }],
    );
  });

  it("plain delete of a bib without a punch still works for a server record", async () => {
    // čtvrté číslo bez kliku: zápis ze serveru se maže běžným `delete` (soft-delete)
    await db.finishBib.create({
      data: {
        entryKey: "q-bib-4",
        year: YEAR,
        bib: 104,
        readAt: new Date(T + 40_000),
        sortKey: T + 40_000,
        source: "bibs",
      },
    });
    await db.finishPunch.update({ where: { entryKey: "q-punch-4" }, data: { deleted: true } });
    assert.deepEqual(await run({ kind: "delete", id: uuid(14), target: "q-bib-4" }), [
      { id: uuid(14), outcome: "applied" },
    ]);
    assert.deepEqual(await order(), [
      [101, 10],
      [102, 20],
      [103, 30],
    ]);
  });
});
