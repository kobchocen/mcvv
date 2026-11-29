"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";

import { redirect } from "@/i18n/routing";
import { requireSection } from "@/lib/admin/access";
import { withSettingsAudit } from "@/lib/audit/settings-audit";

import { configFromForm } from "./config-core";
import { saveTestModeConfig } from "./config";
import { TEST_MODE_CONFIG_KEY } from "./config-core";
import { cleanupTestModeRun, endTestModeRun, startTestModeRun } from "./run";

const PAGE = "/admin/den-zavodu/test-rezim" as const;

async function back(query: Record<string, string>): Promise<never> {
  const locale = await getLocale();
  revalidatePath("/[locale]/admin/den-zavodu/test-rezim", "page");
  redirect({ href: { pathname: PAGE, query }, locale });
  throw new Error("unreachable");
}

/** Uloží výchozí hodnoty testovacího režimu (otevřené otázky návrhu §9). */
export async function saveTestModeConfigAction(formData: FormData): Promise<void> {
  const session = await requireSection("raceControl.testRun", "write");
  await withSettingsAudit(
    session,
    "raceday.testmode_config_changed",
    [TEST_MODE_CONFIG_KEY],
    async () => {
      const parsed = configFromForm((name) => formData.get(name)?.toString() ?? null);
      if (!parsed.ok) await back({ error: parsed.error });
      else {
        await saveTestModeConfig(parsed.config);
        await back({ saved: "1" });
      }
    },
  );
}

/** Spustit test teď (T = teď, nula T+1h). */
export async function startTestModeNowAction(): Promise<void> {
  const session = await requireSection("raceControl.testRun", "write");
  const result = await startTestModeRun(session, {
    createdBy: session.name?.trim() || session.email,
    source: "manual",
  });
  await back(result.ok ? { run: "started" } : { runError: result.error });
}

/** Ukončit běžící test hned (zápisy se zamknou, spočítá se report). */
export async function endTestModeNowAction(formData: FormData): Promise<void> {
  const session = await requireSection("raceControl.testRun", "write");
  const id = Number(formData.get("runId"));
  const ok = Number.isInteger(id) && (await endTestModeRun(id, session));
  await back(ok ? { run: "ended" } : { runError: "state" });
}

/** Zlikvidovat data testu hned (stínový ročník a testovací startovka; report zůstává). */
export async function cleanupTestModeNowAction(formData: FormData): Promise<void> {
  const session = await requireSection("raceControl.testRun", "write");
  const id = Number(formData.get("runId"));
  const ok = Number.isInteger(id) && (await cleanupTestModeRun(id, session));
  await back(ok ? { run: "cleaned" } : { runError: "state" });
}
