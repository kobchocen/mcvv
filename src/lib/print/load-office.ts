import { getClubIndex, type ClubIndex } from "@/lib/clubs/cached";
import { createClubResolver } from "@/lib/clubs/core";
import { prisma } from "@/lib/db/client";
import { ORGANIZER_REGISTRATION_NUMBER } from "@/lib/entries/organizer-registration-core";
import { currentRaceYear, editionNumber } from "@/lib/entries/year";
import { runnerNameFor } from "@/lib/format/runner-name";
import { loadOfficialPreview } from "@/lib/race/official";

import {
  capitalize,
  categoryYearsRows,
  formatRaceDate,
  paymentState,
  prizeCategories,
  registrationKind,
  type CategoryYearsRow,
  type PrizeCategory,
  type PrizeSettings,
  type ResultEntry,
} from "./office-core";
import type { OfficeAlphabetRow, OfficeMeta, OfficeRegistrationBlock } from "./office-pdf";
import { buildAlphabetRows, buildPresentationBlocks } from "./presentation-core";
import { loadPresentationData } from "./load-presentation";

export const RACE_PLACE = "Choceň";

const PRIZE_SELECT = {
  id: true,
  date: true,
  finAdult1: true,
  finAdult2: true,
  finAdult3: true,
  finAdult4: true,
  finAdult5: true,
  finVet1: true,
  finVet2: true,
  finVet3: true,
} as const;

export type OfficeContext = {
  meta: OfficeMeta;
  settings: PrizeSettings | null;
  prizeCategories: PrizeCategory[];
};

/** Ročník, datum a finanční odměny aktuálního ročníku (mcvv_info). */
export async function loadOfficeContext(generatedAt = new Date()): Promise<OfficeContext> {
  const current = await currentRaceYear();
  const [edition, categories] = await Promise.all([
    current.editionId
      ? prisma.edition.findUnique({ where: { id: current.editionId }, select: PRIZE_SELECT })
      : Promise.resolve(null),
    prisma.category.findMany({
      orderBy: { sort: "asc" },
      select: { id: true, name: true, age: true, sex: true, sort: true },
    }),
  ]);
  const meta: OfficeMeta = {
    year: current.year,
    edition: editionNumber(current),
    raceDate: formatRaceDate(edition?.date ?? current.raceDate),
    place: RACE_PLACE,
    generatedAt,
  };
  return {
    meta,
    settings: edition,
    prizeCategories: edition ? prizeCategories(categories, edition) : [],
  };
}

/** Kategorie s ročníky narození, rozsahem čísel ročníku a počtem přihlášených. */
export async function loadCategoryRows(context: OfficeContext): Promise<CategoryYearsRow[]> {
  const year = context.meta.year;
  const [categories, ranges, counts] = await Promise.all([
    prisma.category.findMany({ orderBy: { sort: "asc" } }),
    prisma.categoryBibRange.findMany({ where: { year } }),
    prisma.registrationLine.groupBy({
      by: ["categoryId"],
      where: { year, registration: { OR: [{ status: { not: 0 } }, { status: null }] } },
      _count: { _all: true },
    }),
  ]);
  const rangeById = new Map(ranges.map((range) => [range.categoryId, range]));
  const runners = new Map(counts.map((row) => [row.categoryId, row._count._all]));
  return categoryYearsRows(
    categories.map((category) => {
      const range = rangeById.get(category.id);
      return {
        id: category.id,
        name: category.name,
        age: category.age,
        sex: category.sex,
        sort: category.sort,
        bibFrom: range?.bibFrom ?? category.bibFrom,
        bibTo: range?.bibTo ?? category.bibTo,
      };
    }),
    year,
    runners,
    context.prizeCategories,
  );
}

/** Přihlášky aktuálního ročníku s hlavičkou (typ, kontakt, kluby, stav platby) a běžci. */
export async function loadRegistrationBlocks(): Promise<OfficeRegistrationBlock[]> {
  const data = await loadPresentationData();
  const onsite = await prisma.registrationLine.findMany({
    where: { year: data.year, saleLineId: { not: null } },
    select: { registrationId: true },
  });
  const onsiteIds = new Set(onsite.map((line) => line.registrationId));
  const byId = new Map(data.registrations.map((registration) => [registration.id, registration]));
  return buildPresentationBlocks(data.registrations, data.lines, data.paidById, data.model).map(
    (block) => {
      const registration = byId.get(block.id);
      const clubs = [...new Set(block.rows.map((row) => row.club).filter(Boolean))];
      return {
        id: block.id,
        name: registration?.name?.trim() ?? "",
        email: registration?.email?.trim() ?? "",
        kind: registrationKind({
          id: block.id,
          organizerId: ORGANIZER_REGISTRATION_NUMBER,
          onsite: onsiteIds.has(block.id),
          runners: block.rows.length,
        }),
        clubs,
        state: paymentState(block.fee, block.paid),
        fee: block.fee,
        paid: block.paid,
        due: block.due,
        overpaid: block.overpaid,
        rows: block.rows.map((row) => ({ ...row, categoryName: capitalize(row.categoryName) })),
      };
    },
  );
}

/** Abecední seznam závodníků (příjmení a jméno, pak číslo). */
export async function loadAlphabetRows(): Promise<OfficeAlphabetRow[]> {
  const data = await loadPresentationData();
  return buildAlphabetRows(data.registrations, data.lines, data.model).map((row) => ({
    bib: row.bib,
    time: row.time,
    name: row.name,
    birthYear: row.birthYear,
    club: row.club,
    categoryName: capitalize(row.categoryName),
    fee: row.fee,
    registrationId: row.registrationId,
  }));
}

export type ResultsSource = "official" | "live" | "none";

/**
 * Aktuální výsledky ročníku pro podpisový arch: zveřejněné (`mcvv_time`), jinak náhled
 * z cílových časů (stejný výpočet jako Oficiální výsledky). Nic → prázdný arch.
 */
export async function loadCurrentResults(
  year: number,
  loadClubs: () => Promise<ClubIndex> = getClubIndex,
): Promise<{ source: ResultsSource; rows: ResultEntry[] }> {
  const clubs = createClubResolver(await loadClubs());
  const official = await prisma.result.findMany({
    where: { year },
    select: {
      categoryId: true,
      time: true,
      runnerName: true,
      clubId: true,
      clubName: true,
      runner: { select: { name: true } },
      club: { select: { name: true } },
    },
  });
  if (official.length > 0) {
    return {
      source: "official",
      rows: official.map((row) => ({
        categoryId: row.categoryId,
        time: row.time,
        name: runnerNameFor("results", row.runnerName, row.runner?.name) ?? "—",
        club: clubs.display(row.clubId, year, row.club?.name || row.clubName),
      })),
    };
  }
  const preview = await loadOfficialPreview(year);
  if (preview.rows.length === 0) return { source: "none", rows: [] };
  return {
    source: "live",
    rows: preview.rows.map((row) => ({
      categoryId: row.categoryId,
      time: row.time,
      name: row.runnerName,
      club: clubs.display(row.clubId, year, row.clubName),
    })),
  };
}

export const RESULTS_SOURCE_LABEL: Record<ResultsSource, string> = {
  official: "Jména z oficiálních výsledků ročníku.",
  live: "Jména z aktuálních (zatím nezveřejněných) výsledků z cíle – před výplatou zkontrolujte.",
  none: "Výsledky ročníku zatím nejsou, arch je bez jmen (k ručnímu vyplnění).",
};
