import type { NextRequest } from "next/server";

import { canAccess } from "@/lib/admin/access";
import { testPreviewResponse } from "@/lib/live/preview-response";
import { speakerTestCache } from "@/lib/live/test-preview-caches";

export const dynamic = "force-dynamic";

/** Speaker `?test=1`: testovací náhled – snímek speakera z dat testu B+ (ročník 9026). */
export async function GET(request: NextRequest) {
  return testPreviewResponse(request, speakerTestCache, () => canAccess("screens.speaker", "read"));
}
