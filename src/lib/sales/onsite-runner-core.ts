/**
 * Pokladna – lidé z evidence v dohlášce (A6), čisté funkce a typy (server i formulář).
 */

/** Letos přihlášený běžec: číslo (null = bez čísla) a přihláška (null = jen startovka / test). */
export type OnsiteRegistered = { bib: number | null; registrationId: number | null };

export type OnsiteRunnerHit = {
  id: string;
  /** Jméno v evidenci „Příjmení Jméno“. */
  name: string;
  lastName: string;
  firstName: string;
  birthYear: number;
  sex: "M" | "F";
  nationality: string | null;
  /** Klub z posledního ročníku. */
  club: string | null;
  lastYear: number | null;
  /** Letos už přihlášený – v dohlášce ho nejde přidat znovu. */
  registered: OnsiteRegistered | null;
};

export type OnsiteRunnerMatch =
  /** Přesná shoda příjmení + jméno + rok (+ pohlaví) s běžcem v evidenci. */
  | { kind: "existing"; id: string; name: string; registered: OnsiteRegistered | null }
  /** Víc běžců stejného jména a roku – pokladní vybere, nebo založí nového. */
  | {
      kind: "ambiguous";
      registered: OnsiteRegistered | null;
      candidates: { id: string; name: string; registered: OnsiteRegistered | null }[];
    }
  /** V evidenci není – při uložení se založí nový běžec. */
  | { kind: "new"; registered: OnsiteRegistered | null };

function norm(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("cs");
}

/**
 * Rozdělí jméno z evidence „Příjmení Jméno“ na příjmení a jméno. Víceslovné příjmení nejde
 * poznat; bere se poslední slovo jako jméno (nejčastější případ „Nováková Jana“,
 * „Šlajs Tomáš“), zbytek jako příjmení.
 */
export function onsiteRunnerName(name: string): { lastName: string; firstName: string } {
  const parts = name.trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  if (parts.length <= 1) return { lastName: parts[0] ?? "", firstName: "" };
  return { lastName: parts.slice(0, -1).join(" "), firstName: parts[parts.length - 1] };
}

/**
 * Přihlášený v testu podle jména (testovací startovka nemá id běžců): shoda jména bez ohledu
 * na velikost písmen; když řádek zná ročník, musí sedět i ročník.
 */
export function onsiteRegisteredByName(
  roster: readonly { bib: number; name: string; birthYear: number | null }[],
  name: string,
  birthYear: number,
): OnsiteRegistered | null {
  const wanted = norm(name);
  const hit = roster.find(
    (row) => norm(row.name) === wanted && (row.birthYear == null || row.birthYear === birthYear),
  );
  return hit ? { bib: hit.bib, registrationId: null } : null;
}

/** Text klubu pro uložení v testu: volba z nabídky „Název (id)“ → jen název. */
export function onsiteClubText(value: string): string {
  return value
    .trim()
    .replace(/\s+\([0-9A-Za-z]{1,8}\)$/, "")
    .trim();
}

export type TestRosterRow = { bib: number; name: string; birthYear: number | null };

export const TEST_ROSTER_HIT_PREFIX = "test-roster:";

export function isTestRosterHitId(id: string): boolean {
  return id.startsWith(TEST_ROSTER_HIT_PREFIX);
}

function lastNamePrefix(name: string): string {
  return norm(onsiteRunnerName(name).lastName);
}

function queryMatchesRoster(
  row: TestRosterRow,
  query: { lastName: string; firstName?: string; birthYear?: string },
): boolean {
  const last = norm(query.lastName);
  if (last.length < 2) return false;
  if (!lastNamePrefix(row.name).startsWith(last) && !norm(row.name).includes(last)) return false;
  const first = norm(query.firstName ?? "");
  if (first && !norm(onsiteRunnerName(row.name).firstName).startsWith(first)) return false;
  if (
    /^\d{4}$/.test(query.birthYear ?? "") &&
    row.birthYear != null &&
    row.birthYear !== Number(query.birthYear)
  ) {
    return false;
  }
  return true;
}

/**
 * Doplní našeptávač o testovací běžce (startovka / dohláška testu), kteří nejsou v evidenci.
 */
export function extraTestRosterHits(
  roster: readonly TestRosterRow[],
  query: { lastName: string; firstName?: string; birthYear?: string },
  existing: readonly OnsiteRunnerHit[],
): OnsiteRunnerHit[] {
  const known = new Set(existing.map((row) => norm(row.name)));
  const out: OnsiteRunnerHit[] = [];
  for (const row of roster) {
    if (!queryMatchesRoster(row, query)) continue;
    if (known.has(norm(row.name))) continue;
    known.add(norm(row.name));
    const parts = onsiteRunnerName(row.name);
    out.push({
      id: `${TEST_ROSTER_HIT_PREFIX}${row.bib}`,
      name: row.name,
      lastName: parts.lastName,
      firstName: parts.firstName,
      birthYear: row.birthYear ?? 0,
      sex: "M",
      nationality: null,
      club: null,
      lastYear: null,
      registered: { bib: row.bib, registrationId: null },
    });
  }
  return out;
}
