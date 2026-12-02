import { getClubIndex } from "@/lib/clubs/cached";
import { prisma } from "@/lib/db/client";
import { currentRaceYear } from "@/lib/entries/year";

import { officialClubIdsByName, testClubId } from "./roster-ids";

export { TEST_CLUB_ID } from "./roster-ids";

/**
 * Startovka stínového ročníku pro živé moduly: řádky `mcvv_test_start` aktivního testu
 * (losování / kopie + testovací dohlášky). Tvar odpovídá `RosterEntry` z `race/roster.ts`;
 * id běžce je syntetické (`T` + číslo), přihláška 0. `clubId` se odvodí z uloženého
 * názvu klubu (tabulka id klubu neukládá) — nesmí být pro všechny stejné „TEST“,
 * jinak soutěž týmů i číselník klubů ve živých výsledcích sloučí všechny finišery
 * do jednoho týmu.
 */
export type TestRosterEntry = {
  bib: number;
  runnerId: string;
  runnerName: string;
  clubId: string;
  clubName: string;
  categoryId: string;
  registrationId: number;
};

export function testRunnerId(bib: number): string {
  return `T${String(bib).padStart(7, "0")}`;
}

/** Aktivní test (běží nebo skončil, ještě nezlikvidovaný), nejnovější. */
export async function activeTestModeRunId(): Promise<number | null> {
  const run = await prisma.testModeRun.findFirst({
    where: { status: { in: ["running", "ended"] } },
    orderBy: { id: "desc" },
    select: { id: true },
  });
  return run?.id ?? null;
}

export async function loadTestRoster(
  runId?: number | null,
  bib?: { gte?: number; lt?: number; in?: number[] },
): Promise<TestRosterEntry[]> {
  const id = runId ?? (await activeTestModeRunId());
  if (id == null) return [];
  const [rows, index, current] = await Promise.all([
    prisma.testModeStart.findMany({
      where: { testRunId: id, ...(bib ? { bib } : {}) },
      orderBy: { bib: "asc" },
    }),
    getClubIndex(),
    currentRaceYear(),
  ]);
  const officialIds = officialClubIdsByName(index.names, current.year);
  return rows.map((row) => ({
    bib: row.bib,
    runnerId: testRunnerId(row.bib),
    runnerName: row.name,
    clubId: testClubId(row.club, officialIds),
    clubName: row.club ?? "",
    categoryId: row.categoryId,
    registrationId: 0,
  }));
}
