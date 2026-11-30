import type { NextRequest } from "next/server";

import { canAccess } from "@/lib/admin/access";
import { getSession } from "@/lib/auth/session";
import { NO_STORE } from "@/lib/http/no-store";
import { loadDobehBody } from "@/lib/live/dobeh";
import { etagMatches } from "@/lib/live/speaker-cache";

export const dynamic = "force-dynamic";

/**
 * Data obrazovky Doběh (#377): snímek online výsledků (jako resultboard) + osobní rekordy.
 * Polling po 5 s s `If-None-Match` (304 beze změny). Jen přihlášení se `screens.dobeh`;
 * anonym 401, bez práva 403. Za testu ročník 9026 (getLiveRaceContext v loadDobehBody).
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401, headers: NO_STORE });
  if (!(await canAccess("screens.dobeh", "read"))) {
    return new Response("Forbidden", { status: 403, headers: NO_STORE });
  }
  try {
    const { body, etag } = await loadDobehBody();
    const headers = {
      ETag: etag,
      "Cache-Control": "private, no-cache",
      Vary: "Cookie",
      "X-Robots-Tag": "noindex, nofollow",
    };
    if (etagMatches(request.headers.get("if-none-match"), etag)) {
      return new Response(null, { status: 304, headers });
    }
    return new Response(body, {
      headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
    });
  } catch (error) {
    console.error("[live/dobeh] failed", error instanceof Error ? error.message : error);
    return new Response("Server error", { status: 500, headers: NO_STORE });
  }
}
