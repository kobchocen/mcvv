"use server";

import { requireSection } from "@/lib/admin/access";
import { enterLiveTestContext, getLiveRaceContext } from "@/lib/testmode/run";

import { quickFinishSave, quickFinishUndo } from "./quick-finish";
import type { QuickSaveResult, QuickUndoResult } from "./quick-finish-core";

/**
 * Rychlý zápis cíle (Ruční časy): vrací výsledek místo přesměrování, takže stránka se
 * nenačítá znovu. Oprávnění stejné jako ruční editace (`raceControl.manual`, zápis).
 * Ruční zápisy jdou vždy, i mimo den závodu (Q32) – zámek polních obrazovek se netýká admina.
 */
export async function quickFinishSaveAction(input: {
  bib: string;
  clock: string;
  year: number;
}): Promise<QuickSaveResult> {
  const session = await requireSection("raceControl.manual", "write");
  const ctx = await getLiveRaceContext();
  enterLiveTestContext(ctx);
  if (Number(input.year) !== ctx.year) return { ok: false, error: "year" };
  return quickFinishSave({
    ctx,
    actor: session,
    bib: String(input.bib ?? "").slice(0, 8),
    clock: String(input.clock ?? "").slice(0, 32),
  });
}

/** „Zpět“ u zápisu z panelu rychlého zápisu. */
export async function quickFinishUndoAction(input: {
  bib: number;
  year: number;
  current: number;
  previous: number | null;
}): Promise<QuickUndoResult> {
  const session = await requireSection("raceControl.manual", "write");
  const ctx = await getLiveRaceContext();
  enterLiveTestContext(ctx);
  if (Number(input.year) !== ctx.year) return { ok: false, error: "year" };
  return quickFinishUndo({
    ctx,
    actor: session,
    bib: Number(input.bib),
    current: Number(input.current),
    previous: input.previous === null ? null : Number(input.previous),
  });
}
