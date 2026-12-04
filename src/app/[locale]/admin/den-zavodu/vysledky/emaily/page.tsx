import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { McvvResultsMailActions } from "@/components/organisms/mcvv-results-mail-actions";
import { canAccess, requireSection } from "@/lib/admin/access";
import { previewResultsMails } from "@/lib/mail/results";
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
  vzor?: string;
};

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}>;

export const metadata: Metadata = { title: "E-maily oficiálních výsledků" };

const ERRORS: Record<string, string> = {
  test_year: `V testovacím ročníku (${TEST_SHADOW_YEAR}) se výsledkové e-maily neodesílají ani nezařazují do fronty.`,
  test_mode:
    "Právě běží testovací režim. Zařazení výsledkových e-mailů do fronty je teď zablokované.",
  unpublished: "Oficiální výsledky ještě nejsou zveřejněné.",
  no_sample: "Není k dispozici žádný vzorový příjemce pro náhled.",
  invalid_admin_email: "Váš účet nemá platnou e-mailovou adresu pro náhled.",
  invalid_scenario: "Neznámá varianta náhledu.",
  year: "Neplatný ročník.",
};

export default async function AdminResultsMailsPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  const session = await requireSection("raceControl.official", "read");
  const canWrite = await canAccess("raceControl.official", "write");
  const query = await searchParams;
  const parsedYear = Number.parseInt(query.rok ?? "", 10);
  const year =
    Number.isInteger(parsedYear) && parsedYear >= 1993 && parsedYear <= 9999
      ? parsedYear
      : await latestEditionYear();

  const preview = await previewResultsMails(year);
  const blockedMessage = preview.blocked
    ? ERRORS.test_year
    : preview.mailBlockedInTest
      ? ERRORS.test_mode
      : !preview.published
        ? ERRORS.unpublished
        : null;
  const flash = flashMessage(query);

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl">
        <p className="text-sm">
          <Link href="/admin/den-zavodu/vysledky" className="text-race-accent hover:underline">
            ← Oficiální výsledky {year}
          </Link>
        </p>
        <h1 className="mt-4 font-display text-3xl font-bold text-foreground dark:text-white">
          E-maily oficiálních výsledků {year}
        </h1>
        <p className="mt-3 max-w-3xl text-sm text-race-muted">
          Přehled příjemců oficiálního výsledkového e-mailu. Přihlašovatelé dostanou výsledky běžců
          z přihlášky (u spárovaného účtu nahoře zvýrazněný blok „Tvůj výsledek“ s pořadím mezi muži
          nebo mezi ženami, pořadím v kategorii, mezičasy, srovnáním s PB a odkazem na IG kartu).
          Spárovaní běžci přihlášení pod jiným e-mailem dostanou vlastní osobní zprávu. Odhlášené
          adresy a už zařazené e-maily se přeskočí. Rozesílka v testovacím ročníku{" "}
          {TEST_SHADOW_YEAR} a v aktivním testovacím režimu je vypnutá.
        </p>

        {flash ? (
          <p
            className="mt-6 border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-100"
            role="status"
            data-testid="results-mail-flash"
          >
            {flash}
          </p>
        ) : null}
        {query.chyba && ERRORS[query.chyba] ? (
          <p
            className="mt-6 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-950 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100"
            role="alert"
            data-testid="results-mail-error"
          >
            {ERRORS[query.chyba]}
          </p>
        ) : null}

        <p className="mt-4 text-sm">
          <Link
            href={{
              pathname: "/admin/den-zavodu/vysledky/email-po-dobehu",
              query: { rok: String(year) },
            }}
            className="text-race-accent hover:underline"
            data-testid="results-mail-finish-link"
          >
            Zkušební e-mail po doběhu (s cílovým časem) →
          </Link>
        </p>

        <dl className="mt-8 grid gap-4 sm:grid-cols-2" data-testid="results-mail-counts">
          <CountCard label="Celkem k odeslání" value={preview.totals.toSend} emphasize />
          <CountCard label="Z toho přihlašovatelům" value={preview.totals.entrants} />
          <CountCard label="Z toho samostatně spárovaným běžcům" value={preview.totals.linked} />
          <CountCard
            label="Přeskočeno (opt-out / již zařazeno)"
            value={preview.totals.skippedOptOut + preview.totals.skippedAlreadyQueued}
            hint={
              preview.totals.skippedOptOut || preview.totals.skippedAlreadyQueued
                ? `Odhlášení: ${preview.totals.skippedOptOut}, již ve frontě: ${preview.totals.skippedAlreadyQueued}`
                : undefined
            }
          />
        </dl>

        <McvvResultsMailActions
          year={year}
          canWrite={canWrite}
          blocked={preview.blocked || preview.mailBlockedInTest || !preview.published}
          blockedMessage={blockedMessage}
          toSend={preview.totals.toSend}
          adminEmail={session.email}
          hasPairedEntrant={preview.eligible.some(
            (draft) => draft.source === "entrant" && draft.yourResult != null,
          )}
          hasUnlinkedEntrant={preview.eligible.some(
            (draft) => draft.source === "entrant" && draft.yourResult == null,
          )}
          hasLinkedRunner={preview.eligible.some((draft) => draft.source === "linked")}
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
  value: number;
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

function flashMessage(query: SearchParams): string | null {
  if (query.ok === "queued") {
    const created = query.n ?? "0";
    const skipped = query.preskoceno ?? "0";
    return `Do fronty bylo zařazeno ${created} oficiálních výsledkových e-mailů (přeskočeno ${skipped}).`;
  }
  if (query.ok === "sample") {
    const status =
      query.stav === "sent"
        ? "odeslán"
        : query.stav === "failed"
          ? "se nepodařilo odeslat"
          : "zařazen do fronty";
    const to = query.komu ? ` na ${query.komu}` : "";
    return `Zkušební výsledkový e-mail s ukázkovými daty byl ${status}${to}.`;
  }
  if (query.ok === "preview") {
    const status =
      query.stav === "sent"
        ? "odeslán"
        : query.stav === "failed"
          ? "se nepodařilo odeslat"
          : "zařazen do fronty";
    const to = query.komu ? ` na ${query.komu}` : "";
    const sample = query.vzor ? ` Vzorový příjemce: ${query.vzor}.` : "";
    return `Testovací náhled výsledkového e-mailu byl ${status}${to}.${sample}`;
  }
  return null;
}
