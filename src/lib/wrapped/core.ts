/**
 * MCVV Wrapped – osobní karta běžce z ročníku (čistá logika bez DB).
 *
 * Tajný odkaz /karta/<token>: token je HMAC-SHA256 (klíč odvozený ze serverového tajemství)
 * z ročníku a ID běžce, base64url 22 znaků (~131 bitů) – nehádatelný, bez ID běžce v adrese.
 * Při otevření se token porovná s tokeny běžců v cíli ročníku (stovky HMAC, zanedbatelné).
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const WRAPPED_LAP_KM = 4.3;
export const WRAPPED_ELEV_M = 200;
export const WRAPPED_HILLS_PER_LAP = 4;
export const WRAPPED_VARIANTS = ["A", "B", "C", "D"] as const;
export type WrappedVariant = (typeof WRAPPED_VARIANTS)[number];
export const WRAPPED_TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;

export function parseVariant(value: string | null | undefined): WrappedVariant {
  const upper = (value ?? "").toUpperCase();
  return (WRAPPED_VARIANTS as readonly string[]).includes(upper) ? (upper as WrappedVariant) : "A";
}

export function wrappedToken(secret: string, year: number, runnerId: string): string {
  const key = createHmac("sha256", secret).update("mcvv-wrapped-v1").digest();
  return createHmac("sha256", key).update(`${year}:${runnerId}`).digest("base64url").slice(0, 22);
}

/** Najde běžce podle tokenu (konstantní porovnání). */
export function runnerForToken(
  secret: string,
  year: number,
  runnerIds: Iterable<string>,
  token: string,
): string | null {
  if (!WRAPPED_TOKEN_RE.test(token)) return null;
  const wanted = Buffer.from(token);
  let found: string | null = null;
  for (const id of runnerIds) {
    const candidate = Buffer.from(wrappedToken(secret, year, id));
    if (candidate.length === wanted.length && timingSafeEqual(candidate, wanted)) found = id;
  }
  return found;
}

export type WrappedResultRow = {
  runnerId: string;
  year: number;
  time: number;
  categoryId: string;
};

export type WrappedPbKind = "new" | "tie" | "loss" | "first";

export type WrappedCardData = {
  year: number;
  edition: number;
  /** Jméno v pořadí „Jméno Příjmení“ jako na kartě. */
  name: string;
  categoryName: string;
  sex: "M" | "F";
  time: number;
  /** Pořadí mezi muži / mezi ženami (muži a ženy se vždy pořadí zvlášť). */
  sexPlace: number;
  categoryPlace: number;
  /** Kolikátý start na Verandě (výsledky v cíli všech ročníků do tohoto včetně). */
  starts: number;
  km: number;
  /** Člen Klubu veteránů: víc startů než polovina ročníků do tohoto včetně. */
  veteran: boolean;
  pbKind: WrappedPbKind;
  /** Předchozí osobák (sekundy) a jeho ročník; null u prvního startu. */
  previousPb: { time: number; year: number } | null;
  /** Rozdíl proti předchozímu osobáku v sekundách (záporný = rychleji). */
  pbDiff: number | null;
  nextEdition: { edition: number; date: string };
};

/** První neděle v prosinci. */
export function raceDayText(year: number): string {
  const dow = new Date(Date.UTC(year, 11, 1)).getUTCDay();
  return `${1 + ((7 - dow) % 7)}. 12. ${year}`;
}

/** Čas jako m:ss (minuty mohou přesáhnout 59), stejně jako v návrhu karty. */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function formatDiff(seconds: number): string {
  return `${seconds < 0 ? "−" : "+"}${formatTime(Math.abs(seconds))}`;
}

export function formatKm(km: number): string {
  return km.toLocaleString("cs-CZ", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export function sexOfRunnerId(runnerId: string): "M" | "F" {
  return Number(runnerId.charAt(4)) >= 5 ? "F" : "M";
}

/** „Příjmení Jméno“ (jak je v databázi) → „Jméno Příjmení“. */
export function cardName(stored: string): string {
  const parts = stored.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] ?? stored;
  return [...parts.slice(1), parts[0]!].join(" ");
}

/** Práh Klubu veteránů (stejně jako /statistiky/veterani): víc startů než polovina ročníků. */
export function veteranStarts(editions: number): number {
  return Math.round(editions / 2 + 0.5);
}

export function computeWrappedCard(input: {
  year: number;
  runnerId: string;
  /** Jméno v databázi („Příjmení Jméno“). */
  name: string;
  categoryNames: ReadonlyMap<string, string>;
  /** Výsledky v cíli všech ročníků (DNF ne). */
  results: readonly WrappedResultRow[];
}): WrappedCardData | null {
  const { year, runnerId } = input;
  const own = input.results.filter((r) => r.runnerId === runnerId && r.time > 0);
  const current = own.find((r) => r.year === year);
  if (!current) return null;
  const sex = sexOfRunnerId(runnerId);
  const sameYear = input.results.filter((r) => r.year === year && r.time > 0);
  const sexPlace =
    1 + sameYear.filter((r) => sexOfRunnerId(r.runnerId) === sex && r.time < current.time).length;
  const categoryPlace =
    1 + sameYear.filter((r) => r.categoryId === current.categoryId && r.time < current.time).length;
  const earlier = own.filter((r) => r.year < year);
  const starts = earlier.length + 1;
  const editions = new Set(input.results.filter((r) => r.year <= year).map((r) => r.year)).size;
  let previousPb: WrappedCardData["previousPb"] = null;
  for (const r of earlier) {
    if (
      !previousPb ||
      r.time < previousPb.time ||
      (r.time === previousPb.time && r.year > previousPb.year)
    ) {
      previousPb = { time: r.time, year: r.year };
    }
  }
  const pbDiff = previousPb ? current.time - previousPb.time : null;
  const pbKind: WrappedPbKind =
    pbDiff == null ? "first" : pbDiff < 0 ? "new" : pbDiff === 0 ? "tie" : "loss";
  return {
    year,
    edition: year - 1992,
    name: cardName(input.name),
    categoryName: input.categoryNames.get(current.categoryId) ?? current.categoryId,
    sex,
    time: current.time,
    sexPlace,
    categoryPlace,
    starts,
    km: Math.round(starts * WRAPPED_LAP_KM * 10) / 10,
    veteran: starts >= veteranStarts(editions),
    pbKind,
    previousPb,
    pbDiff,
    nextEdition: { edition: year - 1991, date: raceDayText(year + 1) },
  };
}

function czN(n: number, one: string, few: string, many: string): string {
  const form =
    n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? few : many;
  return `${n} ${form}`;
}

/** Texty karet (stejné jako ve vzoru MCVV media gen.py: derive). */
export function wrappedTexts(card: WrappedCardData) {
  const time = formatTime(card.time);
  const prev = card.previousPb;
  const prevTime = prev ? formatTime(prev.time) : "";
  const delta = card.pbDiff ?? 0;
  const dFmt = formatTime(Math.abs(delta));
  const base = {
    time,
    sexLabel: card.sex === "F" ? "mezi ženami" : "mezi muži",
    startLabel: card.starts === 1 ? "PRVNÍ START NA VERANDĚ" : `${card.starts}. START NA VERANDĚ`,
    startC: card.starts === 1 ? "první start" : "start na Verandě",
    km: formatKm(card.km),
    n2: String(card.starts).padStart(2, "0"),
    elev: `+${(card.starts * WRAPPED_ELEV_M).toLocaleString("cs-CZ").replace(/\s/g, " ")} m`,
    elevValue: (card.starts * WRAPPED_ELEV_M).toLocaleString("cs-CZ").replace(/\s/g, " "),
    totSub: `${czN(card.starts, "dokončený ročník", "dokončené ročníky", "dokončených ročníků")} · ${czN(card.starts * WRAPPED_HILLS_PER_LAP, "kopec", "kopce", "kopců")}`,
    vetLine: `${card.starts}. start · ${formatKm(card.km)} km · +${(card.starts * WRAPPED_ELEV_M).toLocaleString("cs-CZ").replace(/\s/g, " ")} m na Verandě`,
    editionLine: `${card.edition}. ROČNÍK · 6. 12. 2026`,
    next: `${card.nextEdition.edition}. ROČNÍK · NEDĚLE ${card.nextEdition.date}`,
  };
  switch (card.pbKind) {
    case "new":
      return {
        ...base,
        prHead: "NOVÝ OSOBÁK!",
        prBig: `−${dFmt}`,
        prLabel: "NOVÝ OSOBÁK",
        prSub: `o ${dFmt} rychleji než ${prev!.year} (${prevTime})`,
        prShort: `oproti ${prev!.year} (${prevTime})`,
        prCell: "ZLEPŠENÍ",
        prShortB: `nový osobák · ${prev!.year}: ${prevTime}`,
        stk: ["NOVÝ OSOBÁK", `−${dFmt}`] as const,
      };
    case "loss":
      return {
        ...base,
        prHead: "NA OSOBÁK",
        prBig: `+${dFmt}`,
        prLabel: "NA OSOBÁK",
        prSub: `osobák zůstává ${prevTime}`,
        prShort: `osobák ${prevTime}`,
        prCell: "NA OSOBÁK",
        prShortB: `osobák ${prevTime}`,
        stk: ["NA OSOBÁK", `+${dFmt}`] as const,
      };
    case "tie":
      return {
        ...base,
        prHead: "OSOBÁK VYROVNÁN",
        prBig: "±0:00",
        prLabel: "OSOBÁK VYROVNÁN",
        prSub: `shodně s osobákem ${prevTime}`,
        prShort: `osobák ${prevTime}`,
        prCell: "NA OSOBÁK",
        prShortB: `osobák ${prevTime}`,
        stk: ["OSOBÁK", "VYROVNÁN"] as const,
      };
    default:
      return {
        ...base,
        prHead: "PRVNÍ START = PRVNÍ OSOBÁK!",
        prBig: "PR",
        prLabel: "PRVNÍ OSOBÁK",
        prSub: "tvůj čas je od teď osobák",
        prShort: `osobák ${time}`,
        prCell: "OSOBÁK",
        prShortB: "první start = první osobák!",
        stk: ["PRVNÍ START =", "PRVNÍ OSOBÁK"] as const,
      };
  }
}
