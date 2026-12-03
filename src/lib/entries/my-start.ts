import { prisma } from "@/lib/db/client";
import { paidRunnerIds } from "@/lib/entries/status";
import { startModelForYear } from "@/lib/entries/year";
import type { StartModel } from "@/lib/race/start-time";
import { getSiteSettings } from "@/lib/settings/site";

import { myStartInfoByRunner, type MyStartInfo } from "./my-start-core";

export * from "./my-start-core";

/**
 * Číslo a čas startu vybraných běžců v ročníku (Moje přihláška, menu v hlavičce).
 * Bez zveřejněné startovky se nesahá na přihlášky; jinak jeden dotaz na řádky s číslem
 * a platba se ověřuje jen u dotčených přihlášek. Model startu lze předat (menu už má
 * ročník načtený), jinak se načte podle ročníku.
 */
export async function loadMyStartInfo(
  year: number,
  runnerIds: readonly string[],
  model?: StartModel,
): Promise<Record<string, MyStartInfo>> {
  const ids = [...new Set(runnerIds)];
  if (ids.length === 0) return {};
  const site = await getSiteSettings();
  if (!site.startlistPublished) return {};
  const lines = await prisma.registrationLine.findMany({
    where: { year, runnerId: { in: ids }, bib: { gt: 0 } },
    select: { runnerId: true, bib: true, registrationId: true },
  });
  if (lines.length === 0) return {};
  const paid = await paidRunnerIds(year, prisma, [
    ...new Set(lines.map((line) => line.registrationId)),
  ]);
  return myStartInfoByRunner({
    published: true,
    model: model ?? (await startModelForYear(year)),
    lines,
    paid,
  });
}
