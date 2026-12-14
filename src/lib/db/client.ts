import { env } from "@/lib/env";
import { PrismaClient } from "@prisma/client";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { currentTestContext } from "@/lib/testmode/context";
import { lookupVerdict, saleLookupVerdict, testWriteVerdict } from "@/lib/testmode/gate-core";
import { TestWriteBlockedError } from "@/lib/testmode/context";
import { currentSimContext, SimWriteBlockedError } from "@/lib/sim/context";
import { simWriteBlocked } from "@/lib/sim/gate-core";
import { databaseOptions } from "./options";

declare global {
  var prisma: PrismaClient | undefined;
}

let client: PrismaClient | undefined;

/**
 * Prodejky stínového roku založené v daném testovacím kontextu. Řádky nové prodejky vznikají
 * ve stejné transakci (Pokladna v testu): kontrola brány čte mimo transakci a nepotvrzenou
 * prodejku by neviděla („prodejka nenalezena“). Založení už brána ověřila (jen stínový rok).
 */
const createdTestSales = new WeakMap<object, Set<number>>();

/**
 * Zápisová brána testovacího režimu (B+): mimo testovací kontext nedělá nic. V kontextu
 * pustí jen zápisy do stínového roku a testovacích tabulek, jinak vyhodí chybu. V kontextu
 * zpětné simulace (`sim/context.ts`) odmítne každý zápis.
 */
export function withTestWriteGate(base: PrismaClient): PrismaClient {
  return base.$extends({
    name: "mcvv-test-write-gate",
    query: {
      async $allOperations({ model, operation, args, query }) {
        // Zpětná simulace závodu: žádný zápis do žádné tabulky (ani audit).
        if (currentSimContext() && simWriteBlocked(operation)) {
          console.error("[sim] write blocked", model ?? "raw", operation);
          throw new SimWriteBlockedError(model ?? null, operation);
        }
        const ctx = currentTestContext();
        if (ctx) {
          let verdict = testWriteVerdict(ctx, model, operation, args);
          if (verdict.ok === "lookup") {
            const delegate = (base as unknown as Record<string, unknown>)[
              verdict.model.charAt(0).toLowerCase() + verdict.model.slice(1)
            ] as { findUnique: (q: unknown) => Promise<{ year: number } | null> };
            verdict = lookupVerdict(
              ctx,
              await delegate.findUnique({ where: verdict.where, select: { year: true } }),
            );
          }
          if (verdict.ok === "saleLookup") {
            if (verdict.lineId != null) {
              const line = await base.saleLine.findUnique({
                where: { id: verdict.lineId },
                select: { sale: { select: { year: true } } },
              });
              // Neexistující řádek: nic k zápisu, Prisma sama vyhodí „nenalezeno“.
              verdict = line ? saleLookupVerdict(ctx, 1, [line.sale]) : { ok: true };
            } else {
              const ids = verdict.saleIds ?? [];
              const created = createdTestSales.get(ctx);
              const pending = ids.filter((id) => !created?.has(id));
              const sales = pending.length
                ? await base.sale.findMany({
                    where: { id: { in: pending } },
                    select: { year: true },
                  })
                : [];
              verdict = saleLookupVerdict(ctx, ids.length, [
                ...sales,
                ...ids.filter((id) => created?.has(id)).map(() => ({ year: ctx.year })),
              ]);
            }
          }
          if (verdict.ok !== true) {
            const reason = "reason" in verdict ? verdict.reason : "neznámý důvod";
            console.error("[testmode] write blocked", reason);
            throw new TestWriteBlockedError(reason);
          }
          const result = await query(args);
          const id = (result as { id?: unknown } | null)?.id;
          if (model === "Sale" && operation === "create" && typeof id === "number") {
            const created = createdTestSales.get(ctx) ?? new Set<number>();
            created.add(id);
            createdTestSales.set(ctx, created);
          }
          return result;
        }
        return query(args);
      },
    },
  }) as unknown as PrismaClient;
}

function getClient() {
  client ??=
    global.prisma ??
    withTestWriteGate(new PrismaClient({ adapter: new PrismaMariaDb(databaseOptions(env)) }));
  if (env.NODE_ENV !== "production") global.prisma = client;
  return client;
}

// Builds and liveness probes do not need database credentials or a connection.
export const prisma = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const instance = getClient();
    const value = Reflect.get(instance, property);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
