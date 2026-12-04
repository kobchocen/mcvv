"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";

import { requireSection } from "@/lib/admin/access";
import { writeAudit } from "@/lib/audit/log";
import {
  enqueueResultsMails,
  enqueueResultsPreview,
  sendResultsSamplePreview,
} from "@/lib/mail/results";
import type { ResultsPreviewScenario } from "@/lib/mail/results-core";
import { redirect } from "@/i18n/routing";

const PATHNAME = "/admin/den-zavodu/vysledky/emaily" as const;
const SCENARIOS = new Set<ResultsPreviewScenario>(["entrant_paired", "entrant_unlinked", "linked"]);

function yearFrom(formData: FormData): number | null {
  const year = Number.parseInt(String(formData.get("year") ?? ""), 10);
  return Number.isInteger(year) && year >= 1993 && year <= 9999 ? year : null;
}

async function finish(year: number | null, query: Record<string, string>): Promise<void> {
  revalidatePath("/[locale]/admin/den-zavodu/vysledky/emaily", "page");
  const locale = await getLocale();
  redirect({
    href: {
      pathname: PATHNAME,
      query: year ? { rok: String(year), ...query } : query,
    },
    locale,
  });
}

export async function enqueueResultsMailsAction(formData: FormData): Promise<void> {
  const actor = await requireSection("raceControl.official", "write");
  const year = yearFrom(formData);
  if (year == null) return finish(null, { chyba: "year" });
  const result = await enqueueResultsMails(year);
  if (!result.ok) return finish(year, { chyba: result.reason });
  await writeAudit({
    actor,
    action: "results.emails_queued",
    target: `results:${year}`,
    detail: { created: result.created, skipped: result.skipped },
  });
  return finish(year, {
    ok: "queued",
    n: String(result.created),
    preskoceno: String(result.skipped),
  });
}

export async function enqueueResultsPreviewAction(formData: FormData): Promise<void> {
  const actor = await requireSection("raceControl.official", "write");
  const year = yearFrom(formData);
  if (year == null) return finish(null, { chyba: "year" });
  const rawScenario = String(formData.get("scenario") ?? "entrant_paired").trim();
  const scenario = SCENARIOS.has(rawScenario as ResultsPreviewScenario)
    ? (rawScenario as ResultsPreviewScenario)
    : rawScenario;
  const result = await enqueueResultsPreview({
    year,
    adminEmail: actor.email,
    scenario,
  });
  if (!result.ok) return finish(year, { chyba: result.reason });
  await writeAudit({
    actor,
    action: "results.email_previewed",
    target: `results:${year}`,
    detail: { to: result.to, sample: result.scenarioEmail, status: result.status },
  });
  return finish(year, {
    ok: "preview",
    stav: result.status,
    komu: result.to,
    vzor: result.scenarioEmail,
  });
}

/** Zkušební e-mail s ukázkovými daty: funguje i bez zveřejněných výsledků, jde jen adminovi. */
export async function sendResultsSamplePreviewAction(formData: FormData): Promise<void> {
  const actor = await requireSection("raceControl.official", "write");
  const year = yearFrom(formData);
  if (year == null) return finish(null, { chyba: "year" });
  const scenario = String(formData.get("scenario") ?? "entrant_paired").trim();
  const result = await sendResultsSamplePreview({ year, adminEmail: actor.email, scenario });
  if (!result.ok) return finish(year, { chyba: result.reason });
  await writeAudit({
    actor,
    action: "results.email_sample_previewed",
    target: `results:${year}`,
    detail: { to: result.to, scenario: result.scenario, status: result.status },
  });
  return finish(year, { ok: "sample", stav: result.status, komu: result.to });
}
