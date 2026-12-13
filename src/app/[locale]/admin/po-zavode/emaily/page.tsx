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
  varianta?: string;
  sdilena?: string;
  behu?: string;
};

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}>;

export const metadata: Metadata = { title: "E-maily fotogalerie" };

const PREVIEW_STATUS: Record<string, string> = {
  sent: "odeslán",
  failed: "se nepodařilo odeslat",
};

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
          E-mail o fotkách jde všem účastníkům ročníku (v cíli i DNF) na kontaktní adresu přihlášky,
          jeden e-mail na adresu. Běžec s označenou fotkou dostane varianta A (jedna jeho fotka v
          příloze i v těle a odkaz na jeho profil), běžec bez fotky variantu B (odkaz na galerii).
          Když z jedné adresy startovalo víc běžců, přijde jeden e-mail s odkazem na profil každého
          z nich. Adresy s příznakem „neposílat“ (nechci informace e-mailem, odhlášení z
          newsletteru) se vynechají a už zařazené se přeskočí. Rozesílka v testovacím ročníku{" "}
          {TEST_SHADOW_YEAR} a v aktivním testovacím režimu je vypnutá.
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
          <CountCard
            label="Celkem e-mailů k odeslání"
            value={preview.totals.toSend}
            emphasize
            hint={`Pokrývají ${preview.totals.runnersCovered} z ${preview.totals.participants} účastníků. Fotek v galerii: ${preview.galleryPhotoCount}.`}
          />
          <CountCard
            label="Varianta A / varianta B"
            value={`${preview.totals.variantA} / ${preview.totals.variantB}`}
            hint="A = má fotku, B = bez fotky (odkaz na galerii)"
          />
          <CountCard
            label="Sdílené adresy (víc běžců)"
            value={preview.totals.shared}
            hint={`Pokrývají ${preview.totals.sharedRunners} běžců, jeden e-mail na adresu`}
          />
          <CountCard
            label="Vynecháno (neposílat / již zařazeno)"
            value={preview.totals.skippedOptOut + preview.totals.skippedAlreadyQueued}
            hint={`Neposílat: ${preview.totals.skippedOptOut} adres (${preview.totals.skippedOptOutRunners} běžců), již ve frontě: ${preview.totals.skippedAlreadyQueued}. Bez e-mailu v přihlášce: ${preview.totals.withoutEmail}, neplatný e-mail: ${preview.totals.skippedInvalidEmail}.`}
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

function flashMessage(query: SearchParams): string | null {
  if (query.ok === "queued") {
    const created = query.n ?? "0";
    const skipped = query.preskoceno ?? "0";
    return `Do fronty bylo zařazeno ${created} e-mailů o fotogalerii (přeskočeno ${skipped}).`;
  }
  if (query.ok === "preview") {
    const status = PREVIEW_STATUS[query.stav ?? ""] ?? "zařazen do fronty";
    const to = query.komu ? ` na ${query.komu}` : "";
    const sample = query.varianta
      ? ` Ukázka: varianta ${query.varianta}${query.sdilena === "1" ? `, sdílená adresa (${query.behu} běžců)` : ""}.`
      : "";
    return `Testovací e-mail o fotogalerii byl ${status}${to}.${sample}`;
  }
  return null;
}
