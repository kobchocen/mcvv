import { NextRequest } from "next/server";
import { z } from "zod";

import { sectionRouteAccess } from "@/lib/admin/access";
import { isRunnerId } from "@/lib/admin/runner-orphans-core";
import { NO_STORE } from "@/lib/http/no-store";
import { PORTRAIT_BATCH_LIMIT } from "@/lib/portraits/core";
import { processPortraitBatch } from "@/lib/portraits/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BatchBodySchema = z.object({
  runnerIds: z.array(z.string().refine(isRunnerId)).min(1).max(PORTRAIT_BATCH_LIMIT),
  year: z.number().int().min(1990).max(2100).nullable().optional(),
  force: z.boolean().optional(),
});

/**
 * POST /api/admin/bezci/profilovky/davka
 * Zpracuje jednu malou dávku běžců (max 15) — chrání proti HTTP timeoutům.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const access = await sectionRouteAccess("dictionaries.runners", "write");
  if (!access.ok) return access.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400, headers: NO_STORE });
  }

  const parsed = BatchBodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid payload" }, { status: 400, headers: NO_STORE });
  }

  try {
    const result = await processPortraitBatch({
      runnerIds: parsed.data.runnerIds,
      year: parsed.data.year ?? null,
      force: Boolean(parsed.data.force),
    });
    return Response.json(result, { headers: NO_STORE });
  } catch (error) {
    console.error("[admin/profilovky/davka] failed", error);
    return Response.json({ error: "Batch failed" }, { status: 500, headers: NO_STORE });
  }
}
