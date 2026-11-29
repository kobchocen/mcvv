import { allocateRunnerId } from "@/lib/admin/runner-sex-core";
import { prisma } from "@/lib/db/client";
import { matchRunnerByPreviousName } from "@/lib/entries/runner-match";
import { HOME_COUNTRY, entryNationalityUpdate } from "@/lib/runner/nationality";
import {
  defaultCategory,
  eligibleCategoriesFor,
  pickCategoryByBirthYear,
} from "@/lib/entries/category";
import { runnerBirthYear, runnerSex } from "@/lib/stats/queries";

export function sexDigit(sex: "M" | "F"): string {
  return sex === "M" ? "0" : "5";
}

export function runnerPrefix(birthYear: number, sex: "M" | "F"): string {
  return `${birthYear}${sexDigit(sex)}`;
}

/** Změna státu stávajícího běžce z přihlášky (Q362) – pro audit. */
export type NationalityChange = { from: string | null; to: string };

export type ResolveRunnerResult =
  | { id: string; name: string; created: boolean; nationalityChange?: NationalityChange }
  | { error: "ambiguous" };

function normalizeRunnerName(firstName: string, lastName: string): string {
  return `${lastName.trim()} ${firstName.trim()}`.replace(/\s+/g, " ").slice(0, 50);
}

type RunnerIdentity = {
  firstName: string;
  lastName: string;
  birthYear: number;
  sex: "M" | "F";
};

type StoredRunner = { id: string; name: string; nationality: string | null };

/**
 * Párování na existujícího běžce bez zápisu (stejná pravidla jako `resolveRunner`): přesná
 * shoda „Příjmení Jméno“ (bez rozdílu velikosti písmen) a roku narození, při více shodách
 * rozhodne pohlaví; jinak dřívější jméno z výsledků / startovek (#198). Pokladna (A6) tím
 * ukazuje, s kým se dohláška spáruje, ještě před uložením.
 */
export async function matchExistingRunner(
  input: RunnerIdentity,
): Promise<
  | { kind: "match"; runner: StoredRunner }
  | { kind: "ambiguous"; candidates: StoredRunner[] }
  | { kind: "none"; yearMates: StoredRunner[] }
> {
  const name = normalizeRunnerName(input.firstName, input.lastName);
  const sex = sexDigit(input.sex);
  const yearMates = await prisma.runner.findMany({
    where: { id: { startsWith: String(input.birthYear) } },
    select: { id: true, name: true, nationality: true },
  });
  const wanted = name.toLowerCase();
  const matches = yearMates.filter((row) => row.name.trim().toLowerCase() === wanted);
  if (matches.length === 1) return { kind: "match", runner: matches[0] };
  if (matches.length > 1) {
    const sexMatches = matches.filter((row) => row.id.charAt(4) === sex);
    if (sexMatches.length === 1) return { kind: "match", runner: sexMatches[0] };
    return { kind: "ambiguous", candidates: matches };
  }
  // Dřívější jméno (#198, Q252): po přejmenování (svatba / oprava) drží staré jméno jen
  // ročníky ve výsledcích a startovkách. Jednoznačná shoda jméno + rok + pohlaví = týž běžec.
  const previous = await findRunnerByPreviousName(name, input.birthYear, sex, yearMates);
  if (previous) return { kind: "match", runner: previous };
  return { kind: "none", yearMates };
}

/**
 * Nový běžec v číselníku i při shodě jména a roku (jmenovec – pokladní výslovně zvolila
 * „nový běžec“, A6). Id stejně jako jinde: YYYY + 0/5 + další pořadí prefixu.
 */
export async function createRunner(
  input: RunnerIdentity & { nationality?: string | null },
  yearMateIds?: readonly string[],
): Promise<{ id: string; name: string; created: true }> {
  const name = normalizeRunnerName(input.firstName, input.lastName);
  const ids =
    yearMateIds ??
    (
      await prisma.runner.findMany({
        where: { id: { startsWith: String(input.birthYear) } },
        select: { id: true },
      })
    ).map((row) => row.id);
  // Same allocation as the admin sex change: YYYY + 0/5 + next sequence of that prefix.
  const id = allocateRunnerId(ids, input.birthYear, input.sex);
  // Nový běžec bez zadaného státu = CZ (domácí stát), stejně jako výchozí hodnota sloupce.
  await prisma.runner.create({
    data: { id, name, author: "web", nationality: input.nationality ?? HOME_COUNTRY },
  });
  return { id, name, created: true };
}

/** Doplnění / změna státu u stávajícího běžce z přihlášky (Q362). */
async function fillRunnerNationality(
  runner: { id: string; nationality: string | null },
  nationality: string | null,
): Promise<NationalityChange | undefined> {
  const next = entryNationalityUpdate(runner.nationality, nationality);
  if (!next) return undefined;
  await prisma.runner.update({ where: { id: runner.id }, data: { nationality: next } });
  return { from: runner.nationality ?? null, to: next };
}

/**
 * Konkrétní běžec z evidence vybraný v našeptávači (A6). Musí existovat a sedět rokem
 * narození, pohlavím i jménem (aktuálním nebo dřívějším) – jinak null a volající páruje
 * standardně přes `resolveRunner`.
 */
export async function pickExistingRunner(
  runnerId: string,
  input: RunnerIdentity & { nationality?: string | null },
): Promise<{
  id: string;
  name: string;
  created: false;
  nationalityChange?: NationalityChange;
} | null> {
  if (!runnerId.startsWith(String(input.birthYear))) return null;
  const digit = runnerId.charAt(4);
  if ((digit < "5" ? "M" : "F") !== input.sex) return null;
  const runner = await prisma.runner.findUnique({
    where: { id: runnerId },
    select: { id: true, name: true, nationality: true },
  });
  if (!runner) return null;
  const wanted = normalizeRunnerName(input.firstName, input.lastName).toLowerCase();
  if (runner.name.trim().replace(/\s+/g, " ").toLowerCase() !== wanted) {
    const match = await matchExistingRunner(input);
    if (match.kind !== "match" || match.runner.id !== runner.id) return null;
  }
  const nationalityChange = await fillRunnerNationality(runner, input.nationality ?? null);
  return { id: runner.id, name: runner.name, created: false, nationalityChange };
}

export async function resolveRunner(input: {
  firstName: string;
  lastName: string;
  birthYear: number;
  sex: "M" | "F";
  /** ISO kód státu (#200, povinný v přihlášce – Q360); null = neuvedeno. */
  nationality?: string | null;
}): Promise<ResolveRunnerResult> {
  const nationality = input.nationality ?? null;
  const match = await matchExistingRunner(input);
  if (match.kind === "ambiguous") return { error: "ambiguous" };
  if (match.kind === "match") {
    // Existující běžec (Q362): chybějící stát doplníme, jiný stát než CZ přepíše uložený;
    // předvyplněné CZ cizí stát nepřepíše (viz entryNationalityUpdate).
    const nationalityChange = await fillRunnerNationality(match.runner, nationality);
    return { id: match.runner.id, name: match.runner.name, created: false, nationalityChange };
  }
  return createRunner(
    { ...input, nationality },
    match.yearMates.map((row) => row.id),
  );
}

async function findRunnerByPreviousName<T extends { id: string }>(
  name: string,
  birthYear: number,
  sex: string,
  yearMates: readonly T[],
): Promise<T | null> {
  const prefix = `${birthYear}${sex}`;
  const where = { runnerId: { startsWith: prefix }, runnerName: name };
  // Kolace sloupce je case/accent-insensitive; přesné porovnání dělá matchRunnerByPreviousName.
  const [results, starts] = await Promise.all([
    prisma.result.findMany({ where, select: { runnerId: true, runnerName: true } }),
    prisma.startEntry.findMany({ where, select: { runnerId: true, runnerName: true } }),
  ]);
  const id = matchRunnerByPreviousName({
    wanted: name,
    birthYear,
    sexDigit: sex,
    rows: [...results, ...starts].map((row) => ({ runnerId: row.runnerId, name: row.runnerName })),
    existingIds: new Set(yearMates.map((row) => row.id)),
  });
  return yearMates.find((row) => row.id === id) ?? null;
}

export function eligibleCategories<T extends { sex: string; age: number }>(
  birthYear: number,
  sex: "M" | "F",
  raceYear: number,
  categories: T[],
): T[] {
  return eligibleCategoriesFor(birthYear, sex, raceYear, categories);
}

export function pickCategory<T extends { sex: string; age: number }>(
  runnerId: string,
  raceYear: number,
  categories: T[],
): T | null {
  return pickCategoryByBirthYear(
    runnerBirthYear(runnerId),
    runnerSex(runnerId),
    raceYear,
    categories,
  );
}

export { defaultCategory };
