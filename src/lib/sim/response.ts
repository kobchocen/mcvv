import { canAccess } from "@/lib/admin/access";
import { getSession } from "@/lib/auth/session";
import { etagMatches } from "@/lib/live/speaker-cache";

import { SIM_ERROR_HEADERS, SIM_HEADERS, simAccess } from "./access-core";
import { SIM_PARAM, type SimKind } from "./client-core";
import { enterSimContext } from "./context";
import { simSnapshotBody } from "./snapshot";
import { verifySimParamLive } from "./start";

const TEXT: Record<number, string> = {
  401: "Unauthorized",
  403: "Forbidden",
  404: "No simulation",
  410: "Simulation ended",
};

/**
 * Odpověď API obrazovky v simulaci (`/api/sim/speaker`, `/api/sim/results`): přihlášení,
 * právo `raceControl.testRun`, platný token; pak už jen čtení v kontextu simulace. ETag →
 * 304 jako u živých obrazovek. Sdílené cache ani vyhledávače odpověď nikdy nedostanou.
 */
export async function simApiResponse(request: Request, kind: SimKind): Promise<Response> {
  const session = await getSession();
  const allowed = session !== null && (await canAccess("raceControl.testRun", "read"));
  const verdict = await verifySimParamLive(new URL(request.url).searchParams.get(SIM_PARAM));
  const access = simAccess({ signedIn: session !== null, allowed, verdict });
  if (!access.ok) {
    return new Response(TEXT[access.status], { status: access.status, headers: SIM_ERROR_HEADERS });
  }
  if (!verdict.ok) return new Response(TEXT[404], { status: 404, headers: SIM_ERROR_HEADERS });
  // od teď jen čtení: brána v db/client.ts odmítne jakýkoli zápis
  enterSimContext({ year: access.year });
  const cached = await simSnapshotBody(kind, verdict.token);
  if (!cached) return new Response(TEXT[404], { status: 404, headers: SIM_ERROR_HEADERS });
  const headers = { ...SIM_HEADERS, ETag: cached.etag };
  if (etagMatches(request.headers.get("if-none-match"), cached.etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(cached.body, {
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}
