import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { Button } from "@/components/ui/button";
import { requireSection } from "@/lib/admin/access";
import { prisma } from "@/lib/db/client";
import { type Locale } from "@/i18n/routing";
import { currentRaceYear } from "@/lib/entries/year";
import { championBibList } from "@/lib/print/bib-start";
import { BIB_PARTNER_CATEGORIES, DEFAULT_BATCH } from "@/lib/print/bibs-core";
import { loadPrintStartList } from "@/lib/print/load-bibs";
import { formatClock, startTimeForBib } from "@/lib/race/start-time";
import { McvvAdminReserveForm } from "@/components/organisms/mcvv-admin-reserve-form";
import { categoryRunnerCounts, liveTakenBibs, loadReserve } from "@/lib/sales/onsite-reserve";

type PageProps = Readonly<{ params: Promise<{ locale: string }> }>;

export const metadata: Metadata = { title: "Tisk startovních čísel" };
export const dynamic = "force-dynamic";

const ACTION = "/api/admin/tisk/cisla";
const input = "h-9 rounded border border-race-line bg-transparent px-2 text-sm";
const label = "flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-race-dim";
const card = "border border-race-line/55 bg-race-surface p-5";

function ChampionField({ value }: { value: string }) {
  return (
    <label className={label}>
      Zlaté číslo (obhájci mužů a žen)
      <input
        name="red"
        defaultValue={value}
        className={`${input} w-40`}
        aria-label="Čísla obhájců mužů a žen"
      />
    </label>
  );
}

export default async function AdminPrintBibsPage({ params }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  await requireSection("startlist.print", "read");
  const { year: raceYear } = await currentRaceYear();
  const [startList, partners, reserve, counts, takenBibs] = await Promise.all([
    loadPrintStartList(),
    prisma.sponsor.findMany({
      where: { active: true, category: { in: [...BIB_PARTNER_CATEGORIES] } },
      orderBy: [{ category: "asc" }, { order: "asc" }, { id: "asc" }],
      select: { id: true, name: true },
    }),
    loadReserve(raceYear),
    categoryRunnerCounts(raceYear),
    liveTakenBibs(raceYear),
  ]);
  const { year, settings } = startList;
  const { model } = settings;
  const numbered = startList.rows.length;
  const champions = championBibList(settings.champions).join(", ");
  const categoryName = new Map(settings.categories.map((category) => [category.id, category.name]));
  const reserveTotalCount = Object.values(reserve?.bibs ?? {}).flat().length;
  const countOf = new Map(counts.map((row) => [row.id, row.runners]));
  const batches = Array.from({ length: Math.ceil(numbered / DEFAULT_BATCH) }, (_, index) => ({
    offset: index * DEFAULT_BATCH,
    to: Math.min(numbered, (index + 1) * DEFAULT_BATCH),
  }));

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <h1 className="font-display text-3xl font-bold text-foreground dark:text-white">
          Tisk startovních čísel {year}
        </h1>
        <p className="mt-3 max-w-3xl text-sm text-race-muted">
          PDF na A5 na šířku, jedno číslo na stránku (tisk 100 %, bez přizpůsobení, Pretex). Základ
          je černé číslo. Veteráni MCVV mají zelené číslo a zelenou pečeť s počtem startů (STARTŮ).
          Historičtí absolutní vítězové mužů a žen (ze statistik) mají oranžové číslo a zlatou pečeť
          s počtem výher (VÝHER). Obhájci loňského vítězství mužů a žen mají zlaté číslo a stejnou
          zlatou pečeť. Kdo je vítěz i veterán, má barvu podle vítězství a obě pečeti (veteránská je
          menší, mezi standardní pečetí a QR). Přes číslo vede bílá linka profilu tratě. QR kód
          (MCVV
          {year}-číslo) se skenuje na startu a v cíli. Reklamní pruh: logo partnera kategorie 1–2
          podle čísla % počet log ({partners.length} {partners.length === 1 ? "logo" : "log"}
          {partners.length ? `: ${partners.map((p) => p.name).join(", ")}` : ""}). Startovní čas
          podle nastavení ročníku: nula {formatClock(model.zeroSeconds)}, 2. start od čísla{" "}
          {model.secondStartFrom}, interval {model.intervalSeconds} s.
        </p>
        {numbered === 0 ? (
          <p
            className="mt-4 max-w-3xl border border-race-line bg-race-surface p-3 text-sm text-foreground"
            role="status"
          >
            Ve startovce ročníku {year} zatím nejsou žádná přidělená startovní čísla, tisk celé
            startovky proto nic nevytvoří. Nejprve přidělte čísla ve Startovce, nebo tiskněte
            prázdná čísla (rezerva). Vybraná čísla lze stáhnout, jen pokud už ve startovce jsou.
          </p>
        ) : null}

        <section className={`mt-8 ${card}`}>
          <h2 className="font-display text-xl font-semibold">Celá startovka (po dávkách)</h2>
          <p className="mt-1 text-sm text-race-muted">
            Čísel ve startovce ročníku {year}: <strong>{numbered}</strong> (jen zaplacené přihlášky
            s číslem, spravované ve Startovce).
          </p>
          <form action={ACTION} method="get" className="mt-4 flex flex-wrap items-end gap-4">
            <input type="hidden" name="mode" value="all" />
            <label className={label}>
              Řazení
              <select name="order" defaultValue="registration" className={`${input} w-52`}>
                <option value="registration">podle přihlášky (legacy)</option>
                <option value="bib">podle čísla</option>
              </select>
            </label>
            <label className={label}>
              Přeskočit
              <input
                name="offset"
                type="number"
                min={0}
                defaultValue={0}
                className={`${input} w-24`}
              />
            </label>
            <label className={label}>
              Počet
              <input
                name="limit"
                type="number"
                min={1}
                max={400}
                defaultValue={DEFAULT_BATCH}
                className={`${input} w-24`}
              />
            </label>
            <ChampionField value={champions} />
            <Button type="submit">Stáhnout PDF</Button>
          </form>
          {batches.length > 1 ? (
            <p className="mt-4 flex flex-wrap gap-3 text-sm">
              {batches.map((batch) => (
                <a
                  key={batch.offset}
                  href={`${ACTION}?mode=all&offset=${batch.offset}&limit=${DEFAULT_BATCH}`}
                  className="font-medium text-race-accent underline-offset-2 hover:underline"
                >
                  {batch.offset + 1}–{batch.to}
                </a>
              ))}
            </p>
          ) : null}
        </section>

        <section className={`mt-6 ${card}`}>
          <h2 className="font-display text-xl font-semibold">Vybraná čísla</h2>
          <p className="mt-1 text-sm text-race-muted">
            Dotisk čísel přihlášených běžců, např. „321, 41-45“.
          </p>
          <form action={ACTION} method="get" className="mt-4 flex flex-wrap items-end gap-4">
            <input type="hidden" name="mode" value="selected" />
            <label className={label}>
              Čísla
              <input name="bibs" required placeholder="321, 41-45" className={`${input} w-72`} />
            </label>
            <ChampionField value={champions} />
            <Button type="submit">Stáhnout PDF</Button>
          </form>
        </section>

        <section className={`mt-6 ${card}`} data-testid="reserve-section">
          <h2 className="font-display text-xl font-semibold">Rezervní čísla pro dohlášky</h2>
          <p className="mt-1 text-sm text-race-muted">
            Zadejte jen celkový počet. Rozdělí se mezi kategorie úměrně počtu přihlášených (každá
            kategorie aspoň 1) a čísla se vyberou z volných mezer ve startovce v bloku kategorie
            nebo vedle něj. Pokladna dohláškám nabízí jen nepoužitá čísla z rezervy své kategorie.
            Číslo mimo rezervu jde zadat jen dvojím potvrzením. Při změně počtu zůstávají použitá
            čísla.
          </p>
          <McvvAdminReserveForm
            existingTotal={reserve ? reserve.total : null}
            defaultTotal={reserve ? reserve.total : 28}
          />
          {reserve && reserveTotalCount > 0 ? (
            <>
              <table className="mt-4 w-full max-w-2xl text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-race-dim">
                    <th className="py-1">Kategorie</th>
                    <th className="py-1">Přihlášených</th>
                    <th className="py-1">Rezervní čísla (start)</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(reserve.bibs)
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([id, bibs]) => (
                      <tr key={id} className="border-t border-race-line/40">
                        <td className="py-1">{categoryName.get(id) ?? id}</td>
                        <td className="py-1 tabular-nums">{countOf.get(id) ?? 0}</td>
                        <td className="py-1">
                          {bibs.map((bib) => (
                            <span key={bib} className="mr-3 tabular-nums">
                              <strong>{bib}</strong>{" "}
                              <span className="text-race-dim">
                                ({startTimeForBib(model, bib)}
                                {takenBibs.has(bib) ? ", použité" : ""})
                              </span>
                            </span>
                          ))}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
              <p className="mt-4">
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- API route vrací PDF ke stažení, není to stránka Next.js; <a> je správně */}
                <a
                  href={`${ACTION}?mode=blank&reserve=1`}
                  className="font-medium text-race-accent underline-offset-2 hover:underline"
                >
                  Stáhnout PDF rezervních čísel ({reserveTotalCount})
                </a>
              </p>
            </>
          ) : null}
        </section>

        <section className={`mt-6 ${card}`}>
          <h2 className="font-display text-xl font-semibold">Prázdná čísla (rezerva)</h2>
          <p className="mt-1 text-sm text-race-muted">
            Čísla bez jména pro přihlášky na místě: číslo, start, QR kód a místo na jméno.
          </p>
          <form action={ACTION} method="get" className="mt-4 flex flex-wrap items-end gap-4">
            <input type="hidden" name="mode" value="blank" />
            <label className={label}>
              Čísla
              <input
                name="bibs"
                required
                placeholder="381-390, 931-940"
                className={`${input} w-72`}
              />
            </label>
            <Button type="submit">Stáhnout PDF</Button>
          </form>
        </section>
      </div>
    </main>
  );
}
