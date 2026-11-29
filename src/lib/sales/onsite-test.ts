import { Prisma } from "@prisma/client";

import { writeAudit } from "@/lib/audit/log";
import type { SessionUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { isRetryableTxError, withTxRetry } from "@/lib/db/tx-retry";
import { eligibleCategoriesFor } from "@/lib/entries/category";
import { normalizeEmail } from "@/lib/newsletter/core";
import { loadStartSettings } from "@/lib/race/startlist-load";
import { slotFee, slotOf } from "@/lib/slots/core";
import { categoryFeeGroup, loadSlots } from "@/lib/slots/load";
import { isShadowYear } from "@/lib/testmode/config-core";

import { saleLinesTotal } from "./cart-core";
import { saleVs, SALE_LINES_MAX, SALE_NUMBER_MAX } from "./core";
import type { CreateOnsiteEntryResult } from "./onsite";
import { suggestOnsiteBib, type OnsiteBibSuggestion } from "./onsite-bib-core";
import {
  checkOnsiteBib,
  ONSITE_SALE_LINE_LABEL,
  onsiteSaleLineName,
  type OnsiteEntryInput,
} from "./onsite-core";
import { receiptLocale } from "./receipt-mail";

/**
 * Dohláška na místě v testovacím režimu (A1): stejný formulář, košík, prodejka i platby jako
 * v den závodu, ale prodejka je ve stínovém ročníku (9026) a běžec jen v `mcvv_test_onsite`
 * + `mcvv_test_start` (předstart / Start testu ho hned vidí). Žádná ostrá přihláška, běžec,
 * klub, platba ani e-mail; likvidace testu (T+5h) smaže vše. Ceny, kategorie a rozsahy čísel
 * se jen čtou z ostrého ročníku (`configYear`). Volat v testovacím kontextu (`runInDesk`).
 */

type Tx = Prisma.TransactionClient;

export type TestDesk = { runId: number; year: number; configYear: number };

function actorName(session: SessionUser): string {
  return (session.name?.trim() || session.email).slice(0, 80);
}

function actor(session: SessionUser) {
  return { id: session.id, email: session.email, role: session.role };
}

function sameName(a: string, b: string): boolean {
  const norm = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase("cs");
  return norm(a) === norm(b);
}

async function takenTestBibs(db: Tx | typeof prisma, runId: number): Promise<Set<number>> {
  const rows = await db.testModeStart.findMany({
    where: { testRunId: runId },
    select: { bib: true },
  });
  return new Set(rows.map((row) => row.bib));
}

/** Návrh čísla pro formulář Pokladny v testu (volná čísla testovací startovky). */
export async function suggestTestOnsiteBib(
  desk: TestDesk,
  categoryId: string,
): Promise<OnsiteBibSuggestion | null> {
  const [settings, taken] = await Promise.all([
    loadStartSettings(desk.configYear),
    takenTestBibs(prisma, desk.runId),
  ]);
  return suggestOnsiteBib({
    model: settings.model,
    categoryId,
    ranges: settings.ranges,
    taken,
    champions: [settings.champions.men, settings.champions.women],
  });
}

export async function addTestRunnerToCart(
  session: SessionUser,
  desk: TestDesk,
  input: OnsiteEntryInput,
  saleId: number | null,
): Promise<CreateOnsiteEntryResult> {
  const { year, configYear, runId } = desk;
  if (!isShadowYear(year)) throw new Error("test desk needs a shadow year");
  const slot = slotOf(await loadSlots(configYear), "onsite");
  if (!slot) return { ok: false, error: "no_slot" };
  const categories = await prisma.category.findMany();
  const category = eligibleCategoriesFor(input.birthYear, input.sex, configYear, categories).find(
    (row) => row.id === input.categoryId,
  );
  if (!category) return { ok: false, error: "category" };
  const fee = slotFee(slot, await categoryFeeGroup(category.id), category.entryFee);
  const settings = await loadStartSettings(configYear);
  const range = settings.ranges.find((row) => row.categoryId === category.id) ?? null;
  const champions = [settings.champions.men, settings.champions.women];
  const auto = input.bib === undefined || input.bibAuto;
  const author = actorName(session);
  const runnerName = `${input.lastName} ${input.firstName}`
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  const receiptEmail = normalizeEmail(input.receiptEmail) ?? normalizeEmail(input.email);
  const receipt = {
    email: receiptEmail,
    locale: receiptEmail ? receiptLocale(input.receiptLocale) : null,
  };

  try {
    return await withTxRetry(
      () =>
        prisma.$transaction(
          async (tx) => {
            // Zamykací čtení startovky testu: souběžné pokladny nedostanou stejné číslo.
            await tx.$queryRaw`
              SELECT cislo FROM mcvv_test_start WHERE test_run_id = ${runId} FOR UPDATE`;
            let cart: { id: number; vs: string; email: string | null } | null = null;
            if (saleId != null) {
              await tx.$queryRaw`SELECT id FROM mcvv_sale WHERE id = ${saleId} FOR UPDATE`;
              const found = await tx.sale.findUnique({
                where: { id: saleId },
                select: {
                  id: true,
                  year: true,
                  vs: true,
                  status: true,
                  checkoutAt: true,
                  email: true,
                  _count: { select: { lines: true } },
                },
              });
              if (
                !found ||
                found.year !== year ||
                found.status !== "unpaid" ||
                found.checkoutAt != null
              ) {
                return { ok: false as const, error: "cart_closed" as const };
              }
              if (found._count.lines >= SALE_LINES_MAX) {
                return { ok: false as const, error: "too_many" as const };
              }
              cart = { id: found.id, vs: found.vs, email: found.email };
            }
            // Stejný člověk podruhé (testovací dohláška nebo zaplacená přihláška ve startovce).
            const [onsites, roster] = await Promise.all([
              tx.testModeOnsite.findMany({
                where: { testRunId: runId, birthYear: input.birthYear },
                select: { name: true },
              }),
              tx.testModeStart.findMany({
                where: { testRunId: runId, fictional: false },
                select: { bib: true, name: true },
              }),
            ]);
            if (
              onsites.some((row) => sameName(row.name, runnerName)) ||
              roster.some((row) => sameName(row.name, runnerName))
            ) {
              return { ok: false as const, error: "runner_taken" as const };
            }
            const taken = new Set(roster.map((row) => row.bib));
            for (const row of await tx.testModeStart.findMany({
              where: { testRunId: runId, fictional: true },
              select: { bib: true },
            })) {
              taken.add(row.bib);
            }
            let bib: number;
            if (auto) {
              const suggestion = suggestOnsiteBib({
                model: settings.model,
                categoryId: category.id,
                ranges: settings.ranges,
                taken,
                champions,
              });
              if (!suggestion) return { ok: false as const, error: "no_bib" as const };
              bib = suggestion.bib;
            } else if (input.bib == null) {
              return { ok: false as const, error: "no_bib" as const };
            } else bib = input.bib;
            const check = checkOnsiteBib(bib, taken, champions, range);
            if (!check.ok) return check;

            let created = false;
            if (!cart) {
              const max = await tx.sale.aggregate({ where: { year }, _max: { number: true } });
              const number = (max._max.number ?? 0) + 1;
              if (number > SALE_NUMBER_MAX) return { ok: false as const, error: "full" as const };
              const vs = saleVs(year, number);
              const sale = await tx.sale.create({
                data: {
                  year,
                  number,
                  vs,
                  total: 0,
                  status: "unpaid",
                  createdById: session.id,
                  createdByName: author,
                  email: receipt.email,
                  locale: receipt.locale,
                  checkoutAt: null,
                },
                select: { id: true },
              });
              cart = { id: sale.id, vs, email: receipt.email };
              created = true;
              await writeAudit(
                {
                  actor: actor(session),
                  action: "sale.created",
                  target: `sale:${sale.id}`,
                  detail: { vs, total: 0, open: true, test: runId },
                },
                tx,
              );
            }
            const lineName = onsiteSaleLineName(
              ONSITE_SALE_LINE_LABEL,
              runnerName,
              category.name,
              bib,
            );
            const line = await tx.saleLine.create({
              data: {
                saleId: cart.id,
                itemId: null,
                entry: true,
                name: lineName,
                unitPrice: fee,
                quantity: 1,
                lineTotal: fee,
              },
              select: { id: true },
            });
            await tx.testModeOnsite.create({
              data: {
                testRunId: runId,
                bib,
                name: runnerName,
                birthYear: input.birthYear,
                sex: input.sex,
                categoryId: category.id,
                club: input.clubName || null,
                payment: "unpaid",
                createdBy: author,
                saleId: cart.id,
                saleLineId: line.id,
              },
            });
            await tx.testModeStart.create({
              data: {
                testRunId: runId,
                bib,
                name: runnerName,
                categoryId: category.id,
                club: input.clubName || null,
                fictional: false,
              },
            });
            const all = await tx.saleLine.findMany({
              where: { saleId: cart.id },
              select: { lineTotal: true },
            });
            const total = saleLinesTotal(all);
            await tx.sale.update({
              where: { id: cart.id },
              data: {
                total,
                ...(cart.email == null && receipt.email
                  ? { email: receipt.email, locale: receipt.locale }
                  : {}),
              },
            });
            await writeAudit(
              {
                actor: actor(session),
                action: "sale.line_added",
                target: `sale:${cart.id}`,
                detail: {
                  vs: cart.vs,
                  lineId: line.id,
                  name: lineName,
                  price: fee,
                  total,
                  test: runId,
                  onsite: { bib, category: category.name, outsideCategory: check.outsideCategory },
                },
              },
              tx,
            );
            return {
              ok: true as const,
              saleId: cart.id,
              vs: cart.vs,
              total,
              registrationId: 0,
              bib,
              outsideCategory: check.outsideCategory,
              bibAuto: auto,
              runnerName,
              created,
            };
          },
          { timeout: 20_000 },
        ),
      { attempts: 8 },
    );
  } catch (error) {
    if (isRetryableTxError(error)) return { ok: false, error: "busy" };
    throw error;
  }
}

/** Odebrání testovacího běžce z košíku: smaže jeho dohlášku i řádek testovací startovky. */
export async function releaseTestOnsiteLineInTx(
  tx: Tx,
  saleLineId: number,
): Promise<{ bib: number; name: string } | null> {
  const row = await tx.testModeOnsite.findFirst({
    where: { saleLineId },
    select: { id: true, testRunId: true, bib: true, name: true },
  });
  if (!row) return null;
  await tx.testModeStart.deleteMany({ where: { testRunId: row.testRunId, bib: row.bib } });
  await tx.testModeOnsite.delete({ where: { id: row.id } });
  return { bib: row.bib, name: row.name };
}

/** Storno testovací prodejky: všechny její dohlášky pryč, čísla se uvolní. */
export async function releaseTestOnsiteSaleInTx(
  tx: Tx,
  saleId: number,
): Promise<{ bib: number; name: string }[]> {
  const rows = await tx.testModeOnsite.findMany({
    where: { saleId },
    select: { id: true, testRunId: true, bib: true, name: true },
  });
  for (const row of rows) {
    await tx.testModeStart.deleteMany({ where: { testRunId: row.testRunId, bib: row.bib } });
  }
  if (rows.length > 0) {
    await tx.testModeOnsite.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
  }
  return rows.map(({ bib, name }) => ({ bib, name }));
}

/** Zaplacení testovací prodejky: stav platby dohlášek (hotově / převodem). */
export async function payTestOnsiteSaleInTx(
  tx: Tx,
  saleId: number,
  status: "paid_cash" | "paid_bank",
): Promise<number> {
  const updated = await tx.testModeOnsite.updateMany({
    where: { saleId },
    data: { payment: status },
  });
  return updated.count;
}
