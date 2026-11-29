import type { NextRequest } from "next/server";

import { testPreviewOnlineCache } from "@/lib/live/test-preview-caches";
import { testPreviewResponse } from "@/lib/live/preview-response";

export const dynamic = "force-dynamic";

/**
 * Testovací náhled `/vysledky/online?test=1`: stejný formát jako `/api/live/results`, data
 * testu B+ (ročník 9026). Jen přihlášený s přístupem k Den závodu během běžícího testu.
 */
export async function GET(request: NextRequest) {
  return testPreviewResponse(request, testPreviewOnlineCache);
}
