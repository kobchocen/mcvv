/**
 * Integration test: lookup of finish delete targets (MD-49).
 * Skipped unless CLUB_MERGE_DB_URL points to a throwaway database (name mcvv_tmp_* or *_test)
 * with the finish tables available. Rows use edition 2092 and are removed after.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@prisma/client";

import { databaseOptions } from "@/lib/db/options";

import { finishDeletesForbidden } from "./finish-access";

const url = process.env.CLUB_MERGE_DB_URL;
const throwaway = url ? /\/(mcvv_tmp_\w+|\w+_test)$/.test(new URL(url).pathname) : false;
const skip = !url ? "CLUB_MERGE_DB_URL not set" : !throwaway ? "not a throwaway database" : false;

const YEAR = 2092;
const PUNCH_KEY = "finish-del-test-punch-aaaaaaaaaaaa";
const BIB_KEY = "finish-del-test-bib-bbbbbbbbbbbb";
const OTHER_YEAR_KEY = "finish-del-test-other-year-cccc";

describe("finish delete targets (database)", { skip }, () => {
  let db: PrismaClient;
  let loadFinishDeleteTargets: typeof import("./finish").loadFinishDeleteTargets;

  before(async () => {
    db = new PrismaClient({
      adapter: new PrismaMariaDb(databaseOptions({ DATABASE_URL: url, NODE_ENV: "test" })),
    });
    globalThis.prisma = db;
    ({ loadFinishDeleteTargets } = await import("./finish"));
    await cleanup();
    const now = new Date("2026-12-06T11:00:00+01:00");
    await db.finishPunch.create({
      data: {
        entryKey: PUNCH_KEY,
        year: YEAR,
        punchedAt: now,
        source: "watch",
      },
    });
    await db.finishBib.create({
      data: {
        entryKey: BIB_KEY,
        year: YEAR,
        bib: 12,
        readAt: now,
        sortKey: now.getTime(),
        source: "bibs",
      },
    });
    await db.finishPunch.create({
      data: {
        entryKey: OTHER_YEAR_KEY,
        year: YEAR + 1,
        punchedAt: now,
        source: "watch",
      },
    });
  });

  after(async () => {
    await cleanup();
    await db.$disconnect();
  });

  async function cleanup() {
    await db.finishPunch.deleteMany({
      where: { entryKey: { in: [PUNCH_KEY, OTHER_YEAR_KEY] } },
    });
    await db.finishBib.deleteMany({ where: { entryKey: BIB_KEY } });
  }

  it("classifies punch and bib in the year and ignores other years", async () => {
    const targets = await loadFinishDeleteTargets(
      [PUNCH_KEY, BIB_KEY, OTHER_YEAR_KEY, "finish-del-test-missing"],
      YEAR,
    );
    assert.equal(targets.get(PUNCH_KEY), "punch");
    assert.equal(targets.get(BIB_KEY), "bib");
    assert.equal(targets.has(OTHER_YEAR_KEY), false);
    assert.equal(targets.has("finish-del-test-missing"), false);
    const del = (target: string) => ({
      kind: "delete" as const,
      id: "11111111-1111-4111-8111-111111111111",
      target,
    });
    assert.equal(finishDeletesForbidden("watch", [del(PUNCH_KEY)], targets), false);
    assert.equal(finishDeletesForbidden("watch", [del(BIB_KEY)], targets), true);
    assert.equal(finishDeletesForbidden("bibs", [del(BIB_KEY)], targets), false);
    assert.equal(finishDeletesForbidden("bibs", [del(PUNCH_KEY)], targets), true);
    assert.equal(finishDeletesForbidden("both", [del(PUNCH_KEY), del(BIB_KEY)], targets), false);
  });
});
