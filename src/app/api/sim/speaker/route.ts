import type { NextRequest } from "next/server";

import { simApiResponse } from "@/lib/sim/response";

export const dynamic = "force-dynamic";

/** Data speakera v simulaci (`?sim=`): jen admin, jen čtení, nikdy veřejně. */
export async function GET(request: NextRequest) {
  return simApiResponse(request, "speaker");
}
