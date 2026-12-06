"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { getLocale } from "next-intl/server";

import { redirect } from "@/i18n/routing";
import { formInt, formString } from "@/lib/admin/parse";
import { currentRaceYear } from "@/lib/entries/year";
import { HOME_COUNTS_TAG } from "@/lib/home/summary-core";
import { isShadowYear } from "@/lib/testmode/config-core";

import { parseSaleItemInput } from "./core";
import { cashDeskActionSession, saleStatusSection } from "./guard";
import {
  addMerchToCart,
  changeCartLine,
  closeCartForPayment,
  reopenCart,
  type AddMerchResult,
  type CartLineResult,
  type CheckoutResult,
} from "./cart";
import { isCartLineOp } from "./cart-core";
import { writeAudit } from "@/lib/audit/log";
import { getDeskMode, runForSaleYear, runInDesk, type DeskMode } from "./desk-mode";
import { addOnsiteRunnerToCart, type CreateOnsiteEntryResult } from "./onsite";
import { addTestRunnerToCart } from "./onsite-test";
import { parseOnsiteEntryInput, type OnsiteEntryField } from "./onsite-core";
import {
  loadOnsiteBibContext,
  onsiteRunnerMatch,
  onsiteRunnerSuggestions,
  type OnsiteBibContext,
  type OnsiteDesk,
} from "./onsite-lookup";
import type { OnsiteRunnerHit, OnsiteRunnerMatch } from "./onsite-runner-core";
import {
  changeSaleStatus,
  confirmSaleQrPaid,
  createSaleItem,
  getSale,
  sendSaleReceipt,
  updateSaleItem,
} from "./sales";

/** Zápis do Pokladny mimo den závodu a mimo běžící test (A1). */
type Locked = { ok: false; error: "locked" };
const LOCKED: Locked = { ok: false, error: "locked" };

/** Režim Pokladny pro zápis košíku, nebo null = zamčeno (server-side, ne jen UI). */
async function writableDesk(): Promise<DeskMode | null> {
  const mode = await getDeskMode();
  return mode.writable ? mode : null;
}

function revalidate() {
  revalidatePath("/[locale]/kancelar", "layout");
}

/** Dohláška na místě mění i přihlášky a startovku (#222). */
function revalidateEntries() {
  revalidatePath("/[locale]/prihlaseni-zavodnici", "page");
  revalidatePath("/[locale]", "page");
  revalidateTag(HOME_COUNTS_TAG, "max");
}

const ONSITE_FIELDS = [
  "firstName",
  "lastName",
  "birthYear",
  "sex",
  "categoryId",
  "clubName",
  "nationality",
  "bib",
  "bibAuto",
  "bibConfirm",
  "bibReserveConfirm",
  "runnerId",
  "newRunner",
  "email",
  "receiptEmail",
  "receiptLocale",
] as const;

/** Id košíku z klienta: kladné celé číslo, jinak null (= založit nový košík). */
function cartId(value: unknown): number | null {
  const id = typeof value === "number" ? value : Number(value);
  return Number.isInteger(id) && id > 0 && id < 1_000_000_000 ? id : null;
}

/**
 * Pokladna: dohláška na místě (#222) do otevřeného košíku (#378) – rezervuje číslo, přidá
 * běžce do přihlášky košíku (první založí přihlášku i košík) a řádek prodejky s cenou termínu
 * „na místě“. K platbě se nepřechází.
 */
export async function addOnsiteRunnerAction(
  input: Partial<Record<(typeof ONSITE_FIELDS)[number], string>>,
  saleId: number | null,
): Promise<
  | CreateOnsiteEntryResult
  | Locked
  | { ok: false; error: "forbidden" }
  | { ok: false; error: "invalid"; field: OnsiteEntryField }
> {
  const session = await cashDeskActionSession();
  if (!session) return { ok: false, error: "forbidden" };
  const raw: Record<string, string> = {};
  for (const key of ONSITE_FIELDS) {
    const value = input?.[key];
    if (typeof value === "string") raw[key] = value.slice(0, 200);
  }
  const parsed = parseOnsiteEntryInput(raw);
  if (!parsed.ok) return parsed;
  const mode = await writableDesk();
  if (!mode) return LOCKED;
  const result = await runInDesk(mode, () =>
    mode.kind === "test"
      ? addTestRunnerToCart(session, mode, parsed.data, cartId(saleId))
      : addOnsiteRunnerToCart(session, mode.year, parsed.data, cartId(saleId)),
  );
  if (result.ok) {
    revalidate();
    if (mode.kind === "live") revalidateEntries();
    // Dohláška adminem po dni závodu (MD-153, případ 2) – zvlášť do auditu.
    if (mode.kind === "live" && mode.afterRace) {
      await writeAudit({
        actor: session,
        action: "raceday.onsite_after_race",
        target: `year:${mode.year}`,
        detail: {
          year: mode.year,
          bib: raw.bib ?? null,
          name: `${raw.firstName ?? ""} ${raw.lastName ?? ""}`.trim(),
          runnerId: raw.runnerId ?? null,
        },
        meta: { year: mode.year, entity: "sale" },
      });
    }
  }
  return result;
}

function onsiteDesk(mode: DeskMode): OnsiteDesk {
  return mode.kind === "test"
    ? { kind: "test", runId: mode.runId, configYear: mode.configYear }
    : { kind: "live", year: mode.year };
}

/** Pokladna, jen čtení pro formulář dohlášky: přihlášený pokladní a zapisovatelná Pokladna. */
async function onsiteReadDesk(): Promise<OnsiteDesk | null> {
  const session = await cashDeskActionSession();
  if (!session) return null;
  const mode = await writableDesk();
  return mode ? onsiteDesk(mode) : null;
}

/**
 * Pokladna: podklady k číslu dohlášky pro kategorii (#222, A5) – volná čísla (první = návrh)
 * a obsazená čísla, rozsahy a model startu pro okamžitou kontrolu ručně zadaného čísla.
 */
export async function onsiteBibContextAction(categoryId: string): Promise<OnsiteBibContext | null> {
  if (typeof categoryId !== "string" || !/^[A-Za-z0-9]$/.test(categoryId)) return null;
  const desk = await onsiteReadDesk();
  return desk ? loadOnsiteBibContext(desk, categoryId) : null;
}

const text = (value: unknown, max: number) =>
  typeof value === "string" ? value.slice(0, max) : "";

/** Pokladna: našeptávač lidí z evidence podle příjmení (A6), i letos nepřihlášených. */
export async function onsiteRunnerSuggestAction(query: {
  lastName?: string;
  firstName?: string;
  birthYear?: string;
}): Promise<OnsiteRunnerHit[]> {
  const desk = await onsiteReadDesk();
  if (!desk) return [];
  return onsiteRunnerSuggestions(desk, {
    lastName: text(query?.lastName, 50),
    firstName: text(query?.firstName, 50),
    birthYear: text(query?.birthYear, 4),
  });
}

/** Pokladna: s kým se dohláška při uložení spáruje a jestli už je letos přihlášený (A6). */
export async function onsiteRunnerMatchAction(input: {
  firstName?: string;
  lastName?: string;
  birthYear?: string;
  sex?: string;
}): Promise<OnsiteRunnerMatch | null> {
  const firstName = text(input?.firstName, 50).trim();
  const lastName = text(input?.lastName, 50).trim();
  const birthYear = Number(text(input?.birthYear, 4));
  const sex = input?.sex === "M" || input?.sex === "F" ? input.sex : null;
  if (!firstName || !lastName || !sex || !Number.isInteger(birthYear) || birthYear < 1900) {
    return null;
  }
  const desk = await onsiteReadDesk();
  return desk ? onsiteRunnerMatch(desk, { firstName, lastName, birthYear, sex }) : null;
}

/** Pokladna: položky ceníku do otevřeného košíku (ceny počítá server z ceníku). */
export async function addMerchAction(input: {
  lines: ReadonlyArray<{ itemId: number; quantity: number }>;
  saleId: number | null;
}): Promise<AddMerchResult | Locked | { ok: false; error: "forbidden" }> {
  const session = await cashDeskActionSession();
  if (!session) return { ok: false, error: "forbidden" };
  const lines = Array.isArray(input?.lines) ? input.lines.slice(0, 100) : [];
  const mode = await writableDesk();
  if (!mode) return LOCKED;
  const result = await runInDesk(mode, () =>
    addMerchToCart(
      session,
      mode.year,
      lines.map((l) => ({ itemId: Number(l?.itemId), quantity: Number(l?.quantity) })),
      cartId(input?.saleId),
      mode.configYear,
    ),
  );
  if (result.ok) revalidate();
  return result;
}

/** Pokladna: +/− kus merche nebo odebrání řádku (u dohlášky uvolní jen číslo toho běžce). */
export async function changeCartLineAction(input: {
  saleId: number;
  lineId: number;
  op: string;
}): Promise<CartLineResult | Locked | { ok: false; error: "forbidden" }> {
  const session = await cashDeskActionSession();
  if (!session) return { ok: false, error: "forbidden" };
  const saleId = cartId(input?.saleId);
  const lineId = cartId(input?.lineId);
  if (!saleId || !lineId || !isCartLineOp(input?.op)) return { ok: false, error: "not_found" };
  const op = input.op;
  const mode = await writableDesk();
  if (!mode) return LOCKED;
  // Jen košík ročníku režimu (ostrý v den závodu, testovací během testu).
  const result = await runInDesk(mode, () =>
    changeCartLine(session, saleId, lineId, op, mode.year),
  );
  if (result.ok) {
    revalidate();
    if (result.released != null && mode.kind === "live") revalidateEntries();
  }
  return result;
}

/** Pokladna: „K platbě“ – uzavře košík, uloží e-mail účtenky; klient pak otevře detail s QR. */
export async function checkoutCartAction(input: {
  saleId: number;
  email?: string;
  locale?: string;
}): Promise<CheckoutResult | Locked | { ok: false; error: "forbidden" }> {
  const session = await cashDeskActionSession();
  if (!session) return { ok: false, error: "forbidden" };
  const saleId = cartId(input?.saleId);
  if (!saleId) return { ok: false, error: "cart_closed" };
  const email = typeof input?.email === "string" ? input.email.trim().slice(0, 128) : "";
  const mode = await writableDesk();
  if (!mode) return LOCKED;
  const result = await runInDesk(mode, () =>
    closeCartForPayment(
      session,
      saleId,
      { email, locale: typeof input?.locale === "string" ? input.locale : null },
      mode.year,
    ),
  );
  if (result.ok) revalidate();
  return result;
}

async function toSale(id: number, query: Record<string, string>): Promise<never> {
  const locale = await getLocale();
  redirect({
    href: { pathname: "/kancelar/prodejky/[id]", params: { id: String(id) }, query },
    locale,
  });
  throw new Error("redirect");
}

async function changeStatus(
  formData: FormData,
  to: "paid_cash" | "paid_bank" | "cancelled",
  options: { qrManual?: boolean } = {},
) {
  const session = await cashDeskActionSession(
    options.qrManual ? "raceOffice.cash" : saleStatusSection(to),
  );
  const id = formInt(formData, "id");
  if (!id) return;
  if (!session) return toSale(id, { chyba: "forbidden" });
  // A7: ruční potvrzení QR jen se zaškrtnutým potvrzením (i při přímém POSTu).
  if (options.qrManual && formString(formData, "confirm") !== "1") {
    return toSale(id, { chyba: "qr_confirm" });
  }
  const sale = await getSale(id);
  if (!sale) return toSale(id, { chyba: "not_found" });
  // Vyřízení ostré prodejky jde kdykoli (platby převodem, storno chyb); testovací jen v testu.
  const outcome = await runForSaleYear(sale.year, async () => {
    const result = options.qrManual
      ? await confirmSaleQrPaid(session, id)
      : await changeSaleStatus(session, id, to, formString(formData, "note") ?? undefined);
    // Účtenka (#223 / A17): po zaplacení ji pošleme automaticky na dopsaný nebo uložený e-mail.
    const email = formString(formData, "email");
    const locale = formString(formData, "locale");
    const receipt =
      result === "ok" && to !== "cancelled"
        ? await sendSaleReceipt(session, id, {
            email: email || undefined,
            locale: locale || undefined,
          })
        : null;
    return { result, receipt };
  });
  revalidate();
  if (!outcome) return toSale(id, { chyba: "locked" });
  const { result, receipt } = outcome;
  if (result === "ok" && !isShadowYear(sale.year)) revalidateEntries();
  if (result !== "ok") return toSale(id, { chyba: result });
  const flash = options.qrManual ? "paid_qr" : to;
  if (receipt === "ok") return toSale(id, { ok: flash, uctenka: "1" });
  // Platba prošla; neplatný dopsaný e-mail jen varuje, účtenku jde poslat ručně.
  if (receipt === "invalid_email") return toSale(id, { ok: flash, uctenka: "neplatny" });
  return toSale(id, { ok: flash });
}

export async function markSalePaidCash(formData: FormData): Promise<void> {
  await changeStatus(formData, "paid_cash");
}

export async function markSalePaidBank(formData: FormData): Promise<void> {
  await changeStatus(formData, "paid_bank");
}

/**
 * A7: „Zaplaceno QR“ – obsluha viděla odeslanou platbu v bankovní aplikaci zákazníka.
 * Každý s pokladnou, vyžaduje zaškrtnuté potvrzení; zámky jako ostatní vyřízení (testovací
 * prodejka jen během testu).
 */
export async function confirmSaleQrPaidAction(formData: FormData): Promise<void> {
  await changeStatus(formData, "paid_bank", { qrManual: true });
}

export async function cancelSale(formData: FormData): Promise<void> {
  await changeStatus(formData, "cancelled");
}

/** Detail prodejky: nezaplacenou prodejku vrátit do košíku k úpravám (#378). */
export async function reopenCartAction(formData: FormData): Promise<void> {
  const session = await cashDeskActionSession();
  const id = formInt(formData, "id");
  if (!id) return;
  if (!session) return toSale(id, { chyba: "forbidden" });
  // Zpět do košíku = úprava prodejky: jen v den závodu (ostrá) nebo během testu (testovací).
  const mode = await writableDesk();
  if (!mode) return toSale(id, { chyba: "locked" });
  const result = await runInDesk(mode, () => reopenCart(session, id, mode.year));
  revalidate();
  if (result !== "ok") return toSale(id, { chyba: result });
  const locale = await getLocale();
  redirect({ href: { pathname: "/kancelar", query: { prodejka: String(id) } }, locale });
}

async function toItems(query: Record<string, string>): Promise<never> {
  const locale = await getLocale();
  redirect({ href: { pathname: "/kancelar/polozky", query }, locale });
  throw new Error("redirect");
}

/** Ceník: nová položka nebo úprava (id). Jen admin. */
export async function saveSaleItem(formData: FormData): Promise<void> {
  const session = await cashDeskActionSession("raceOffice.items");
  if (!session) return toItems({ chyba: "forbidden" });
  const parsed = parseSaleItemInput({
    name: formString(formData, "name") ?? "",
    price: formString(formData, "price") ?? "",
    sortOrder: formString(formData, "sortOrder") ?? "",
  });
  if (!parsed.ok) return toItems({ chyba: parsed.error });
  const id = formInt(formData, "id");
  const input = { name: parsed.name, price: parsed.price, sortOrder: parsed.sortOrder };
  if (id) {
    const ok = await updateSaleItem(session, id, input);
    revalidate();
    return toItems(ok ? { ok: "updated" } : { chyba: "not_found" });
  }
  const { year } = await currentRaceYear();
  await createSaleItem(session, year, input);
  revalidate();
  return toItems({ ok: "created" });
}

/** Ceník: aktivovat / deaktivovat položku (neaktivní se v pokladně nenabízí). Jen admin. */
export async function toggleSaleItem(formData: FormData): Promise<void> {
  const session = await cashDeskActionSession("raceOffice.items");
  if (!session) return toItems({ chyba: "forbidden" });
  const id = formInt(formData, "id");
  if (!id) return toItems({ chyba: "not_found" });
  const active = formString(formData, "active") === "1";
  const ok = await updateSaleItem(session, id, { active });
  revalidate();
  return toItems(ok ? { ok: active ? "activated" : "deactivated" } : { chyba: "not_found" });
}

/** Poslat (znovu) účtenku e-mailem z detailu prodejky (#223). */
export async function sendSaleReceiptAction(formData: FormData): Promise<void> {
  const session = await cashDeskActionSession();
  const id = formInt(formData, "id");
  if (!id) return;
  if (!session) return toSale(id, { chyba: "forbidden" });
  const sale = await getSale(id);
  if (!sale) return toSale(id, { chyba: "not_found" });
  const result = await runForSaleYear(sale.year, () =>
    sendSaleReceipt(session, id, {
      email: formString(formData, "email"),
      locale: formString(formData, "locale"),
    }),
  );
  revalidate();
  if (result === null) return toSale(id, { chyba: "locked" });
  if (result !== "ok") return toSale(id, { chyba: result });
  return toSale(id, { ok: "receipt" });
}
