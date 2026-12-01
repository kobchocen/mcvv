import { NextRequest } from "next/server";

import { searchClaimableRunners } from "@/lib/account/runner-link";
import { getSession } from "@/lib/auth/session";
import { NO_STORE } from "@/lib/http/no-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/ucet/bezci?q=… – hledání běžce pro žádost o spárování (jen přihlášení).
 * Vrací jen veřejné údaje (id, jméno, rok narození, poslední klub), nikdy e-maily.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const session = await getSession();
  if (!session) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  }
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  return Response.json(await searchClaimableRunners(q), { headers: NO_STORE });
}
