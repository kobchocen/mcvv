/**
 * Data karty spárovaného běžce na stránce Můj účet (/ucet): jméno, ročník narození, poslední klub,
 * osobní rekord a počet účastí. Jen veřejné údaje, které už ukazuje profil `/bezec/[id]`.
 */
import { prisma } from "@/lib/db/client";
import { pickLastClub } from "@/lib/account/runner-card-core";
import { summarizeNavbarRunner } from "@/lib/account/navbar-runner";

export type AccountRunnerCard = {
  id: string;
  name: string;
  born: string;
  lastClub: string | null;
  pb: number | null;
  startsCount: number;
};

export async function loadAccountRunnerCard(runnerId: string): Promise<AccountRunnerCard | null> {
  const runner = await prisma.runner.findUnique({
    where: { id: runnerId },
    select: {
      id: true,
      name: true,
      results: {
        select: { year: true, time: true, clubName: true, club: { select: { name: true } } },
      },
      startEntries: { select: { year: true, clubName: true, club: { select: { name: true } } } },
    },
  });
  if (!runner) return null;
  const summary = summarizeNavbarRunner(runner.id, runner.results, null);
  const lastClub = pickLastClub([
    ...runner.results.map((row) => ({ year: row.year, name: row.club?.name || row.clubName })),
    ...runner.startEntries.map((row) => ({ year: row.year, name: row.club?.name || row.clubName })),
  ]);
  return {
    id: runner.id,
    name: runner.name,
    born: runner.id.slice(0, 4),
    lastClub,
    pb: summary.pb,
    startsCount: summary.startsCount,
  };
}
