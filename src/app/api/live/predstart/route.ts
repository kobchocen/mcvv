import type { NextRequest } from "next/server";

import { canAccess } from "@/lib/admin/access";
import { getSession } from "@/lib/auth/session";
import { NO_STORE } from "@/lib/http/no-store";
import { loadPredstartSnapshot } from "@/lib/live/predstart";
import { RateLimiter } from "@/lib/live/rate-limit";
import { etagFor, etagMatches } from "@/lib/live/speaker-cache";

export const dynamic = "force-dynamic";

const limiter = new RateLimiter(120, 4);

/**
 * Data obrazovky Předstart (#376): startovka a záznamy startu obou koridorů, jen čtení.
 * Klient se ptá každých 5 s s `If-None-Match` (304 beze změny). Jen přihlášení se
 * `screens.predstart`; anonym 401, bez práva 403. Za testu ročník 9026 (getLiveRaceContext).
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401, headers: NO_STORE });
  if (!(await canAccess("screens.predstart", "read"))) {
    return new Response("Forbidden", { status: 403, headers: NO_STORE });
  }
  if (!limiter.take(`u${session.id}`)) {
    return new Response("Too many requests", { status: 429, headers: NO_STORE });
  }
  try {
    // kontext testu bere loader (getLiveRaceContext + enterLiveTestContext ve stejné funkci)
    const body = JSON.stringify(await loadPredstartSnapshot());
    const etag = etagFor(body);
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
    console.error("[live/predstart] failed", error instanceof Error ? error.message : error);
    return new Response("Server error", { status: 500, headers: NO_STORE });
  }
}
