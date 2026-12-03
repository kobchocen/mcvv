import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { Button } from "@/components/ui/button";
import { canAccess, requireSection } from "@/lib/admin/access";
import { Link, type Locale } from "@/i18n/routing";
import { staffLocale } from "@/lib/i18n/locale";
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
import { statsTranslator } from "@/lib/print/stats-labels";
import { STAT_SLUGS } from "@/lib/stats/core";

type PageProps = Readonly<{ params: Promise<{ locale: string }> }>;

export const metadata: Metadata = { title: "Tisky" };
export const dynamic = "force-dynamic";

const ACTION = "/api/admin/tisky";
const REPORTS = "/api/admin/tisk/prezentace";
const START_LIST = "/api/admin/startovka/pdf";
const card = "flex flex-col gap-3 border border-race-line/55 bg-race-surface p-5";
const input = "h-9 rounded border border-race-line bg-transparent px-2 text-sm";
const label = "flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-race-dim";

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
  const canOffice = await canAccess("prints.office", "read");
  const t = await getTranslations({ locale: locale as Locale, namespace: "PrintReports" });
  const lang = staffLocale(locale);
  const context = await loadOfficeContext();
  const { meta, settings } = context;
  const prizes = canOffice ? prizeList(context.prizeCategories) : [];
  const adult = canOffice && settings ? adultPrizeAmounts(settings) : [];
  const veteran = canOffice && settings ? veteranPrizeAmounts(settings) : [];
  const noPrizes = canOffice && prizes.length === 0;
  const results = !canOffice || noPrizes ? null : await loadCurrentResults(meta.year);
  const resultsText = results ? RESULTS_SOURCE_LABEL[results.source] : null;
  const statsT = statsTranslator();

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <h1 className="font-display text-3xl font-bold text-foreground dark:text-white">
          Tisky {meta.year}
        </h1>
        <p className="mt-3 max-w-3xl text-sm text-race-muted">
          PDF pro prezentaci, závodní kancelář a statistiky {meta.edition}. ročníku ({meta.raceDate}
          ). Data sestav pro prezentaci a kancelář se berou z přihlášek a z nastavení ročníku v
          okamžiku stažení. Tisk startovních čísel zůstává v sekci{" "}
          <Link
            href="/admin/tisk"
            className="font-medium text-race-accent underline-offset-2 hover:underline"
          >
            Tisk startovních čísel
          </Link>
          .
        </p>

        <section className="mt-8" data-testid="presentation-reports">
          <h2 className="font-display text-xl font-semibold">{t("heading")}</h2>
          <p className="mt-1 max-w-3xl text-sm text-race-muted">
            {t("intro", { year: meta.year })}
          </p>
          <div className="mt-4 grid gap-6 md:grid-cols-3">
            <form action={REPORTS} method="get" className={card}>
              <input type="hidden" name="sestava" value="prihlasky" />
              <input type="hidden" name="lang" value={lang} />
              <h3 className="font-semibold">{t("presentation")}</h3>
              <p className="text-sm text-race-muted">{t("presentationHint")}</p>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="stranky" value="1" />
                {t("pagePerRegistration")}
              </label>
              <Button type="submit" className="mt-auto self-start">
                {t("download")}
              </Button>
            </form>
            <form action={REPORTS} method="get" className={card}>
              <input type="hidden" name="sestava" value="abeceda" />
              <input type="hidden" name="lang" value={lang} />
              <h3 className="font-semibold">{t("alphabet")}</h3>
              <p className="text-sm text-race-muted">{t("alphabetHint")}</p>
              <Button type="submit" className="mt-auto self-start">
                {t("download")}
              </Button>
            </form>
            <form action={START_LIST} method="get" className={card}>
              <input type="hidden" name="rok" value={meta.year} />
              <input type="hidden" name="lang" value={lang} />
              <h3 className="font-semibold">{t("startList")}</h3>
              <p className="text-sm text-race-muted">{t("startListHint")}</p>
              <label className={label}>
                {t("order")}
                <select name="razeni" defaultValue="cas" className={`${input} w-56`}>
                  <option value="cas">{t("orderTime")}</option>
                  <option value="cislo">{t("orderBib")}</option>
                </select>
              </label>
              <Button type="submit" className="mt-auto self-start">
                {t("download")}
              </Button>
            </form>
          </div>
        </section>

        {canOffice ? (
          <>
            <section className="mt-10">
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
                  Ročník nemá vyplněné finanční odměny. Doplňte je v Ročníky → úprava ročníku, jinak
                  se arch ani obálka nevytvoří.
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
          </>
        ) : null}

        <section className="mt-10" data-testid="stats-prints">
          <h2 className="font-display text-xl font-semibold">Statistiky k tisku</h2>
          <p className="mt-1 max-w-3xl text-sm text-race-muted">
            Jednostránková PDF A4 (česky) k tisku a vyvěšení na závodě. Data ze statistik přes
            všechny ročníky, stejný obsah jako na veřejných stránkách statistik.
          </p>
          <div className="mt-4 grid gap-6 md:grid-cols-3">
            {STAT_SLUGS.map((slug) => (
              <form
                key={slug}
                action={`/api/statistiky/${slug}/pdf`}
                method="get"
                className={card}
                data-testid={`print-stat-${slug}`}
              >
                <h3 className="font-semibold">{statsT(`${slug}.title`)}</h3>
                <p className="text-sm text-race-muted">{statsT(`${slug}.intro`)}</p>
                <Button type="submit" className="mt-auto self-start">
                  Stáhnout PDF
                </Button>
              </form>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
