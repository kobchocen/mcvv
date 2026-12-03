import type { Metadata } from "next";
import type { ReactNode } from "react";
import { setRequestLocale } from "next-intl/server";

import { Button } from "@/components/ui/button";
import { requireSection } from "@/lib/admin/access";
import { type Locale } from "@/i18n/routing";
import {
  loadCurrentResults,
  loadOfficeContext,
  RESULTS_SOURCE_LABEL,
} from "@/lib/print/load-office";
import {
  adultPrizeAmounts,
  formatKc,
  formatThousands,
  prizeList,
  prizeTotal,
  veteranPrizeAmounts,
  type OfficePrint,
} from "@/lib/print/office-core";

type PageProps = Readonly<{ params: Promise<{ locale: string }> }>;

export const metadata: Metadata = { title: "Tisky" };
export const dynamic = "force-dynamic";

const ACTION = "/api/admin/tisky";
const card = "flex flex-col gap-3 border border-race-line/55 bg-race-surface p-5";

type PrintCard = {
  id: OfficePrint;
  title: string;
  hint: string;
  needsPrizes?: boolean;
  extra?: ReactNode;
};

const REGISTRATION_CARDS: PrintCard[] = [
  {
    id: "prihlasky",
    title: "Seznam přihlášek",
    hint: "Každá přihláška s hlavičkou (typ, kontakt, kluby, stav platby a doplatek) a seznamem přihlášených běžců. A4, víc stran.",
  },
  {
    id: "abeceda",
    title: "Abecední seznam závodníků",
    hint: "Příjmení a jméno, ročník, klub, kategorie, startovní číslo a číslo přihlášky. A4, víc stran.",
  },
  {
    id: "kategorie",
    title: "Kategorie s ročníky",
    hint: "Kategorie, rozsah ročníků narození pro tento ročník, čísla, počet přihlášených a finanční odměny. 1 strana A4.",
  },
];

const VOUCHER_CARDS: PrintCard[] = [
  {
    id: "poukazky",
    title: "Poukázky na občerstvení (150 Kč)",
    hint: "1× A4 naležato (4× A6) pro pořadatele — dynamicky podle aktuálního ročníku.",
  },
];

const PRIZE_CARDS: PrintCard[] = [
  {
    id: "podpisy",
    title: "Podpisový arch finančních odměn",
    hint: "1 strana A4, dva sloupce (muži vlevo, ženy vpravo): pořadí, odměna, jméno a podpis. Jména se doplní z výsledků, pokud už jsou k dispozici.",
    needsPrizes: true,
    extra: (
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="jmena" value="0" />
        prázdný arch bez jmen
      </label>
    ),
  },
  {
    id: "obalka",
    title: "Obálka na hotovost",
    hint: "Strana 1: šablona obálky A4 k vystřižení (matice kategorie × místo, rozpis bankovek, podpisy). Strana 2: výběr z banky po bankovkách a rozpis po kategoriích.",
    needsPrizes: true,
  },
];

function amounts(values: number[]): string {
  return values.length ? `${values.map(formatThousands).join(" / ")} Kč` : "nenastaveno";
}

function PrintForm({ item, disabled }: { item: PrintCard; disabled: boolean }) {
  return (
    <form action={ACTION} method="get" className={card} data-testid={`print-${item.id}`}>
      <input type="hidden" name="sestava" value={item.id} />
      <h3 className="font-semibold">{item.title}</h3>
      <p className="text-sm text-race-muted">{item.hint}</p>
      {item.extra}
      <Button type="submit" className="mt-auto self-start" disabled={disabled}>
        Stáhnout PDF
      </Button>
    </form>
  );
}

export default async function AdminPrintsPage({ params }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  await requireSection("prints", "read");
  const context = await loadOfficeContext();
  const { meta, settings } = context;
  const prizes = prizeList(context.prizeCategories);
  const adult = settings ? adultPrizeAmounts(settings) : [];
  const veteran = settings ? veteranPrizeAmounts(settings) : [];
  const noPrizes = prizes.length === 0;
  const results = noPrizes ? null : await loadCurrentResults(meta.year);
  const resultsText = results ? RESULTS_SOURCE_LABEL[results.source] : null;

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <h1 className="font-display text-3xl font-bold text-foreground dark:text-white">
          Tisky {meta.year}
        </h1>
        <p className="mt-3 max-w-3xl text-sm text-race-muted">
          PDF pro závodní kancelář a vyhlášení {meta.edition}. ročníku ({meta.raceDate}). Data se
          berou z přihlášek a z nastavení ročníku v okamžiku stažení. Startovní čísla, prezentace a
          startovka jsou dál v sekci Tisk čísel a sestav.
        </p>

        <section className="mt-8">
          <h2 className="font-display text-xl font-semibold">Závodní kancelář</h2>
          <div className="mt-4 grid gap-6 md:grid-cols-3">
            {REGISTRATION_CARDS.map((item) => (
              <PrintForm key={item.id} item={item} disabled={false} />
            ))}
          </div>
        </section>

        <section className="mt-10">
          <h2 className="font-display text-xl font-semibold">Občerstvení</h2>
          <div className="mt-4 grid gap-6 md:grid-cols-3">
            {VOUCHER_CARDS.map((item) => (
              <PrintForm key={item.id} item={item} disabled={false} />
            ))}
          </div>
        </section>

        <section className="mt-10">
          <h2 className="font-display text-xl font-semibold">Finanční odměny</h2>
          <p className="mt-1 max-w-3xl text-sm text-race-muted" data-testid="prize-settings">
            Podle nastavení ročníku: muži a ženy {amounts(adult)}, veteránské kategorie{" "}
            {amounts(veteran)}. Celkem {prizes.length} odměn v {context.prizeCategories.length}{" "}
            kategoriích, {formatKc(prizeTotal(prizes))}.
          </p>
          {resultsText ? (
            <p className="mt-2 max-w-3xl text-sm text-race-muted">{resultsText}</p>
          ) : null}
          {noPrizes ? (
            <p
              className="mt-3 max-w-3xl border border-race-line bg-race-surface p-3 text-sm text-foreground"
              role="status"
            >
              Ročník nemá vyplněné finanční odměny. Doplňte je v Ročníky → úprava ročníku, jinak se
              arch ani obálka nevytvoří.
            </p>
          ) : null}
          <div className="mt-4 grid gap-6 md:grid-cols-3">
            {PRIZE_CARDS.map((item) => (
              <PrintForm
                key={item.id}
                item={item}
                disabled={Boolean(item.needsPrizes) && noPrizes}
              />
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
