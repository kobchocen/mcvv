import type { NextRequest } from "next/server";

import { canAccess } from "@/lib/admin/access";
import { staffLiveSnapshotResponse } from "@/lib/live/preview-response";
import { speakerCache } from "@/lib/live/speaker";
import { speakerTestCache } from "@/lib/live/test-preview-caches";

export const dynamic = "force-dynamic";

/**
 * Data obrazovky speakera (#188): klient se ptá každých 5 s s `If-None-Match`; beze změny
 * odpoví 304 bez těla. Za běžícího testu bere stínový ročník 9026 přes `getLiveRaceContext()`
 * (stejně jako Den závodu – živě), jinak ostrá data. Jen admin nebo pořadatel (Q73).
 * Anonym test neuvidí.
 */
export async function GET(request: NextRequest) {
  return staffLiveSnapshotResponse(request, speakerTestCache, speakerCache, () =>
    canAccess("screens.speaker", "read"),
  );
}
