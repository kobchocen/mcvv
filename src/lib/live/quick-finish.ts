import { prisma } from "@/lib/db/client";
import type { SessionUser } from "@/lib/auth/session";
import { loadRoster } from "@/lib/race/roster";

import { deleteManualSplit, setManualSplit } from "./manual";
import { orderProblems } from "./manual-core";
import {
  parseQuickBib,
  QUICK_REASON,
  QUICK_UNDO_REASON,
  quickClockToRaceTime,
  normalizeClockInput,
  type QuickSaveResult,
  type QuickUndoResult,
} from "./quick-finish-core";
import type { RaceContext } from "./race-context";
import { formatRaceTime } from "./start-time";
import { FINISH_SPLIT } from "./stations";

/**
 * Rychlý zápis cíle (Ruční časy): zapíše čas v cíli podle denního času z papíru. Používá stejný
 * zápis jako ruční editace (`setManualSplit`): zdroj `admin`, deník, audit `raceday.split_set`
 * a ochranu proti souběhu (`expected` = hodnota, kterou zápis četl). Přepis existujícího času
 * nevyžaduje důvod od admina – doplní se výchozí „papír“.
 *
 * Volající už ověřil oprávnění a přepnul testovací kontext (`enterLiveTestContext`).
 */
export async function quickFinishSave(input: {
  ctx: RaceContext;
  actor: SessionUser;
  bib: string;
  clock: string;
}): Promise<QuickSaveResult> {
  const { ctx, actor } = input;
  const bib = parseQuickBib(input.bib);
  if (bib === null) return { ok: false, error: "bib" };
  const time = quickClockToRaceTime(input.clock, bib, ctx);
  const clock = normalizeClockInput(input.clock);
  if (time === null || clock === null) return { ok: false, error: "time" };

  const where = { year: ctx.year, bib, split: FINISH_SPLIT };
  const [current, roster] = await Promise.all([
    prisma.split.findFirst({ where, select: { time: true } }),
    loadRoster(ctx.year, { bib: { in: [bib] } }),
  ]);
  const previous = current?.time ?? null;
  const result = await setManualSplit({
    year: ctx.year,
    bib,
    split: FINISH_SPLIT,
    time,
    expected: previous,
    reason: QUICK_REASON,
    actor,
    plan: ctx,
  });
  if (!result.ok)
    return { ok: false, error: result.reason === "reason-required" ? "changed" : result.reason };

  const rows = await prisma.split.findMany({
    where: { year: ctx.year, bib },
    select: { split: true, time: true },
  });
  const problems = orderProblems(Object.fromEntries(rows.map((row) => [row.split, row.time])));
  return {
    ok: true,
    entry: {
      bib,
      name: roster[0]?.runnerName ?? null,
      clock,
      time,
      timeLabel: formatRaceTime(time),
      previous,
      previousLabel: previous === null ? null : formatRaceTime(previous),
      unchanged: result.action === "unchanged",
      unknownBib: roster.length === 0,
      orderProblem: problems.length > 0,
    },
  };
}

/**
 * „Zpět“ u zápisu z panelu: vrátí předchozí hodnotu cíle (nebo čas smaže, když předtím nebyl).
 * Jde přes stejné auditované zápisy; když se čas mezitím změnil (`expected`), nic nevrátí.
 */
export async function quickFinishUndo(input: {
  ctx: RaceContext;
  actor: SessionUser;
  bib: number;
  /** Hodnota, kterou zápis z panelu uložil (musí v cíli pořád být). */
  current: number;
  /** Hodnota před zápisem (null = čas nebyl). */
  previous: number | null;
}): Promise<QuickUndoResult> {
  const { ctx, actor, bib, current, previous } = input;
  if (parseQuickBib(String(bib)) === null || !Number.isInteger(current) || current < 0) {
    return { ok: false, error: "bib" };
  }
  const base = {
    year: ctx.year,
    bib,
    split: FINISH_SPLIT,
    expected: current,
    reason: QUICK_UNDO_REASON,
    actor,
  };
  if (previous === null) {
    const result = await deleteManualSplit(base);
    if (!result.ok)
      return { ok: false, error: result.reason === "reason-required" ? "changed" : result.reason };
    return { ok: true };
  }
  const result = await setManualSplit({ ...base, time: previous, plan: ctx });
  if (!result.ok)
    return { ok: false, error: result.reason === "reason-required" ? "changed" : result.reason };
  return { ok: true };
}
