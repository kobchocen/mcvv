"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";

import { requireSection } from "@/lib/admin/access";
import { writeAudit } from "@/lib/audit/log";
import { enqueueStartlistMails, enqueueStartlistPreview } from "@/lib/mail/startlist";
import type { StartlistPreviewScenario } from "@/lib/mail/startlist-core";
import { redirect } from "@/i18n/routing";

const PATHNAME = "/admin/startovka/emaily" as const;
const SCENARIOS = new Set<StartlistPreviewScenario>([
  "entrant_paired",
  "entrant_unlinked",
  "linked",
]);

function yearFrom(formData: FormData): number | null {
  const year = Number.parseInt(String(formData.get("year") ?? ""), 10);
  return Number.isInteger(year) && year >= 1993 && year <= 9999 ? year : null;
}

async function finish(year: number | null, query: Record<string, string>): Promise<void> {
  revalidatePath("/[locale]/admin/startovka/emaily", "page");
  const locale = await getLocale();
  redirect({
    href: {
      pathname: PATHNAME,
      query: year ? { rok: String(year), ...query } : query,
    },
    locale,
  });
}

export async function enqueueStartlistMailsAction(formData: FormData): Promise<void> {
  const actor = await requireSection("startlist.list", "write");
  const year = yearFrom(formData);
  if (year == null) return finish(null, { chyba: "year" });
  const result = await enqueueStartlistMails(year);
  if (!result.ok) return finish(year, { chyba: result.reason });
  await writeAudit({
    actor,
    action: "startlist.emails_queued",
    target: `startlist:${year}`,
    detail: { created: result.created, skipped: result.skipped },
  });
  return finish(year, {
    ok: "queued",
    n: String(result.created),
    preskoceno: String(result.skipped),
  });
}

export async function enqueueStartlistPreviewAction(formData: FormData): Promise<void> {
  const actor = await requireSection("startlist.list", "write");
  const year = yearFrom(formData);
  if (year == null) return finish(null, { chyba: "year" });
  const rawScenario = String(formData.get("scenario") ?? "entrant_paired").trim();
  const scenario = SCENARIOS.has(rawScenario as StartlistPreviewScenario)
    ? (rawScenario as StartlistPreviewScenario)
    : rawScenario;
  const result = await enqueueStartlistPreview({
    year,
    adminEmail: actor.email,
    scenario,
  });
  if (!result.ok) return finish(year, { chyba: result.reason });
  await writeAudit({
    actor,
    action: "startlist.email_previewed",
    target: `startlist:${year}`,
    detail: { to: result.to, sample: result.scenarioEmail, status: result.status },
  });
  return finish(year, {
    ok: "preview",
    stav: result.status,
    komu: result.to,
    vzor: result.scenarioEmail,
  });
}
