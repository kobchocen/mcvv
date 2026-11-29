import type { NextRequest } from "next/server";

import { canAccess } from "@/lib/admin/access";
import { onlineResultsCache } from "@/lib/live/online-results";
import { staffLiveSnapshotResponse } from "@/lib/live/preview-response";
import { testPreviewOnlineCache } from "@/lib/live/test-preview-caches";

export const dynamic = "force-dynamic";

/**
 * Snímek resultboardu pro přihlášené: za běžícího testu data 9026, jinak stejný formát
 * jako `/api/live/results`. Stačí oprávnění k resultboardu (i bez Den závodu), anonym
 * test neuvidí.
 */
export async function GET(request: NextRequest) {
  return staffLiveSnapshotResponse(request, testPreviewOnlineCache, onlineResultsCache, () =>
    canAccess("screens.resultboard", "read"),
  );
}
