import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { ConfirmSubmitButton } from "@/components/molecules/confirm-dialog";
import { McvvRefundQrDialog } from "@/components/organisms/mcvv-refund-qr-dialog";
import { Button } from "@/components/ui/button";
import { getAccess, requireSection } from "@/lib/admin/access";
import { McvvAdminSectionFrame } from "@/components/organisms/mcvv-admin-section-frame";
import { prisma } from "@/lib/db/client";
import { Link, type Locale } from "@/i18n/routing";
import {
  assignBankTx,
  ignoreBankTx,
  markEntryRefunded,
  markRefunded,
  refundCancelledBankTx,
} from "@/lib/payments/actions";
import { currentRaceYear } from "@/lib/entries/year";
import { latePaymentPending } from "@/lib/cron/cadence";
import { nextBankCheck } from "@/lib/cron/cadence-core";
import { fioMode, paymentsDryRun } from "@/lib/payments/job";
import { REASON_LABELS, type BankTxReason } from "@/lib/payments/match";
import { buildRefundQr } from "@/lib/payments/refund-qr";
import { formatRefundKc, loadEntryRefunds, refundStatusLabel } from "@/lib/payments/refunds";

type PageProps = Readonly<{ params: Promise<{ locale: string }> }>;

export const metadata: Metadata = { title: "Platby" };
export const dynamic = "force-dynamic";

const fmtDate = (d: Date) => d.toISOString().slice(0, 10);
const fmtTime = (d: Date | null | undefined) =>
  d ? d.toLocaleString("cs-CZ", { timeZone: "Europe/Prague" }) : "–";
const stateDate = (value: string | null | undefined) => {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};
const fmtWhen = (d: Date | null) =>
  d
    ? d.toLocaleString("cs-CZ", {
        timeZone: "Europe/Prague",
        weekday: "short",
        day: "numeric",
        month: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "–";
const fmtClock = (d: Date) =>
  d.toLocaleTimeString("cs-CZ", { timeZone: "Europe/Prague", hour: "2-digit", minute: "2-digit" });
const reasonLabel = (r: string | null) => (r ? (REASON_LABELS[r as BankTxReason] ?? r) : "");

const th = "py-2 pr-4";
const td = "py-2 pr-4 align-top";

const entryHref = (year: number, id: number) => ({
  pathname: "/admin/prihlasky/[rok]/[id]" as const,
  params: { rok: String(year), id: String(id) },
});

/** Kompaktní datum bez roku a sekund, např. „1. 12. 5:57“. */
const fmtCompactDateTime = (d: Date) =>
  d.toLocaleString("cs-CZ", {
    timeZone: "Europe/Prague",
    day: "numeric",
    month: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** Kalendářní den bankovní platby (`@db.Date` = půlnoc UTC), bez roku. */
const fmtCompactDate = (d: Date) =>
  d.toLocaleDateString("cs-CZ", { timeZone: "UTC", day: "numeric", month: "numeric" });

const fmtDateTitle = (d: Date) =>
  d.toLocaleDateString("cs-CZ", {
    timeZone: "UTC",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  });

function EntryRefCell({
  year,
  registrationId,
  name,
  email,
  title,
}: {
  year: number | null | undefined;
  registrationId: number | null | undefined;
  name?: string | null;
  email?: string | null;
  title?: string;
}) {
  const label =
    year != null && registrationId != null
      ? `${year}/${registrationId}`
      : `${year ?? "–"}/${registrationId ?? "–"}`;
  const ref =
    year != null && registrationId != null ? (
      <Link
        href={entryHref(year, registrationId)}
        className="font-medium text-race-accent hover:underline"
      >
        {label}
      </Link>
    ) : (
      label
    );
  const trimmedName = name?.trim() || null;
  const trimmedEmail = email?.trim() || null;
  let person = null;
  if (trimmedName) {
    person = (
      <div className="text-race-muted" title={trimmedEmail ?? undefined}>
        {trimmedName}
      </div>
    );
  } else if (trimmedEmail) {
    const short = trimmedEmail.length > 28 ? `${trimmedEmail.slice(0, 25)}…` : trimmedEmail;
    person = (
      <div className="text-race-muted" title={trimmedEmail}>
        {short}
      </div>
    );
  }
  return (
    <td className={td} title={title}>
      {ref}
      {person}
    </td>
  );
}

function RefundAmountCell({
  refundLabel,
  paidPlain,
  feePlain,
}: {
  refundLabel: string;
  paidPlain: string;
  feePlain?: string;
}) {
  return (
    <td className={td}>
      <div className="font-semibold tabular-nums">{refundLabel}</div>
      <div className="text-xs text-race-muted tabular-nums">
        {feePlain != null
          ? `zaplaceno ${paidPlain} · poplatek ${feePlain}`
          : `zaplaceno ${paidPlain}`}
      </div>
    </td>
  );
}

function CounterAccountCell({
  account,
  name,
}: {
  account: string | null | undefined;
  name?: string | null;
}) {
  return (
    <td className={td}>
      <div className="tabular-nums">{account?.trim() || "–"}</div>
      {name?.trim() ? <div className="text-xs text-race-muted">{name}</div> : null}
    </td>
  );
}

function StatusCell({
  label,
  compactWhen,
  fullWhen,
}: {
  label: string;
  compactWhen: string;
  fullWhen?: string;
}) {
  return (
    <td className={td}>
      <div>{label}</div>
      <div className="text-xs text-race-muted" title={fullWhen}>
        {compactWhen}
      </div>
    </td>
  );
}

export default async function AdminPaymentsPage({ params }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  await requireSection("entries.payments", "read");
  const { year } = await currentRaceYear();
  const [unmatchedAll, overpaid, recent, lastRuns, dryRunRows, entryRefunds] = await Promise.all([
    prisma.bankTx.findMany({ where: { status: "unmatched" }, orderBy: { date: "desc" } }),
    prisma.bankTx.findMany({
      where: { status: "matched", overpaid: { gt: 0 }, refundedAt: null },
      orderBy: { date: "desc" },
    }),
    prisma.bankTx.findMany({
      where: { status: { in: ["matched", "ignored"] } },
      orderBy: { id: "desc" },
      take: 30,
    }),
    prisma.jobRun.findMany({ where: { job: "payments" }, orderBy: { id: "desc" }, take: 5 }),
    prisma.bankTx.count({ where: { status: "dry_run" } }),
    loadEntryRefunds(year),
  ]);
  // Poslední / další kontrola banky (část 8): dotaz na Fio a adaptivní interval cronu (část 6).
  const now = new Date();
  const [stateRows, latePending] = await Promise.all([
    prisma.jobState.findMany({
      where: { name: { in: ["fio_last_request_at", "cron_slow_payments"] } },
    }),
    latePaymentPending(now),
  ]);
  const state = new Map(stateRows.map((row) => [row.name, row.value]));
  const lastRequest = stateDate(state.get("fio_last_request_at"));
  const next = nextBankCheck(now, stateDate(state.get("cron_slow_payments")), latePending);
  // Platby na zrušené přihlášky mají vlastní sekci (k vrácení); zrušenou přihlášku nelze obnovit.
  const cancelledTx = unmatchedAll.filter((tx) => tx.reason === "cancelled" && tx.year === year);
  const unmatched = unmatchedAll.filter((tx) => tx.reason !== "cancelled");
  const entryRefundKeys = new Set(entryRefunds.map((row) => `${row.year}:${row.registrationId}`));
  // Přeplatek už uvedený u přihlášky v bloku „K vrácení“ se v „Přeplatcích“ neopakuje.
  const overpaidOnly = overpaid.filter((tx) => {
    if (tx.year == null || tx.registrationId == null) return true;
    return !entryRefundKeys.has(`${tx.year}:${tx.registrationId}`);
  });
  const [cancelledQr, entryQr] = await Promise.all([
    Promise.all(
      cancelledTx.map((tx) =>
        buildRefundQr({
          amount: Math.round(Number(tx.amount)),
          counterAccount: tx.counterAccount,
          year: tx.year,
          registrationId: tx.registrationId,
          vs: tx.vs,
        }),
      ),
    ),
    Promise.all(
      entryRefunds.map((row) =>
        buildRefundQr({
          amount: row.refund,
          counterAccount: row.counterAccount,
          year: row.year,
          registrationId: row.registrationId,
        }),
      ),
    ),
  ]);
  const lastOk = lastRuns.find((r) => r.ok);
  const access = await getAccess();

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <McvvAdminSectionFrame
        title="Na této stránce"
        items={
          access.v2
            ? [
                { id: "nesparovane", label: "Nespárované" },
                { id: "preplatky", label: "Přeplatky na pohybu" },
                { id: "zrusene", label: "K vrácení" },
                { id: "sparovane", label: "Poslední spárované" },
              ]
            : null
        }
      >
        <div className="mx-auto max-w-6xl">
          <h1 className="font-display text-3xl font-bold text-foreground dark:text-white">
            Platby (Fio)
          </h1>
          <p className="mt-3 text-sm text-race-muted">
            Režim: {paymentsDryRun() ? "dry-run (jen záznam, bez párování)" : "párování"}, dotaz{" "}
            {fioMode() === "last" ? "/last/ + denní kontrola /periods/" : "/periods/"}. Poslední
            úspěšný běh: {fmtTime(lastOk?.finishedAt)}.
            {lastRuns[0] && lastRuns[0].ok === false
              ? ` Poslední běh selhal: ${lastRuns[0].error ?? ""}`
              : ""}
            {dryRunRows ? ` Záznamů v dry-run: ${dryRunRows}.` : ""}
          </p>
          <p className="mt-2 text-sm" data-testid="bank-check">
            Poslední kontrola banky (dotaz na Fio): <strong>{fmtWhen(lastRequest)}</strong>. Další
            kontrola: <strong>kolem {fmtClock(next.at)}</strong>{" "}
            {next.fast
              ? "– pozdní přihláška čeká na platbu, banka se kontroluje každou minutu."
              : "– běžně každých 15 min; každou minutu, jen když pozdní přihláška čeká na platbu."}
          </p>

          <h2 id="nesparovane" className="mt-10 scroll-mt-16 font-display text-2xl font-semibold">
            Nespárované ({unmatched.length})
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[56rem] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-race-line text-xs font-semibold uppercase tracking-wide text-race-dim">
                  <th className={th}>Datum</th>
                  <th className={th}>Částka</th>
                  <th className={th}>VS</th>
                  <th className={th}>Protistrana / zpráva</th>
                  <th className={th}>Důvod</th>
                  <th className={th}>Akce</th>
                </tr>
              </thead>
              <tbody>
                {unmatched.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-race-muted">
                      Žádné nespárované platby.
                    </td>
                  </tr>
                ) : (
                  unmatched.map((tx) => (
                    <tr key={tx.id} className="border-b border-race-line/50">
                      <td className={td}>{fmtDate(tx.date)}</td>
                      <td className={td}>
                        {Number(tx.amount)} {tx.currency}
                      </td>
                      <td className={td}>{tx.vs ?? "–"}</td>
                      <td className={td}>
                        {tx.counterName ?? ""} {tx.counterAccount ? `(${tx.counterAccount})` : ""}
                        {tx.message ? <div className="text-race-muted">{tx.message}</div> : null}
                      </td>
                      <td className={td}>
                        {reasonLabel(tx.reason)}
                        {tx.registrationId ? ` (přihláška ${tx.registrationId})` : ""}
                      </td>
                      <td className={td}>
                        <form action={assignBankTx} className="flex flex-wrap items-center gap-2">
                          <input type="hidden" name="id" value={tx.id} />
                          <input type="hidden" name="year" value={tx.year ?? ""} />
                          <input
                            name="registrationId"
                            inputMode="numeric"
                            placeholder="č. přihlášky"
                            defaultValue={tx.registrationId ?? ""}
                            className="h-8 w-24 rounded border border-race-line bg-transparent px-2"
                            aria-label="Číslo přihlášky"
                          />
                          <Button type="submit" size="sm" variant="outline">
                            Přiřadit
                          </Button>
                        </form>
                        <form
                          action={ignoreBankTx}
                          className="mt-2 flex flex-wrap items-center gap-2"
                        >
                          <input type="hidden" name="id" value={tx.id} />
                          <input
                            name="note"
                            placeholder="poznámka"
                            className="h-8 w-32 rounded border border-race-line bg-transparent px-2"
                            aria-label="Poznámka"
                          />
                          <Button type="submit" size="sm" variant="ghost">
                            Vyřízeno
                          </Button>
                        </form>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <h2 id="preplatky" className="mt-10 scroll-mt-16 font-display text-2xl font-semibold">
            Přeplatky k vrácení ({overpaidOnly.length})
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-race-line text-xs font-semibold uppercase tracking-wide text-race-dim">
                  <th className={th}>Datum</th>
                  <th className={th}>Přihláška</th>
                  <th className={th}>Zaplaceno</th>
                  <th className={th}>Přeplatek</th>
                  <th className={th}>Protiúčet</th>
                  <th className={th}></th>
                </tr>
              </thead>
              <tbody>
                {overpaidOnly.map((tx) => (
                  <tr key={tx.id} className="border-b border-race-line/50">
                    <td className={td}>{fmtDate(tx.date)}</td>
                    <td className={td}>
                      {tx.year}/{tx.registrationId}
                    </td>
                    <td className={td}>{Number(tx.amount)} Kč</td>
                    <td className={td}>{tx.overpaid} Kč</td>
                    <td className={td}>
                      {tx.counterName ?? ""} {tx.counterAccount ?? ""}
                    </td>
                    <td className={td}>
                      <form action={markRefunded}>
                        <input type="hidden" name="id" value={tx.id} />
                        <Button type="submit" size="sm" variant="outline">
                          Vráceno
                        </Button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 id="zrusene" className="mt-10 scroll-mt-16 font-display text-2xl font-semibold">
            K vrácení ({cancelledTx.length + entryRefunds.length})
          </h2>
          <p className="mt-2 text-sm text-race-muted">
            Odhlášky a přeplatky, u kterých je co vracet. Peníze vraťte na protiúčet a označte
            „Vráceno“. Platba, která přišla až po zrušení přihlášky, sem patří zvlášť (lze ji i
            přiřadit k jiné přihlášce, pokud šlo o chybný VS).
          </p>
          <p className="mt-2 flex flex-wrap gap-3 text-sm">
            <a
              href="/api/admin/platby/refunds.csv"
              className="font-medium text-race-accent hover:underline"
              data-testid="refunds-csv"
            >
              Stáhnout CSV
            </a>
            <a
              href="/api/admin/platby/refunds.abo"
              className="font-medium text-race-accent hover:underline"
              data-testid="refunds-abo"
            >
              Stáhnout ABO pro Fio
            </a>
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-race-line text-xs font-semibold uppercase tracking-wide text-race-dim">
                  <th className={th}>Přihláška</th>
                  <th className={th}>K vrácení</th>
                  <th className={th}>Protiúčet</th>
                  <th className={th}>Stav</th>
                  <th className={`${th} w-[1%] pr-0`}>Akce</th>
                </tr>
              </thead>
              <tbody>
                {cancelledTx.length + entryRefunds.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-race-muted">
                      Nic k vrácení.
                    </td>
                  </tr>
                ) : null}
                {cancelledTx.map((tx, i) => (
                  <tr key={`tx-${tx.id}`} className="border-b border-race-line/50">
                    <EntryRefCell
                      year={tx.year}
                      registrationId={tx.registrationId}
                      title={tx.message ?? undefined}
                    />
                    <RefundAmountCell
                      refundLabel={`${Number(tx.amount)} ${tx.currency}`}
                      paidPlain={String(Number(tx.amount))}
                    />
                    <CounterAccountCell account={tx.counterAccount} name={tx.counterName} />
                    <StatusCell
                      label="Platba po zrušení"
                      compactWhen={fmtCompactDate(tx.date)}
                      fullWhen={fmtDateTitle(tx.date)}
                    />
                    <td className={`${td} pr-0`}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {cancelledQr[i] ? (
                          <McvvRefundQrDialog
                            svg={cancelledQr[i]!.svg}
                            account={cancelledQr[i]!.account}
                            ibanDisplay={cancelledQr[i]!.ibanDisplay}
                            amountLabel={`${cancelledQr[i]!.amount} ${tx.currency}`}
                            vs={cancelledQr[i]!.vs}
                            message={cancelledQr[i]!.message}
                          >
                            <form action={refundCancelledBankTx}>
                              <input type="hidden" name="id" value={tx.id} />
                              <ConfirmSubmitButton
                                size="sm"
                                variant="outline"
                                title="Označit platbu jako vrácenou?"
                                description="Potvrďte, že částka už byla odeslána na protiúčet."
                                confirmLabel="Vráceno"
                              >
                                Vráceno
                              </ConfirmSubmitButton>
                            </form>
                          </McvvRefundQrDialog>
                        ) : (
                          <p className="text-xs text-race-muted">
                            Bez protiúčtu nelze vygenerovat QR.
                          </p>
                        )}
                        <form action={refundCancelledBankTx}>
                          <input type="hidden" name="id" value={tx.id} />
                          <ConfirmSubmitButton
                            size="sm"
                            variant="outline"
                            title="Označit platbu jako vrácenou?"
                            description="Potvrďte, že částka už byla odeslána na protiúčet."
                            confirmLabel="Vráceno"
                          >
                            Vráceno
                          </ConfirmSubmitButton>
                        </form>
                      </div>
                      <form
                        action={assignBankTx}
                        className="mt-2 flex flex-wrap items-center gap-1.5"
                      >
                        <input type="hidden" name="id" value={tx.id} />
                        <input type="hidden" name="year" value={tx.year ?? ""} />
                        <input
                          name="registrationId"
                          inputMode="numeric"
                          placeholder="jiná přihláška"
                          className="h-8 w-24 rounded border border-race-line bg-transparent px-2"
                          aria-label="Číslo jiné přihlášky"
                        />
                        <Button type="submit" size="sm" variant="ghost">
                          Přiřadit
                        </Button>
                      </form>
                    </td>
                  </tr>
                ))}
                {entryRefunds.map((r, i) => (
                  <tr
                    key={`reg-${r.year}-${r.registrationId}`}
                    className="border-b border-race-line/50"
                  >
                    <EntryRefCell
                      year={r.year}
                      registrationId={r.registrationId}
                      name={r.name}
                      email={r.email}
                    />
                    <RefundAmountCell
                      refundLabel={formatRefundKc(r.refund)}
                      paidPlain={String(r.paid)}
                      feePlain={String(r.fee)}
                    />
                    <CounterAccountCell account={r.counterAccount} name={r.counterName} />
                    <StatusCell
                      label={`${refundStatusLabel(r.status, "cs")}${
                        r.kind === "overpay"
                          ? " · přeplatek"
                          : r.kind === "empty"
                            ? " · bez běžců"
                            : r.autoCancelled
                              ? " · auto-storno"
                              : " · odhláška"
                      }`}
                      compactWhen={r.withdrawnAt ? fmtCompactDateTime(r.withdrawnAt) : "–"}
                      fullWhen={r.withdrawnAt ? fmtWhen(r.withdrawnAt) : undefined}
                    />
                    <td className={`${td} pr-0`}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {entryQr[i] ? (
                          <McvvRefundQrDialog
                            svg={entryQr[i]!.svg}
                            account={entryQr[i]!.account}
                            ibanDisplay={entryQr[i]!.ibanDisplay}
                            amountLabel={formatRefundKc(entryQr[i]!.amount)}
                            vs={entryQr[i]!.vs}
                            message={entryQr[i]!.message}
                          >
                            <form action={markEntryRefunded}>
                              <input type="hidden" name="year" value={r.year} />
                              <input type="hidden" name="registrationId" value={r.registrationId} />
                              <input type="hidden" name="amount" value={r.refund} />
                              <ConfirmSubmitButton
                                size="sm"
                                variant="outline"
                                title="Označit jako vrácené?"
                                description={`Potvrďte, že ${formatRefundKc(r.refund)} už bylo odesláno na protiúčet u přihlášky ${r.year}/${r.registrationId}.`}
                                confirmLabel="Vráceno"
                              >
                                Vráceno
                              </ConfirmSubmitButton>
                            </form>
                          </McvvRefundQrDialog>
                        ) : (
                          <p className="text-xs text-race-muted">
                            Bez protiúčtu nelze vygenerovat QR.
                          </p>
                        )}
                        <form action={markEntryRefunded}>
                          <input type="hidden" name="year" value={r.year} />
                          <input type="hidden" name="registrationId" value={r.registrationId} />
                          <input type="hidden" name="amount" value={r.refund} />
                          <ConfirmSubmitButton
                            size="sm"
                            variant="outline"
                            title="Označit jako vrácené?"
                            description={`Potvrďte, že ${formatRefundKc(r.refund)} už bylo odesláno na protiúčet u přihlášky ${r.year}/${r.registrationId}.`}
                            confirmLabel="Vráceno"
                          >
                            Vráceno
                          </ConfirmSubmitButton>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 id="sparovane" className="mt-10 scroll-mt-16 font-display text-2xl font-semibold">
            Poslední spárované
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-race-line text-xs font-semibold uppercase tracking-wide text-race-dim">
                  <th className={th}>Datum</th>
                  <th className={th}>Částka</th>
                  <th className={th}>VS</th>
                  <th className={th}>Stav</th>
                  <th className={th}>Poznámka</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((tx) => (
                  <tr key={tx.id} className="border-b border-race-line/50">
                    <td className={td}>{fmtDate(tx.date)}</td>
                    <td className={td}>{Number(tx.amount)} Kč</td>
                    <td className={td}>{tx.vs ?? "–"}</td>
                    <td className={td}>
                      {tx.status === "ignored"
                        ? "vyřízeno bez platby"
                        : tx.autoConfirmed
                          ? "spárováno, potvrzeno"
                          : tx.reason
                            ? `spárováno – ${reasonLabel(tx.reason)}`
                            : "spárováno"}
                      {tx.resolvedBy ? ` (${tx.resolvedBy})` : ""}
                    </td>
                    <td className={td}>{tx.note ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </McvvAdminSectionFrame>
    </main>
  );
}
