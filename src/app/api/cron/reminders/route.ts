import { NextResponse } from "next/server";

import { cleanupExpiredUnverifiedUsers } from "@/lib/admin/unverified-cleanup";
import { cronAuthorized } from "@/lib/cron/auth";
import { cronGate } from "@/lib/cron/cadence";
import { env } from "@/lib/env";
import { runPortraitJobTick, type PortraitJobTickResult } from "@/lib/portraits/job";
import { remindersDryRun, runReminders } from "@/lib/reminders/job";
import { runLatePayment } from "@/lib/slots/late-pay-job";

export const dynamic = "force-dynamic";

/**
 * Bezpečný tick přegenerování profilovek na pozadí: nikdy nesmí shodit ani zablokovat
 * hlavní agendu upomínek (má pevný časový rozpočet 25 s a vlastní DB lease).
 */
async function runPortraitsSafe(): Promise<PortraitJobTickResult> {
  try {
    return await runPortraitJobTick();
  } catch (error) {
    console.error("[cron/reminders] portraits tick failed", error);
    return { status: "error", jobId: 0, error: "unexpected" };
  }
}

/**
 * Plánovaný běh připomínek plateb (R1, nízká priorita) a doplatku standardních přihlášek
 * (e-mail „zaplaťte dnes“, automatické zrušení po lhůtě). Ve stejném 15min běhu i úklid
 * prázdných neověřených účtů starších než 48 hodin. ACA Job volá každou minutu: celý běh
 * jednou za 15 min, mezi tím jen pozdní přihlášky, když nějaká čeká na platbu – zrušení
 * po lhůtě tak proběhne do minuty (část 6). Na závěr každého minutového ticku zpracuje
 * jednu časově omezenou dávku aktivní úlohy přegenerování profilovek (pokud běží).
 */
export async function POST(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"), env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const gate = await cronGate("reminders", { fastAllowed: true });
    if (gate.slow) {
      const reminders = await runReminders();
      let cleanedUnverifiedUsers = 0;
      let cleanupError = false;
      try {
        cleanedUnverifiedUsers = (await cleanupExpiredUnverifiedUsers()).deleted;
      } catch (error) {
        console.error("[cron/reminders] unverified cleanup failed", error);
        cleanupError = true;
      }
      const portraits = await runPortraitsSafe();
      return NextResponse.json({
        ok: true,
        ...reminders,
        cleanedUnverifiedUsers,
        ...(cleanupError ? { cleanupError: true } : {}),
        portraits,
      });
    }
    if (!gate.fast) {
      const portraits = await runPortraitsSafe();
      return NextResponse.json({ ok: true, skipped: "cadence", portraits });
    }
    const dryRun = remindersDryRun();
    const latePay = await runLatePayment({ dryRun });
    const portraits = await runPortraitsSafe();
    return NextResponse.json({
      ok: true,
      fast: true,
      dryRun,
      latePay,
      portraits,
    });
  } catch (error) {
    console.error("[cron/reminders] failed", error);
    return NextResponse.json({ ok: false, error: "job failed" }, { status: 500 });
  }
}
