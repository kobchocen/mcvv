import { NextRequest } from "next/server";

import { sectionRouteAccess } from "@/lib/admin/access";
import { NO_STORE } from "@/lib/http/no-store";
import { previewPortraitBatch } from "@/lib/portraits/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/bezci/profilovky/nahled?rok=2026&force=0
 * Dry-run náhled hromadného přegenerování profilovek (jen čtení, bez dekódování obrázků).
 */
export async function GET(request: NextRequest): Promise<Response> {
  const access = await sectionRouteAccess("dictionaries.runners", "read");
  if (!access.ok) return access.response;

  const yearRaw = request.nextUrl.searchParams.get("rok")?.trim() ?? "";
  let year: number | null = null;
  if (yearRaw) {
    const parsed = Number.parseInt(yearRaw, 10);
    if (!Number.isInteger(parsed) || parsed < 1990 || parsed > 2100) {
      return Response.json({ error: "Invalid year" }, { status: 400, headers: NO_STORE });
    }
    year = parsed;
  }

  const force = request.nextUrl.searchParams.get("force") === "1";

  try {
    const preview = await previewPortraitBatch({ year, force });
    return Response.json(preview, { headers: NO_STORE });
  } catch (error) {
    console.error("[admin/profilovky/nahled] failed", error);
    return Response.json({ error: "Preview failed" }, { status: 500, headers: NO_STORE });
  }
}
