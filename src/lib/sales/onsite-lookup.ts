/**
 * Pokladna – podklady formuláře dohlášky (A5, A6): volná čísla a kontext pro kontrolu čísla
 * přímo ve formuláři, našeptávač lidí z evidence a náhled párování na existujícího běžce.
 * Jen čtení; o uložení rozhoduje server pod zámkem (`onsite.ts`, `onsite-test.ts`).
 */
import { suggestRunners } from "@/lib/admin/runner-directory";
import { prisma } from "@/lib/db/client";
import { matchExistingRunner } from "@/lib/entries/runner";
import type { BibRange } from "@/lib/race/start-settings";
import { editionForYear, loadStartSettings } from "@/lib/race/startlist-load";
import type { StartModel } from "@/lib/race/start-time";

import { loadReserve } from "./onsite-reserve";
import { reserveForCategory } from "./onsite-reserve-core";

import {
  freeOnsiteBibs,
  onsiteMinLeadMinutes,
  onsiteMinLeadSecondsFromMin,
  type OnsiteBibSuggestion,
} from "./onsite-bib-core";
import {
  extraTestRosterHits,
  onsiteRegisteredByName,
  onsiteRunnerName,
  type OnsiteRegistered,
  type OnsiteRunnerHit,
  type OnsiteRunnerMatch,
} from "./onsite-runner-core";

/** Režim Pokladny pro čtení: ostrý ročník, nebo běžící test (stínový ročník). */
export type OnsiteDesk =
  { kind: "live"; year: number } | { kind: "test"; runId: number; configYear: number };

export type OnsiteBibContext = {
  model: StartModel;
  ranges: BibRange[];
  champions: (number | null)[];
  /** Obsazená čísla ročníku (přihlášky + startovka), v testu čísla testovací startovky. */
  taken: number[];
  /** Den závodu (UTC půlnoc, ISO) pro varování „start už proběhl“; v testu null. */
  raceDate: string | null;
  /** Odstup startu v minutách z nastavení ročníku (v testu se neuplatní). */
  minLeadMinutes: number;
  /** Volná čísla pro kategorii v pořadí návrhu (první = návrh). */
  free: OnsiteBibSuggestion[];
  /**
   * Rezervní čísla kategorie (jen ostrý ročník s vygenerovanou rezervou; včetně už použitých).
   * null = rezerva neexistuje, Pokladna nabízí jako dřív.
   */
  reserve: number[] | null;
};

async function takenBibs(desk: OnsiteDesk): Promise<Set<number>> {
  if (desk.kind === "test") {
    const rows = await prisma.testModeStart.findMany({
      where: { testRunId: desk.runId },
      select: { bib: true },
    });
    return new Set(rows.map((row) => row.bib));
  }
  const [lines, imported] = await Promise.all([
    prisma.registrationLine.findMany({
      where: { year: desk.year, bib: { gt: 0 } },
      select: { bib: true },
    }),
    prisma.startEntry.findMany({
      where: { year: desk.year, bib: { gt: 0 } },
      select: { bib: true },
    }),
  ]);
  return new Set<number>([...lines.map((l) => l.bib!), ...imported.map((r) => r.bib)]);
}

/** Kontext čísel pro formulář (kontrola čísla v UI + našeptávač volných čísel). */
export async function loadOnsiteBibContext(
  desk: OnsiteDesk,
  categoryId: string,
  now = new Date(),
): Promise<OnsiteBibContext> {
  const year = desk.kind === "test" ? desk.configYear : desk.year;
  const [settings, taken, edition, storedReserve] = await Promise.all([
    loadStartSettings(year),
    takenBibs(desk),
    editionForYear(year),
    // Rezerva jen v ostrém ročníku; test (stínový ročník) ji nepoužívá.
    desk.kind === "live" ? loadReserve(year) : Promise.resolve(null),
  ]);
  const reserve = reserveForCategory(storedReserve, categoryId);
  const champions = [settings.champions.men, settings.champions.women];
  const raceDate = desk.kind === "live" ? settings.raceDate : null;
  const minLeadMinutes = onsiteMinLeadMinutes(edition?.onsiteMinLeadMin);
  return {
    model: settings.model,
    ranges: settings.ranges,
    champions,
    taken: [...taken].sort((a, b) => a - b),
    raceDate: raceDate ? raceDate.toISOString() : null,
    minLeadMinutes,
    reserve,
    free: freeOnsiteBibs({
      reserve: reserve ? new Set(reserve) : null,
      model: settings.model,
      categoryId,
      ranges: settings.ranges,
      taken,
      champions,
      raceDate,
      now,
      minLeadSeconds: raceDate ? onsiteMinLeadSecondsFromMin(minLeadMinutes) : undefined,
    }),
  };
}

/** Kdo z `runnerIds` je letos přihlášený (číslo a přihláška). */
async function registeredRunners(
  year: number,
  runnerIds: readonly string[],
): Promise<Map<string, OnsiteRegistered>> {
  if (runnerIds.length === 0) return new Map();
  const [lines, starts] = await Promise.all([
    prisma.registrationLine.findMany({
      where: { year, runnerId: { in: [...runnerIds] } },
      select: { runnerId: true, bib: true, registrationId: true },
    }),
    prisma.startEntry.findMany({
      where: { year, runnerId: { in: [...runnerIds] } },
      select: { runnerId: true, bib: true },
    }),
  ]);
  const out = new Map<string, OnsiteRegistered>();
  for (const row of starts) {
    out.set(row.runnerId, { bib: row.bib > 0 ? row.bib : null, registrationId: null });
  }
  for (const row of lines) {
    out.set(row.runnerId, {
      bib: row.bib && row.bib > 0 ? row.bib : null,
      registrationId: row.registrationId ?? null,
    });
  }
  return out;
}

/** Testovací startovka a dohlášky běžícího testu (jména, čísla, ročníky). */
async function testRoster(runId: number) {
  const [starts, onsites] = await Promise.all([
    prisma.testModeStart.findMany({
      where: { testRunId: runId, fictional: false },
      select: { bib: true, name: true },
    }),
    prisma.testModeOnsite.findMany({
      where: { testRunId: runId },
      select: { bib: true, name: true, birthYear: true },
    }),
  ]);
  return [
    ...onsites.map((row) => ({ bib: row.bib, name: row.name, birthYear: row.birthYear })),
    ...starts.map((row) => ({ bib: row.bib, name: row.name, birthYear: null })),
  ];
}

/**
 * Našeptávač lidí z evidence podle příjmení (případně i jména a roku narození), včetně těch,
 * kdo letos přihlášení nejsou. Letos přihlášení jsou označení (`registered`) – nejde je vybrat.
 */
export async function onsiteRunnerSuggestions(
  desk: OnsiteDesk,
  query: { lastName: string; firstName?: string; birthYear?: string },
): Promise<OnsiteRunnerHit[]> {
  const words = [query.lastName, query.firstName ?? ""]
    .map((value) => value.trim())
    .filter(Boolean)
    .join(" ");
  if (query.lastName.trim().length < 2) return [];
  const year = /^\d{4}$/.test(query.birthYear ?? "") ? ` ${query.birthYear}` : "";
  const rows = await suggestRunners(`${words}${year}`);
  const registered =
    desk.kind === "live"
      ? await registeredRunners(
          desk.year,
          rows.map((row) => row.id),
        )
      : null;
  const roster = desk.kind === "test" ? await testRoster(desk.runId) : [];
  const hits: OnsiteRunnerHit[] = rows.map((row) => {
    const born = Number(row.born);
    return {
      id: row.id,
      name: row.name,
      ...onsiteRunnerName(row.name),
      birthYear: born,
      sex: row.id.charAt(4) < "5" ? ("M" as const) : ("F" as const),
      nationality: row.nationality,
      club: row.club,
      lastYear: row.lastYear,
      registered: registered
        ? (registered.get(row.id) ?? null)
        : onsiteRegisteredByName(roster, row.name, born),
    };
  });
  if (desk.kind === "test") {
    hits.push(...extraTestRosterHits(roster, query, hits));
  }
  return hits;
}

/**
 * Náhled párování dohlášky (A6): s kým se běžec při uložení spáruje (stejná pravidla jako
 * běžná přihláška, `matchExistingRunner`), a jestli už letos přihlášený je.
 */
export async function onsiteRunnerMatch(
  desk: OnsiteDesk,
  input: { firstName: string; lastName: string; birthYear: number; sex: "M" | "F" },
): Promise<OnsiteRunnerMatch> {
  const fullName = `${input.lastName.trim()} ${input.firstName.trim()}`.replace(/\s+/g, " ");
  if (desk.kind === "test") {
    // Test nemá ostré přihlášky: „přihlášený“ = je v testovací startovce / dohláškách.
    const registered = onsiteRegisteredByName(
      await testRoster(desk.runId),
      fullName,
      input.birthYear,
    );
    const match = await matchExistingRunner(input);
    if (match.kind === "match") {
      return { kind: "existing", id: match.runner.id, name: match.runner.name, registered };
    }
    if (match.kind === "ambiguous") {
      return {
        kind: "ambiguous",
        registered,
        candidates: match.candidates.map((row) => ({ id: row.id, name: row.name, registered })),
      };
    }
    return { kind: "new", registered };
  }
  const match = await matchExistingRunner(input);
  if (match.kind === "none") return { kind: "new", registered: null };
  const ids = match.kind === "match" ? [match.runner.id] : match.candidates.map((row) => row.id);
  const registered = await registeredRunners(desk.year, ids);
  if (match.kind === "match") {
    return {
      kind: "existing",
      id: match.runner.id,
      name: match.runner.name,
      registered: registered.get(match.runner.id) ?? null,
    };
  }
  return {
    kind: "ambiguous",
    registered: null,
    candidates: match.candidates.map((row) => ({
      id: row.id,
      name: row.name,
      registered: registered.get(row.id) ?? null,
    })),
  };
}
