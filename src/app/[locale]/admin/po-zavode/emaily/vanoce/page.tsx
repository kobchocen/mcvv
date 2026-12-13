import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { McvvCampaignMailActions } from "@/components/organisms/mcvv-campaign-mail-actions";
import { canAccess, requireSection } from "@/lib/admin/access";
import {
  enqueueChristmasMailsAction,
  enqueueChristmasPreviewAction,
} from "@/lib/admin/christmas-mail-actions";
import { previewChristmasMails } from "@/lib/mail/christmas";
import { formatCount, historyText, yearInNumbersText } from "@/lib/mail/christmas-core";
import { formatRaceTime } from "@/lib/utils";
import { latestEditionYear } from "@/lib/race/startlist-load";
import { TEST_SHADOW_YEAR } from "@/lib/testmode/config-core";
import { Link, type Locale } from "@/i18n/routing";

type SearchParams = {
  rok?: string;
  ok?: string;
  chyba?: string;
  n?: string;
  preskoceno?: string;
  stav?: string;
  komu?: string;
  bezec?: string;
};

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}>;

export const metadata: Metadata = { title: "Vánoční e-mail" };

const ERRORS: Record<string, string> = {
  test_year: `V testovacím ročníku (${TEST_SHADOW_YEAR}) se vánoční e-maily neodesílají ani nezařazují do fronty.`,
  test_mode: "Právě běží testovací režim. Zařazení e-mailů do fronty je teď zablokované.",
  no_sample:
    "Tento běžec není mezi příjemci (nemá výsledek v cíli, spárovaný ověřený účet, nebo má příznak „neposílat“).",
  invalid_admin_email: "Váš účet nemá platnou e-mailovou adresu pro náhled.",
  no_numbers: "Ročník nemá žádné výsledky, čísla do e-mailu nejde spočítat.",
  year: "Neplatný ročník.",
};

export default async function AdminChristmasMailsPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  const session = await requireSection("afterRace", "read");
  const canWrite = await canAccess("afterRace", "write");
  const query = await searchParams;
  const parsedYear = Number.parseInt(query.rok ?? "", 10);
  const year =
    Number.isInteger(parsedYear) && parsedYear >= 1993 && parsedYear <= 9999
      ? parsedYear
      : await latestEditionYear();
  const preview = await previewChristmasMails(year);
  const blockedMessage = preview.blocked
    ? ERRORS.test_year
    : preview.mailBlockedInTest
      ? ERRORS.test_mode
      : null;
  const flash =
    query.ok === "queued"
      ? `Do fronty bylo zařazeno ${query.n ?? "0"} vánočních e-mailů (přeskočeno ${query.preskoceno ?? "0"}).`
      : query.ok === "preview"
        ? `Testovací vánoční e-mail byl ${query.stav === "sent" ? "odeslán" : query.stav === "failed" ? "se nepodařilo odeslat" : "zařazen do fronty"}${query.komu ? ` na ${query.komu}` : ""}${query.bezec ? ` (ukázka pro běžce ${query.bezec})` : ""}.`
        : null;
  const t = preview.totals;

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl">
        <p className="text-sm">
          <Link
            href={{ pathname: "/admin/po-zavode", query: { rok: String(year) } }}
            className="text-race-accent hover:underline"
          >
            ← Po závodě {year}
          </Link>
        </p>
        <h1 className="mt-4 font-display text-3xl font-bold text-foreground dark:text-white">
          Vánoční e-mail {year}
        </h1>
        <p className="mt-3 max-w-3xl text-sm text-race-muted">
          Vánoční e-mail s novinkami na webu (Souboj, Ročník v číslech, Historické výsledky, fotky
          podle klubu a kategorie) jde jen běžcům s výsledkem v cíli ročníku, kteří mají spárovaný
          účet s ověřenou adresou. Každý dostane jeden e-mail o sobě na adresu svého účtu, s jeho
          nejčastějším soupeřem a počtem jeho fotek ze všech ročníků. Adresy s příznakem „neposílat“
          se vynechají a už zařazené se přeskočí. Rozesílku spouštíte sami tlačítkem níže; nic se
          neodešle automaticky.
        </p>

        {flash ? (
          <p
            className="mt-6 border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-100"
            role="status"
            data-testid="christmas-mail-flash"
          >
            {flash}
          </p>
        ) : null}
        {query.chyba && ERRORS[query.chyba] ? (
          <p
            className="mt-6 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-950 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100"
            role="alert"
            data-testid="christmas-mail-error"
          >
            {ERRORS[query.chyba]}
          </p>
        ) : null}

        <dl className="mt-8 grid gap-4 sm:grid-cols-2" data-testid="christmas-mail-counts">
          <CountCard
            label="Celkem e-mailů k odeslání"
            value={t.toSend}
            emphasize
            hint={`Běžců v cíli: ${t.participants}, se spárovaným ověřeným účtem: ${t.paired}.`}
          />
          <CountCard
            label="Bez spárovaného účtu"
            value={t.unpaired}
            hint="Běžci v cíli bez spárovaného ověřeného účtu e-mail nedostanou."
          />
          <CountCard
            label="Vynecháno (neposílat / již zařazeno)"
            value={t.skippedOptOut + t.skippedAlreadyQueued}
            hint={`Neposílat: ${t.skippedOptOut}, již ve frontě: ${t.skippedAlreadyQueued}.`}
          />
        </dl>

        {preview.numbers ? (
          <section
            className="mt-8 border border-race-line bg-background px-4 py-4"
            data-testid="christmas-mail-numbers"
          >
            <h2 className="font-display text-lg font-semibold text-foreground">
              Čísla v e-mailu (počítá se z databáze)
            </h2>
            <p className="mt-1 text-xs text-race-muted">
              Stejná logika jako Ročník v číslech a Historické výsledky; nic se nezadává ručně.
            </p>
            <dl className="mt-3 grid gap-3 sm:grid-cols-3">
              <CountCard label="Výsledky ročníku" value={formatCount(preview.numbers.results)} />
              <CountCard label="Nováčci" value={formatCount(preview.numbers.newcomers)} />
              <CountCard
                label="Průměrný čas"
                value={formatRaceTime(preview.numbers.averageSeconds)}
                hint={
                  preview.numbers.previousAverageSeconds !== null
                    ? "Rok předtím: " + formatRaceTime(preview.numbers.previousAverageSeconds)
                    : undefined
                }
              />
              <CountCard
                label="Historie: výsledky"
                value={formatCount(preview.numbers.historyResults)}
              />
              <CountCard
                label="Historie: běžci"
                value={formatCount(preview.numbers.historyRunners)}
              />
              <CountCard label="Historie: ročníky" value={preview.numbers.historyEditions} />
            </dl>
            <p className="mt-4 text-sm text-foreground">{yearInNumbersText(preview.numbers)}</p>
            <p className="mt-2 text-sm text-foreground">{historyText(preview.numbers)}</p>
          </section>
        ) : null}

        <McvvCampaignMailActions
          year={year}
          label="vánoční e-maily"
          canWrite={canWrite}
          blocked={preview.blocked || preview.mailBlockedInTest}
          blockedMessage={blockedMessage}
          toSend={t.toSend}
          adminEmail={session.email}
          previewAction={enqueueChristmasPreviewAction}
          enqueueAction={enqueueChristmasMailsAction}
          testIdPrefix="christmas-mail"
        />
      </div>
    </main>
  );
}

function CountCard({
  label,
  value,
  emphasize = false,
  hint,
}: {
  label: string;
  value: number | string;
  emphasize?: boolean;
  hint?: string;
}) {
  return (
    <div className="border border-race-line bg-background px-4 py-4">
      <dt className="text-xs font-semibold uppercase tracking-wide text-race-dim">{label}</dt>
      <dd
        className={
          emphasize
            ? "mt-1 font-display text-3xl font-bold text-foreground"
            : "mt-1 font-display text-2xl font-semibold text-foreground"
        }
      >
        {value}
      </dd>
      {hint ? <p className="mt-1 text-xs text-race-muted">{hint}</p> : null}
    </div>
  );
}
