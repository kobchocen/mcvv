import { prisma } from "@/lib/db/client";
import { currentRaceYear } from "@/lib/entries/year";
import { loadRoster } from "@/lib/race/roster";
import { getLiveRaceContext } from "@/lib/testmode/run";

import type { DobehPbWire } from "./dobeh-core";
import { onlineResultsCache } from "./online-results";
import { createBodyCache, etagFor } from "./speaker-cache";
import { testPreviewOnlineCache } from "./test-preview-caches";

/** PB se mění jen mezi ročníky – stačí jednou za minutu. */
export const DOBEH_PB_CACHE_MS = 60_000;

/**
 * Osobní rekordy běžců startovky (#377): nejlepší platný čas (`time > 0`) v `mcvv_time` za
 * všechny ročníky před letošním (trať je vždy stejná) a počet platných startů. Identita
 * běžce je `cis_bezec.id` napříč ročníky. Testovací startovka (9026) id běžce neuchovává,
 * proto se v testu páruje podle jména s letošními přihláškami; fiktivní běžci PB nemají.
 */
export async function loadDobehPb(rosterYear: number, raceYear: number): Promise<DobehPbWire[]> {
  const roster = await loadRoster(rosterYear);
  let idOf: (entry: (typeof roster)[number]) => string | null = (entry) => entry.runnerId;
  if (rosterYear !== raceYear) {
    const lines = await prisma.registrationLine.findMany({
      where: { year: raceYear },
      select: { runnerId: true, runner: { select: { name: true } } },
    });
    const byName = new Map<string, string | null>();
    for (const line of lines) {
      const key = line.runner.name.trim().toLowerCase();
      const known = byName.get(key);
      // stejné jméno u dvou různých běžců = nejisté párování → bez PB
      byName.set(key, known === undefined || known === line.runnerId ? line.runnerId : null);
    }
    idOf = (entry) => byName.get(entry.runnerName.trim().toLowerCase()) ?? null;
  }
  const idByBib = new Map<number, string | null>();
  for (const entry of roster) if (!idByBib.has(entry.bib)) idByBib.set(entry.bib, idOf(entry));
  const ids = [...new Set([...idByBib.values()].filter((id): id is string => id !== null))];
  const rows = ids.length
    ? await prisma.result.groupBy({
        by: ["runnerId"],
        where: { runnerId: { in: ids }, year: { lt: raceYear }, time: { gt: 0 } },
        _min: { time: true },
        _count: { _all: true },
      })
    : [];
  const byId = new Map(rows.map((row) => [row.runnerId, row]));
  return [...idByBib].map(([bib, id]): DobehPbWire => {
    const row = id ? byId.get(id) : undefined;
    return [bib, row?._min.time ?? null, row?._count._all ?? 0];
  });
}

/** PB ostrého ročníku. */
export const dobehPbCache = createBodyCache(async () => {
  const { year } = await currentRaceYear();
  return loadDobehPb(year, year);
}, DOBEH_PB_CACHE_MS);

/** PB pro startovku běžícího testu (9026); bez testu `null`. */
export const dobehPbTestCache = createBodyCache(async () => {
  const ctx = await getLiveRaceContext();
  if (ctx.testRunId == null) return null;
  const { year } = await currentRaceYear();
  return loadDobehPb(ctx.year, year);
}, DOBEH_PB_CACHE_MS);

/**
 * Tělo `/api/live/dobeh` a prvního vykreslení: stejný snímek online výsledků jako resultboard
 * (za testu data 9026 přes `getLiveRaceContext()`, jinak veřejný snímek s oknem živých
 * výsledků #337) + PB. Bez „teď“, takže ETag se mění jen se změnou dat.
 */
export async function loadDobehBody(): Promise<{ body: string; etag: string }> {
  const ctx = await getLiveRaceContext();
  if (ctx.testRunId != null) {
    const [online, pb] = await Promise.all([testPreviewOnlineCache.get(), dobehPbTestCache.get()]);
    if (online.body !== "null" && pb.body !== "null") return compose(true, online, pb);
  }
  const [online, pb] = await Promise.all([onlineResultsCache.get(), dobehPbCache.get()]);
  return compose(false, online, pb);
}

function compose(
  test: boolean,
  online: { body: string; etag: string },
  pb: { body: string; etag: string },
): { body: string; etag: string } {
  const body = `{"test":${test},"o":${online.body},"pb":${pb.body}}`;
  return { body, etag: etagFor(`${test}|${online.etag}|${pb.etag}`) };
}
