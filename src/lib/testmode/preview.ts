/**
 * Testovací náhled na serveru (viz `preview-core.ts`): kontext závodu testu jen pro
 * přihlášeného s přístupem k Den závodu, když běží test. Jinak `null` – stránka se vykreslí
 * jako pro veřejnost (ostrá data), test data nikdy neodejdou anonymovi.
 */
import { canAccess } from "@/lib/admin/access";
import type { SectionId } from "@/lib/admin/permissions";
import { getSession } from "@/lib/auth/session";
import type { RaceContext } from "@/lib/live/race-context";

import { testPreviewAllowed, wantsTestPreview } from "./preview-core";
import { getLiveRaceContext } from "./run";

/**
 * Náhled smí přihlášený s přístupem k Den závodu, nebo – u konkrétní obrazovky – s právem
 * na ni (role Resultboard vidí náhled testu jen na resultboardu, Pavel 29. 11.).
 */
async function previewAccess(screen?: SectionId): Promise<boolean> {
  if (await canAccess("raceControl.overview", "read")) return true;
  return screen ? canAccess(screen, "read") : false;
}

/** Kontext testu pro náhled, nebo `null` (nechce / nesmí / neběží test). */
export async function getTestPreviewContext(
  wanted: boolean | string | readonly string[] | null | undefined,
  now = new Date(),
  /** Obrazovka, jejíž právo náhled také otevře (Resultboard bez Den závodu). */
  screen?: SectionId,
): Promise<RaceContext | null> {
  const wants = typeof wanted === "boolean" ? wanted : wantsTestPreview(wanted);
  if (!wants) return null;
  const session = await getSession();
  if (!session) return null;
  const [raceDayAccess, ctx] = await Promise.all([previewAccess(screen), getLiveRaceContext(now)]);
  return testPreviewAllowed({ signedIn: true, raceDayAccess, testRunId: ctx.testRunId })
    ? ctx
    : null;
}

/** Pro API náhledu: 401 bez přihlášení, 403 bez práv, 404 bez běžícího testu, jinak kontext. */
export async function testPreviewApiContext(
  extra?: () => Promise<boolean>,
  screen?: SectionId,
): Promise<RaceContext | 401 | 403 | 404> {
  const session = await getSession();
  if (!session) return 401;
  if (!(await previewAccess(screen))) return 403;
  if (extra && !(await extra())) return 403;
  const ctx = await getLiveRaceContext();
  return ctx.testRunId == null ? 404 : ctx;
}
