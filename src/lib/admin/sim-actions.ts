"use server";

import { getLocale } from "next-intl/server";

import { redirect } from "@/i18n/routing";
import { requireSection } from "@/lib/admin/access";
import { prisma } from "@/lib/db/client";
import { parseSimForm } from "@/lib/sim/form-core";
import { resetSimGateCache, SIM_REVOKED_KEY } from "@/lib/sim/revoke";
import { startSimulation } from "@/lib/sim/start";

const PAGE = "/admin/den-zavodu/simulace" as const;

async function back(query: Record<string, string>): Promise<never> {
  const locale = await getLocale();
  redirect({ href: { pathname: PAGE, query }, locale });
  throw new Error("unreachable");
}

/**
 * Spustí zpětnou simulaci: nic nezapisuje, jen vrátí podepsaný odkaz (token v adrese) pro
 * obrazovky. V den ostrého závodu nejde (startSimulation).
 */
export async function startSimulationAction(formData: FormData): Promise<void> {
  await requireSection("raceControl.testRun", "write");
  const form = parseSimForm(
    formData.get("year")?.toString() ?? null,
    formData.get("speed")?.toString() ?? null,
  );
  if (!form.ok) return back({ error: form.error });
  const result = await startSimulation({ year: form.year, speed: form.speed });
  if (!result.ok) return back({ error: result.error });
  return back({ sim: result.token });
}

/**
 * Ukončí všechny dosud spuštěné simulace: zapíše čas do nastavení, tokeny spuštěné před
 * ním přestanou platit (obrazovky ukážou „Simulace skončila“). Jediný zápis celé funkce,
 * mimo simulaci a bez dat závodu.
 */
export async function endSimulationsAction(): Promise<void> {
  await requireSection("raceControl.testRun", "write");
  const text = String(Date.now());
  await prisma.setting.upsert({
    where: { key: SIM_REVOKED_KEY },
    update: { text },
    create: { key: SIM_REVOKED_KEY, text },
  });
  resetSimGateCache();
  return back({ ended: "1" });
}
