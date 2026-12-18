import { after, NextRequest } from "next/server";
import { z } from "zod";

import { sectionRouteAccess } from "@/lib/admin/access";
import { NO_STORE } from "@/lib/http/no-store";
import { getLatestPortraitJob, runPortraitJobTick, startPortraitJob } from "@/lib/portraits/job";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const StartJobSchema = z.object({
  year: z.number().int().min(1990).max(2100).nullable().optional(),
  force: z.boolean().optional(),
});

/**
 * GET /api/admin/bezci/profilovky/uloha
 * Vrátí stav běžící (nebo poslední dokončené/zastavené) úlohy přegenerování profilovek.
 */
export async function GET(): Promise<Response> {
  const access = await sectionRouteAccess("dictionaries.runners", "read");
  if (!access.ok) return access.response;

  try {
    const job = await getLatestPortraitJob();
    return Response.json({ job }, { headers: NO_STORE });
  } catch (error) {
    console.error("[admin/profilovky/uloha] GET failed", error);
    return Response.json({ error: "Failed to load job" }, { status: 500, headers: NO_STORE });
  }
}

/**
 * POST /api/admin/bezci/profilovky/uloha
 * Založí úlohu hromadného přegenerování na pozadí. Pokud už jiná běží, vrátí 409 s ní.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const access = await sectionRouteAccess("dictionaries.runners", "write");
  if (!access.ok) return access.response;

  let body: unknown = {};
  const raw = await request.text();
  if (raw.trim()) {
    try {
      body = JSON.parse(raw);
    } catch {
      return Response.json({ error: "Invalid JSON" }, { status: 400, headers: NO_STORE });
    }
  }

  const parsed = StartJobSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid payload" }, { status: 400, headers: NO_STORE });
  }

  try {
    const result = await startPortraitJob({
      year: parsed.data.year ?? null,
      force: Boolean(parsed.data.force),
      actor: access.session,
    });

    if (!result.started) {
      if (result.reason === "already_running") {
        return Response.json(
          { started: false, error: "already_running", job: result.job },
          { status: 409, headers: NO_STORE },
        );
      }
      return Response.json(
        { started: false, reason: "no_work", job: null },
        { status: 200, headers: NO_STORE },
      );
    }

    // Neblokující první malý tick hned po startu, aby byl postup vidět během pár sekund;
    // zbytek spolehlivě dochroustá minutový cron.
    after(async () => {
      try {
        await runPortraitJobTick({ budgetMs: 10_000 });
      } catch (error) {
        console.error("[admin/profilovky/uloha] initial tick failed", error);
      }
    });

    return Response.json({ started: true, job: result.job }, { status: 201, headers: NO_STORE });
  } catch (error) {
    console.error("[admin/profilovky/uloha] POST failed", error);
    return Response.json({ error: "Failed to start job" }, { status: 500, headers: NO_STORE });
  }
}
