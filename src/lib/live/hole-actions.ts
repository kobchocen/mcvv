"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";

import { redirect } from "@/i18n/routing";
import { requireSection } from "@/lib/admin/access";
import { enterLiveTestContext, getLiveRaceContext } from "@/lib/testmode/run";

import { assignHole, unassignHole } from "./holes";

const PAGE = "/admin/den-zavodu/trat" as const;

async function back(query: Record<string, string>): Promise<never> {
  const locale = await getLocale();
  revalidatePath("/[locale]/admin/den-zavodu/trat", "page");
  redirect({ href: { pathname: PAGE, query }, locale });
  throw new Error("unreachable");
}

function int(value: FormDataEntryValue | null): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Přiřadit díru (razítko bez čísla) závodníkovi – jedním klikem z modalu nebo z návrhu. */
export async function assignHoleAction(formData: FormData): Promise<void> {
  const actor = await requireSection("raceControl.course", "write");
  const ctx = await getLiveRaceContext();
  enterLiveTestContext(ctx);
  const holeId = int(formData.get("hole"));
  const bib = int(formData.get("bib"));
  const percent = Number(formData.get("percent"));
  const via = formData.get("via") === "suggestion" ? "suggestion" : "candidates";
  if (holeId === null || bib === null || bib > 999) await back({ holeError: "missing" });
  const result = await assignHole({
    holeId: holeId!,
    bib: bib!,
    ctx,
    actor,
    via,
    percent: Number.isFinite(percent) ? Math.round(percent) : null,
  });
  if (!result.ok) await back({ holeError: result.reason, hole: String(holeId) });
  await back({ assigned: String(holeId), bib: String(bib) });
}

/** Vrátit přiřazení díry (undo). */
export async function unassignHoleAction(formData: FormData): Promise<void> {
  const actor = await requireSection("raceControl.course", "write");
  const ctx = await getLiveRaceContext();
  enterLiveTestContext(ctx);
  const holeId = int(formData.get("hole"));
  if (holeId === null) await back({ holeError: "missing" });
  const result = await unassignHole({ holeId: holeId!, ctx, actor });
  if (!result.ok)
    await back({ holeError: result.reason === "changed" ? "undo-changed" : "missing" });
  await back({ undone: String(holeId) });
}
