/**
 * Stav propojení účtu s běžcem u přihlášky a návrhy běžců z historie přihlášek.
 * Čisté funkce, bez databáze.
 */
import { ENTRY_STATUS } from "@/lib/entries/status-codes";
import { normalizeEmail } from "@/lib/account/runner-link-core";

export type AccountLinkStatus = "linked" | "pending" | "unlinked" | "none";

export type AccountLinkRecord = {
  userId: number;
  name: string;
  email: string;
  runnerId: string | null;
  requestedRunnerId: string | null;
};

export type AccountLinkMatch = {
  status: AccountLinkStatus;
  user: AccountLinkRecord | null;
};

export function indexUsersByEmail(
  users: readonly AccountLinkRecord[],
): Map<string, AccountLinkRecord> {
  const map = new Map<string, AccountLinkRecord>();
  for (const user of users) {
    const key = normalizeEmail(user.email);
    if (key) map.set(key, user);
  }
  return map;
}

export function accountLinkForEmail(
  email: string | null | undefined,
  usersByEmail: Map<string, AccountLinkRecord>,
): AccountLinkMatch {
  if (!email?.trim()) return { status: "none", user: null };
  const user = usersByEmail.get(normalizeEmail(email)) ?? null;
  if (!user) return { status: "none", user: null };
  if (user.runnerId) return { status: "linked", user };
  if (user.requestedRunnerId) return { status: "pending", user };
  return { status: "unlinked", user };
}

/** Účet existuje, ale ještě nemá potvrzeného běžce (včetně čekající žádosti). */
export function isUnpairedAccountLink(status: AccountLinkStatus): boolean {
  return status === "unlinked" || status === "pending";
}

export type YearEntryLine = {
  runnerId: string;
  runnerName: string;
};

export type YearEntryRegistration = {
  email: string | null;
  status: number | null;
  lines: readonly YearEntryLine[];
};

export type UnpairedYearAccount = {
  user: AccountLinkRecord;
  lines: YearEntryLine[];
};

function isActiveEntry(status: number | null): boolean {
  return status !== ENTRY_STATUS.cancelled;
}

function mergeYearLines(rows: readonly YearEntryLine[]): YearEntryLine[] {
  const byId = new Map<string, YearEntryLine>();
  for (const line of rows) {
    if (!byId.has(line.runnerId)) byId.set(line.runnerId, line);
  }
  return [...byId.values()];
}

/**
 * Nespárované účty (`runnerId === null`), které mají v zadaných přihláškách
 * (aktuální ročník, ne-stornované) alespoň jednoho běžce nebo platnou přihlášku.
 */
export function unpairedAccountsWithYearEntries(
  users: readonly AccountLinkRecord[],
  registrations: readonly YearEntryRegistration[],
): UnpairedYearAccount[] {
  const linesByEmail = new Map<string, YearEntryLine[]>();
  const hasEntry = new Set<string>();
  for (const registration of registrations) {
    if (!isActiveEntry(registration.status)) continue;
    const key = normalizeEmail(registration.email ?? "");
    if (!key) continue;
    hasEntry.add(key);
    const current = linesByEmail.get(key) ?? [];
    current.push(...registration.lines);
    linesByEmail.set(key, current);
  }
  const rows: UnpairedYearAccount[] = [];
  for (const user of users) {
    if (user.runnerId) continue;
    const key = normalizeEmail(user.email);
    if (!hasEntry.has(key)) continue;
    rows.push({ user, lines: mergeYearLines(linesByEmail.get(key) ?? []) });
  }
  return rows.sort((a, b) => {
    const pending =
      Number(Boolean(b.user.requestedRunnerId)) - Number(Boolean(a.user.requestedRunnerId));
    if (pending !== 0) return pending;
    return (
      a.user.name.localeCompare(b.user.name, "cs") || a.user.email.localeCompare(b.user.email, "cs")
    );
  });
}

export type RegistrationRunnerLine = {
  email: string | null;
  year: number;
  runnerId: string;
  runnerName: string;
  clubName: string | null;
};

export type SuggestedLinkRunner = {
  runnerId: string;
  name: string;
  lastYear: number;
  years: number[];
  lastClub: string | null;
  inCurrentYear: boolean;
};

/**
 * Běžci z přihlášek daného e-mailu (aktuální i historické), bez duplicit podle `runnerId`.
 * Řazení: letošní přihláška napřed, pak podle posledního ročníku.
 */
export function suggestRunnersFromRegistrations(
  lines: readonly RegistrationRunnerLine[],
  email: string,
  currentYear: number,
): SuggestedLinkRunner[] {
  const key = normalizeEmail(email);
  if (!key) return [];
  const byId = new Map<
    string,
    { name: string; years: Set<number>; clubs: { year: number; name: string | null }[] }
  >();
  for (const line of lines) {
    if (normalizeEmail(line.email ?? "") !== key || !line.runnerId) continue;
    const row = byId.get(line.runnerId) ?? { name: line.runnerName, years: new Set(), clubs: [] };
    if (line.runnerName && (row.name === line.runnerId || line.runnerName !== line.runnerId)) {
      row.name = line.runnerName;
    }
    row.years.add(line.year);
    row.clubs.push({ year: line.year, name: line.clubName });
    byId.set(line.runnerId, row);
  }
  const suggestions: SuggestedLinkRunner[] = [];
  for (const [runnerId, row] of byId) {
    const years = [...row.years].sort((a, b) => b - a);
    const lastYear = years[0] ?? 0;
    const lastClub =
      row.clubs
        .filter((club) => club.year === lastYear)
        .map((club) => club.name?.trim() || null)
        .find((name) => name) ?? null;
    suggestions.push({
      runnerId,
      name: row.name || runnerId,
      lastYear,
      years,
      lastClub,
      inCurrentYear: years.includes(currentYear),
    });
  }
  return suggestions.sort((a, b) => {
    if (a.inCurrentYear !== b.inCurrentYear) return a.inCurrentYear ? -1 : 1;
    if (a.lastYear !== b.lastYear) return b.lastYear - a.lastYear;
    return a.name.localeCompare(b.name, "cs") || a.runnerId.localeCompare(b.runnerId);
  });
}

export function groupSuggestedRunnersByEmail(
  lines: readonly RegistrationRunnerLine[],
  currentYear: number,
): Map<string, SuggestedLinkRunner[]> {
  const emails = new Set<string>();
  for (const line of lines) {
    const key = normalizeEmail(line.email ?? "");
    if (key) emails.add(key);
  }
  const map = new Map<string, SuggestedLinkRunner[]>();
  for (const email of emails) {
    map.set(email, suggestRunnersFromRegistrations(lines, email, currentYear));
  }
  return map;
}

/** Čekající žádost, která v historii přihlášek ještě není, nabídni na začátku seznamu. */
export function withRequestedRunner(
  suggestions: readonly SuggestedLinkRunner[],
  requestedRunnerId: string | null,
  requestedName?: string | null,
): SuggestedLinkRunner[] {
  if (!requestedRunnerId) return [...suggestions];
  if (suggestions.some((row) => row.runnerId === requestedRunnerId)) return [...suggestions];
  return [
    {
      runnerId: requestedRunnerId,
      name: requestedName?.trim() || requestedRunnerId,
      lastYear: 0,
      years: [],
      lastClub: null,
      inCurrentYear: false,
    },
    ...suggestions,
  ];
}
