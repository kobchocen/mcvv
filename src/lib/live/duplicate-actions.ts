"use server";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";

import { redirect } from "@/i18n/routing";
import { requireSection } from "@/lib/admin/access";
import { enterLiveTestContext, getLiveRaceContext } from "@/lib/testmode/run";

import { resolveDuplicate } from "./duplicates";

const PAGE = "/admin/den-zavodu/trat" as const;

async function back(query: Record<string, string>): Promise<never> {
  const locale = await getLocale();
  revalidatePath("/[locale]/admin/den-zavodu/trat", "page");
  redirect({ href: { pathname: PAGE, query }, locale });
  throw new Error("unreachable");
}

/** Šéf trati: ✗ / ✓ u duplicity na Přehledu trati (stejná data jako POST /api/live/splits). */
export async function resolveDuplicateAction(formData: FormData): Promise<void> {
  const actor = await requireSection("raceControl.course", "write");
  const ctx = await getLiveRaceContext();
  enterLiveTestContext(ctx);
  const entryKey = String(formData.get("entry") ?? "");
  const raw = String(formData.get("decision") ?? "");
  const decision = raw === "take" ? "take" : raw === "drop" ? "drop" : null;
  if (!/^[A-Za-z0-9-]{8,64}$/.test(entryKey) || decision === null) {
    await back({ dupError: "missing" });
  }
  const result = await resolveDuplicate({
    decisionKey: `adm:${randomUUID()}`,
    duplicateKey: entryKey,
    decision: decision!,
    ctx,
    actor,
    source: "admin",
  });
  if (!result.ok) await back({ dupError: result.reason, dup: entryKey });
  await back({
    dup: decision === "drop" ? "dropped" : "taken",
    bib: String(result.ok ? result.bib : ""),
  });
}
