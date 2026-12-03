import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client";

import { readGuardSource } from "@/lib/admin/guard-source";
import {
  START_LIST_BIB_WRITE_CHUNK,
  startListBibAssignSql,
  writeStartListBibChanges,
  type StartListBibChange,
  type StartListBibWriteTx,
} from "@/lib/admin/startlist-apply-core";

const read = (path: string) => readGuardSource(new URL(path, import.meta.url));

type UpdateManyArgs = {
  where: { year: number; runnerId: { in: string[] } };
  data: { bib: null };
};

function asSql(query: TemplateStringsArray | Prisma.Sql, values: unknown[]): Prisma.Sql {
  return Array.isArray(query) && "raw" in query
    ? Prisma.sql(query as TemplateStringsArray, ...values)
    : (query as Prisma.Sql);
}

function fakeTx() {
  const updateMany: UpdateManyArgs[] = [];
  const raw: Prisma.Sql[] = [];
  let updateCalls = 0;
  const tx = {
    registrationLine: {
      updateMany: async (args: UpdateManyArgs) => {
        updateMany.push(args);
        return { count: args.where.runnerId.in.length };
      },
      update: async () => {
        updateCalls += 1;
        throw new Error("registrationLine.update must not be called");
      },
    },
    $executeRaw: async (query: TemplateStringsArray | Prisma.Sql, ...values: unknown[]) => {
      raw.push(asSql(query, values));
      return raw[raw.length - 1]!.values.length;
    },
  } as unknown as StartListBibWriteTx;
  return {
    tx,
    updateMany,
    raw,
    get updateCalls() {
      return updateCalls;
    },
  };
}

function runnerId(index: number): string {
  return `r${String(index).padStart(7, "0")}`;
}

function changesFor(count: number, opts?: { previousEvery?: number }): StartListBibChange[] {
  return Array.from({ length: count }, (_, i) => {
    const id = runnerId(i + 1);
    // každý N-tý řádek se jen uvolní (bib → null), zbytek dostane nové číslo
    if (opts?.previousEvery && (i + 1) % opts.previousEvery === 0) {
      return { runnerId: id, bib: null };
    }
    return { runnerId: id, bib: 1000 + i };
  });
}

test("applyStartListProposal writes bibs in a 60s interactive transaction", () => {
  const source = read("./startlist.ts");
  const start = source.indexOf("export async function applyStartListProposal(");
  assert.ok(start >= 0);
  const end = source.indexOf("export async function publishStartList(", start);
  const fn = source.slice(start, end);

  assert.match(fn, /prisma\.\$transaction\(/);
  assert.match(fn, /timeout:\s*60_000/);
  assert.match(fn, /writeStartListBibChanges\(/);
  assert.match(fn, /await confirmStartlistDraw\(year\)/);
  assert.doesNotMatch(fn, /registrationLine\.update\(/);
  assert.doesNotMatch(fn, /\$transaction\(\[/);
});

test("writeStartListBibChanges no-ops on an empty change list", async () => {
  const rec = fakeTx();
  await writeStartListBibChanges(rec.tx, 2026, []);
  assert.equal(rec.updateMany.length, 0);
  assert.equal(rec.raw.length, 0);
  assert.equal(rec.updateCalls, 0);
});

test("writeStartListBibChanges clears changed rows with one updateMany and assigns with parameterized CASE SQL", async () => {
  const rec = fakeTx();
  const changes = [
    { runnerId: "20000031", bib: 101 },
    { runnerId: "20000032", bib: null },
    { runnerId: "20000033", bib: 203 },
  ];
  await writeStartListBibChanges(rec.tx, 2026, changes);

  assert.equal(rec.updateCalls, 0);
  assert.equal(rec.updateMany.length, 1);
  assert.deepEqual(rec.updateMany[0], {
    where: { year: 2026, runnerId: { in: ["20000031", "20000032", "20000033"] } },
    data: { bib: null },
  });

  assert.equal(rec.raw.length, 1);
  const sql = rec.raw[0]!;
  assert.match(sql.sql, /UPDATE\s+`mcvv_prihlaska_radek`/);
  assert.match(sql.sql, /SET\s+`cislo`\s+=\s+CASE\s+`bezec_id`/);
  assert.match(sql.sql, /WHERE\s+`rok`\s+=\s+\?/);
  assert.match(sql.sql, /`bezec_id`\s+IN\s+\(\?,\?\)/);
  assert.deepEqual(sql.values, ["20000031", 101, "20000033", 203, 2026, "20000031", "20000033"]);
});

test("writeStartListBibChanges batches 400 runners into updateMany plus two CASE updates (chunk 200)", async () => {
  assert.equal(START_LIST_BIB_WRITE_CHUNK, 200);
  const rec = fakeTx();
  const changes = changesFor(400);
  await writeStartListBibChanges(rec.tx, 2026, changes);

  assert.equal(rec.updateCalls, 0);
  assert.equal(rec.updateMany.length, 1);
  assert.deepEqual(
    rec.updateMany[0]!.where.runnerId.in,
    changes.map((line) => line.runnerId),
  );
  assert.equal(rec.updateMany[0]!.data.bib, null);
  assert.equal(rec.updateMany[0]!.where.year, 2026);

  assert.equal(rec.raw.length, 2);
  const first = changes.slice(0, 200) as (StartListBibChange & { bib: number })[];
  const second = changes.slice(200, 400) as (StartListBibChange & { bib: number })[];
  assert.deepEqual(rec.raw[0]!.values, expectedAssignValues(2026, first));
  assert.deepEqual(rec.raw[1]!.values, expectedAssignValues(2026, second));
  assert.match(rec.raw[0]!.sql, /UPDATE\s+`mcvv_prihlaska_radek`/);
  assert.match(rec.raw[1]!.sql, /UPDATE\s+`mcvv_prihlaska_radek`/);
  // 200× (id, bib) + year + 200 ids → 601 placeholders, žádné vložené literály
  assert.equal((rec.raw[0]!.sql.match(/\?/g) ?? []).length, 601);
  assert.ok(!rec.raw[0]!.sql.includes("r0000001"));
  assert.ok(!rec.raw[0]!.sql.includes("1000"));
});

test("writeStartListBibChanges only assigns non-null bibs and still chunks the rest", async () => {
  const rec = fakeTx();
  // 250 přiřazených + 20 uvolněných = 270 změn → 1 updateMany + 2 CASE (200+50)
  const changes = changesFor(270, { previousEvery: 13 });
  const assigned = changes.filter((line) => line.bib != null);
  assert.equal(assigned.length, 250);

  await writeStartListBibChanges(rec.tx, 2026, changes);
  assert.equal(rec.updateCalls, 0);
  assert.equal(rec.updateMany.length, 1);
  assert.equal(rec.updateMany[0]!.where.runnerId.in.length, 270);
  assert.equal(rec.raw.length, 2);
  assert.deepEqual(
    rec.raw[0]!.values,
    expectedAssignValues(2026, assigned.slice(0, 200) as (StartListBibChange & { bib: number })[]),
  );
  assert.deepEqual(
    rec.raw[1]!.values,
    expectedAssignValues(2026, assigned.slice(200) as (StartListBibChange & { bib: number })[]),
  );
});

test("startListBibAssignSql keeps runner ids and bibs as parameters", () => {
  const sql = startListBibAssignSql(2026, [
    { runnerId: "20000031", bib: 11 },
    { runnerId: "20000032", bib: 22 },
  ]);
  assert.equal(
    sql.sql.replace(/\s+/g, " ").trim(),
    "UPDATE `mcvv_prihlaska_radek` SET `cislo` = CASE `bezec_id` WHEN ? THEN ? WHEN ? THEN ? END WHERE `rok` = ? AND `bezec_id` IN (?,?)",
  );
  assert.deepEqual(sql.values, ["20000031", 11, "20000032", 22, 2026, "20000031", "20000032"]);
});

function expectedAssignValues(
  year: number,
  chunk: readonly (StartListBibChange & { bib: number })[],
) {
  return [
    ...chunk.flatMap((row) => [row.runnerId, row.bib]),
    year,
    ...chunk.map((row) => row.runnerId),
  ];
}
