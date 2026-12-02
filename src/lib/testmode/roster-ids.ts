/**
 * Club identity for the shadow-year (9026) start list.
 *
 * `mcvv_test_start` stores only the club name (copied from the official start list
 * or "TEST" for fictional runners). The previous loader stamped every row with
 * `clubId: "TEST"`, so `clubDictionary` and `computeTeamCompetition` (which both
 * key on club id) collapsed every finisher into one team named after the first
 * start-list club — typically "K.O.B. Choceň".
 *
 * These helpers assign a real `cis_klub` id when the written name matches one
 * club unambiguously (preferring the official race year), and otherwise a
 * stable synthetic id derived from the normalized name, so different clubs stay
 * distinct without a schema change.
 */
import { clubKey, isNoClub, normalizeClubName, type ClubNameRow } from "@/lib/clubs/core";

/** Placeholder used only for fictional test runners (`club` = "TEST"). */
export const TEST_CLUB_ID = "TEST";

/** Placeholder club id meaning "no club" (`cis_klub` 000). */
const NO_CLUB_ID = "000";

function addId(map: Map<string, Set<string>>, nameKey: string, id: string): void {
  const set = map.get(nameKey) ?? new Set<string>();
  set.add(id);
  map.set(nameKey, set);
}

function uniqueId(map: Map<string, Set<string>>, nameKey: string): string | null {
  const set = map.get(nameKey);
  if (!set || set.size !== 1) return null;
  return [...set][0] ?? null;
}

/**
 * Normalized written name → official club id, only when that name maps to a
 * single id. Prefer the official race year; fall back to all editions when the
 * name is absent from that year. Ambiguous names are omitted (caller uses a
 * synthetic id so two official clubs are not merged).
 */
export function officialClubIdsByName(
  rows: readonly ClubNameRow[],
  preferYear: number,
): Map<string, string> {
  const inYear = new Map<string, Set<string>>();
  const allYears = new Map<string, Set<string>>();
  for (const row of rows) {
    if (isNoClub(row.name)) continue;
    const nameKey = normalizeClubName(row.name);
    const id = clubKey(row.id);
    if (!nameKey || !id) continue;
    addId(allYears, nameKey, id);
    if (row.year === preferYear) addId(inYear, nameKey, id);
  }
  const result = new Map<string, string>();
  const keys = new Set([...inYear.keys(), ...allYears.keys()]);
  for (const nameKey of keys) {
    if (inYear.has(nameKey)) {
      const id = uniqueId(inYear, nameKey);
      if (id) result.set(nameKey, id);
      continue;
    }
    const id = uniqueId(allYears, nameKey);
    if (id) result.set(nameKey, id);
  }
  return result;
}

/** Stable id for a club name that is not in the official catalogue. */
export function syntheticTestClubId(nameKey: string): string {
  return `N:${nameKey}`;
}

/**
 * Club id for one shadow-year start-list row. Empty / placeholder names are not
 * a team; the fictional "TEST" club keeps `TEST_CLUB_ID`.
 */
export function testClubId(
  clubName: string | null | undefined,
  officialIds: ReadonlyMap<string, string>,
): string {
  if (isNoClub(clubName)) return NO_CLUB_ID;
  const nameKey = normalizeClubName(clubName);
  if (nameKey === "test") return TEST_CLUB_ID;
  return officialIds.get(nameKey) ?? syntheticTestClubId(nameKey);
}
