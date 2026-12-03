/**
 * Startovka jednoho klubu (`/startovka/klub/[slug]`): čisté funkce, bez DB.
 * Stejný slug jako profil klubu (`<id>-<název>`); starý slug (jiný název, stejné id)
 * se přesměruje na kanonický, neznámý klub nebo klub bez startujících je 404.
 */
import { clubIdSlug, clubKey, isNoClub } from "@/lib/clubs/core";
import { resolveClubAmongEntrants, type ClubYearRef } from "@/lib/entries/club-entrants-core";

type StartListClubRow = { club: string; clubId: string };

/** Kluby, které mají ve startovce aspoň jednoho závodníka. */
export function startListClubs(rows: readonly StartListClubRow[]): ClubYearRef[] {
  const byId = new Map<string, ClubYearRef>();
  for (const row of rows) {
    if (isNoClub(row.club)) continue;
    const clubId = clubKey(row.clubId);
    if (!clubId || byId.has(clubId)) continue;
    byId.set(clubId, { clubId, clubName: row.club, canonical: clubIdSlug(clubId, row.club) });
  }
  return [...byId.values()];
}

export type StartListClubResult<T extends StartListClubRow> =
  | { status: "not-found" }
  | { status: "redirect"; canonical: string }
  | { status: "ok"; clubId: string; clubName: string; canonical: string; rows: T[] };

export function resolveStartListClub<T extends StartListClubRow>(
  slug: string,
  rows: readonly T[],
): StartListClubResult<T> {
  const decoded = slug.trim();
  if (!decoded) return { status: "not-found" };
  const club = resolveClubAmongEntrants(decoded, startListClubs(rows));
  if (!club) return { status: "not-found" };
  if (decoded !== club.canonical) return { status: "redirect", canonical: club.canonical };
  const clubRows = rows.filter((row) => clubKey(row.clubId) === club.clubId);
  if (clubRows.length === 0) return { status: "not-found" };
  return { status: "ok", ...club, rows: clubRows };
}

/** Pořadatelé mají vlastní nulu: věta „Pořadatelé startují od 8:00“ jen když se liší od nuly ročníku. */
export function organizerStartNote(model: {
  zeroSeconds: number;
  organizerZeroSeconds: number;
}): string | null {
  if (model.organizerZeroSeconds === model.zeroSeconds) return null;
  const total = model.organizerZeroSeconds;
  const h = Math.floor(total / 3600) % 24;
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const base = `${h}:${String(m).padStart(2, "0")}`;
  return s === 0 ? base : `${base}:${String(s).padStart(2, "0")}`;
}
