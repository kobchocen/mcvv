import type { NextRequest } from "next/server";

import { canAccess } from "@/lib/admin/access";
import { testPreviewOnlineCache } from "@/lib/live/test-preview-caches";
import { testPreviewResponse } from "@/lib/live/preview-response";

export const dynamic = "force-dynamic";

/**
 * Resultboard `?test=1`: testovací náhled – stejný formát jako `/api/live/results`, data testu
 * B+ (ročník 9026). Jen přihlášený s přístupem k Den závodu a k resultboardu během testu;
 * veřejnost test nevidí (Q117).
 */
export async function GET(request: NextRequest) {
  return testPreviewResponse(request, testPreviewOnlineCache, () =>
    canAccess("screens.resultboard", "read"),
  );
}
