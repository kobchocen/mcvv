import {
  clockParts,
  DEFAULT_RACE_ZERO_SECONDS,
  getEditionStart,
  zonedCivilToUtc,
} from "@/lib/date/race-schedule";

/**
 * Homepage hero phases of a race year (pure, no DB / framework imports).
 *
 * - A – entries: before the start list is published ("Přihlášky (n)" + "Rozpis", countdown).
 * - B – start list published (admin setting) and race not started yet
 *       ("Startovka (n)" + "Pokyny").
 * - C – race started (Edition.date at the edition zero, default 10:15 Europe/Prague) and no results yet
 *       ("Online výsledky" external link, or "Výsledky" when the URL is not set, + "Pokyny").
 *       C lasts until the first result of the year is stored.
 * - D – results of the year exist ("Výsledky (n)" + "Fotky" to that year's gallery
 *       when public photos exist, otherwise "Statistiky" to homepage section 04).
 */
export type HeroPhase = "A" | "B" | "C" | "D";

export type HeroPhaseInput = {
  now: Date;
  raceStart: Date;
  startlistPublished: boolean;
  resultsCount: number;
  /** Ruční přebití okna živých výsledků (#337); výchozí automatika od nuly. */
  liveWindow?: "auto" | "open" | "closed";
  /** Oficiální výsledky ročníku zveřejněny (#337). */
  published?: boolean;
};

export function resolveHeroPhase({
  now,
  raceStart,
  startlistPublished,
  resultsCount,
  liveWindow = "auto",
  published = false,
}: HeroPhaseInput): HeroPhase {
  if (resultsCount > 0 || published) {
    return "D";
  }
  if (liveWindow === "closed") {
    return startlistPublished ? "B" : "A";
  }
  if (liveWindow === "open" || now.getTime() >= raceStart.getTime()) {
    return "C";
  }
  if (startlistPublished) {
    return "B";
  }
  return "A";
}

/**
 * Race start instant: the edition date (a calendar date, stored as UTC midnight) at
 * the edition zero (`st_nula_s`, default 10:15) Europe/Prague; without an edition date the
 * canonical first Sunday of December.
 */
export function raceStartFor(
  editionDate: Date | null | undefined,
  year: number,
  zeroSeconds = DEFAULT_RACE_ZERO_SECONDS,
): Date {
  if (!editionDate) {
    return getEditionStart(year, zeroSeconds);
  }
  return zonedCivilToUtc(
    editionDate.getUTCFullYear(),
    editionDate.getUTCMonth() + 1,
    editionDate.getUTCDate(),
    ...clockParts(zeroSeconds),
  );
}

export type HeroButtonKind = "entries" | "program" | "startlist" | "instructions" | "results";

export type HeroButton =
  | {
      kind: HeroButtonKind;
      href: "/prihlaseni-zavodnici" | "/program" | "/startovka" | "/pokyny" | "/vysledky";
      count?: number;
      external?: false;
    }
  /** Vlastní veřejné online výsledky (Q116). */
  | { kind: "onlineResults"; href: "/vysledky/online"; external?: false; count?: undefined }
  /** Nouzová ručně zadaná URL (Q116). */
  | { kind: "onlineResults"; href: string; external: true; count?: undefined }
  /** Fáze D: fotogalerie aktuálního ročníku (`/fotogalerie?year=`). */
  | { kind: "gallery"; href: "/fotogalerie"; year: number; external?: false; count?: undefined }
  /** Fáze D: sekce 04 na úvodu, když ročník ještě nemá veřejné fotky. */
  | { kind: "stats"; href: "#results"; external?: false; count?: undefined };

export type HeroButtons = {
  primary: HeroButton;
  secondary: HeroButton | null;
  showCountdown: boolean;
};

export type HeroButtonsInput = {
  phase: HeroPhase;
  entriesCount: number;
  startlistCount: number;
  resultsCount: number;
  /** Nouzová ručně zadaná URL online výsledků; null = vlastní `/vysledky/online`. */
  onlineResultsUrl: string | null;
  /** Veřejné fotky ročníku (`photo.hasImage` pro `raceYear`) — sekundární tlačítko ve fázi D. */
  hasYearPhotos?: boolean;
  /** Aktuální závodní ročník; u tlačítka Fotky se z něj skládá `?year=`. */
  raceYear?: number;
};

/** Buttons shown in the hero for a phase (labels are resolved by the component). */
export function heroButtons({
  phase,
  entriesCount,
  startlistCount,
  resultsCount,
  onlineResultsUrl,
  hasYearPhotos = false,
  raceYear,
}: HeroButtonsInput): HeroButtons {
  const instructions: HeroButton = { kind: "instructions", href: "/pokyny" };
  switch (phase) {
    case "D": {
      const secondary: HeroButton =
        hasYearPhotos && raceYear
          ? { kind: "gallery", href: "/fotogalerie", year: raceYear }
          : { kind: "stats", href: "#results" };
      return {
        primary: { kind: "results", href: "/vysledky", count: resultsCount },
        secondary,
        showCountdown: false,
      };
    }
    case "C":
      return {
        primary: onlineResultsUrl
          ? { kind: "onlineResults", href: onlineResultsUrl, external: true }
          : { kind: "onlineResults", href: "/vysledky/online" },
        secondary: instructions,
        showCountdown: false,
      };
    case "B":
      return {
        primary: { kind: "startlist", href: "/startovka", count: startlistCount },
        secondary: instructions,
        showCountdown: false,
      };
    case "A":
      return {
        primary: { kind: "entries", href: "/prihlaseni-zavodnici", count: entriesCount },
        secondary: { kind: "program", href: "/program" },
        showCountdown: true,
      };
  }
}
