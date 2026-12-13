/**
 * MCVV Wrapped – osobní karta běžce z ročníku (čistá logika bez DB).
 *
 * Tajný odkaz /karta/<token>: token je HMAC-SHA256 (klíč odvozený ze serverového tajemství)
 * z ročníku a ID běžce, base64url 22 znaků (~131 bitů) – nehádatelný, bez ID běžce v adrese.
 * Při otevření se token porovná s tokeny běžců v cíli ročníku (stovky HMAC, zanedbatelné).
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const WRAPPED_LAP_KM = 4.3;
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

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

export function formatDiff(seconds: number): string {
  const sign = seconds < 0 ? "−" : "+";
  return `${sign}${formatTime(Math.abs(seconds))}`;
}

export function formatKm(km: number): string {
  return km.toLocaleString("cs-CZ", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export function sexOfRunnerId(runnerId: string): "M" | "F" {
  return Number(runnerId.charAt(4)) >= 5 ? "F" : "M";
}

export function computeWrappedCard(input: {
  year: number;
  runnerId: string;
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
    name: input.name,
    categoryName: input.categoryNames.get(current.categoryId) ?? current.categoryId,
    sex,
    time: current.time,
    sexPlace,
    categoryPlace,
    starts,
    km: Math.round(starts * WRAPPED_LAP_KM * 10) / 10,
    pbKind,
    previousPb,
    pbDiff,
    nextEdition: { edition: year - 1991, date: raceDayText(year + 1) },
  };
}

/** Texty karty (sdílené web i PNG). */
export function wrappedLabels(card: WrappedCardData) {
  const sexLabel = card.sex === "F" ? "mezi ženami" : "mezi muži";
  const pbTitle =
    card.pbKind === "new"
      ? "Nový osobák!"
      : card.pbKind === "first"
        ? "První start = první osobák!"
        : card.pbKind === "tie"
          ? "Osobák vyrovnán"
          : "Na osobák";
  const pbValue =
    card.pbKind === "first" || card.pbKind === "tie" || card.pbDiff == null
      ? formatTime(card.time)
      : formatDiff(card.pbDiff);
  const pbSub =
    card.previousPb == null
      ? "tvůj čas je od teď osobák"
      : card.pbKind === "new"
        ? `o ${formatTime(-card.pbDiff!)} rychleji než ${card.previousPb.year} (${formatTime(card.previousPb.time)})`
        : `osobák ${formatTime(card.previousPb.time)} z roku ${card.previousPb.year}`;
  return { sexLabel, pbTitle, pbValue, pbSub };
}
