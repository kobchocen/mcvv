import type { NextRequest } from "next/server";

import { simApiResponse } from "@/lib/sim/response";

export const dynamic = "force-dynamic";

/**
 * Online výsledky / resultboard v simulaci (`?sim=`): stejný formát jako
 * `/api/live/results`, jen admin, jen čtení, nikdy veřejně ani ve sdílené cache.
 */
export async function GET(request: NextRequest) {
  return simApiResponse(request, "online");
}
