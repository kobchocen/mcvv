/**
 * Testovací náhled na serveru (viz `preview-core.ts`): kontext závodu testu jen pro
 * přihlášeného s přístupem k Den závodu, když běží test. Jinak `null` – stránka se vykreslí
 * jako pro veřejnost (ostrá data), test data nikdy neodejdou anonymovi.
 */
import { canAccess } from "@/lib/admin/access";
import { getSession } from "@/lib/auth/session";
import type { RaceContext } from "@/lib/live/race-context";

import { testPreviewAllowed, wantsTestPreview } from "./preview-core";
import { getLiveRaceContext } from "./run";

/** Kontext testu pro náhled, nebo `null` (nechce / nesmí / neběží test). */
export async function getTestPreviewContext(
  wanted: boolean | string | readonly string[] | null | undefined,
  now = new Date(),
): Promise<RaceContext | null> {
  const wants = typeof wanted === "boolean" ? wanted : wantsTestPreview(wanted);
  if (!wants) return null;
  const session = await getSession();
  if (!session) return null;
  const [raceDayAccess, ctx] = await Promise.all([
    canAccess("raceControl.overview", "read"),
    getLiveRaceContext(now),
  ]);
  return testPreviewAllowed({ signedIn: true, raceDayAccess, testRunId: ctx.testRunId })
    ? ctx
    : null;
}

/** Pro API náhledu: 401 bez přihlášení, 403 bez práv, 404 bez běžícího testu, jinak kontext. */
export async function testPreviewApiContext(
  extra?: () => Promise<boolean>,
): Promise<RaceContext | 401 | 403 | 404> {
  const session = await getSession();
  if (!session) return 401;
  if (!(await canAccess("raceControl.overview", "read"))) return 403;
  if (extra && !(await extra())) return 403;
  const ctx = await getLiveRaceContext();
  return ctx.testRunId == null ? 404 : ctx;
}
