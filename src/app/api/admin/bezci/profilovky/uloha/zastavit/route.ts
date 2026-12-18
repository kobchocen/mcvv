import { NextRequest } from "next/server";
import { z } from "zod";

import { sectionRouteAccess } from "@/lib/admin/access";
import { NO_STORE } from "@/lib/http/no-store";
import { cancelPortraitJob } from "@/lib/portraits/job";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CancelBodySchema = z.object({
  jobId: z.number().int().positive().optional(),
});

/**
 * POST /api/admin/bezci/profilovky/uloha/zastavit
 * Přepne běžící úlohu na `cancelled` a zapíše auditní záznam.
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

  const parsed = CancelBodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid payload" }, { status: 400, headers: NO_STORE });
  }

  try {
    const job = await cancelPortraitJob({
      jobId: parsed.data.jobId,
      actor: access.session,
    });
    if (!job) {
      return Response.json({ error: "No running job" }, { status: 404, headers: NO_STORE });
    }
    return Response.json({ ok: true, job }, { headers: NO_STORE });
  } catch (error) {
    console.error("[admin/profilovky/uloha/zastavit] POST failed", error);
    return Response.json({ error: "Failed to cancel job" }, { status: 500, headers: NO_STORE });
  }
}
