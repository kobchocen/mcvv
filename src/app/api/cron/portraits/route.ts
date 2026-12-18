import { NextResponse } from "next/server";

import { cronAuthorized } from "@/lib/cron/auth";
import { env } from "@/lib/env";
import { runPortraitJobTick } from "@/lib/portraits/job";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Samostatný cron endpoint pro hromadné přegenerování profilovek běžců na pozadí.
 * Stejný tick se bezpečně spouští i na konci minutového `/api/cron/reminders`,
 * takže není potřeba měnit `CRON_PATHS` v Terraformu.
 */
export async function POST(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"), env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const result = await runPortraitJobTick();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron/portraits] failed", error);
    return NextResponse.json({ ok: false, error: "job failed" }, { status: 500 });
  }
}
