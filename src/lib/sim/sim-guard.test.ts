import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import type { PrismaClient } from "@prisma/client";

import { withTestWriteGate } from "@/lib/db/client";
import { mailBlockedInTest } from "@/lib/mail/test-block";
import { runInTestContext } from "@/lib/testmode/context";

import { currentSimContext, runInSimContext, SimWriteBlockedError } from "./context";
import { simWriteBlocked } from "./gate-core";

/**
 * Hlídač zpětné simulace: (1) moduly simulace z DB jen čtou, (2) v kontextu simulace brána
 * odmítne každý zápis a pošta neodejde, (3) simulaci importuje jen povolený seznam modulů –
 * veřejné výstupy (online výsledky, výsledky ročníku, API, sitemap, og obrázky) nikdy.
 * Nový modul, který simulaci použije, patří do `ALLOWED_IMPORTERS` (a ne do veřejné části).
 */

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

function walk(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const path = dir + "/" + name;
    if (statSync(join(ROOT, path)).isDirectory()) return walk(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const SIM_DIR = "src/lib/sim";
const SIM_IMPORT = /from\s+["'](?:@\/lib\/sim(?:\/[^"']*)?)["']/;
const SIM_IMPORTS = /from\s+["']@\/lib\/sim\/([\w-]+)["']/g;

/**
 * Kdo smí simulaci importovat a co z ní. Sdílené obrazovky (i na veřejné stránce) smí jen
 * `client-core` (adresy a hodiny, žádná data); data simulace jen stránky a API simulace.
 */
const ALLOWED_IMPORTERS = new Map<string, string[]>([
  ["src/lib/db/client.ts", ["context", "gate-core"]],
  ["src/lib/mail/test-block.ts", ["context"]],
  ["src/components/organisms/mcvv-speaker-screen.tsx", ["client-core"]],
  ["src/components/organisms/mcvv-resultboard.tsx", ["client-core"]],
  ["src/components/organisms/mcvv-online-results.tsx", ["client-core"]],
  ["src/components/organisms/mcvv-sim-frame.tsx", ["client-core", "token-core"]],
  ["src/components/templates/mcvv-sim-online-results-page.tsx", ["client-core", "page", "start"]],
  ["src/app/[locale]/mezicasy/speaker/page.tsx", ["page", "start"]],
  ["src/app/[locale]/resultboard/[tv]/page.tsx", ["page", "start"]],
  [
    "src/app/[locale]/admin/den-zavodu/simulace/page.tsx",
    ["client-core", "data", "start", "token-core"],
  ],
  ["src/lib/admin/sim-actions.ts", ["form-core", "revoke", "start"]],
  ["src/app/api/sim/speaker/route.ts", ["response"]],
  ["src/app/api/sim/results/route.ts", ["response"]],
]);

/** Veřejné výstupy – nikdy nesmí sáhnout na simulaci. */
const PUBLIC_MODULES = [
  "src/app/api/live/results/route.ts",
  "src/lib/live/online-results.ts",
  "src/lib/live/speaker.ts",
  "src/components/templates/mcvv-online-results-page.tsx",
  "src/app/[locale]/vysledky/online/page.tsx",
  "src/app/[locale]/results/[year]/page.tsx",
  "src/app/sitemap.ts",
  "src/app/[locale]/bezec/[id]/souboj/[id2]/opengraph-image.tsx",
];

describe("simulace – nic veřejně (statický hlídač importů)", () => {
  it("simulaci importuje jen povolený seznam modulů", () => {
    const importers = walk("src")
      .filter((path) => !path.startsWith(SIM_DIR + "/"))
      .filter((path) => SIM_IMPORT.test(read(path)));
    for (const path of importers) {
      const allowed = ALLOWED_IMPORTERS.get(path);
      assert.ok(allowed, path + " importuje simulaci a není na seznamu");
      for (const [, mod] of read(path).matchAll(SIM_IMPORTS)) {
        assert.ok(allowed.includes(mod), path + " smí ze simulace jen " + allowed.join(", "));
      }
    }
  });

  it("veřejné výstupy simulaci neimportují", () => {
    for (const path of PUBLIC_MODULES) {
      assert.equal(SIM_IMPORT.test(read(path)), false, path);
    }
  });
});

describe("simulace – žádný zápis", () => {
  // gate-core.ts jen vyjmenovává zakázané operace (sama nic nevolá)
  const sources = walk(SIM_DIR).filter(
    (path) => !/\.test\.ts$/.test(path) && !path.endsWith("/gate-core.ts"),
  );

  it("moduly simulace nevolají zápis, audit ani poštu", () => {
    const forbidden =
      /\b(prisma|tx|db)\.\w+\.(create|createMany|createManyAndReturn|update|updateMany|upsert|delete|deleteMany)\s*\(|\$executeRaw|\$queryRawUnsafe|writeAudit|@\/lib\/audit|@\/lib\/mail|revalidate(Path|Tag)\s*\(/;
    assert.ok(sources.length >= 8, "chybí moduly simulace");
    for (const path of sources) {
      assert.equal(forbidden.test(read(path)), false, path + " obsahuje zápis");
    }
  });

  it("načtení dat ročníku běží v kontextu simulace", () => {
    const data = read(SIM_DIR + "/data.ts");
    assert.equal((data.match(/runInSimContext\(/g) ?? []).length >= 2, true);
  });

  it("brána odmítne každou zápisovou operaci, čtení pustí", () => {
    for (const op of [
      "create",
      "createMany",
      "createManyAndReturn",
      "update",
      "updateMany",
      "upsert",
      "delete",
      "deleteMany",
      "$executeRaw",
      "$executeRawUnsafe",
      "$queryRawUnsafe",
    ]) {
      assert.equal(simWriteBlocked(op), true, op);
    }
    for (const op of ["findMany", "findUnique", "findFirst", "count", "groupBy", "$queryRaw"]) {
      assert.equal(simWriteBlocked(op), false, op);
    }
  });

  it("v kontextu simulace zápis nedojde do databáze (ani audit, ani v testu)", async () => {
    const { call, writes } = fakeGated();
    await runInSimContext({ year: 2025 }, async () => {
      assert.deepEqual(currentSimContext(), { year: 2025 });
      for (const [model, op] of [
        ["Split", "create"],
        ["AuditLog", "create"],
        ["Setting", "upsert"],
        ["StartCheck", "deleteMany"],
        ["MailQueue", "create"],
        [undefined, "$executeRaw"],
      ] as const) {
        await assert.rejects(call(model, op, { data: { year: 2025 } }), SimWriteBlockedError);
      }
      await runInTestContext({ runId: 1, year: 9026, readOnly: false }, async () => {
        await assert.rejects(
          call("Split", "create", { data: { year: 9026, bib: 1, split: "1", time: 1 } }),
          SimWriteBlockedError,
        );
      });
      await call("Split", "findMany", { where: { year: 2025 } });
    });
    assert.deepEqual(writes, ["Split.findMany"]);
    await call("Split", "create", { data: { year: 2025 } });
    assert.deepEqual(writes, ["Split.findMany", "Split.create"]);
  });

  it("v kontextu simulace pošta neodejde", () => {
    assert.equal(mailBlockedInTest("x"), false);
    assert.equal(
      runInSimContext({ year: 2025 }, () => mailBlockedInTest("x")),
      true,
    );
  });
});

/** Falešný Prisma klient: zachytí definici rozšíření, ať jde bránu volat bez databáze. */
function fakeGated() {
  let hook: ((p: unknown) => Promise<unknown>) | null = null;
  const base = {
    $extends(def: { query: { $allOperations: (p: unknown) => Promise<unknown> } }) {
      hook = def.query.$allOperations;
      return base;
    },
  };
  withTestWriteGate(base as unknown as PrismaClient);
  const writes: string[] = [];
  const call = (model: string | undefined, operation: string, args: unknown) =>
    hook!({
      model,
      operation,
      args,
      query: async () => {
        writes.push(model + "." + operation);
        return "done";
      },
    });
  return { call, writes };
}
