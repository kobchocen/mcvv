import type { Metadata } from "next";
import { Roboto_Condensed } from "next/font/google";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { McvvOnlineResults } from "@/components/organisms/mcvv-online-results";
import { McvvSimEnded, McvvSimFrame } from "@/components/organisms/mcvv-sim-frame";
import { redirect, type Locale } from "@/i18n/routing";
import { getSession } from "@/lib/auth/session";
import { decodeOnline, findCategoryBySlug, type OnlineWire } from "@/lib/live/online-results-core";
import { resultboardInfoCache, type ResultboardInfo } from "@/lib/live/resultboard";
import { SIM_ONLINE_PATH } from "@/lib/sim/client-core";
import { resolveSimPage, simParamValue, simTitle } from "@/lib/sim/page";
import { verifySimParam } from "@/lib/sim/start";

// Písmo tabulek (úzké, jako speaker #188); jen pro tuto stránku.
const robotoCondensed = Roboto_Condensed({
  variable: "--font-roboto-condensed",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

export async function simOnlineMetadata(
  locale: string,
  sim: string | string[] | undefined,
): Promise<Metadata> {
  const t = await getTranslations({ locale: locale as Locale, namespace: "OnlineResults" });
  const value = simParamValue(sim);
  const verdict = value ? verifySimParam(value) : null;
  const year = verdict && (verdict.ok || verdict.reason === "ended") ? verdict.token.y : 0;
  return {
    title: simTitle(
      year > 0 ? t("metaTitle", { year }) : t("metaTitle", { year: "" }).trim(),
      year,
    ),
    robots: { index: false, follow: false },
  };
}

/**
 * Online výsledky v zpětné simulaci `/simulace/vysledky[/<kategorie>]?sim=`: stejná
 * obrazovka jako veřejné `/vysledky/online`, ale jen pro přihlášeného admina, data
 * simulovaného ročníku z `/api/sim/results` a pruh „SIMULACE“. Veřejná stránka o simulaci
 * neví (hlídá `sim-public.test.ts`).
 */
export async function McvvSimOnlineResultsPage({
  locale,
  slug,
  sim,
}: {
  locale: string;
  slug: string | null;
  sim: string | string[] | undefined;
}) {
  setRequestLocale(locale as Locale);
  if (!(await getSession())) {
    const value = simParamValue(sim);
    const next =
      SIM_ONLINE_PATH +
      (slug ? "/" + slug : "") +
      (value ? "?sim=" + encodeURIComponent(value) : "");
    redirect({ href: { pathname: "/prihlaseni", query: { next } }, locale: locale as Locale });
    return null;
  }
  const simPage = await resolveSimPage(sim, "online");
  if (simPage.state === "none") notFound();
  if (simPage.state !== "running") {
    return (
      <McvvSimEnded
        state={simPage.state}
        year={simPage.state === "ended" ? simPage.year : undefined}
      />
    );
  }
  const wire = JSON.parse(simPage.body) as OnlineWire;
  if (slug !== null && !findCategoryBySlug(decodeOnline(wire).categories, slug)) notFound();
  const info = JSON.parse((await resultboardInfoCache.get()).body) as ResultboardInfo;
  return (
    <div className={robotoCondensed.variable}>
      <McvvSimFrame sim={simPage.client}>
        <McvvOnlineResults
          initial={wire}
          initialEtag={simPage.etag}
          serverNowMs={new Date().getTime()}
          initialSlug={slug}
          partners={info.partners}
          sim={simPage.client}
        />
      </McvvSimFrame>
    </div>
  );
}
