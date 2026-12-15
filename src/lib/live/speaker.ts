import { prisma } from "@/lib/db/client";
import { loadRoster } from "@/lib/race/roster";

import { getRaceContext, getPublicStations, getStations, type RaceContext } from "./race-context";
import { getRecordBaselines } from "./records-live";
import { liveRecordMarks, type TrMark } from "./records-live-core";
import { createBodyCache } from "./speaker-cache";
import {
  MAX_PUBLIC_POINTS,
  type SpeakerCategory,
  type SpeakerInternalPoint,
  type SpeakerRunner,
  type SpeakerSnapshot,
} from "./speaker-core";
import { startInstant } from "./start-time";
import { FINISH_SPLIT, type Station } from "./stations";
import { getActiveTestRun } from "./test-run";
import { clubDictionary } from "./online-results-core";
import { attachVirtualSplits } from "./virtual-splits-core";
import { loadPointRatios } from "./virtual-splits";

/** Jak dlouho sdílí všechny obrazovky jeden snímek z DB (polling klienta je 5 s). */
export const SPEAKER_CACHE_MS = 3000;

/**
 * Snímek pro obrazovku speakera (#188): kategorie v pořadí webu, startovka ročníku
 * s plánovaným startem každého čísla (stejné pravidlo a nula jako výpočet mezičasů, tedy
 * i zkušební nula testu #186) a zapsané časy M1 / M2 / Cíl. Nic, co závisí na „teď“.
 */
export async function loadSpeakerSnapshot(
  now = new Date(),
  /** Testovací náhled (`?test=1`): kontext testu B+ (ročník 9026) místo ostrého. */
  previewCtx?: RaceContext,
): Promise<SpeakerSnapshot> {
  const [ctx, stations, allStations, testRun] = await Promise.all([
    previewCtx ?? getRaceContext(),
    getPublicStations(),
    getStations(),
    previewCtx ? null : getActiveTestRun(now),
  ]);
  const { categories, runners, tr, clubs: clubOf, pts, pp } = await loadRaceRunners(ctx, stations);
  const { clubs, indexOf } = clubDictionary(runners.map((r) => clubOf.get(r.bib)));
  const internal = await attachInternalSplits(ctx.year, runners, allStations);
  return {
    year: ctx.year,
    // previewCtx ze stínového ročníku 9026 musí mít test: true, i když legacy test neběží.
    test: previewCtx?.testRunId != null || testRun !== null,
    categories: categories.map((c) => ({ id: c.id, name: c.name, sex: c.sex })),
    runners: runners.map((r) => ({
      ...r,
      club: indexOf(clubOf.get(r.bib)),
      ...(internal.byBib.get(r.bib) ? { ix: internal.byBib.get(r.bib) } : {}),
    })),
    clubs,
    tr,
    pts,
    pp,
    ...(internal.pts.length ? { ixPts: internal.pts } : {}),
  };
}

/**
 * Kategorie (pořadí webu) a startovka ročníku s plánovaným startem a časy M1 / M2 / Cíl –
 * společný základ speakera (#188) a veřejných online výsledků. Jen čtení.
 */
export async function loadRaceRunners(
  ctx: RaceContext,
  stations: readonly Station[],
  /** Vynechat mezičas podle okamžiku zápisu (veřejné výsledky skrývají test #186). */
  skipSplit?: (created: Date | null) => boolean,
): Promise<{
  categories: (SpeakerCategory & { age: number })[];
  runners: SpeakerRunner[];
  /** Nový / vyrovnaný traťový rekord (jen cíl). */
  tr: TrMark[];
  /** Klub podle čísla ze startovky (id + název ročníku) – jen pro online výsledky, ne speaker. */
  clubs: Map<number, { id: string; name: string | null }>;
  /** Popisky veřejných mezičasů M1–M3 (#316). */
  pts: string[];
  /** Jejich pozice ve stovkách metrů. */
  pp: (number | null)[];
}> {
  const [categories, starts, splits, baselines] = await Promise.all([
    prisma.category.findMany({
      orderBy: { sort: "asc" },
      select: { id: true, name: true, sex: true, age: true },
    }),
    loadRoster(ctx.year),
    prisma.split.findMany({
      where: { year: ctx.year },
      select: { bib: true, split: true, time: true, created: true },
    }),
    getRecordBaselines(ctx.year),
  ]);
  // M1 / M2 / M3 = veřejné mezičasy podle pozice na trati (#316; výchozí 1 = 1,3 km,
  // 3 = 2,7 km), Cíl = 9. Volající předává už vybrané veřejné mezičasy (`getPublicStations`).
  const publicPoints = stations.slice(0, MAX_PUBLIC_POINTS);
  const keyOf = new Map<string, "m1" | "m2" | "m3" | "fin">(
    publicPoints.map((s, i) => [s.code, (["m1", "m2", "m3"] as const)[i]]),
  );
  keyOf.set(FINISH_SPLIT, "fin");
  const hasM3 = publicPoints.length >= 3;
  type Times = { m1: number | null; m2: number | null; m3?: number | null; fin: number | null };
  const empty = (): Times =>
    hasM3 ? { m1: null, m2: null, m3: null, fin: null } : { m1: null, m2: null, fin: null };
  const times = new Map<number, Times>();
  for (const s of splits) {
    const key = keyOf.get(s.split) ?? null;
    if (!key || s.time < 0 || skipSplit?.(s.created)) continue;
    const row = times.get(s.bib) ?? empty();
    row[key] = s.time;
    times.set(s.bib, row);
  }
  const known = new Set(categories.map((c) => c.id));
  // jedno číslo = jeden řádek (duplicitní číslo ve startovce hlásí den závodu zvlášť)
  const byBib = new Map<number, (typeof starts)[number]>();
  for (const s of [...starts].sort((a, b) => a.bib - b.bib)) {
    if (known.has(s.categoryId) && !byBib.has(s.bib)) byBib.set(s.bib, s);
  }
  const withIds = [...byBib.values()].map((s) => ({
    bib: s.bib,
    name: s.runnerName.trim(),
    cat: s.categoryId,
    start: Math.round(
      startInstant(
        ctx.zero,
        s.bib,
        ctx.intervalS,
        ctx.secondStartFrom,
        ctx.organizerShiftSeconds,
      ).getTime() / 1000,
    ),
    ...(times.get(s.bib) ?? empty()),
    runnerId: s.runnerId,
  }));
  const tr = liveRecordMarks(withIds, categories, baselines, ctx.year);
  // ID běžce (ročník narození, pohlaví) klientovi neposíláme
  const plain: SpeakerRunner[] = withIds.map((r) => ({
    bib: r.bib,
    name: r.name,
    cat: r.cat,
    start: r.start,
    m1: r.m1,
    m2: r.m2,
    ...(hasM3 ? { m3: r.m3 ?? null } : {}),
    fin: r.fin,
  }));
  // Virtuální mezičasy jen pro řazení (pořadatelé jen s cílem); zobrazený čas se nemění.
  const needsVirtual = plain.some(
    (r) => r.fin != null && (r.m1 == null || r.m2 == null || (hasM3 && r.m3 == null)),
  );
  const runners = needsVirtual
    ? attachVirtualSplits(
        plain,
        (await loadPointRatios(publicPoints, ctx.year)).map((x) => x?.ratio ?? null),
      )
    : plain;
  const clubs = new Map(
    [...byBib.values()].map((s) => [s.bib, { id: s.clubId, name: s.clubName }]),
  );
  return {
    categories,
    runners,
    tr,
    clubs,
    pts: publicPoints.map((s) => s.label),
    pp: publicPoints.map((s) => s.position ?? null),
  };
}

/** Interní (neveřejné) mezičasy pro modal kategorie na speakerboardu. */
async function attachInternalSplits(
  year: number,
  runners: readonly SpeakerRunner[],
  stations: readonly Station[],
): Promise<{ pts: SpeakerInternalPoint[]; byBib: Map<number, { c: string; t: number }[]> }> {
  const pts: SpeakerInternalPoint[] = stations
    .filter((s) => s.public === false && s.code !== FINISH_SPLIT)
    .sort((a, b) => (a.position ?? 9_999) - (b.position ?? 9_999) || a.code.localeCompare(b.code))
    .map((s) => ({ c: s.code, l: s.label, p: s.position ?? null }));
  if (!pts.length) return { pts, byBib: new Map() };
  const codes = new Set(pts.map((p) => p.c));
  const splits = await prisma.split.findMany({
    where: { year, split: { in: [...codes] } },
    select: { bib: true, split: true, time: true },
  });
  const known = new Set(runners.map((r) => r.bib));
  const byBib = new Map<number, { c: string; t: number }[]>();
  for (const row of splits) {
    if (!known.has(row.bib) || row.time < 0 || !codes.has(row.split)) continue;
    const list = byBib.get(row.bib) ?? [];
    list.push({ c: row.split, t: row.time });
    byBib.set(row.bib, list);
  }
  return { pts, byBib };
}

/** Sdílená cache snímku na replice (viz `createBodyCache`). */
export const speakerCache = createBodyCache(() => loadSpeakerSnapshot(), SPEAKER_CACHE_MS);
