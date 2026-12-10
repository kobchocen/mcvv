import {
  clockParts,
  DEFAULT_RACE_ZERO_SECONDS,
  getEditionStart,
  RACE_TIME_ZONE,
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
 *       D lasts until 31 December of that edition year.
 * - E – from 1 January after the last held edition until early/standard entries of
 *       the next edition start ("Archiv výsledků" + "Rozpis nového ročníku" when
 *       that edition record exists, otherwise "Fotky" / "Statistiky" as in D).
 *       Then phase A of the new edition follows. Creating an edition record is
 *       what publishes it; there is no separate publish switch.
 */
export type HeroPhase = "A" | "B" | "C" | "D" | "E";

export type HeroPhaseInput = {
  now: Date;
  raceStart: Date;
  startlistPublished: boolean;
  resultsCount: number;
  /** Ruční přebití okna živých výsledků (#337); výchozí automatika od nuly. */
  liveWindow?: "auto" | "open" | "closed";
  /** Oficiální výsledky ročníku zveřejněny (#337). */
  published?: boolean;
  /**
   * Calendar year of the last held edition (the latest edition whose season is
   * over, or the latest edition when the next one does not exist yet).
   * When omitted, phase E is never returned (legacy A–D callers).
   */
  lastEditionYear?: number;
  /**
   * Start of early or standard entries of the next edition. `null` means the
   * next edition does not exist or its entries have no start yet. Phase E ends
   * at this instant (inclusive start of phase A).
   */
  nextEntriesStart?: Date | null;
};

/** Civil year in Europe/Prague. */
export function pragueYear(now: Date): number {
  const year = new Intl.DateTimeFormat("en-CA", {
    timeZone: RACE_TIME_ZONE,
    year: "numeric",
  }).format(now);
  return Number(year);
}

export type HeroSeasonInput = {
  now: Date;
  /** Latest edition year (`currentRaceYear`). */
  latestYear: number;
  /** Start of early/standard of the latest edition; null if not scheduled. */
  latestEntriesStart: Date | null;
  /** Calendar year of the edition before `latestYear`, or null. */
  previousYear: number | null;
};

export type HeroSeason = {
  lastEditionYear: number;
  nextEntriesStart: Date | null;
  /** Latest edition is a newer year than the last held one. */
  newEditionExists: boolean;
  /** Year whose A–D state should be used when the phase is not E. */
  seasonYear: number;
};

/**
 * Which edition drives the hero.
 *
 * The last held year is the latest edition before the current calendar year
 * (Europe/Prague). A newer edition record (created in the current year or
 * already for the next year) is the "new edition": A–D stay on the last held
 * year until 31 December, then phase E applies until that edition's
 * early/standard entries start.
 */
export function resolveHeroSeason({
  now,
  latestYear,
  latestEntriesStart,
  previousYear,
}: HeroSeasonInput): HeroSeason {
  const calendarYear = pragueYear(now);
  let lastEditionYear: number;
  if (latestYear < calendarYear) {
    lastEditionYear = latestYear;
  } else if (previousYear != null && previousYear <= calendarYear && previousYear < latestYear) {
    lastEditionYear = previousYear;
  } else {
    lastEditionYear = latestYear;
  }
  const newEditionExists = latestYear > lastEditionYear;
  const nextEntriesStart = newEditionExists ? latestEntriesStart : null;
  const nextStarted = nextEntriesStart != null && now.getTime() >= nextEntriesStart.getTime();
  const seasonYear = newEditionExists && nextStarted ? latestYear : lastEditionYear;
  return { lastEditionYear, nextEntriesStart, newEditionExists, seasonYear };
}

export function resolveHeroPhase({
  now,
  raceStart,
  startlistPublished,
  resultsCount,
  liveWindow = "auto",
  published = false,
  lastEditionYear,
  nextEntriesStart = null,
}: HeroPhaseInput): HeroPhase {
  if (
    lastEditionYear != null &&
    pragueYear(now) > lastEditionYear &&
    (nextEntriesStart == null || now.getTime() < nextEntriesStart.getTime())
  ) {
    return "E";
  }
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

export type HeroButtonKind =
  | "entries"
  | "program"
  | "programNew"
  | "startlist"
  | "instructions"
  | "results"
  | "resultsArchive";

export type HeroButton =
  | {
      kind: "entries" | "program" | "startlist" | "instructions" | "results";
      href: "/prihlaseni-zavodnici" | "/program" | "/startovka" | "/pokyny" | "/vysledky";
      count?: number;
      external?: false;
    }
  /** Vlastní veřejné online výsledky (Q116). */
  | { kind: "onlineResults"; href: "/vysledky/online"; external?: false; count?: undefined }
  /** Nouzová ručně zadaná URL (Q116). */
  | { kind: "onlineResults"; href: string; external: true; count?: undefined }
  /** Fáze D: fotogalerie aktuálního ročníku (`/fotogalerie?year=`), badge s počtem fotek ročníku. */
  | { kind: "gallery"; href: "/fotogalerie"; year: number; external?: false; count?: number }
  /** Fáze D: sekce 04 na úvodu, když ročník ještě nemá veřejné fotky. */
  | { kind: "stats"; href: "#results"; external?: false; count?: undefined }
  /** Fáze E: archiv výsledků (`/results`). */
  | { kind: "resultsArchive"; href: "/results"; external?: false; count?: undefined }
  /** Fáze E: rozpis nového ročníku, když jeho záznam existuje. */
  | { kind: "programNew"; href: "/program"; external?: false; count?: undefined };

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
  /** Veřejné fotky ročníku `raceYear` – badge u tlačítka Fotky (0 = bez badge). */
  photosCount?: number;
  /** Aktuální / poslední závodní ročník; u tlačítka Fotky se z něj skládá `?year=`. */
  raceYear?: number;
  /** Fáze E: záznam nového ročníku už existuje (založení = zveřejnění). */
  newEditionExists?: boolean;
};

/** Buttons shown in the hero for a phase (labels are resolved by the component). */
export function heroButtons({
  phase,
  entriesCount,
  startlistCount,
  resultsCount,
  onlineResultsUrl,
  hasYearPhotos = false,
  photosCount,
  raceYear,
  newEditionExists = false,
}: HeroButtonsInput): HeroButtons {
  const instructions: HeroButton = { kind: "instructions", href: "/pokyny" };
  const photosOrStats: HeroButton =
    hasYearPhotos && raceYear
      ? {
          kind: "gallery",
          href: "/fotogalerie",
          year: raceYear,
          ...(photosCount != null ? { count: photosCount } : {}),
        }
      : { kind: "stats", href: "#results" };
  switch (phase) {
    case "E":
      return {
        primary: { kind: "resultsArchive", href: "/results" },
        secondary: newEditionExists ? { kind: "programNew", href: "/program" } : photosOrStats,
        showCountdown: false,
      };
    case "D":
      return {
        primary: { kind: "results", href: "/vysledky", count: resultsCount },
        secondary: photosOrStats,
        showCountdown: false,
      };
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
