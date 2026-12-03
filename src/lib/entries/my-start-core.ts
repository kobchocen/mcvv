/**
 * Startovní číslo a čas běžce pro přihlášky a uživatelské menu (čisté funkce, bez DB).
 *
 * Stejné pravidlo jako veřejná startovka (`loadRoster`): číslo s časem se ukáže jen u
 * zaplaceného řádku s číslem a jen když je startovka zveřejněná. Čas počítá jediný helper
 * `startTimeForBib` (nula pořadatelů, interval, druhý start).
 */
import { startTimeForBib, type StartModel } from "@/lib/race/start-time";

export type MyStartInfo = { bib: number; startTime: string };

export type MyStartLine = { runnerId: string; bib: number | null };

/** Běžec → číslo a čas startu; prázdné, když startovka není zveřejněná. */
export function myStartInfoByRunner(input: {
  published: boolean;
  model: StartModel;
  lines: readonly MyStartLine[];
  paid: ReadonlySet<string>;
}): Record<string, MyStartInfo> {
  const result: Record<string, MyStartInfo> = {};
  if (!input.published) return result;
  for (const line of input.lines) {
    if (line.bib == null || line.bib <= 0) continue;
    if (!input.paid.has(line.runnerId)) continue;
    const startTime = startTimeForBib(input.model, line.bib);
    if (!startTime) continue;
    result[line.runnerId] = { bib: line.bib, startTime };
  }
  return result;
}
