import type { NextRequest } from "next/server";

import { canAccess } from "@/lib/admin/access";
import { staffLiveSnapshotResponse } from "@/lib/live/preview-response";
import { speakerCache } from "@/lib/live/speaker";
import { speakerTestCache } from "@/lib/live/test-preview-caches";

export const dynamic = "force-dynamic";

/**
 * Starší adresa náhledu speakera (`?test=1`). Stejná data a práva jako `/api/live/speaker`:
 * za testu ročník 9026, jinak ostrý snímek. Stačí oprávnění k obrazovce, ne k Den závodu.
 */
export async function GET(request: NextRequest) {
  return staffLiveSnapshotResponse(request, speakerTestCache, speakerCache, () =>
    canAccess("screens.speaker", "read"),
  );
}
