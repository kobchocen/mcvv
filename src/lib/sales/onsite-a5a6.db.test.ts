/**
 * Integration test of the cash-desk on-site entry checks (A5, A6) against a real MariaDB:
 * hard bib checks and confirmed warnings on the server, pairing with an existing runner,
 * picking a runner from the register, an explicit new runner (namesake), blocking a runner
 * already entered this year and the lookups behind the form. Skipped unless CLUB_MERGE_DB_URL
 * points to a throwaway database (name mcvv_tmp_* or *_test) with all migrations applied.
 * Rows use edition 2094, categories '|' and '~', runners born 1922 named "Dohlaskatest …" and
 * a test user; the test-mode part uses a test run with shadow year 9026 (sales of the test user
 * only). Everything is removed after.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@prisma/client";

import type { SessionUser } from "@/lib/auth/session";
import { withTestWriteGate } from "@/lib/db/client";
import { databaseOptions } from "@/lib/db/options";
import { runInTestContext } from "@/lib/testmode/context";

import type { OnsiteEntryInput } from "./onsite-core";

const url = process.env.CLUB_MERGE_DB_URL;
const throwaway = url ? /\/(mcvv_tmp_\w+|\w+_test)$/.test(new URL(url).pathname) : false;
const skip = !url ? "CLUB_MERGE_DB_URL not set" : !throwaway ? "not a throwaway database" : false;

const YEAR = 2094;
const MEN = "|";
const WOMEN = "~";
const USER_EMAIL = "dohlaska-a5a6@example.test";
const PREFIX = "Dohlaskatest";

describe("on-site entry checks A5/A6 (database)", { skip }, () => {
  let db: PrismaClient;
  let session: SessionUser;
  let onsite: typeof import("./onsite");
  let lookup: typeof import("./onsite-lookup");
  let onsiteTest: typeof import("./onsite-test");
  let runId = 0;
  const desk = { kind: "live" as const, year: YEAR };

  const entry = (
    lastName: string,
    firstName: string,
    bib: number | undefined,
    extra: Partial<OnsiteEntryInput> = {},
  ): OnsiteEntryInput => ({
    firstName,
    lastName: `${PREFIX} ${lastName}`,
    birthYear: 1922,
    sex: "M",
    categoryId: MEN,
    clubName: "",
    nationality: "CZ",
    bib,
    bibAuto: false,
    bibConfirm: false,
    runnerId: "",
    newRunner: false,
    email: "",
    receiptEmail: "",
    receiptLocale: "",
    ...extra,
  });
  const add = (input: OnsiteEntryInput) => onsite.addOnsiteRunnerToCart(session, YEAR, input, null);

  before(async () => {
    db = new PrismaClient({
      adapter: new PrismaMariaDb(databaseOptions({ DATABASE_URL: url, NODE_ENV: "test" })),
    });
    // Stejně jako aplikace: zápisy v testovacím kontextu hlídá brána (jen 9026 a mcvv_test_*).
    globalThis.prisma = withTestWriteGate(db);
    onsite = await import("./onsite");
    onsiteTest = await import("./onsite-test");
    lookup = await import("./onsite-lookup");
    await cleanup();
    const user = await db.user.create({
      data: { email: USER_EMAIL, name: "Dohláška Test", role: "race_office", passwordHash: "x" },
    });
    session = { id: user.id, email: user.email, name: user.name, role: user.role };
    await db.category.createMany({
      data: [
        {
          id: MEN,
          name: "T muži",
          age: 0,
          sort: 98,
          sex: "M",
          record: 0,
          entryFee: 999,
          bibFrom: 700,
          bibTo: 709,
        },
        {
          id: WOMEN,
          name: "T ženy",
          age: 0,
          sort: 99,
          sex: "F",
          record: 0,
          entryFee: 999,
          bibFrom: 800,
          bibTo: 809,
        },
      ],
    });
    await db.categoryMeta.createMany({
      data: [
        { categoryId: MEN, feeGroup: "dospeli" },
        { categoryId: WOMEN, feeGroup: "dospeli" },
      ],
    });
    await db.registrationSlot.create({
      data: {
        year: YEAR,
        type: "onsite",
        from: new Date(`${YEAR}-12-06T07:00:00Z`),
        to: new Date(`${YEAR}-12-06T10:00:00Z`),
        feeAdult: 250,
        feeYouth: 150,
      },
    });
    await db.runner.createMany({
      data: [
        { id: "19220001", name: `${PREFIX} Párový Jan`, author: "test" },
        { id: "19220002", name: `${PREFIX} Vybraný Petr`, author: "test" },
        { id: "19220003", name: `${PREFIX} Dvojník Karel`, author: "test" },
        { id: "19220004", name: `${PREFIX} Dvojník Karel`, author: "test" },
      ],
    });
  });

  after(async () => {
    if (!db) return;
    await cleanup();
    await db.$disconnect();
  });

  async function cleanup() {
    const user = await db.user.findUnique({ where: { email: USER_EMAIL }, select: { id: true } });
    if (user) {
      await db.auditLog.deleteMany({ where: { actorUserId: user.id } });
      await db.sale.deleteMany({ where: { year: 9026, createdById: user.id } });
    }
    await db.testModeRun.deleteMany({ where: { createdBy: USER_EMAIL } });
    await db.sale.deleteMany({ where: { year: YEAR } });
    await db.startLineMeta.deleteMany({ where: { year: YEAR } });
    await db.registrationLine.deleteMany({ where: { year: YEAR } });
    await db.registrationMeta.deleteMany({ where: { year: YEAR } });
    await db.registration.deleteMany({ where: { year: YEAR } });
    await db.registrationSlot.deleteMany({ where: { year: YEAR } });
    await db.runner.deleteMany({ where: { name: { startsWith: PREFIX } } });
    await db.club.deleteMany({ where: { year: YEAR } });
    await db.categoryMeta.deleteMany({ where: { categoryId: { in: [MEN, WOMEN] } } });
    await db.category.deleteMany({ where: { id: { in: [MEN, WOMEN] } } });
    await db.user.deleteMany({ where: { email: USER_EMAIL } });
  }

  it("A5: a bib in another category window needs a confirmation; no runner left behind", async () => {
    const runnersBefore = await db.runner.count({ where: { name: { startsWith: PREFIX } } });
    const warned = await add(entry("Varování", "Ota", 805));
    assert.deepEqual(warned, { ok: false, error: "bib_warning", warnings: ["other_category"] });
    assert.equal(await db.runner.count({ where: { name: { startsWith: PREFIX } } }), runnersBefore);
    const confirmed = await add(entry("Varování", "Ota", 805, { bibConfirm: true }));
    assert.ok(confirmed.ok, JSON.stringify(confirmed));
    assert.equal(confirmed.bib, 805);
  });

  it("A5: a taken bib is refused even when confirmed; empty bib picks a free one", async () => {
    const taken = await add(entry("Obsazený", "Ivo", 805, { bibConfirm: true }));
    assert.deepEqual(taken, { ok: false, error: "bib_taken" });
    const auto = await add(entry("Automat", "Ivo", undefined));
    assert.ok(auto.ok, JSON.stringify(auto));
    assert.equal(auto.bib, 700);
    const context = await lookup.loadOnsiteBibContext(desk, MEN);
    assert.ok(context.taken.includes(700) && context.taken.includes(805));
    assert.equal(context.free[0].bib, 701);
  });

  it("A6: exact name + year pairs with the existing runner, then blocks a second entry", async () => {
    const match = await lookup.onsiteRunnerMatch(desk, {
      firstName: "Jan",
      lastName: `${PREFIX} Párový`,
      birthYear: 1922,
      sex: "M",
    });
    assert.deepEqual(match, {
      kind: "existing",
      id: "19220001",
      name: `${PREFIX} Párový Jan`,
      registered: null,
    });
    const first = await add(entry("Párový", "Jan", 702));
    assert.ok(first.ok, JSON.stringify(first));
    const line = await db.registrationLine.findFirst({ where: { year: YEAR, bib: 702 } });
    assert.equal(line?.runnerId, "19220001");
    const again = await add(entry("Párový", "Jan", 703));
    assert.deepEqual(again, { ok: false, error: "runner_taken" });
    const later = await lookup.onsiteRunnerMatch(desk, {
      firstName: "Jan",
      lastName: `${PREFIX} Párový`,
      birthYear: 1922,
      sex: "M",
    });
    assert.equal(later.kind, "existing");
    assert.deepEqual(later.registered, { bib: 702, registrationId: first.registrationId });
    const hits = await lookup.onsiteRunnerSuggestions(desk, { lastName: `${PREFIX} Párový` });
    const hit = hits.find((row) => row.id === "19220001");
    assert.ok(hit);
    assert.equal(hit.lastName, `${PREFIX} Párový`);
    assert.equal(hit.firstName, "Jan");
    assert.equal(hit.birthYear, 1922);
    assert.equal(hit.sex, "M");
    assert.deepEqual(hit.registered, { bib: 702, registrationId: first.registrationId });
  });

  it("A6: a namesake can always be created as a new runner", async () => {
    const created = await add(entry("Párový", "Jan", 704, { newRunner: true }));
    assert.ok(created.ok, JSON.stringify(created));
    const line = await db.registrationLine.findFirst({ where: { year: YEAR, bib: 704 } });
    assert.ok(line && line.runnerId !== "19220001" && line.runnerId.startsWith("19220"));
  });

  it("A6: a runner picked in the form is used; a mismatching pick is refused", async () => {
    const hits = await lookup.onsiteRunnerSuggestions(desk, { lastName: `${PREFIX} Vybraný` });
    assert.equal(hits[0]?.id, "19220002");
    assert.equal(hits[0]?.registered, null);
    const wrong = await add(
      entry("Vybraný", "Petr", 705, { runnerId: "19220002", birthYear: 1923 }),
    );
    assert.deepEqual(wrong, { ok: false, error: "runner_mismatch" });
    const picked = await add(entry("Vybraný", "Petr", 705, { runnerId: "19220002" }));
    assert.ok(picked.ok, JSON.stringify(picked));
    const line = await db.registrationLine.findFirst({ where: { year: YEAR, bib: 705 } });
    assert.equal(line?.runnerId, "19220002");
  });

  it("A6: two runners with the same name and year must be picked explicitly", async () => {
    const match = await lookup.onsiteRunnerMatch(desk, {
      firstName: "Karel",
      lastName: `${PREFIX} Dvojník`,
      birthYear: 1922,
      sex: "M",
    });
    assert.equal(match.kind, "ambiguous");
    assert.deepEqual(
      match.kind === "ambiguous" ? match.candidates.map((row) => row.id).sort() : [],
      ["19220003", "19220004"],
    );
    assert.deepEqual(await add(entry("Dvojník", "Karel", 706)), { ok: false, error: "ambiguous" });
    const picked = await add(entry("Dvojník", "Karel", 706, { runnerId: "19220004" }));
    assert.ok(picked.ok, JSON.stringify(picked));
  });

  it("test mode (9026): same checks against the test roster, namesake allowed", async () => {
    const now = Date.now();
    const run = await db.testModeRun.create({
      data: {
        status: "running",
        year: 9026,
        zeroAt: new Date(now),
        endAt: new Date(now + 3600_000),
        cleanupAt: new Date(now + 7200_000),
        config: "{}",
        createdBy: USER_EMAIL,
      },
    });
    runId = run.id;
    await db.testModeStart.create({
      data: { testRunId: runId, bib: 701, name: `${PREFIX} Testový Jan`, categoryId: MEN },
    });
    const testDesk = { runId, year: 9026, configYear: YEAR };
    const addTest = (input: OnsiteEntryInput) =>
      runInTestContext({ runId, year: 9026, readOnly: false }, () =>
        onsiteTest.addTestRunnerToCart(session, testDesk, input, null),
      );
    assert.deepEqual(await addTest(entry("Testový", "Jan", 702)), {
      ok: false,
      error: "runner_taken",
    });
    const match = await lookup.onsiteRunnerMatch(
      { kind: "test", runId, configYear: YEAR },
      { firstName: "Jan", lastName: `${PREFIX} Testový`, birthYear: 1922, sex: "M" },
    );
    assert.deepEqual(match.registered, { bib: 701, registrationId: null });
    assert.deepEqual(await addTest(entry("Testový", "Jan", 701, { newRunner: true })), {
      ok: false,
      error: "bib_taken",
    });
    const namesake = await addTest(entry("Testový", "Jan", 702, { newRunner: true }));
    assert.ok(namesake.ok, JSON.stringify(namesake));
    assert.deepEqual(await addTest(entry("Žena", "Jana", 805)), {
      ok: false,
      error: "bib_warning",
      warnings: ["other_category"],
    });
    const confirmed = await addTest(
      entry("Klubový", "Ota", 805, { bibConfirm: true, clubName: "SK Test (123)" }),
    );
    assert.ok(confirmed.ok, JSON.stringify(confirmed));
    const row = await db.testModeOnsite.findFirst({ where: { testRunId: runId, bib: 805 } });
    assert.equal(row?.club, "SK Test");
    const context = await lookup.loadOnsiteBibContext(
      { kind: "test", runId, configYear: YEAR },
      MEN,
    );
    assert.deepEqual(context.taken, [701, 702, 805]);
    assert.equal(context.free[0].bib, 700);
    // Ostrá data testem nevznikla.
    assert.equal(
      await db.registrationLine.count({
        where: { year: YEAR, bib: 805, runnerId: { startsWith: "1922" } },
      }),
      1,
    );
  });
});
