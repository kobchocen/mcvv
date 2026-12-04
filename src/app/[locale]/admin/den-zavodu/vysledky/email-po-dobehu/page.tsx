import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { McvvFinishMailActions } from "@/components/organisms/mcvv-finish-mail-actions";
import { canAccess, requireSection } from "@/lib/admin/access";
import { FINISH_PREVIEW_SCENARIOS } from "@/lib/mail/finish-core";
import { latestEditionYear } from "@/lib/race/startlist-load";
import { Link, type Locale } from "@/i18n/routing";

type SearchParams = {
  rok?: string;
  ok?: string;
  chyba?: string;
  stav?: string;
  komu?: string;
};

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}>;

export const metadata: Metadata = { title: "E-mail po doběhu (zkouška)" };

const ERRORS: Record<string, string> = {
  test_mode:
    "Zkušební e-mail se teď neodeslal, protože požadavek běžel v testovacím kontextu (pošta se tam blokuje). Zkuste to znovu.",
  invalid_admin_email: "Váš účet nemá platnou e-mailovou adresu pro náhled.",
  invalid_scenario: "Neznámá varianta náhledu.",
  year: "Neplatný ročník.",
};

export default async function AdminFinishMailPage({ params, searchParams }: PageProps) {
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
  const flash = flashMessage(query);

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl">
        <p className="text-sm">
          <Link
            href={{ pathname: "/admin/den-zavodu/vysledky", query: { rok: String(year) } }}
            className="text-race-accent hover:underline"
          >
            ← Oficiální výsledky {year}
          </Link>
        </p>
        <h1 className="mt-4 font-display text-3xl font-bold text-foreground dark:text-white">
          E-mail po doběhu {year} (zkouška)
        </h1>
        <p className="mt-3 max-w-3xl text-sm text-race-muted">
          E-mail s předběžným cílovým časem dostane spárovaný běžec s ověřeným účtem automaticky dvě
          minuty po zapsání času v cíli. Ostrá verze se z administrace neposílá a tady se nezařazuje
          nic do fronty. Zkušební e-mail jde jen na vaši adresu a obsahuje vymyšlená data, takže ho
          můžete poslat kdykoli, i před závodem a i při běžícím testovacím režimu.
        </p>

        {flash ? (
          <p
            className="mt-6 border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-100"
            role="status"
            data-testid="finish-mail-flash"
          >
            {flash}
          </p>
        ) : null}
        {query.chyba && ERRORS[query.chyba] ? (
          <p
            className="mt-6 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-950 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100"
            role="alert"
            data-testid="finish-mail-error"
          >
            {ERRORS[query.chyba]}
          </p>
        ) : null}

        <McvvFinishMailActions
          year={year}
          canWrite={canWrite}
          adminEmail={session.email}
          scenarios={FINISH_PREVIEW_SCENARIOS}
        />
      </div>
    </main>
  );
}

function flashMessage(query: SearchParams): string | null {
  if (query.ok !== "preview") return null;
  const status =
    query.stav === "sent"
      ? "odeslán"
      : query.stav === "failed"
        ? "se nepodařilo odeslat"
        : "zařazen do fronty";
  const to = query.komu ? ` na ${query.komu}` : "";
  return `Zkušební e-mail po doběhu s ukázkovými daty byl ${status}${to}.`;
}
