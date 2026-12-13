"use server";

import { silvestrVariantFor } from "@/lib/mail/silvestr-core";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";

import { requireSection } from "@/lib/admin/access";
import { writeAudit } from "@/lib/audit/log";
import { enqueueSilvestrMails, enqueueSilvestrPreview } from "@/lib/mail/silvestr";
import { redirect } from "@/i18n/routing";

const PATHNAME = "/admin/po-zavode/emaily/silvestr" as const;

function yearFrom(formData: FormData): number | null {
  const year = Number.parseInt(String(formData.get("year") ?? ""), 10);
  return Number.isInteger(year) && year >= 1993 && year <= 9999 ? year : null;
}

function runnerIdFrom(formData: FormData): string | undefined {
  const value = String(formData.get("bezec") ?? "").trim();
  return /^\d{8}$/.test(value) ? value : undefined;
}

async function finish(year: number | null, query: Record<string, string>): Promise<void> {
  revalidatePath("/[locale]/admin/po-zavode/emaily/silvestr", "page");
  const locale = await getLocale();
  redirect({
    href: { pathname: PATHNAME, query: year ? { rok: String(year), ...query } : query },
    locale,
  });
}

export async function enqueueSilvestrMailsAction(formData: FormData): Promise<void> {
  const actor = await requireSection("afterRace", "write");
  const year = yearFrom(formData);
  if (year == null) return finish(null, { chyba: "year" });
  const result = await enqueueSilvestrMails(year);
  if (!result.ok) return finish(year, { chyba: result.reason });
  await writeAudit({
    actor,
    action: "silvestr.emails_queued",
    target: `silvestr:${year}`,
    detail: { created: result.created, skipped: result.skipped },
  });
  return finish(year, {
    ok: "queued",
    n: String(result.created),
    preskoceno: String(result.skipped),
  });
}

export async function enqueueSilvestrPreviewAction(formData: FormData): Promise<void> {
  const actor = await requireSection("afterRace", "write");
  const year = yearFrom(formData);
  if (year == null) return finish(null, { chyba: "year" });
  const result = await enqueueSilvestrPreview({
    year,
    adminEmail: actor.email,
    runnerId: runnerIdFrom(formData),
  });
  if (!result.ok) return finish(year, { chyba: result.reason });
  await writeAudit({
    actor,
    action: "silvestr.email_previewed",
    target: `silvestr:${year}`,
    detail: { to: result.to, runnerId: result.runnerId, status: result.status },
  });
  return finish(year, {
    ok: "preview",
    stav: result.status,
    komu: result.to,
    bezec: result.runnerId,
    styl: silvestrVariantFor(result.runnerId, year),
  });
}
