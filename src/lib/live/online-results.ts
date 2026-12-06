import { prisma } from "@/lib/db/client";

import {
  categoryShort,
  clubDictionary,
  categorySlugs,
  effectiveDnsGrace,
  encodeOnline,
  gateOnline,
  type OnlineSnapshot,
} from "./online-results-core";
import { getPublicStations, getRaceContext, type RaceContext } from "./race-context";
import { createBodyCache } from "./speaker-cache";
import { loadRaceRunners } from "./speaker";
import { startOffsetSeconds } from "./start-check-core";
import { countsAsStartRecord, publicLateOffset } from "./starter-core";
import { inHiddenWindow, peekStoredTestRun, publicHiddenWindow, publicZero } from "./test-run";
import { loadLiveWindow } from "@/lib/race/official";

/**
 * Jak dlouho sdílí všichni diváci jeden snímek z DB (polling klienta je 5 s): na repliku
 * nejvýš jeden výpočet za 5 s bez ohledu na počet diváků (single-flight v `createBodyCache`).
 */
export const ONLINE_RESULTS_CACHE_MS = 5000;
/** HTTP cache odpovědi `/api/live/results` pro prohlížeč i sdílené cache (CDN). */
export const ONLINE_RESULTS_CACHE_CONTROL =
  "public, max-age=5, s-maxage=5, stale-while-revalidate=10";

/**
 * Snímek veřejných online výsledků: stejná data jako speaker (#188) + jestli číslo má
 * záznam stanice Start, štítek pozdního startu nad prahem #228 a klub ze startovky (id + název,
 * číselník + index, #206). Jen data pro zobrazení – žádné e-maily ani ID účtů či běžců (traťové
 * rekordy počítá server). Jen čtení (test se tu neukončuje, viz `peekStoredTestRun`).
 *
 * Testovací běh (#186) se veřejně neukazuje vůbec (Q117): mezičasy, cíle a záznamy Startu
 * zapsané během testu se do snímku nedostanou a plánované starty jsou od ostré nuly, ne od
 * zkušební. Speaker a interní obrazovky test dál vidí (se štítkem TEST).
 */
export async function loadOnlineSnapshot(
  now = new Date(),
  /**
   * Testovací náhled (`?test=1` pro přihlášené): kontext testu B+ (stínový ročník 9026 a nula
   * testu) místo ostrého ročníku. Veřejné volání ho nikdy nepředá.
   */
  options: { ctx?: RaceContext } = {},
): Promise<OnlineSnapshot> {
  const [rawCtx, stations, { run, cutoff }] = await Promise.all([
    options.ctx ?? getRaceContext(),
    getPublicStations(),
    peekStoredTestRun(now),
  ]);
  const preview = options.ctx !== undefined;
  const hidden = preview ? null : publicHiddenWindow(run, cutoff);
  const ctx = preview ? rawCtx : { ...rawCtx, zero: publicZero(rawCtx, run, now, cutoff) };
  const [{ categories, runners, tr, clubs: clubOf, pts, pp }, allStartChecks, dnfMarks] =
    await Promise.all([
      loadRaceRunners(ctx, stations, (created) => inHiddenWindow(created, hidden)),
      prisma.startCheck.findMany({
        where: { year: ctx.year },
        select: {
          bib: true,
          startedAt: true,
          createdAt: true,
          source: true,
          late: true,
          realStartAt: true,
        },
      }),
      prisma.dnfMark.findMany({ where: { year: ctx.year }, select: { bib: true } }),
    ]);
  const dnf = new Set(dnfMarks.map((m) => m.bib));
  const startChecks = allStartChecks.filter((s) => !inHiddenWindow(s.createdAt, hidden));
  const startOf = new Map(startChecks.map((s) => [s.bib, s]));
  const slugs = categorySlugs(categories);
  const { clubs, indexOf } = clubDictionary(runners.map((r) => clubOf.get(r.bib)));
  return {
    year: ctx.year,
    // Doplnění startu ze splitu (startér neoznačil) lhůtu DNS nemění.
    dnsGraceS: effectiveDnsGrace(
      startChecks.some(countsAsStartRecord),
      ctx.dnsGraceS,
      ctx.dnsGraceFallbackS,
    ),
    categories: categories.map((c, i) => ({
      id: c.id,
      name: c.name,
      sex: c.sex,
      slug: slugs[i],
      short: categoryShort(c.name),
    })),
    runners: runners.map((r) => {
      const start = startOf.get(r.bib);
      return {
        ...r,
        started: start !== undefined,
        late: start
          ? publicLateOffset(
              start,
              startOffsetSeconds(
                start.realStartAt ?? start.startedAt,
                ctx.zero,
                r.bib,
                ctx.intervalS,
                ctx.secondStartFrom,
                ctx.organizerShiftSeconds,
              ),
              ctx.startLimitS,
            )
          : null,
        club: indexOf(clubOf.get(r.bib)),
        ...(dnf.has(r.bib) ? { dnf: true } : {}),
      };
    }),
    tr,
    clubs,
    pts,
    pp,
    ...(dnf.size > 0 ? { dnf: [...dnf].sort((a, b) => a - b) } : {}),
  };
}

/**
 * Veřejný snímek s oknem živých výsledků (#337): před nulou / po ručním zavření bez časů,
 * po zveřejnění oficiálních výsledků bez časů + cíl přesměrování.
 */
export async function loadPublicOnlineSnapshot(now = new Date()): Promise<OnlineSnapshot> {
  const [snapshot, window] = await Promise.all([loadOnlineSnapshot(now), loadLiveWindow(now)]);
  return gateOnline(snapshot, window.state);
}

/** Sdílená cache snímku na replice (viz `createBodyCache`). */
export const onlineResultsCache = createBodyCache(
  async () => encodeOnline(await loadPublicOnlineSnapshot()),
  ONLINE_RESULTS_CACHE_MS,
);

/**
 * Snímek testovacího náhledu: stejný formát jako veřejný, data testu B+ (ročník 9026), vždy
 * v okně „otevřeno“. Bez běžícího testu `null`. Vlastní cache – s veřejnou se nikdy nemíchá;
 * vydává ho jen API náhledu po ověření přihlášení (`testPreviewApiContext`).
 */
export async function loadTestPreviewSnapshot(
  ctx: RaceContext,
  now = new Date(),
): Promise<OnlineSnapshot | null> {
  if (ctx.testRunId == null) return null;
  return gateOnline(await loadOnlineSnapshot(now, { ctx }), "open");
}

/** Mimo okno (před startem, zavřeno, zveřejněno) nesmí CDN držet starý snímek. */
export const ONLINE_RESULTS_CLOSED_CACHE_CONTROL = "no-store";

let lastBody: string | null = null;
let lastGated = false;

/** Je snímek v těle mimo okno živých výsledků? (výsledek pro poslední tělo se pamatuje) */
export function isGatedBody(body: string): boolean {
  if (body !== lastBody) {
    lastBody = body;
    lastGated = /"window":"(before|closed|published)"/.test(body);
  }
  return lastGated;
}
