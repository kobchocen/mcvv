import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { FileDown, PlayCircle, Trash2 } from "lucide-react";

import { McvvPublicNavbar } from "@/components/organisms";
import { nationalityField } from "@/lib/runner/nationality-field";
import { McvvEntryHeaderForm } from "@/components/organisms/mcvv-entry-header-form";
import { McvvClubDatalist } from "@/components/organisms/mcvv-club-datalist";
import { McvvLineClubSelect } from "@/components/organisms/mcvv-line-club-select";
import { McvvNewRunnerForm } from "@/components/organisms/mcvv-new-runner-form";
import { McvvQuickAdd, type QuickAddCopy } from "@/components/organisms/mcvv-quick-add";
import {
  EntryHeading,
  LateBibCards,
  StartInfoBadge,
  McvvLinkedRunnerEntry,
  McvvLockedEntry,
  McvvMyEntriesNav,
  type MyEntryNavItem,
} from "@/components/organisms/mcvv-my-entries";
import {
  McvvLateAlert,
  McvvLateCancelled,
  McvvLatePayment,
  McvvLateTotal,
} from "@/components/organisms/mcvv-late-entry";
import { activeSlot, slotOf } from "@/lib/slots/core";
import { loadLateBibView } from "@/lib/slots/late-bib-view";
import { isLateDeadlineCancel, myEntryCancelledNoticeKind } from "@/lib/entries/late-cancel-core";
import {
  LATE_DRAFT_TTL_MINUTES,
  LATE_PAY_MINUTES,
  lateReadOnlyBibSection,
} from "@/lib/slots/late-core";
import { entryDeadlineLabel } from "@/lib/slots/term-end";
import { McvvMessageBubble } from "@/components/organisms/mcvv-message-thread";
import { registrationThreadSummaries, summaryKey } from "@/lib/messages/store";
import { getMessageSettings } from "@/lib/settings/messages";
import { removeRunner } from "@/lib/entries/actions";
import { loadClubOptions } from "@/lib/entries/club";
import { clubOptionValue } from "@/lib/entries/club-options";
import { createLineFeeResolver } from "@/lib/entries/fee";
import { registrationFee, sumPayments } from "@/lib/entries/fee-total";
import { allocatePayments, paidRunnerIdSet } from "@/lib/entries/line-payment";
import { confirmCoverage } from "@/lib/entries/status";
import { loadMyEntry } from "@/lib/entries/load";
import { loadMyStartInfo } from "@/lib/entries/my-start";
import { presentMyEntries } from "@/lib/entries/visible-my-entries";
import { isNewbie } from "@/lib/entries/newbie";
import { loadAccountPromotionOptOut } from "@/lib/entries/account-promotion";
import { countPastStarts } from "@/lib/entries/starts";
import { BANK_ACCOUNT, BANK_BIC, BANK_IBAN, spdQrSvg, variableSymbol } from "@/lib/entries/spd";
import { formatDate, formatWeekdayDate } from "@/lib/format/date";
import { getSession, type SessionUser } from "@/lib/auth/session";
import { isReceiptEligible, receiptHref } from "@/lib/receipts/receipt-core";
import { prisma } from "@/lib/db/client";
import { Link } from "@/i18n/routing";
import { type Locale } from "@/i18n/routing";
import type { McvvHomepageContent } from "@/components/templates";
import { Button } from "@/components/ui/button";

/** Společná nabídka klubů pro všechna pole klubu na stránce. */
const CLUB_LIST_ID = "club-options";

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ overeno?: string }>;
}>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale: requestedLocale } = await params;
  const t = await getTranslations({ locale: requestedLocale as Locale, namespace: "Entries" });
  return { title: t("title") };
}

export default async function EntriesPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  const home = await getTranslations({ locale, namespace: "Home" });
  const copy = await getTranslations({ locale, namespace: "Entries" });
  const auth = await getTranslations({ locale, namespace: "Auth" });
  const session = await getSession();
  const { overeno } = await searchParams;
  const brand = home.raw("brand") as McvvHomepageContent["brand"];
  const nav = home.raw("nav") as McvvHomepageContent["nav"];

  return (
    <main className="min-h-screen bg-race-deep text-foreground">
      <McvvPublicNavbar content={{ brand, nav }} variant="solid" />
      <section className="px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-4xl">
          <div className="flex items-center gap-3">
            <span className="h-0.5 w-7 bg-race-accent" />
            <p className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-race-accent">
              {copy("eyebrow")}
            </p>
          </div>
          <h1 className="mt-5 font-display text-4xl font-bold text-foreground dark:text-white sm:text-5xl">
            {copy("title")}
          </h1>
          <Link
            href="/navod"
            className="mt-3 inline-flex items-center gap-2 font-display text-sm font-semibold text-race-accent underline-offset-4 hover:underline"
          >
            <PlayCircle className="size-5" aria-hidden="true" />
            {copy("guideLink")}
          </Link>
          {overeno === "1" && session ? (
            <p
              role="status"
              className="mt-6 rounded-md border border-race-accent/40 bg-race-accent/10 p-4 text-sm leading-6 text-foreground dark:text-white"
            >
              {auth("verifySuccess")}
            </p>
          ) : null}
          {session ? (
            <EntryBody session={session} locale={locale} copy={copy} />
          ) : (
            <div className="mt-8 grid max-w-md gap-4">
              <p className="text-base leading-7 text-race-muted">{copy("needAccount")}</p>
              <Button
                asChild
                className="h-11 bg-race-accent-solid font-display font-semibold text-white hover:bg-race-accent-solid-hover"
              >
                <Link href="/prihlaseni">{auth("title")}</Link>
              </Button>
              <Button asChild variant="outline" className="h-11 border-race-line bg-race-surface">
                <Link href="/registrace">{auth("registerTitle")}</Link>
              </Button>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

async function EntryBody({
  session,
  locale,
  copy,
}: {
  session: SessionUser;
  locale: Locale;
  copy: Awaited<ReturnType<typeof getTranslations>>;
}) {
  const email = session.email;
  // Nezávislá data souběžně (#189): stránka se po každé akci v přihlášce vykresluje znovu.
  const [entry, categories, noMail, clubOptions, messageSettings] = await Promise.all([
    loadMyEntry(email, session.id),
    prisma.category.findMany({ orderBy: { sort: "asc" } }),
    // Souhlas se zasíláním informací patří účtu (dřív jen přihlášce).
    loadAccountPromotionOptOut(email),
    // Všechna id klubů z číselníku, ne jen letošní ročník (Q35).
    loadClubOptions(),
    getMessageSettings(),
  ]);
  const { year, open, deadline, confirmedAt, cancelled, past, quick, quickHidden, payments } =
    entry;
  const { slot, writable, slots, awaiting, linked } = entry;
  // Uzavřenou prázdnou přihlášku (0 běžců, 0 plateb) na stránce neukazujeme.
  const { registration, locked, visibleOwnedCount, multi } = presentMyEntries({
    registration: entry.registration,
    registrationEditable: open && writable,
    registrationPayments: payments,
    locked: entry.locked,
    awaiting,
    linkedCount: linked.length,
  });
  // Q346: formuláře jen u přihlášky, kterou lze měnit (běžící termín); jinak jen čtení.
  const editable = open && writable;
  // Pozdní přihlášky: varování, košík s odesláním, platební obrazovka (NAVRH 2.3).
  const lateSlot = slotOf(slots, "late");
  const lateRunning = open && activeSlot(slots, new Date())?.type === "late";
  // Odeslaná pozdní přihláška čeká na platbu → dalšího běžce až po zaplacení / zrušení (Q344).
  const canAdd = open && !awaiting;
  const lateAlert =
    lateRunning && !awaiting ? <McvvLateAlert slots={slots} locale={locale} copy={copy} /> : null;
  const awaitingPanel = awaiting ? (
    <McvvLatePayment entry={awaiting} locale={locale} copy={copy} />
  ) : null;
  const lateCancelled = entry.cancelled.filter(isLateDeadlineCancel);
  const lateCancelledSections = lateCancelled.map((row) => (
    <McvvLateCancelled
      key={row.id}
      entry={{ year: row.year, id: row.id, payUntil: row.payUntil! }}
      slots={slots}
      locale={locale}
      copy={copy}
    />
  ));
  const anotherEntryText =
    lateRunning && lateSlot
      ? copy("lateAddAnother", {
          adult: lateSlot.feeAdult,
          youth: lateSlot.feeYouth,
          minutes: LATE_PAY_MINUTES,
        })
      : copy("addAnotherEntry");
  const lineRunnerIds = registration ? registration.lines.map((line) => line.runnerId) : [];
  const [account, startsById, startsCopy, nationality] = await Promise.all([
    registration ? null : prisma.user.findUnique({ where: { email }, select: { clubName: true } }),
    countPastStarts(lineRunnerIds, year),
    getTranslations({ locale, namespace: "Entrants" }),
    nationalityField(locale),
  ]);
  const defaultClubName = (registration?.name ?? account?.clubName ?? "").trim();
  const feeReasons = new Map<string, string | null>();
  // Seznam pořadatelů a výsledky se načtou jednou pro všechny řádky, ne pro každý zvlášť.
  const lineFee = createLineFeeResolver();
  if (registration) {
    for (const line of registration.lines) {
      const stored = line.entryFee ?? line.category.entryFee ?? 0;
      if (stored !== 0) {
        continue;
      }
      const { reason } = await lineFee(email, line.runnerId, line.category.entryFee);
      // Startovné zdarma pro pořadatele je jen interní pravidlo – veřejně se důvod neukazuje.
      feeReasons.set(
        line.runnerId,
        reason === "winner"
          ? copy("feeReasonWinner")
          : reason === "veteran"
            ? copy("feeReasonVeteran")
            : null,
      );
    }
  }
  const fee = registration ? registrationFee(registration.lines) : 0;
  const paid = sumPayments(payments);
  const paidIds = registration
    ? paidRunnerIdSet(
        allocatePayments(
          registration.lines.map((line) => ({
            runnerId: line.runnerId,
            fee: line.entryFee ?? 0,
            created: line.created,
          })),
          paid,
          confirmCoverage(registration.status, confirmedAt),
        ),
      )
    : new Set<string>();

  const due = fee - paid;
  const receiptReady =
    !!registration &&
    isReceiptEligible({
      status: registration.status,
      lineCount: registration.lines.length,
      fee,
      paid,
    });
  const hasLines = (registration?.lines.length ?? 0) > 0;
  // Q394: zaplacená pozdní přihláška i po konci pozdního termínu (jen čtení) ukazuje
  // čísla a časy startu, je-li startovka zveřejněná.
  const registrationBibs =
    registration && !editable && slot === "late"
      ? await loadLateBibView(
          { year, status: registration.status, lines: registration.lines },
          locale,
        )
      : null;
  // Q395: bez zveřejněné startovky text „přidělíme při losování“.
  const registrationBibSection = registration
    ? lateReadOnlyBibSection({
        slot,
        status: registration.status,
        editable,
        hasBibs: registrationBibs != null,
      })
    : null;
  // Q396: u pozdní přihlášky konec pozdního termínu místo běžné uzávěrky.
  const registrationDeadline = entryDeadlineLabel({ slot, deadline }, slots, locale);
  const qr =
    registration && hasLines && due > 0 ? await spdQrSvg(year, registration.id, due) : null;
  const vs = registration ? variableSymbol(year, registration.id) : "";
  const messagesEnabled = messageSettings.enabled;
  const msg = await getTranslations({ locale, namespace: "Messages" });
  const pastSummaries = messagesEnabled
    ? await registrationThreadSummaries(
        past.map((row) => ({ year: row.year, id: row.id })),
        "user",
      )
    : (new Map() as Awaited<ReturnType<typeof registrationThreadSummaries>>);

  const pastSection =
    past.length > 0 ? (
      <PastRegistrations past={past} summaries={pastSummaries} title={copy("past")} msg={msg} />
    ) : null;
  const otherCancelled = cancelled.filter((row) => !lateCancelled.includes(row));
  const cancelledNotice =
    otherCancelled.length > 0 ? (
      <p role="status" className="text-sm text-race-muted">
        {otherCancelled
          .map((row) => {
            const kind = myEntryCancelledNoticeKind(row);
            // Rozpracovaná pozdní přihláška zrušená bez odeslání (Q351).
            if (kind === "late_draft") {
              return copy("lateDraftCancelledNotice", {
                id: row.id,
                minutes: LATE_DRAFT_TTL_MINUTES,
              });
            }
            // Odeslaná pozdní přihláška zrušená uživatelem (nebo adminem před lhůtou).
            if (kind === "late_user") {
              return copy("lateUserCancelledNotice", { id: row.id });
            }
            return copy("cancelledNotice", { id: row.id });
          })
          .join(" ")}
      </p>
    ) : null;
  // Víc přihlášek v ročníku (po jedné na termín): přehled nahoře, uzavřené jen ke čtení dole.
  const primaryItem: MyEntryNavItem | null = registration
    ? { id: registration.id, slot, fee, paid, editable, draft: editable && slot === "late" }
    : null;
  const navItems: MyEntryNavItem[] = [
    ...(primaryItem ? [primaryItem] : []),
    ...(awaiting
      ? [
          {
            id: awaiting.id,
            slot: "late" as const,
            fee: registrationFee(awaiting.lines),
            paid: sumPayments(awaiting.payments),
            editable: false,
          },
        ]
      : []),
    ...locked.map((row) => ({
      id: row.id,
      slot: row.slot,
      fee: registrationFee(row.lines),
      paid: sumPayments(row.payments),
      editable: false,
    })),
    ...cancelled.map((row) => ({
      id: row.id,
      slot: row.slot,
      fee: 0,
      paid: 0,
      editable: false,
      cancelled: true,
    })),
    ...linked.map((row) => ({
      id: row.id,
      slot: row.slot,
      fee: row.line.fee,
      paid: row.line.paid ? row.line.fee : 0,
      editable: false,
      cancelled: row.cancelled,
    })),
  ];
  const entriesNav = multi ? <McvvMyEntriesNav year={year} items={navItems} copy={copy} /> : null;
  // Číslo a čas startu (stejný výpočet jako /startovka) u uzavřených a cizích přihlášek;
  // bez zveřejněné startovky se nevrací nic.
  const startInfo = await loadMyStartInfo(year, [
    // Hlavní přihláška po uzávěrce (jen čtení) ukazuje start stejně jako uzavřené.
    ...(registration && !editable ? registration.lines.map((line) => line.runnerId) : []),
    ...locked.flatMap((row) => row.lines.map((line) => line.runnerId)),
    ...linked.map((row) => row.line.runnerId),
  ]);
  const lockedBibs = await Promise.all(
    locked.map((row) =>
      row.slot === "late" && row.submittedAt ? loadLateBibView(row, locale) : null,
    ),
  );
  const lockedSections = locked.map((row, index) => (
    <McvvLockedEntry
      key={row.id}
      entry={row}
      slots={slots}
      locale={locale}
      copy={copy}
      bibs={lockedBibs[index]}
      starts={startInfo}
    />
  ));
  const linkedSections = linked.map((row) => (
    <McvvLinkedRunnerEntry
      key={`linked-${row.id}`}
      entry={row}
      copy={copy}
      start={startInfo[row.line.runnerId] ?? null}
    />
  ));

  if (!registration) {
    // Účet bez přihlášky (např. obsluha mezičasů nebo ještě nepřihlášený běžec):
    // přihláška vznikne až s prvním přidaným běžcem.
    return (
      <div className="mt-8 space-y-12">
        {/* Skrytý prvek jako první potomek: space-y (Tailwind 4) odsazuje jen spodní okraj. */}
        {canAdd ? <McvvClubDatalist id={CLUB_LIST_ID} clubs={clubOptions} /> : null}
        {awaitingPanel}
        {lateCancelledSections}
        {lateAlert}
        {open ? (
          <div className="grid gap-3">
            {deadline && !lateRunning ? (
              <p className="text-sm text-race-muted">
                {copy("standardUntil", { date: formatWeekdayDate(deadline, locale) })}
              </p>
            ) : null}
            {awaiting ? null : (
              <p className="text-base leading-7 text-foreground dark:text-white">
                {visibleOwnedCount > 0 || linked.length > 0
                  ? anotherEntryText
                  : copy("noRegistration", { year })}
              </p>
            )}
            {cancelledNotice}
            {entriesNav}
          </div>
        ) : (
          <div className="grid gap-3">
            <p className="text-base leading-7 text-race-muted">
              {copy("closedRead")}
              {deadline ? ` (${formatWeekdayDate(deadline, locale)})` : ""}
            </p>
            {cancelledNotice}
          </div>
        )}

        {linkedSections}

        {canAdd ? (
          <section>
            <h2 className="font-display text-2xl font-semibold">{copy("runners")}</h2>
            <p className="mt-2 max-w-2xl text-sm text-race-muted">
              {visibleOwnedCount > 0 || linked.length > 0
                ? copy("addAnotherEntryHint")
                : copy("noRegistrationHint")}
            </p>
            {quick.length > 0 || quickHidden.length > 0 ? (
              <McvvQuickAdd
                year={year}
                registrationId={null}
                runners={quick}
                hidden={quickHidden}
                clubName={defaultClubName}
                copy={quickAddCopy(copy)}
              />
            ) : null}
            <div className="mt-8">
              <h3 className="font-display text-lg font-semibold">{copy("newRunner")}</h3>
              <McvvNewRunnerForm
                year={year}
                registrationId={null}
                categories={categories}
                clubListId={CLUB_LIST_ID}
                defaultClubName={defaultClubName}
                nationality={nationality}
                copy={newRunnerCopy(copy)}
              />
            </div>
          </section>
        ) : null}

        {lockedSections}

        {pastSection}
      </div>
    );
  }

  return (
    <div className="mt-8 space-y-12">
      {editable ? <McvvClubDatalist id={CLUB_LIST_ID} clubs={clubOptions} /> : null}
      {registrationDeadline && !lateRunning ? (
        <p className="text-sm text-race-muted">
          {copy("deadline")}: {registrationDeadline}
          {editable ? "" : ` — ${copy("readOnly")}`}
        </p>
      ) : null}
      {cancelledNotice}
      {lateCancelledSections}
      {lateAlert}
      {entriesNav}
      {linkedSections}
      {multi && primaryItem ? (
        <div id={`p${registration.id}`} className="scroll-mt-28">
          <EntryHeading item={primaryItem} copy={copy} />
        </div>
      ) : null}

      <section>
        <McvvEntryHeaderForm
          key={`${registration.name ?? ""}:${noMail ? "N" : ""}`}
          year={year}
          id={registration.id}
          name={registration.name ?? ""}
          noMail={noMail}
          email={email}
          open={editable}
          copy={{
            name: copy("name"),
            email: copy("email"),
            noMail: copy("noMail"),
            save: copy("save"),
            saved: copy("saved"),
          }}
        />
      </section>

      {registrationBibSection === "cards" && registrationBibs ? (
        <section>
          <LateBibCards bibs={registrationBibs} copy={copy} headingLevel="h2" />
        </section>
      ) : registrationBibSection === "pending" ? (
        <section>
          <h2 className="font-display text-2xl font-semibold">{copy("lateBibsTitle")}</h2>
          <p className="mt-2 max-w-2xl rounded-md border border-race-line/60 p-3 text-sm leading-6 text-race-muted">
            {copy.rich("latePaidBibPending", {
              b: (chunks) => <b className="text-foreground dark:text-white">{chunks}</b>,
            })}
          </p>
        </section>
      ) : null}

      <section>
        <h2 className="font-display text-2xl font-semibold">{copy("runners")}</h2>
        <div className="mt-4 md:overflow-x-auto">
          <table className="block w-full border-collapse text-left text-sm md:table md:min-w-[40rem]">
            <thead className="hidden md:table-header-group">
              <tr className="border-b border-race-line text-xs font-semibold uppercase tracking-wide text-race-dim">
                <th className="py-2 pr-3">{copy("runnerName")}</th>
                <th className="py-2 pr-3">{copy("birthCol")}</th>
                <th className="py-2 pr-3">{copy("club")}</th>
                <th className="py-2 pr-3">{copy("category")}</th>
                <th className="py-2 pr-3">{copy("fee")}</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody className="grid gap-3 md:table-row-group">
              {registration.lines.map((line) => {
                const starts = startsById.get(line.runnerId) ?? 0;
                return (
                  <tr
                    key={line.runnerId}
                    className="grid grid-cols-[1fr_auto] gap-x-3 rounded-[12px] border border-race-line/60 p-4 md:table-row md:rounded-none md:border-0 md:border-b md:border-race-line/40 md:p-0"
                  >
                    <td className="col-start-1 row-start-1 pb-2 md:py-2.5 md:pr-3">
                      <span className="font-semibold md:font-medium">{line.runner.name}</span>
                      <span className="mt-0.5 block text-xs text-race-muted sm:ml-2 sm:mt-0 sm:inline">
                        {isNewbie(starts)
                          ? startsCopy("newbie")
                          : startsCopy("starts", { count: starts })}
                      </span>
                      {editable || registrationBibs ? null : (
                        <StartInfoBadge
                          info={startInfo[line.runnerId]}
                          copy={copy}
                          className="mt-1.5 flex w-fit"
                        />
                      )}
                    </td>
                    <td className="col-span-2 flex items-center justify-between gap-3 border-t border-race-line/40 py-2 md:table-cell md:border-0 md:py-2.5 md:pr-3">
                      <span className="text-xs font-semibold uppercase tracking-wide text-race-dim md:hidden">
                        {copy("birthCol")}
                      </span>
                      {line.runnerId.slice(0, 4)}
                    </td>
                    <td className="col-span-2 grid gap-1.5 border-t border-race-line/40 py-2 md:table-cell md:border-0 md:py-2.5 md:pr-3">
                      <span className="text-xs font-semibold uppercase tracking-wide text-race-dim md:hidden">
                        {copy("club")}
                      </span>
                      {editable ? (
                        <McvvLineClubSelect
                          year={year}
                          registrationId={registration.id}
                          runnerId={line.runnerId}
                          clubName={clubOptionValue(line.clubId, line.club.name, clubOptions)}
                          listId={CLUB_LIST_ID}
                        />
                      ) : (
                        line.club.name
                      )}
                    </td>
                    <td className="col-span-2 flex items-center justify-between gap-3 border-t border-race-line/40 py-2 md:table-cell md:border-0 md:py-2.5 md:pr-3">
                      <span className="text-xs font-semibold uppercase tracking-wide text-race-dim md:hidden">
                        {copy("category")}
                      </span>
                      {line.category.name}
                    </td>
                    <td className="col-span-2 flex items-center justify-between gap-3 border-t border-race-line/40 pt-2 md:table-cell md:border-0 md:py-2.5 md:pr-3">
                      <span className="text-xs font-semibold uppercase tracking-wide text-race-dim md:hidden">
                        {copy("fee")}
                      </span>
                      <span>
                        {line.entryFee ?? line.category.entryFee}
                        {feeReasons.get(line.runnerId) ? (
                          <span className="ml-2 text-xs text-race-muted">
                            {feeReasons.get(line.runnerId)}
                          </span>
                        ) : null}
                        <span
                          className={
                            paidIds.has(line.runnerId)
                              ? "ml-2 text-xs font-medium text-emerald-700 dark:text-emerald-300"
                              : "ml-2 text-xs font-medium text-red-700 dark:text-red-300"
                          }
                        >
                          {paidIds.has(line.runnerId) ? copy("runnerPaid") : copy("runnerUnpaid")}
                        </span>
                      </span>
                    </td>
                    <td className="col-start-2 row-start-1 -mr-2 -mt-2 md:m-0 md:table-cell md:py-2.5">
                      {editable ? (
                        <form action={removeRunner}>
                          <input type="hidden" name="year" value={year} />
                          <input type="hidden" name="registrationId" value={registration.id} />
                          <input type="hidden" name="runnerId" value={line.runnerId} />
                          <button
                            type="submit"
                            aria-label={copy("remove")}
                            className="inline-flex size-11 items-center md:size-9 justify-center text-race-muted hover:text-foreground"
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                          </button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {editable && (quick.length > 0 || quickHidden.length > 0) ? (
          <McvvQuickAdd
            year={year}
            registrationId={registration.id}
            runners={quick}
            hidden={quickHidden}
            clubName={defaultClubName}
            copy={quickAddCopy(copy)}
          />
        ) : null}

        {editable ? (
          <div className="mt-8">
            <h3 className="font-display text-lg font-semibold">{copy("newRunner")}</h3>
            <McvvNewRunnerForm
              year={year}
              registrationId={registration.id}
              categories={categories}
              clubListId={CLUB_LIST_ID}
              defaultClubName={defaultClubName}
              nationality={nationality}
              copy={newRunnerCopy(copy)}
            />
          </div>
        ) : null}
      </section>

      {editable && slot === "late" ? (
        <McvvLateTotal year={year} id={registration.id} lines={registration.lines} copy={copy} />
      ) : (
        <section>
          <h2 className="font-display text-2xl font-semibold">{copy("payment")}</h2>
          <p className="mt-2 text-sm text-race-muted">
            {copy("feeTotal")}: {fee} Kč · {copy("paid")}: {paid} Kč · {copy("due")}:{" "}
            {Math.max(0, due)} Kč
          </p>
          {qr ? (
            <div className="mt-4 max-w-sm">
              <div
                className="aspect-square max-w-[16rem] bg-white p-2 [&_svg]:h-full [&_svg]:w-full"
                dangerouslySetInnerHTML={{ __html: qr }}
              />
              <dl className="mt-4 grid gap-1 text-sm">
                <div>
                  {copy("account")}: {BANK_ACCOUNT} (Fio)
                </div>
                <div>IBAN: {BANK_IBAN}</div>
                <div>BIC: {BANK_BIC}</div>
                <div>
                  {copy("vs")}: {vs}
                </div>
                <div>
                  {copy("due")}: {due} Kč
                </div>
              </dl>
            </div>
          ) : !hasLines ? (
            <p className="mt-3 text-sm text-race-muted">{copy("addRunnersFirst")}</p>
          ) : fee > 0 && paid >= fee ? (
            <div className="mt-3 grid gap-3">
              <p className="text-sm text-race-muted">{copy("paidInFull")}</p>
              {receiptReady ? (
                <Button
                  asChild
                  variant="outline"
                  className="h-10 w-fit border-race-line bg-race-surface"
                >
                  <a href={receiptHref(year, registration.id, locale)} download>
                    <FileDown className="size-4" aria-hidden="true" />
                    {copy("receiptDownload")}
                  </a>
                </Button>
              ) : null}
            </div>
          ) : fee === 0 ? (
            <p className="mt-3 text-sm text-race-muted">{copy("noFeeDue")}</p>
          ) : null}
          <ul className="mt-4 text-sm text-race-muted">
            {payments.map((payment) => (
              <li key={payment.id}>
                {payment.date ? formatDate(payment.date, locale) : "—"} — {payment.amount ?? 0} Kč
              </li>
            ))}
          </ul>
        </section>
      )}

      {lockedSections}

      {pastSection}
    </div>
  );
}

type EntriesCopy = Awaited<ReturnType<typeof getTranslations>>;

/** Texty rychlé nabídky (šablony s `{name}` / `{count}` se plní v komponentě). */
function quickAddCopy(copy: EntriesCopy): QuickAddCopy {
  return {
    quickAdd: copy("quickAdd"),
    runnerTitle: copy.raw("quickAddTitle") as string,
    hint: copy("quickHint"),
    hide: copy.raw("quickHide") as string,
    hiddenNotice: copy.raw("quickHiddenNotice") as string,
    undo: copy("quickUndo"),
    hiddenToggle: copy.raw("quickHiddenToggle") as string,
    hiddenShow: copy("quickHiddenShow"),
    hiddenCollapse: copy("quickHiddenCollapse"),
    restore: copy.raw("quickRestore") as string,
    restoreAll: copy("quickRestoreAll"),
    allHidden: copy("quickAllHidden"),
    error: copy("quickError"),
  };
}

function newRunnerCopy(copy: EntriesCopy) {
  return {
    firstName: copy("firstName"),
    lastName: copy("lastName"),
    birthYear: copy("birthYear"),
    sex: copy("sex"),
    sexPlaceholder: copy("sexPlaceholder"),
    sexRequired: copy("sexRequired"),
    categoryPlaceholder: copy("categoryPlaceholder"),
    male: copy("male"),
    female: copy("female"),
    category: copy("category"),
    club: copy("club"),
    clubOptional: copy("clubOptional"),
    clubHint: copy("clubHint"),
    add: copy("add"),
    ambiguous: copy("ambiguous"),
    taken: copy("taken"),
    invalid: copy("invalidRunner"),
  };
}

function PastRegistrations({
  past,
  summaries,
  title,
  msg,
}: {
  past: { year: number; id: number; name: string | null; lines: unknown[] }[];
  summaries: Awaited<ReturnType<typeof registrationThreadSummaries>>;
  title: string;
  msg: EntriesCopy;
}) {
  return (
    <section>
      <h2 className="font-display text-2xl font-semibold">{title}</h2>
      <ul className="mt-3 text-sm text-race-muted">
        {past.map((row) => {
          const summary = summaries.get(summaryKey(row.year, row.id));
          return (
            <li key={`${row.year}-${row.id}`} className="flex flex-wrap items-center gap-2">
              <span>
                {row.year} · {row.name} · {row.lines.length}
              </span>
              {summary ? (
                <Link
                  href={{ pathname: "/zpravy/[id]", params: { id: String(summary.threadId) } }}
                  aria-label={msg("sectionTitle")}
                >
                  <McvvMessageBubble
                    count={summary.count}
                    unread={summary.unread}
                    label={msg("sectionTitle")}
                  />
                </Link>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export const dynamic = "force-dynamic";
