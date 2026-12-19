"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";

import { requireSection } from "@/lib/admin/access";
import { writeAudit } from "@/lib/audit/log";
import { enqueueChristmasMails, enqueueChristmasPreview } from "@/lib/mail/christmas";
import { redirect } from "@/i18n/routing";

const PATHNAME = "/admin/po-zavode/emaily/vanoce" as const;

function yearFrom(formData: FormData): number | null {
  const year = Number.parseInt(String(formData.get("year") ?? ""), 10);
  return Number.isInteger(year) && year >= 1993 && year <= 9999 ? year : null;
}

function runnerIdFrom(formData: FormData): string | undefined {
  const value = String(formData.get("bezec") ?? "").trim();
  return /^\d{8}$/.test(value) ? value : undefined;
}

async function finish(year: number | null, query: Record<string, string>): Promise<void> {
  revalidatePath("/[locale]/admin/po-zavode/emaily/vanoce", "page");
  const locale = await getLocale();
  redirect({
    href: { pathname: PATHNAME, query: year ? { rok: String(year), ...query } : query },
    locale,
  });
}

export async function enqueueChristmasMailsAction(formData: FormData): Promise<void> {
  const actor = await requireSection("afterRace", "write");
  const year = yearFrom(formData);
  if (year == null) return finish(null, { chyba: "year" });
  const result = await enqueueChristmasMails(year);
  if (!result.ok) return finish(year, { chyba: result.reason });
  await writeAudit({
    actor,
    action: "christmas.emails_queued",
    target: `christmas:${year}`,
    detail: { created: result.created, skipped: result.skipped },
  });
  return finish(year, {
    ok: "queued",
    n: String(result.created),
    preskoceno: String(result.skipped),
  });
}

export async function enqueueChristmasPreviewAction(formData: FormData): Promise<void> {
  const actor = await requireSection("afterRace", "write");
  const year = yearFrom(formData);
  if (year == null) return finish(null, { chyba: "year" });
  const result = await enqueueChristmasPreview({
    year,
    adminEmail: actor.email,
    runnerId: runnerIdFrom(formData),
  });
  if (!result.ok) return finish(year, { chyba: result.reason });
  await writeAudit({
    actor,
    action: "christmas.email_previewed",
    target: `christmas:${year}`,
    detail: { to: result.to, runnerId: result.runnerId, status: result.status },
  });
  return finish(year, {
    ok: "preview",
    stav: result.status,
    komu: result.to,
    bezec: result.runnerId,
  });
}
