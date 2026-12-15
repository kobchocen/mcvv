import { canAccess } from "@/lib/admin/access";
import { getSession } from "@/lib/auth/session";

import { simClient, type SimClient } from "./client-core";
import { simSnapshotBody, type SimKind } from "./snapshot";
import { verifySimParamLive } from "./start";

/**
 * Stránka obrazovky s `?sim=` (speaker, resultboard, online výsledky simulace): jen
 * přihlášený s právem `raceControl.testRun`; běžící simulace dostane první snímek.
 */
export type SimPage =
  | { state: "none" }
  | { state: "forbidden" }
  | { state: "invalid" }
  | { state: "ended"; year: number }
  | { state: "running"; client: SimClient; body: string; etag: string };

export function simParamValue(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value && value.trim() ? value.trim() : null;
}

export async function resolveSimPage(
  raw: string | string[] | undefined,
  kind: SimKind,
  nowMs = Date.now(),
): Promise<SimPage> {
  const value = simParamValue(raw);
  if (value === null) return { state: "none" };
  if (!(await getSession()) || !(await canAccess("raceControl.testRun", "read"))) {
    return { state: "forbidden" };
  }
  const verdict = await verifySimParamLive(value, nowMs);
  if (!verdict.ok) {
    return verdict.reason === "ended"
      ? { state: "ended", year: verdict.token.y }
      : { state: "invalid" };
  }
  const cached = await simSnapshotBody(kind, verdict.token, nowMs);
  if (!cached) return { state: "invalid" };
  return {
    state: "running",
    client: simClient(value, verdict.token),
    body: cached.body,
    etag: cached.etag,
  };
}

/** Titulek stránky v simulaci (rok jen z platného nebo skončeného odkazu). */
export function simTitle(title: string, year: number): string {
  return (year > 0 ? "SIMULACE " + year : "SIMULACE") + " – " + title;
}
