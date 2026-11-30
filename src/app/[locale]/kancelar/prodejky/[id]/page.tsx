import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import {
  McvvCashDeskForbidden,
  McvvCashDeskNav,
  saleStatusClass,
} from "@/components/organisms/mcvv-cash-desk-nav";
import { McvvPollRefresh } from "@/components/organisms/mcvv-poll-refresh";
import { McvvSaleReceiptPaySync } from "@/components/organisms/mcvv-sale-receipt-pay-sync";
import { Link, type Locale } from "@/i18n/routing";
import { canAccess } from "@/lib/admin/access";
import { BANK_ACCOUNT, BANK_IBAN, spdPaymentQrSvg } from "@/lib/entries/spd";
import {
  cancelSale,
  confirmSaleQrPaidAction,
  markSalePaidBank,
  markSalePaidCash,
  reopenCartAction,
  sendSaleReceiptAction,
} from "@/lib/sales/actions";
import { cartTotals, isSaleAwaitingPayment, isSaleOpen } from "@/lib/sales/cart-core";
import { RECEIPT_LOCALES } from "@/lib/sales/receipt-mail";
import { isSaleManualBankPaid, saleQrMessage } from "@/lib/sales/core";
import { deskOwnsSale, getDeskMode } from "@/lib/sales/desk-mode";
import { cashDeskPageSession } from "@/lib/sales/guard";
import { getSale } from "@/lib/sales/sales";
import { isShadowYear } from "@/lib/testmode/config-core";

type PageProps = Readonly<{
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "CashDesk" });
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

const czk = (value: number) => `${value.toLocaleString("cs-CZ")} Kč`;
const when = (d: Date | null) =>
  d ? d.toLocaleString("cs-CZ", { timeZone: "Europe/Prague" }) : "–";
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

const FLASH_OK = new Set(["paid_cash", "paid_bank", "paid_qr", "cancelled", "receipt"]);
const FLASH_ERR = new Set([
  "forbidden",
  "locked",
  "not_found",
  "not_unpaid",
  "not_closed",
  "invalid_email",
  "no_email",
  "qr_confirm",
]);

/**
 * Detail prodejky (#207): QR platba, stav, „Zaplaceno hotově“, storno. Rozpracovaná prodejka
 * (košík, #378) QR ani platbu neukazuje – jen odkaz zpět do pokladny a storno.
 */
export default async function SaleDetailPage({ params, searchParams }: PageProps) {
  const { locale, id } = await params;
  setRequestLocale(locale as Locale);
  const session = await cashDeskPageSession("/kancelar/prodejky");
  if (!session) return <McvvCashDeskForbidden />;
  const t = await getTranslations({ locale: locale as Locale, namespace: "CashDesk" });
  const saleId = /^\d{1,9}$/.test(id) ? Number(id) : 0;
  const sale = saleId ? await getSale(saleId) : null;
  if (!sale) notFound();
  const query = await searchParams;
  const ok = one(query.ok);
  const err = one(query.chyba);
  // A1: testovací prodejka (9026) jde vyřídit jen během běžícího testu; úpravy košíku jen
  // v režimu, kterému prodejka patří (ostrá v den závodu, testovací během testu).
  const mode = await getDeskMode();
  const testSale = isShadowYear(sale.year);
  const settle = !testSale || (mode.kind === "test" && mode.writable && mode.year === sale.year);
  const editable = deskOwnsSale(mode, sale.year);
  const unpaid = sale.status === "unpaid" && settle;
  const open = isSaleOpen(sale);
  const awaiting = isSaleAwaitingPayment(sale);
  const totals = cartTotals(sale.lines);
  const qr = awaiting
    ? await spdPaymentQrSvg({ amount: sale.total, vs: sale.vs, message: saleQrMessage(sale.vs) })
    : null;
  const btn = "h-14 w-full font-display text-lg font-bold";
  const receiptEmail = sale.email ?? "";
  const receiptLocaleValue = sale.locale ?? "cs";
  const receiptPayFields = (
    <>
      <input type="hidden" name="email" data-receipt-sync="email" defaultValue={receiptEmail} />
      <input
        type="hidden"
        name="locale"
        data-receipt-sync="locale"
        defaultValue={receiptLocaleValue}
      />
    </>
  );
  const receiptInputs = (
    <>
      <label className="text-sm font-semibold" htmlFor="receipt-email">
        {t("receiptTitle")}
      </label>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <input
          id="receipt-email"
          name="email"
          type="email"
          maxLength={128}
          defaultValue={receiptEmail}
          placeholder={t("receiptEmailPlaceholder")}
          className="h-11 border border-race-line/60 bg-race-deep px-2 text-sm"
        />
        <select
          name="locale"
          data-receipt-locale=""
          defaultValue={receiptLocaleValue}
          aria-label={t("receiptLocale")}
          className="h-11 border border-race-line/60 bg-race-deep px-2 text-sm"
        >
          {RECEIPT_LOCALES.map((code) => (
            <option key={code} value={code}>
              {code.toUpperCase()}
            </option>
          ))}
        </select>
      </div>
    </>
  );
  // A7: ruční potvrzení QR smí každý, kdo v pokladně zapisuje (na rozdíl od admin-only převodu).
  const canConfirmQr = awaiting && unpaid && (await canAccess("raceOffice.cash", "write"));

  return (
    <main className="min-h-screen bg-race-deep text-foreground">
      {awaiting ? <McvvPollRefresh intervalMs={15_000} /> : null}
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-3 pb-10 pt-4">
        <McvvCashDeskNav session={session} active="sales" />
        {testSale ? (
          <p
            role="status"
            className="bg-amber-500 px-3 py-2 text-sm font-bold text-black"
            data-testid="sale-test"
          >
            {t("saleTest", { year: sale.year })}
          </p>
        ) : null}
        {FLASH_OK.has(ok) ? (
          <p
            role="status"
            className="border border-emerald-500/60 bg-emerald-500/10 p-3 text-sm font-semibold"
          >
            {t(`flash_${ok}`)}
            {one(query.uctenka) === "1" ? ` ${t("flash_receiptAuto")}` : ""}
          </p>
        ) : null}
        {one(query.uctenka) === "neplatny" ? (
          <p
            role="status"
            className="border border-amber-500/60 bg-amber-500/10 p-3 text-sm font-semibold"
            data-testid="sale-receipt-invalid"
          >
            {t("flash_receiptInvalid")}
          </p>
        ) : null}
        {FLASH_ERR.has(err) ? (
          <p
            role="alert"
            className="border border-red-500/60 p-3 text-sm text-red-600 dark:text-red-400"
          >
            {t(`flashError_${err}`)}
          </p>
        ) : null}

        <section className="grid gap-4 border border-race-line/60 bg-race-surface p-4 sm:grid-cols-[1fr_auto]">
          <div className="grid content-start gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-semibold">
                {t("saleTitle", { number: sale.number })}
              </h2>
              <span
                className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${saleStatusClass(sale.status)}`}
                data-testid="sale-status"
              >
                {t(open ? "status_open" : `status_${sale.status}`)}
              </span>
            </div>
            <p
              className="font-display text-5xl font-bold tabular-nums text-foreground dark:text-white"
              data-testid="sale-total"
            >
              {czk(sale.total)}
            </p>
            {totals.runners > 0 && totals.merch > 0 ? (
              <p className="text-sm text-race-muted" data-testid="sale-split">
                {t("cartSplit", { entries: czk(totals.entries), merch: czk(totals.merch) })}
              </p>
            ) : null}
            {open ? (
              <p
                className="border border-amber-500/60 bg-amber-500/10 p-2 text-sm"
                data-testid="sale-open"
              >
                {t("saleOpenHint")}
              </p>
            ) : null}
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-race-muted">{t("vs")}</dt>
              <dd className="font-mono text-lg font-semibold" data-testid="sale-vs">
                {sale.vs}
              </dd>
              <dt className="text-race-muted">{t("account")}</dt>
              <dd>
                {BANK_ACCOUNT} (Fio) · IBAN {BANK_IBAN}
              </dd>
              <dt className="text-race-muted">{t("message")}</dt>
              <dd>{saleQrMessage(sale.vs)}</dd>
              {sale.registrationId != null ? (
                <>
                  <dt className="text-race-muted">{t("onsiteRegistration")}</dt>
                  <dd data-testid="sale-registration">
                    {t("onsiteRegistrationValue", {
                      year: sale.year,
                      id: sale.registrationId,
                    })}
                    {sale.status === "cancelled" ? ` · ${t("onsiteRegistrationReleased")}` : ""}
                  </dd>
                </>
              ) : null}
              <dt className="text-race-muted">{t("createdBy")}</dt>
              <dd>
                {sale.createdByName}, {when(sale.createdAt)}
              </dd>
              {sale.paidAt ? (
                <>
                  <dt className="text-race-muted">{t("paidBy")}</dt>
                  <dd data-testid="sale-paid">
                    {sale.paidByName === "fio" ? t("paidByFio") : sale.paidByName},{" "}
                    {when(sale.paidAt)}
                    {isSaleManualBankPaid(sale) ? (
                      <span
                        className="block text-xs text-race-muted"
                        data-testid="sale-paid-manual"
                      >
                        {t("paidManualPendingBank")}
                      </span>
                    ) : null}
                  </dd>
                </>
              ) : null}
              {sale.cancelledAt ? (
                <>
                  <dt className="text-race-muted">{t("cancelledBy")}</dt>
                  <dd>
                    {sale.cancelledBy}, {when(sale.cancelledAt)}
                  </dd>
                </>
              ) : null}
            </dl>
          </div>
          {qr ? (
            <div className="justify-self-center">
              <div
                className="aspect-square w-64 bg-white p-2 [&_svg]:h-full [&_svg]:w-full"
                data-testid="sale-qr"
                dangerouslySetInnerHTML={{ __html: qr }}
              />
              <p className="mt-2 max-w-64 text-center text-xs text-race-muted">{t("qrHint")}</p>
            </div>
          ) : null}
        </section>

        <section className="border border-race-line/60 bg-race-surface">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-race-line text-xs font-semibold uppercase tracking-wide text-race-dim">
                <th className="px-3 py-2">{t("colItem")}</th>
                <th className="px-3 py-2 text-right">{t("colQty")}</th>
                <th className="px-3 py-2 text-right">{t("colPrice")}</th>
                <th className="px-3 py-2 text-right">{t("colLineTotal")}</th>
              </tr>
            </thead>
            <tbody>
              {sale.lines.map((line) => (
                <tr key={line.id} className="border-b border-race-line/40">
                  <td className="px-3 py-2">{line.name}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{line.quantity}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{czk(line.unitPrice)}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">
                    {czk(line.lineTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <McvvSaleReceiptPaySync>
          {open ? null : unpaid ? (
            <div
              className="grid gap-2 border border-race-line/60 bg-race-surface p-3"
              data-testid="sale-receipt"
            >
              {receiptInputs}
              <p className="text-xs text-race-muted">{t("receiptPayHint")}</p>
            </div>
          ) : (
            <form
              action={sendSaleReceiptAction}
              className="grid gap-2 border border-race-line/60 bg-race-surface p-3"
              data-testid="sale-receipt"
            >
              <input type="hidden" name="id" value={sale.id} />
              {receiptInputs}
              {sale.receiptSentAt ? (
                <p className="text-xs text-race-muted">
                  {t("receiptSent", { at: when(sale.receiptSentAt) })}
                </p>
              ) : null}
              <button
                type="submit"
                className="h-11 border border-race-line bg-race-surface text-sm font-semibold"
              >
                {sale.receiptSentAt ? t("receiptResend") : t("receiptSend")}
              </button>
            </form>
          )}

          {open && editable ? (
            <Link
              href={{ pathname: "/kancelar", query: { prodejka: String(sale.id) } }}
              className={`${btn} flex items-center justify-center bg-race-accent-solid text-white hover:bg-race-accent-solid-hover`}
              data-testid="sale-continue"
            >
              {t("cartContinue")}
            </Link>
          ) : null}

          {unpaid ? (
            <section className="grid gap-3" aria-label={t("actions")}>
              {awaiting ? (
                <form action={markSalePaidCash}>
                  <input type="hidden" name="id" value={sale.id} />
                  {receiptPayFields}
                  <button
                    type="submit"
                    className={`${btn} bg-emerald-700 text-white hover:bg-emerald-800`}
                    data-testid="mark-cash"
                  >
                    {t("markCash")}
                  </button>
                </form>
              ) : null}
              {canConfirmQr ? (
                <form
                  action={confirmSaleQrPaidAction}
                  className="grid gap-2 border border-emerald-600/50 p-3"
                  data-testid="mark-qr-form"
                >
                  <input type="hidden" name="id" value={sale.id} />
                  {receiptPayFields}
                  <p className="text-xs text-race-muted">{t("markQrHint")}</p>
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="confirm"
                      value="1"
                      required
                      className="mt-0.5 h-5 w-5 shrink-0"
                      data-testid="mark-qr-confirm"
                    />
                    {t("markQrConfirm", { amount: czk(sale.total), vs: sale.vs })}
                  </label>
                  <button
                    type="submit"
                    className="h-12 w-full border border-emerald-700 bg-emerald-700/10 font-display text-base font-bold text-emerald-800 hover:bg-emerald-700/20 dark:text-emerald-300"
                    data-testid="mark-qr"
                  >
                    {t("markQr")}
                  </button>
                </form>
              ) : null}
              {awaiting && editable ? (
                <form action={reopenCartAction} className="grid gap-1">
                  <input type="hidden" name="id" value={sale.id} />
                  <button
                    type="submit"
                    className="h-11 border border-race-line bg-race-surface text-sm font-semibold"
                    data-testid="sale-reopen"
                  >
                    {t("cartReopen")}
                  </button>
                  <span className="text-xs text-race-muted">{t("cartReopenHint")}</span>
                </form>
              ) : null}
              {awaiting && (await canAccess("raceOffice.bankPaid", "write")) ? (
                <form
                  action={markSalePaidBank}
                  className="grid gap-2 border border-race-line/60 p-3"
                >
                  <input type="hidden" name="id" value={sale.id} />
                  {receiptPayFields}
                  <label className="text-xs text-race-muted" htmlFor="note">
                    {t("markBankHint")}
                  </label>
                  <input
                    id="note"
                    name="note"
                    maxLength={200}
                    className="h-11 border border-race-line/60 bg-race-deep px-2 text-sm"
                    placeholder={t("markBankNote")}
                  />
                  <button
                    type="submit"
                    className="h-11 border border-race-line bg-race-surface text-sm font-semibold"
                  >
                    {t("markBank")}
                  </button>
                </form>
              ) : null}
              <form
                action={cancelSale}
                className="flex flex-wrap items-center gap-3 border border-red-500/40 p-3"
              >
                <input type="hidden" name="id" value={sale.id} />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="confirm" value="1" required className="h-5 w-5" />
                  {t("cancelConfirm")}
                </label>
                <button
                  type="submit"
                  className="h-11 border border-red-500/60 px-4 text-sm font-semibold text-red-600 dark:text-red-400"
                >
                  {t("cancel")}
                </button>
              </form>
            </section>
          ) : null}
        </McvvSaleReceiptPaySync>

        {open ? null : (
          <Link
            href="/kancelar"
            className={`${btn} flex items-center justify-center bg-race-accent-solid text-white hover:bg-race-accent-solid-hover`}
            data-testid="new-sale"
          >
            {t("newSale")}
          </Link>
        )}
      </div>
    </main>
  );
}

export const dynamic = "force-dynamic";
