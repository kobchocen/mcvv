import { BackToTop } from "@/components/molecules";
import {
  McvvFinalCtaSection,
  McvvFooter,
  McvvGallerySection,
  McvvHeroSection,
  McvvNavbar,
  McvvNewsBox,
  McvvOverviewSection,
  McvvPartnersSection,
  McvvProfileSection,
  McvvResultsSection,
  McvvScheduleSection,
} from "@/components/organisms";
import type { McvvHomepageContent } from "@/components/templates/mcvv-homepage-content";
import { getTranslations } from "next-intl/server";

import { canOpenAdmin, getAccess } from "@/lib/admin/access";
import { getSession } from "@/lib/auth/session";
import { adminHomeHref } from "@/lib/auth/roles";
import { getHomeCounts } from "@/lib/home/cached";
import { currentRaceYear, previousRaceEdition } from "@/lib/entries/year";
import { loadLiveWindowForYear } from "@/lib/race/official";
import { deadlineCountdown, entriesStart } from "@/lib/slots/core";
import {
  heroButtons,
  pragueYear,
  raceStartFor,
  resolveHeroPhase,
  resolveHeroSeason,
  type HeroButton,
} from "@/lib/race/phase";
import { isPublicYear } from "@/lib/testmode/public-year";
import { yearHasPublicPhotos } from "@/lib/photos/queries";
import { getSiteSettings } from "@/lib/settings/site";
import { getUnreadCount } from "@/lib/messages/store";
import type { McvvHeroCta } from "@/components/organisms/mcvv-hero-section";

export type McvvHomepageTemplateProps = {
  content: McvvHomepageContent;
  galleryPhotoIds?: number[];
  locale: string;
};

export async function McvvHomepageTemplate({
  content,
  galleryPhotoIds,
  locale,
}: McvvHomepageTemplateProps) {
  const session = await getSession();
  const current = await currentRaceYear();
  const now = new Date();
  // Aktuální ročník = nejnovější záznam (založení = zveřejnění, bez přepínače).
  // Když už existuje ročník na další rok, A–D zůstávají na posledním odzávoděném
  // do 31. 12.; od 1. 1. je fáze E, dokud nezačnou early/standard přihlášky.
  const previous = await previousRaceEdition(current.year);
  const season = resolveHeroSeason({
    now,
    latestYear: current.year,
    latestEntriesStart: entriesStart(current.slots),
    previousYear: previous?.year ?? null,
  });
  const useCurrent = season.seasonYear === current.year;
  const seasonDate = useCurrent ? current.raceDate : (previous?.raceDate ?? current.raceDate);
  const seasonZero = useCurrent
    ? current.startModel.zeroSeconds
    : (previous?.startModel.zeroSeconds ?? current.startModel.zeroSeconds);
  const raceStart = raceStartFor(seasonDate, season.seasonYear, seasonZero);
  const inPhaseE =
    pragueYear(now) > season.lastEditionYear &&
    (season.nextEntriesStart == null || now.getTime() < season.nextEntriesStart.getTime());
  const photoYear = inPhaseE ? season.lastEditionYear : season.seasonYear;
  const [settings, { resultsCount, startlistCount, entriesCount }, live, hasYearPhotos] =
    await Promise.all([
      getSiteSettings(),
      // cached per replica for a minute, revalidated by registrations and imports (DB load)
      getHomeCounts(season.seasonYear),
      // okno živých výsledků (#337): ruční přebití a zveřejnění oficiálních výsledků
      loadLiveWindowForYear(season.seasonYear, raceStart, now),
      // veřejné fotky posledního / sezonního ročníku pro sekundární tlačítko ve fázích D a E
      isPublicYear(photoYear) ? yearHasPublicPhotos(photoYear) : Promise.resolve(false),
    ]);
  const phase = resolveHeroPhase({
    now,
    raceStart,
    startlistPublished: settings.startlistPublished,
    resultsCount,
    liveWindow: live.mode,
    published: live.state === "published",
    lastEditionYear: season.lastEditionYear,
    nextEntriesStart: season.nextEntriesStart,
  });
  const buttons = heroButtons({
    phase,
    entriesCount,
    startlistCount,
    resultsCount,
    // vlastní /vysledky/online (Q116); ručně zadaná URL je nouzové přebití
    onlineResultsUrl: settings.onlineResultsUrl,
    hasYearPhotos,
    raceYear: phase === "E" ? season.lastEditionYear : season.seasonYear,
    newEditionExists: season.newEditionExists,
  });
  // Odpočet do konce standardních přihlášek (ze slotu, jinak konec dne uzávěrky), v pozdním
  // termínu do konce pozdních přihlášek – s rozlišeným textem (Q401).
  const countdown = deadlineCountdown(current.slots, current.standardEnd, now);
  const open = current.open;
  const t = await getTranslations({ locale, namespace: "Home.hero" });
  const toCta = (button: HeroButton): McvvHeroCta => {
    switch (button.kind) {
      case "entries":
        return {
          label: content.hero.primaryCta,
          href: button.href,
          count: button.count,
          ariaLabel: t("enrolledAria", { cta: content.hero.primaryCta, count: button.count ?? 0 }),
        };
      case "program":
        return { label: content.hero.secondaryCta, href: button.href };
      case "startlist":
        return {
          label: t("startlistCta"),
          href: button.href,
          count: button.count,
          ariaLabel: t("startlistAria", { cta: t("startlistCta"), count: button.count ?? 0 }),
        };
      case "instructions":
        return { label: t("instructionsCta"), href: button.href };
      case "results":
        return {
          label: t("resultsCta"),
          href: button.href,
          count: button.count,
          ariaLabel: t("resultsAria", { cta: t("resultsCta"), count: button.count ?? 0 }),
        };
      case "onlineResults":
        return {
          label: t("onlineResultsCta"),
          href: button.href,
          external: button.external,
          ariaLabel: button.external
            ? t("onlineResultsAria", { cta: t("onlineResultsCta") })
            : undefined,
        };
      case "gallery":
        return {
          label: t("photosCta"),
          href: `/fotogalerie?year=${button.year}`,
        };
      case "stats":
        return { label: t("statsCta"), href: button.href };
      case "resultsArchive":
        return { label: t("archiveCta"), href: button.href };
      case "programNew":
        return { label: t("programNewCta"), href: button.href };
    }
  };
  return (
    <main className="min-h-screen bg-race-deep text-foreground">
      <McvvNavbar
        content={content}
        variant="solid"
        account={
          session
            ? {
                name: session.name,
                email: session.email,
                staff: canOpenAdmin(await getAccess()),
                adminHref: adminHomeHref(),
                starter:
                  session.role === "starter"
                    ? {
                        href: "/start",
                        label: (await getTranslations({ locale, namespace: "Starter" }))("navLink"),
                      }
                    : session.role === "prestarter"
                      ? {
                          href: "/predstarter",
                          label: (await getTranslations({ locale, namespace: "Prestarter" }))(
                            "navLink",
                          ),
                        }
                      : null,
                messages: await getUnreadCount(),
              }
            : null
        }
      />
      <McvvHeroSection
        content={content}
        deadlineMs={buttons.showCountdown && open ? (countdown?.targetMs ?? null) : null}
        deadlineTerm={countdown?.term ?? "standard"}
        primary={toCta(buttons.primary)}
        secondary={buttons.secondary ? toCta(buttons.secondary) : null}
        refreshAtMs={
          phase === "A" || phase === "B"
            ? raceStart.getTime()
            : phase === "E" && season.nextEntriesStart
              ? season.nextEntriesStart.getTime()
              : null
        }
      />
      <McvvNewsBox content={content.news} />
      <McvvOverviewSection content={content.overview} />
      <McvvProfileSection content={content.profile} />
      <McvvScheduleSection content={content.schedule} />
      <McvvResultsSection content={content.results} />
      <McvvGallerySection content={content.gallery} photoIds={galleryPhotoIds} />
      <McvvPartnersSection content={content.partners} />
      <McvvFinalCtaSection content={content.finalCta} />
      <McvvFooter content={content} />
      <BackToTop label={content.backToTop} />
    </main>
  );
}
