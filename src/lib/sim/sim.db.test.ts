/**
 * Integrační hlídač zpětné simulace proti skutečné MySQL / MariaDB: načtení ročníku a snímky
 * v celém průběhu simulace nezmění v databázi ani jeden řádek (CHECKSUM TABLE všech tabulek
 * před a po) a pokus o zápis v kontextu simulace brána odmítne. Přeskočeno, dokud SIM_DB_URL
 * neukazuje na odhozenou databázi (název mcvv_tmp_* nebo *_test) s mezičasy aspoň jednoho
 * ročníku.
 */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@prisma/client";

import { databaseOptions } from "@/lib/db/options";

const url = process.env.SIM_DB_URL;
const throwaway = url ? /\/(mcvv_tmp_\w+|\w+_test)$/.test(new URL(url).pathname) : false;
const skip = !url ? "SIM_DB_URL not set" : !throwaway ? "not a throwaway database" : false;

describe("simulace nezapisuje (database)", { skip }, () => {
  let db: PrismaClient | null = null;

  after(async () => {
    await db?.$disconnect();
    const { prisma } = await import("@/lib/db/client");
    await prisma.$disconnect();
  });

  it("celá simulace ročníku nezmění žádnou tabulku", async () => {
    process.env.DATABASE_URL = url;
    db = new PrismaClient({
      adapter: new PrismaMariaDb(databaseOptions({ DATABASE_URL: url, NODE_ENV: "test" })),
    });
    const checksum = async () => {
      const tables = await db!.$queryRawUnsafe<{ t: string }[]>(
        "SELECT table_name AS t FROM information_schema.tables " +
          "WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' ORDER BY table_name",
      );
      const rows = await db!.$queryRawUnsafe<{ Table: string; Checksum: unknown }[]>(
        "CHECKSUM TABLE " + tables.map((row) => "\x60" + row.t + "\x60").join(", "),
      );
      return rows.map((row) => row.Table + "=" + String(row.Checksum)).join("\n");
    };
    const before = await checksum();

    const { simAvailableYears, loadSimRaw } = await import("./data");
    const { buildSimOnline, buildSimSpeaker, prepareSim, simVirtualEndMs } =
      await import("./snapshot-core");
    const { runInSimContext, SimWriteBlockedError } = await import("./context");
    const { prisma } = await import("@/lib/db/client");

    const years = await simAvailableYears();
    assert.ok(years.length > 0, "databáze nemá žádný ročník s cíli");
    const raw = await loadSimRaw(years[0]);
    assert.ok(raw);
    const prep = prepareSim(raw);
    const end = simVirtualEndMs(prep);
    assert.ok(end !== null && end > raw.zeroMs);
    let finishes = 0;
    for (let t = raw.zeroMs - 3 * 3600_000; t <= end; t += 60_000) {
      const nowS = Math.floor(t / 1000);
      buildSimSpeaker(prep, nowS);
      finishes = buildSimOnline(prep, nowS).runners.filter((r) => r.fin != null).length;
    }
    assert.ok(finishes > 0, "na konci simulace nikdo v cíli");

    await runInSimContext({ year: raw.year }, async () => {
      await assert.rejects(
        prisma.setting.create({ data: { key: "sim_guard_probe", text: "x" } }),
        SimWriteBlockedError,
      );
      await assert.rejects(
        prisma.$executeRawUnsafe("DELETE FROM mcvv_split WHERE rok = 1"),
        SimWriteBlockedError,
      );
    });

    assert.equal(await checksum(), before);
  });
});
