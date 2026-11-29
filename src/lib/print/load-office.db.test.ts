/**
 * Integrační test podkladů sekce Tisky (MD-47) proti skutečné MariaDB.
 * Spustí se jen s CLUB_MERGE_DB_URL na zahazovací databázi (mcvv_tmp_* / *_test), která je
 * zároveň DATABASE_URL (loadery používají sdílený Prisma klient). Ročník 99 / rok 2099, po
 * testu se data mažou.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

const url = process.env.CLUB_MERGE_DB_URL;
const throwaway = url ? /\/(mcvv_tmp_\w+|\w+_test)$/.test(new URL(url).pathname) : false;
const skip = !url
  ? "CLUB_MERGE_DB_URL not set"
  : !throwaway
    ? "not a throwaway database"
    : process.env.DATABASE_URL !== url
      ? "DATABASE_URL must equal CLUB_MERGE_DB_URL"
      : false;

const YEAR = 2099;
const CATEGORIES = [
  ["A", "muži", 0, 1, "M"],
  ["B", "muži nad 40 let", 40, 2, "M"],
  ["F", "ženy", 0, 6, "F"],
  ["G", "ženy nad 40 let", 40, 7, "F"],
  ["J", "žáci", 14, 10, "M"],
] as const;

describe("office prints loaders (database)", { skip }, () => {
  let db: typeof import("@/lib/db/client").prisma;
  let inserted: string[] = [];

  before(async () => {
    ({ prisma: db } = await import("@/lib/db/client"));
    await cleanup();
    const existing = new Set(
      (await db.category.findMany({ select: { id: true } })).map((c) => c.id),
    );
    inserted = [];
    for (const [id, name, age, sort, sex] of CATEGORIES) {
      if (existing.has(id)) continue;
      await db.category.create({
        data: { id, name, age, sort, sex, record: 0, entryFee: 200, bibFrom: 1, bibTo: 99 },
      });
      inserted.push(id);
    }
    await db.edition.create({
      data: {
        id: 99,
        date: new Date(Date.UTC(YEAR, 11, 6)),
        finAdult1: 3000,
        finAdult2: 2000,
        finAdult3: 1000,
        finAdult4: 500,
        finAdult5: 200,
        finVet1: 500,
        finVet2: 300,
        finVet3: 200,
      },
    });
    await db.runner.createMany({
      data: [
        { id: "19750101", name: "Zz Švadlena Pavel" },
        { id: "19800102", name: "Zz Čermáková Žofie" },
      ],
    });
    await db.club.create({ data: { id: "ZZT", year: YEAR, name: "K.O.B. Choceň (test)" } });
    await db.registration.create({
      data: { year: YEAR, id: 7, name: "Testovací klub", email: "t@example.cz", status: 2 },
    });
    await db.registrationLine.createMany({
      data: [
        {
          year: YEAR,
          registrationId: 7,
          runnerId: "19750101",
          clubId: "ZZT",
          categoryId: "B",
          bib: 401,
          entryFee: 200,
        },
        {
          year: YEAR,
          registrationId: 7,
          runnerId: "19800102",
          clubId: "ZZT",
          categoryId: "F",
          entryFee: 200,
        },
      ],
    });
    await db.payment.create({ data: { year: YEAR, registrationId: "7", amount: 200 } });
  });

  after(async () => {
    await cleanup();
    if (inserted.length) await db.category.deleteMany({ where: { id: { in: inserted } } });
    await db.$disconnect();
  });

  async function cleanup() {
    await db.result.deleteMany({ where: { year: YEAR } });
    await db.payment.deleteMany({ where: { year: YEAR } });
    await db.registrationLine.deleteMany({ where: { year: YEAR } });
    await db.registration.deleteMany({ where: { year: YEAR } });
    await db.club.deleteMany({ where: { year: YEAR } });
    await db.runner.deleteMany({ where: { id: { in: ["19750101", "19800102"] } } });
    await db.edition.deleteMany({ where: { id: 99 } });
  }

  it("reads the edition, its prize settings and the prize categories", async () => {
    const { loadOfficeContext } = await import("./load-office");
    const context = await loadOfficeContext();
    assert.equal(context.meta.year, YEAR);
    assert.equal(context.meta.edition, 99);
    assert.equal(context.meta.raceDate, "neděle 6. 12. 2099");
    const open = context.prizeCategories.filter((c) => c.kind === "open");
    assert.ok(open.length >= 2);
    assert.ok(open.every((c) => c.amounts.join() === "3000,2000,1000,500,200"));
    assert.ok(
      context.prizeCategories.some(
        (c) => c.categoryId === "B" && c.amounts.join() === "500,300,200",
      ),
    );
    assert.ok(!context.prizeCategories.some((c) => c.categoryId === "J"));
  });

  it("builds category rows with birth years and runner counts", async () => {
    const { loadCategoryRows, loadOfficeContext } = await import("./load-office");
    const rows = await loadCategoryRows(await loadOfficeContext());
    const veterans = rows.find((row) => row.id === "B");
    assert.equal(veterans?.years, "2059 a starší");
    assert.equal(veterans?.runners, 1);
    assert.equal(rows.find((row) => row.id === "J")?.years, "2085 a mladší");
  });

  it("builds registration blocks and the alphabetical list", async () => {
    const { loadAlphabetRows, loadRegistrationBlocks } = await import("./load-office");
    const blocks = await loadRegistrationBlocks();
    assert.equal(blocks.length, 1);
    const [block] = blocks;
    assert.equal(block.kind, "Hromadná");
    assert.equal(block.state, "partial");
    assert.equal(block.fee, 400);
    assert.equal(block.due, 200);
    assert.deepEqual(block.clubs, ["K.O.B. Choceň (test)"]);
    assert.deepEqual(
      block.rows.map((row) => [row.bib, row.categoryName]),
      [
        [401, "Muži nad 40 let"],
        [null, "Ženy"],
      ],
    );
    const alphabet = await loadAlphabetRows();
    assert.deepEqual(
      alphabet.map((row) => [row.name, row.registrationId, row.birthYear]),
      [
        ["Zz Čermáková Žofie", 7, "1980"],
        ["Zz Švadlena Pavel", 7, "1975"],
      ],
    );
  });

  it("takes signature names from official results, otherwise reports none", async () => {
    const { loadCurrentResults } = await import("./load-office");
    const clubs = async () => ({ names: [] });
    assert.deepEqual(await loadCurrentResults(YEAR, clubs), { source: "none", rows: [] });
    await db.result.createMany({
      data: [
        {
          year: YEAR,
          runnerId: "19800102",
          clubId: "ZZT",
          categoryId: "F",
          time: 950,
          runnerName: "Druhá Žofie",
        },
        {
          year: YEAR,
          runnerId: "19750101",
          clubId: "ZZT",
          categoryId: "B",
          time: 900,
          runnerName: null,
        },
      ],
    });
    const results = await loadCurrentResults(YEAR, clubs);
    assert.equal(results.source, "official");
    assert.deepEqual(
      results.rows
        .sort((a, b) => a.time - b.time)
        .map((row) => [row.categoryId, row.time, row.name, row.club]),
      [
        ["B", 900, "Zz Švadlena Pavel", "K.O.B. Choceň (test)"],
        ["F", 950, "Druhá Žofie", "K.O.B. Choceň (test)"],
      ],
    );
  });
});
