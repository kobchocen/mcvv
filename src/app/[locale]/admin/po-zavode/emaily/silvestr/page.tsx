import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { McvvCampaignMailActions } from "@/components/organisms/mcvv-campaign-mail-actions";
import { canAccess, requireSection } from "@/lib/admin/access";
import {
  enqueueSilvestrMailsAction,
  enqueueSilvestrPreviewAction,
} from "@/lib/admin/silvestr-mail-actions";
import { previewSilvestrMails } from "@/lib/mail/silvestr";
import { silvestrVariantFor } from "@/lib/mail/silvestr-core";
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
  styl?: string;
};

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}>;

export const metadata: Metadata = { title: "Silvestrovský e-mail" };

const ERRORS: Record<string, string> = {
  test_year: `V testovacím ročníku (${TEST_SHADOW_YEAR}) se silvestrovské e-maily neodesílají ani nezařazují do fronty.`,
  test_mode: "Právě běží testovací režim. Zařazení e-mailů do fronty je teď zablokované.",
  no_sample:
    "Tento běžec není mezi příjemci (nemá výsledek v cíli, spárovaný ověřený účet, nebo má příznak „neposílat“).",
  invalid_admin_email: "Váš účet nemá platnou e-mailovou adresu pro náhled.",
  year: "Neplatný ročník.",
};

export default async function AdminSilvestrMailsPage({ params, searchParams }: PageProps) {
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
  const preview = await previewSilvestrMails(year);
  const blockedMessage = preview.blocked
    ? ERRORS.test_year
    : preview.mailBlockedInTest
      ? ERRORS.test_mode
      : null;
  const flash =
    query.ok === "queued"
      ? `Do fronty bylo zařazeno ${query.n ?? "0"} silvestrovských e-mailů (přeskočeno ${query.preskoceno ?? "0"}).`
      : query.ok === "preview"
        ? `Testovací silvestrovský e-mail byl ${query.stav === "sent" ? "odeslán" : query.stav === "failed" ? "se nepodařilo odeslat" : "zařazen do fronty"}${query.komu ? ` na ${query.komu}` : ""}${query.bezec ? ` (ukázka pro běžce ${query.bezec}${query.styl && /^[ABCD]$/.test(query.styl) ? `, styl karty ${query.styl}` : ""})` : ""}.`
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
          Silvestrovský e-mail {year}
        </h1>
        <p className="mt-3 max-w-3xl text-sm text-race-muted">
          Silvestrovský e-mail s osobní kartou MCVV Wrapped jde jen běžcům s výsledkem v cíli
          ročníku, kteří mají spárovaný účet s ověřenou adresou. Každý dostane jeden e-mail o sobě
          na adresu svého účtu: kartu (náhodný styl A–D, pro každého příjemce stejný v testu i ostré
          rozesílce) v těle i v příloze a tajný odkaz na svou stránku /karta, kde si vybere jiný
          styl a kartu sdílí. Adresy s příznakem „neposílat“ se vynechají a už zařazené se přeskočí.
          Rozesílku spouštíte sami tlačítkem níže; nic se neodešle automaticky.
        </p>

        {flash ? (
          <p
            className="mt-6 border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-100"
            role="status"
            data-testid="silvestr-mail-flash"
          >
            {flash}
          </p>
        ) : null}
        {query.chyba && ERRORS[query.chyba] ? (
          <p
            className="mt-6 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-950 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100"
            role="alert"
            data-testid="silvestr-mail-error"
          >
            {ERRORS[query.chyba]}
          </p>
        ) : null}

        <dl className="mt-8 grid gap-4 sm:grid-cols-2" data-testid="silvestr-mail-counts">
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

        {preview.toSend.length > 0 ? (
          <section
            className="mt-8 border border-race-line bg-background px-4 py-4"
            data-testid="silvestr-mail-styles"
          >
            <h2 className="font-display text-lg font-semibold text-foreground">
              Styl karty podle příjemce
            </h2>
            <p className="mt-1 text-xs text-race-muted">
              Každý příjemce dostane jeden styl A–D, vylosovaný z jeho ID a roku; test i ostrá
              rozesílka mají stejný styl. Rozložení:{" "}
              {(["A", "B", "C", "D"] as const)
                .map(
                  (v) =>
                    v +
                    " " +
                    preview.toSend.filter((r) => silvestrVariantFor(r.runnerId, year) === v).length,
                )
                .join(", ")}
              .
            </p>
            <ul className="mt-3 grid gap-1 text-sm text-foreground sm:grid-cols-2">
              {preview.toSend.slice(0, 10).map((r) => (
                <li key={r.runnerId}>
                  Běžec {r.runnerId}: styl {silvestrVariantFor(r.runnerId, year)}
                </li>
              ))}
            </ul>
            {preview.toSend.length > 10 ? (
              <p className="mt-2 text-xs text-race-muted">
                Zobrazeno prvních 10 z {preview.toSend.length} příjemců. Styl konkrétního běžce
                uvidíte po zadání jeho ID do pole níže a odeslání testu.
              </p>
            ) : null}
          </section>
        ) : null}

        <McvvCampaignMailActions
          year={year}
          label="silvestrovské e-maily"
          canWrite={canWrite}
          blocked={preview.blocked || preview.mailBlockedInTest}
          blockedMessage={blockedMessage}
          toSend={t.toSend}
          adminEmail={session.email}
          previewAction={enqueueSilvestrPreviewAction}
          enqueueAction={enqueueSilvestrMailsAction}
          testIdPrefix="silvestr-mail"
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
