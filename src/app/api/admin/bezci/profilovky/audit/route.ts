import { NextRequest } from "next/server";
import { z } from "zod";

import { sectionRouteAccess } from "@/lib/admin/access";
import { writeAudit } from "@/lib/audit/log";
import { NO_STORE } from "@/lib/http/no-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AuditBodySchema = z.object({
  year: z.number().int().min(1990).max(2100).nullable().optional(),
  force: z.boolean().optional(),
  cancelled: z.boolean().optional(),
  processed: z.number().int().min(0),
  created: z.number().int().min(0),
  updated: z.number().int().min(0),
  locked: z.number().int().min(0),
  unchanged: z.number().int().min(0),
  failed: z.number().int().min(0),
});

/**
 * POST /api/admin/bezci/profilovky/audit
 * Zapíše souhrnný auditní záznam po dokončení (nebo zastavení) dávkového přegenerování.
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

  const parsed = AuditBodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid payload" }, { status: 400, headers: NO_STORE });
  }

  const data = parsed.data;
  await writeAudit({
    actor: access.session,
    action: "runner.portrait_batch",
    target: data.year ? `year:${data.year}` : "portraits:all",
    detail: {
      year: data.year ?? null,
      force: Boolean(data.force),
      cancelled: Boolean(data.cancelled),
      processed: data.processed,
      created: data.created,
      updated: data.updated,
      locked: data.locked,
      unchanged: data.unchanged,
      failed: data.failed,
    },
    meta: {
      year: data.year ?? null,
      entity: "runner",
      source: "web",
    },
  });

  return Response.json({ ok: true }, { headers: NO_STORE });
}
