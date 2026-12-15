import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Link, type Locale } from "@/i18n/routing";
import { canAccess, requireSection } from "@/lib/admin/access";
import { endSimulationsAction, startSimulationAction } from "@/lib/admin/sim-actions";
import { currentRaceYear } from "@/lib/entries/year";
import { formatDateTime } from "@/lib/format/date";
import { isRaceDay } from "@/lib/race/race-day-core";
import { SIM_PARAM } from "@/lib/sim/client-core";
import { simAvailableYears } from "@/lib/sim/data";
import { verifySimParamLive } from "@/lib/sim/start";
import { SIM_SPEEDS } from "@/lib/sim/token-core";

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ sim?: string; error?: string; ended?: string }>;
}>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "SimulationAdmin" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

const box = "grid gap-4 border border-race-line/60 bg-race-surface/40 p-4";
const legend = "px-1 font-display text-lg font-semibold";
const linkClass =
  "inline-flex h-10 items-center border border-race-accent bg-race-surface px-4 text-sm font-semibold text-race-accent hover:bg-race-accent/10";
const selectClass = "h-10 w-40 border border-race-line bg-race-surface px-3 text-sm";

/**
 * Zpětná simulace závodu: výběr ročníku a zrychlení, spuštění (odkaz s podepsaným tokenem),
 * odkazy na obrazovky simulace a ukončení. Nic se nezapisuje do dat závodu ani do veřejné části.
 */
export default async function SimulationAdminPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale } = await params;
  const { sim, error, ended } = await searchParams;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  await requireSection("raceControl.testRun", "read");
  const now = new Date();
  const [t, years, canWrite, current, verdict] = await Promise.all([
    getTranslations({ locale, namespace: "SimulationAdmin" }),
    simAvailableYears(),
    canAccess("raceControl.testRun", "write"),
    currentRaceYear(),
    sim ? verifySimParamLive(sim, now.getTime()) : Promise.resolve(null),
  ]);
  const raceDay = isRaceDay(current.raceDate, now);
  const running = verdict?.ok ? verdict.token : null;
  const endedToken = verdict && !verdict.ok && verdict.reason === "ended" ? verdict.token : null;
  const query = running ? "?" + SIM_PARAM + "=" + encodeURIComponent(sim ?? "") : "";
  const links = running
    ? [
        { key: "speaker", href: "/" + locale + "/mezicasy/speaker" + query },
        { key: "resultboard", href: "/" + locale + "/resultboard/1" + query },
        { key: "online", href: "/" + locale + "/simulace/vysledky" + query },
      ]
    : [];

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto grid max-w-4xl gap-8">
        <div>
          <h1 className="font-display text-3xl font-bold text-foreground dark:text-white">
            {t("title")}
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-race-muted">{t("intro")}</p>
          <p className="mt-3 text-sm">
            <Link
              href="/admin/den-zavodu/test-rezim"
              className="font-medium text-race-accent hover:underline"
            >
              {t("toTestMode")}
            </Link>
          </p>
          {error ? (
            <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-400">
              {t(("error." + error) as "error.no_data")}
            </p>
          ) : ended ? (
            <p role="status" className="mt-4 text-sm text-race-accent">
              {t("endedDone")}
            </p>
          ) : endedToken ? (
            <p role="status" className="mt-4 text-sm text-race-muted">
              {t("endedLink", { year: endedToken.y })}
            </p>
          ) : sim && !running ? (
            <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-400">
              {t("invalidLink")}
            </p>
          ) : null}
          {raceDay ? (
            <p
              role="alert"
              className="mt-4 text-sm font-semibold text-red-600 dark:text-red-400"
              data-testid="sim-race-day"
            >
              {t("raceDay")}
            </p>
          ) : null}
        </div>

        {running ? (
          <fieldset className={box + " border-amber-500"} data-testid="sim-active">
            <legend className={legend}>{t("activeTitle")}</legend>
            <p className="text-sm">
              {t("activeInfo", {
                year: running.y,
                speed: running.s,
                zero: formatDateTime(new Date(running.z), locale),
                end: formatDateTime(new Date(running.e), locale),
              })}
            </p>
            <ul className="flex flex-wrap gap-3">
              {links.map((link) => (
                <li key={link.key}>
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noopener"
                    className={linkClass}
                    data-testid={"sim-link-" + link.key}
                  >
                    {t(("link." + link.key) as "link.speaker")} ↗
                  </a>
                </li>
              ))}
            </ul>
            <p className="text-xs text-race-muted">{t("activeHint")}</p>
            {canWrite ? (
              <form action={endSimulationsAction}>
                <Button type="submit" variant="outline" className="h-10" data-testid="sim-end">
                  {t("end")}
                </Button>
              </form>
            ) : null}
          </fieldset>
        ) : null}

        <fieldset className={box} data-testid="sim-start">
          <legend className={legend}>{t("startTitle")}</legend>
          {years.length === 0 ? (
            <p className="text-sm text-race-muted">{t("noYears")}</p>
          ) : (
            <form action={startSimulationAction} className="grid gap-4">
              <fieldset disabled={!canWrite || raceDay} className="grid gap-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="sim-year">{t("year")}</Label>
                  <select
                    id="sim-year"
                    name="year"
                    defaultValue={String(years[0])}
                    className={selectClass}
                  >
                    {years.map((year) => (
                      <option key={year} value={year}>
                        {year}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-race-muted">{t("yearHint")}</p>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="sim-speed">{t("speed")}</Label>
                  <select id="sim-speed" name="speed" defaultValue="1" className={selectClass}>
                    {SIM_SPEEDS.map((speed) => (
                      <option key={speed} value={speed}>
                        {speed + "×"}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-race-muted">{t("speedHint")}</p>
                </div>
                <Button
                  type="submit"
                  className="h-10 w-fit bg-race-accent-solid font-semibold text-white hover:bg-race-accent-solid-hover"
                  data-testid="sim-submit"
                >
                  {t("start")}
                </Button>
              </fieldset>
            </form>
          )}
          <p className="text-xs text-race-muted">{t("nothingWritten")}</p>
        </fieldset>
      </div>
    </main>
  );
}
