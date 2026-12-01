import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { McvvPhotosMailActions } from "@/components/organisms/mcvv-photos-mail-actions";
import { canAccess, requireSection } from "@/lib/admin/access";
import { previewPhotosMails } from "@/lib/mail/photos";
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

export const metadata: Metadata = { title: "E-maily fotogalerie" };

const ERRORS: Record<string, string> = {
  test_year: `V testovacím ročníku (${TEST_SHADOW_YEAR}) se e-maily o fotogalerii neodesílají ani nezařazují do fronty.`,
  test_mode:
    "Právě běží testovací režim. Zařazení e-mailů o fotogalerii do fronty je teď zablokované.",
  no_gallery: "Fotogalerie tohoto ročníku ještě nemá zveřejněné snímky.",
  no_sample: "Není k dispozici žádný vzorový příjemce pro náhled.",
  invalid_admin_email: "Váš účet nemá platnou e-mailovou adresu pro náhled.",
  year: "Neplatný ročník.",
};

export default async function AdminPhotosMailsPage({ params, searchParams }: PageProps) {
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

  const preview = await previewPhotosMails(year);
  const blockedMessage = preview.blocked
    ? ERRORS.test_year
    : preview.mailBlockedInTest
      ? ERRORS.test_mode
      : !preview.hasGallery
        ? ERRORS.no_gallery
        : null;
  const flash = flashMessage(query);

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
          E-maily fotogalerie {year}
        </h1>
        <p className="mt-3 max-w-3xl text-sm text-race-muted">
          Oznámení o dokončené fotogalerii jde spárovaným běžcům, kteří v ročníku mají oficiální
          výsledek nebo označené fotky. Galerie už váže snímky na běžce (`mcvv_bezec_fotka`): pokud
          má běžec označené fotky, e-mail uvede jejich počet a přímý odkaz. Vždy je v něm také odkaz
          na galerii ročníku a na IG kartu s daty ze závodu. Odhlášené adresy a už zařazené e-maily
          se přeskočí. Rozesílka v testovacím ročníku {TEST_SHADOW_YEAR} a v aktivním testovacím
          režimu je vypnutá.
        </p>

        {flash ? (
          <p
            className="mt-6 border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-100"
            role="status"
            data-testid="photos-mail-flash"
          >
            {flash}
          </p>
        ) : null}
        {query.chyba && ERRORS[query.chyba] ? (
          <p
            className="mt-6 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-950 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100"
            role="alert"
            data-testid="photos-mail-error"
          >
            {ERRORS[query.chyba]}
          </p>
        ) : null}

        <dl className="mt-8 grid gap-4 sm:grid-cols-2" data-testid="photos-mail-counts">
          <CountCard label="Celkem k odeslání" value={preview.totals.toSend} emphasize />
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

        <McvvPhotosMailActions
          year={year}
          canWrite={canWrite}
          blocked={preview.blocked || preview.mailBlockedInTest || !preview.hasGallery}
          blockedMessage={blockedMessage}
          toSend={preview.totals.toSend}
          adminEmail={session.email}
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
    return `Do fronty bylo zařazeno ${created} e-mailů o fotogalerii (přeskočeno ${skipped}).`;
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
    return `Testovací náhled e-mailu o fotogalerii byl ${status}${to}.${sample}`;
  }
  return null;
}
