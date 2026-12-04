"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";

import { requireSection } from "@/lib/admin/access";
import { writeAudit } from "@/lib/audit/log";
import { sendFinishPreview } from "@/lib/mail/finish";
import { redirect } from "@/i18n/routing";

const PATHNAME = "/admin/den-zavodu/vysledky/email-po-dobehu" as const;

function yearFrom(formData: FormData): number | null {
  const year = Number.parseInt(String(formData.get("year") ?? ""), 10);
  return Number.isInteger(year) && year >= 1993 && year <= 9999 ? year : null;
}

async function finish(year: number | null, query: Record<string, string>): Promise<void> {
  revalidatePath("/[locale]/admin/den-zavodu/vysledky/email-po-dobehu", "page");
  const locale = await getLocale();
  redirect({
    href: {
      pathname: PATHNAME,
      query: year ? { rok: String(year), ...query } : query,
    },
    locale,
  });
}

/** Zkušební e-mail po doběhu s ukázkovými daty, jen na adresu přihlášeného admina. */
export async function sendFinishPreviewAction(formData: FormData): Promise<void> {
  const actor = await requireSection("raceControl.official", "write");
  const year = yearFrom(formData);
  if (year == null) return finish(null, { chyba: "year" });
  const scenario = String(formData.get("scenario") ?? "new_pb").trim();
  const result = await sendFinishPreview({ year, adminEmail: actor.email, scenario });
  if (!result.ok) return finish(year, { chyba: result.reason });
  await writeAudit({
    actor,
    action: "finish.email_previewed",
    target: `finish:${year}`,
    detail: { to: result.to, scenario: result.scenario, status: result.status },
  });
  return finish(year, { ok: "preview", stav: result.status, komu: result.to });
}
