import type { SectionId } from "@/lib/admin/permissions";
import { getSession } from "@/lib/auth/session";
import { NO_STORE } from "@/lib/http/no-store";
import { testPreviewApiContext } from "@/lib/testmode/preview";
import { getLiveRaceContext } from "@/lib/testmode/run";

import { etagMatches } from "./speaker-cache";

type Cache = { get(): Promise<{ body: string; etag: string }> };

/**
 * Odpověď API testovacího náhledu: jen přihlášený s přístupem k Den závodu (a případně
 * k obrazovce) během běžícího testu. Soukromá cache prohlížeče s ověřením ETagu, nikdy
 * sdílená (CDN), `Vary: Cookie`, noindex – test data se s ostrými nesmíchají.
 */
export async function testPreviewResponse(
  request: Request,
  cache: Cache,
  extra?: () => Promise<boolean>,
  screen?: SectionId,
): Promise<Response> {
  const ctx = await testPreviewApiContext(extra, screen);
  if (ctx === 401) return new Response("Unauthorized", { status: 401, headers: NO_STORE });
  if (ctx === 403) return new Response("Forbidden", { status: 403, headers: NO_STORE });
  if (ctx === 404) return new Response("No test running", { status: 404, headers: NO_STORE });
  const cached = await cache.get();
  if (cached.body === "null") {
    return new Response("No test running", { status: 404, headers: NO_STORE });
  }
  const headers = {
    ETag: cached.etag,
    "Cache-Control": "private, no-cache",
    Vary: "Cookie",
    "X-Robots-Tag": "noindex, nofollow",
  };
  if (etagMatches(request.headers.get("if-none-match"), cached.etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(cached.body, {
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}

/**
 * Snímek pro přihlášenou obrazovku (speaker, resultboard): za běžícího testu data 9026,
 * jinak ostrá. Nevyžaduje přístup k Den závodu – stačí oprávnění k obrazovce.
 * Anonym dostane 401, bez práva 403. Test a ostrá cache se nikdy nesmíchají.
 */
export async function staffLiveSnapshotResponse(
  request: Request,
  testCache: Cache,
  officialCache: Cache,
  canRead: () => Promise<boolean>,
): Promise<Response> {
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401, headers: NO_STORE });
  if (!(await canRead())) return new Response("Forbidden", { status: 403, headers: NO_STORE });
  const ctx = await getLiveRaceContext();
  const cached = ctx.testRunId != null ? await testCache.get() : await officialCache.get();
  const body = cached.body === "null" && ctx.testRunId != null ? await officialCache.get() : cached;
  if (body.body === "null") {
    return new Response("No snapshot", { status: 404, headers: NO_STORE });
  }
  const headers = {
    ETag: body.etag,
    "Cache-Control": "private, no-cache",
    Vary: "Cookie",
    "X-Robots-Tag": "noindex, nofollow",
  };
  if (etagMatches(request.headers.get("if-none-match"), body.etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(body.body, {
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}
